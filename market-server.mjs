import fs from 'node:fs/promises';
import http from 'node:http';
import { once } from 'node:events';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const publicMode = process.argv.includes('--public');
const port = Number((publicMode&&process.env.PORT) || process.env.RESEARCH_PORT || 60391);
const pagePath = process.env.RESEARCH_HTML || fileURLToPath(new URL('./盘前研究台.html', import.meta.url));
const shared = process.argv.includes('--lan');
const localAddress = '127.0.0.1';
const allowedHosts = new Set([localAddress, 'localhost', '[::1]']);
function configuredFeed(setting) {
  const raw=process.env[setting];
  if(!raw)return null;
  const url=new URL(raw);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash){
    throw Error(`${setting} 必须是不含凭证或查询参数的 HTTPS 地址。`);
  }
  url.pathname=url.pathname.replace(/\/?$/,'/');
  return url;
}
const dataService=publicMode?configuredFeed('RESEARCH_DATA_URL'):null;
const sharedFeed=publicMode?null:configuredFeed('RESEARCH_SHARED_API');
const sampleFeed = publicMode&&process.argv.includes('--demo')&&!dataService?(await import('./public-feed.mjs')).sampleFeed:null;
// Enable the existing quote adapters on a hosted server when they may serve its audience.
const directFeed = publicMode&&!dataService&&!sampleFeed&&process.env.RESEARCH_PUBLIC_SOURCE==='local';
const publicRoutes = new Set(['indices','universe','sectors','board','auction','quotes','context','quote','bars','fund-flow','fund-ranks']);
for(const hostname of [publicMode?process.env.RENDER_EXTERNAL_HOSTNAME:'',...(process.env.RESEARCH_HOSTS??'').split(',')]) {
  if(hostname?.trim())allowedHosts.add(hostname.trim().toLowerCase());
}
const sharedAddresses = new Map();
if (shared) {
  for (const [name, interfaces] of Object.entries(networkInterfaces())) {
    for (const { address, family, internal } of interfaces) {
      if (internal || family !== 'IPv4') continue;
      const [first, second] = address.split('.').map(Number);
      const privateAddress = first === 10 || (first === 172 && second >= 16 && second <= 31)
        || (first === 192 && second === 168);
      const tailscaleAddress = name.toLowerCase().startsWith('tailscale')
        && first === 100 && second >= 64 && second <= 127;
      if (privateAddress || tailscaleAddress) sharedAddresses.set(address, name);
    }
  }
}
const sina = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.';
const tencent = 'https://ifzq.gtimg.cn/appstock/app/';
const indices = {
  sh000001:'上证指数', sz399001:'深证成指', sz399006:'创业板指',
  sh000300:'沪深300', sh000688:'科创50', sh000905:'中证500'
};
const cache = new Map();
const pending = new Map();
const stockCode = /^(?:sh(?:60[0135]|68[89])|sz(?:00[0-3]|30[01]))\d{3}$/;
const fundCode = /^(?:sh5|sz1)\d{5}$/;
const validSymbol = symbol => stockCode.test(symbol) || fundCode.test(symbol) || Object.hasOwn(indices,symbol);
const numeric = value => value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value);

async function request(url, encoding='utf-8', timeout=8500) {
  const host = new URL(url).hostname;
  const referer = host.endsWith('sina.com.cn') ? 'https://finance.sina.com.cn/' : host.endsWith('eastmoney.com') ? 'https://data.eastmoney.com/' : 'https://gu.qq.com/';
  const response = await fetch(url,{signal:AbortSignal.timeout(timeout),headers:{Referer:referer,'User-Agent':'Mozilla/5.0'}});
  if (!response.ok) throw Error(`行情源返回 HTTP ${response.status}`);
  return new TextDecoder(encoding).decode(await response.arrayBuffer());
}
function cached(key, ttl, job) {
  const saved = cache.get(key);
  if (saved && Date.now()-saved.at < ttl) return Promise.resolve(saved.value);
  if (pending.has(key)) return pending.get(key);
  const running = Promise.resolve().then(job).then(value=>{
    cache.set(key,{at:Date.now(),value});
    if (cache.size>900) cache.delete(cache.keys().next().value);
    return value;
  }).catch(error=>{
    if (saved && Date.now()-saved.at<6*60*60*1000) return {...saved.value, stale:true};
    throw error;
  }).finally(()=>pending.delete(key));
  pending.set(key,running);
  return running;
}

function quoteFields(values,symbol) {
  const n = i=>numeric(values[i]);
  const time = values[30] || '';
  const levels = i=>Array.from({length:5},(_,j)=>[n(i+2*j),n(i+2*j+1)]).filter(([price])=>price>0);
  return { symbol,code:symbol.slice(2),name:values[1],price:n(3),previous:n(4),open:n(5),volume:n(36)??n(6),
    change:n(31),percent:n(32),high:n(33),low:n(34),amount:n(57)!==null?n(57)*10000:(n(37)!==null?n(37)*10000:null),
    turnover:n(38),pe:n(39),amplitude:n(43),floatCap:n(44),cap:n(45),pb:n(46),upper:n(47)>0?n(47):null,
    lower:n(48)>0?n(48):null,volumeRatio:n(49),bids:levels(9),asks:levels(19),
    shareCount:n(72)>0?n(72):null, peStatic:n(53)>0?n(53):null, imbalance:Math.abs(n(74)??999)<=100?n(74):null,
    date:time.length>=14?`${time.slice(0,4)}-${time.slice(4,6)}-${time.slice(6,8)}`:'',
    time:time.length>=14?`${time.slice(8,10)}:${time.slice(10,12)}:${time.slice(12,14)}`:''};
}

async function sectors() {
  const hosts=['7.push2.eastmoney.com','push2.eastmoney.com','push2delay.eastmoney.com','push2his.eastmoney.com'];
  const boardTypes=[['industry','m:90+t:2+f:!50'],['concept','m:90+t:3+f:!50']];
  const lists=await poolMap(boardTypes,2,async ([kind,fs])=>{
    const pages=kind==='industry'?[1,2,3,4,5]:[1];
    const batches=await poolMap(pages,5,async pn=>{
      const params=new URLSearchParams({pn:String(pn),pz:'100',po:'1',np:'1',fltt:'2',invt:'2',fid:'f3',fs,fields:'f3,f6,f12,f14,f104,f105,f124,f128,f136,f140'});
      for(const host of hosts) {
        try {
          const result=JSON.parse(await request(`https://${host}/api/qt/clist/get?${params}`,'utf-8',2700));
          if(Array.isArray(result.data?.diff)&&result.data.diff.length)return result.data.diff;
        } catch { /* Try the alternate provider host. */ }
      }
      return null;
    });
    if(!batches.some(Boolean))return null;
    const unique=new Map();
    for(const row of batches.flatMap(batch=>batch??[])) if(/^BK\d+$/.test(row.f12)&&numeric(row.f3)!==null) unique.set(row.f12,{code:row.f12,name:row.f14,percent:numeric(row.f3),amount:numeric(row.f6),up:numeric(row.f104),down:numeric(row.f105),leader:row.f128,leaderPercent:numeric(row.f136),leaderCode:row.f140});
    return {kind,rows:[...unique.values()]};
  });
  const sourceMap={};
  const boards={};
  await Promise.all(boardTypes.map(async ([kind])=>{
    const available=lists.find(row=>row?.kind===kind)?.rows;
    if(available?.length) {
      boards[kind]=available.sort((a,b)=>b.percent-a.percent);
      sourceMap[kind]='东方财富';
      return;
    }
    try {
      boards[kind]=await sinaSectors(kind);
      sourceMap[kind]='新浪财经';
    } catch { boards[kind]=[]; }
  }));
  if(!boards.industry.length&&!boards.concept.length)throw Error('板块行情暂不可用');
  return {...boards,sourceMap,at:new Date().toISOString()};
}

async function sinaSectors(kind) {
  const route=kind==='industry'?'newSinaHy.php':'newFLJK.php?param=class';
  const text=await request(`https://vip.stock.finance.sina.com.cn/q/view/${route}`,'gb18030',4900);
  const start=text.indexOf('{'),end=text.lastIndexOf('}');
  if(start<0||end<=start)throw Error('新浪板块数据暂不可用');
  const rows=Object.values(JSON.parse(text.slice(start,end+1))).filter(value=>typeof value==='string').map(line=>{
    const [code,name,,,,percent,,amount,leaderSymbol,leaderPercent,,,leader]=line.split(',');
    return {code,name,percent:numeric(percent),amount:numeric(amount),leader,leaderPercent:numeric(leaderPercent),leaderCode:stockCode.test(leaderSymbol)?leaderSymbol.slice(2):null};
  });
  return rows.filter(row=>row.name&&row.percent!==null).sort((a,b)=>b.percent-a.percent);
}

async function company(symbol) {
  const code=symbol.slice(2),market=symbol.startsWith('sh')?'1':'0';
  const sources=await Promise.allSettled([
    request(`https://push2.eastmoney.com/api/qt/stock/get?secid=${market}.${code}&fields=f57,f58,f127`,'utf-8',3000)
      .then(raw=>JSON.parse(raw).data?.f127),
    request(`https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/PageAjax?code=${symbol.toUpperCase()}`,'utf-8',4200)
      .then(raw=>JSON.parse(raw).jbzl?.[0]?.EM2016?.split('-').at(-1))
  ]);
  const industry=sources.map(item=>item.value).find(value=>typeof value==='string'&&value.trim()&&value!=='-');
  if(!industry)throw Error('个股行业资料暂缺');
  return {industry,source:'东方财富',at:new Date().toISOString()};
}

async function reports(symbol) {
  const code=symbol.slice(2);
  const param={uid:'',keyword:code,type:['cmsArticleWebOld'],client:'web',clientVersion:'curr',clientType:'web',param:{cmsArticleWebOld:{searchScope:'default',sort:'time',pageIndex:1,pageSize:5,preTag:'',postTag:''}}};
  const fetched=await Promise.allSettled([
    request(`https://search-api-web.eastmoney.com/search/jsonp?cb=jqCallback&param=${encodeURIComponent(JSON.stringify(param))}`).then(text=>{
      const wrapped=/^jqCallback\(([\s\S]*)\)\s*;?\s*$/.exec(text);
      if(!wrapped)throw Error('资讯格式异常');
      const body=JSON.parse(wrapped[1]);
      const articles=body.result?.cmsArticleWebOld;
      if(!Array.isArray(articles))throw Error('资讯源暂缺');
      return articles.filter(row=>row.title&&/^https:\/\/(?:[a-z0-9-]+\.)*eastmoney\.com\//i.test(row.url)).map(row=>({title:row.title,url:row.url,date:row.date,source:row.mediaName||'东方财富资讯',kind:'新闻'}));
    }),
    request(`https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=4&page_index=1&ann_type=A&client_source=web&stock_list=${code}`).then(text=>{
      const list=JSON.parse(text).data?.list;
      if(!Array.isArray(list))throw Error('公告源暂缺');
      return list.filter(row=>/^AN\d+$/.test(row.art_code)&&row.title).map(row=>({title:row.title,url:`https://data.eastmoney.com/notices/detail/${code}/${row.art_code}.html`,date:(row.display_time||row.notice_date||'').slice(0,19),source:'公司公告',kind:'公告'}));
    })
  ]);
  if(!fetched.some(item=>item.status==='fulfilled'))throw Error('新闻和公告暂不可用');
  const [articles,announcements]=fetched.map(item=>item.status==='fulfilled'?item.value:[]);
  return {articles,announcements,partial:fetched.some(item=>item.status==='rejected'),source:'东方财富',at:new Date().toISOString()};
}
async function quotes(symbols) {
  const content = await request(`https://qt.gtimg.cn/q=${symbols.join(',')}`,'gb18030');
  const list = [...content.matchAll(/v_([a-z]{2}\d{6})="([^"\r\n]+)"/g)]
    .map(([,symbol,line])=>quoteFields(line.split('~'),symbol)).filter(item=>item.name && item.price>0);
  if (!list.length) throw Error('行情源没有返回有效报价。');
  return list;
}

async function poolMap(items, workers, job) {
  const result = [];
  let index = 0;
  await Promise.all(Array.from({length:workers},async()=>{
    while(index<items.length) {
      const at=index++;
      try { result[at]=await job(items[at]); } catch { result[at]=null; }
    }
  }));
  return result;
}
function exchangeBoard(symbol) {
  if (symbol.startsWith('sh68')) return '科创板';
  if (symbol.startsWith('sz30')) return '创业板';
  return symbol.startsWith('sh') ? '沪市主板' : '深市主板';
}
function normalizeListing(row) {
  const volume=numeric(row.volume);
  return {symbol:row.symbol,code:row.code,name:row.name,price:numeric(row.trade),change:numeric(row.pricechange),percent:numeric(row.changepercent),
    previous:numeric(row.settlement),open:numeric(row.open),high:numeric(row.high),low:numeric(row.low),volume:volume===null?null:volume/100,
    amount:numeric(row.amount),date:/^\d{4}-\d{2}-\d{2}$/.test(row.date??'')?row.date:null,time:row.ticktime,board:exchangeBoard(row.symbol)};
}
async function universe() {
  const count = Number(JSON.parse(await request(`${sina}getHQNodeStockCount?node=hs_a`)));
  if (!Number.isInteger(count) || count<1000 || count>12000) throw Error('行情列表覆盖范围异常。');
  const pages = Array.from({length:Math.ceil(count/100)},(_,i)=>i+1);
  const batches = await poolMap(pages,6,async page=>{
    const rows = JSON.parse(await request(`${sina}getHQNodeData?page=${page}&num=100&sort=symbol&asc=1&node=hs_a`));
    return Array.isArray(rows) ? rows : null;
  });
  const rows = new Map();
  for (const row of batches.flatMap(batch=>batch??[])) if (stockCode.test(row.symbol)) rows.set(row.symbol,normalizeListing(row));
  if (!rows.size) throw Error('行情列表暂不可用。');
  return { rows:[...rows.values()],pages:batches.filter(Boolean).length,totalPages:pages.length,providerCount:count,source:'新浪行情',at:new Date().toISOString() };
}

const eastKline='https://push2his.eastmoney.com/api/qt/stock/kline/get';
const chinaClock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'});
const eastQuoteHosts=['push2.eastmoney.com','82.push2.eastmoney.com','push2his.eastmoney.com','push2delay.eastmoney.com'];
const boardCode=/^(?:BK\d{4,5}|(?:new_|gn_|chgn_)\w{1,25})$/;
const cycleCode={day:101,week:102,month:103,m1:1,m5:5,m15:15,m30:30,m60:60};
async function eastBars(secid,period) {
  const query=new URLSearchParams({secid,klt:String(cycleCode[period]),fqt:'0',end:'20500101',lmt:'260',fields1:'f1,f2,f3,f4,f5,f6',fields2:'f51,f52,f53,f54,f55,f56'});
  return JSON.parse(await request(`${eastKline}?${query}`,'utf-8',3900)).data?.klines?.map(row=>row.split(','));
}
async function eastQuote(path,params) {
  for(const host of eastQuoteHosts) {
    try{
      const value=JSON.parse(await request(`https://${host}/api/qt/${path}?${params}`,'utf-8',3300)).data;
      if(value)return value;
    }catch{/* The regional quotes host may be unavailable. */}
  }
  throw Error('东方财富行情暂不可用。');
}

async function formulaBars(symbol) {
  const code=symbol.slice(2),secid=`${symbol.startsWith('sh')?'1':'0'}.${code}`;
  const [history,capital]=await Promise.allSettled([
    eastBars(secid,'day'),eastQuote('stock/get',new URLSearchParams({secid,fltt:'2',fields:'f57,f85'}))
  ]);
  const rows=history.status==='fulfilled'?[...new Map((history.value??[]).map(raw=>barFrom(raw,false))
    .filter(Boolean).map(row=>[row.time,row])).values()].sort((a,b)=>a.time.localeCompare(b.time)):[];
  const payload=rows.length?{bars:rows,source:'东方财富行情',period:'day',at:new Date().toISOString()}:await bars(symbol,'day');
  const shares=capital.status==='fulfilled'&&capital.value.f57===code?numeric(capital.value.f85):null;
  return {...payload,capitalLots:shares>0?shares/100:null};
}
async function sinaBars(symbol,period) {
  const scale={day:240,week:1200,month:7200,m1:1,m5:5,m15:15,m30:30,m60:60}[period];
  const raw=await request(`https://quotes.sina.cn/cn/api/jsonp_v2.php/var%20x=/CN_MarketDataService.getKLineData?symbol=${symbol}&scale=${scale}&ma=no&datalen=260`,'utf-8',3600);
  const content=raw.slice(raw.indexOf('([')+1,raw.lastIndexOf('])')+1);
  if(!content.startsWith('['))return [];
  return JSON.parse(content).map(row=>[row.day,row.open,row.close,row.high,row.low,numeric(row.volume)===null?null:Number(row.volume)/100]);
}

async function activeBoard(code,name) {
  let effective=code;
  if(code.startsWith('BK')) {
    try {
      const hosts=['push2.eastmoney.com','7.push2.eastmoney.com'];
      for(const host of hosts) {
        try {
          const uri=`https://${host}/api/qt/clist/get?pn=1&pz=100&po=1&np=1&fltt=2&invt=2&fid=f3&fs=b:${code}&fields=f2,f3,f6,f12,f13,f14`;
          const data=JSON.parse(await request(uri,'utf-8',2600)).data;
          const members=data?.diff?.map(row=>({symbol:`${row.f13===1?'sh':'sz'}${row.f12}`,code:row.f12,name:row.f14,price:numeric(row.f2),percent:numeric(row.f3),amount:numeric(row.f6)})).filter(row=>stockCode.test(row.symbol));
          if(members?.length)return {members,total:Math.max(members.length,numeric(data.total)??0),source:'东方财富成分股',code};
        } catch { /* Continue with the independent market list. */ }
      }
    } catch { /* Resolve the same board name below. */ }
    const found=(await Promise.allSettled([sinaSectors('industry'),sinaSectors('concept')])).flatMap(item=>item.value??[]).find(row=>row.name===name);
    if(!found)throw Error('此板块的成分股暂不可用');
    effective=found.code;
  }
  const rawCount=await request(`${sina}getHQNodeStockCount?node=${effective}`,'utf-8',3200).then(JSON.parse).catch(()=>null);
  const count=Number(rawCount);
  const pageCount=Number.isInteger(count)&&count>0?Math.min(6,Math.ceil(count/100)):1;
  const candidates=await poolMap(Array.from({length:pageCount},(_,i)=>i+1),4,async page=>{
    const list=JSON.parse(await request(`${sina}getHQNodeData?page=${page}&num=100&sort=symbol&asc=1&node=${effective}`,'utf-8',3900));
    return Array.isArray(list)?list.filter(row=>stockCode.test(row.symbol)).map(normalizeListing):[];
  });
  const members=[...new Map(candidates.flatMap(batch=>batch??[]).map(row=>[row.symbol,row])).values()];
  if(!members.length)throw Error('板块成分股暂不可用');
  return {members,total:count||members.length,source:'新浪财经成分股',code:effective};
}

async function boardSeries(code,name) {
  if(code.startsWith('BK')) {
    try {
      const direct=(await eastBars('90.'+code,'day'))?.map(raw=>barFrom(raw,false)).filter(Boolean);
      if(direct?.length)return {bars:direct,source:'东方财富板块指数',sample:null};
    } catch { /* Current-member sample below. */ }
  }
  const board=await cached(`board-members:${code}:${name}`,60_000,()=>activeBoard(code,name));
  const chosen=[...board.members].sort((a,b)=>a.code.localeCompare(b.code)).slice(0,12);
  const fetched=await poolMap(chosen,5,row=>sinaBars(row.symbol,'day'));
  const series=fetched.filter(rows=>rows?.length>=20).map(raw=>raw.map(row=>barFrom(row,false)).filter(Boolean).slice(-135));
  if(!series.length)throw Error('此板块的历史价格暂不可用');
  const seen=new Map();
  for(const history of series)for(const [i,bar] of history.entries()) {
    const prior=history[i-1]?.close;
    if(!(prior>0))continue;
    if(!seen.has(bar.time))seen.set(bar.time,[]);
    seen.get(bar.time).push([bar,prior]);
  }
  let previous=1000;
  const result=[];
  for(const [time,entries] of [...seen].sort((a,b)=>a[0].localeCompare(b[0]))) {
    if(entries.length<Math.ceil(series.length*0.65))continue;
    const mean=field=>entries.reduce((sum,[row,prior])=>sum+row[field]/prior,0)/entries.length;
    const open=previous*mean('open'),close=previous*mean('close');
    result.push({time,open,close,low:Math.min(open,close),high:Math.max(open,close),volume:null});
    previous=close;
  }
  return {bars:result,source:'当前成分股等权重建',sample:series.length};
}

async function auctionPrint(symbol) {
  const market=symbol.startsWith('sh')?'1':'0';
  const query=new URLSearchParams({secid:`${market}.${symbol.slice(2)}`,ndays:'5',iscr:'0',iscca:'0',fields1:'f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13',fields2:'f51,f52,f53,f54,f55,f56,f57,f58'});
  const payload=JSON.parse(await request(`https://push2his.eastmoney.com/api/qt/stock/trends2/get?${query}`,'utf-8',4100));
  const dates=new Map();
  for(const line of payload.data?.trends??[]) {
    const [stamp,o,c,h,l,v,a]=line.split(',');
    const day=stamp.slice(0,10),clock=stamp.slice(11,16);
    if(!['09:26','09:30'].includes(clock))continue;
    const [open,price,high,low,volume,amount]=[o,c,h,l,v,a].map(numeric);
    if(!(price>0&&high===price&&low===price&&(open===0||open===price)&&volume>0&&amount>0))continue;
    if(Math.abs(amount/(volume*100*price)-1)>0.025)continue;
    if(!dates.has(day)||clock==='09:26')dates.set(day,{date:day,time:clock,price,amount,volume});
  }
  const days=[...dates.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const latest=days.at(-1);
  if(!latest)throw Error('暂无可核验的开盘记录');
  const prior=days.slice(0,-1);
  return {latest,priorCount:prior.length,average:prior.length?prior.reduce((sum,row)=>sum+row.amount,0)/prior.length:null,source:'东方财富分时开盘记录'};
}

const sessions = {day:'day',week:'week',month:'month',m1:'m1',m5:'m5',m15:'m15',m30:'m30',m60:'m60'};
const fastPeriod = period=>period==='line'||period==='m1';
function barFrom(raw,minute,volumeMultiplier=1) {
  const [key,o,c,h,l,v] = raw;
  const [open,close,high,low,volume]=[o,c,h,l,v].map(numeric);
  if (!(low>0 && high>=Math.max(open,close) && low<=Math.min(open,close) && open>0 && close>0)) return null;
  const time=minute && /^\d{12,14}$/.test(key) ? `${key.slice(0,4)}-${key.slice(4,6)}-${key.slice(6,8)} ${key.slice(8,10)}:${key.slice(10,12)}` : key;
  return {time,open,high,low,close,volume:volume===null?null:volume*volumeMultiplier};
}
async function bars(symbol,period) {
  const minute=period.startsWith('m') && period!=='month';
  let url = `${tencent}fqkline/get?param=${symbol},${period},,,${period==='day'?260:160},`;
  if (minute) url=`https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${symbol},${period},,240`;
  let rows,source='腾讯行情';
  try {
    const payload=JSON.parse(await request(url,'utf-8',4200));
    rows=payload.data?.[symbol]?.[period];
  } catch { /* Try a separate public market data source. */ }
  if(!Array.isArray(rows)||!rows.length) {
    const market=symbol.startsWith('sh')?'1':'0';
    try{rows=await eastBars(`${market}.${symbol.slice(2)}`,period);source='东方财富行情';}catch { rows=null; }
  }
  if(!rows?.length) {
    rows=await sinaBars(symbol,period);
    source='新浪财经行情';
  }
  if (!Array.isArray(rows) || !rows.length) throw Error('此代码或周期没有返回 K 线。');
  const volumeMultiplier=source==='腾讯行情'&&/^sh68[89]/.test(symbol)?0.01:1;
  const valid = [...new Map(rows.map(row=>barFrom(row,minute,volumeMultiplier)).filter(Boolean).map(bar=>[bar.time,bar])).values()].sort((a,b)=>a.time.localeCompare(b.time));
  if (!valid.length) throw Error('行情源没有返回有效 K 线。');
  return {bars:valid,source,period, at:new Date().toISOString()};
}
async function timeline(symbol) {
  const payload=JSON.parse(await request(`${tencent}minute/query?code=${symbol}`));
  const body=payload.data?.[symbol]?.data;
  if (!Array.isArray(body?.data)) throw Error('分时行情暂不可用。');
  let previous=0, previousAmount=0;
  const points=[];
  for (const line of body.data) {
    const [clock,p,v,a]=line.split(' ');
    const price=numeric(p), value=numeric(v), amount=numeric(a);
    if (!/^\d{4}$/.test(clock) || !(price>0) || !(value>=0)) continue;
    points.push({time:`${clock.slice(0,2)}:${clock.slice(2,4)}`,close:price,volume:Math.max(0,value-previous),amount:amount>0?Math.max(0,amount-previousAmount):null,average:amount>0 && value>0 && !Object.hasOwn(indices,symbol)?amount/(value*100):null});
    previous=value;
    if(amount>0)previousAmount=amount;
  }
  if (!points.length) throw Error('分时行情暂不可用。');
  const date=String(body.date||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
  return {bars:points,date,source:'腾讯行情',period:'line',at:new Date().toISOString()};
}

const send = (response,status,value)=>{
  response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  response.end(JSON.stringify(value));
};
async function fundingSeries(secid,period) {
  const query=new URLSearchParams({secid,klt:period==='minute'?'1':'101',lmt:'241',
    fields1:'f1,f2,f3,f7',fields2:'f51,f52,f53,f54,f55,f56'});
  const raw=await request(`https://push2his.eastmoney.com/api/qt/stock/fflow/kline/get?${query}`,'utf-8',6800);
  const payload=JSON.parse(raw).data;
  const rows=[];
  for(const row of payload?.klines??[]){
    const [time,...fields]=row.split(',');
    const [main,small,medium,large,extraLarge]=fields.map(numeric);
    if(/^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?$/.test(time)&&main!==null)rows.push({time,main,small,medium,large,extraLarge,visible:null,dark:null});
  }
  if(!rows.length)throw Error('行情源暂未返回该证券或板块的资金走势。');
  return {name:payload.name,rows,period,source:'东方财富资金流',at:new Date().toISOString()};
}
async function fundingRanks(kind,mainOnly) {
  const isStock=kind==='stock';
  const fs=isStock?(mainOnly?'m:0+t:6,m:1+t:2':'m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23')
    :kind==='industry'?'m:90+t:2+f:!50':'m:90+t:3+f:!50';
  const sets=await Promise.allSettled(['1','0'].map(po=>eastQuote('clist/get',new URLSearchParams({
    pn:'1',pz:'25',po,np:'1',fltt:'2',fid:'f62',fs,fields:'f2,f3,f6,f12,f13,f14,f62,f66,f72,f124,f128,f140'
  }))));
  const rows=new Map();
  for(const response of sets)for(const item of Object.values(response.value?.diff??{})) {
    const code=item.f12,name=item.f14,main=numeric(item.f62),stamp=numeric(item.f124);
    const symbol=isStock?`${Number(item.f13)===1?'sh':'sz'}${code}`:null;
    if(!name||main===null||!stamp||(isStock?!stockCode.test(symbol)||mainOnly&&!/^(?:sh60[0135]|sz00[0-3])\d{3}$/.test(symbol):!/^BK\d{4,5}$/.test(code)))continue;
    const row={code,name,percent:numeric(item.f3),price:numeric(item.f2),amount:numeric(item.f6),main,large:numeric(item.f72),extraLarge:numeric(item.f66),
      leader:item.f128||null,leaderCode:item.f140||null,visible:null,dark:null,time:chinaClock.format(stamp*1000).slice(0,16)};
    if(isStock)row.symbol=symbol;
    if(!rows.has(code)||rows.get(code).time<=row.time)rows.set(code,row);
  }
  if(!rows.size)throw Error('资金榜源暂未返回有效盘口日期和资金。');
  return {rows:[...rows.values()],partial:sets.some(item=>item.status!=='fulfilled'),source:'东方财富资金流排行',at:new Date().toISOString()};
}
async function publicPrices(route,params,response) {
  if(!publicRoutes.has(route))return send(response,404,{error:'页面不存在。'});
  if(sampleFeed) {
    const result=sampleFeed(route,params);
    return send(response,result.error?404:200,result);
  }
  if(!dataService)return send(response,503,{error:'公网行情源尚未配置。'});
  try {
    const endpoint=new URL(route,dataService);
    endpoint.search=params.toString();
    const token=process.env.RESEARCH_DATA_TOKEN;
    const headers=token?{Authorization:`Bearer ${token}`}:{};
    const ttl=route==='quote'||route==='bars'&&fastPeriod(params.get('period'))?750:route==='universe'?110_000:10_000;
    const body=await cached(`published:${endpoint.href}`,ttl,async()=>{
      const result=await fetch(endpoint,{headers,redirect:'error',signal:AbortSignal.timeout(8500)});
      if(!result.ok)throw Error('授权行情返回异常。');
      return result.json();
    });
    return send(response,200,body);
  }catch{return send(response,502,{error:'授权行情暂不可用。'});}
}
async function sharedPrices(route,params,response){
  if(!publicRoutes.has(route))return send(response,404,{error:'页面不存在。'});
  const endpoint=new URL(route,sharedFeed);
  endpoint.search=params.toString();
  const timeout=['universe','board','auction'].includes(route)?28_000:11_000;
  try{
    const result=await fetch(endpoint,{redirect:'error',signal:AbortSignal.timeout(timeout),cache:'no-store'});
    return send(response,result.status,await result.json());
  }catch{
    return send(response,502,{error:'共用行情服务暂时无法访问。'});
  }
}
const handleRequest = async(request,response)=>{
  let url;
  try{url=new URL(request.url,'http://127.0.0.1');}
  catch{return send(response,400,{error:'无效的请求地址。'});}
  if (!['GET','HEAD'].includes(request.method)) return send(response,405,{error:'仅开放读取行情。'});
  const host=(request.headers.host||'').replace(/:\d+$/,'').toLowerCase();
  if (!allowedHosts.has(host)) return send(response,403,{error:'请使用启动窗口所显示的地址。'});
  const siteOrigin=process.env.RESEARCH_CORS_ORIGIN;
  if(publicMode&&siteOrigin){
    response.setHeader('Vary','Origin');
    if(request.headers.origin===siteOrigin)response.setHeader('Access-Control-Allow-Origin',siteOrigin);
  }
  if (url.pathname==='/') {
    try {
      const raw=await fs.readFile(pagePath,'utf8');
      const mode=sampleFeed?'sample':publicMode?'public':'';
      const page=Buffer.from(mode?raw.replace('<html lang="zh-CN">',`<html lang="zh-CN" data-market-mode="${mode}">`)
        .replace('</head>',`<meta name="market-api" content="${dataService||directFeed?'/api/':''}"></head>`):raw);
      response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':page.length,'Cache-Control':'no-cache'});
      return response.end(request.method==='GET'?page:undefined);
    } catch { return send(response,500,{error:'找不到配套的盘前研究台.html。'}); }
  }
  if (url.pathname==='/api/health') return send(response,200,{ok:true});
  const route=url.pathname.startsWith('/api/')?url.pathname.slice('/api/'.length):'';
  if(publicMode&&!directFeed)return publicPrices(route,url.searchParams,response);
  if(sharedFeed)return sharedPrices(route,url.searchParams,response);
  try {
    if (url.pathname==='/api/indices') return send(response,200,await cached('indices',12_000,async()=>({indices:await quotes(Object.keys(indices)),source:'腾讯行情',at:new Date().toISOString()})));
    if (url.pathname==='/api/universe') return send(response,200,await cached('universe',110_000,universe));
    if (url.pathname==='/api/sectors') return send(response,200,await cached('sectors-v2',50_000,sectors));
    if(url.pathname==='/api/fund-ranks') {
      const kind=url.searchParams.get('kind')||'stock',mainOnly=url.searchParams.get('scope')==='main';
      if(!['stock','industry','concept'].includes(kind))return send(response,400,{error:'资金榜类型无效。'});
      return send(response,200,await cached(`funding-ranks:${kind}:${mainOnly}`,28_000,()=>fundingRanks(kind,mainOnly)));
    }
    if (url.pathname==='/api/fund-flow') {
      const symbol=url.searchParams.get('symbol'),code=url.searchParams.get('code');
      const period=url.searchParams.get('period')||'minute';
      if(!['minute','day'].includes(period)||!(symbol&&stockCode.test(symbol)||code&&/^BK\d{4,5}$/.test(code)))return send(response,400,{error:'请选择沪深股票或东方财富板块。'});
      const secid=symbol&&stockCode.test(symbol)?`${symbol.startsWith('sh')?'1':'0'}.${symbol.slice(2)}`:`90.${code}`;
      return send(response,200,await cached(`funding:${secid}:${period}`,period==='minute'?25_000:75_000,()=>fundingSeries(secid,period)));
    }
    if(url.pathname==='/api/board') {
      const code=url.searchParams.get('code')||'',name=(url.searchParams.get('name')||'').slice(0,60);
      if(!boardCode.test(code))return send(response,400,{error:'板块代码无效'});
      if(url.searchParams.get('part')==='bars')return send(response,200,await cached(`board-bars:${code}:${name}`,180_000,()=>boardSeries(code,name)));
      return send(response,200,await cached(`board-members:${code}:${name}`,60_000,()=>activeBoard(code,name)));
    }
    if(url.pathname==='/api/auction') {
      const symbols=[...new Set((url.searchParams.get('symbols')||'').split(',').filter(Boolean))];
      if(!symbols.length||symbols.length>36||!symbols.every(symbol=>stockCode.test(symbol)))return send(response,400,{error:'每批最多查询 36 只沪深股票'});
      const rows=await poolMap(symbols,8,async symbol=>({symbol,...await cached(`auction:${symbol}`,120_000,()=>auctionPrint(symbol))}));
      return send(response,200,{rows:rows.filter(Boolean),requested:symbols.length,at:new Date().toISOString()});
    }
    if (url.pathname==='/api/quotes') {
      const symbols=[...new Set((url.searchParams.get('symbols')||'').split(',').filter(Boolean))].sort();
      if(!symbols.length || symbols.length>50 || !symbols.every(validSymbol)) return send(response,400,{error:'请选择有效证券代码，每批最多 50 只。'});
      return send(response,200,await cached(`quotes:${symbols.join(',')}`,9_000,async()=>({quotes:await quotes(symbols),source:'腾讯行情',at:new Date().toISOString()})));
    }
    if (url.pathname==='/api/context') {
      const symbol=url.searchParams.get('symbol')||'';
      if(!stockCode.test(symbol)) return send(response,400,{error:'行业和公告查询需要沪深股票代码。'});
      const [profile,news]=await Promise.allSettled([
        cached(`company:${symbol}`,6*60*60_000,()=>company(symbol)),cached(`reports:${symbol}`,110_000,()=>reports(symbol))
      ]);
      if(profile.status==='rejected'&&news.status==='rejected')throw Error('行业、新闻和公告暂不可用');
      return send(response,200,{profile:profile.value??null,news:news.value??null});
    }
    if (url.pathname==='/api/quote' || url.pathname==='/api/bars') {
      const symbol=url.searchParams.get('symbol')||'';
      if (!validSymbol(symbol)) return send(response,400,{error:'请输入有效的沪深证券或指数代码。'});
      if (url.pathname==='/api/quote') return send(response,200,await cached(`quote:${symbol}`,750,async()=>({quote:(await quotes([symbol]))[0],source:'腾讯行情',at:new Date().toISOString()})));
      const period=url.searchParams.get('period')||'day';
      if (period!=='line' && !Object.hasOwn(sessions,period)) return send(response,400,{error:'无效的行情周期。'});
      if(period==='day'&&url.searchParams.get('capital')==='1'&&stockCode.test(symbol)) {
        return send(response,200,await cached(`formula-bars:${symbol}`,20_000,()=>formulaBars(symbol)));
      }
      return send(response,200,await cached(`${symbol}:${period}`,fastPeriod(period)?750:period==='day'?20_000:18_000,()=>period==='line'?timeline(symbol):bars(symbol,period)));
    }
    return send(response,404,{error:'页面不存在。'});
  } catch (failure) { return send(response,502,{error:failure.message || '行情连接暂不可用。'}); }
};

async function listen(address, listenPort) {
  const server = http.createServer(handleRequest);
  server.listen(listenPort, address);
  await once(server, 'listening');
  allowedHosts.add(address);
  return server.address().port;
}

try {
  if(publicMode) {
    const activePort=await listen('0.0.0.0',port);
    console.log(`公开网站监听端口 ${activePort} · ${sampleFeed?'模拟行情':dataService?'授权行情':directFeed?'与本机共用行情适配器':'待接入授权行情'}`);
  } else {
  const activePort = await listen(localAddress, port);
  console.log(`本机电脑  http://${localAddress}:${activePort}/  ${path.basename(pagePath)}${sharedFeed?' · 已设置共用行情':''}`);
  for (const [address, name] of sharedAddresses) {
    try {
      await listen(address, activePort);
      console.log(`${name}  http://${address}:${activePort}/`);
    } catch (error) {
      console.warn(`${name} ${address} 启动失败（${error.code || error.message}）`);
    }
  }
  if (shared && !sharedAddresses.size) console.log('暂时没有可用的局域网地址。连上路由器后重新启动。');
  }
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? `本机端口 ${port} 已被使用。请关闭之前的启动窗口后重试。` : error.message);
  process.exitCode = 1;
}

import {indices,stockCode,validSymbol,numeric,request,quotes,poolMap,exchangeBoard,barFrom,parseBars,tencentBars,timeline,equalWeightSeries,flowParams,parseFlow} from './quote-source.mjs';
const sina = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.';
const cache = new Map();
const pending = new Map();
async function securitySearch(query) {
  let rows,source;
  try {
    const raw=await request(`https://smartbox.gtimg.cn/s3/?q=${encodeURIComponent(query)}&t=all`,'gb18030',3800);
    const wrapped=/^\s*v_hint\s*=\s*("(?:\\.|[^"\\])*")\s*;?\s*$/.exec(raw);
    if(!wrapped)throw Error('证券查询格式异常');
    const content=JSON.parse(wrapped[1]);
    rows=content==='N'?[]:content.split('^').map(line=>{
      const [market,code,name,pinyin,kind]=line.split('~');
      return {symbol:market+code,code,name,pinyin,kind};
    }).filter(row=>row.kind==='GP-A'&&stockCode.test(row.symbol));
    source='腾讯证券检索';
  } catch {
    const raw=await request(`https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(query)}&type=14&count=20`,'utf-8',3800);
    const table=JSON.parse(raw).QuotationCodeTable;
    if(!table||!Array.isArray(table.Data))throw Error('证券名称查询暂不可用');
    rows=table.Data.filter(row=>row.Classify==='AStock').map(row=>({symbol:(String(row.MktNum)==='1'?'sh':'sz')+row.Code,code:row.Code,name:row.Name,pinyin:row.PinYin})).filter(row=>stockCode.test(row.symbol));
    source='东方财富证券检索';
  }
  return {rows:[...new Map(rows.filter(row=>row.name).map(({kind,...row})=>[row.symbol,{...row,board:exchangeBoard(row.symbol)}])).values()].slice(0,30),source,at:new Date().toISOString()};
}
// Workers bind pending network I/O to the request that initiated it.
const sharePending = typeof WebSocketPair==='undefined';
export function cached(key, ttl, job) {
  const saved = cache.get(key);
  if (saved && Date.now()-saved.at < ttl) return Promise.resolve(saved.value);
  if (sharePending && pending.has(key)) return pending.get(key);
  const running = Promise.resolve().then(job).then(value=>{
    cache.set(key,{at:Date.now(),value});
    if (cache.size>900) cache.delete(cache.keys().next().value);
    return value;
  }).catch(error=>{
    if (saved && Date.now()-saved.at<6*60*60*1000) return typeof saved.value==='object'?{...saved.value,stale:true}:saved.value;
    throw error;
  }).finally(()=>pending.delete(key));
  if(sharePending)pending.set(key,running);
  return running;
}

async function sectors() {
  const boardTypes=[['industry','m:90+t:2+f:!50'],['concept','m:90+t:3+f:!50']];
  const lists=await poolMap(boardTypes,2,async ([kind,fs])=>{
    const pages=kind==='industry'?[1,2,3,4,5]:[1];
    const batches=await poolMap(pages,5,async pn=>{
      const params=new URLSearchParams({pn:String(pn),pz:'100',po:'1',np:'1',fltt:'2',invt:'2',fid:'f3',fs,fields:'f3,f6,f12,f14,f104,f105,f124,f128,f136,f140'});
      const result=await eastQuote('clist/get',params);
      return Array.isArray(result.diff)&&result.diff.length?result.diff:null;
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

const mainBoardStock=/^(?:sh60[0135]|sz00[0-3])\d{3}$/;
async function hotRanks(mainOnly=true) {
  const source=await cached('sectors-v2',50_000,sectors);
  const kindMap=new Map([...(source.industry??[]).map(row=>[row.code,'industry']),...(source.concept??[]).map(row=>[row.code,'concept'])]);
  const boards=[...(source.concept??[]).slice(0,5),...(source.industry??[]).slice(0,5)]
    .filter(row=>row?.code&&row.name).filter((row,index,list)=>list.findIndex(item=>item.code===row.code)===index);
  const loaded=await poolMap(boards,4,async board=>{
    try{return {...board,members:(await activeBoard(board.code,board.name)).members??[]};}
    catch{return {...board,members:[]};}
  });
  const associations=new Map();
  for(const board of loaded)for(const member of board.members??[]) {
    if(!stockCode.test(member.symbol)||mainOnly&&!mainBoardStock.test(member.symbol))continue;
    const list=associations.get(member.symbol)??[];
    list.push({code:board.code,name:board.name,percent:board.percent,leader:board.leader,leaderCode:board.leaderCode,leaderPercent:board.leaderPercent});
    associations.set(member.symbol,list);
  }
  let flows;
  try{flows=await fundingRanks('stock',mainOnly);}catch{flows=null;}
  const flowMap=new Map((flows?.rows??[]).filter(row=>row.symbol).map(row=>[row.symbol,row]));
  const stocks=[];
  for(const [symbol,groups] of associations) {
    const member=loaded.flatMap(board=>board.members??[]).find(row=>row.symbol===symbol);
    const flow=flowMap.get(symbol);
    const sortedGroups=[...groups].sort((a,b)=>(b.percent??-Infinity)-(a.percent??-Infinity));
    const sector=sortedGroups[0];
    stocks.push({
      symbol,code:symbol.slice(2),name:member?.name??flow?.name??symbol.slice(2),
      price:member?.price??flow?.price??null,percent:member?.percent??flow?.percent??null,
      amount:member?.amount??flow?.amount??null,main:flow?.main??null,
      sector:sector?.name??null,sectorCode:sector?.code??null,sectorPercent:sector?.percent??null,
      leader:sector?.leader??null,leaderCode:sector?.leaderCode??null,
      isLeader:!!sector?.leaderCode&&sector.leaderCode===symbol.slice(2),
      sectors:sortedGroups.slice(0,3).map(item=>item.name)
    });
  }
  for(const row of flows?.rows??[])if(row.symbol&&(!mainOnly||mainBoardStock.test(row.symbol))&&!stocks.some(item=>item.symbol===row.symbol))
    stocks.push({symbol:row.symbol,code:row.code,name:row.name,price:row.price,percent:row.percent,amount:row.amount,main:row.main,sector:null,sectorCode:null,sectorPercent:null,leader:null,leaderCode:null,isLeader:false,sectors:[]});
  const industryRows=new Map((source.industry??[]).map(row=>[row.name,row]));
  let enrichIndex=0;
  await Promise.all(Array.from({length:5},async()=>{
    while(enrichIndex<Math.min(20,stocks.length)) {
      const row=stocks[enrichIndex++];
      if(row.sector)continue;
      try {
        const profile=await company(row.symbol);
        const industry=industryRows.get(profile.industry);
        if(industry) {
          row.sector=industry.name;row.sectorCode=industry.code;row.sectorPercent=industry.percent;
          row.leader=industry.leader;row.leaderCode=industry.leaderCode;
          row.isLeader=row.leaderCode===row.code;row.sectors=[industry.name];
        } else if(profile.industry) {
          row.sector=profile.industry;row.sectors=[profile.industry];
        }
      } catch { /* Keep the row with its verified quote and flow fields. */ }
    }
  }));
  const score=row=>(Number.isFinite(row.percent)?row.percent:0)*10+(Number.isFinite(row.main)?Math.max(-10,Math.min(10,row.main/1e8)):0)+Math.log10(1+Math.max(0,row.amount??0)/1e7);
  stocks.forEach(row=>row.hotScore=Math.round(score(row)*100)/100);
  stocks.sort((a,b)=>(b.hotScore??-Infinity)-(a.hotScore??-Infinity)||(b.percent??-Infinity)-(a.percent??-Infinity)||(b.amount??-Infinity)-(a.amount??-Infinity));
  const topSectors=boards.sort((a,b)=>(b.percent??-Infinity)-(a.percent??-Infinity)).slice(0,8).map(board=>({
    code:board.code,name:board.name,kind:kindMap.get(board.code)??'concept',percent:board.percent,amount:board.amount,up:board.up,down:board.down,
    leader:board.leader,leaderCode:board.leaderCode,leaderPercent:board.leaderPercent,
    stocks:stocks.filter(row=>row.sectorCode===board.code).sort((a,b)=>(b.percent??-Infinity)-(a.percent??-Infinity)).slice(0,5).map(row=>({symbol:row.symbol,code:row.code,name:row.name,percent:row.percent,price:row.price,isLeader:row.isLeader}))
  }));
  return {date:new Date().toISOString().slice(0,10),at:new Date().toISOString(),sectors:topSectors,stocks:stocks.slice(0,20),source:'东方财富板块成分 + 资金排行',partial:loaded.some(row=>!row.members.length)};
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
function normalizeListing(row) {
  const volume=numeric(row.volume);
  return {symbol:row.symbol,code:row.code,name:row.name,price:numeric(row.trade),change:numeric(row.pricechange),percent:numeric(row.changepercent),
    previous:numeric(row.settlement),open:numeric(row.open),high:numeric(row.high),low:numeric(row.low),volume:volume===null?null:volume/100,
    amount:numeric(row.amount),date:/^\d{4}-\d{2}-\d{2}$/.test(row.date??'')?row.date:null,time:row.ticktime,board:exchangeBoard(row.symbol)};
}
async function universe(part = null) {
  const count = await cached('listing-count',3600_000,async()=>{
    const read=async()=>Number(JSON.parse(await request(`${sina}getHQNodeStockCount?node=hs_a`,'utf-8',4000)));
    return read().catch(read);
  });
  if (!Number.isInteger(count) || count<1000 || count>12000) throw Error('行情列表覆盖范围异常。');
  const totalPages=Math.ceil(count/100);
  const pageSize=8;
  const start=part===null?0:part*pageSize;
  const length=part===null?totalPages:Math.min(pageSize,totalPages-start);
  if(length<=0)throw Error('行情分页已变更，请刷新。');
  const pages=Array.from({length},(_,i)=>start+i+1);
  const batches = await poolMap(pages,6,async page=>{
    const read=async()=>{
      const rows=JSON.parse(await request(`${sina}getHQNodeData?page=${page}&num=100&sort=symbol&asc=1&node=hs_a`,'utf-8',4500));
      if(!Array.isArray(rows)||!rows.length)throw Error('分页缺失');
      return rows;
    };
    return read().catch(read);
  });
  const rows = new Map();
  for (const row of batches.flatMap(batch=>batch??[])) if (stockCode.test(row.symbol)) rows.set(row.symbol,normalizeListing(row));
  if (!rows.size && (part===null||!batches.some(Boolean))) throw Error('行情列表暂不可用。');
  return { rows:[...rows.values()],pages:batches.filter(Boolean).length,totalPages,parts:part===null?1:Math.ceil(totalPages/pageSize),providerCount:count,source:'新浪行情',at:new Date().toISOString() };
}

const eastKline='https://push2his.eastmoney.com/api/qt/stock/kline/get';
const chinaClock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'});
const eastQuoteHosts=['push2.eastmoney.com','7.push2.eastmoney.com','82.push2.eastmoney.com','push2delay.eastmoney.com'];
const boardCode=/^(?:BK\d{4,5}|(?:new_|gn_|chgn_)\w{1,25})$/;
const cycleCode={day:101,week:102,month:103,m1:1,m5:5,m15:15,m30:30,m60:60};
async function eastBars(secid,period) {
  const query=new URLSearchParams({secid,klt:String(cycleCode[period]),fqt:'0',end:'20500101',lmt:'260',fields1:'f1,f2,f3,f4,f5,f6',fields2:'f51,f52,f53,f54,f55,f56'});
  return JSON.parse(await request(`${eastKline}?${query}`,'utf-8',3900)).data?.klines?.map(row=>row.split(','));
}
async function eastQuote(path,params) {
  for(let i=0;i<eastQuoteHosts.length;i+=2) {
    try{
      return await Promise.any(eastQuoteHosts.slice(i,i+2).map(async host=>{
        const value=JSON.parse(await request(`https://${host}/api/qt/${path}?${params}`,'utf-8',3500)).data;
        if(!value)throw Error('没有返回数据');
        return value;
      }));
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
      const params=new URLSearchParams({pn:1,pz:100,po:1,np:1,fltt:2,invt:2,fid:'f3',fs:'b:'+code,fields:'f2,f3,f6,f12,f13,f14'});
      const data=await eastQuote('clist/get',params);
      const members=data?.diff?.map(row=>({symbol:`${row.f13===1?'sh':'sz'}${row.f12}`,code:row.f12,name:row.f14,price:numeric(row.f2),percent:numeric(row.f3),amount:numeric(row.f6)})).filter(row=>stockCode.test(row.symbol));
      if(members?.length)return {members,total:Math.max(members.length,numeric(data.total)??0),source:'东方财富成分股',code};
    } catch { /* Resolve the same board name below. */ }
    const found=(await Promise.allSettled([sinaSectors('industry'),sinaSectors('concept')])).flatMap(item=>item.value??[]).find(row=>row.name===name);
    if(!found)throw Error('此板块的成分股暂不可用');
    effective=found.code;
  }
  const rawCount=await request(`${sina}getHQNodeStockCount?node=${effective}`,'utf-8',4000).then(JSON.parse).catch(()=>null);
  const count=Number(rawCount);
  const pageCount=Number.isInteger(count)&&count>0?Math.min(6,Math.ceil(count/100)):1;
  const candidates=await poolMap(Array.from({length:pageCount},(_,i)=>i+1),4,async page=>{
    const read=async()=>{
      const list=JSON.parse(await request(`${sina}getHQNodeData?page=${page}&num=100&sort=symbol&asc=1&node=${effective}`,'utf-8',5200));
      if(!Array.isArray(list)||!list.length)throw Error('缺少成分股');
      return list.filter(row=>stockCode.test(row.symbol)).map(normalizeListing);
    };
    return read().catch(read);
  });
  const members=[...new Map(candidates.flatMap(batch=>batch??[]).map(row=>[row.symbol,row])).values()];
  if(!members.length)throw Error('板块成分股暂不可用');
  return {members,total:count||members.length,source:'新浪财经成分股',code:effective,partial:candidates.some(batch=>!batch),at:new Date().toISOString()};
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
  return equalWeightSeries(series);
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
export const fastPeriod = period=>period==='line'||period==='m1';
async function bars(symbol,period) {
  try { return await tencentBars(symbol,period); } catch { /* Continue with independent sources. */ }
  const market=symbol.startsWith('sh')?'1':'0';
  try {
    return parseBars(symbol,period,await eastBars(market+'.'+symbol.slice(2),period),'东方财富行情');
  } catch {
    return parseBars(symbol,period,await sinaBars(symbol,period),'新浪财经行情');
  }
}

async function fundingSeries(secid,period) {
  const query=flowParams(secid,period);
  const payload=period==='minute'?await eastQuote('stock/fflow/kline/get',query):
    JSON.parse(await request(`https://push2his.eastmoney.com/api/qt/stock/fflow/daykline/get?${query}`,'utf-8',6800)).data;
  return parseFlow(payload,period,secid);
}
async function sinaMinuteFlow(symbol) {
  const query=new URLSearchParams({daima:symbol,page:'1',num:'30'});
  const url='https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssx_ggzj_fszs?'+query;
  const [,series]=JSON.parse(await request(url,'utf-8',5500));
  const rows=[];
  for(const entry of series??[]) {
    const time=entry.opendate+' '+String(entry.ticktime).slice(0,5);
    const net=numeric(entry.netamount);
    if(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(time)&&net!==null)rows.push({time,net});
  }
  if(!rows.length)throw Error('暂无分钟资金净额。');
  rows.sort((a,b)=>a.time.localeCompare(b.time));
  return {rows,metric:'net',period:'minute',source:'新浪财经资金净额',at:new Date().toISOString()};
}
async function sinaNetFlow(kind,mainOnly) {
  const stock=kind==='stock';
  const base='https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_bkzj_';
  const method=stock?'ssggzj':'bk';
  const results=await Promise.allSettled([0,1].map(async asc=>{
    const params=new URLSearchParams({page:1,num:100,sort:'netamount',asc});
    if(stock){params.set('bankuai','');params.set('shichang','');}
    else params.set('fenlei',kind==='industry'?0:1);
    const data=JSON.parse(await request(base+method+'?'+params,'utf-8',4200));
    if(!Array.isArray(data)||!data.length)throw Error('净流入榜单暂缺');
    return data;
  }));
  const unique=new Map();
  for(const row of results.flatMap(item=>item.value??[])){
    const code=stock?row.symbol?.slice(2):row.category;
    const valid=stock?stockCode.test(row.symbol)&&(!mainOnly||/^(sh60[0135]|sz00[0-3])\d{3}$/.test(row.symbol)):boardCode.test(code);
    if(!valid||!row.name||numeric(row.netamount)===null)continue;
    const delta=numeric(stock?row.changeratio:row.avg_changeratio);
    unique.set(code,{code,symbol:stock?row.symbol:null,name:row.name,percent:delta===null?null:delta*100,
      price:stock?numeric(row.trade):null,amount:numeric(row.amount),net:numeric(row.netamount),
      main:null,large:null,extraLarge:null,visible:null,dark:null,time:null,
      leader:row.ts_name??null,leaderCode:row.ts_symbol?.slice(2)??null});
  }
  if(!unique.size)throw Error('资金排行暂时无法访问。');
  return {rows:[...unique.values()],metric:'net',partial:results.some(r=>r.status==='rejected'),source:'新浪财经资金净流入',at:new Date().toISOString()};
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
  if(!rows.size)return sinaNetFlow(kind,mainOnly);
  return {rows:[...rows.values()],partial:sets.some(item=>item.status!=='fulfilled'),source:'东方财富资金流排行',at:new Date().toISOString()};
}

export async function marketRequest(url, {splitListings=false}={}) {
  const reply=(status,body)=>({status,body});
  try {
    if(url.pathname==='/api/security-search') {
      const query=(url.searchParams.get('q')||'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
      if(!query||query.length>40||!/^[\p{L}\p{N}*._-]+$/u.test(query))return reply(400,{error:'请输入有效的股票名称、拼音或代码。'});
      return reply(200,await cached(`security-search:${query}`,300_000,()=>securitySearch(query)));
    }
    if (url.pathname==='/api/indices') return reply(200,await cached('indices',12_000,async()=>({indices:await quotes(Object.keys(indices)),source:'腾讯行情',at:new Date().toISOString()})));
    if (url.pathname==='/api/universe') {
      const part=splitListings?Number(url.searchParams.get('part')||0):null;
      if(splitListings&&(!Number.isInteger(part)||part<0||part>=15))return reply(400,{error:'行情分页无效。'});
      return reply(200,await cached('universe:'+part,110_000,()=>universe(part)));
    }
    if (url.pathname==='/api/sectors') return reply(200,await cached('sectors-v2',50_000,sectors));
    if(url.pathname==='/api/hot-ranks') {
      const mainOnly=url.searchParams.get('scope')!=='all';
      return reply(200,await cached(`hot-ranks:${mainOnly}`,35_000,()=>hotRanks(mainOnly)));
    }
    if(url.pathname==='/api/fund-ranks') {
      const kind=url.searchParams.get('kind')||'stock',mainOnly=url.searchParams.get('scope')==='main';
      if(!['stock','industry','concept'].includes(kind))return reply(400,{error:'资金榜类型无效。'});
      return reply(200,await cached(`funding-ranks:${kind}:${mainOnly}`,28_000,()=>fundingRanks(kind,mainOnly)));
    }
    if (url.pathname==='/api/fund-flow') {
      const symbol=url.searchParams.get('symbol'),code=url.searchParams.get('code');
      const period=url.searchParams.get('period')||'minute';
      if(!['minute','day'].includes(period)||!(symbol&&stockCode.test(symbol)||code&&/^BK\d{4,5}$/.test(code)))return reply(400,{error:'请选择沪深股票或东方财富板块。'});
      const secid=symbol&&stockCode.test(symbol)?`${symbol.startsWith('sh')?'1':'0'}.${symbol.slice(2)}`:`90.${code}`;
      if(period==='minute'&&stockCode.test(symbol)&&url.searchParams.get('fallback')==='net') {
        const totals=await cached('sina-minute:'+symbol,25000,()=>sinaMinuteFlow(symbol)).catch(()=>null);
        if(totals&&!totals.stale)return reply(200,totals);
      }
      return reply(200,await cached(`funding:${secid}:${period}`,period==='minute'?25_000:75_000,()=>fundingSeries(secid,period)));
    }
    if(url.pathname==='/api/board') {
      const code=url.searchParams.get('code')||'',name=(url.searchParams.get('name')||'').slice(0,60);
      if(!boardCode.test(code))return reply(400,{error:'板块代码无效'});
      if(url.searchParams.get('part')==='bars')return reply(200,await cached(`board-bars:${code}:${name}`,180_000,()=>boardSeries(code,name)));
      return reply(200,await cached(`board-members:${code}:${name}`,60_000,()=>activeBoard(code,name)));
    }
    if(url.pathname==='/api/auction') {
      const symbols=[...new Set((url.searchParams.get('symbols')||'').split(',').filter(Boolean))];
      if(!symbols.length||symbols.length>36||!symbols.every(symbol=>stockCode.test(symbol)))return reply(400,{error:'每批最多查询 36 只沪深股票'});
      const rows=await poolMap(symbols,8,async symbol=>({symbol,...await cached(`auction:${symbol}`,120_000,()=>auctionPrint(symbol))}));
      return reply(200,{rows:rows.filter(Boolean),requested:symbols.length,at:new Date().toISOString()});
    }
    if (url.pathname==='/api/quotes') {
      const symbols=[...new Set((url.searchParams.get('symbols')||'').split(',').filter(Boolean))].sort();
      if(!symbols.length || symbols.length>50 || !symbols.every(validSymbol)) return reply(400,{error:'请选择有效证券代码，每批最多 50 只。'});
      return reply(200,await cached(`quotes:${symbols.join(',')}`,9_000,async()=>({quotes:await quotes(symbols),source:'腾讯行情',at:new Date().toISOString()})));
    }
    if (url.pathname==='/api/context') {
      const symbol=url.searchParams.get('symbol')||'';
      if(!stockCode.test(symbol)) return reply(400,{error:'行业和公告查询需要沪深股票代码。'});
      const [profile,news]=await Promise.allSettled([
        cached(`company:${symbol}`,6*60*60_000,()=>company(symbol)),cached(`reports:${symbol}`,110_000,()=>reports(symbol))
      ]);
      if(profile.status==='rejected'&&news.status==='rejected')throw Error('行业、新闻和公告暂不可用');
      return reply(200,{profile:profile.value??null,news:news.value??null});
    }
    if (url.pathname==='/api/quote' || url.pathname==='/api/bars') {
      const symbol=url.searchParams.get('symbol')||'';
      if (!validSymbol(symbol)) return reply(400,{error:'请输入有效的沪深证券或指数代码。'});
      if (url.pathname==='/api/quote') return reply(200,await cached(`quote:${symbol}`,750,async()=>({quote:(await quotes([symbol]))[0],source:'腾讯行情',at:new Date().toISOString()})));
      const period=url.searchParams.get('period')||'day';
      if (period!=='line' && !Object.hasOwn(sessions,period)) return reply(400,{error:'无效的行情周期。'});
      if(period==='day'&&url.searchParams.get('capital')==='1'&&stockCode.test(symbol)) {
        return reply(200,await cached(`formula-bars:${symbol}`,20_000,()=>formulaBars(symbol)));
      }
      return reply(200,await cached(`${symbol}:${period}`,fastPeriod(period)?750:period==='day'?20_000:18_000,()=>period==='line'?timeline(symbol):bars(symbol,period)));
    }
    return reply(404,{error:'页面不存在。'});
  } catch (failure) { return reply(502,{error:failure.message || '行情连接暂不可用。'}); }
}

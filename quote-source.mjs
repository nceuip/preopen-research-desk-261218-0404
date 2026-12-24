const tencent = 'https://web.ifzq.gtimg.cn/appstock/app/';
const indices = {
  sh000001:'上证指数', sz399001:'深证成指', sz399006:'创业板指',
  sh000300:'沪深300', sh000688:'科创50', sh000905:'中证500'
};
const stockCode = /^(?:sh(?:60[0135]|68[89])|sz(?:00[0-3]|30[01]))\d{3}$/;
const fundCode = /^(?:sh5|sz1)\d{5}$/;
const validSymbol = symbol => stockCode.test(symbol) || fundCode.test(symbol) || Object.hasOwn(indices,symbol);
const numeric = value => value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value);

async function request(url, encoding='utf-8', timeout=8500) {
  const host = new URL(url).hostname;
  const referer = host.endsWith('sina.com.cn') ? 'https://finance.sina.com.cn/' : host.endsWith('eastmoney.com') ? 'https://data.eastmoney.com/' : 'https://gu.qq.com/';
  const options=typeof document==='undefined'?{headers:{Referer:referer,'User-Agent':'Mozilla/5.0'}}:{cache:'no-store'};
  const response = await fetch(url,{signal:AbortSignal.timeout(timeout),...options});
  if (!response.ok) throw Error(`行情源返回 HTTP ${response.status}`);
  return new TextDecoder(encoding).decode(await response.arrayBuffer());
}
function quoteFields(values,symbol) {
  const n = i=>numeric(values[i]);
  const time = values[30] || '';
  const lots = value=>value!==null && /^sh68[89]/.test(symbol)?value/100:value;
  const levels = i=>Array.from({length:5},(_,j)=>[n(i+2*j),n(i+2*j+1)]).filter(([price])=>price>0);
  return { symbol,code:symbol.slice(2),name:values[1],price:n(3),previous:n(4),open:n(5),volume:lots(n(36)??n(6)),
    change:n(31),percent:n(32),high:n(33),low:n(34),amount:n(57)!==null?n(57)*10000:(n(37)!==null?n(37)*10000:null),
    turnover:n(38),pe:n(39),amplitude:n(43),floatCap:n(44),cap:n(45),pb:n(46),upper:n(47)>0?n(47):null,
    lower:n(48)>0?n(48):null,volumeRatio:n(49),bids:levels(9),asks:levels(19),
    shareCount:n(72)>0?n(72):null, peStatic:n(53)>0?n(53):null, imbalance:Math.abs(n(74)??999)<=100?n(74):null,
    date:time.length>=14?`${time.slice(0,4)}-${time.slice(4,6)}-${time.slice(6,8)}`:'',
    time:time.length>=14?`${time.slice(8,10)}:${time.slice(10,12)}:${time.slice(12,14)}`:''};
}

function flowParams(secid,period) {
  return new URLSearchParams({secid,klt:period==='minute'?'1':'101',lmt:'241',
    fields1:'f1,f2,f3,f7',fields2:'f51,f52,f53,f54,f55,f56'});
}
function parseFlow(payload,period,secid) {
  if(payload?.code && String(payload.code)!==secid.split('.')[1])throw Error('资金代码不匹配');
  const rows=[];
  for(const row of payload?.klines??[]){
    const [time,...fields]=row.split(',');
    const [main,small,medium,large,extraLarge]=fields.map(numeric);
    if(/^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?$/.test(time)&&main!==null)rows.push({time,main,small,medium,large,extraLarge,visible:null,dark:null});
  }
  if(!rows.length)throw Error('行情源暂未返回该证券或板块的资金走势。');
  return {name:payload.name,rows,period,source:'东方财富资金流',at:new Date().toISOString()};
}

async function quotes(symbols) {
  const content = await request(`https://qt.gtimg.cn/q=${symbols.join(',')}`,'gb18030',4500);
  const list = [...content.matchAll(/v_([a-z]{2}\d{6})="([^"\r\n]+)"/g)]
    .map(([,symbol,line])=>quoteFields(line.split('~'),symbol)).filter(item=>symbols.includes(item.symbol) && item.name && (item.price>0 || item.previous>0));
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
function barFrom(raw,minute,volumeMultiplier=1) {
  const [key,o,c,h,l,v] = raw;
  const [open,close,high,low,volume]=[o,c,h,l,v].map(numeric);
  if (!(low>0 && high>=Math.max(open,close) && low<=Math.min(open,close) && open>0 && close>0)) return null;
  const time=minute && /^\d{12,14}$/.test(key) ? `${key.slice(0,4)}-${key.slice(4,6)}-${key.slice(6,8)} ${key.slice(8,10)}:${key.slice(10,12)}` : key;
  return {time,open,high,low,close,volume:volume===null?null:volume*volumeMultiplier};
}

async function chartRequest(url) {
  for(const host of ['ifzq.gtimg.cn','web.ifzq.gtimg.cn']) {
    try {
      const data=JSON.parse(await request(url.replace('web.ifzq.gtimg.cn',host),'utf-8',3000));
      if(data?.data&&Object.keys(data.data).length)return data;
    } catch { /* Try the second Tencent endpoint. */ }
  }
  throw Error('腾讯行情未返回图表。');
}
async function tencentBars(symbol,period) {
  const minute=period.startsWith('m') && period!=='month';
  let url = `${tencent}fqkline/get?param=${symbol},${period},,,${period==='day'?260:160},`;
  if (minute) url=`https://web.ifzq.gtimg.cn/appstock/app/kline/mkline?param=${symbol},${period},,240`;
  const payload=await chartRequest(url);
  const rows=payload.data?.[symbol]?.[period];
  return parseBars(symbol,period,rows,'腾讯行情');
}
function parseBars(symbol,period,rows,source) {
  const minute=period.startsWith('m') && period!=='month';
  if (!Array.isArray(rows) || !rows.length) throw Error('此代码或周期没有返回 K 线。');
  const volumeMultiplier=source==='腾讯行情'&&/^sh68[89]/.test(symbol)?0.01:1;
  const valid = [...new Map(rows.map(row=>barFrom(row,minute,volumeMultiplier)).filter(Boolean).map(bar=>[bar.time,bar])).values()].sort((a,b)=>a.time.localeCompare(b.time));
  if (!valid.length) throw Error('行情源没有返回有效 K 线。');
  return {bars:valid,source,period, at:new Date().toISOString()};
}
async function timeline(symbol) {
  const payload=await chartRequest(`${tencent}minute/query?code=${symbol}`);
  const body=payload.data?.[symbol]?.data;
  if (!Array.isArray(body?.data)) throw Error('分时行情暂不可用。');
  let previous=0, previousAmount=0;
  const points=[];
  for (const line of body.data) {
    const [clock,p,v,a]=line.split(' ');
    const price=numeric(p), raw=numeric(v), amount=numeric(a);
    const value=raw!==null&&/^sh68[89]/.test(symbol)?raw/100:raw;
    if (!/^\d{4}$/.test(clock) || !(price>0) || !(value>=0)) continue;
    points.push({time:`${clock.slice(0,2)}:${clock.slice(2,4)}`,close:price,volume:Math.max(0,value-previous),amount:amount>0?Math.max(0,amount-previousAmount):null,average:amount>0 && value>0 && !Object.hasOwn(indices,symbol)?amount/(value*100):null});
    previous=value;
    if(amount>0)previousAmount=amount;
  }
  if (!points.length) throw Error('分时行情暂不可用。');
  const date=String(body.date||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
  return {bars:points,date,source:'腾讯行情',period:'line',at:new Date().toISOString()};
}


function equalWeightSeries(series) {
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

export {equalWeightSeries,indices,stockCode,validSymbol,numeric,request,quotes,poolMap,exchangeBoard,barFrom,parseBars,tencentBars,timeline,flowParams,parseFlow};

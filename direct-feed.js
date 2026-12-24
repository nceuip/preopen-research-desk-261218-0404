// Compiled with the same Tencent quote and K-line parsers as the server.
const directoryKey='research-listed-symbols';
let symbols=initialSymbols;
let checked=0;
try {
  const saved=JSON.parse(localStorage.getItem(directoryKey));
  if(saved?.symbols?.length>=4500&&saved.symbols.every(code=>stockCode.test(code))) {
    symbols=saved.symbols;
    checked=saved.at;
  }
} catch { /* Use the release's symbol list until the next successful refresh. */ }

async function updateDirectory(read) {
  if(Date.now()-checked<6*3600_000)return;
  checked=Date.now()-5*3600_000;
  const value=await read();
  if(value.stale||value.pages!==value.totalPages||value.rows?.length<4500)return;
  const next=[...new Set(value.rows.map(row=>row.symbol).filter(code=>stockCode.test(code)))].sort();
  if(next.length<4500)return;
  symbols=next;
  checked=Date.now();
  localStorage.setItem(directoryKey,JSON.stringify({symbols,at:checked}));
}

async function listings() {
  const tickers=symbols;
  const groups=[];
  for(let i=0;i<tickers.length;i+=400)groups.push(tickers.slice(i,i+400));
  const parts=await poolMap(groups,4,async group=>{
    try { return await quotes(group); } catch { return quotes(group); }
  });
  const unique=new Map();
  for(const part of parts)for(const quote of part??[])unique.set(quote.symbol,quote);
  const missing=tickers.filter(symbol=>!unique.has(symbol));
  if(missing.length>500)throw Error('部分报价批次超时。');
  if(missing.length){
    const retry=await quotes(missing).catch(()=>[]);
    for(const quote of retry)unique.set(quote.symbol,quote);
  }
  const rows=[...unique.values()].map(({symbol,code,name,price,change,percent,previous,open,high,low,volume,amount,date,time})=>
    ({symbol,code,name,price,change,percent,previous,open,high,low,volume,amount,date,time,board:exchangeBoard(symbol)}));
  return {rows,source:'腾讯行情',pages:rows.length,totalPages:tickers.length,providerCount:tickers.length,at:new Date().toISOString()};
}
async function read(path,params) {
  if(path==='fund-flow'&&params.period==='minute'&&stockCode.test(params.symbol)){
    const secid=(params.symbol.startsWith('sh')?'1.':'0.')+params.symbol.slice(2);
    const query=flowParams(secid,'minute');
    const raw=await request('https://push2.eastmoney.com/api/qt/stock/fflow/kline/get?'+query,'utf-8',3500);
    return parseFlow(JSON.parse(raw).data,'minute',secid);
  }
  if(path==='universe')return listings();
  if(path==='bars'){
    const {symbol,period='day'}=params;
    if(!validSymbol(symbol)||!['day','week','month','m1','m5','m15','m30','m60','line'].includes(period))throw Error('无效周期');
    if(period==='line')return timeline(symbol);
    const data=await tencentBars(symbol,period);
    if(params.capital==='1'){
      const [q]=await quotes([symbol]);
      if(!(q.shareCount>0))throw Error('缺少流通股本。');
      data.capitalLots=q.shareCount/100;
    }
    return data;
  }
  const list=path==='indices'?Object.keys(indices):path==='quote'?[params.symbol]:params.symbols.split(',');
  if(!list.length||list.length>50||!list.every(validSymbol))throw Error('无效代码');
  const values=await quotes(list);
  if(values.length!==new Set(list).size)throw Error('证券报价不完整。');
  const field=path==='quote'?'quote':path==='indices'?'indices':'quotes';
  return {[field]:path==='quote'?values[0]:values,source:'腾讯行情',at:new Date().toISOString()};
}
async function boardHistory(members) {
  const stocks=[...members].sort((a,b)=>a.code.localeCompare(b.code)).slice(0,12);
  const series=await poolMap(stocks,4,async row=>{
    if(!stockCode.test(row.symbol))return null;
    return (await tencentBars(row.symbol,'day')).bars.slice(-135);
  });
  return equalWeightSeries(series.filter(rows=>rows?.length>=20));
}
return {read,updateDirectory,boardHistory};

import Technical from './technical.js';

const source='模拟行情';
const date='2026-12-01';
const time='15:00:00';
const at=`${date}T${time}+08:00`;
const codes=['sh000001','sz399001','sz399006','sh000300','sh000688','sh000905'];
const sampleSymbols=Array.from({length:45},(_,i)=>`${['sh600','sz000','sz300'][i%3]}${950+i}`);
const groups=[['BK9001','智能制造样本'],['BK9002','新能源样本'],['BK9003','软件服务样本']];
const known=new Set([...codes,...sampleSymbols]);
const sessions=new Set(['line','day','week','month','m1','m5','m15','m30','m60']);
const rounded=value=>Math.round(value*100)/100;
const getBars=(symbol,period)=>{
  const scale=codes.includes(symbol)||symbol.startsWith('BK')?205+(symbol.charCodeAt(5)||0):1;
  const rows=Technical.demoBars(symbol,period).map(bar=>({...bar,
    close:rounded(bar.close*scale),open:bar.open==null?null:rounded(bar.open*scale),
    high:bar.high==null?null:rounded(bar.high*scale),low:bar.low==null?null:rounded(bar.low*scale),
    average:bar.average==null?null:rounded(bar.average*scale),volume:Math.round(bar.volume)}));
  return {bars:rows,date,source,at,period};
};
const quoteMap=new Map([...known].map((symbol,i)=>{
  const {bars}=getBars(symbol,'day');
  const {close:price,high,low,volume}=bars.at(-1),previous=bars.at(-2).close;
  const name=codes.includes(symbol)?'模拟指数':`行情样本 ${String(i-codes.length+1).padStart(2,'0')}`;
  const board=symbol.startsWith('sh')?'沪市主板':symbol.startsWith('sz30')?'创业板':'深市主板';
  const levels=direction=>Array.from({length:5},(_,step)=>[rounded(price+direction*.01*(step+1)),280+step*185]);
  return [symbol,{symbol,code:symbol.slice(2),name,board,price,previous,high,low,volume,
    open:rounded(previous*(1+(i%8-2)/100)),change:rounded(price-previous),percent:100*(price/previous-1),
    amount:Math.round(price*volume*100),bids:levels(-1),asks:levels(1),date,time,source,upper:rounded(previous*1.1),lower:rounded(previous*.9)}];
}));
const rows=sampleSymbols.map(symbol=>quoteMap.get(symbol));
const groupRows=id=>rows.filter((_,i)=>i%groups.length===groups.findIndex(([code])=>code===id));
const summaries=groups.map(([code,name])=>{
  const stocks=groupRows(code);
  const leader=[...stocks].sort((a,b)=>b.percent-a.percent)[0];
  return {code,name,percent:stocks.reduce((sum,item)=>sum+item.percent,0)/stocks.length,up:stocks.filter(item=>item.percent>0).length,down:stocks.filter(item=>item.percent<0).length,leader:leader.name,leaderCode:leader.code,leaderPercent:leader.percent};
});
const unavailable={error:'此证券、周期或功能没有演示数据。'};

export function sampleFeed(route,params) {
  const symbol=params.get('symbol'), period=params.get('period')??'day';
  if(route==='universe')return {rows,source,at,pages:1,totalPages:1};
  if(route==='indices')return {indices:codes.map(code=>quoteMap.get(code)),source,at};
  if(route==='quote')return known.has(symbol)?{quote:quoteMap.get(symbol),source,at}:unavailable;
  if(route==='quotes')return {quotes:(params.get('symbols')??'').split(',').slice(0,50).map(key=>quoteMap.get(key)).filter(Boolean),source,at};
  if(route==='bars')return known.has(symbol)&&sessions.has(period)?getBars(symbol,period):unavailable;
  if(route==='sectors')return {concept:summaries,industry:summaries,sourceMap:{concept:source,industry:source},at:Date.parse(at)};
  if(route==='board') {
    const code=params.get('code');
    if(!groups.some(([key])=>key===code))return unavailable;
    if(params.get('part')==='bars')return getBars(code,'day');
    const members=groupRows(code);
    return {members,total:members.length,source,at};
  }
  if(route==='context') {
    const index=sampleSymbols.indexOf(symbol);
    return index<0?unavailable:{profile:{industry:groups[index%groups.length][1]},news:{items:[]}};
  }
  if(route==='auction')return {rows:[],at,source};
  return unavailable;
}

import {isDeepStrictEqual} from 'node:util';
import MarketCheck from './market-check.js';

function apiBase(input){
  const url=new URL(input);
  const local=url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if((!local&&url.protocol!=='https:')||url.username||url.password||url.search||url.hash)throw Error();
  url.pathname=url.pathname.replace(/\/?$/,'/');
  return url;
}
function usage(){
  console.error('用法  npm run check:market -- https://你的行情服务/api/');
  console.error('对照  npm run check:market -- --compare http://127.0.0.1:60391/api/ https://你的行情服务/api/ sh603305');
  process.exit(1);
}
function items(rows, fields){
  if(!Array.isArray(rows)||!rows.length)throw Error('未返回可比较的数据。');
  return rows.map(row=>fields.map(field=>row[field]??null));
}
function namedRows(rows,fields){
  return items(rows,fields).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
}
async function compare([local,remote],symbol){
  const quotes=['symbol','name','price','percent','date','time'];
  const funds=['code','name','time','main','large','extraLarge','visible','dark'];
  const checks=[
    ['指数','indices',{},value=>namedRows(value.indices,quotes)],
    ['个股列表','universe',{},value=>namedRows(value.rows,quotes)],
    ['个股报价及五档','quote',{symbol},value=>{
      if(value.quote?.symbol!==symbol||!value.quote.name||!(value.quote.price>0)||!value.quote.date||!value.quote.time)throw Error('未返回有效个股及报价时间。');
      return items([value.quote],[...quotes,'bids','asks']);
    }],
    ...[['line','分时'],['m1','一分钟 K 线'],['day','日 K']].map(([period,label])=>[label,'bars',{symbol,period},value=>items(value.bars,['time','open','high','low','close','volume'])]),
    ...[['stock','个股资金榜'],['industry','行业资金榜'],['concept','概念资金榜']].map(([kind,label])=>[label,'fund-ranks',{kind,scope:'all'},value=>{
      const rows=namedRows(value.rows,funds);
      if(!rows.some(row=>Number.isFinite(row[3])))throw Error('未返回主力资金。');
      return rows;
    }])
  ];
  const report=await Promise.all(checks.map(async ([label,route,params,project])=>{
    for(let attempt=0;attempt<2;attempt++){
      try{
        const [desktop,website]=await Promise.all([local,remote].map(url=>MarketCheck.readAt(url,route,params,29_000).then(project)));
        if(isDeepStrictEqual(desktop,website))return {label,ok:true,detail:`${desktop.length} 条一致`};
      }catch(error){return {label,ok:false,detail:error.message};}
    }
    return {label,ok:false,detail:'字段或快照时间不同，请复核报价时间。'};
  }));
  for(const row of report)console.log(`${row.ok?'一致':'待核对'}  ${row.label}  ${row.detail}`);
  if(report.some(row=>!row.ok))process.exitCode=1;
}
if(process.argv[2]==='--compare'){
  const symbol=process.argv[5]??'sh603305';
  let urls;
  try{urls=[apiBase(process.argv[3]),apiBase(process.argv[4])];}catch{usage();}
  if(!/^(sh|sz)\d{6}$/.test(symbol))usage();
  await compare(urls,symbol);
}else{
  let url;
  try{url=apiBase(process.argv[2]);}catch{usage();}
  const result=await MarketCheck.run((route,params)=>MarketCheck.readAt(url,route,params));
  for(const {ok,label,detail} of result.items)console.log(`${ok?'通过':'缺失'}  ${label}  ${detail}`);
  console.log(result.complete?'所检查字段均有数据。':result.canConnect?'基础报价可用，部分字段或功能待补。':'基础行情尚未接通。');
  if(!result.canConnect)process.exitCode=1;
}

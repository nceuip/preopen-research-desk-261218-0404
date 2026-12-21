const MarketCheck=(()=>{
  const stockSymbol=/^(?:sh(?:60[0135]|68[89])|sz(?:00[0-3]|30[01]))\d{3}$/;
  const knownName=name=>typeof name==='string'&&name.trim()&&!/样本|模拟|虚构/.test(name);
  const price=value=>Number.isFinite(value)&&value>0;
  const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(value??'');
  const time=value=>/^\d{2}:\d{2}:\d{2}$/.test(value??'');
  const timestamp=value=>date(value?.date)&&time(value?.time)&&Number.isFinite(Date.parse(`${value.date}T${value.time}+08:00`));
  const describe=quote=>`${quote.name} · ${quote.date} ${quote.time}（北京时间）`;
  function requireValue(value, message) {
    if(!value)throw Error(message);
    return value;
  }
  async function combineListings(first,readPart) {
    if(!Number.isInteger(first.parts)||first.parts<=1)return first;
    if(first.parts>15)throw Error('行情分页超出预期。');
    const rest=await Promise.allSettled(Array.from({length:first.parts-1},(_,index)=>readPart(index+1)));
    const chunks=[first,...rest.map(part=>part.value).filter(part=>part?.totalPages===first.totalPages)];
    const rows=new Map();
    for(const part of chunks)for(const row of part.rows)rows.set(row.symbol,row);
    if(!rows.size)throw Error('行情列表暂不可用。');
    return {...first,rows:[...rows.values()],pages:chunks.reduce((sum,part)=>sum+part.pages,0),
      stale:chunks.some(part=>part.stale),at:chunks.map(part=>part.at).sort()[0]};
  }
  async function readAt(base,route,params={},limit=25000) {
    const target=new URL(route,base);
    target.search=new URLSearchParams(params);
    const response=await fetch(target,{cache:'no-store',signal:AbortSignal.timeout(limit)});
    if(!response.ok)throw Error(`服务返回 HTTP ${response.status}。`);
    try{
      const data=await response.json();
      if(route==='universe'&&params.part==null)return combineListings(data,part=>readAt(base,route,{part},limit));
      return data;
    }
    catch{throw Error('服务未返回 JSON 行情数据。');}
  }
  async function run(read) {
    async function check(label, task) {
      try{return {label,ok:true,...await task()};}
      catch(error){
        const timedOut=error.name==='TimeoutError'||error.name==='AbortError';
        const blocked=error instanceof TypeError;
        return {label,ok:false,detail:timedOut?'请求超时。':blocked?'无法访问服务。请检查服务地址、网络和网页跨域设置。':error.message};
      }
    }
    const [list,index]=await Promise.all([
      check('沪深股票列表',async()=>{
        const value=await read('universe');
        const rows=Array.isArray(value?.rows)?value.rows:[];
        const stocks=rows.filter(row=>stockSymbol.test(row?.symbol??'')&&row.code===row.symbol.slice(2)&&knownName(row.name)&&price(row.price)&&Number.isFinite(row.percent));
        requireValue(stocks.length,'缺少有效的证券名称、代码、价格或涨跌幅。');
        const symbol=(stocks.find(row=>row.symbol==='sh600519')??stocks.find(row=>row.amount>0)??stocks[0]).symbol;
        return {symbol,detail:`${stocks.length} 只股票有有效名称、价格和涨跌幅`};
      }),
      check('指数与报价时间',async()=>{
        const value=await read('indices');
        const row=value?.indices?.find?.(item=>item?.symbol==='sh000001'&&price(item.price)&&Number.isFinite(item.percent)&&timestamp(item));
        requireValue(row&&knownName(row.name),'缺少上证指数报价或交易时间。');
        return {detail:describe(row)};
      })
    ]);
    const symbol=list.symbol;
    const quote=check('个股报价与五档',async()=>{
      requireValue(symbol,'需要先取得有效个股代码。');
      const value=await read('quote',{symbol});
      const row=value?.quote;
      requireValue(row?.symbol===symbol&&knownName(row.name)&&price(row.price)&&Number.isFinite(row.percent)&&timestamp(row),'缺少个股名称、价格、涨跌幅或交易时间。');
      const levels=book=>Array.isArray(book)&&book.some(level=>Array.isArray(level)&&price(level[0])&&Number.isFinite(level[1]));
      return {detail:`${describe(row)}${levels(row.bids)||levels(row.asks)?' · 有盘口档位':' · 五档暂缺'}`,book:levels(row.bids)||levels(row.asks)};
    });
    const bars=([period,label])=>check(label,async()=>{
      requireValue(symbol,'需要先取得有效个股代码。');
      const params=period==='day'?{symbol,period,capital:'1'}:{symbol,period};
      const value=await read('bars',params);
      const rows=Array.isArray(value?.bars)?value.bars:[];
      requireValue(rows.some(row=>row?.time&&price(row.close)&&(period==='line'||[row.open,row.high,row.low].every(price))),'缺少有效的价格序列。');
      return {detail:`${rows.length} 条${period==='day'?(price(value.capitalLots)?' · 已返回流通股本':' · 流通股本暂缺'):''}`,capital:period!=='day'||price(value.capitalLots)};
    });
    const funds=([kind,label])=>check(label,async()=>{
      const value=await read('fund-ranks',{kind,scope:'all'});
      const rows=Array.isArray(value?.rows)?value.rows:[];
      if(value.metric==='net'&&rows.some(row=>knownName(row?.name)&&Number.isFinite(row.net))){
        return {detail:`${rows.length} 条总净流入 · 资金日期与主力、暗盘字段暂缺`,dark:false};
      }
      const valid=rows.filter(row=>knownName(row?.name)&&Number.isFinite(row.main)&&/^\d{4}-\d{2}-\d{2}/.test(row.time??''));
      requireValue(valid.length,'缺少带交易日期的主力资金。');
      const dark=valid.some(row=>Number.isFinite(row.dark));
      return {detail:`${valid.length} 条主力资金 · ${dark?'有暗盘数据':'暗盘字段暂缺'}`,dark};
    });
    const [individual,...extras]=await Promise.all([
      quote,...[['line','分时走势'],['m1','一分钟 K 线'],['day','日 K 与流通股本']].map(bars),
      ...[['stock','个股资金榜'],['industry','行业资金榜'],['concept','概念资金榜']].map(funds)
    ]);
    const items=[list,index,individual,...extras];
    return {items,canConnect:list.ok&&index.ok&&individual.ok,complete:items.every(item=>item.ok&&item.book!==false&&item.capital!==false&&item.dark!==false)};
  }
  return {readAt,run,combineListings};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=MarketCheck;

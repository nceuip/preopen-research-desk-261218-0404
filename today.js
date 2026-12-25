const TodayBuy=(()=>{
  const active=()=>view==='strategy'&&Screener.state.tab==='today';
  const mainBoard=/^(?:sh60[0135]|sz00[0-3])\d{3}$/;
  const minScore=75;
  const shares=100;
  const version=2;
  const windowStart='14:55';
  const windowEnd='14:57';
  const closeTime='15:00';
  const sampleDays=20;
  const minimumDays=15;
  const minimumTrades=30;
  const minimumWinRate=.6;
  const clockMinutes=time=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
  const num=Live.fmt;
  const shanghai=stamp=>Date.parse(stamp.replace(' ','T')+'+08:00');
  const age=(now,stamp)=>(shanghai(now)-Date.parse(stamp))/1000;
  const within=(elapsed,seconds)=>elapsed>=-5&&elapsed<=seconds;
  const windowOpen=now=>now.slice(11,16)>=windowStart&&now.slice(11,16)<windowEnd&&Live.marketSession(now)==='连续竞价时段';
  const isMain=row=>mainBoard.test(row.symbol)&&row.name&&!/^(?:S?\*?ST|退|N|C)|退市|样本|模拟/i.test(row.name.trim());
  let state={last:0,busy:false,report:null,message:'',error:''};
  let sequence=0;
  const log=()=>Array.isArray(data.todayLog)?data.todayLog.filter(entry=>entry?.day&&Array.isArray(entry.rows)
    &&entry.rows.every(row=>mainBoard.test(row?.symbol)&&Number.isSafeInteger(row.cost))):[];
  function verifiedHistory(beforeDay) {
    const batches=log().filter(entry=>entry.version===version&&entry.day<beforeDay)
      .sort((a,b)=>b.day.localeCompare(a.day)).slice(0,sampleDays);
    const rows=batches.flatMap(entry=>entry.rows);
    const settled=row=>row.cost>0&&row.result?.day<=beforeDay&&Number.isFinite(row.result.net);
    const measured=rows.filter(settled);
    const wins=measured.filter(row=>row.result.net>0).length;
    const days=new Set(batches.filter(entry=>entry.rows.some(settled)).map(entry=>entry.day)).size;
    const winRate=rows.length?wins/rows.length:null;
    const mean=measured.length?measured.reduce((sum,row)=>sum+100*row.result.net/row.cost,0)/measured.length:null;
    const ready=measured.length>=minimumTrades&&days>=minimumDays&&winRate>=minimumWinRate&&mean>0;
    return {sample:measured.length,signals:rows.length,wins,days,winRate,mean,ready};
  }
  const ticker=row=>`<button class="ticker" data-symbol="${e(row.symbol)}"><strong>${e(row.name)}</strong><small class="mono">${e(row.symbol.slice(2))}</small></button>`;
  const money=value=>Number.isFinite(value)?(value>0?'+':'')+(Math.abs(value)>=1e8?num(value/1e8)+' 亿':num(value/1e4,1)+' 万'):'—';
  const quoteAge=(now,q)=>(shanghai(now)-shanghai(q.date+' '+q.time))/1000;
  const vwap=q=>q.amount/(q.volume*100);
  const position=q=>(q.price-q.low)/(q.high-q.low);
  const tickPrice=(price,ticks)=> (Math.round(price*100)+ticks)/100;
  function tradeLevels(q,rate,entryPrice=q.price) {
    const buy={symbol:q.symbol,price:entryPrice,time:q.date,shares,side:'buy'};
    const fee=Portfolio.estimateFees(buy,rate);
    if(!fee)return null;
    const cost=Math.round(entryPrice*100)*shares+Math.round(fee.fee*100);
    const priceFor=cents=>Portfolio.exitPrice({...buy,cost:cents/100},q.date,rate,2);
    const even=priceFor(cost);
    return even?{entryPrice,cost,even}:null;
  }
  function phase(now,day) {
    const time=now.slice(11,16);
    if(day!==now.slice(0,10)||time>=closeTime||Live.marketSession(now)==='休市')return '收盘复盘';
    if(time>=windowEnd)return '收盘集合竞价';
    return windowOpen(now)?'尾盘筛选':'盘中预览';
  }
  function marketState(now,index,snapshot) {
    const day=index.date;
    const formal=phase(now,day)==='尾盘筛选';
    const valid=Terminal.universeRows().filter(row=>isMain(row)&&row.price>0&&row.amount>0&&Number.isFinite(row.percent)
      &&(!row.date||row.date===day)&&(!formal||within(quoteAge(now,{date:day,time:row.time}),210)));
    const breadth=valid.length?valid.filter(row=>row.percent>0).length/valid.length:0;
    let reason='';
    if(!snapshot||snapshot.stale||index.stale||valid.length<1000||!(snapshot.pages>=snapshot.totalPages*.85))reason='行情覆盖不足，暂停正式筛选';
    else if(formal&&(!within(age(now,snapshot.at),210)||!within(quoteAge(now,index),90)))reason='市场行情时间滞后，等待更新';
    else if(breadth<.5||index.percent<-.3)reason='市场偏弱，暂停入选';
    return {day,formal,valid,breadth,index,reason};
  }
  function priceFilter(q) {
    const avg=vwap(q);
    return isMain(q)&&q.amount>=1e8&&q.high>q.low&&q.low>0&&q.open>0&&q.previous>0&&q.volume>0
      &&q.percent>=.3&&q.percent<=5&&q.price<=q.high&&q.price>=q.low&&position(q)>=.55
      &&avg>=q.low-.01&&avg<=q.high+.01&&q.price>=avg&&q.price<=avg*1.025;
  }
  async function hotPool(market,now) {
    const listing=Live.state.sectors;
    const sectors=listing&&!listing.stale&&within(age(now,listing.at),75)?listing:await Live.api('sectors',{},16000);
    if(sectors.stale||market.formal&&!within(age(Live.clock(),sectors.at),150))throw Error('热点榜时间滞后，请稍后更新。');
    const boards=['industry','concept'].flatMap(kind=>(sectors[kind]??[]).filter(b=>b.percent>0&&b.name&&b.code).slice(0,4));
    const bySymbol=new Map(market.valid.map(row=>[row.symbol,row]));
    const results=await Promise.allSettled(boards.map(async board=>{
      const payload=await Live.api('board',{name:board.name,code:board.code},14000);
      if(payload.stale||!payload.members?.length)throw Error('成分数据暂缺');
      const members=[...new Set(payload.members.map(row=>row.symbol))].map(code=>bySymbol.get(code)).filter(Boolean);
      const up=members.filter(row=>row.percent>0).length;
      const mean=members.reduce((sum,row)=>sum+row.percent,0)/members.length;
      return {...board,members,mean,breadth:up/members.length,partial:payload.partial||payload.total>payload.members.length};
    }));
    const loaded=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
    if(boards.length&&!loaded.length)throw Error('暂时无法核验热点板块的成分股，请重新扫描。');
    const hot=loaded.filter(b=>b.members.length>=5&&b.mean>=.5&&b.breadth>=.5).sort((a,b)=>b.mean-a.mean);
    const pool=new Map();
    for(const board of hot)for(const stock of board.members) {
      if(!pool.has(stock.symbol)&&priceFilter(stock))pool.set(stock.symbol,{stock,board});
    }
    const selected=[...pool.values()].sort((a,b)=>b.stock.amount-a.stock.amount||a.stock.symbol.localeCompare(b.stock.symbol)).slice(0,24);
    return {selected,hot,checked:loaded.length,total:boards.length,partial:loaded.some(b=>b.partial)};
  }
  function capitalChange(payload,q) {
    if(!payload||payload.stale)return null;
    const field=payload.metric==='net'?'net':'main';
    const points=payload.rows?.filter(row=>row.time?.startsWith(q.date+' ')&&Number.isFinite(row[field])&&row.time.slice(11,16)<=q.time.slice(0,5));
    const last=points?.at(-1);
    if(!last)return null;
    const end=clockMinutes(last.time.slice(11));
    const start=points.findLast(row=>clockMinutes(row.time.slice(11))===end-15);
    // During the lunch break quotes may still carry the provider's current clock.
    const morningClose=11*60+30;
    const quoteMinute=q.time>='11:30'&&q.time<'13:00'?morningClose:Math.min(15*60,clockMinutes(q.time));
    if(!start||end<9*60+46||end>morningClose&&end<13*60+16||quoteMinute-end>3)return null;
    const total=last[field];
    return {total,delta:total-start[field],time:last.time.slice(11),ratio:total/q.amount,
      label:field==='net'?'新浪总净额':'东财主力净额'};
  }
  function latePrice(payload,q) {
    if(payload?.stale||payload?.date!==q.date)return null;
    const minute=clockMinutes(q.time);
    const points=payload.bars?.filter(row=>row.close>0&&clockMinutes(row.time)<=minute);
    const last=points?.at(-1);
    if(!last||minute-clockMinutes(last.time)>2||Math.abs(q.price/last.close-1)>.0035)return null;
    const end=clockMinutes(last.time);
    const base=points.findLast(row=>clockMinutes(row.time)===end-15);
    const lastFive=points.filter(row=>clockMinutes(row.time)>=end-5);
    if(!base||new Set(lastFive.map(row=>clockMinutes(row.time))).size!==6)return null;
    return {gain:q.price/base.close-1,changeFive:q.price/lastFive[0].close-1,
      pullback:1-q.price/Math.max(q.price,...lastFive.map(row=>row.close)),time:last.time};
  }
  function dailyFactors(payload,q,priorDay) {
    const series=payload?.bars;
    if(payload?.stale||!series?.length||series.at(-1).time>q.date)return null;
    const bars=series.filter(bar=>bar.time<q.date);
    if(bars.length<59||bars.at(-1).time!==priorDay||Math.abs(bars.at(-1).close-q.previous)>.005||
      !bars.slice(-59).every(b=>b.volume>0&&b.low>0&&b.high>=b.close&&b.close>=b.low))return null;
    // Replace the partial last bar with the same tick used for all price and cost fields.
    bars.push({time:q.date,open:q.open,high:q.high,low:q.low,close:q.price,volume:q.volume});
    const study=Technical.analyze(bars);
    const [ma5,ma10,ma20]=[5,10,20].map(period=>study.ma[period].at(-1));
    const recent=study.signals.filter(s=>s.confirmed>=bars.length-3&&['MACD金叉','底分型','底背离'].includes(s.name));
    const custom=TdxSignals.scan(bars,3,q.shareCount>0?q.shareCount/100:null);
    const signals=[...new Set([...recent.map(s=>s.name),...custom.matches.keys()])];
    const result={ma5,ma10,ma20,ratio:study.volRatio.at(-1),rsi:study.rsi.at(-1),atr:study.atr.at(-1)/q.price*100,
      cmf:study.cmf.at(-1),macd:study.hist.at(-1),priorMacd:study.hist.at(-2)};
    return Object.values(result).every(Number.isFinite)?{...result,signals}:null;
  }
  function evaluate(q,board,market,flow,tech,rate) {
    const [ask,askSize]=q.asks?.[0]??[];
    const bid=q.bids?.[0]?.[0];
    const entryPrice=market.formal&&ask>0?tickPrice(ask,1):q.price;
    const levels=tradeLevels(q,rate,entryPrice);
    const reasons=[];
    if(!priceFilter(q)||!(q.upper>q.price&&q.lower>0&&q.lower<q.price))reasons.push('价格或流动性不符');
    if(market.formal&&(!(bid>0&&ask>=bid&&askSize>=1&&ask/bid<=1.003&&ask/q.price<=1.003)
      ||entryPrice>=q.upper))reasons.push('卖一深度、价差或涨停空间不足');
    if(market.formal&&(entryPrice>vwap(q)*1.0125||entryPrice>q.previous*1.03||position(q)<.7))reasons.push('尾盘追高或价格未站稳');
    if(market.formal&&(board.breadth<.6||board.mean<.8))reasons.push('热点内上涨股票占比或涨幅不足');
    if(!flow)reasons.push('缺少同步分钟资金');
    else if(flow.total<=0||flow.delta<=0)reasons.push('全天或近 15 分钟资金未流入');
    else if(market.formal&&flow.delta/q.amount<.0015)reasons.push('近 15 分钟净流入力度不足');
    if(!tech)reasons.push('日 K 不足或昨收不匹配');
    else {
      if(q.price<tech.ma20||tech.rsi<45||tech.rsi>75)reasons.push('趋势偏弱或过热');
      if(tech.atr>6||tech.ratio>3)reasons.push('波动或放量过大');
    }
    if(!levels)reasons.push('费用暂不可算');
    let score=null,parts=[];
    if(tech&&flow) {
      parts=[
        ['市场', (market.breadth>=.55?8:market.breadth>=.4?4:0)+(market.index.percent>=0?7:0),15],
        ['热点', (board.mean>=1.5?8:4)+(board.breadth>=.65?7:4),15],
        ['资金', (flow.total>0?8:0)+(flow.delta>0?10:0)+(flow.ratio>=.03?7:0),25],
        ['技术', (tech.ma5>tech.ma10&&tech.ma10>tech.ma20?7:0)+(tech.macd>0||tech.macd>tech.priorMacd?5:0)
          +(tech.rsi>=50&&tech.rsi<=68?5:0)+(tech.cmf>0?4:0)+(tech.signals.length?4:0),25],
        ['量价', (position(q)>=.7?7:3)+(q.price>=vwap(q)&&q.price<=vwap(q)*1.015?5:0)
          +(tech.ratio>=.8&&tech.ratio<=2?4:0)+(tech.atr<=4?4:0),20]
      ];
      score=parts.reduce((sum,part)=>sum+part[1],0);
      if(score<minScore)reasons.push('评分低于 '+minScore);
    }
    return {q,board,flow,tech,levels,reasons,score,parts};
  }

  function checkLatePrice(row,payload) {
    row.late=latePrice(payload,row.q);
    if(!row.late)row.reasons.push('缺少同日同步分时价格');
    else if(row.late.gain<.0008||row.late.changeFive<-.0015||row.late.pullback>.0045)row.reasons.push('近 15 分钟未走强或最后 5 分钟回落');
    if(expired(row,Live.clock()))row.reasons.push('分时复核时行情已过期');
  }

  // Freeze the first qualifying list. Later scans cannot rewrite the entry or use a future high.
  function record(report) {
    const {day,qualified,rate}=report;
    if(document.hidden||!qualified.length||log().some(entry=>entry.version===version&&entry.day===day))return;
    const rows=qualified.map(({q,score,levels})=>({
      symbol:q.symbol,name:q.name,time:q.time,price:levels.entryPrice,cost:levels.cost,score
    }));
    const previous=log();
    data.todayLog=[{day,rate,rows,version},...previous].slice(0,60);
    if(save())notify('已记录本日首批尾盘模拟样本');
    else {
      data.todayLog=previous;
      notify('信号保存失败，请检查浏览器存储空间');
    }
  }
  async function review(days,day,token) {
    const pending=log().filter(entry=>entry.day<day&&entry.rows.some(row=>!row.result));
    if(!pending.length)return;
    const updates=[];
    const cache=new Map();
    for(const entry of pending) {
      const index=days.indexOf(entry.day);
      const next=index>=0?days[index+1]:null;
      if(!next||next>day)continue;
      for(const row of entry.rows) {
        if(token!==sequence||!active())return;
        if(row.result)continue;
        if(!cache.has(row.symbol))cache.set(row.symbol,await Live.api('bars',{symbol:row.symbol,period:'day'},9000).catch(()=>null));
        const payload=cache.get(row.symbol);
        if(!payload?.bars||payload.stale||token!==sequence||!active())continue;
        const buy=payload.bars.find(b=>b.time===entry.day);
        const sell=payload.bars.find(b=>b.time===next);
        if(!buy||!sell||!(sell.open>0&&sell.volume>0)||next===day&&Live.clock().slice(11,16)<'09:30')continue;
        // A limit-down opening print doesn't establish that a sell order would have filled.
        const limitDown=Math.round(buy.close*90+1e-7)/100;
        const sellPrice=entry.version===version?tickPrice(sell.open,-1):sell.open;
        const blocked=sellPrice<=limitDown||sell.high===sell.low;
        if(blocked&&next===day&&Live.clock().slice(11,16)<'15:00')continue;
        const fees=Portfolio.estimateFees({symbol:row.symbol,side:'sell',time:next,price:sellPrice,shares},entry.rate);
        if(!fees)continue;
        const profit=Math.round(sellPrice*100)*shares-Math.round(fees.fee*100)-row.cost;
        updates.push({row,result:{day:next,open:sell.open,sellPrice:blocked?null:sellPrice,net:blocked?null:profit}});
      }
    }
    if(!updates.length||token!==sequence||!active())return;
    for(const {row,result} of updates)row.result=result;
    if(!save()){
      for(const {row} of updates)delete row.result;
      notify('次日核验结果暂未保存');
    }
    paintHistory();
  }
  function expired(row,now) {
    return !within(quoteAge(now,row.q),60)||row.q.time.slice(0,5)<windowStart||row.q.time.slice(0,5)>=windowEnd||
      !row.flow||row.flow.time<'14:42'||clockMinutes(now.slice(11))-clockMinutes(row.flow.time)>3;
  }
  function marketReason(report,now) {
    if(report.reason)return report.reason;
    if(!report.formal||!windowOpen(now)||now.slice(0,10)!==report.day)return '当前在正式筛选时段外';
    if(!within(quoteAge(now,report.index),120)||!within(age(now,report.snapshotAt),225))return '市场数据已过期，等待更新';
    return '';
  }
  async function scan(token,index,snapshot) {
    const market=marketState(Live.clock(),index,snapshot);
    const {day}=market;
    const [sectors,calendar]=await Promise.allSettled([
      hotPool(market,Live.clock()),Live.api('bars',{symbol:'sh000001',period:'day'},12000)
    ]);
    if(token!==sequence||!active())return;
    if(!calendar.value?.bars?.length||calendar.value.stale)throw Error('暂时无法核验交易日历，等待指数日 K。');
    const days=calendar.value.bars.map(bar=>bar.time).filter(time=>time<=day);
    const priorDay=days.findLast(time=>time<day);
    if(!priorDay)throw Error('无法确认上一交易日。');
    void review(days,day,token);
    if(sectors.status==='rejected')throw sectors.reason;
    const pool=sectors.value;
    const rate=Portfolio.commissionRate();
    const report={...pool,day,rate,formal:market.formal,reason:market.reason,index,breadth:market.breadth,
      snapshotAt:snapshot.at,count:market.valid.length,rows:[],qualified:[],skipped:0};
    const {selected}=pool;
    const history=new Map();
    let cursor=0;
    const workers=Array.from({length:Math.min(5,selected.length)},async()=>{
      while(cursor<selected.length&&token===sequence&&active()) {
        const {stock:{symbol}}=selected[cursor++];
        const [daily,flow]=await Promise.allSettled([
          Live.api('bars',{symbol,period:'day'},9000),Live.api('fund-flow',{symbol,period:'minute',fallback:'net'},8500)
        ]);
        history.set(symbol,{daily:daily.value,flow:flow.value});
        if(token===sequence)progress(`核验日 K 与分钟资金 · ${history.size} / ${selected.length}`);
      }
    });
    await Promise.all(workers);
    if(token!==sequence||!active())return;
    if(selected.length) {
      const quotes=await Live.api('quotes',{symbols:selected.map(item=>item.stock.symbol).join(',')},9000);
      if(quotes.stale)throw Error('最新报价只返回缓存，等待更新。');
      Live.putTicks(quotes.quotes,quotes);
      const bySymbol=new Map(quotes.quotes.map(q=>[q.symbol,q]));
      for(const {stock,board} of selected) {
        const q=bySymbol.get(stock.symbol);
        if(!q||q.stale||q.date!==day||!q.time||!isMain(q)||!(q.price>0)){report.skipped++;continue;}
        const {daily,flow}=history.get(q.symbol);
        const row=evaluate(q,board,market,capitalChange(flow,q),dailyFactors(daily,q,priorDay),rate);
        if(market.formal&&row.flow&&expired(row,Live.clock()))row.reasons.push('尾盘数据时间不符');
        report.rows.push(row);
      }
    }
    report.rows.sort((a,b)=>(b.score??-1)-(a.score??-1)||b.q.amount-a.q.amount||a.q.symbol.localeCompare(b.q.symbol));
    if(!marketReason(report,Live.clock())){
      const recorded=log().find(entry=>entry.day===day&&entry.version===version);
      const recordedSymbols=new Set(recorded?.rows.map(row=>row.symbol));
      const eligible=[];
      for(const row of report.rows.filter(row=>!row.reasons.length)){
        if(recorded&&!recordedSymbols.has(row.q.symbol))row.reasons.push('本日模拟名单已锁定');
        else eligible.push(row);
      }
      const candidates=eligible.slice(0,10);
      for(const row of eligible.slice(10)){
        row.reasons.push('本轮分时复核名额已满');
      }
      const qualifying=[];
      if(candidates.length){
        progress('复核尾盘分时价格和盘口');
        const lines=await Promise.all(candidates.map(row=>Live.api('bars',{symbol:row.q.symbol,period:'line'},6500).catch(()=>null)));
        if(token!==sequence||!active())return;
        const latest=await Live.api('quotes',{symbols:candidates.map(row=>row.q.symbol).join(',')},7500).catch(()=>null);
        if(token!==sequence||!active())return;
        const bySymbol=new Map((latest?.stale?[]:latest?.quotes??[]).map(q=>[q.symbol,q]));
        for(const [i,row] of candidates.entries()){
          const quote=bySymbol.get(row.q.symbol);
          if(!quote||quote.stale||quote.date!==day||!within(quoteAge(Live.clock(),quote),35)){
            row.reasons.push('最终盘口报价缺失或滞后');
            continue;
          }
          const {daily,flow}=history.get(quote.symbol);
          Object.assign(row,evaluate(quote,row.board,market,capitalChange(flow,quote),dailyFactors(daily,quote,priorDay),rate));
          checkLatePrice(row,lines[i]);
          if(!row.reasons.length)qualifying.push(row);
        }
      }
      qualifying.sort((a,b)=>b.score-a.score||b.q.amount-a.q.amount||a.q.symbol.localeCompare(b.q.symbol));
      const boards=new Set();
      for(const row of qualifying){
        if(report.qualified.length===2||boards.has(row.board.code)){
          row.reasons.push('超过候选数量或同板块名额');
          continue;
        }
        report.qualified.push(row);
        boards.add(row.board.code);
      }
    }
    report.at=Live.clock();
    if(phase(report.at,day)!==phase(state.started,day))throw Error('交易时段已变化，正在等待重新扫描。');
    report.qualified=marketReason(report,report.at)?[]:report.qualified.filter(row=>!expired(row,report.at));
    if(token!==sequence||!active())return;
    state.report=report;
    record(report);
  }
  function progress(message) {
    state.message=message;
    const target=document.querySelector('#today-status');
    if(target)target.textContent=message;
  }
  function reset() {
    sequence++;
    state={last:0,busy:false,report:null,message:'',error:''};
  }
  async function run(manual=false) {
    if(state.busy||!active())return;
    const token=++sequence;
    state.busy=true;
    state.error='';
    state.started=Live.clock();
    progress('正在核对指数、市场宽度与热点成分…');
    paint();
    try {
      if(!Live.connected||sampleSite)throw Error('需要连接真实沪深行情才能筛选。');
      if(manual||!Terminal.marketSnapshot()||!Live.get('sh000300'))await Terminal.refreshMarket(false,true);
      const snapshot=Terminal.marketSnapshot();
      const index=Live.get('sh000300');
      if(!snapshot?.rows?.length||!index?.date||!Number.isFinite(index.percent))throw Error('等待沪深 300 和主板行情，数据就绪后自动扫描。');
      await scan(token,index,snapshot);
    } catch(error) {
      if(token===sequence) {
        state.error=error.message||'行情暂不可用，请重新扫描。';
        state.report=null;
      }
    } finally {
      if(token===sequence) {
        state.last=state.report||state.error?Date.now():0;
        state.busy=false;
        state.message='';
        if(active())paint();
      }
    }
  }
  function maybeRun() {
    if(!active()||state.busy||document.hidden)return;
    const now=Live.clock(),report=state.report;
    const elapsed=Date.now()-state.last;
    const delay=state.error?15000:windowOpen(now)?20000:Live.marketSession(now)==='连续竞价时段'?120000:300000;
    const changed=report&&(phase(now,report.day)!==phase(report.at,report.day)||Live.get('sh000300')?.date!==report.day);
    if(report?.formal&&(changed||report.qualified.some(row=>expired(row,now))))paint();
    const everyCandidateExpired=report?.formal&&report.qualified.length>0&&report.qualified.every(row=>expired(row,now));
    if(!changed&&!everyCandidateExpired&&elapsed<delay)return;
    if(Live.connected&&!sampleSite&&!Terminal.marketAttempted()&&(!Terminal.marketSnapshot()||!Live.get('sh000300')))return;
    void run();
  }

  function historyPanel() {
    const entries=log().flatMap(entry=>entry.rows.map(row=>({...row,day:entry.day,version:entry.version})));
    const measured=entries.filter(row=>Number.isFinite(row.result?.net));
    const wins=measured.filter(row=>row.result.net>0).length;
    const total=measured.reduce((sum,row)=>sum+row.result.net,0)/100;
    const blocked=entries.filter(row=>row.result?.net===null).length;
    const pending=entries.length-measured.length-blocked;
    const summary=measured.length?`盈利 ${wins} / ${measured.length} 笔 · 已核验净盈亏合计 ${num(total)} 元`:'暂无可核验结果';
    return `<details class="card today-info" id="today-history" open>
      <summary>次日开盘验证 <span>${summary} · 待核验 ${pending} · 成交存疑 ${blocked}</span></summary>
      <p>打开本页时自动记录当天首批满足条件的最多 2 只，并使用上证指数日历确认下一交易日。新版模拟买价为卖一价加 0.01 元，模拟卖价为次日开盘价减 0.01 元，买卖两边均扣费。保留最近 60 批记录。</p>
      <p>缺少开盘数据标为待核验，模拟卖价触及估算跌停或全天一字价标为成交存疑。模拟结果未计分红和送转。</p>
      ${entries.length?`<div class="table-wrap">
        <table class="table" aria-label="尾盘信号次日验证"><thead><tr><th>股票</th><th>记录时间</th><th>策略</th><th>模拟买价</th><th>次交易日</th><th>开盘价</th><th>模拟卖价</th><th>100 股净盈亏</th></tr></thead>
        <tbody>${entries.map(row=>`<tr><td>${ticker(row)}</td><td>${e(row.day)} ${e(row.time)}</td><td>${row.version===version?'新版':'旧版'}</td>
        <td>${num(row.price)}</td><td>${e(row.result?.day||'—')}</td><td>${num(row.result?.open)}</td>
        <td>${num(row.result?.sellPrice??(row.version!==version&&Number.isFinite(row.result?.net)?row.result.open:null))}</td>
        <td class="${color(row.result?.net)}">${!row.result?'待核验':row.result.net===null?'成交存疑':num(row.result.net/100)+' 元'}</td></tr>`).join('')}</tbody></table>
        </div>`:'<p>本浏览器还没有尾盘模拟记录。</p>'}
    </details>`;
  }
  function validationPanel() {
    const check=verifiedHistory(Live.clock().slice(0,10));
    const title=check.ready?'新版样本达到门槛':'验证中 · 暂停展示正式候选';
    const hint=check.ready?'尾盘还需满足个股与市场条件。':
      `最近 ${sampleDays} 个有记录的交易日里，至少需要 ${minimumTrades} 笔已核验结果、覆盖 ${minimumDays} 个交易日、盈利占比达到 ${pct(minimumWinRate,0)} 且平均净收益为正。达标前只记录模拟候选。`;
    return `<section class="card today-validation ${check.ready?'today-validation-ready':'today-validation-paused'}">
      <h3>${title}</h3>
      <div class="today-figures">
        <div>新版已核验<b>${check.sample} / ${minimumTrades} 笔</b></div>
        <div>已核验交易日<b>${check.days} / ${minimumDays} 天</b></div>
        <div>盈利 / 全部模拟信号<b>${check.wins} / ${check.signals} · ${pct(check.winRate)}</b></div>
        <div>已核验平均净收益<b class="${color(check.mean)}">${Live.change(check.mean)}</b></div>
      </div>
      <p>${hint} 旧版记录保留在下方复盘，待核验和成交存疑也计入新版盈利比例的分母。</p>
    </section>`;
  }
  function rulePanel() {
    return `<details class="card today-info"><summary>选股逻辑与评分 <span>满分 100 · 75 分起筛</span></summary>
      <p>只看沪深主板，过滤风险警示、退市、新股首日、无成交和无有效涨跌停价的股票。主板有效报价至少 1,000 只，行情列表覆盖至少 85%。按行业、概念各取涨幅靠前的 4 个上涨板块，按实取的主板成分复核。多板块股票归入其中平均涨幅最高的板块。</p>
      <p>预筛要求成交额至少 1 亿元、涨幅 0.3%–5%、现价站上当日均价。取成交额前 24 只深查。尾盘要求模拟买价上涨不超过 3%，高于当日均价不超过 1.25%，买卖价差不超过 0.3%，且股价处在日内价格区间上方 30%。</p>
      <ul>
        <li><b>市场 15 分</b>　主板上涨占比低于 50% 或沪深 300 跌超 0.3% 时暂停入选。</li>
        <li><b>热点 15 分</b>　至少 5 只有效主板成分。尾盘要求板块均涨至少 0.8%，且至少 60% 的主板成分股上涨。</li>
        <li><b>资金 25 分</b>　全天净流入为正，近 15 分钟净流入至少占全天成交额的 0.15%。全天净流入占成交额 ≥3% 可加分。差值取自同源、同日的分钟读数。</li>
        <li><b>技术 25 分</b>　均线 MA5 ＞ MA10 ＞ MA20 得 7 分，MACD 柱为正或回升得 5 分，RSI14 在 50–68 得 5 分，CMF20 为正得 4 分。近 3 根日 K 出现 MACD 金叉、底分型、底背离、尾盘捞金或起涨点，合计加 4 分。价格低于 MA20 或 RSI 超出 45–75 时剔除。</li>
        <li><b>量价 20 分</b>　日内位置 ≥70% 得 7 分，否则 3 分。均价溢价 ≤1.5% 得 5 分，今日累计量为前 5 日均量的 0.8–2 倍得 4 分，ATR14 占现价 ≤4% 得 4 分。超过 3 倍量或 ATR 占比超过 6% 时剔除。</li>
      </ul>
      <p>通过量价和评分门槛的前 10 只，再查分时。近 15 分钟至少上涨 0.08%，最后 5 分钟跌幅最多 0.15%，距该段高点回落最多 0.45%。首批最多记录 2 只，同一归属板块最多 1 只，后续只复核已记录股票。75 分是筛选权重。</p>
      <div class="links"><a href="https://github.com/TA-Lib/ta-lib/tree/main/src/ta_func" target="_blank" rel="noopener">TA-Lib 指标</a><a href="https://github.com/microsoft/qlib/blob/main/qlib/contrib/data/loader.py" target="_blank" rel="noopener">Qlib 量价因子</a><a href="https://github.com/bukosabino/ta/blob/master/ta/volume.py" target="_blank" rel="noopener">CMF 计算</a><a href="https://doi.org/10.1016/j.finmar.2020.100534" target="_blank" rel="noopener">A 股隔夜收益研究</a><a href="https://www.sse.com.cn/lawandrules/sselawsrules2025/stocks/exchange/c/c_20260424_10816482.shtml" target="_blank" rel="noopener">上交所交易规则</a><a href="https://docs.static.szse.cn/www/lawrules/rule/trade/current/W020260424690713155663.pdf" target="_blank" rel="noopener">深交所交易规则</a></div>
    </details>`;
  }
  function factorDetails(row) {
    const {q,tech,flow,board,parts,late}=row;
    return `<details class="today-factors" data-why="${e(q.symbol)}"><summary>评分明细</summary>
      ${parts.length?`<div class="today-parts">${parts.map(([name,points,max])=>`<span>${name} <b>${points}/${max}</b></span>`).join('')}</div>`:''}
      <p>成交额 ${money(q.amount).replace('+','')} · 当日均价 ${num(vwap(q))} · 日内位置 ${pct(position(q))} · 板块上涨占比 ${pct(board.breadth)}（${board.members.length} 只）</p>
      <p>${flow?`${flow.label}截至 ${e(flow.time)} · 全天净流入占成交额 ${pct(flow.ratio,2)}`:'缺少同日、时间相近的资金记录'}</p>
      ${late?`<p>分时截至 ${e(late.time)} · 近 15 分钟 ${Live.change(late.gain*100)} · 近 5 分钟 ${Live.change(late.changeFive*100)} · 近 5 分钟回落 ${pct(late.pullback,2)}</p>`:''}
      <p>${tech?`MA5 / 10 / 20　${num(tech.ma5)} / ${num(tech.ma10)} / ${num(tech.ma20)} · MACD 柱 ${num(tech.macd,3)}（前值 ${num(tech.priorMacd,3)}）· RSI14 ${num(tech.rsi,1)} · ATR14 占比 ${num(tech.atr)}% · CMF20 ${num(tech.cmf,3)} · 较前 5 日均量 ${num(tech.ratio)} 倍 · 近 3 日信号 ${e(tech.signals.join('、')||'无')}`:'等待足够的日 K 数据'}</p>
    </details>`;
  }
  function card(row,eligible) {
    const {q,board,flow,levels,score}=row;
    return `<article class="card today-pick ${eligible?'today-eligible':''}">
      <div class="today-pick-head">${ticker(q)}
        <b class="num ${color(q.percent)}" data-live-symbol="${e(q.symbol)}" data-live-field="price">${num(q.price)}</b>
        <b class="num ${color(q.percent)}" data-live-symbol="${e(q.symbol)}" data-live-field="percent">${Live.change(q.percent)}</b>
        <strong>${score??'—'}<small> 分</small></strong></div>
      <div class="today-board">${e(board.name)}　主板均涨 <b class="pos">${Live.change(board.mean)}</b>　${e(q.time)} 扫描价 ${num(q.price)}</div>
      <div class="today-figures"><div>${flow?.label??'全天资金净额'}<b class="${color(flow?.total)}">${money(flow?.total)}</b></div><div>近 15 分钟净增<b class="${color(flow?.delta)}">${money(flow?.delta)}</b></div>
        <div>模拟买价<b>${num(levels?.entryPrice)}</b></div><div>含费回本卖价<b>${num(levels?.even)}</b></div></div>
      ${row.reasons.length?`<p class="today-reasons">${e(row.reasons.join(' · '))}</p>`:''}${factorDetails(row)}
    </article>`;
  }
  function results() {
    const report=state.report;
    if(!report)return empty(state.error?'暂时无法筛选':'正在读取真实行情',e(state.error||'等待主板报价、沪深 300 和板块数据。'));
    const now=Live.clock(),stage=phase(now,report.day);
    const reason=marketReason(report,now);
    const formal=stage==='尾盘筛选';
    const validation=verifiedHistory(now.slice(0,10));
    const qualified=reason?[]:report.qualified.filter(row=>!expired(row,now));
    const passed=validation.ready?qualified:[];
    const simulated=validation.ready?[]:qualified;
    const extras=report.rows.filter(row=>!qualified.includes(row));
    const preview=extras.slice(0,4);
    const text=passed.length?`尾盘通过验证 ${passed.length} 只`:simulated.length?`尾盘模拟候选 ${simulated.length} 只`:formal?'暂无达标股票':stage;
    const hint=formal?reason||(simulated.length?'当前用于累积模拟样本。':passed.length?'已通过当前量价条件和新版样本门槛。':'本轮没有股票通过全部筛选条件。'):
      stage==='盘中预览'?'14:55 起核对最终尾盘资金和分时价格。':'筛选窗口已结束，下方可回看当日行情和次日模拟结果。';
    const measured=report.rows.filter(row=>row.flow&&row.tech).length;
    return `<section class="card today-market">
      <div class="today-head"><h2>${text}</h2><span>${e(report.day)} 行情 · ${e(report.at.slice(11))} 扫描</span></div>
      <p>${e(hint)}</p>${!formal&&report.reason?`<p class="today-reasons">${e(report.reason)}</p>`:''}
      <div class="today-figures">
        <div>沪深 300<b class="${color(report.index.percent)}">${Live.change(report.index.percent)}</b></div>
        <div>主板上涨占比<b class="${color(report.breadth-.5)}">${pct(report.breadth)}</b></div>
        <div>通过复核的热点<b>${report.hot.length} 个</b></div>
        <div>日 K 与资金齐全<b>${measured} / ${report.selected.length} 只</b></div>
      </div>
      <div class="today-hot">${report.hot.map(b=>`<span>${e(b.name)} ${Live.change(b.mean)}</span>`).join('')}</div>
      <p>主板有效报价 ${int(report.count)} 只 · 已核对 ${report.checked} / ${report.total} 个板块${report.partial?' · 部分成分可用':''}${report.skipped?' · 报价缺失 '+report.skipped+' 只':''}。板块涨幅按实取主板成分等权计算。</p>
    </section>
    ${passed.length?`<div class="today-grid" aria-label="尾盘达标股票">${passed.map(row=>card(row,true)).join('')}</div>`:''}
    ${simulated.length?`<div class="today-grid" aria-label="尾盘模拟候选">${simulated.map(row=>card(row,false)).join('')}</div>`:''}
    ${!report.selected.length?empty('本轮没有股票通过预筛','需要热点板块内成交活跃、涨幅适中且站上当日均价的股票。'):''}
    ${extras.length?`<details class="today-extra" data-why="more"><summary>${formal?'其他扫描结果':'盘中观察名单'} · ${extras.length} 只</summary>
      <div class="today-grid">${preview.map(row=>card(row,false)).join('')}</div>
      ${extras.length>4?`<details data-why="all"><summary>查看其余 ${extras.length-4} 只</summary><div class="today-grid">${extras.slice(4).map(row=>card(row,false)).join('')}</div></details>`:''}
      </details>`:''}
      <p class="today-note">股名旁为最新报价。模拟按 100 股、佣金万 ${num(report.rate,2)} 免五及复盘税费估算。</p>`;
  }
  function content() {
    return `<div class="today-page">
      <section class="card today-intro">
        <div><h2>今日可买 <span>沪深主板</span></h2><p>北京时间 14:55 至 14:57 前筛选。新版先记录模拟交易，历史验证达标后才显示正式候选。</p></div>
        <button type="button" class="button button-primary" data-today-run ${state.busy?'disabled':''}>${state.busy?'扫描中…':'更新并扫描'}</button>
        <small role="status" id="today-status">${e(statusText())}</small>
      </section>
      <div id="today-validation">${validationPanel()}</div>
      <div id="today-results">${results()}</div>
      <div id="today-log">${historyPanel()}</div>${rulePanel()}
    </div>`;
  }
  function replaceKeepingDetails(node,html) {
    const expanded=new Map([...node.querySelectorAll('details')].map(item=>[item.dataset.why||item.id,item.open]));
    node.innerHTML=html;
    for(const item of node.querySelectorAll('details')) {
      const key=item.dataset.why||item.id;
      if(expanded.has(key))item.open=expanded.get(key);
    }
  }
  function paintHistory() {
    const node=document.querySelector('#today-log');
    if(node)replaceKeepingDetails(node,historyPanel());
    const validation=document.querySelector('#today-validation');
    if(validation)validation.innerHTML=validationPanel();
  }
  function statusText() {
    if(state.message)return state.message;
    if(state.error)return '等待重试';
    return state.report?'尾盘约每 20 秒复核 · 行情源可能延迟':'正在等待行情…';
  }
  function paint() {
    const target=document.querySelector('#today-results');
    if(!active()||!target)return;
    const control=document.querySelector('[data-today-run]');
    control.disabled=state.busy;
    control.textContent=state.busy?'扫描中…':'更新并扫描';
    document.querySelector('#today-status').textContent=statusText();
    const index=Live.get('sh000300');
    if(index){
      const badge=document.querySelector('#mode-tag');
      badge.textContent=index.stale?'缓存行情':'行情数据';
      badge.classList.toggle('real',!index.stale);
      document.querySelector('#stamp').textContent=index.date+' '+index.time;
    }
    replaceKeepingDetails(target,results());
    paintHistory();
    Live.queue();
  }
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-today-run]'))void run(true);
  });
  window.addEventListener('hashchange',()=>{
    if(location.hash==='#today'){
      Screener.state.tab='today';
      navigate('strategy');
    }
  });
  document.addEventListener('visibilitychange',()=>{
    if(active()&&!document.hidden){
      paint();
      maybeRun();
    }
  });
  return {content,run,maybeRun,reset};
})();

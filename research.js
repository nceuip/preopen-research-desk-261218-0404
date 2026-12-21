const Research=(()=>{
  const activeViews=new Set(['alerts','daily','tail']);
  const options=['MACD金叉','底分型','PPO金叉','CMF转正','唐奇安上轨突破','N字放量回踩','EMA多头转换'];
  const settingKey='research-dashboard-v1';
  const currentCommissionRate=()=>Portfolio.commissionRate();
  function load(){
    try{return JSON.parse(localStorage.getItem(settingKey))??{};}catch{return {};}
  }
  const previous=load();
  const state={watch:previous.watch??{},rules:previous.rules??[],events:previous.events??[],history:new Map(),busy:false,last:0,
    liveAlerts:previous.liveAlerts??true,evalBusy:false,evalResult:null,error:'',work:null};
  const write=()=>{try{savePersonal(settingKey,{...previous,watch:state.watch,rules:state.rules,events:state.events,liveAlerts:state.liveAlerts});}catch{notify('无法保存到浏览器。');}};
  const label=(title,value)=>`<div><small>${title}</small><b class="num">${value}</b></div>`;
  const compact=value=>Number.isFinite(value)?Live.fmt(value,0):'—';
  const rangeValue=(bar,prev)=>prev>0?100*(bar.high-bar.low)/prev:null;
  const hk=value=>value>0?1:0;
  function watchRows() {
    const merged=new Map();
    for(const stock of [...Object.values(data.saved.real),...Object.values(state.watch)]) {
      const symbol=Live.symbol(stock.symbol??stock.code);
      if(matchesScope(symbol)&&symbol&&!/^行情样本\s*\d+/.test(stock.name))merged.set(symbol,{...stock,symbol});
    }
    return [...merged.values()].slice(0,20);
  }
  function addBox(heading) {
    return `<form id="research-stock-form" class="research-form"><label>${heading}<input name="symbol" placeholder="例如 603305" required maxlength="12"></label><button class="button button-primary" type="submit">加入观察</button><small>观察名单与我的自选合并，最多 20 只。</small></form>`;
  }
  function readout(row) {
    const q=Live.get(row.symbol);
    const qIsCurrent=q?.date&&q.date===Live.clock().slice(0,10);
    const avg=q?.volume>0&&q.amount>0?q.amount/(100*q.volume):null;
    const bid=q?.bids?.reduce((sum,level)=>sum+(level[1]??0),0)??0;
    const ask=q?.asks?.reduce((sum,level)=>sum+(level[1]??0),0)??0;
    const buyShare=bid+ask?100*bid/(bid+ask):null;
    const pressure=Number.isFinite(q?.percent)&&Number.isFinite(buyShare)&&avg>0&&Number.isFinite(q?.volumeRatio)
      ?Math.round(25*(hk(q.percent)+hk(buyShare-55)+hk(q.price-avg)+hk(q.volumeRatio-1.2))):null;
    const late=qIsCurrent&&q?.time>='14:30'&&q.time<='15:01'&&!q.stale;
    return {q,avg,buyShare,pressure,late};
  }
  function dailyTables() {
    if(!watchRows().length)return empty('暂无复盘股票','加入观察后查看各股最近交易日。');
    return watchRows().map(row=>{
      const bars=state.history.get(row.symbol)?.bars??[];
      return `<section class="card">${headerCard(e(row.name),e(row.symbol),`<button class="button-text" data-symbol="${e(row.symbol)}">打开 K 线</button>`)}
      ${bars.length?`<div class="table-wrap"><table class="table" aria-label="${e(row.name)}日线复盘"><thead><tr><th>日期</th><th>开</th><th>收</th><th>高</th><th>低</th><th>涨跌幅</th><th>振幅</th><th>量比</th><th>成交量</th><th>信号</th></tr></thead><tbody>${bars.slice(-7).map((bar,k)=>{
        const i=bars.length-Math.min(7,bars.length)+k,priorClose=bars[i-1]?.close;
        const slice=bars.slice(0,i+1),study=Technical.analyze(slice);
        const found=Patterns.classify(slice,study,i).filter(name=>options.includes(name));
        const change=priorClose>0?100*(bar.close/priorClose-1):null,range=rangeValue(bar,priorClose);
        return `<tr><td class="num">${e(bar.time)}</td>${[bar.open,bar.close,bar.high,bar.low].map(value=>`<td class="num">${Live.fmt(value)}</td>`).join('')}<td class="num ${color(change)}">${Live.change(change)}</td><td>${Number.isFinite(range)?Live.fmt(range)+'%':'—'}</td><td>${Live.fmt(study.volRatio[i])}</td><td>${compact(bar.volume)} 手</td><td>${e(found.join('、')||'—')}</td></tr>`;
      }).reverse().join('')}</tbody></table></div>`:empty('暂无日 K','正在等待可用交易日数据。')}</section>`;
    }).join('');
  }
  function daily() {
    return `${title('逐日复盘','逐只对照最近 7 个已收交易日的量价和当日确认信号。')}${addBox('新增复盘股票')}<div id="research-daily" class="daily-cards">${dailyTables()}</div>`;
  }
  function tailTable(){
    const rows=watchRows().map(row=>({...row,...readout(row)})).filter(row=>row.late&&Number.isFinite(row.pressure))
      .sort((a,b)=>b.pressure-a.pressure||b.q.percent-a.q.percent);
    return rows.length?`<div class="table-wrap"><table class="table" aria-label="尾盘观察"><thead><tr><th>个股</th><th>报价时间</th><th>涨幅</th><th>五档委买占比</th><th>量比</th><th>价格 / 分时均价</th><th>评分</th></tr></thead><tbody>${rows.map(row=>`<tr><td><button class="ticker" data-symbol="${e(row.symbol)}"><strong>${e(row.name)}</strong><small>${e(row.symbol)}</small></button></td><td>${e(row.q.time)}</td><td class="${color(row.q.percent)}">${Live.change(row.q.percent)}</td><td>${Live.fmt(row.buyShare,1)}%</td><td>${Live.fmt(row.q.volumeRatio)}</td><td>${Live.fmt(row.q.price)} / ${Live.fmt(row.avg)}</td><td>${row.pressure} / 100</td></tr>`).join('')}</tbody></table></div>`:
      empty('暂无可用的尾盘报价','读取同一交易日 14:30–15:01 的自选与监控股票报价。');
  }
  function tail(){
    return `${title('尾盘观察','按尾盘实际量价与五档报价排序，并列出评分组成。',button('更新尾盘','swap','data-research-refresh'))}<section class="card data-panel">${addBox('添加尾盘观察股')}<div id="research-tail">${tailTable()}</div></section>`;
  }
  function alertTable() {
    const rules=state.rules.filter(row=>matchesScope(row.symbol));
    const events=state.events.filter(row=>matchesScope(row.symbol));
    return `<div class="board-list">${rules.map(row=>`<div><button class="button-text" data-symbol="${e(row.symbol)}">${e(row.name)}</button><span>${row.side==='above'?'达到 / 高于':'达到 / 低于'} ${Live.fmt(row.threshold)}　现价 ${Live.fmt(Live.get(row.symbol)?.price)}</span><button class="button-text" data-alert-remove="${e(row.id)}">移除</button></div>`).join('')||'<p>还没有设定价格告警。</p>'}</div>
      <h3>触发记录</h3><div class="board-list">${events.map(row=>`<div><button class="button-text" data-symbol="${e(row.symbol)}">${e(row.name)}</button><span>${Live.fmt(row.price)} 元</span><time>${e(row.time)}</time></div>`).join('')||'<p>暂无触发</p>'}</div>`;
  }
  function alerts(){
    return `${title('条件告警','网站页面打开时，按同一交易日的有效报价检测价格。达到后记录时间和价格。')}
      <section class="card data-panel"><form id="research-alert-form" class="research-form"><label>证券代码<input name="symbol" placeholder="603305" required></label><label>方向<select name="side"><option value="above">达到或高于</option><option value="below">达到或低于</option></select></label><label>目标价格<input name="threshold" type="number" min="0.001" step="0.001" required></label><button class="button button-primary" type="submit">添加告警</button><label><input type="checkbox" id="research-alert-active" ${state.liveAlerts?'checked':''}>启用</label></form>
      <div id="research-alerts">${alertTable()}</div></section>`;
  }
  function evaluationResults(){
    if(state.evalBusy)return empty('正在计算','从历史日 K 逐日计算设定信号及退出情况。');
    if(!state.evalResult)return empty(state.error?'回测未完成':'运行一项规则',e(state.error||'输入证券代码，选择信号与持有交易日。'));
    const out=state.evalResult;
    const returns=out.trades.map(row=>row.net);
    const average=returns.length?returns.reduce((s,n)=>s+n,0)/returns.length:null;
    const rate=returns.length?100*returns.filter(n=>n>0).length/returns.length:null;
    return `<p>${e(out.name)} · ${e(out.rule)} · ${e(out.start)} 至 ${e(out.end)} · ${out.signals} 次信号</p>
      <div class="monitor-metrics">${label('已退出样本',out.trades.length)}${label('单笔平均净收益',Live.change(average))}${label('历史盈利比例',Number.isFinite(rate)?Live.fmt(rate)+'%':'—')}${label('跳过 / 未退出',`${out.skipped} / ${out.unexited}`)}</div>
      <div class="table-wrap"><table class="table" aria-label="回测交易明细"><thead><tr><th>信号日</th><th>买入日</th><th>买价</th><th>退出日</th><th>退出价</th><th>净收益</th></tr></thead><tbody>${out.trades.slice(-20).reverse().map(row=>`<tr><td>${e(row.signal)}</td><td>${e(row.buy.time)}</td><td>${Live.fmt(row.buy.open)}</td><td>${e(row.sell.time)}</td><td>${Live.fmt(row.sell.open)}</td><td class="${color(row.net)}">${Live.change(row.net)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function evaluation(){
    return `${title('信号回测','用此前已收日 K 生成信号，核算次日买入和按规则退出的历史表现。')}
      <section class="card data-panel"><form id="research-backtest" class="research-form"><label>证券代码<input name="symbol" placeholder="603305" value="${e(state.work?.symbol??'')}" required></label><label>信号<select name="rule">${options.map(name=>`<option ${state.work?.rule===name?'selected':''}>${name}</option>`).join('')}</select></label><label>持有交易日<input name="days" type="number" min="1" max="20" value="${state.work?.days??1}" required></label><label>双边费用合计（%）<input name="cost" type="number" min="0" max="5" step="0.001" value="${state.work?.cost??Number((currentCommissionRate()*2/100).toFixed(3))}" required></label><button class="button button-primary" type="submit" ${state.evalBusy?'disabled':''}>运行回测</button></form>
      <p>默认按买卖两边各以万分之 ${Live.fmt(currentCommissionRate(),1)} 估算佣金，不设最低 5 元。历史回测扣除双边估算佣金，未包括其他实际费用。</p><p>信号日收盘后计算，下一交易日开盘入场。持有至少 1 个交易日后按开盘价退出。一字价买入跳过，退出递延。仓位独立计算，收益含估算费用。</p><div id="research-evaluation">${evaluationResults()}</div></section>`;
  }
  async function loadHistory(symbol,refresh=false){
    const stored=state.history.get(symbol);
    if(stored&&!refresh&&Date.now()-stored.at<90_000)return stored;
    const value=await Live.api('bars',{symbol,period:'day'},16000);
    const bars=Terminal.closedBars(value.bars,'day',value.source);
    const result={bars,study:Technical.analyze(bars),at:Date.now()};
    state.history.set(symbol,result);return result;
  }
  function paint(){
    const views=[['research-daily',dailyTables],['research-tail',tailTable],['research-alerts',alertTable],['research-evaluation',evaluationResults]];
    for(const [target,body] of views){const element=document.getElementById(target);if(element)element.innerHTML=body();}
  }
  function signalAlerts(rules) {
    const day=Live.clock().slice(0,10);
    for(const row of rules){
      const quote=Live.get(row.symbol),stamp=`${quote?.date??''} ${quote?.time??''}`;
      if(row.done||!matchesScope(row.symbol)||!quote||quote.stale||quote.date!==day||stamp<row.created||!(quote.price>0))continue;
      if(row.side==='above'?quote.price<row.threshold:quote.price>row.threshold)continue;
      row.done=true;state.events.unshift({...row,price:quote.price,time:stamp});
      state.events=state.events.slice(0,60);write();notify(`${row.name} 触发价格告警 ${Live.fmt(quote.price)} 元`);
    }
  }
  async function refresh(manual=false) {
    if(state.busy||!activeViews.has(view)||!Live.connected||!manual&&Date.now()-state.last<12000)return;
    const rows=watchRows(),symbols=[...new Set([...rows.map(row=>row.symbol),...state.rules.filter(row=>matchesScope(row.symbol)).map(row=>row.symbol)])].slice(0,40);
    if(!symbols.length){paint();return;}
    state.busy=true;state.last=Date.now();
    await Live.api('quotes',{symbols:symbols.join(',')}).then(value=>Live.putTicks(value.quotes,value)).catch(()=>{});
    if(state.liveAlerts)signalAlerts(state.rules);
    const area=view;
    let cursor=0;
    await Promise.all(Array.from({length:Math.min(4,rows.length)},async()=>{
      while(cursor<rows.length&&view===area) {
        const {symbol}=rows[cursor++];
        if(area==='daily')await loadHistory(symbol,manual).catch(()=>null);
      }
    }));
    state.busy=false;paint();
  }
  function backtest(bars,rule,days,cost) {
    const trades=[];
    let signals=0,skipped=0,unexited=0,available=0;
    const locked=bar=>bar.high===bar.low||!(bar.open>0);
    for(let i=34;i<bars.length;i++){
      const prefix=bars.slice(0,i+1);
      if(!Patterns.classify(prefix,Technical.analyze(prefix),i).includes(rule))continue;
      signals++;
      const entry=i+1;
      if(entry<available||!bars[entry]||locked(bars[entry])){skipped++;continue;}
      let exit=entry+days;
      while(exit<bars.length&&locked(bars[exit]))exit++;
      if(exit>=bars.length){unexited++;available=bars.length;continue;}
      const buy=bars[entry],sell=bars[exit],fee=cost/200;
      trades.push({signal:bars[i].time,buy,sell,net:100*(sell.open*(1-fee)/(buy.open*(1+fee))-1)});
      available=exit+1;
    }
    return {trades,signals,skipped,unexited,start:bars[0].time,end:bars.at(-1).time};
  }
  function mount(){if(activeViews.has(view))void refresh();}
  document.addEventListener('click',event=>{
    const control=event.target.closest('button');if(!control)return;
    if(control.hasAttribute('data-research-refresh'))void refresh(true);
    if(control.dataset.monitorRemove){delete state.watch[control.dataset.monitorRemove];write();render();}
    if(control.dataset.alertRemove){state.rules=state.rules.filter(row=>row.id!==control.dataset.alertRemove);write();paint();}
  });
  document.addEventListener('change',event=>{
    if(event.target.id==='research-alert-active'){state.liveAlerts=event.target.checked;write();if(state.liveAlerts)void refresh(true);}
  });
  document.addEventListener('submit',async event=>{
    const form=event.target;
    if(!['research-stock-form','research-alert-form','research-backtest'].includes(form.id))return;
    event.preventDefault();
    const values=new FormData(form),text=String(values.get('symbol')).trim(),symbol=Live.symbol(text);
    if(!symbol||!matchesScope(symbol)){notify('请输入符合当前市场范围的证券代码。');return;}
    const testing=form.id==='research-backtest';
    const rule=String(values.get('rule')||''),days=Number(values.get('days')),cost=Number(values.get('cost'));
    if(testing){
      if(!options.includes(rule)||!Number.isInteger(days)||days<1||days>20||!Number.isFinite(cost)||cost<0||cost>5)return;
      state.work={symbol:text,rule,days,cost};state.evalBusy=true;state.error='';render();
    }
    try{
      const payload=await Live.api('quote',{symbol});
      if(!payload.quote?.name)throw Error('暂无证券行情');
      const name=payload.quote.name;Live.putTicks([payload.quote],payload);
      if(testing){
        const {bars}=await loadHistory(symbol,true);
        if(bars.length<40)throw Error('有效日 K 少于 40 根。');
        state.evalResult={...backtest(bars,rule,days,cost),name,rule};
      }else if(form.id==='research-alert-form'){
        const threshold=Number(values.get('threshold')),side=String(values.get('side'));
        if(!(threshold>0)||!['above','below'].includes(side))return;
        state.rules.push({symbol,name,threshold,side,id:`${symbol}-${Date.now()}`,created:Live.clock()});write();void refresh(true);
      }else{state.watch[symbol]={symbol,name};write();form.reset();render();void refresh(true);}
    }catch(error){if(testing){state.evalResult=null;state.error=error.message;}else notify(error.message);}
    finally{if(testing){state.evalBusy=false;if(view==='evaluation')render();}else paint();}
  });
  let checking=false;
  setInterval(async()=>{
    if(document.hidden||!Live.connected)return;
    if(activeViews.has(view)){void refresh();return;}
    if(checking||!state.liveAlerts||!state.rules.some(row=>!row.done&&matchesScope(row.symbol)))return;
    checking=true;
    try{
      const rules=state.rules.filter(row=>!row.done&&matchesScope(row.symbol)).slice(0,40);
      const symbols=[...new Set(rules.map(row=>row.symbol))];
      if(!symbols.length)return;
      const payload=await Live.api('quotes',{symbols:symbols.join(',')});
      Live.putTicks(payload.quotes,payload);
      signalAlerts(rules);
    }catch{/* A later refresh retries automatically. */}finally{checking=false;}
  },12_000);
  function reload(){
    const current=load();
    Object.assign(state,{watch:current.watch??{},rules:current.rules??[],events:current.events??[],liveAlerts:current.liveAlerts??true,last:0,evalResult:null});
  }
  return {alerts,daily,tail,evaluation,mount,refresh,backtest,reload};
})();

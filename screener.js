const Screener=(()=>{
  const state={tab:'auction',category:'强势',conditions:new Set(),requireAll:true,range:60,lookback:3,liveBar:false,busy:false,done:0,total:0,usable:0,goldCoverage:0,startCoverage:0,page:0,signalOrder:'desc',results:[],source:'',asOf:'',lastRun:0};
  if(location.hash==='#today')state.tab='today';
  const names={auction:'集合竞价',today:'今日可买',fresh:'新信号榜',technical:'技术选股',patterns:'形态选股',formula:'通达信公式'};
  const positive=Patterns.indicators.filter(([name])=>!/(死叉|顶背离|顶分型|离开超买)/.test(name));
  const groups=Patterns.categories.filter(name=>name!=='弱势');
  const shapes=Patterns.shapes.filter(([name])=>!['十字星','揉搓线'].includes(name));
  const searchRules=new Set([...positive.map(([name])=>name),...shapes.filter(([,group])=>groups.includes(group)).map(([name])=>name)]);
  const firstSeen=new Map();
  let scannedScope=null;
  const isOpen=()=>view==='strategy'&&state.tab!=='auction';
  const scanMode=tab=>['technical','patterns'].includes(tab)?'patterns':tab;
  function tabs() {
    return `<div class="strategy-tabs segments" aria-label="策略类型">${Object.entries(names).map(([key,label])=>`<button class="segment ${state.tab===key?'active':''}" type="button" data-screen-tab="${key}" aria-pressed="${state.tab===key}">${label}</button>`).join('')}</div>`;
  }
  function filterRows() {
    const keys=[...state.conditions];
    return state.results.map(row=>{
      const eligible=state.tab==='formula'?TdxSignals.definitions:state.tab==='technical'?positive:shapes.filter(([,category])=>category===state.category);
      const matching=(keys.length?keys:eligible.map(([name])=>name)).filter(name=>row.matches.has(name));
      return {...row,matching};
    }).filter(row=>row.matching.length&&(!keys.length||!state.requireAll||row.matching.length===keys.length))
      .sort((a,b)=>{
        const left=a.matching.map(name=>a.matches.get(name)).filter(Boolean).sort().at(-1)??'';
        const right=b.matching.map(name=>b.matches.get(name)).filter(Boolean).sort().at(-1)??'';
        if(!left)return right?1:0;
        if(!right)return -1;
        const byDate=state.signalOrder==='desc'?right.localeCompare(left):left.localeCompare(right);
        return byDate||b.matching.length-a.matching.length||(b.amount??0)-(a.amount??0)||a.code.localeCompare(b.code);
      });
  }
  function freshResults() {
    const day=state.results.map(row=>row.latestDay||'').sort().at(-1);
    const rows=state.results.flatMap(row=>(row.fresh??[]).filter(signal=>signal.day===day).map(signal=>({...row,...signal})))
      .sort((a,b)=>b.seen.localeCompare(a.seen)||b.amount-a.amount||a.code.localeCompare(b.code));
    const pages=Math.max(1,Math.ceil(rows.length/12));
    state.page=Math.min(state.page,pages-1);
    if(!rows.length)return empty(state.busy?'正在扫描':'暂无日 K 新信号','扫描范围内最新交易日的 MACD 金叉和底分型会显示在这里。');
    return `<div class="table-wrap"><table class="table" aria-label="新信号榜"><thead><tr><th>股票</th><th>最新价</th><th>涨跌幅</th><th>新信号</th><th>成立交易日</th><th>本页首次发现</th><th>状态</th></tr></thead><tbody>${rows.slice(state.page*12,state.page*12+12).map(row=>`<tr><td><button class="ticker" data-symbol="${e(row.symbol)}"><strong>${e(row.name)}</strong><small>${e(row.code)}</small></button></td>${Live.cells(row.symbol)}<td>${e(row.signal)}</td><td>${e(row.day)}</td><td>${e(row.seen)}</td><td><span class="tag ${row.confirmed?'priority':'pending'}">${row.confirmed?'日 K 已确认':'盘中预警'}</span></td></tr>`).join('')}</tbody></table></div><div class="table-foot"><span>共 ${rows.length} 个信号</span>${pager(state.page,pages,'screen-page')}</div>`;
  }
  function results() {
    if(state.tab==='fresh')return freshResults();
    const rows=filterRows();
    state.page=Math.min(state.page,Math.max(0,Math.ceil(rows.length/12)-1));
    if(!rows.length)return empty(state.busy?'正在计算信号':'暂无符合条件的股票',state.busy?'结果会随扫描进度更新。':state.lastRun?'可以调整条件、回看根数或扩大扫描范围。':'等待行情后开始扫描。');
    return `<div class="table-wrap"><table class="table screen-table workflow-table" aria-label="技术与形态匹配股票"><thead><tr><th>股票</th><th>市场</th><th class="align-right">最新价</th><th class="align-right">涨跌幅</th><th>匹配条件</th><th aria-sort="${state.signalOrder==='desc'?'descending':'ascending'}"><button class="button-text screen-signal-order" data-screen-order title="切换最近信号时间顺序" aria-label="最近信号时间${state.signalOrder==='desc'?'从新到旧':'从旧到新'}，点击切换顺序">最近信号 ${state.signalOrder==='desc'?'↓':'↑'}</button></th></tr></thead><tbody>${rows.slice(state.page*12,state.page*12+12).map(row=>{
      const date=row.matching.map(name=>row.matches.get(name)).sort().at(-1);
      return `<tr><td><button class="ticker" data-symbol="${e(row.symbol)}"><strong>${e(row.name)}</strong><small class="mono">${e(row.code)}</small></button></td><td>${e(row.board||row.theme||'—')}</td>${Live.cells(row.symbol)}<td><div class="signal-tags">${row.matching.map(name=>`<span title="${e(row.matches.get(name))}">${name}</span>`).join('')}</div></td><td class="num">${e(date)}</td></tr>`;
    }).join('')}</tbody></table></div><div class="table-foot"><span>共 ${rows.length} 只 · ${state.source||'等待行情'}</span>${pager(state.page,Math.max(1,Math.ceil(rows.length/12)),'screen-page')}</div>`;
  }
  function content() {
    if(state.tab==='today')return TodayBuy.content();
    const range=`<label class="field">扫描股票池<select id="screen-range" ${state.busy?'disabled':''}>${[30,60,120].map(size=>`<option value="${size}" ${size===state.range?'selected':''}>成交额前 ${size} 只</option>`).join('')}</select></label>`;
    if(state.tab==='fresh')return `<section class="card data-panel">${headerCard('日 K 新信号',`最近一次扫描 ${state.asOf||'等待行情'}`,button(state.busy?`扫描 ${state.done} / ${state.total}`:'立即扫描','play','data-screen-run'+(state.busy?' disabled':''),'primary'))}<div class="fields screen-options">${range}</div><p>打开本榜时自动轮询，按本页首次发现时间排序。底分型从右侧 K 线满足条件时计入，盘中条件可能回撤。</p><div id="screen-results">${results()}</div></section>`;
    const definitions=state.tab==='formula'?TdxSignals.definitions.map(([name,description])=>[name,'',description]):state.tab==='technical'?positive.map(([name,description])=>[name,'',description]):shapes.filter(([,category])=>category===state.category);
    const selected=[...state.conditions];
    return `<div class="screener-grid"><section class="card data-panel pattern-controls"><div class="panel-title"><h2>${names[state.tab]}</h2>${button(state.busy?'扫描中':'更新并扫描','play','data-screen-run'+(state.busy?' disabled':''),'primary')}</div>
      <div class="fields screen-options"><label class="field">扫描股票池<select id="screen-range" ${state.busy?'disabled':''}>${[30,60,120].map(size=>`<option value="${size}" ${size===state.range?'selected':''}>成交额前 ${size} 只</option>`).join('')}</select></label><label class="field">近几根日 K<select id="screen-lookback" ${state.busy?'disabled':''}>${[1,3,5,8].map(size=>`<option value="${size}" ${size===state.lookback?'selected':''}>${size} 根</option>`).join('')}</select></label></div>
      <div class="signal-filters screen-settings"><label><input type="checkbox" id="screen-all" ${state.requireAll?'checked':''}>需满足全部已选条件</label><label><input type="checkbox" id="screen-live" ${state.liveBar?'checked':''} ${state.busy?'disabled':''}>包含盘中未收 K</label><button class="button-text" data-screen-clear>清空条件</button></div>
      ${state.tab==='patterns'?`<div class="segments pattern-categories">${groups.map(category=>`<button class="segment ${category===state.category?'active':''}" data-shape-group="${category}">${category}</button>`).join('')}</div>`:''}
      <div class="pattern-choices">${definitions.map(([name,,description])=>`<button class="pattern-option ${state.conditions.has(name)?'picked':''}" data-condition="${name}" aria-pressed="${state.conditions.has(name)}"><strong>${name}</strong><small>${description}</small></button>`).join('')}</div>
      ${selected.length?`<div class="pattern-selected">已选 ${selected.join('、')}</div>`:''}<p class="pattern-foot">${state.tab==='formula'?'按不复权日 K 计算。捞金使用通达信 CAPITAL 的当前流通盘口径；缺少真实流通盘时，该股不参与捞金判定。默认使用已收日 K，可勾选包含盘中未收 K。':'截图中命名形态按本页公开规则近似计算。'} </p></section>
      <section class="card screen-results">${headerCard('筛选结果',`${state.busy?`扫描 ${state.done} / ${state.total} 只`:state.lastRun?`已计算 ${state.usable} / ${state.total} 只 · ${state.asOf}`:'等待首次扫描'}${state.liveBar?' · 盘中预警，可变化':' · 已收日 K 确认'}`)}${state.tab==='formula'&&state.total?`<p class="side-note" id="formula-coverage">可判定 · 捞金 ${state.goldCoverage} / ${state.total} · 起涨点 ${state.startCoverage} / ${state.total}</p>`:''}<div id="screen-results">${results()}</div></section></div>`;
  }
  async function run(manual=false) {
    if(state.tab==='today')return TodayBuy.run(manual);
    if(state.busy)return;
    const scope=data.mainBoardOnly,tab=state.tab,fresh=tab==='fresh',formula=tab==='formula';
    const activeScan=()=>scope===data.mainBoardOnly&&scanMode(tab)===scanMode(state.tab);
    const scanTime=Live.clock();
    for(const [key,seen] of firstSeen)if(seen.slice(0,10)!==scanTime.slice(0,10))firstSeen.delete(key);
    const rows=Terminal.universeRows().filter(row=>row.price>0&&row.amount>0&&!/^(?:\*?ST|退市)/i.test(row.name));
    let pool=rows.sort((a,b)=>b.amount-a.amount).slice(0,state.range);
    const real=pool.length>0;
    if(!formula&&!real&&(!Live.connected||Terminal.marketAttempted())&&data.mode==='demo')pool=Demo.snapshot.stocks.slice(0,state.range).map(row=>({...row,symbol:row.code}));
    if(!pool.length){if(manual)notify('等待沪深股票行情后再扫描。');return;}
    const preserve=fresh&&state.lastRun&&scannedScope===scope;
    const rowsFound=[];
    state.busy=true;state.total=pool.length;state.done=0;state.usable=0;state.goldCoverage=0;state.startCoverage=0;
    if(!preserve){state.results=[];state.page=0;}
    state.source=real?'公开行情日K':'演示日K';
    if(isOpen())render();
    let cursor=0;
    await Promise.all(Array.from({length:5},async()=>{
      while(cursor<pool.length&&activeScan()) {
        const item=pool[cursor++];
        try {
          const args={symbol:item.symbol,period:'day',...(formula?{capital:1}:{})};
          const upstream=real?await Live.api('bars',args,formula?27_000:12_000):{bars:Technical.demoBars(item.symbol,'day'),source:'演示'};
          if(!activeScan())continue;
          const closed=Terminal.closedBars(upstream.bars,'day',upstream.source);
          const bars=fresh||state.liveBar?upstream.bars:closed;
          if(bars.length<3)continue;
          state.usable++;
          if(formula){
            const output=TdxSignals.scan(bars,state.lookback,upstream.capitalLots);
            if(output.goldReady)state.goldCoverage++;
            if(output.startReady)state.startCoverage++;
            if(output.matches.size)rowsFound.push({...item,matches:output.matches});
          }else if(fresh) {
            const metrics=Technical.analyze(bars);
            const latestDay=bars.at(-1).time;
            const previousBottoms=new Set(Technical.analyze(bars.slice(0,-1)).signals.filter(signal=>signal.name==='底分型').map(signal=>signal.index));
            const signals=metrics.signals.filter(signal=>signal.name==='MACD金叉'&&signal.confirmed===bars.length-1
              ||signal.name==='底分型'&&!previousBottoms.has(signal.index));
            const detected=signals.map(signal=>{
              const key=`${latestDay}:${item.symbol}:${signal.name}`;
              if(!firstSeen.has(key))firstSeen.set(key,scanTime);
              return {signal:signal.name,day:latestDay,seen:firstSeen.get(key),confirmed:closed.length===bars.length&&!upstream.stale};
            });
            const output={...item,matches:new Map(),fresh:detected,latestDay};
            rowsFound.push(output);
            if(scope===data.mainBoardOnly&&state.tab==='fresh') {
              const index=state.results.findIndex(row=>row.symbol===item.symbol);
              if(index<0)state.results.push(output);else state.results[index]=output;
              if(detected.length)render();
            }
          } else {
            const metrics=Technical.analyze(bars);
            const matches=Patterns.recentMatches(bars,metrics,state.lookback);
            if(matches.size)rowsFound.push({...item,matches});
          }
        } catch { /* Missing histories are excluded from match counts. */ }
        finally {state.done++;if(isOpen()&&state.done%10===0)render();}
      }
    }));
    state.busy=false;
    if(!activeScan()){state.lastRun=0;maybeRun();return;}
    state.results=rowsFound;scannedScope=scope;state.lastRun=Date.now();state.asOf=Live.clock();
    if(isOpen())render();
  }
  function maybeRun() {
    if(state.tab==='today')return TodayBuy.maybeRun();
    if(!isOpen()||state.busy||state.lastRun&&Date.now()-state.lastRun<(state.tab==='fresh'?20_000:state.liveBar?60_000:300_000))return;
    if(Terminal.universeRows().length||!Live.connected||Terminal.marketAttempted())setTimeout(()=>{if(isOpen())void run();},0);
  }
  document.addEventListener('click',event=>{
    const control=event.target.closest('button');
    if(!control||control.disabled)return;
    if(control.dataset.screenTab&&view==='strategy') {
      if(state.tab!==control.dataset.screenTab){
        const freshChange=scanMode(state.tab)!==scanMode(control.dataset.screenTab);
        if(state.tab==='today')TodayBuy.reset();
        state.tab=control.dataset.screenTab;state.conditions.clear();state.page=0;
        if(freshChange){state.lastRun=0;state.results=[];}
        render();
      }
    }
    if(control.hasAttribute('data-screen-run'))void run(true);
    if(control.hasAttribute('data-screen-clear')){state.conditions.clear();state.page=0;render();}
    if(control.hasAttribute('data-screen-order')){state.signalOrder=state.signalOrder==='desc'?'asc':'desc';state.page=0;render();}
    if(control.dataset.shapeGroup){state.category=control.dataset.shapeGroup;state.conditions.clear();state.page=0;render();}
    if(control.dataset.condition) {
      const choice=control.dataset.condition;
      if(state.conditions.has(choice))state.conditions.delete(choice);else state.conditions.add(choice);
      state.page=0;render();
    }
    if(control.dataset.action==='screen-page') {
      state.page=Math.max(0,state.page+Number(control.dataset.delta));
      const target=document.querySelector('#screen-results');if(target)target.innerHTML=results();
      Live.queue();
    }
  });
  document.addEventListener('change',event=>{
    const control=event.target;
    if(control.id==='screen-all'){state.requireAll=control.checked;state.page=0;render();}
    if(control.id==='screen-live'){state.liveBar=control.checked;void run();}
    if(control.id==='screen-lookback'){state.lookback=Number(control.value);void run();}
    if(control.id==='screen-range'){state.range=Number(control.value);void run();}
  });
  function scopeChanged(){TodayBuy.reset();state.results=[];state.lastRun=0;state.page=0;if(isOpen())render();}
  const searchMatches=(bars,lookback)=>[...Patterns.recentMatches(bars,Technical.analyze(bars),lookback)]
    .filter(([name])=>searchRules.has(name)).sort((a,b)=>b[1].localeCompare(a[1])||a[0].localeCompare(b[0],'zh-CN'));
  return {state,tabs,content,isOpen,run,maybeRun,scopeChanged,searchMatches};
})();

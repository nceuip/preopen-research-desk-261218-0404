const Funds=(()=>{
  const state={kind:'stock',group:'industry',scope:'rank',mode:'table',order:'main',ascending:false,query:'',date:'',rows:[],selected:[],status:'',loading:false,last:0,chartMetric:'main'};
  const keys={main:'主力净流入',large:'大单',extraLarge:'超大单',visible:'明盘',dark:'暗盘',combined:'明暗合计'};
  const catalog=new Map(),cache=new Map(),jobs=new Map();
  const palette=['#b62f46','#206e54','#ae6a21','#466da4','#825c9c','#307885'];
  const rowKey=row=>row.symbol??row.code;
  const amount=value=>Number.isFinite(value)?`${value>0?'+':''}${Math.abs(value)>=1e8?`${Live.fmt(value/1e8)} 亿`:`${Live.fmt(value/1e4)} 万`}`:'—';
  const dated=(payload,date)=>date?payload?.rows?.findLast(row=>row.time.slice(0,10)===date):payload?.rows?.at(-1);
  const combined=row=>Number.isFinite(row.visible)&&Number.isFinite(row.dark)?row.visible+row.dark:null;
  const buttonBar=(name,options,active)=>`<div class="segments" aria-label="${name}">${options.map(([key,label])=>`<button class="segment ${active===key?'active':''}" data-fund-${name}="${key}" aria-pressed="${active===key}">${label}</button>`).join('')}</div>`;
  let requestVersion=0;
  let closeChart=()=>{};
  function sourcePool() {
    const query=state.query.toLowerCase().trim();
    if(state.kind==='board')return (Live.state.sectors?.[state.group]??[])
      .filter(row=>!query||`${row.code} ${row.name}`.toLowerCase().includes(query))
      .sort((a,b)=>Number(/^BK/.test(b.code))-Number(/^BK/.test(a.code))||Math.abs(b.percent??0)-Math.abs(a.percent??0)).slice(0,12);
    const market=Terminal.universeRows();
    if(state.scope==='favorites')return Object.values(data.saved.real).filter(row=>matchesScope(row.code))
      .slice(0,22).map(row=>({...row,symbol:Live.symbol(row.code)}));
    return market.filter(row=>!query||`${row.code} ${row.symbol} ${row.name}`.toLowerCase().includes(query))
      .sort((a,b)=>(b.amount??0)-(a.amount??0)).slice(0,30);
  }
  async function history(item,period) {
    const code=rowKey(item),id=`${code}:${period}:${item.symbol?'stock':data.mainBoardOnly?'main':'all'}`;
    const previous=cache.get(id);
    if(previous&&Date.now()-previous.checked<(period==='minute'?30_000:65_000))return previous.data;
    if(jobs.has(id))return jobs.get(id);
    const direct=item.symbol||/^BK\d{4,5}$/.test(code);
    const task=(direct?Live.api('fund-flow',{[item.symbol?'symbol':'code']:code,period},8500)
      .catch(error=>{if(!item.symbol)return boardSeries(item,period);throw error;}):boardSeries(item,period)).then(data=>{
      if(!data?.rows?.length)throw Error('暂无资金样本');
      cache.set(id,{checked:Date.now(),data});return data;
    }).catch(()=>previous?.data?{...previous.data,stale:true}:null).finally(()=>jobs.delete(id));
    jobs.set(id,task);return task;
  }
  async function boardSeries(board,period) {
    const data=await Live.api('board',{code:board.code,name:board.name},18_000);
    const sample=(data.members??[]).filter(row=>row.symbol&&matchesScope(row.symbol))
      .sort((a,b)=>(b.amount??0)-(a.amount??0)).slice(0,6);
    const histories=(await Promise.all(sample.map(row=>history(row,period)))).filter(result=>result?.rows?.length);
    const date=histories.map(series=>series.rows.at(-1).time.slice(0,10)).sort().at(-1);
    const maps=histories.filter(series=>series.rows.at(-1).time.startsWith(date??'none')).map(series=>new Map(series.rows.filter(row=>period==='day'||row.time.startsWith(date)).map(row=>[row.time,row])));
    if(!maps.length)return null;
    const times=[...maps[0].keys()].filter(time=>maps.every(map=>map.has(time))).sort();
    const fields=['main','large','extraLarge','visible','dark'];
    const rows=times.map(time=>{
      const sourceRows=maps.map(map=>map.get(time));
      const values=Object.fromEntries(fields.map(field=>[field,sourceRows.every(row=>Number.isFinite(row[field]))?sourceRows.reduce((sum,row)=>sum+row[field],0):null]));
      return {time,...values};
    });
    return {rows,period,source:`东方财富成分样本 ${maps.length} / ${data.total??sample.length} 只`};
  }
  function sortedRows() {
    const query=state.query.trim().toLowerCase();
    return state.rows.filter(row=>!query||`${row.name} ${rowKey(row)}`.toLowerCase().includes(query)).sort((a,b)=>{
      const x=a[state.order],y=b[state.order];
      if(!Number.isFinite(x))return Number.isFinite(y)?1:0;
      if(!Number.isFinite(y))return -1;
      return state.ascending?x-y:y-x;
    });
  }
  function flowName(row) {
    const code=rowKey(row);
    return row.symbol?`<button class="ticker" data-symbol="${e(code)}"><strong>${e(row.name)}</strong><small>${e(row.code)}</small></button>`
      :`<button class="ticker" data-fund-board="${e(code)}"><strong>${e(row.name)}</strong><small>${e(row.code)}</small></button>`;
  }
  function results() {
    const rows=sortedRows();
    const fields=rows.some(row=>Number.isFinite(row.net))?{net:'资金净流入'}:keys;
    if(!rows.length)return empty(state.loading?'正在加载资金':'暂无资金样本',e(state.status||'请检查行情连接、日期和筛选范围。'));
    if(state.mode==='bars') {
      const valid=rows.filter(row=>Number.isFinite(row[state.order]));
      if(!valid.length)return empty('该资金字段暂无数据','已接入的数据源未提供该字段，请切换排行字段。');
      const limit=Math.max(1,...valid.map(row=>Math.abs(row[state.order])));
      const list=(sign,label)=>`<div><h3>${label}</h3>${valid.filter(row=>row[state.order]*sign>0).sort((a,b)=>(b[state.order]-a[state.order])*sign).slice(0,10).map(row=>`<div class="fund-rank-row">${flowName(row)}<div class="fund-meter ${color(row[state.order])}"><i style="width:${100*Math.abs(row[state.order])/limit}%"></i></div><b class="${color(row[state.order])} num">${amount(row[state.order])}</b></div>`).join('')||'<p>暂无</p>'}</div>`;
      return `<div class="fund-rank-columns">${list(1,'流入榜')}${list(-1,'流出榜')}</div>`;
    }
    const metricHeaders=Object.entries(fields).map(([key,label])=>`<th><button class="button-text" data-fund-order="${key}" aria-label="按${label}排序">${label}${state.order===key?state.ascending?' ↑':' ↓':''}</button></th>`).join('');
    return `<div class="table-wrap"><table class="table fund-table" aria-label="资金排行"><thead><tr><th>对比</th><th>名称</th><th>涨跌幅</th>${metricHeaders}<th>资金日期</th></tr></thead><tbody>${rows.map(row=>{
      const key=rowKey(row),percent=row.symbol?Live.get(row.symbol)?.percent??row.percent:row.percent;
      return `<tr><td><input type="checkbox" data-fund-select="${e(key)}" aria-label="对比 ${e(row.name)}" ${state.selected.includes(key)?'checked':''}></td><td>${flowName(row)}</td><td class="${color(percent)} num">${Live.change(percent)}</td>${Object.keys(fields).map(metric=>`<td class="${color(row[metric])} num">${amount(row[metric])}</td>`).join('')}<td class="num">${e(row.time||'来源未标注')}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  function page() {
    const other=state.kind==='board'?buttonBar('group',[['industry','行业'],['concept','概念']],state.group):buttonBar('scope',[['rank','成交活跃股'],['favorites','自选股']],state.scope);
    return `${title('暗盘资金榜','按来源查看板块与个股资金，选择多只证券对比走势。',button('更新资金','swap','data-fund-refresh'))}
    <section class="card data-panel fund-controls">${buttonBar('kind',[['stock','个股'],['board','板块']],state.kind)}${other}
      ${buttonBar('mode',[['table','排行榜'],['bars','流入 / 流出']],state.mode)}
      <form id="fund-filter"><label>名称或代码 <input type="search" name="query" value="${e(state.query)}"></label>
      <label>交易日 <input type="date" name="date" max="${Live.clock().slice(0,10)}" value="${e(state.date)}"></label>
      <button class="button button-white" type="submit">查询</button></form></section>
    <section class="card fund-result">${headerCard('资金排行','A 股主力、大单、超大单来自行情源。明盘、暗盘及合计仅在数据源提供时显示。')}<p id="fund-status" class="side-note" role="status">${e(state.status)}</p><div id="fund-results">${results()}</div></section>
    <section class="card data-panel fund-compare">${headerCard('资金对比走势','从排行勾选最多 6 项，也可按板块或股票代码加入。')}
      <form id="fund-compare-form"><label>代码 <input name="code" placeholder="如 603305 / BK1036" required></label><button class="button button-white" type="submit">加入对比</button></form>
      <div id="fund-chips"></div><label class="fund-compare-metric">曲线指标 <select id="fund-metric">${Object.entries(keys).map(([key,label])=>`<option value="${key}" ${state.chartMetric===key?'selected':''}>${label}</option>`).join('')}</select></label>
      <div id="fund-chart-area"></div></section>`;
  }
  function paint() {
    const target=document.querySelector('#fund-results');
    if(!target)return;
    target.innerHTML=results();
    document.querySelector('#fund-status').textContent=state.status;
  }
  async function refresh() {
    if(view!=='funds'||state.loading||!Live.connected)return;
    const seq=++requestVersion,kind=state.kind,requested=state.date;
    state.loading=true;
    const query=state.query.toLowerCase().trim();
    const finish=()=>{state.loading=false;if(view==='funds')void refresh();};
    if((!requested||requested===Live.clock().slice(0,10))&&(kind==='board'||state.scope==='rank')) {
      state.status='正在读取实时资金排行…';paint();
      const rank=await Live.api('fund-ranks',{kind:kind==='board'?state.group:'stock',scope:data.mainBoardOnly?'main':'all'},18_000).catch(()=>null);
      if(seq!==requestVersion){finish();return;}
      const all=rank?.rows??[];
      const net=rank?.metric==='net';
      const day=requested||all.map(row=>row.time?.slice(0,10)).filter(Boolean).sort().at(-1);
      const ranked=all.filter(row=>(net?!requested:row.time?.startsWith(day??'none'))&&(!query||`${row.name} ${rowKey(row)}`.toLowerCase().includes(query)));
      if(ranked.length) {
        if(net)state.order='net';
        else if(state.order==='net')state.order='main';
        for(const row of ranked)catalog.set(rowKey(row),row);
        state.rows=ranked.map(row=>({...row,combined:combined(row)}));
        state.last=Date.now();state.loading=false;
        const stamp=net?'获取于 '+new Date(rank.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+' · 来源未标注交易日，按总净额展示':day;
        state.status=`${stamp} · ${rank.source??'资金排行'} · ${ranked.length} 项${rank.partial?' · 榜单部分返回':''}${rank.stale?' · 缓存':''}`;
        if(view==='funds'){paint();void plot();}
        return;
      }
    }
    if(kind==='board'&&!Live.state.sectors){
      try{Live.state.sectors=await Live.api('sectors');}catch{/* Keep a truthful empty state. */}
    }
    if(state.query&&!sourcePool().length&&kind==='stock'&&state.scope==='rank'){
      const symbol=Live.symbol(state.query);
      if(/^(?:sh|sz)\d{6}$/.test(symbol)&&matchesScope(symbol)) {
        try{const {quote}=await Live.api('quote',{symbol});if(quote?.name)catalog.set(symbol,quote);}catch{/* The provider may not know this security. */}
      }
    }
    const readyPool=sourcePool();
    const manual=catalog.get(Live.symbol(state.query));
    const pool=readyPool.length?readyPool:kind==='stock'&&state.scope==='rank'&&manual?[manual]:[];
    state.rows=[];state.status=pool.length?`核对 ${pool.length} 项资金样本…`:'暂无符合筛选的数据。';
    paint();
    let cursor=0;
    const period=kind==='board'||requested?'day':'minute';
    const rows=[];
    await Promise.all(Array.from({length:Math.min(5,pool.length)},async()=>{
      while(cursor<pool.length&&seq===requestVersion){
        const item=pool[cursor++];
        catalog.set(rowKey(item),item);
        const historyData=await history(item,period)??(period==='minute'?await history(item,'day'):null);
        const row=dated(historyData,requested);
        if(row)rows.push({...item,...row,combined:combined(row),source:historyData.source});
      }
    }));
    if(seq!==requestVersion){finish();return;}
    const reportDate=requested||rows.map(row=>row.time.slice(0,10)).sort().at(-1);
    if(state.order==='net')state.order='main';
    state.rows=rows.filter(row=>row.time.startsWith(reportDate??''));
    state.loading=false;state.last=Date.now();
    const sources=[...new Set(state.rows.map(row=>row.source).filter(Boolean))].join('、');
    state.status=state.rows.length?`${reportDate} · 同日有效 ${state.rows.length} / ${pool.length} 项 · ${sources} · 仅在所示样本中排序 · 获取时间 ${Live.clock().slice(11)}`:
      `${requested||'当前交易日'}暂无资金数据，有效 0 / ${pool.length} 项。`;
    if(view==='funds'){paint();void plot();}
  }
  function renderChart(canvas,series,metric) {
    let hoverIndex=-1;
    const times=[...new Set(series.flatMap(line=>[...line.values.keys()]))].sort();
    const all=series.flatMap(line=>[...line.values.values()]);
    const min=Math.min(0,...all), max=Math.max(0,...all);
    const delta=max-min||1;
    const readout=document.querySelector('#fund-readout');
    function draw(){
      const width=canvas.clientWidth,height=canvas.clientHeight,ratio=Math.min(devicePixelRatio||1,2);
      if(!width||!height)return;
      canvas.width=width*ratio;canvas.height=height*ratio;
      const ctx=canvas.getContext('2d');ctx.scale(ratio,ratio);
      const left=75,right=width-19,top=16,bottom=height-35;
      if(right<=left)return;
      const x=index=>left+(right-left)*index/Math.max(1,times.length-1);
      const y=value=>bottom-(bottom-top)*(value-min)/delta;
      ctx.font='11px sans-serif';ctx.fillStyle='#60635f';ctx.textAlign='right';
      for(let tick=0;tick<=4;tick++){
        const value=min+delta*tick/4,at=y(value);
        ctx.strokeStyle='#e5e9e5';ctx.beginPath();ctx.moveTo(left,at);ctx.lineTo(right,at);ctx.stroke();
        ctx.fillText(amount(value),left-6,at+3);
      }
      ctx.strokeStyle='#8d9790';ctx.beginPath();ctx.moveTo(left,y(0));ctx.lineTo(right,y(0));ctx.stroke();
      ctx.textAlign='center';
      const indexes=[...new Set([0,Math.floor((times.length-1)/2),times.length-1])];
      for(const i of indexes)ctx.fillText(times[i].includes(' ')?times[i].slice(11):times[i].slice(5),Math.min(right-12,Math.max(left+12,x(i))),height-13);
      for(const [n,line] of series.entries()){
        ctx.strokeStyle=ctx.fillStyle=palette[n];ctx.lineWidth=1.7;ctx.beginPath();
        let started=false,last;
        times.forEach((time,i)=>{
          const value=line.values.get(time);
          if(!Number.isFinite(value)){started=false;return;}
          if(!started)ctx.moveTo(x(i),y(value));else ctx.lineTo(x(i),y(value));
          started=true;last={x:x(i),y:y(value)};
        });
        ctx.stroke();
        if(last){ctx.beginPath();ctx.arc(last.x,last.y,3,0,Math.PI*2);ctx.fill();}
      }
      const active=hoverIndex<0?times.length-1:hoverIndex;
      if(hoverIndex>=0){ctx.strokeStyle='#6c756f';ctx.beginPath();ctx.moveTo(x(active),top);ctx.lineTo(x(active),bottom);ctx.stroke();}
      readout.innerHTML=`<strong>${e(times[active])} · ${keys[metric]}</strong>`+series.map((line,index)=>`<span><i style="--series:${palette[index]}"></i>${e(line.name)} <b>${amount(line.values.get(times[active]))}</b></span>`).join('');
    }
    function move(event){const rect=canvas.getBoundingClientRect();hoverIndex=Math.min(times.length-1,Math.max(0,Math.round((event.clientX-rect.left-75)/(Math.max(1,rect.width-94))*(times.length-1))));draw();}
    function leave(){hoverIndex=-1;draw();}
    canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerdown',move);canvas.addEventListener('pointerleave',leave);
    const observer=new ResizeObserver(draw);observer.observe(canvas);draw();
    closeChart=()=>{observer.disconnect();canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerdown',move);canvas.removeEventListener('pointerleave',leave);};
  }
  let chartVersion=0;
  async function plot(){
    closeChart();
    const target=document.querySelector('#fund-chart-area'),chips=document.querySelector('#fund-chips');
    if(!target||!chips)return;
    const serial=++chartVersion;
    const selected=state.selected.map(key=>catalog.get(key)).filter(Boolean);
    const metric=state.chartMetric,date=state.date;
    chips.innerHTML=selected.map(row=>`<button class="button button-white" data-fund-remove="${e(rowKey(row))}" title="移除对比">${e(row.name)} ×</button>`).join('');
    if(!selected.length){target.innerHTML='<p>勾选排行项目后绘制真实资金走势。</p>';return;}
    target.innerHTML='<p>正在读取资金序列…</p>';
    const data=await Promise.all(selected.map(async item=>{
      const minute=!date||date===Live.clock().slice(0,10);
      const payload=(minute?await history(item,'minute'):null)??await history(item,'day');
      return {item,payload};
    }));
    if(serial!==chartVersion||!target.isConnected)return;
    const hasMinute=data.some(({payload})=>payload?.period==='minute');
    const series=data.filter(({payload})=>payload&&(hasMinute?payload.period==='minute':payload.period==='day')).map(({item,payload})=>{
      let rows=payload.rows;
      if(payload.period==='minute')rows=rows.filter(row=>row.time.startsWith(date||rows.at(-1).time.slice(0,10)));
      else rows=rows.filter(row=>!date||row.time<=date).slice(-25);
      return {name:item.name,source:payload.source,values:new Map(rows.map(row=>[row.time,metric==='combined'?combined(row):row[metric]]).filter(([,value])=>Number.isFinite(value)))};
    }).filter(line=>line.values.size);
    if(!series.length){target.innerHTML=empty('暂无该指标走势','源未提供此资金字段，或该日期尚无已录入序列。');return;}
    target.innerHTML=`<p>${hasMinute?'盘中累计':'每日净流入'} · ${series.length} / ${selected.length} 项有同频可比数据 · ${e([...new Set(series.map(line=>line.source).filter(Boolean))].join('、'))}</p><div id="fund-readout" class="fund-readout"></div><canvas id="fund-chart" aria-label="资金对比走势"></canvas>`;
    renderChart(target.querySelector('canvas'),series,metric);
  }
  function select(key){
    const found=state.selected.indexOf(key);
    if(found>=0)state.selected.splice(found,1);
    else if(state.selected.length<6)state.selected.push(key);
    else notify('最多同时对比 6 项。');
    paint();void plot();
  }
  function mount(){
    if(view!=='funds')return;
    void plot();
    if(!Live.connected){state.status='请先连接真实行情。';paint();}
    else if(!state.last)void refresh();
  }
  function openStock(row){
    if(!row?.symbol)return;
    catalog.set(row.symbol,row);
    state.kind='stock';state.scope='rank';state.query=row.symbol;state.date='';state.last=0;
    state.selected=[row.symbol];state.rows=[];requestVersion++;navigate('funds');
  }
  function scopeChanged(){
    requestVersion++;state.last=0;state.rows=[];
    state.selected=state.selected.filter(key=>!catalog.get(key)?.symbol||matchesScope(key));
    if(view==='funds'){paint();void refresh();}
  }
  document.addEventListener('click',event=>{
    const control=event.target.closest('button');
    if(view!=='funds'||!control)return;
    const {fundKind,fundGroup,fundScope,fundMode,fundOrder,fundRemove,fundBoard}=control.dataset;
    if(fundKind||fundGroup||fundScope){state.kind=fundKind??state.kind;state.group=fundGroup??state.group;state.scope=fundScope??state.scope;state.rows=[];state.last=0;requestVersion++;render();}
    if(fundMode){state.mode=fundMode;render();}
    if(fundOrder){state.ascending=state.order===fundOrder?!state.ascending:false;state.order=fundOrder;paint();}
    if(fundRemove)select(fundRemove);
    if(fundBoard)Boards.open(catalog.get(fundBoard),state.group);
    if(control.hasAttribute('data-fund-refresh'))void refresh();
  });
  document.addEventListener('change',event=>{
    if(view!=='funds')return;
    if(event.target.dataset.fundSelect)select(event.target.dataset.fundSelect);
    if(event.target.id==='fund-metric'){state.chartMetric=event.target.value;void plot();}
  });
  document.addEventListener('submit',async event=>{
    const form=event.target;
    if(view!=='funds'||!['fund-filter','fund-compare-form'].includes(form.id))return;
    event.preventDefault();
    const fields=new FormData(form);
    if(form.id==='fund-filter'){state.query=String(fields.get('query')).trim();state.date=String(fields.get('date'));requestVersion++;void refresh();return;}
    const code=String(fields.get('code')).trim().toUpperCase();
    const key=code.startsWith('BK')?code:Live.symbol(code);
    if(!key||!code.startsWith('BK')&&!matchesScope(key)){notify('请输入符合当前范围的股票或板块代码。');return;}
    if(!catalog.has(key)) {
      try{
        const item=code.startsWith('BK')?{code,name:code}:(await Live.api('quote',{symbol:key})).quote;
        if(!item?.name)throw Error('未找到证券');
        catalog.set(key,item);
      }catch{notify('当前无法获取该证券。');return;}
    }
    if(!state.selected.includes(key))select(key);
  });
  setInterval(()=>{if(view==='funds'&&!document.hidden&&!state.date)void refresh();},30_000);
  return {page,mount,refresh,openStock,scopeChanged,release:()=>closeChart()};
})();

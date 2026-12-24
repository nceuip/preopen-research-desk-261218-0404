const Live=(()=>{
  const staticSample=typeof globalThis.marketSample==='function'?globalThis.marketSample:null;
  const endpointKey='research-market-api-v1';
  let savedEndpoint='';
  try{savedEndpoint=localStorage.getItem(endpointKey)||'';}catch{/* Storage may be unavailable. */}
  function marketEndpoint(input) {
    const url=new URL(input);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('请输入不含账号、密钥或查询参数的 HTTPS 行情地址。');
    url.pathname=url.pathname.replace(/\/?$/,'/');
    return url.href;
  }
  let endpoint='';
  if(publicPage){
    const configured=document.querySelector('meta[name="market-api"]')?.content;
    try{if(savedEndpoint)endpoint=marketEndpoint(savedEndpoint);}catch{/* Ignore an outdated local setting. */}
    try{
      if(!endpoint&&configured)endpoint=configured==='/api/'?new URL(configured,location.href).href:marketEndpoint(configured);
    }catch{/* Invalid site defaults stay disconnected. */}
  }
  const connected=publicPage?!!endpoint:!!staticSample||/^https?:$/.test(location.protocol);
  const ticks=new Map(),universe=new Map(),context=new Map(),contextJobs=new Map();
  const state={last:null,error:false,fetching:false,sectors:null,sectorChecked:0,hotRanks:null,hotChecked:0};
  let queued=false;
  const fmt=(value,digits=2)=>Number.isFinite(value)?value.toLocaleString('zh-CN',{minimumFractionDigits:digits,maximumFractionDigits:digits}):'—';
  const change=value=>Number.isFinite(value)?`${value>0?'+':''}${fmt(value)}%`:'—';
  const direction=value=>value>0?'pos':value<0?'neg':'';
  const cash=value=>!Number.isFinite(value)?'—':Math.abs(value)>=1e8?`${fmt(value/1e8)} 亿`:`${fmt(value/1e4)} 万`;
  const clock=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'}).format(new Date());
  const localClock=ms=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(ms));
  const mainSymbol=/^(sh(?:60[0135]|68[89])|sz(?:00[0-3]|30[01]))\d{3}$/;
  function symbol(value) {
    const code=String(value||'').toLowerCase();
    if(/^(sh|sz)\d{6}$/.test(code)||/^99\d{4}$/.test(code))return code;
    if(/^(60[0135]|68[89]|5\d\d)\d{3}$/.test(code))return 'sh'+code;
    if(/^(00[0-3]|30[01]|1\d\d)\d{3}$/.test(code))return 'sz'+code;
    return '';
  }
  const builtIn=!sampleSite&&!!document.querySelector('meta[name="desk-cloud"]')&&!savedEndpoint;
  let retryDirectAt=0;
  async function api(path,params={},limit=path==='auction'||path==='board'?32_000:15_000) {
    if(!connected)throw Error('离线预览');
    const directFlow=path==='fund-flow'&&params.period==='minute'&&mainSymbol.test(params.symbol);
    if(builtIn&&(directFlow||Date.now()>=retryDirectAt&&['indices','quote','quotes','universe','bars'].includes(path))) {
      try {
        const payload=await DirectFeed.read(path,params);
        if(path==='universe')void DirectFeed.updateDirectory(()=>serverApi(path,params,limit)).catch(()=>{});
        return payload;
      } catch {
        if(path==='universe')retryDirectAt=Date.now()+60_000;
      }
    }
    if(!publicPage&&builtIn&&['sectors','hot-ranks','fund-ranks','board','fund-flow','auction','context','security-search'].includes(path)){
      const cloud=document.querySelector('meta[name="desk-cloud"]').content;
      try{
        const value=await MarketCheck.readAt(cloud,path,params,limit);
        if(!value.stale&&(path!=='auction'||value.rows?.length))return value;
        return await serverApi(path,params,limit).catch(()=>value);
      }catch{ /* The local adapters can still reach domestic sources. */ }
    }
    return serverApi(path,params,limit);
  }
  async function serverApi(path,params,limit) {
    const query=new URLSearchParams(params);
    if(staticSample) {
      const data=staticSample(path,query);
      if(data.error)throw Error(data.error);
      return data;
    }
    const resource=endpoint?new URL(path,endpoint).href:`/api/${path}`;
    const response=await fetch(`${resource}${query.size?'?'+query:''}`,{signal:AbortSignal.timeout(limit),cache:'no-store'});
    const payload=await response.json();
    if(!response.ok)throw Error(payload.error||'行情暂无回报');
    if(path==='universe'&&params.part==null)return MarketCheck.combineListings(payload,part=>serverApi(path,{part},limit));
    return payload;
  }
  const gate=document.querySelector('#public-connection');
  const form=document.querySelector('#market-api-form');
  const heading=document.querySelector('#market-api-heading');
  const settingsButton=document.querySelector('[data-market-settings]');
  const saveButton=document.querySelector('#market-api-save');
  const resetButton=document.querySelector('#market-api-reset');
  const message=document.querySelector('#market-api-message');
  const results=document.querySelector('#market-api-results');
  let settingsOpen=false, verifiedEndpoint='';
  function connectionPanel(){
    gate.hidden=!publicPage||connected&&!settingsOpen;
    settingsButton.hidden=!publicPage||!connected;
    settingsButton.setAttribute('aria-expanded',String(settingsOpen));
  }
  if(publicPage){
    settingsButton.setAttribute('aria-controls',gate.id);
    heading.textContent=connected?'行情连接':'行情服务尚未连接';
    if(connected)gate.querySelector('p').textContent='已连接行情服务。交易时段自动刷新，休市时显示最近交易日的报价。';
    resetButton.hidden=!savedEndpoint;
    form.elements.endpoint.value=endpoint.startsWith('https:')?endpoint:'';
    settingsButton.addEventListener('click',()=>{
      settingsOpen=!settingsOpen;
      connectionPanel();
      if(settingsOpen)form.elements.endpoint.focus();
    });
    form.elements.endpoint.addEventListener('input',()=>{
      verifiedEndpoint='';saveButton.hidden=true;results.hidden=true;message.textContent='';
    });
    resetButton.addEventListener('click',()=>{
      try{localStorage.removeItem(endpointKey);location.reload();}
      catch{message.textContent='浏览器无法修改本机连接设置。';}
    });
    saveButton.addEventListener('click',()=>{
      if(!verifiedEndpoint)return;
      try{localStorage.setItem(endpointKey,verifiedEndpoint);location.reload();}
      catch{message.textContent='浏览器无法保存本机连接设置。';}
    });
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const input=form.elements.endpoint, submitted=input.value;
      const submit=form.querySelector('button[type="submit"]');
      verifiedEndpoint='';saveButton.hidden=true;results.hidden=true;submit.disabled=true;
      message.textContent='正在检查报价、K 线和资金榜…';
      try{
        const url=marketEndpoint(submitted);
        const report=await MarketCheck.run((route,params)=>MarketCheck.readAt(url,route,params));
        if(input.value!==submitted)return;
        results.replaceChildren(...report.items.map(({ok,label,detail})=>{
          const row=document.createElement('li');
          row.textContent=`${label} · ${ok?'可用':'缺失'} · ${detail}`;
          return row;
        }));
        results.hidden=false;
        message.textContent=report.complete?'所检查项目均有数据。':report.canConnect?'基础报价可用，部分功能待补。':'基础报价检查未通过。';
        if(report.canConnect){verifiedEndpoint=url;saveButton.hidden=false;}
      }catch(error){message.textContent=error.message;}
      finally{submit.disabled=false;}
    });
  }
  function marketSession(now=clock()) {
    const weekday=new Date(now.slice(0,10)+'T00:00:00Z').getUTCDay();
    if(weekday===0||weekday===6)return '休市';
    const time=now.slice(11,16);
    if(time<'09:15')return '盘前';
    if(time<'09:30')return '集合竞价';
    if(time<'11:30')return '连续竞价时段';
    if(time<'13:00')return '午间休市';
    if(time<'14:57')return '连续竞价时段';
    if(time<'15:00')return '收盘集合竞价时段';
    return '已收盘';
  }
  function quoteState(quote) {
    if(!quote)return '';
    const now=clock();
    const session=marketSession(now);
    if(session==='休市')return quote.date?`休市 · 最近交易日 ${quote.date}`:'休市 · 等待最近收盘数据';
    if(quote.date&&quote.date!==now.slice(0,10)) {
      if(['盘前','集合竞价','午间休市','收盘集合竞价时段','已收盘'].includes(session))return `休市 · 最近交易日 ${quote.date}`;
      return `暂无今日行情 · 最近交易日 ${quote.date}`;
    }
    if(quote.stale)return '历史报价';
    const elapsed=Date.parse(now.replace(' ','T')+'+08:00')-Date.parse(`${quote.date}T${quote.time}+08:00`);
    if(marketSession(now)==='连续竞价时段' && Number.isFinite(elapsed)&&elapsed>150_000)return '时间戳滞后';
    return marketSession(now);
  }
  function addIndex(payload) {
    putTicks(payload.indices,payload);
    if(!payload.stale)state.last=Date.parse(payload.at)||Date.now();
    statusLine();
  }
  function addUniverse(payload) {
    universe.clear();
    for(const row of payload.rows)universe.set(row.symbol,{...row,stale:payload.stale,source:row.source??payload.source??'市场快照'});
    paint();
  }
  function putTicks(rows,payload) {
    for(const row of rows??[]) {
      if(!row?.symbol||!(row.price>0))continue;
      const existing=ticks.get(row.symbol);
      const asOf=Date.parse(payload?.at)||0;
      const incoming=row.date&&row.time?`${row.date} ${row.time}`:'';
      const current=existing?.date&&existing?.time?`${existing.date} ${existing.time}`:'';
      if(current>incoming||current===incoming&&existing&&((!existing.stale&&payload?.stale)||existing.asOf>asOf))continue;
      ticks.set(row.symbol,{...row,stale:!!(row.stale||payload?.stale),source:payload?.source??row.source??'证券行情',asOf,checked:Date.now()});
    }
  }
  function get(code) {
    const key=symbol(code);
    const tick=ticks.get(key),listing=universe.get(key);
    if(!tick||!listing||!(listing.price>0)||listing.stale)return tick??listing??null;
    if(listing.date&&listing.time&&tick.date&&tick.time) {
      return `${listing.date} ${listing.time}`>`${tick.date} ${tick.time}`?listing:tick;
    }
    // Sina's list may include a time without a trading date. Compare it only
    // with a near-contemporaneous detailed quote on the verified market day.
    const marketDate=ticks.get('sh000001')?.date;
    if(marketDate&&tick.date===marketDate&&listing.amount>0&&listing.time&&tick.time) {
      const seconds=(Date.parse(`${marketDate}T${listing.time}+08:00`)-Date.parse(`${marketDate}T${tick.time}+08:00`))/1000;
      if(seconds>0&&seconds<=45)return listing;
    }
    return tick;
  }
  function cells(ticker) {
    const key=symbol(ticker);
    const sample=key.startsWith('99');
    const q=get(key);
    const digits=/^(sh5|sz1)/.test(key)?3:2;
    const detail=sample?'演示股票，使用演示数据':q?.time?`${q.source||'行情'} · ${q.date||''} ${q.time} ${quoteState(q)}`:'等待报价';
    return `<td class="align-right num live-quote ${direction(q?.percent)}" data-live-symbol="${e(key)}" data-live-field="price" title="${e(detail)}">${sample?'演示':fmt(q?.price,digits)}</td><td class="align-right num live-quote ${direction(q?.percent)}" data-live-symbol="${e(key)}" data-live-field="percent" title="${e(detail)}">${change(q?.percent)}</td>`;
  }
  function paint() {
    for(const element of document.querySelectorAll('[data-live-symbol]')) {
      const key=element.dataset.liveSymbol;
      if(key.startsWith('99'))continue;
      const q=get(key);
      const digits=/^(sh5|sz1)/.test(key)?3:2;
      const field=element.dataset.liveField;
      element.classList.toggle('pos',field!=='time'&&(q?.percent??0)>0);
      element.classList.toggle('neg',field!=='time'&&(q?.percent??0)<0);
      element.textContent=field==='price'?fmt(q?.price,digits):field==='amount'?cash(q?.amount):field==='time'?q?.time||'—'
        :field==='indexMove'?`${change(q?.percent)}${q?.amount?`　${cash(q.amount)}`:''}`:change(q?.percent);
      element.title=q?.time?`${q.source||'行情'} · ${q.date||''} ${q.time} ${quoteState(q)}`:'报价暂缺';
    }
    Portfolio.revalue();
    if(view==='watchlist')Watchlist.paint();
    if(view==='stock')Terminal.syncQuote();
  }
  function statusLine() {
    const element=document.querySelector('#live-update');
    if(!element)return;
    const q=ticks.get('sh000001');
    const freshness=quoteState(q);
    const closed=freshness.startsWith('休市');
    const label=!connected?'离线预览':state.fetching?'更新中':state.error?'部分数据待更新':closed||freshness==='时间戳滞后'||freshness==='历史报价'?freshness:state.last?'自动更新':'连接行情中';
    element.classList.toggle('active',state.last!==null&&!state.error&&!closed&&!['历史报价','时间戳滞后'].includes(freshness));
    element.textContent=`${label}${state.last&&!closed?' · '+localClock(state.last):''}`;
    element.title=`${q?.time?`指数报价 ${q.date} ${q.time} · ${freshness}。`:''}可见证券约每 12 秒轮询，批量行情约两分钟更新。`;
  }
  const lookupContext=code=>context.get(symbol(code))?.value??null;
  async function fetchContext(code) {
    const key=symbol(code);
    if(!connected||!mainSymbol.test(key))return null;
    const prior=context.get(key);
    if(prior&&Date.now()-prior.checked<105_000)return prior.value;
    if(contextJobs.has(key))return contextJobs.get(key);
    const task=api('context',{symbol:key}).then(value=>{context.set(key,{value,checked:Date.now()});return value;}).catch(()=>{
      const value=prior?{...prior.value,stale:true}:{error:'暂无可用资讯'};
      context.set(key,{value,checked:Date.now()});return value;
    }).finally(()=>contextJobs.delete(key));
    contextJobs.set(key,task);
    return task;
  }
  function board(code,fallback) {
    const industry=lookupContext(code)?.profile?.industry;
    const source=state.sectors?.industry??[];
    const row=source.find(item=>item.name===industry);
    return {name:industry||fallback||'资料待补',percent:row?.percent??null};
  }
  function replaceLinks(items,count) {
    return [...items].sort((a,b)=>(b.date??'').localeCompare(a.date??'')).slice(0,count);
  }
  function newsMarkup(code,count=1) {
    if(!mainSymbol.test(symbol(code)))return '<span class="muted">不适用</span>';
    const value=lookupContext(code);
    if(!value)return '<span class="muted">读取资讯</span>';
    const items=replaceLinks([...(value.news?.announcements??[]),...(value.news?.articles??[])],count);
    if(!items.length)return `<span class="muted">${value.error?'资讯源暂缺':'暂无可用资讯'}</span>`;
    return `<div class="news-links">${items.map(item=>`<div><a href="${e(item.url)}" title="${e(item.title)}" target="_blank" rel="noopener">${e(item.title)}</a><small>${e(item.date||'时间未提供')} · ${e(item.source)}${value.stale||value.news.stale?' · 缓存':''}</small></div>`).join('')}</div>`;
  }
  function paintContext() {
    for(const node of document.querySelectorAll('[data-context-news]'))node.innerHTML=newsMarkup(node.dataset.contextNews,Number(node.dataset.newsCount)||1);
    for(const node of document.querySelectorAll('[data-context-board]')) {
      const item=board(node.dataset.contextBoard,node.dataset.boardFallback);
      node.innerHTML=`${e(item.name)}${Number.isFinite(item.percent)?` <b class="num ${direction(item.percent)}">${change(item.percent)}</b>`:''}`;
    }
  }
  async function refresh(manual=false) {
    if(!connected){statusLine();return;}
    if(state.fetching)return;
    state.fetching=true;statusLine();
    const visible=[...document.querySelectorAll('[data-live-symbol]')].map(x=>x.dataset.liveSymbol);
    const holdings=document.querySelector('[data-holding-symbols]')?.dataset.holdingSymbols.split(',')??[];
    const codes=[...new Set([...visible,...holdings].filter(code=>code&&!code.startsWith('99')))];
    const groups=[];
    for(let i=0;i<codes.length;i+=50)groups.push(codes.slice(i,i+50));
    const contextCodes=[...new Set([...document.querySelectorAll('[data-context-news],[data-context-board]')].map(x=>x.dataset.contextNews||x.dataset.contextBoard))];
    const requests=groups.filter(group=>manual||group.some(code=>!ticks.has(code)||Date.now()-(ticks.get(code).checked??0)>10_000)).map(group=>api('quotes',{symbols:group.join(',')}).then(payload=>{
      putTicks(payload.quotes,payload);if(!payload.stale)state.last=Date.parse(payload.at)||Date.now();paint();
    }));
    if(manual||Date.now()-state.sectorChecked>(state.sectors?.concept?.length&&state.sectors?.industry?.length?52_000:4500)) {
      state.sectorChecked=Date.now();
      requests.push(api('sectors',{},20000).then(value=>{state.sectors=value;paintContext();if(view==='themes')Boards.syncCards();}));
    }
    if(view==='market'&&(manual||Date.now()-state.hotChecked>35_000||!state.hotRanks)) {
      state.hotChecked=Date.now();
      requests.push(api('hot-ranks',{scope:data.mainBoardOnly?'main':'all'},25_000).then(value=>{
        state.hotRanks=value;
        if(view==='market')Terminal.syncHotRanks();
      }));
    }
    const contextTask=async()=>{
      let index=0;
      await Promise.all(Array.from({length:Math.min(4,contextCodes.length)},async()=>{
        while(index<contextCodes.length){await fetchContext(contextCodes[index++]);paintContext();}
      }));
    };
    void contextTask();
    const results=await Promise.allSettled(requests);
    if(requests.length)state.error=results.some(item=>item.status==='rejected');
    state.fetching=false;statusLine();
  }
  function queue() {
    paint();paintContext();statusLine();
    if(queued)return;
    queued=true;
    setTimeout(()=>{queued=false;void refresh();},200);
  }
  function sectorPanel() {
    const time=state.sectors?.at?localClock(state.sectors.at):'待更新';
    const body=(kind,label)=>`<section class="card data-panel live-sector"><h2>${label}</h2>${state.sectors?.[kind]?.length?`<div class="board-list">${state.sectors[kind].slice(0,10).map(item=>`<div><span>${e(item.name)}</span><b class="num ${direction(item.percent)}">${change(item.percent)}</b>${item.leaderCode?`<button class="button-text" data-symbol="${e(symbol(item.leaderCode))}">${e(item.leader||item.leaderCode)} <span class="num ${direction(item.leaderPercent)}">${change(item.leaderPercent)}</span></button>`:''}</div>`).join('')}</div>`:'<p>板块行情正在加载或暂不可用。</p>'}</section>`;
    const origins=state.sectors?.sourceMap;
    const source=origins?Object.entries(origins).map(([kind,label])=>`${kind==='industry'?'行业':'概念'} ${label}`).join(' · '):'公开行情';
    return `<p class="live-sector-meta">${source} · 本次拉取 ${time}${state.sectors?.stale?' · 缓存':''}</p><div class="content-grid">${body('industry','行业涨幅榜')}${body('concept','概念涨幅榜')}</div>`;
  }
  function paintSectors() {const area=document.querySelector('#live-sector-content');if(area)area.innerHTML=sectorPanel();}
  return {api,connected,connectionPanel,state,quoteState,marketSession,get,symbol,addIndex,addUniverse,putTicks,queue,refresh,cells,board,newsMarkup,sectorPanel,clock,localClock,fmt,change,direction,fetchContext,lookupContext};
})();

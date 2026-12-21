const Terminal=(()=>{
  const onServer=Live.connected;
  const times=[['line','分时'],['day','日K'],['week','周K'],['month','月K'],['m1','1分'],['m5','5分'],['m15','15分'],['m30','30分'],['m60','60分']];
  const fastPeriod=period=>period==='line'||period==='m1';
  const status={indices:null,universe:null,connected:false,attempted:false,busy:false,error:''};
  const picker={search:'',sort:'amount',page:0};
  let detail=null;
  let from='market';
  let returnScroll=0;
  let refreshLock=false;
  const descriptors=[['sh000001','上证指数'],['sz399001','深证成指'],['sz399006','创业板指'],['sh000300','沪深300'],['sh000688','科创50'],['sh000905','中证500']];
  const sources={indicator:'https://www.fidelity.com/webcontent/ap130058-research-experience-content/23.01/chartGuide/indicators.pdf',chan:'https://chanlun108.cn/chanzhongshuochan108ke/62',sina:'https://finance.sina.com.cn/stock/',qq:'https://gu.qq.com/',auction:'https://tushare.pro/document/2?doc_id=290'};
  const number=(value,digits=2)=>Number.isFinite(value)?value.toLocaleString('zh-CN',{minimumFractionDigits:digits,maximumFractionDigits:digits}):'—';
  const direction=value=>value>0?'pos':value<0?'neg':'';
  const pctPoint=value=>Number.isFinite(value)?`${value>0?'+':''}${number(value)}%`:'—';
  const decimals=symbol=>/^(sh5|sz1)/.test(symbol)?3:2;
  const cash=value=>!Number.isFinite(value)?'—':Math.abs(value)>=1e8?`${number(value/1e8)} 亿`:`${number(value/1e4)} 万`;
  const clock=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'}).format(new Date());
  const getRows=()=> (status.universe?.rows??[]).filter(row=>matchesScope(row.symbol));
  const currentCodes=()=>new Map((result?.stocks??[]).map(stock=>[stock.code,stock]));
  const openLink=(url,label)=>`<a href="${url}" target="_blank" rel="noopener">${label}</a>`;
  const action=(label,glyph,value,tone='white')=>button(label,glyph,`data-terminal="${value}"`,tone);
  const labeled=(label,value,clazz='')=>`<div><small>${label}</small><strong class="num ${clazz}">${value}</strong></div>`;
  function symbolFor(code) {
    const clean=String(code||'').trim().toLowerCase();
    if(/^(sh|sz)\d{6}$/.test(clean)) return clean;
    if(/^99\d{4}$/.test(clean)) return clean;
    if(/^(00[0-3]|30[01]|1\d{2})\d{3}$/.test(clean))return `sz${clean}`;
    if(/^(60[0135]|68[89]|5\d{2})\d{3}$/.test(clean))return `sh${clean}`;
    return '';
  }

  async function api(route,params={}) {
    if(!onServer) throw Error('请通过本机行情版打开网站。');
    const timeout=route==='universe'?48000:route==='quote'||fastPeriod(params.period)?6500:13000;
    return Live.api(route,params,timeout);
  }

  function stats(rows) {
    const quoted=rows.filter(row=>row.price>0 && Number.isFinite(row.percent));
    const counts={up:0,flat:0,down:0,amount:0};
    for(const row of quoted) {
      counts[row.percent>0?'up':row.percent<0?'down':'flat']++;
      counts.amount+=row.amount??0;
    }
    return {...counts,n:quoted.length,rate:quoted.length?counts.up/quoted.length:null};
  }
  function homeLists() {
    const query=picker.search.trim().toLowerCase();
    const rows=getRows().filter(row=>!query||`${row.code} ${row.name} ${row.symbol}`.toLowerCase().includes(query)).map(row=>({...row,...Live.get(row.symbol)}));
    const sorts={amount:(a,b)=>(b.amount??-1)-(a.amount??-1),up:(a,b)=>(b.percent??-Infinity)-(a.percent??-Infinity),down:(a,b)=>(a.percent??Infinity)-(b.percent??Infinity)};
    rows.sort(sorts[picker.sort]);
    const max=Math.max(1,Math.ceil(rows.length/12));
    picker.page=Math.min(picker.page,max-1);
    if(!rows.length) return empty('暂无匹配行情',query?'可直接按六位代码打开个股或 ETF。':'正在等待行情列表，行情连接状态见页面顶部。');
    return `<div class="table-wrap"><table class="table quote-table" aria-label="沪深股票行情"><thead><tr><th>证券</th><th>市场</th><th class="align-right">最新价</th><th class="align-right">涨跌幅</th><th class="align-right">成交额</th><th>报价时间</th></tr></thead><tbody>${rows.slice(picker.page*12,picker.page*12+12).map(item=>`<tr><td><button class="ticker" data-symbol="${e(item.symbol)}"><strong>${e(item.name)}</strong><small class="mono">${e(item.code)}</small></button></td><td>${e(item.board)}</td>${Live.cells(item.symbol)}<td class="align-right num" data-live-symbol="${e(item.symbol)}" data-live-field="amount">${cash(item.amount)}</td><td class="num" data-live-symbol="${e(item.symbol)}" data-live-field="time">${e(item.time??'—')}</td></tr>`).join('')}</tbody></table></div><div class="table-foot"><span>共 ${int(rows.length)} 只</span>${pager(picker.page,max,'market-page')}</div>`;
  }

  function market() {
    const metrics=stats(getRows());
    const indexStamp=Live.get('sh000001');
    const connection=status.connected?Live.marketSession()==='休市'?`休市 · 最近交易日 ${indexStamp?.date??''}`:status.indices?.stale||status.universe?.stale?'显示缓存':'行情已连接':!status.attempted?'连接行情中':onServer?'行情连接暂不可用':'离线预览';
    const coverage=!!status.universe && status.universe.pages<status.universe.totalPages;
    return `${title('大盘行情','沪深行情、涨跌分布和成交活跃度',action('刷新行情','swap','refresh','primary'))}
      <div class="terminal-status"><span class="connection ${status.connected?'online':''}">${connection}</span><span>${indexStamp?.date?`指数报价 ${e(indexStamp.date)} ${e(indexStamp.time)} · 北京时间`:'等待指数报价'}</span><span>${status.universe?`沪深股票覆盖 ${int(getRows().length)} 只${coverage?' · 部分分页未返回':''}`:''}</span></div>
      <section class="index-grid" aria-label="主要指数">${descriptors.map(([symbol,name])=>{const quote=Live.get(symbol);return `<button class="index-card card" data-symbol="${symbol}"><span>${name}${icon('chevron')}</span><strong class="num ${direction(quote?.percent)}" data-live-symbol="${symbol}" data-live-field="price">${number(quote?.price)}</strong><small class="num ${direction(quote?.percent)}" data-live-symbol="${symbol}" data-live-field="indexMove">${pctPoint(quote?.percent)}${quote?.amount?`　${cash(quote.amount)}`:''}</small></button>`;}).join('')}</section>
      <div class="terminal-columns"><section class="card">${headerCard('沪深股票行情','列表和个股详情使用同一报价缓存，报价时间随每只股票更新。')}
      <div class="market-toolbar"><div class="segments" aria-label="行情排序">${[['amount','成交额'],['up','涨幅'],['down','跌幅']].map(([key,label])=>`<button class="segment ${picker.sort===key?'active':''}" data-market-sort="${key}">${label}</button>`).join('')}</div><form id="market-search" role="search"><label class="searchbox wide-search">${icon('search')}<input id="market-query" aria-label="搜索沪深股票或 ETF" placeholder="代码 / 名称 / ETF" value="${e(picker.search)}"></label><button class="button button-white" type="submit">打开</button></form></div><div id="market-list">${homeLists()}</div></section>
      <aside class="side-stack"><section class="card data-panel"><h2>涨跌分布</h2><div class="distribution"><i style="width:${metrics.n?metrics.up/metrics.n*100:0}%"></i><i style="width:${metrics.n?metrics.flat/metrics.n*100:0}%"></i><i style="width:${metrics.n?metrics.down/metrics.n*100:0}%"></i></div><div class="distribution-legend">${labeled('上涨',int(metrics.up),'pos')}${labeled('平盘',int(metrics.flat))}${labeled('下跌',int(metrics.down),'neg')}</div><div class="market-amount"><small>已覆盖股票成交额</small><strong class="num">${metrics.n?cash(metrics.amount):'—'}</strong></div></section>
      <section class="card data-panel"><h2>板块概览</h2><p>按沪深全市场分板统计</p><div class="board-list">${['沪市主板','深市主板','创业板','科创板'].map(board=>{const s=stats((status.universe?.rows??[]).filter(row=>row.board===board));return `<div><span>${board}</span><b class="num">${s.rate===null?'—':pct(s.rate,0)}</b><small>${s.n?`${int(s.n)} 只 · 上涨占比`:'等待行情'}</small></div>`;}).join('')}</div><button class="button-text" data-view="themes">竞价题材 ${icon('arrow')}</button></section>
      ${!onServer&&!publicPage?'<section class="card data-panel"><h2>行情连接</h2><p>启动本机行情版即可刷新真实行情。离线版可打开盘前总览，使用演示股查看 K 线。</p><button class="button-text" data-view="overview">查看演示盘前名单</button></section>':''}</aside></div>
      <footer class="footer"><span>${e(status.error||'可见证券和指数约每 12 秒轮询，批量行情约每两分钟更新。报价时间由行情源提供。')}</span><span>${openLink(sources.sina,'新浪行情')}　${openLink(sources.qq,'腾讯行情')}</span></footer>`;
  }

  const updateMarketList=()=>{const target=document.querySelector('#market-list'); if(target){target.innerHTML=homeLists();Live.queue();}};
  async function refreshMarket(manual=false, includeUniverse=true) {
    if(refreshLock)return;
    if(!onServer) { status.attempted=true; if(manual)notify('当前为离线预览。启动本机行情版后可接收市场数据。'); if(view==='market')render(); return; }
    refreshLock=true; status.busy=true;
    if(manual)notify('正在读取最新报价。');
    function refreshDisplay() {
      if(view!=='market')return;
      const input=document.querySelector('#market-query');
      const focused=document.activeElement===input;
      const cursor=focused?input.selectionStart:null;
      render();
      if(focused){const next=document.querySelector('#market-query');next.focus();next.setSelectionRange(cursor,cursor);}
    }
    const requests=[api('indices').then(value=>{status.indices=value;Live.addIndex(value);status.connected=true;refreshDisplay();})];
    if(includeUniverse) requests.push(api('universe').then(value=>{status.universe=value;Live.addUniverse(value);status.connected=true;refreshDisplay();if(view==='search')void StockSearch.refresh();if(view==='funds')void Funds.refresh();}));
    const outcomes=await Promise.allSettled(requests);
    status.busy=false;status.attempted=true;refreshLock=false;
    const failure=outcomes.find(x=>x.status==='rejected');
    status.error=failure?`部分行情暂不可用。${failure.reason.message}`:'';
    status.connected=!failure || outcomes.some(x=>x.status==='fulfilled');
    refreshDisplay();
    if(manual)notify(failure?status.error:'行情已刷新。');
    Auction.setMarket(status.universe,status.indices);
    if(Auction.active())void Auction.load();
    Screener.maybeRun();
  }

  function closedBars(bars,period,source) {
    if(source==='演示')return bars;
    const now=clock();
    const date=now.slice(0,10);
    const time=now.slice(11,16);
    const end=bars.at(-1)?.time||'';
    if(!end)return bars;
    if(period==='day')return end.slice(0,10)===date&&time<'15:00'?bars.slice(0,-1):bars;
    if(period==='month')return end.slice(0,7)===date.slice(0,7)?bars.slice(0,-1):bars;
    if(period==='week') {
      const today=new Date(`${date}T00:00:00Z`);
      const days=(today.getUTCDay()+6)%7;
      const monday=new Date(today.getTime()-days*86400000).toISOString().slice(0,10);
      return end.slice(0,10)>=monday&&!(days>=5||(days===4&&time>='15:00'))?bars.slice(0,-1):bars;
    }
    const unfinished=period==='m1'&&end.slice(0,16)===now.slice(0,16)&&time<'15:00';
    return end.length>=16&&(unfinished||end.slice(0,16)>now.slice(0,16))?bars.slice(0,-1):bars;
  }

  function stockHeader(q,item) {
    const qPrice=q?.price??(item.demo?detail.bars?.bars?.at(-1)?.close:null);
    const isIndex=descriptors.some(([code])=>code===item.symbol);
    const name=q?.name??item.name??item.symbol.slice(2);
    const savedKey=item.symbol.startsWith('99')?'demo':'real';
    const exists=Object.hasOwn(data.saved[savedKey],item.code);
    const listing=getRows().find(row=>row.symbol===item.symbol);
    const price=value=>number(value,decimals(item.symbol));
    const quoteItems=[['今开',price(q?.open)],['最高',price(q?.high)],['最低',price(q?.low)],['昨收',price(q?.previous)],['成交额',cash(q?.amount)],['总量',q?.volume?`${int(q.volume)} 手`:'—'],['换手率',Number.isFinite(q?.turnover)?`${number(q.turnover)}%`:'—'],['振幅',Number.isFinite(q?.amplitude)?`${number(q.amplitude)}%`:'—']];
    if(!isIndex)quoteItems.push(['量比',number(q?.volumeRatio)],['总市值',q?.cap>0?`${number(q.cap)} 亿`:'—'],['流通市值',q?.floatCap>0?`${number(q.floatCap)} 亿`:'—'],['总股本',q?.shareCount>0?`${number(q.shareCount/1e8)} 亿股`:'—'],['市盈率 TTM',q?.pe>0?number(q.pe):'—'],['市盈率（静）',number(q?.peStatic)],['委比',q?.imbalance==null?'—':`${number(q.imbalance)}%`],['涨停 / 跌停',`${price(q?.upper)} / ${price(q?.lower)}`]);
    const showContext=listing||(!item.demo&&!isIndex&&!/^(sh5|sz1)/.test(item.symbol));
    return `<section class="card quote-hero"><div class="quote-identity"><div><button class="button-text" data-terminal="return-stock">${icon('left')}返回</button><div class="quote-name"><h1 tabindex="-1">${e(name)}</h1><small class="mono">${e(item.symbol.startsWith('99')?item.code:item.symbol.toUpperCase())}</small>${showContext?`<span class="tag pending" data-context-board="${e(item.symbol)}" data-board-fallback="${e(listing?.board||'行业待补')}">${e(Live.board(item.symbol,listing?.board).name)}</span>`:''}</div><div class="quote-price"><strong class="num ${direction(q?.percent)}">${price(qPrice)}</strong><b class="num ${direction(q?.percent)}">${Number.isFinite(q?.change)?(q.change>0?'+':'')+price(q.change)+' ':''}${pctPoint(q?.percent)}</b></div><small class="stock-quote-stamp">${item.demo?'演示价格':q?.time?`${e(q.date?q.date+' ':'')}${e(q.time)} 北京时间 · ${e(Live.quoteState(q))} · ${e(q.source??'行情')}`:e(detail.quoteError||'正在读取行情')}</small></div>${!isIndex?action(exists?'取消自选':'加入自选','star','favorite-stock','soft')+action('资金走势','wallet','funds-stock'):''}</div><div class="quote-figures">${quoteItems.map(([label,value])=>labeled(label,value)).join('')}</div></section>`;
  }

  function orderBook(q,item) {
    if(descriptors.some(([symbol])=>item.symbol===symbol))return '';
    if(item.demo)return '<section class="card data-panel book-card"><h2>五档盘口</h2><p>演示样本没有实际委托。请从大盘页打开真实股票。</p></section>';
    const scale=Math.max(1,...[...q?.bids??[],...q?.asks??[]].map(row=>row[1]??0));
    const levels=(rows,label,reverse)=>Array.from({length:5},(_,i)=>reverse?4-i:i).map(level=>{
      const [price,lots]=rows?.[level]??[];
      const active=price>0;
      return `<div><span>${label}${level+1}</span><button class="book-price num ${direction(active?price-(q?.previous??price):0)}" title="按此价格记一笔成交" data-record-quote="${e(item.symbol)}" data-record-price="${active?price:''}" data-record-name="${e(q?.name??item.name??item.code)}" data-record-side="${reverse?'buy':'sell'}" ${active?'':'disabled'}>${number(price,decimals(item.symbol))}</button><small class="num book-size ${reverse?'ask':'bid'}" style="--depth:${100*(lots??0)/scale}%">${int(lots)}</small></div>`;
    }).join('');
    const bids=q?.bids?.reduce((total,row)=>total+(row[1]||0),0)??0;
    const asks=q?.asks?.reduce((total,row)=>total+(row[1]||0),0)??0;
    const depth=bids+asks?100*bids/(bids+asks):50;
    const cadence=quoteCadence().quote/1000;
    const quoteTime=q?.time?`报价 ${e(q.time)}`:'等待报价';
    const feedback=detail.quoteError?'行情暂缓 · '+quoteTime:q?.stale?'缓存 · '+quoteTime:quoteTime;
    return `<section class="card data-panel book-card"><h2>五档盘口</h2><div class="book-feed"><time title="行情源报价时间">${feedback}</time><small>${sampleSite?'模拟行情':`约 ${cadence} 秒刷新`}</small></div><div class="depth-meter" role="img" aria-label="五档买盘 ${bids+asks?number(depth,0)+'%':'暂无'}"><i style="width:${depth}%"></i><i style="width:${100-depth}%"></i></div><div class="book-levels">${levels(q?.asks,'卖',true)}<hr>${levels(q?.bids,'买',false)}</div><button class="button-text book-record" data-record-quote="${e(item.symbol)}" data-record-price="${q?.price??''}" data-record-name="${e(q?.name??item.name??item.code)}" data-record-side="buy" ${q?.price>0?'':'disabled'}>${icon('plus')}按现价记买入</button></section>`;
  }

  function paintStockQuote(state) {
    if(view!=='stock'||detail!==state)return;
    const {quote,item}=state;
    const template=document.createElement('template');
    template.innerHTML=stockHeader(quote,item)+orderBook(quote,item);
    for(const selector of ['.quote-name h1','.quote-price','.stock-quote-stamp','.quote-figures','.book-feed','.depth-meter']) {
      const node=root.querySelector(selector), next=template.content.querySelector(selector);
      if(!node||!next)continue;
      if(node.innerHTML!==next.innerHTML)node.innerHTML=next.innerHTML;
      if(next.hasAttribute('aria-label'))node.setAttribute('aria-label',next.getAttribute('aria-label'));
    }
    const source=template.content.querySelectorAll('.book-card [data-record-quote]');
    root.querySelectorAll('.book-card [data-record-quote]').forEach((button,i)=>{
      const next=source[i];
      if(!next)return;
      button.dataset.recordPrice=next.dataset.recordPrice;
      button.dataset.recordName=next.dataset.recordName;
      button.disabled=next.disabled;
      button.className=next.className;
      if(!button.matches('.book-price'))return;
      if(button.textContent!==next.textContent)button.textContent=next.textContent;
      button.nextElementSibling.style.cssText=next.nextElementSibling.style.cssText;
      button.nextElementSibling.textContent=next.nextElementSibling.textContent;
    });
    const badge=document.querySelector('#mode-tag');
    badge.textContent=sampleSite?'模拟行情':quote?'行情数据':'等待行情';
    badge.classList.toggle('real',!sampleSite&&!!quote);
    document.querySelector('#stamp').textContent=quote?.date?`${quote.date} ${quote.time}`:'';
  }

  function referencePanel(bars,study,quote,item) {
    if(!study || descriptors.some(([symbol])=>symbol===item.symbol))return '';
    const tick=quote?.upper||quote?.lower;
    const recent=bars.at(-1)?.time?.slice(0,10);
    const matching=tick && recent && quote.date>=recent;
    const current=quote?.price??bars.at(-1)?.close;
    const digits=decimals(item.symbol);
    const plan=Technical.reference(bars,study,current,matching?quote.upper:null,matching?quote.lower:null,digits);
    if(!plan)return '';
    const band=price=>price?`${number(price[0],digits)} – ${number(price[1],digits)}`:'暂无确认价位';
    const labels=[[ '买入观察区',band(plan.buy),'回踩就近的已确认底分型，企稳后观察。'],['卖出观察区',band(plan.sell),'接近就近的已确认顶分型，关注反压。'],['失效参考',number(plan.risk,digits),'支撑下方 0.5 ATR，跌破需重新评估。']];
    return `<section class="card data-panel plan-card"><h2>价格观察与做 T</h2>${labels.map(([name,value,help])=>`<div><small>${name}</small><strong class="num">${value}</strong><p>${help}</p></div>`).join('')}<p>ATR(14) ${number(plan.range,digits)} 元${Number.isFinite(plan.target)?` · 参考盈亏比 ${number(plan.target)} : 1`:''}</p><p>普通 A 股做 T 以已有可卖持仓为前提。价位按当前周期结构计算，实际成交取决于报价、排队和成本。</p>${tradeCalculator(plan,quote,digits)}</section>`;
  }
  function levelsPanel(bars,study,price,digits,label='日 K',unit='元') {
    const {support,resistance}=Technical.levels(bars,study,price);
    return `<section class="card data-panel levels-card"><h2>支撑与阻力</h2><div class="level-values">${labeled('支撑位',Number.isFinite(support)?`${number(support,digits)} ${unit}`:'—')}${labeled('阻力位',Number.isFinite(resistance)?`${number(resistance,digits)} ${unit}`:'—')}</div><p>${label}近 60 根内，现价上下最近的已确认分型价。${support===null||resistance===null?' 暂缺价位显示为 —。':''}</p></section>`;
  }

  function tradeCalculator(plan,quote,digits) {
    const state=detail.calculator;
    const fields=[['buy','买入价',state.buy??plan.buy?.[1]??quote?.price??''],['sell','卖出价',state.sell??plan.sell?.[0]??''],['qty','股数',state.qty??100],['cost','双边费用（元）',state.cost??'']];
    return `<details id="t-calculator" class="t-calculator" ${state.open?'open':''}><summary>做 T 价差测算</summary><div class="fields">${fields.map(([key,label,value])=>`<label class="field">${label}<input type="number" min="0" step="${key==='qty'?'1':String(10**-(key==='cost'?2:digits))}" data-t-field="${key}" value="${e(value)}"></label>`).join('')}</div><p id="t-result" aria-live="polite"></p></details>`;
  }
  function calculateSpread() {
    const container=document.querySelector('#t-calculator');
    if(!container)return;
    const inputs=Object.fromEntries([...container.querySelectorAll('[data-t-field]')].map(input=>[input.dataset.tField,input.value===''?null:input.valueAsNumber]));
    const {buy,sell,qty,cost}=inputs;
    const output=document.querySelector('#t-result');
    if(!(buy>0) || !Number.isInteger(qty) || qty<=0 || cost===null || !(cost>=0)) {
      output.textContent='填写计划买卖价、股数及佣金、税费等双边费用。';return;
    }
    const digits=decimals(detail.item.symbol),precision=10**digits;
    const breakEven=Math.ceil((buy+cost/qty)*precision-1e-8)/precision;
    output.textContent=`保本卖出价 ${number(breakEven,digits)} 元${sell>0?` · 预计净差额 ${number((sell-buy)*qty-cost)} 元`:''}`;
  }

  function stock() {
    const {item,quote,period,bars,study,confirmedStudy,periodError,overlay,indicators,turns}=detail;
    const slice=confirmedStudy?[...confirmedStudy.signals].sort((a,b)=>b.confirmed-a.confirmed).slice(0,7):[];
    const realStock=!item.demo&&/^(sh(?:60[0135]|68[89])|sz(?:00[0-3]|30[01]))\d{3}$/.test(item.symbol);
    const daily=detail.daily,book=orderBook(quote,item);
    return `${stockHeader(quote,item)}
      <div class="terminal-columns stock-columns"><section class="card chart-card">${headerCard('价格走势',item.demo?'演示 K 线':bars?.source?`${bars.source}${period==='line'?' · 当日分时':' · 不复权'}${bars.stale?' · 缓存':''}`:'读取价格历史')}
      <div class="chart-tabs segments" aria-label="行情周期">${times.map(([key,label])=>`<button class="segment ${period===key?'active':''}" data-period="${key}" aria-pressed="${period===key}">${label}</button>`).join('')}</div>
      ${period!=='line'?`<div class="chart-tools"><label>主图<select id="overlay-select"><option value="ma" ${overlay==='ma'?'selected':''}>均线 MA</option><option value="boll" ${overlay==='boll'?'selected':''}>BOLL</option><option value="ema" ${overlay==='ema'?'selected':''}>EMA 12 / 26 / 50</option><option value="donchian" ${overlay==='donchian'?'selected':''}>唐奇安通道 20</option><option value="none" ${overlay==='none'?'selected':''}>K线</option></select></label><label><input id="turns-toggle" type="checkbox" ${turns?'checked':''}>缠论分型 / 笔 / 重叠区</label></div>`:''}
      <div class="stock-chart-body ${period==='line'&&book?'intraday-layout':''}"><div class="stock-chart-main">${bars?.bars?.length?`<div class="chart-readout mono" id="chart-readout"></div><div class="chart-surface"><canvas id="price-chart" aria-label="${period==='line'?'分时价格和成交量':'K线和技术指标图'}"></canvas><div class="chart-hover" hidden></div>${(period==='line'?['VOL']:indicators).map(panel=>`<div class="subchart-readout" data-indicator="${panel}"></div>`).join('')}${period==='line'?'':indicators.map((current,slot)=>`<div class="subchart-toolbar" data-slot="${slot}" role="group" aria-label="副图 ${slot+1} 指标">${Object.entries(PriceChart.panels).map(([key,label])=>`<button class="subchart-option ${current===key?'selected':''}" data-panel-index="${slot}" data-panel="${key}" aria-pressed="${current===key}">${label}</button>`).join('')}</div>`).join('')}</div><p class="chart-tip">${period==='line'?'昨收为 0.00% · 北京时间':'在每张副图下选择指标 · 滚轮缩放 · 拖动查看历史'}</p>`:empty(periodError?'K 线暂不可用':'正在读取行情',e(periodError??'等待数据源返回价格历史。'),periodError?action('重试','swap','refresh-stock'):'')}</div>${period==='line'?book:''}</div></section>
      <aside class="side-stack">${period!=='line'?book:''}${levelsPanel(daily?.bars??[],daily?.study,quote?.price??daily?.bars.at(-1)?.close,decimals(item.symbol),'日 K',descriptors.some(([symbol])=>symbol===item.symbol)?'点':'元')}${referencePanel(detail.confirmedBars??[],confirmedStudy,quote,item)}
      ${item.model?`<section class="card data-panel"><h2>竞价与次日退出</h2><div class="board-list"><div><span>盘前评分</span><b class="num">${item.model.score??'—'}</b>${tag(item.model.tier)}</div><div><span>次日全卖率</span><b class="num">${pct(item.model.exit.fullRate)}</b><small>${item.model.exit.n} 笔</small></div><div><span>全卖且净赚</span><b class="num">${pct(item.model.exit.profitRate)}</b></div></div><p>${e(item.model.reason)}</p></section>`:''}${realStock?`<section class="card data-panel"><h2>新闻与公司公告</h2><div data-context-news="${e(item.symbol)}" data-news-count="4">${Live.newsMarkup(item.symbol,4)}</div></section>`:''}</aside></div>
      ${period!=='line' && study?`<div class="terminal-columns signal-panel"><section class="card data-panel"><h2>最近已确认信号</h2>${slice.length?`<div class="board-list">${slice.map(signal=>`<div><span>${signal.name}</span><b class="num">${e(detail.confirmedBars[signal.confirmed]?.time??'—')}</b><small>${signal.price?`${number(signal.price)} 元`:''}</small></div>`).join('')}</div>`:'<p>当前周期尚无可确认的技术信号。</p>'}</section><section class="card data-panel"><h2>图表计算口径</h2><p>缠论按方向处理包含关系，三根合并 K 线确认分型。相邻反向分型满足间隔后连笔，连续三笔的价格交集绘成重叠区。</p><p>底背离比较更低的新低与零轴下抬高的 DIF。顶背离比较更高的新高与零轴上降低的 DIF。MACD 副图的虚线连接对应的 DIF 点，信号时间以右侧 K 线确认日为准。</p><div class="links">${openLink(sources.chan,'缠论分型原文')}${openLink(sources.indicator,'技术指标参考')}${openLink('https://docs.static.szse.cn/www/lawrules/rule/trade/current/W020260424690713155663.pdf','深交所交易规则')}</div></section></div>`:''}`;
  }

  function quoteCadence() {
    if(sampleSite)return {quote:30_000,chart:30_000};
    const session=Live.marketSession();
    const trading=['集合竞价','连续竞价时段','收盘集合竞价时段'].includes(session);
    return trading?{quote:1_000,chart:1_000}:{quote:15_000,chart:30_000};
  }

  function lineSnapshot(state) {
    const payload=state.bars, {quote}=state;
    const bars=payload.bars;
    const sameSession=quote && (!payload.date||quote.date===payload.date);
    const previous=sameSession?quote.previous:null;
    const latest=bars.at(-1);
    const time=quote?.time?.slice(0,5);
    const update={bars,previous,date:payload.date};
    if(sampleSite||!sameSession||quote.stale||quote.date!==Live.clock().slice(0,10)||!(quote.price>0)
      ||!latest||!time||time<latest.time||PriceChart.sessionSlot(time)===null)return update;
    const total=bars.reduce((sum,bar)=>sum+(bar.volume??0),0);
    if(!Number.isFinite(quote.volume)||quote.volume<total)return update;
    const replace=time===latest.time;
    const cumulativeAmount=bars.reduce((sum,bar)=>sum+(bar.amount??0),0);
    const extraAmount=Number.isFinite(quote.amount)&&quote.amount>=cumulativeAmount?quote.amount-cumulativeAmount:null;
    const amount=extraAmount!==null?(replace?(latest.amount??0):0)+extraAmount:replace?latest.amount:null;
    const volume=quote.volume-total+(replace?(latest.volume??0):0);
    const average=quote.amount>0&&quote.volume>0&&!descriptors.some(([symbol])=>symbol===state.item.symbol)
      ?quote.amount/(quote.volume*100):latest.average;
    const point={time,close:quote.price,volume,amount,average};
    return {...update,bars:[...(replace?bars.slice(0,-1):bars),point]};
  }

  function updateLine(state) {
    if(view!=='stock'||detail!==state||state.period!=='line'||!state.plot||!state.bars?.bars?.length)return;
    const {bars,previous,date}=lineSnapshot(state);
    state.plot.update(bars,previous,date);
  }

  function syncQuote() {
    if(view!=='stock'||!detail||detail.item.demo)return;
    const saved=Live.get(detail.item.symbol);
    if(!saved||saved===detail.quote)return;
    detail.quote=saved;
    paintStockQuote(detail);updateLine(detail);
  }

  async function refreshQuote(state,force=false) {
    if(state.quotePending||!force&&Date.now()<(state.quoteDue??0))return;
    state.quotePending=true;
    const started=Date.now();
    try {
      const value=state.item.demo?{quote:demoQuote(state.item),source:'演示'}:await api('quote',{symbol:state.item.symbol});
      if(!(value.quote?.price>0))throw Error('行情源暂无报价。');
      if(state.item.demo)state.quote={...value.quote,source:value.source};
      else {Live.putTicks([value.quote],value);state.quote=Live.get(state.item.symbol);}
      state.quoteError='';
      state.quoteFailures=0;
    } catch(error) {
      state.quoteError=error.message;
      state.quoteFailures=(state.quoteFailures??0)+1;
    } finally {
      state.quotePending=false;
      const cadence=quoteCadence().quote;
      state.quoteDue=Math.max(Date.now()+150,started+Math.min(30_000,cadence*2**Math.min(4,state.quoteFailures??0)));
      paintStockQuote(state);
      updateLine(state);
    }
  }

  function pollStock(force=false) {
    if(document.hidden||view!=='stock'||!detail||detail.item.demo)return;
    void refreshQuote(detail,force);
    if(fastPeriod(detail.period)&&!detail.fastRequest&&(force||Date.now()>=(detail.fastDue??0)))void loadStock(detail.item,detail.period,true);
  }

  async function loadStock(item,period,force=false) {
    const state=detail;
    const sequence=++state.sequence;
    const changed=state.period!==period;
    const cached=state.cycles.get(period);
    const mountedFast=!changed&&force&&fastPeriod(period)&&!!state.plot&&!!cached;
    state.period=period;
    state.periodError=null;
    if(fastPeriod(period))state.fastRequest=sequence;
    if(!mountedFast)state.plot=null;
    if(!cached){state.bars=null;state.study=null;state.confirmedStudy=null;state.confirmedBars=null;}
    else setStudy(state,cached,period);
    if(view==='stock'&&(!force||!cached))render();
    if(!state.quote)void refreshQuote(state,true);
    const active=()=>detail===state&&state.sequence===sequence;
    const started=Date.now();
    let failed=false;
    try {
      if(!cached||force||changed&&fastPeriod(period)) {
        const value=item.demo?{bars:Technical.demoBars(item.symbol,period),source:'演示'}:await api('bars',{symbol:item.symbol,period});
        if(!active())return;
        state.cycles.set(period,value);
        setStudy(state,value,period);
      }
    } catch(error) {
      failed=true;
      if(active()){state.periodError=error.message;if(state.bars)state.bars={...state.bars,stale:true};}
    } finally {
      if(state.fastRequest===sequence) {
        state.fastRequest=null;
        state.fastFailures=failed?(state.fastFailures??0)+1:0;
        state.fastDue=Math.max(Date.now()+150,started+Math.min(45_000,quoteCadence().chart*2**Math.min(3,state.fastFailures)));
      }
    }
    if(!active()||view!=='stock')return;
    if(mountedFast&&state.plot){
      if(period==='line')updateLine(state);
      else state.plot.update(state.bars.bars,state.quote?.previous,state.bars.date,state.study);
      return;
    }
    const inputKey=document.activeElement?.dataset?.tField;
    const position=window.scrollY;
    if(inputKey)state.calculator.open=true;
    render();
    if(force){window.scrollTo(0,position);if(inputKey)document.querySelector(`[data-t-field="${inputKey}"]`)?.focus({preventScroll:true});}
  }
  function demoQuote(item) {
    const day=Technical.demoBars(item.symbol,'day');
    const recent=day.at(-1),previous=day.at(-2).close;
    const delta=recent.close-previous;
    return {name:item.name,price:recent.close,change:delta,percent:100*delta/previous,previous,open:recent.open,high:recent.high,low:recent.low,
      volume:Math.round(recent.volume),amplitude:100*(recent.high-recent.low)/previous,upper:Number((previous*1.1).toFixed(2)),lower:Number((previous*0.9).toFixed(2)),
      volumeRatio:recent.volume/(day.slice(-6,-1).reduce((sum,bar)=>sum+bar.volume,0)/5),bids:[],asks:[]};
  }
  function setStudy(state,payload,period) {
    state.bars=payload;
    state.study=period==='line'?null:Technical.analyze(payload.bars);
    state.confirmedBars=period==='line'?null:closedBars(payload.bars,period,payload.source);
    state.confirmedStudy=state.confirmedBars?.length?Technical.analyze(state.confirmedBars):null;
    if(period==='day')state.daily={bars:state.confirmedBars,study:state.confirmedStudy};
    if(state.study && state.confirmedStudy) for(const key of ['points','turns','zones','signals']) state.study[key]=state.confirmedStudy[key];
  }
  function openStock(source) {
    const raw=typeof source==='string'?{symbol:source}:source;
    const symbol=symbolFor(raw.symbol??raw.code);
    if(!symbol){notify('可按六位沪深证券代码打开行情。');return;}
    if(!matchesScope(symbol)&&!symbol.startsWith('99')&&!descriptors.some(([code])=>code===symbol)){notify('当前仅看主板，取消勾选后可查看此证券。');return;}
    if(view!=='stock'){from=view;returnScroll=window.scrollY;}
    const row=getRows().find(quote=>quote.symbol===symbol);
    const code=symbol.startsWith('99')?symbol:symbol.slice(2);
    const index=descriptors.find(([key])=>key===symbol);
    const preview=Demo.snapshot.stocks.find(item=>item.code===code);
    const model=raw.tier?raw:currentCodes().get(code);
    const item={symbol,code,name:raw.name??row?.name??index?.[1]??preview?.name,model,demo:symbol.startsWith('99')};
    detail={item,period:'day',bars:null,cycles:new Map(),chart:new Map(),study:null,confirmedBars:null,confirmedStudy:null,quote:item.demo?null:Live.get(symbol),overlay:'ma',indicators:['VOL','MACD','RSI'],turns:true,sequence:0,calculator:{}};
    view='stock';window.scrollTo(0,0);void loadStock(item,'day');
    if(!item.demo&&onServer)void refreshQuote(detail,true);
  }
  function afterRender() {
    if(view==='stock'&&detail.bars?.bars?.length) {
      const chart=document.querySelector('#price-chart');
      if(!detail.chart.has(detail.period))detail.chart.set(detail.period,{});
      const line=detail.period==='line'?lineSnapshot(detail):null;
      detail.plot=PriceChart.mount(chart,{bars:line?.bars??detail.bars.bars,period:detail.period,study:detail.study,overlay:detail.overlay,indicators:detail.indicators,turns:detail.turns,readout:document.querySelector('#chart-readout'),chartState:detail.chart.get(detail.period),digits:decimals(detail.item.symbol),previousPrice:line?line.previous:detail.quote?.previous,sessionDate:detail.bars.date,position:Portfolio.chartData(detail.item.symbol)});
      calculateSpread();
        }
    if(view==='strategy')Screener.maybeRun();
    if(Auction.active()&&status.universe)queueMicrotask(()=>{if(Auction.active())void Auction.load();});
  }
  function headerState() {
    if(view==='market') {
      const quote=Live.get('sh000001');
      return {label:status.connected?'行情数据':onServer?'等待行情':'离线预览',live:status.connected,time:quote?.date?`${quote.date} ${quote.time}`:''};
    }
    if(view==='stock') {
      const quote=detail.quote;
      return {label:detail.item.demo?'演示数据':quote?'行情数据':'等待行情',live:!!quote,time:quote?.date?`${quote.date} ${quote.time}`:''};
    }
    if(Screener.isOpen()) {
      const scanState=Screener.state;
      const real=scanState.source==='公开行情日K';
      return {label:real?'行情筛选':scanState.source?'演示数据':'等待扫描',live:real,time:scanState.asOf};
    }
    if(['overview','strategy','board','themes','watchlist','review','search','funds','tail','alerts','daily','evaluation'].includes(view)) {
      const q=Live.get('sh000001');
      return {label:q?'行情数据':'等待行情',live:!!q,time:q?.date?`${q.date} ${q.time}`:''};
    }
    return null;
  }

  document.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button||button.disabled)return;
    const {terminal,symbol,marketSort,period,action,delta,code}=button.dataset;
    if(symbol){openStock(symbol);return;}
    if(button.dataset.panel&&view==='stock') {
      detail.indicators[Number(button.dataset.panelIndex)]=button.dataset.panel;
      const y=window.scrollY;
      render();window.scrollTo(0,y);
      return;
    }
    if(period&&view==='stock'){ if(period!==detail.period)void loadStock(detail.item,period);return; }
    if(marketSort){picker.sort=marketSort;picker.page=0;render();return;}
    if(action==='market-page'){picker.page=Math.max(0,picker.page+Number(delta));updateMarketList();return;}
    if(terminal==='refresh'){void refreshMarket(true,true);return;}
    if(terminal==='refresh-stock'){void refreshQuote(detail,true);if(!fastPeriod(detail.period)||!detail.fastRequest)void loadStock(detail.item,detail.period,true);return;}
    if(terminal==='refresh-all'){
      void refreshMarket(true,true);void Live.refresh(true);
      if(view==='stock'&&detail&&!detail.item.demo){pollStock(true);if(!fastPeriod(detail.period))void loadStock(detail.item,detail.period,true);}
      if(Screener.isOpen())void Screener.run(true);
      if(Auction.active())void Auction.load(true);
      if(view==='board')void Boards.load(true);
      if(view==='funds')void Funds.refresh();
      if(['tail','alerts','daily'].includes(view))void Research.refresh(true);
      return;
    }
    if(terminal==='return-stock'){if(from==='board'){view='board';render();}else navigate(from);window.scrollTo(0,returnScroll);return;}
    if(terminal==='remove-real-favorite'){delete data.saved.real[code];saveNotice('已取消自选');render();return;}
    if(terminal==='funds-stock'){Funds.openStock({...detail.item,name:detail.quote?.name??detail.item.name??detail.item.code});return;}
    if(terminal==='favorite-stock'){
      const {item,quote}=detail;
      const shelf=data.saved[item.demo?'demo':'real'];
      if(Object.hasOwn(shelf,item.code)){delete shelf[item.code];saveNotice('已取消自选');}
      else{shelf[item.code]={code:item.code,name:quote?.name??item.name??item.code,theme:Live.board(item.symbol,item.model?.theme).name,addedAt:Live.clock(),addedPrice:quote?.price>0&&!quote.stale?quote.price:null};saveNotice('已加入自选');}
      render();
    }
  });
  document.addEventListener('input',event=>{
    if(event.target.id==='market-query'){picker.search=event.target.value;picker.page=0;updateMarketList();}
    if(event.target.dataset.tField && detail){detail.calculator[event.target.dataset.tField]=event.target.value;calculateSpread();}
  });
  document.addEventListener('toggle',event=>{
    if(event.target.id==='t-calculator'&&event.target.isConnected&&detail)detail.calculator.open=event.target.open;
  },true);
  document.addEventListener('submit',event=>{
    if(event.target.id!=='market-search')return;
    event.preventDefault();
    const query=picker.search.trim();
    const exact=getRows().find(item=>item.code===query||item.name===query);
    const matches=getRows().filter(item=>query&&item.name.includes(query));
    if(exact||matches.length===1)openStock(exact??matches[0]);
    else if(symbolFor(query))openStock(query);
    else notify('可输入完整证券代码，或点击列表中的证券。');
  });
  document.addEventListener('change',event=>{
    const control=event.target;
    const {indicator}=control.dataset;
    if(view!=='stock')return;
    if(control.id==='overlay-select'){detail.overlay=control.value;render();}
    if(control.id==='turns-toggle'){detail.turns=control.checked;render();}
    if(indicator){detail.indicators=control.checked?[...detail.indicators,indicator]:detail.indicators.filter(x=>x!==indicator);render();}
  });
  function start() {
    for(const target of document.querySelectorAll('span[data-icon]'))target.innerHTML=icon(target.dataset.icon);
    recalculate();render();void refreshMarket();
    if(onServer){
      setInterval(()=>{if(document.hidden)return;void refreshMarket(false,!status.universe||Date.now()-Date.parse(status.universe.at)>=115000);void Live.refresh();Screener.maybeRun();if(view==='board')void Boards.load();},12000);
      setInterval(pollStock,200);
      setInterval(()=>{if(!document.hidden&&view==='stock'&&detail&&!detail.item.demo&&!fastPeriod(detail.period))void loadStock(detail.item,detail.period,true);},12000);
      document.addEventListener('visibilitychange',()=>{if(!document.hidden){void refreshMarket();Live.queue();pollStock(true);}});
    }
  }
  function scopeChanged() {
    picker.page=0;
    if(view==='stock'&&!matchesScope(detail.item.symbol)&&!detail.item.demo&&!descriptors.some(([symbol])=>symbol===detail.item.symbol)) {
      view=from;render();
    }
  }
  return {market,stock,openStock,syncQuote,afterRender,headerState,start,closedBars,levelsPanel,refreshMarket,scopeChanged,universeRows:getRows,marketAttempted:()=>status.attempted,origin:()=>from==='board'?'themes':from};
})();
Terminal.start();

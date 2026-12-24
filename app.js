const paths = {
  logo:'<path d="M3 17h4l4-10 4 8 3-5h3"/><path d="M3 21h18"/>',
  dashboard:'<rect width="7" height="8" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="8" x="14" y="13" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  sliders:'<path d="M4 7h16M4 12h16M4 17h16"/><circle fill="white" cx="8" cy="7" r="2"/><circle fill="white" cx="16" cy="12" r="2"/><circle fill="white" cx="10" cy="17" r="2"/>',
  flame:'<path d="M8 14.5c0 1.5 1.4 3 4 3s4-1.6 4-3.2c0-2.6-3.1-3.7-4-6.3-1.5 1.6-4 4-4 6.5Z"/><path d="M12 2c2 4.6 7 6.4 7 12a7 7 0 0 1-14 0c0-3 1.5-5.1 3.6-7.1.1 1.2.5 2 1 2.4C11.3 7.3 12 5 12 2Z"/>',
  star:'<path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.5-4.4 6.3-.9L12 3Z"/>',
  book:'<path d="M5 4h13a2 2 0 0 1 2 2v14H6a2 2 0 0 1 0-4h14M5 4a2 2 0 0 0-2 2v12M8 8h8m-8 4h6"/>',
  database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  swap:'<path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4"/>',
  chevron:'<path d="m9 18 6-6-6-6"/>',
  left:'<path d="m15 18-6-6 6-6"/>',
  upload:'<path d="M12 16V4m-4 4 4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  download:'<path d="M12 4v12m-4-4 4 4 4-4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  play:'<path d="M8 5v14l11-7L8 5Z"/>',
  pulse:'<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
  chart:'<path d="M3 5v15h18M7 15l4-4 3 2 5-6m-4 0h4v4"/>',
  wallet:'<path d="M20 8H5a2 2 0 0 1 0-4h12a2 2 0 0 1 2 2v2M3 6v12a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1Zm18 4h-5a2 2 0 0 0 0 4h5"/>',
  flag:'<path d="M5 20V5m0 1c4-4 8 4 14 0v9c-6 4-10-4-14 0"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>'
};

const navGroups=[
  ['行情市场',[['market','大盘主页','chart'],['themes','热点题材','flame'],['funds','暗盘资金榜','wallet']]],
  ['策略研究',[['overview','盘前总览','dashboard'],['strategy','策略选股','sliders'],['evaluation','信号回测','flag']]],
  ['监控资讯',[['tail','尾盘观察','clock'],['alerts','条件告警','target']]],
  ['自选复盘',[['watchlist','我的自选','star'],['daily','逐日复盘','clock'],['review','成交复盘','book']]]
];
const nav=navGroups.flatMap(([,items])=>items);
const modeLabels = {demo:'演示数据',real:'实盘数据'};
const tierLabels = {priority:'优先',watch:'观察',risk:'风险',pending:'样本不足',inactive:'未入选'};
const labels = {all:'全部',...tierLabels};
const storageKey = 'preopen-desk-v1';
const sampleSite = document.documentElement.dataset.marketMode==='sample';
const publicPage = document.documentElement.dataset.marketMode==='public';
const presetCopy = key=>({...Model.presets[key]});
const defaults = {mode:'demo',mainBoardOnly:true,preset:'exit',rules:presetCopy('exit'),snapshot:null,history:[],saved:{demo:{},real:{}}};
const root = document.querySelector('#panel');
const dialog = document.querySelector('#dialog');
const dialogBody = document.querySelector('#dialog-content');
const toast = document.querySelector('#toast');
let toastTimer;
let data = load();
if(publicPage){
  data.mode='real';
  data.saved.real=Object.fromEntries(Object.entries(data.saved.real).filter(([,stock])=>!/^行情样本\s*\d+/.test(stock.name)));
}
let view = location.hash==='#today'?'strategy':'market';
let filter = {tier:'all',theme:'',query:'',page:0};
let reviewPage=0;
let result=null;

const e = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]??''}</svg>`;
const pct = (value,digits=1)=>value===null || value===undefined ? '—' : `${(value*100).toFixed(digits)}%`;
const signed = value=> value===null || value===undefined ? '—' : `${value>0?'+':''}${pct(value,2)}`;
const mult = value=>value===null || value===undefined ? '—' : `${value.toFixed(2)}×`;
const int = value=>value?.toLocaleString('zh-CN')??'—';
const color = value=> value>0?'pos':value<0?'neg':'';
const activeSnapshot = ()=>data.mode==='demo'?Demo.snapshot:data.snapshot;
const historyRows = ()=>data.mode==='demo'?Demo.history:data.history;
const tag = tier=>`<span class="tag ${tier}">${tierLabels[tier]}</span>`;
const button = (label,iconName,attrs,style='white')=>`<button class="button button-${style}" ${attrs}>${icon(iconName)}${label}</button>`;
const matchesScope = code => !data.mainBoardOnly || /^(?:sh60[0135]|sz00[0-3])\d{3}$/.test(Live.symbol(code));

function load() {
  try {
    const saved=JSON.parse(localStorage.getItem(storageKey));
    return saved?.rules && saved?.saved ? {...defaults,...saved,rules:{...defaults.rules,...saved.rules}} : structuredClone(defaults);
  } catch { return structuredClone(defaults); }
}
function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent=message;
  toast.classList.add('visible');
  toastTimer=setTimeout(()=>toast.classList.remove('visible'),3200);
}
function savePersonal(key,value) {
  localStorage.setItem(key,JSON.stringify(value));
  window.dispatchEvent(new Event('desk-saved'));
}
function save() {
  try { savePersonal(storageKey,data); return true; }
  catch { return false; }
}
function saveNotice(message) {
  notify(save() ? message : `${message}。浏览器存储不可用，本次数据保留到页面关闭。`);
}
function recalculate() {
  const snapshot=activeSnapshot();
  result=snapshot?Model.scan(snapshot,historyRows(),data.rules):null;
}
function title(name,subtitle,actions='') {
  return `<div class="page-head"><div><h1 tabindex="-1">${name}</h1><p>${subtitle}</p></div>${actions?`<div class="head-actions">${actions}</div>`:''}</div>`;
}
function empty(heading,caption,action='') {
  return `<div class="blank"><span class="blank-icon">${icon('database')}</span><strong>${heading}</strong><p>${caption}</p>${action}</div>`;
}
function header() {
  document.querySelector('#main-board-only').checked=data.mainBoardOnly;
  const snapshot=activeSnapshot();
  const navView=view==='board'?'themes':view==='stock'?Terminal.origin():view;
  document.querySelector('#nav').innerHTML=navGroups.map(([group,items])=>`<section class="nav-group" aria-label="${group}"><h2>${group}</h2>${items.map(([key,label,glyph])=>`<button class="nav-btn ${navView===key?'is-active':''}" type="button" data-view="${key}" ${navView===key?'aria-current="page"':''} title="${label}"><span>${icon(glyph)}</span><span>${label}</span>${navView===key?'<span class="nav-current-label">当前</span>':''}</button>`).join('')}</section>`).join('');
  document.querySelector('#crumb').textContent=view==='search'?'个股搜索':view==='board'?'板块详情':nav.find(item=>item[0]===view)?.[1] ?? '个股详情';
  const badge=document.querySelector('#mode-tag');
  const quoteView=Terminal.headerState();
  badge.textContent=sampleSite?'模拟行情':publicPage&&!Live.connected?'尚未接入':quoteView?.label??modeLabels[data.mode];
  badge.classList.toggle('real',!sampleSite&&(quoteView?.live??data.mode==='real'));
  const stamp=document.querySelector('#stamp');
  if (snapshot && !quoteView) stamp.dateTime=`${snapshot.date}T${snapshot.time}+08:00`;
  else stamp.removeAttribute('datetime');
  stamp.textContent=quoteView?.time??(snapshot?`${snapshot.date}  ${snapshot.time}`:'等待竞价快照');
}
function render() {
  PriceChart.release();
  Funds.release();
  header();
  Live.connectionPanel();
  root.innerHTML={market:Terminal.market, stock:Terminal.stock, search:StockSearch.page, overview:Auction.overview, strategy, themes:Boards.list, board:Boards.detail, funds:Funds.page, tail:Research.tail, alerts:Research.alerts, evaluation:Research.evaluation, daily:Research.daily, watchlist, review:Portfolio.page}[view]();
  Terminal.afterRender();
  Boards.mount();
  Portfolio.mount();
  if(view==='watchlist')Watchlist.mount();
  if(view==='search')StockSearch.mount();
  if(view==='funds')Funds.mount();
  Research.mount();
  Live.queue();
}
document.querySelector('#main-board-only').addEventListener('change',event=>{
  data.mainBoardOnly=event.target.checked;
  save();
  render();
  Screener.scopeChanged();
  Terminal.scopeChanged();
  Funds.scopeChanged();
  if(view==='board')Boards.refreshSignals();
  if(Auction.active())void Auction.load(true);
});
function navigate(next) {
  if (next!=='search'&&!nav.some(([key])=>key===next)) return;
  view=next;
  render();
  window.scrollTo(0,0);
}

function marketHero() {
  const {market,themes}=result;
  const top=themes.slice(0,6);
  const columns=top.map(theme=>`<button class="column" type="button" data-theme="${e(theme.name)}" title="${e(theme.name)}高开率 ${pct(theme.breadth,0)}"><span class="column-track"><span class="column-bar" style="--height:${Math.max(2,theme.breadth*0.84*100)}%"><span class="column-value mono">${pct(theme.breadth,0)}</span></span></span><span class="column-label">${e(Demo.shorts[theme.name]??theme.name)}</span></button>`).join('');
  return `<section class="hero" aria-label="市场风向"><div><div class="hero-caption">${icon('pulse')}市场风向</div><div class="hero-figure"><strong>${market.direction}</strong><span><b class="num">${market.ready?market.score:'—'}</b> <small>/ 30 分</small></span></div><dl class="hero-kpis"><div><dt>竞价高开率</dt><dd class="num">${pct(market.breadth)}</dd></div><div><dt>昨日涨停 / 跌停</dt><dd class="num">${int(market.yUp)} / ${int(market.yDown)}</dd></div><div><dt>昨涨停股今高开率</dt><dd class="num">${pct(market.feedback)}</dd></div></dl></div><div class="chart-block"><div class="chart-meta"><strong>题材竞价高开率</strong><small>${data.mode==='demo'?'演示股票池':'导入股票池'}</small></div>${top.length?`<div class="columns" style="--count:${top.length}">${columns}</div>`:'<p class="chart-meta">暂无题材数据</p>'}</div></section>`;
}
function kpi(label,value,caption,glyph,tint='') {
  return `<article class="kpi"><span class="kpi-icon ${tint}" data-icon>${icon(glyph)}</span><div><span class="kpi-label">${label}</span><strong class="num">${value}</strong><small title="${e(caption)}">${caption}</small></div></article>`;
}
function metrics() {
  const {market,themes,counts,history}=result;
  const {aggregate}=history;
  const hot=themes.filter(theme=>theme.breadth>=0.6 && theme.n>data.rules.peers).length;
  return `<section class="kpi-grid" aria-label="盘前指标">${kpi('有效竞价',int(market.active),`覆盖 ${pct(market.coverage)} 的股票池`,'pulse')}${kpi('热门题材',int(hot),`共 ${int(themes.length)} 个题材`,'flame','amber')}${kpi('优先候选',int(counts.priority),`${int(counts.watch)} 只列入观察`,'target','lavender')}${kpi('次日全卖且净赚率',pct(aggregate.profitRate),`近 ${data.rules.lookback} 天 ${int(aggregate.n)} 笔有效记录`,'chart','blue')}</section>`;
}
function headerCard(title,subtitle,action='') {
  return `<div class="card-header"><div><h2>${title}</h2>${subtitle?`<p>${subtitle}</p>`:''}</div>${action}</div>`;
}
function themeList() {
  return `<section class="card">${headerCard('热点题材','按竞价高开率排序',`<button class="button-text" data-view="themes">全部 ${icon('arrow')}</button>`)}<div class="bar-list">${result.themes.slice(0,5).map((theme,i)=>`<button class="theme-row" data-theme="${e(theme.name)}"><span class="rank-box num">${String(i+1).padStart(2,'0')}</span><span><span class="theme-name">${e(theme.name)}</span><span class="progress"><i style="--width:${theme.breadth*100}%"></i></span></span><span class="theme-fig num">${pct(theme.breadth,0)}<small>${theme.up}/${theme.n} 只高开</small></span></button>`).join('') || '<p class="side-note">暂无有效竞价样本</p>'}</div></section>`;
}
function exitSummary() {
  const {aggregate}=result.history;
  return `<section class="card">${headerCard('次日退出反馈',`近 ${data.rules.lookback} 个自然日`,`<button class="button-text" data-view="review" aria-label="查看成交复盘">${icon('arrow')}</button>`)}<div class="side-summary"><div><small>全部卖出率</small><b class="num">${pct(aggregate.fullRate)}</b></div><div><small>未全部卖出</small><b class="num">${aggregate.n-aggregate.full} 笔</b></div></div></section>`;
}

function tableControls() {
  const tabs=['all','priority','watch','risk','pending'];
  return `<div class="toolbar"><div class="segments" aria-label="筛选股票档位">${tabs.map(key=>`<button class="segment ${filter.tier===key?'active':''}" data-tier="${key}" aria-pressed="${filter.tier===key}">${labels[key]}${key==='all'?'':` ${result?.counts[key]??0}`}</button>`).join('')}</div>${filter.theme?`<button class="theme-chip" data-action="clear-theme" title="清除题材筛选">${e(filter.theme)}${icon('close')}</button>`:''}<label class="searchbox">${icon('search')}<input id="query" aria-label="搜索股票或题材" placeholder="搜索代码 / 名称" value="${e(filter.query)}"></label></div>`;
}
function visibleStocks(useSaved=false) {
  const rows=result?.stocks??[];
  const query=filter.query.trim().toLowerCase();
  return rows.filter(stock=>{
    if (useSaved) return Object.hasOwn(data.saved[data.mode],stock.code);
    return (filter.tier==='all' || stock.tier===filter.tier) && (!filter.theme || stock.theme===filter.theme) && (!query || `${stock.code} ${stock.name} ${stock.theme}`.toLowerCase().includes(query));
  });
}
function stockRows(rows) {
  return rows.map((stock,i)=>{
    const saved=Object.hasOwn(data.saved[data.mode],stock.code);
    return `<tr><td class="rank num hide-compact">${filter.page*8+i+1}</td><td><button class="ticker" data-code="${e(stock.code)}"><strong>${e(stock.name)}</strong><small class="mono">${e(stock.code)}</small></button></td><td class="hide-compact">${e(stock.theme)}</td>${Live.cells(stock.code)}<td class="align-right num ${color(stock.gap)}">${signed(stock.gap)}</td><td class="align-right num hide-compact">${mult(stock.volume)}</td><td class="align-right score num">${stock.score??'—'}</td><td>${tag(stock.tier)}</td><td><button class="icon-button ${saved?'selected':''}" aria-label="${saved?'取消自选':'加入自选'} ${e(stock.name)}" aria-pressed="${saved}" title="${saved?'取消自选':'加入自选'}" data-action="favorite" data-code="${e(stock.code)}">${icon('star')}</button></td></tr>`;
  }).join('');
}
function pager(page,total,action) {
  return `<div class="pager"><button class="icon-button" data-action="${action}" data-delta="-1" aria-label="上一页" ${page===0?'disabled':''}>${icon('left')}</button><span class="mono">${page+1} / ${total}</span><button class="icon-button" data-action="${action}" data-delta="1" aria-label="下一页" ${page+1>=total?'disabled':''}>${icon('chevron')}</button></div>`;
}
function rankingTable(useSaved=false) {
  const stocks=visibleStocks(useSaved);
  const pageCount=Math.max(1,Math.ceil(stocks.length/8));
  filter.page=Math.min(filter.page,pageCount-1);
  if (!stocks.length) return empty(useSaved?'当前快照没有已收藏个股':'没有符合当前筛选的股票',useSaved?'收藏的历史个股可在下方查看。':'尝试清空搜索词、切换档位或调整策略条件。');
  return `<div class="table-wrap"><table class="table stock-table" aria-label="候选股票"><thead><tr><th scope="col" class="hide-compact">#</th><th scope="col">股票</th><th scope="col" class="hide-compact">主归属题材</th><th class="align-right">最新价</th><th class="align-right">涨跌幅</th><th scope="col" class="align-right">竞价涨幅</th><th scope="col" class="align-right hide-compact">放量倍数</th><th scope="col" class="align-right">评分</th><th scope="col">档位</th><th scope="col" aria-label="自选"></th></tr></thead><tbody>${stockRows(stocks.slice(filter.page*8,filter.page*8+8))}</tbody></table></div><div class="table-foot"><span>共 ${int(stocks.length)} 只${useSaved?'已收藏':'股票'} · 竞价评分按导入时点</span>${pager(filter.page,pageCount,'page')}</div>`;
}
function rankingCard(name='候选股票') {
  const ready=!!result;
  return `<section class="card">${headerCard(name,ready?`当前策略 ${e(data.rules.name)}`:'等待竞价快照',ready?button('导出','download','data-action="export"'):'')}${ready?tableControls():''}<div id="ranking-table">${ready?rankingTable():empty('还没有竞价快照','可下载模板整理行情，填入实际数据齐备时间后导入。',button('导入竞价数据','upload','data-action="import" data-kind="stocks"','primary'))}</div></section>`;
}
function overview() {
  const top=title('盘前选股台','集合竞价、热点题材与次日退出',button('运行选股','play','data-action="run"','primary'));
  if (!result) return `${top}${rankingCard()}`;
  const notice=result.market.ready?'':`<p class="notice">导入池有效竞价覆盖率为 ${pct(result.market.coverage)}，达到 80% 后生成评分。</p>`;
  return `${top}${notice}${marketHero()}${metrics()}<div class="grid">${rankingCard()}<aside class="side-stack">${themeList()}${exitSummary()}</aside></div><footer class="footer"><span>${data.mode==='demo'?'当前行情与成交均为虚构样本':'市场风向基于当前导入的股票池'}。评分阈值为可调整的筛选条件。</span><button class="button-text" data-view="data">数据口径 ${icon('arrow')}</button></footer>`;
}

const fields = [
  ['score','优先最低分',0,100,1],['watch','观察最低分',0,100,1],['market','市场最低分',0,30,1],['theme','题材最低分',0,25,1],
  ['volume','竞价放量至少（倍）',0,20,0.1],['minGap','竞价涨幅至少（%）',0,99,0.1,100],['minAmount','竞价额至少（万元）',0,10000000,0.1],
  ['maxStep','高开占涨停空间上限（%）',1,99,1,100],['peers','最少同题材同伴',1,200,1],
  ['samples','同题材历史至少（笔）',1,30000,1],['full','次日全部卖出率至少（%）',1,100,1,100],['profit','全卖且净赚率至少（%）',1,100,1,100],['lookback','回看自然日',1,3650,1]
];
const strategyDescriptions={exit:'兼顾竞价和退出反馈',hot:'提高题材和总分阈值',volume:'提高竞价放量阈值'};
function strategy() {
  const heading=title('策略选股','从盘前竞价到尾盘，按交易时段或技术条件筛选。',button('查个股匹配','search','data-stock-search'));
  if(Screener.state.tab!=='auction')return `${heading}${Screener.tabs()}${Screener.content()}`;
  return `${heading}${Screener.tabs()}${Auction.panel(true)}`;
}
function themePage() {
  const content=result?.themes.length?`<section class="theme-grid">${result.themes.map((theme,i)=>`<article class="card theme-card"><header><h2>${e(theme.name)}</h2><span class="rank-box num">${i+1}</span></header><span class="progress"><i style="--width:${theme.breadth*100}%"></i></span><div class="theme-data"><div><small>竞价高开率</small><br><b class="num">${pct(theme.breadth)}</b></div><div><small>强高开 ≥2%</small><br><b class="num">${theme.strong} / ${theme.n}</b></div><div><small>全卖且净赚</small><br><b class="num">${pct(theme.exit?.profitRate)}</b></div></div><button class="button-text" data-theme="${e(theme.name)}">查看该题材股票 ${icon('arrow')}</button></article>`).join('')}</section>`:`<section class="card">${empty('还没有题材排行','导入包含主归属题材的竞价文件后，按高开率排序。')}</section>`;
  return `${title('热点题材','行业、概念板块行情与集合竞价题材。')}<div id="live-sector-content">${Live.sectorPanel()}</div><h2 class="theme-section-heading">竞价题材快照</h2>${content}`;
}
function watchlist() {
  return Watchlist.page();
}

function tradeStatus(row) {
  if (row.entry!=='已成交') return row.entry==='未成交'?'打板未买到':'未尝试买入';
  if (row.exit==='全部成交') {
    const diff=Math.round(row.net*100)-Math.round(row.cost*100);
    return diff>0?'全卖且净赚':diff<0?'全卖且亏损':'全卖且平本';
  }
  return ({部分成交:'部分卖出',未成交:'卖出未成交',全天停牌:'全天停牌',未委托:'未尝试卖出'})[row.exit] || '待补次日结果';
}
function review() {
  const rows=[...historyRows()].sort((a,b)=>b.entryDate.localeCompare(a.entryDate) || a.code.localeCompare(b.code));
  const asOf = activeSnapshot()?.date ?? new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
  const {aggregate} = result?.history ?? Model.summarizeHistory(rows,asOf,data.rules.lookback);
  const pages=Math.max(1,Math.ceil(rows.length/12));
  reviewPage=Math.min(reviewPage,pages-1);
  const rowsMarkup=rows.slice(reviewPage*12,reviewPage*12+12).map(row=>{
    const status=tradeStatus(row);
    const net=row.exit==='全部成交'?row.net/row.cost-1:null;
    return `<tr><td class="mono">${e(row.entryDate)}</td><td class="mono">${e(row.exitDate||'—')}</td><td class="mono"><button class="button-text" data-symbol="${e(row.code)}">${e(row.code)}</button></td>${Live.cells(row.code)}<td>${e(row.theme)}</td><td>${e(row.entry)}</td><td>${e(status)}</td><td class="num align-right ${color(net)}">${signed(net)}</td>${data.mode==='real'?`<td><button class="button-text" data-action="edit-record" data-record="${e(`${row.entryDate}|${row.code}`)}">编辑</button></td>`:''}</tr>`;
  }).join('');
  const tools=button('录入一笔','plus','data-action="record"','primary')+button('导入成交','upload','data-action="import" data-kind="history"');
  return `${title('成交复盘','按券商成交记录核对次日退出，附当前行情。',tools)}<div class="kpi-grid">${kpi('有效退出样本',int(aggregate.n),`${asOf} 前 ${data.rules.lookback} 天`,'book')}${kpi('次日全部卖出率',pct(aggregate.fullRate),`${int(aggregate.full)} 笔全卖`,'target','lavender')}${kpi('全卖且净赚率',pct(aggregate.profitRate),`${int(aggregate.profit)} 笔扣费后净赚`,'chart','blue')}${kpi('未全部卖出',int(aggregate.n-aggregate.full),`部分 ${aggregate.partial} · 未成 ${aggregate.unfilled} · 停牌 ${aggregate.halt}`,'info','amber')}</div><section class="card">${headerCard('实际成交回报',`近 ${data.rules.lookback} 个自然日用于评分。下表显示当前模式的全部已录入记录。`)}${rows.length ? `<div class="table-wrap"><table class="table trade-table" aria-label="成交复盘"><thead><tr><th>买入日</th><th>次交易日</th><th>股票代码</th><th class="align-right">最新价</th><th class="align-right">涨跌幅</th><th>题材</th><th>买入状态</th><th>次日退出结果</th><th class="align-right">净收益率</th>${data.mode==='real'?'<th>操作</th>':''}</tr></thead><tbody>${rowsMarkup}</tbody></table></div><div class="table-foot"><span>共 ${rows.length} 笔记录</span>${pager(reviewPage,pages,'review-page')}</div>`:empty('暂无成交记录','录入券商的成交回报后，同题材的历史反馈会进入自动筛选。')}</section>`;
}
function dataPage() {
  const snapshot=activeSnapshot();
  return `${title('数据管理','竞价、成交与筛选条件保存在当前浏览器。')}<div class="content-grid"><section class="card data-panel"><h2>竞价行情</h2><p>导入标准 CSV 或 JSON。CSV 需在导入时填写交易日和北京时间，JSON 可一并填写。题材标签采用单一主归属。</p><div class="data-status"><div><small>当前股票池</small><strong>${int(snapshot?.stocks.length??0)} 只</strong></div><div><small>快照日期</small><strong>${e(snapshot?.date??'—')}</strong></div></div><div class="data-actions">${button('导入行情','upload','data-action="import" data-kind="stocks"','primary')}${button('竞价模板','download','data-action="template" data-kind="stocks"')}</div></section><section class="card data-panel"><h2>成交回报</h2><p>可导入 CSV 或 JSON，也可逐笔录入。用实际买入成本和卖出净额核算，次交易日按交易日历填写。停牌或未全部卖出计入退出反馈。</p><div class="data-status"><div><small>当前成交记录</small><strong>${int(historyRows().length)} 笔</strong></div><div><small>显示模式</small><strong>${modeLabels[data.mode]}</strong></div></div><div class="data-actions">${button('导入成交','upload','data-action="import" data-kind="history"','primary')}${button('成交模板','download','data-action="template" data-kind="history"')}${button('导出成交','download','data-action="export-trades"')}</div></section><section class="card data-panel"><h2>竞价口径</h2><ul><li>只用 09:25 撮合完成后的数据。数据齐备时间须早于 09:30。</li><li>模型使用行情昨收、实际涨停价、竞价成交价与金额。金额按万元填入，前 5 日使用同口径竞价成交额。</li><li>排除风险警示、停牌和当日无涨跌幅限制的股票。未撮合的股票只参与覆盖率核对。</li><li>市场风向来自导入股票池，低于 80% 有效竞价覆盖率时暂停评分。</li></ul><div class="links"><a target="_blank" rel="noopener" href="https://www.sse.com.cn/lawandrules/sselawsrules2025/stocks/exchange/c/c_20260424_10816482.shtml">上交所规则</a><a target="_blank" rel="noopener" href="https://docs.static.szse.cn/www/lawrules/rule/trade/current/W020260424690713155663.pdf">深交所规则</a><a target="_blank" rel="noopener" href="https://tushare.pro/document/2?doc_id=353">盘后历史竞价数据</a></div></section><section class="card data-panel"><h2>次日退出口径</h2><ul><li>只用盘前已经完成的历史退出记录，同题材统计剔除当日及未来结果。</li><li>有效样本包括次日全卖、部分卖出、卖出委托未成交和全天停牌。未尝试卖出及待确认记录单独留存。</li><li>全卖且净赚率的分母是全部有效样本。净赚按卖出净额大于含费买入成本计。</li><li>预设参数按经验设置。演示数据仅验证页面流程与计算逻辑。</li></ul></section></div>`;
}

function showDialog(heading,subtitle,body,detail=false) {
  dialog.classList.toggle('detail',detail);
  dialogBody.innerHTML=`<div class="dialog-head"><div><h2 id="dialog-title">${heading}</h2>${subtitle?`<p>${subtitle}</p>`:''}</div><button class="icon-button" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="dialog-body">${body}</div>`;
  if (!dialog.open) dialog.showModal();
}
function stockDetail(stock) {
  const gate=stock.exit.n<data.rules.samples?'样本不足':stock.exit.fullRate<data.rules.full || stock.exit.profitRate<data.rules.profit?'低于门槛':'达标';
  const saved=Object.hasOwn(data.saved[data.mode],stock.code);
  const details=[['竞价涨幅',signed(stock.gap)],['距涨停空间',pct(stock.room,2)],['放量倍数',mult(stock.volume)],['竞价额占昨全天',pct(stock.share)],['有效同题材同伴',int(stock.peers)],['同伴高开率',pct(stock.peerBreadth)],['题材退出样本',`${stock.exit.n} 笔`],['次日全部卖出率',pct(stock.exit.fullRate)],['全卖且净赚率',pct(stock.exit.profitRate)],['历史退出门槛',gate]];
  showDialog(e(stock.name),`${e(stock.code)} · ${e(stock.theme)}`,`<div class="detail-callout">${tag(stock.tier)} <span>${e(stock.reason)}</span></div><div class="detail-grid">${[['市场风向',stock.marketScore,30],['题材情绪',stock.themeScore,25],['个股竞价',stock.auctionScore,45]].map(([label,score,max])=>`<div class="detail-metric"><small>${label}</small><b class="num">${score}</b><small>满分 ${max}</small></div>`).join('')}</div><div class="detail-table">${details.map(([label,value])=>`<div><span>${label}</span><b class="num">${value}</b></div>`).join('')}</div>${button(saved?'取消自选':'加入自选','star',`data-action="favorite" data-code="${e(stock.code)}" data-detail="1"`,'soft')}`,true);
}

function importDialog(kind) {
  const stocks=kind==='stocks';
  const snapshot=data.snapshot;
  const details=stocks?'CSV 需填写快照日期和实际齐备时间。JSON 可提供 date、time 和 stocks 字段。':'同一买入日、同一股票的记录会更新现有数据。次交易日只填实际的下一交易日。';
  showDialog(stocks?'导入竞价行情':'导入成交回报','导入后会切换至实盘模式。',`<p>${details}</p><form id="import-form" data-kind="${kind}"><label class="field">选择 CSV、TSV 或 JSON<input type="file" name="file" accept=".csv,.tsv,.json,text/csv,application/json" required></label>${stocks?`<div class="fields"><label class="field">交易日期<input type="date" name="date" value="${e(snapshot?.date??'')}"></label><label class="field">数据齐备时间<input type="time" name="time" step="1" value="${e(snapshot?.time??'09:25:00')}"></label></div>`:''}<p id="dialog-error" class="form-error" role="status"></p><div class="form-footer">${button('下载模板','download',`type="button" data-action="template" data-kind="${kind}"`)}<button class="button button-primary" type="submit">${icon('play')}${stocks?'导入并选股':'导入并更新'}</button></div></form>`);
}
function recordDialog(record=null) {
  const item=record??{};
  const date=item.entryDate??data.snapshot?.date??'';
  const options=(items,selected)=>items.map(option=>`<option value="${e(option)}" ${selected===option?'selected':''}>${e(option||'待填写')}</option>`).join('');
  showDialog(record?'编辑成交回报':'录入成交回报','保存后使用实盘模式。全卖收益率按含费成本与卖出净额计算。',`<form id="record-form"><div class="fields"><label class="field">买入日<input name="entryDate" type="date" required value="${e(date)}" ${record?'readonly':''}></label><label class="field">次交易日<input name="exitDate" type="date" value="${e(item.exitDate)}"></label><label class="field">股票代码<input name="code" inputmode="numeric" required placeholder="六位股票代码" value="${e(item.code)}" ${record?'readonly':''}></label><label class="field">主归属题材<input name="theme" required value="${e(item.theme)}"></label><label class="field">买入状态<select name="entry">${options(['已成交','未成交','未委托'],item.entry??'已成交')}</select></label><label class="field">次日状态<select name="exit">${options(['','全部成交','部分成交','未成交','全天停牌','未委托'],item.exit??'')}</select></label>${[['bought','买入股数','1'],['cost','买入总成本（元）','0.01'],['sold','卖出股数','1'],['net','卖出净额（元）','0.01']].map(([key,label,step])=>`<label class="field">${label}<input name="${key}" type="number" min="0" step="${step}" value="${e(item[key])}"></label>`).join('')}</div><p id="dialog-error" class="form-error" role="status"></p><div class="form-footer"><button class="button button-primary" type="submit">${icon('check')}保存成交</button></div></form>`);
}

function csvValue(value) {
  let string=String(value??'');
  if (typeof value==='string' && /^[=+@\-\t\r]/.test(string)) string=`'${string}`;
  return `"${string.replaceAll('"','""')}"`;
}
function download(name,headers,rows=[]) {
  const content=[headers,...rows].map(row=>row.map(csvValue).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\uFEFF',content,'\r\n'],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;
  link.download=name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportStocks() {
  const rows=visibleStocks();
  if (!rows.length) { notify('当前筛选结果没有可导出的股票。'); return; }
  const snapshot=activeSnapshot();
  download(`选股名单-${snapshot.date}.csv`,['数据模式','交易日','快照时间','代码','名称','题材','竞价涨幅','放量倍数','评分','档位','次日样本数','次日全卖率','全卖且净赚率','入选说明'],rows.map(stock=>[modeLabels[data.mode],snapshot.date,snapshot.time,stock.code,stock.name,stock.theme,stock.gap,stock.volume,stock.score,tierLabels[stock.tier],stock.exit.n,stock.exit.fullRate,stock.exit.profitRate,stock.reason]));
}

document.addEventListener('click',event=>{
  const target=event.target.closest('button');
  if (!target || target.disabled) return;
  const {view:next,theme,tier,code,action,kind,preset,delta,detail,record}=target.dataset;
  if (next) { filter={tier:'all',theme:'',query:'',page:0}; navigate(next); return; }
  if (theme) { filter={tier:'all',theme,query:'',page:0}; Screener.state.tab='auction'; navigate('strategy'); return; }
  if (tier) { filter.tier=tier; filter.page=0; render(); return; }
  if (preset) {
    data.preset=preset; data.rules=presetCopy(preset); filter.page=0; recalculate(); render();
    saveNotice(`已应用「${data.rules.name}」`); return;
  }
  if (code && !action) { const stock=result?.stocks.find(row=>row.code===code); if (stock) Terminal.openStock(stock); return; }
  switch(action) {
    case 'run':
      if (!activeSnapshot()) { importDialog('stocks'); break; }
      recalculate(); filter.page=0; render(); notify(`已完成筛选，优先 ${result.counts.priority} 只、观察 ${result.counts.watch} 只。`); break;
    case 'switch-mode':
      data.mode=data.mode==='demo'?'real':'demo'; filter={tier:'all',theme:'',query:'',page:0}; reviewPage=0;
      recalculate(); navigate('overview'); saveNotice(`已切换至${modeLabels[data.mode]}`); break;
    case 'import': importDialog(kind); break;
    case 'close-dialog': dialog.close(); break;
    case 'record': recordDialog(); break;
    case 'edit-record': recordDialog(data.history.find(row=>`${row.entryDate}|${row.code}`===record)); break;
    case 'clear-theme': filter.theme=''; filter.page=0; render(); break;
    case 'page': filter.page=Math.max(0,filter.page+Number(delta)); document.querySelector('#ranking-table').innerHTML=rankingTable(view==='watchlist'); Live.queue(); break;
    case 'review-page': reviewPage=Math.max(0,reviewPage+Number(delta)); render(); break;
    case 'favorite': {
      const store=data.saved[data.mode];
      const stock=result?.stocks.find(row=>row.code===code);
      if (Object.hasOwn(store,code)) { delete store[code]; saveNotice('已取消自选'); }
      else if (stock) { store[code]={code,name:stock.name,theme:stock.theme}; saveNotice('已加入自选'); }
      render();
      if (detail && stock) stockDetail(stock);
      break;
    }
    case 'reset-rules':
      data.rules=presetCopy(data.preset); filter.page=0; recalculate(); render(); saveNotice('已恢复当前预设'); break;
    case 'template':
      download(kind==='history'?'成交回报模板.csv':'开盘集合竞价模板.csv',kind==='history'?Model.historyColumns:Model.stockColumns); break;
    case 'export': exportStocks(); break;
    case 'export-trades': {
      const rows=historyRows().map(row=>[row.entryDate,row.exitDate,row.code,row.theme,row.entry,row.bought,row.cost,row.exit,row.sold,row.net]);
      download(`${modeLabels[data.mode]}-成交回报.csv`,Model.historyColumns,rows); break;
    }
  }
});
document.addEventListener('input',event=>{
  if (event.target.id!=='query') return;
  filter.query=event.target.value;
  filter.page=0;
  document.querySelector('#ranking-table').innerHTML=rankingTable();
  Live.queue();
});
document.addEventListener('submit',async event=>{
  const form=event.target;
  if (!['strategy-form','import-form','record-form'].includes(form.id)) return;
  event.preventDefault();
  const fieldsData=new FormData(form);
  if (form.id==='strategy-form') {
    const rules=Object.fromEntries(fields.map(([key,,,,,scale=1])=>[key,Number(fieldsData.get(key))/scale]));
    const error=document.querySelector('#strategy-error');
    if (rules.score<=rules.watch) { error.textContent='优先最低分须高于观察最低分。'; return; }
    if (rules.profit>rules.full) { error.textContent='全卖且净赚率门槛须不高于全部卖出率门槛。'; return; }
    data.rules={...rules,name:'自定义条件'};
    filter.page=0; recalculate(); render(); saveNotice('已按自定义条件运行选股'); return;
  }
  const error=form.querySelector('#dialog-error');
  const submit=form.querySelector('button[type=submit]');
  submit.disabled=true;
  try {
    if (form.id==='record-form') {
      const record=Model.normalizeHistory(Object.fromEntries(fieldsData.entries()));
      data.history=Model.mergeHistory(data.history,[record]);
      data.mode='real'; recalculate(); dialog.close(); navigate('review'); saveNotice('已保存成交回报'); return;
    }
    const file=fieldsData.get('file');
    if (!file?.size) throw Error('请选择包含数据的文件。');
    if (file.size>16*1024*1024) throw Error('文件超过 16 MB，请拆分后重试。');
    const text=(await file.text()).replace(/^\uFEFF/,'');
    if (text.includes('\uFFFD')) throw Error('请将文件另存为 UTF-8 编码后重新导入。');
    const kind=form.dataset.kind;
    let rawDate=fieldsData.get('date'), rawTime=fieldsData.get('time'), rows;
    if (/^\s*[\[\{]/.test(text)) {
      const parsed=JSON.parse(text);
      if (kind==='stocks' && !Array.isArray(parsed)) { rawDate=parsed.date||rawDate; rawTime=parsed.time||rawTime; }
      rows=Array.isArray(parsed)?parsed:parsed[kind];
    } else rows=Model.csvRecords(text,kind);
    const valid=Model.validateRows(rows,kind);
    if (kind==='stocks') {
      const time=Model.snapshotDate(rawDate,rawTime);
      data.snapshot={date:rawDate,time,stocks:valid,source:file.name};
    } else data.history=Model.mergeHistory(data.history,valid);
    data.mode='real'; filter={tier:'all',theme:'',query:'',page:0}; reviewPage=0;
    recalculate(); dialog.close(); navigate(kind==='stocks'?'overview':'review');
    saveNotice(kind==='stocks'?`已导入 ${int(valid.length)} 只并完成选股。`:`已导入 ${int(valid.length)} 笔成交记录。`);
  } catch (failure) { error.textContent=failure instanceof SyntaxError?'JSON 格式不正确，请检查文件或使用 CSV 模板。':failure.message; }
  finally { submit.disabled=false; }
});


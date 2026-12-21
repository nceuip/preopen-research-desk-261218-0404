const Auction=(()=>{
  const state={market:null,details:new Map(),firstBoards:new Map(),busy:false,at:0,key:'',page:0,query:'',gap:1,maxGap:7,volume:1.2,amount:0,onlyMeasured:false,oneTwo:false};
  const money=value=>Number.isFinite(value)?`${Live.fmt(value/10000,1)} 万`:'—';
  const comparable=(row,detail,date)=>detail?.latest?.date===date&&Math.abs(row.open-detail.latest.price)<0.005;
  function setMarket(universe,indices) {
    const index=indices?.indices?.find(row=>row.symbol==='sh000001');
    if(!universe?.rows?.length||!index?.date)return;
    const current=Live.clock().slice(0,10);
    const tradingDay=index.date===current;
    const beforeOpening=tradingDay&&(index.time||'')<'09:25:00';
    const rows=beforeOpening?[]:universe.rows.filter(row=>row.open>0&&row.previous>0&&!/^(?:\*?ST|退市)/i.test(row.name)).map(row=>({...row,gap:(row.open/row.previous-1)*100}));
    const phase=Live.clock().slice(11,16);
    const atOpening=tradingDay&&phase>='09:25'&&phase<'09:30';
    if(state.market?.at===universe.at&&state.market.date===index.date&&state.market.atOpening===atOpening&&state.market.beforeOpening===beforeOpening)return;
    const key=`${index.date}:${rows.length}`;
    if(state.key!==key){state.details.clear();state.firstBoards.clear();state.at=0;state.key=key;}
    state.market={rows,date:index.date,at:universe.at,partial:universe.pages<universe.totalPages,stale:universe.stale,atOpening,tradingDay,beforeOpening};
    if(active())render();
  }
  const active=()=>view==='overview'||view==='strategy'&&Screener.state.tab==='auction';
  function selected(ignoreDetail=false) {
    if(!state.market)return [];
    const pool=state.market.rows.filter(row=>matchesScope(row.symbol)&&(!state.oneTwo||/^(?:sh60[0135]|sz00[0-3])\d{3}$/.test(row.symbol)));
    const breadth=pool.length?100*pool.filter(row=>row.gap>0.001).length/pool.length:0;
    const query=ignoreDetail?'':state.query.trim().toLowerCase();
    return pool.filter(row=>row.gap+1e-8>=state.gap&&row.gap-1e-8<=state.maxGap&&(!query||`${row.name} ${row.code}`.toLowerCase().includes(query))).map(row=>{
      const detail=state.details.get(row.symbol);
      const verified=comparable(row,detail,state.market.date);
      const multiple=verified&&detail.priorCount>=3&&detail.average>0?detail.latest.amount/detail.average:null;
      const amount=verified?detail.latest.amount:null;
      const score=Math.round(Math.min(100,breadth*0.3 + Math.min(35,22+row.gap*2.4) + (multiple===null?0:Math.min(35,14*multiple))));
      const eligible=amount!==null&&multiple!==null&&multiple>=state.volume&&amount>=state.amount*10000;
      return {...row,score,amount,multiple,eligible,verified,time:verified?detail.latest.time:null,count:verified?detail.priorCount:0};
    }).filter(row=>ignoreDetail||((!state.oneTwo||state.firstBoards.get(row.symbol)===true)&&(!state.onlyMeasured||row.eligible)&&(row.amount===null||row.amount>=state.amount*10000)&&(row.multiple===null||row.multiple>=state.volume)))
      .sort((a,b)=>ignoreDetail?b.gap-a.gap||a.code.localeCompare(b.code):Number(b.eligible)-Number(a.eligible)||b.score-a.score||b.gap-a.gap||a.code.localeCompare(b.code));
  }
  async function checkFirstBoards(rows,key,date) {
    const remaining=rows.filter(row=>!state.firstBoards.has(row.symbol));
    if(!remaining.length)return;
    let reference;
    try{reference=(await Live.api('bars',{symbol:'sh000001',period:'day'})).bars.findLast(bar=>bar.time<date)?.time;}
    catch{return;}
    if(!reference)return;
    let slot=0;
    await Promise.all(Array.from({length:Math.min(5,remaining.length)},async()=>{
      while(slot<remaining.length&&key===state.key){
        const row=remaining[slot++];
        try{
          const history=(await Live.api('bars',{symbol:row.symbol,period:'day'})).bars.filter(bar=>bar.time<date);
          const [before,prior,last]=history.slice(-3);
          if(key!==state.key||history.length<30)continue;
          const limit=price=>Math.round((price*1.1+1e-8)*100)/100;
          state.firstBoards.set(row.symbol,last.time===reference&&Math.abs(row.previous-last.close)<0.005&&Math.abs(last.close-limit(prior.close))<0.005
            &&Math.abs(prior.close-limit(before.close))>=0.005);
        }catch{/* Missing daily data must not match a first board. */}
      }
    }));
  }
  async function load(force=false) {
    if(!Live.connected||state.busy||!state.market?.rows.length||(!force&&Date.now()-state.at<120000))return;
    const base=selected(true);
    if(!base.length)return;
    const names=base.slice(0,36).map(row=>row.symbol);
    const key=state.key;state.busy=true;state.at=Date.now();
    if(active())render();
    const firstBoardCheck=state.oneTwo?checkFirstBoards(base.slice(0,36),key,state.market.date):Promise.resolve();
    try {
      const got=await Live.api('auction',{symbols:names.join(',')});
      if(key!==state.key)return;
      for(const item of got.rows)state.details.set(item.symbol,item);
    }catch { /* Keep the opening price rows while the provider retries. */ }
    finally {await firstBoardCheck;state.busy=false;if(active())render();}
  }
  function table() {
    const rows=selected();
    const max=Math.max(1,Math.ceil(rows.length/12));
    state.page=Math.min(state.page,max-1);
    if(!rows.length)return empty(state.market?'当前没有符合条件的股票':'等待开盘行情',state.market?'可调整高开或已核验条件。':'行情连接完成后自动计算。');
    return `<div class="table-wrap"><table class="table quote-table auction-table" aria-label="自动开盘候选"><thead><tr><th>股票</th><th class="align-right">最新价</th><th class="align-right">涨跌幅</th><th class="align-right">开盘价 / 高开</th><th class="align-right">开盘成交额</th><th class="align-right">较近期均额</th><th>观察状态</th><th class="align-right">参考分</th></tr></thead><tbody>${rows.slice(state.page*12,state.page*12+12).map(row=>`<tr><td><button class="ticker" data-symbol="${e(row.symbol)}"><strong>${e(row.name)}</strong><small class="mono">${e(row.code)} · ${e(row.board)}</small></button></td>${Live.cells(row.symbol)}<td class="align-right num pos">${Live.fmt(row.open)}　${Live.change(row.gap)}</td><td class="align-right num" title="${row.time?'行情源开盘记录 '+row.time:'等待单股量额核验'}">${money(row.amount)}</td><td class="align-right num" title="${row.count} 个此前交易日">${row.multiple===null?'—':Live.fmt(row.multiple,2)+'×'}</td><td>${row.eligible?'<span class="tag priority">量价达标</span>':row.verified?'<span class="tag pending">已核验开盘</span>':'<span class="tag pending">仅开盘价</span>'}</td><td class="align-right score num">${row.score}</td></tr>`).join('')}</tbody></table></div><div class="table-foot"><span>共 ${int(rows.length)} 只 · 首 36 只核验量额</span>${pager(state.page,max,'auction-page')}</div>`;
  }
  function panel(configure=false) {
    const m=state.market;
    const pool=m?.rows??[];
    const up=pool.filter(row=>row.gap>0.001).length;
    const breadth=pool.length?up/pool.length:null;
    const strong=breadth!==null&&breadth>=0.55;
    const descriptor=breadth===null?'等待行情':strong?'偏强':breadth>=0.45?'分化':'偏弱';
    const marketText=m?`${m.date} · ${m.atOpening?'竞价后报价观察':m.tradingDay?'开盘快照回看':'最近可用交易日'}${m.partial?' · 股票池部分覆盖':''}${m.stale?' · 缓存':''}`:'等待联网行情';
    const controls=`<form id="auction-controls" class="fields auction-controls"><label class="field">最低高开（%）<input name="gap" type="number" step="0.1" min="0" max="30" value="${state.gap}" required></label><label class="field">最高高开（%）<input name="maxGap" type="number" step="0.1" min="0" max="30" value="${state.maxGap}" required></label><label class="field">最低倍数<input name="volume" type="number" step="0.1" min="0" value="${state.volume}" required></label><label class="field">最低开盘额（万元）<input name="amount" type="number" min="0" value="${state.amount}" required></label><label class="mini-check"><input type="checkbox" name="onlyMeasured" ${state.onlyMeasured?'checked':''}>仅显示量价达标</label><label class="mini-check"><input type="checkbox" name="oneTwo" ${state.oneTwo?'checked':''}>1进2（主板首板）</label><button class="button button-primary" type="submit">应用条件</button></form>`;
    return `${!configure?`<section class="hero auction-hero ${strong?'market-strong':breadth===null?'market-unknown':'market-soft'}"><div><div class="hero-caption">${icon('pulse')}真实市场开盘风向</div><div class="hero-figure"><strong>${descriptor}</strong><span>${marketText}</span></div><dl class="hero-kpis"><div><dt>全池高开比例</dt><dd class="num">${pct(breadth)}</dd></div><div><dt>高开股票</dt><dd class="num">${int(up)}</dd></div><div><dt>有效开盘股票</dt><dd class="num">${int(pool.length)}</dd></div></dl></div><div class="auction-boards">${['沪市主板','深市主板','创业板','科创板'].map(board=>{const stocks=pool.filter(row=>row.board===board);const high=stocks.filter(row=>row.gap>0.001).length;const ratio=stocks.length?high/stocks.length:0;return `<div><span>${board}</span><div class="auction-bar"><i style="width:${100*ratio}%"></i></div><b class="num">${stocks.length?pct(ratio,0):'—'}</b></div>`;}).join('')}</div></section>`:''}<section class="card data-panel"><div class="panel-title"><div><h2>${configure?'自动集合竞价':'自动开盘候选'}</h2><p>${marketText} · ${state.busy?'量额核验中':state.details.size?`启动过 ${state.details.size} 只核验`:'自动读取开盘报价'}</p></div>${button('刷新选股','swap','data-auction-refresh','primary')}</div>${configure?controls:''}<div class="auction-filter"><label class="searchbox wide-search">${icon('search')}<input id="auction-query" placeholder="搜索代码 / 名称" value="${e(state.query)}"></label></div><div id="auction-table">${table()}</div><p class="auction-note">开盘价来自公开行情。成交额仅在源记录通过单一价格、量额及开盘价核对时展示。09:30 标签是公开源开盘记录，09:25 交易所逐笔撮合仍需专线核验。历史盈亏在成交复盘查看。${state.oneTwo?' 首板按昨日收盘与前收推算的 10% 涨停价比对，并排除前一日同样封板的样本。仅核验当前高开排名前 36 只。':''}</p></section>`;
  }
  function overview(){return `${title('盘前选股台','自动读取开盘行情与候选股，无需上传文件。')}${panel()}`;}
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(button?.hasAttribute('data-auction-refresh')){void Terminal.refreshMarket(true,true);void load(true);}
    if(button?.dataset.action==='auction-page'){state.page=Math.max(0,state.page+Number(button.dataset.delta));document.querySelector('#auction-table').innerHTML=table();Live.queue();}
  });
  document.addEventListener('input',event=>{
    if(event.target.id==='auction-query'){state.query=event.target.value;state.page=0;document.querySelector('#auction-table').innerHTML=table();Live.queue();}
  });
  document.addEventListener('submit',event=>{
    if(event.target.id!=='auction-controls')return;
    event.preventDefault();const form=new FormData(event.target);
    const gap=Number(form.get('gap')),maxGap=Number(form.get('maxGap'));
    if(maxGap<gap){notify('最高高开幅度须不低于最低值');return;}
    Object.assign(state,{gap,maxGap,volume:Number(form.get('volume')),amount:Number(form.get('amount')),onlyMeasured:form.has('onlyMeasured'),oneTwo:form.has('oneTwo'),page:0});
    render();void load(true);
  });
  return {overview,panel,setMarket,active,load};
})();

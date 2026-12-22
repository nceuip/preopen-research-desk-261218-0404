const StockSearch=(()=>{
  const state={query:'',lookback:3,page:0,rows:[],total:0,note:''};
  const itemsPerPage=8;
  const histories=new Map(), pending=new Map(), extra=new Map(), searches=new Map();
  let debounce,revision=0;
  const queryKey=value=>String(value??'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
  const lookupCode=value=>{
    const symbol=Live.symbol(value.replace(/\s/g,''));
    return /^(?:sh(?:60[0135]|68[89]|5\d{2})|sz(?:00[0-3]|30[01]|1\d{2}))\d{3}$/.test(symbol)?symbol:'';
  };
  const matches=(row,query)=>[row.code,row.name,row.symbol,row.pinyin].some(value=>queryKey(value).includes(query));
  function page() {
    return `${title('个股搜索','输入代码或简称，查看个股最近已收日 K 命中的技术和形态条件。')}
      <section class="card data-panel"><form id="stock-search-form" role="search" class="stock-search-form">
        <label class="field">证券代码或简称<span class="searchbox">${icon('search')}<input id="stock-search-query" type="search" placeholder="例如 603305 或 旭升集团" value="${e(state.query)}" autocomplete="off"></span></label>
        <label class="field">信号范围<select id="stock-search-lookback">${[1,3,5,8].map(n=>`<option value="${n}" ${state.lookback===n?'selected':''}>最近 ${n} 根日 K</option>`).join('')}</select></label>
        <button type="submit" class="button button-primary">${icon('search')}搜索</button>
      </form></section>
      <section class="card stock-search-results">${headerCard('搜索结果','点击股票查看分时、K 线和五档盘口。')}<div id="stock-search-results">${results()}</div></section>`;
  }
  function results() {
    if(!queryKey(state.query))return empty('搜索沪深个股','支持股票简称和部分代码。');
    if(!state.rows.length)return empty(state.note||'暂无匹配个股',data.mainBoardOnly?'当前范围为沪深主板。':'可换用完整代码或股票简称。');
    const pages=Math.ceil(state.total/itemsPerPage);
    return `${state.note?`<p role="status">${e(state.note)}</p>`:''}<div class="table-wrap"><table class="table stock-search-table" aria-label="个股搜索结果"><thead><tr><th>股票</th><th>市场</th><th class="align-right">最新价</th><th class="align-right">涨跌幅</th><th>匹配条件</th><th>最近信号</th></tr></thead><tbody>${state.rows.map(row=>`
      <tr><td><button class="ticker" data-symbol="${e(row.symbol)}"><strong>${e(row.name)}</strong><small class="mono">${e(row.code)}</small></button></td><td>${e(row.board||'—')}</td>${Live.cells(row.symbol)}<td data-search-matches="${e(row.symbol)}"></td><td class="num" data-search-date="${e(row.symbol)}">—</td></tr>`).join('')}</tbody></table></div>
      <div class="table-foot"><span>共 ${state.total} 只</span>${pager(state.page,pages,'stock-search-page')}</div>`;
  }
  function paintMatches(symbol) {
    const record=histories.get(symbol);
    const node=document.querySelector(`[data-search-matches="${symbol}"]`);
    if(!node)return;
    const stamp=node.nextElementSibling;
    if(record?.bars&&!record.matches.has(state.lookback))record.matches.set(state.lookback,Screener.searchMatches(record.bars,state.lookback));
    const matches=record?.matches?.get(state.lookback)??[];
    node.innerHTML=matches.length?`<div class="signal-tags">${matches.map(([name,date])=>`<span title="${e(date)}">${e(name)}</span>`).join('')}</div>`
      :`<small>${record?.bars?'近期未命中':record?.error?'日 K 暂不可用':'正在计算…'}</small>`;
    stamp.textContent=matches[0]?.[1]??'—';
    stamp.title=record?.stale?'使用缓存日 K':'';
  }
  function loadHistory(symbol) {
    if(pending.has(symbol))return pending.get(symbol);
    const cached=histories.get(symbol);
    if(cached&&Date.now()-cached.at<(cached.bars?120_000:15_000))return Promise.resolve();
    const task=Live.api('bars',{symbol,period:'day'}).then(value=>{
      const bars=Terminal.closedBars(value.bars,'day',value.source);
      if(bars.length<3)throw Error('样本不足');
      histories.set(symbol,{at:Date.now(),bars,stale:!!value.stale,matches:new Map()});
    }).catch(()=>histories.set(symbol,{at:Date.now(),error:true})).finally(()=>pending.delete(symbol));
    pending.set(symbol,task);
    return task;
  }
  async function refresh() {
    if(view!=='search')return;
    const serial=++revision;
    const query=queryKey(state.query);
    const symbol=lookupCode(query);
    const found=new Map(query?[...Terminal.universeRows(),...extra.values()].filter(row=>matchesScope(row.symbol)&&matches(row,query)).map(row=>[row.symbol,row]):[]);
    const rank=row=>row.code===query||row.symbol===query||queryKey(row.name??'')===query?0:row.code?.startsWith(query)||queryKey(row.name??'').startsWith(query)?1:2;
    state.note='';
    if(query&&Live.connected) {
      state.note='正在查询证券名称';
      state.rows=[...found.values()].slice(0,itemsPerPage);state.total=found.size;
      const target=document.querySelector('#stock-search-results');
      if(target)target.innerHTML=results();
      try {
        let saved=searches.get(query);
        if(!saved||Date.now()-saved.at>300_000) {
          const payload=await Live.api('security-search',{q:query});
          if(!Array.isArray(payload.rows))throw Error('证券查询未返回结果');
          saved={rows:payload.rows,at:Date.now(),stale:payload.stale};searches.set(query,saved);
        }
        if(serial!==revision||view!=='search')return;
        for(const row of saved.rows)if(lookupCode(row.symbol)) {
          extra.set(row.symbol,row);
          if(matchesScope(row.symbol))found.set(row.symbol,{...found.get(row.symbol),...row});
        }
        state.note=saved.stale?'证券名称使用缓存，价格单独更新':saved.rows.length&&!found.size&&data.mainBoardOnly?'匹配的证券在当前主板范围外':'';
      } catch {
        if(serial!==revision||view!=='search')return;
        state.note='证券名称查询暂不可用，可点击搜索重试，或输入六位代码。';
      }
    }
    if(symbol&&matchesScope(symbol)&&!found.size&&Live.connected) {
      let row=extra.get(symbol);
      if(!row) {
        state.note='正在查询证券代码';
        const target=document.querySelector('#stock-search-results');
        state.rows=[];state.total=0;if(target)target.innerHTML=results();
        try{
          const payload=await Live.api('quote',{symbol});
          if(payload.quote?.name){row=payload.quote;extra.set(symbol,row);Live.putTicks([row],payload);}
        }catch{state.note='该证券的报价暂不可用，请稍后重试。';}
      }
      if(serial!==revision||view!=='search')return;
      if(row){found.set(row.symbol,row);state.note='';}
    }
    const rows=[...found.values()].sort((a,b)=>rank(a)-rank(b)||(b.amount??0)-(a.amount??0));
    state.total=rows.length;
    state.page=Math.min(state.page,Math.max(0,Math.ceil(rows.length/itemsPerPage)-1));
    state.rows=rows.slice(state.page*itemsPerPage,(state.page+1)*itemsPerPage);
    const target=document.querySelector('#stock-search-results');
    if(!target)return;
    target.innerHTML=results();
    Live.queue();
    const symbols=state.rows.map(row=>row.symbol);
    symbols.forEach(paintMatches);
    let position=0;
    await Promise.all(Array.from({length:Math.min(4,symbols.length)},async()=>{
      while(serial===revision&&view==='search'&&position<symbols.length) {
        const security=symbols[position++];
        await loadHistory(security);
        if(serial===revision&&view==='search')paintMatches(security);
      }
    }));
  }
  function mount() {void refresh();}
  function open(query=null,lookback=null) {
    if(query!==null){state.query=query;state.page=0;}
    if(lookback!==null)state.lookback=lookback;
    navigate('search');
    document.querySelector('#stock-search-query')?.focus();
  }
  document.addEventListener('click',event=>{
    const control=event.target.closest('button');
    if(control?.hasAttribute('data-stock-search'))open(null,view==='strategy'?Screener.state.lookback:null);
    if(control?.dataset.action==='stock-search-page'){
      state.page=Math.max(0,state.page+Number(control.dataset.delta));void refresh();
    }
  });
  document.addEventListener('input',event=>{
    if(event.target.id!=='stock-search-query')return;
    state.query=event.target.value;state.page=0;revision++;
    clearTimeout(debounce);
    debounce=setTimeout(refresh,230);
  });
  document.addEventListener('submit',event=>{
    if(event.target.id!=='stock-search-form')return;
    event.preventDefault();clearTimeout(debounce);void refresh();
  });
  document.addEventListener('change',event=>{
    if(event.target.id!=='stock-search-lookback')return;
    state.lookback=Number(event.target.value);state.page=0;void refresh();
  });
  return {page,open,mount,refresh};
})();

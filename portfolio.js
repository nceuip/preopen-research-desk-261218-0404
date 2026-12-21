const Portfolio=(()=>{
  const key='research-portfolio-v1';
  const archiveKey='research-portfolio-archives-v1';
  const feeSettingsKey='research-trading-fees-v1';
  const defaultCommissionRate=1.3;
  const state={tab:'positions',entries:read(key),archives:read(archiveKey),history:[],covered:0,loading:false,profitViewport:{},historyKey:''};
  const money=value=>value===null||value===undefined?'—':`${Live.fmt(value)} 元`;
  const gains=value=>`<span class="${Live.direction(value)}">${money(value)}</span>`;
  function read(storageKey) {
    try {const rows=JSON.parse(localStorage.getItem(storageKey)||'[]');return Array.isArray(rows)?rows:[];}catch{return [];}
  }
  function write(rows){savePersonal(key,rows);state.entries=rows;}
  const sort=(rows)=>[...rows].sort((a,b)=>a.time.localeCompare(b.time)||a.created-b.created||a.id.localeCompare(b.id));
  const security=/^(?:sh(?:60[0135]|68[89]|5\d\d)|sz(?:00[0-3]|30[01]|1\d\d))\d{3}$/;
  function summarize(entries,archives=state.archives) {
    const holdings=new Map();
    const result={holdings,spent:0,realized:0,fees:0,commissions:0};
    for(const row of sort([...entries,...archives])) {
      if(row.side==='archive') {
        const stock=holdings.get(row.symbol);
        if(stock)Object.assign(stock,{shares:0,cost:0,lots:[]});
        continue;
      }
      if(!holdings.has(row.symbol))holdings.set(row.symbol,{symbol:row.symbol,name:row.name,shares:0,cost:0,realized:0,lots:[]});
      const stock=holdings.get(row.symbol);
      const amount=row.price*row.shares;
      result.fees+=row.fee;
      result.commissions+=row.commission??0;
      if(row.side==='buy') {
        const cost=amount+row.fee;
        stock.lots.push({shares:row.shares,perShare:cost/row.shares});
        stock.shares+=row.shares;stock.cost+=cost;result.spent+=cost;
        continue;
      }
      if(row.shares>stock.shares)throw Error(`${stock.name||row.symbol} 在 ${row.time.replace('T',' ')} 可记账库存不足。`);
      let remaining=row.shares, matchedCost=0;
      while(remaining>0) {
        const lot=stock.lots[0],take=Math.min(lot.shares,remaining);
        lot.shares-=take;remaining-=take;matchedCost+=take*lot.perShare;
        if(!lot.shares)stock.lots.shift();
      }
      const profit=amount-row.fee-matchedCost;
      stock.shares-=row.shares;stock.cost=stock.shares?stock.cost-matchedCost:0;
      stock.realized+=profit;result.realized+=profit;
    }
    return result;
  }
  function valuation(book,lookup) {
    const rows=[...book.holdings.values()].filter(stock=>stock.shares>0);
    let market=0,unrealized=0,current=0;
    const positions=rows.map(stock=>{
      const price=lookup(stock.symbol),value=price>0?price*stock.shares:null;
      if(value!==null){current++;market+=value;unrealized+=value-stock.cost;}
      return {...stock,price,value,unrealized:value===null?null:value-stock.cost};
    });
    return {positions,cost:rows.reduce((sum,stock)=>sum+stock.cost,0),market:current===rows.length?market:null,
      unrealized:current===rows.length?unrealized:null,total:current===rows.length?book.realized+unrealized:null,priced:current};
  }
  function chartData(symbol) {
    const holding=summarize(state.entries).holdings.get(symbol);
    return {trades:sort(state.entries.filter(row=>row.symbol===symbol)),cost:holding?.shares>0?holding.cost/holding.shares:null};
  }
  function commissionRate() {
    try {
      const saved=JSON.parse(localStorage.getItem(feeSettingsKey)||'null')?.commissionRate;
      return Number.isFinite(saved)&&saved>=0&&saved<=100?saved:defaultCommissionRate;
    } catch { return defaultCommissionRate; }
  }
  function commissionFor(price,shares,rate) {
    return commissionForAmount(price*shares,rate);
  }
  function commissionForAmount(amount,rate=commissionRate()) {
    if(!Number.isFinite(amount)||amount<0||!Number.isFinite(rate)||rate<0||rate>100)return null;
    return Math.round(amount*rate/100+Number.EPSILON)/100;
  }
  function openTrade(options={}) {
    const record=options.record;
    const side=record?.side??options.side??'buy';
    const symbol=record?.symbol??options.symbol??'';
    const name=record?.name??options.name??'';
    const price=record?.price??options.price??'';
    const current=Live.clock().slice(0,16).replace(' ','T');
    const digits=/^(sh5|sz1)/.test(symbol)?3:2;
    const rate=record?(record.commissionRate??0):commissionRate();
    const otherFee=record?(record.otherFee??(record.commission===undefined?record.fee:0)):0;
    const feeHint=record&&record.commission===undefined?'旧成交按已录入的实际费用保留，佣金率先置 0 以免重复扣费。如确认原费用不含佣金，可在此补算。':`佣金按万分之 ${Live.fmt(rate,1)} 逐笔计算，不设最低 5 元。其他费用可填写券商实际收取的税费及费用。`;
    const form=`<form id="portfolio-trade-form" data-trade-id="${e(record?.id??'')}"><div class="fields"><label class="field">证券代码<input name="symbol" value="${e(symbol?symbol.slice(2):'')}" required placeholder="六位代码"></label><label class="field">名称<input name="name" value="${e(name)}" placeholder="可留空，自动取行情名称"></label><label class="field">方向<select name="side"><option value="buy" ${side==='buy'?'selected':''}>买入</option><option value="sell" ${side==='sell'?'selected':''}>卖出</option></select></label><label class="field">成交时间（北京时间）<input type="datetime-local" name="time" value="${e(record?.time??current)}" max="${current}" required></label><label class="field">成交价（元）<input name="price" type="number" min="0.001" step="0.001" value="${e(typeof price==='number'?price.toFixed(digits):price)}" required></label><label class="field">数量（手）<input name="lots" type="number" min="0.01" max="1000000" step="0.01" value="${record?record.shares/100:1}" required></label><label class="field">佣金费率（万分之）<input name="commissionRate" type="number" min="0" max="100" step="0.1" value="${rate}" required></label><label class="field">其他实际费用（元）<input name="otherFee" type="number" min="0" step="0.01" value="${otherFee}" required></label></div><p id="portfolio-fill-total" aria-live="polite"></p><p class="chart-tip fee-hint">${e(feeHint)}</p><p class="form-error" id="portfolio-form-error" role="status"></p><div class="form-footer">${record?`<button class="button button-white" type="button" data-portfolio-remove="${e(record.id)}">删除记录</button>`:''}<button class="button button-primary" type="submit">${icon('check')}保存到成交复盘</button></div></form>`;
    showDialog(record?'编辑成交记录':'手工记一笔成交','五档价格只作预填，可按实际成交修改。佣金及费用会计入买入成本、卖出净额和盈亏。',form);
    updateTradeTotal();
  }
  function updateTradeTotal() {
    const form=document.querySelector('#portfolio-trade-form');if(!form)return;
    const values=new FormData(form);const price=Number(values.get('price')),shares=Math.round(Number(values.get('lots'))*100),rate=Number(values.get('commissionRate')),otherFee=Number(values.get('otherFee'));
    const sell=values.get('side')==='sell';
    const commission=price>0&&shares>0?commissionFor(price,shares,rate):null;
    const totalFee=commission+otherFee;
    const cash=price>0&&shares>0&&commission!==null&&Number.isFinite(otherFee)&&otherFee>=0?`佣金 ${money(commission)} · 其他费用 ${money(otherFee)} · 总费用 ${money(totalFee)} · ${sell?'预计到账':'预计支出'} ${money(price*shares+(sell?-totalFee:totalFee))} · ${int(shares)} 股`:'输入有效价格、手数、佣金费率和其他费用后计算成交金额。';
    document.querySelector('#portfolio-fill-total').textContent=cash;
  }
  function positions(book,mark) {
    if(!mark.positions.length)return empty('还没有持仓','从个股五档点价格记账，或录入一笔实际成交。');
    return `<div class="table-wrap"><table class="table portfolio-table" aria-label="持仓明细"><thead><tr><th>股票</th><th class="align-right">最新价</th><th class="align-right">涨跌幅</th><th class="align-right">数量</th><th class="align-right">成本价 / 成本</th><th class="align-right">持仓市值</th><th class="align-right">浮动盈亏</th><th class="align-right">已实现</th><th>记账</th></tr></thead><tbody>${mark.positions.map(stock=>`<tr data-position-symbol="${e(stock.symbol)}"><td><button class="ticker" data-symbol="${e(stock.symbol)}"><strong>${e(stock.name)}</strong><small class="mono">${stock.symbol.slice(2)}</small></button></td>${Live.cells(stock.symbol)}<td class="align-right num">${Live.fmt(stock.shares/100)} 手<small class="value-sub">${int(stock.shares)} 股</small></td><td class="align-right num">${Live.fmt(stock.cost/stock.shares,3)}<small class="value-sub">${money(stock.cost)}</small></td><td class="align-right num">${money(stock.value)}</td><td class="align-right num">${gains(stock.unrealized)}</td><td class="align-right num">${gains(stock.realized)}</td><td><button class="button-text" data-portfolio-sell="${e(stock.symbol)}">记卖出</button><button class="button-text" data-portfolio-archive="${e(stock.symbol)}">移出持仓</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  function historyTable() {
    const filtered=state.entries.filter(row=>matchesScope(row.symbol));
    if(!filtered.length)return empty('暂无成交记录','当前股票范围内的买入和卖出会显示在这里。');
    return `<div class="table-wrap"><table class="table portfolio-table" aria-label="成交记录"><thead><tr><th>成交时间</th><th>股票</th><th>方向</th><th class="align-right">成交价</th><th class="align-right">数量</th><th class="align-right">佣金 / 总费用</th><th class="align-right">净支出 / 到账</th><th>操作</th></tr></thead><tbody>${sort(filtered).reverse().map(row=>`<tr><td class="num">${e(row.time.replace('T',' '))}</td><td><button class="ticker" data-symbol="${e(row.symbol)}"><strong>${e(row.name)}</strong><small class="mono">${row.symbol.slice(2)}</small></button></td><td class="${row.side==='buy'?'pos':'neg'}">${row.side==='buy'?'买入':'卖出'}</td><td class="align-right num">${Live.fmt(row.price,3)}</td><td class="align-right num">${Live.fmt(row.shares/100)} 手</td><td class="align-right num">${money(row.commission??0)}<small class="value-sub">总费用 ${money(row.fee)}</small></td><td class="align-right num">${money(row.shares*row.price+(row.side==='buy'?row.fee:-row.fee))}</td><td><button class="button-text" data-portfolio-edit="${e(row.id)}">编辑</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  function profitPanel() {
    const timeline=state.historyKey===JSON.stringify([state.entries,state.archives,data.mainBoardOnly])?state.history:[];
    return `${headerCard('我的盈亏 K 线','按每天开盘与收盘两次估值绘制，费用计入成本。高低值表示两次估值的范围。',button('更新盈亏图','swap','data-profit-reload'))}${timeline.length?`<div class="chart-readout mono" id="profit-readout"></div><canvas id="profit-chart" aria-label="持仓盈亏K线"></canvas><p class="chart-tip">单位 元 · 已实现盈亏加持仓浮动盈亏 · 仅显示有可核验估值的日期</p>`:empty(state.loading?'正在读取历史价格':'暂无可绘制的盈亏记录',state.entries.length?'行情返回后按已有成交日期估值。':'先保存一笔真实成交记录。')}`;
  }
  function page() {
    const book=summarize(state.entries.filter(row=>matchesScope(row.symbol)));
    const mark=valuation(book,code=>Live.get(code)?.price);
    return `${title('成交复盘','管理买入和卖出记录，按最新可用报价追踪持仓。',button('记一笔成交','plus','data-portfolio-new','primary'))}
      <div class="portfolio-kpis">${kpi('累计买入含费',money(book.spent),'买入成交额与费用','wallet')}${kpi('持仓成本',money(mark.cost),`${mark.positions.length} 只在持`,'chart')}${kpi('持仓市值',money(mark.market),`行情覆盖 ${mark.priced} / ${mark.positions.length} 只`,'pulse')}${kpi('已实现盈亏',gains(book.realized),'扣除买卖费用','check')}${kpi('浮动盈亏',gains(mark.unrealized),'按最新报价估值','chart')}${kpi('累计盈亏',gains(mark.total),'已实现 + 浮动','flag')}${kpi('累计佣金',money(book.commissions),'买入和卖出佣金','wallet')}</div>
      <div class="segments portfolio-tabs"><button class="segment ${state.tab==='positions'?'active':''}" data-portfolio-tab="positions">我的持仓</button><button class="segment ${state.tab==='trades'?'active':''}" data-portfolio-tab="trades">实际成交</button><button class="segment ${state.tab==='profit'?'active':''}" data-portfolio-tab="profit">我的盈亏 K 线</button></div>
      <section class="card portfolio-content">${state.tab==='positions'?headerCard('持仓明细','按先进先出核算卖出成本。')+positions(book,mark):state.tab==='trades'?headerCard('成交明细',`共 ${state.entries.length} 笔`)+historyTable():profitPanel()}</section>`;
  }
  async function refreshProfit(force=false) {
    if(state.loading||!state.entries.length)return;
    const version=JSON.stringify([state.entries,state.archives,data.mainBoardOnly]);
    if(!force&&state.historyKey===version)return;
    state.loading=true;
    const entries=sort(state.entries.filter(row=>matchesScope(row.symbol)));
    if(!entries.length){state.history=[];state.loading=false;state.historyKey=version;return;}
    const symbols=[...new Set(entries.map(row=>row.symbol))];
    const prices=new Map();
    let index=0;
    await Promise.all(Array.from({length:4},async()=>{
      while(index<symbols.length) {
        const symbol=symbols[index++];
        try {
          const payload=await Live.api('bars',{symbol,period:'day'});
          prices.set(symbol,Terminal.closedBars(payload.bars,'day',payload.source));
        }catch{ /* A closed day requires a mark for every position. */ }
      }
    }));
    if(version!==JSON.stringify([state.entries,state.archives,data.mainBoardOnly])){state.loading=false;void refreshProfit();return;}
    const first=entries[0].time.slice(0,10);
    const sessions=[...new Set([...prices.values()].flatMap(bars=>bars.map(bar=>bar.time)))].filter(date=>date>=first).sort();
    const timeline=[];
    for(const date of sessions) {
      const prior=summarize(entries.filter(row=>row.time.slice(0,10)<date),state.archives.filter(row=>row.time.slice(0,10)<date));
      const after=summarize(entries.filter(row=>row.time.slice(0,10)<=date),state.archives.filter(row=>row.time.slice(0,10)<=date));
      const opening=valuation(prior,symbol=>prices.get(symbol)?.find(bar=>bar.time===date)?.open??prices.get(symbol)?.findLast(bar=>bar.time<date)?.close);
      const closing=valuation(after,symbol=>prices.get(symbol)?.findLast(bar=>bar.time<=date)?.close);
      if(opening.total===null||closing.total===null)continue;
      timeline.push({time:date,open:opening.total,close:closing.total,high:Math.max(opening.total,closing.total),low:Math.min(opening.total,closing.total),volume:null});
    }
    state.history=timeline;state.loading=false;state.historyKey=version;
    if(view==='review'&&state.tab==='profit')render();
  }
  function mount() {
    if(view!=='review'||state.tab!=='profit')return;
    const node=document.querySelector('#profit-chart');
    if(node&&state.history.length)PriceChart.mount(node,{bars:state.history,study:null,period:'day',overlay:'none',indicators:[],turns:false,readout:document.querySelector('#profit-readout'),chartState:state.profitViewport});
    void refreshProfit();
  }
  function revalue() {
    if(view!=='review'||state.tab!=='positions'||dialog.open)return;
    const book=summarize(state.entries.filter(row=>matchesScope(row.symbol)));const mark=valuation(book,code=>Live.get(code)?.price);
    const header=document.querySelector('.portfolio-kpis');
    if(!header)return;
    const blocks=header.querySelectorAll('strong');
    if(blocks.length>=6) {
      blocks[2].innerHTML=money(mark.market);
      header.querySelectorAll('.kpi small')[2].textContent=`行情覆盖 ${mark.priced} / ${mark.positions.length} 只`;
      blocks[4].innerHTML=gains(mark.unrealized);blocks[5].innerHTML=gains(mark.total);
    }
    for(const [index,row] of [...document.querySelectorAll('.portfolio-table tbody tr')].entries()) {
      const stock=mark.positions[index];if(!stock)continue;
      row.cells[5].textContent=money(stock.value);row.cells[6].innerHTML=gains(stock.unrealized);
    }
  }
  document.addEventListener('input',event=>{if(event.target.closest('#portfolio-trade-form'))updateTradeTotal();});
  document.addEventListener('submit',event=>{
    if(event.target.id!=='portfolio-trade-form')return;
    event.preventDefault();
    const form=new FormData(event.target),symbol=Live.symbol(form.get('symbol'));
    const price=Number(form.get('price')),shares=Math.round(Number(form.get('lots'))*100),rate=Number(form.get('commissionRate')),otherFee=Number(form.get('otherFee'));
    const commission=commissionFor(price,shares,rate),fee=commission===null?NaN:commission+otherFee;
    const side=form.get('side'),time=String(form.get('time')||'');
    const invalid=!security.test(symbol)||!(price>0)||!(shares>0)||!Number.isFinite(rate)||rate<0||rate>100||!Number.isFinite(otherFee)||otherFee<0||time.length!==16||time>Live.clock().slice(0,16).replace(' ','T');
    const error=document.querySelector('#portfolio-form-error');
    if(invalid){error.textContent='请核对证券代码、价格、数量、佣金费率、其他费用及成交时间。';return;}
    if(side==='sell'&&fee>price*shares){error.textContent='卖出费用不能超过该笔成交金额。';return;}
    const record=state.entries.find(row=>row.id===event.target.dataset.tradeId);
    const name=String(form.get('name')||'').trim()||Live.get(symbol)?.name||symbol.slice(2);
    if(!matchesScope(symbol)&&!record){error.textContent='当前仅看主板，请切换股票范围后再记录这笔成交。';return;}
    const row={id:record?.id??recordId(),created:record?.created??Date.now(),symbol,name,price,shares,fee,commission,commissionRate:rate,otherFee,time,side};
    const next=[...state.entries.filter(item=>item.id!==row.id),row];
    try{summarize(next);if(!record||record.commission!==undefined||rate>0)localStorage.setItem(feeSettingsKey,JSON.stringify({commissionRate:rate}));write(next);}catch(failure){error.textContent=failure.message||'浏览器无法保存成交记录。';return;}
    dialog.close();state.tab='positions';navigate('review');notify('成交已记入本机复盘');
  });
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button||button.disabled)return;
    const {portfolioTab,portfolioSell,portfolioEdit,portfolioRemove,portfolioArchive,recordQuote}=button.dataset;
    if(portfolioTab){state.tab=portfolioTab;render();}
    if(button.hasAttribute('data-portfolio-new'))openTrade();
    if(portfolioSell){const q=Live.get(portfolioSell);const stock=summarize(state.entries).holdings.get(portfolioSell);openTrade({symbol:portfolioSell,name:stock.name,price:q?.price,side:'sell'});}
    if(portfolioEdit){const record=state.entries.find(item=>item.id===portfolioEdit);if(record)openTrade({record});}
    if(portfolioArchive) {
      if(!button.dataset.confirm){button.dataset.confirm='yes';button.textContent='确认移出，保留成交';return;}
      const reset={id:recordId(),symbol:portfolioArchive,side:'archive',created:Date.now(),time:Live.clock().slice(0,16).replace(' ','T')};
      try{
        const next=[...state.archives,reset];summarize(state.entries,next);
        savePersonal(archiveKey,next);state.archives=next;
      }catch(failure){notify(failure.message);return;}
      render();notify('已移出持仓，历史 B/S 保留');
    }
    if(portfolioRemove) {
      if(!button.dataset.confirm){button.dataset.confirm='yes';button.textContent='确认删除记录';return;}
      const next=state.entries.filter(item=>item.id!==portfolioRemove);
      try{summarize(next);write(next);}catch(failure){document.querySelector('#portfolio-form-error').textContent=failure.message;return;}
      dialog.close();render();notify('已删除成交记录');
    }
    if(recordQuote){openTrade({symbol:recordQuote,name:button.dataset.recordName,price:Number(button.dataset.recordPrice),side:button.dataset.recordSide});}
    if(button.hasAttribute('data-profit-reload'))void refreshProfit(true);
  });
  function recordId(){return Array.from(crypto.getRandomValues(new Uint32Array(4)),value=>value.toString(16).padStart(8,'0')).join('');}
  function reload(){
    state.entries=read(key);
    state.archives=read(archiveKey);
    state.historyKey='';
    state.history=[];
  }
  return {page,mount,revalue,summarize,valuation,chartData,commissionRate,commissionForAmount,reload};
})();

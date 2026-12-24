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
  const cents=amount=>Math.round(amount*100);
  // 成交价支持三位小数，每笔成交金额先按股数计算，再四舍五入到分。
  const amountCents=(price,shares)=>Math.round(Math.round(price*1000)*shares/10);
  function cashCents(row) {
    const fee=cents(feeDetails(row).fee);
    return amountCents(row.price,row.shares)+(row.side==='buy'?fee:-fee);
  }
  function newCycle() {
    return {buys:0,sales:0,closedOn:null,trades:[]};
  }
  function settle(stock) {
    // 手动移出时只结算已卖部分。剩余批次按先进先出核销后的买入成本移出。
    const remaining=Math.round(stock.lots.reduce((sum,lot)=>sum+lot.shares*lot.centsPerShare,0));
    stock.settledCents+=stock.cycle.sales-stock.cycle.buys+remaining;
    stock.shares=0;
    stock.lots=[];
    stock.cycle=newCycle();
  }
  function summarize(entries,archives=state.archives) {
    const holdings=new Map();
    let spent=0,realized=0,fees=0,commissions=0;
    for(const row of sort([...entries,...archives])) {
      let stock=holdings.get(row.symbol);
      if(row.side==='archive') {
        if(stock)settle(stock);
        continue;
      }
      if(!stock) {
        stock={symbol:row.symbol,name:row.name,shares:0,settledCents:0,lots:[],cycle:newCycle()};
        holdings.set(row.symbol,stock);
      }
      // 成交时间已经是北京时间。同日清仓后买回仍属同一轮，跨日重买才结算上一轮。
      const date=row.time.slice(0,10);
      if(stock.cycle.closedOn && stock.cycle.closedOn!==date)settle(stock);
      const cycle=stock.cycle;
      const cash=cashCents(row);
      cycle.trades.push(row);
      const detail=feeDetails(row);
      fees+=cents(detail.fee);
      commissions+=cents(detail.commission);
      if(row.side==='buy') {
        cycle.closedOn=null;
        cycle.buys+=cash;
        stock.lots.push({shares:row.shares,centsPerShare:cash/row.shares});
        stock.shares+=row.shares;
        spent+=cash;
        continue;
      }
      if(row.shares>stock.shares)throw Error(`${stock.name||row.symbol} 在 ${row.time.replace('T',' ')} 可记账库存不足。`);
      let remaining=row.shares;
      while(remaining>0) {
        const lot=stock.lots[0],take=Math.min(lot.shares,remaining);
        lot.shares-=take;remaining-=take;
        if(!lot.shares)stock.lots.shift();
      }
      cycle.sales+=cash;
      stock.shares-=row.shares;
      if(!stock.shares)cycle.closedOn=date;
    }
    for(const stock of holdings.values()) {
      if(stock.cycle.closedOn)settle(stock);
      const basis=stock.cycle.buys-stock.cycle.sales;
      stock.cost=basis/100;
      stock.costPrice=stock.shares?basis/(100*stock.shares):null;
      stock.realized=stock.settledCents/100;
      realized+=stock.settledCents;
    }
    return {holdings,spent:spent/100,realized:realized/100,fees:fees/100,commissions:commissions/100};
  }
  function valuation(book,lookup) {
    const rows=[...book.holdings.values()].filter(stock=>stock.shares>0);
    let market=0,cost=0,current=0;
    const positions=rows.map(stock=>{
      const price=lookup(stock.symbol);
      const basis=cents(stock.cost);
      cost+=basis;
      if(!Number.isFinite(price)||price<=0)return {...stock,price,value:null,unrealized:null};
      const value=amountCents(price,stock.shares);
      current++;
      market+=value;
      return {...stock,price,value:value/100,unrealized:(value-basis)/100};
    });
    const complete=current===rows.length;
    return {positions,cost:cost/100,market:complete?market/100:null,priced:current,
      unrealized:complete?(market-cost)/100:null,total:complete?(cents(book.realized)+market-cost)/100:null};
  }
  function chartData(symbol) {
    const holding=summarize(state.entries).holdings.get(symbol);
    return {trades:sort(state.entries.filter(row=>row.symbol===symbol)),cost:holding?.costPrice??null};
  }
  function commissionRate() {
    try {
      const saved=JSON.parse(localStorage.getItem(feeSettingsKey)||'null')?.commissionRate;
      return Number.isFinite(saved)&&saved>=0&&saved<=100?saved:defaultCommissionRate;
    } catch { return defaultCommissionRate; }
  }
  function commissionForAmount(amount,rate=commissionRate()) {
    if(!Number.isFinite(amount)||amount<0||!Number.isFinite(rate)||rate<0||rate>100)return null;
    return Math.round(amount*rate/100+Number.EPSILON)/100;
  }
  function saveCommissionRate(rate) {
    let settings={};
    try{settings=JSON.parse(localStorage.getItem(feeSettingsKey)||'{}');}catch{/* Use the account default. */}
    savePersonal(feeSettingsKey,{...settings,commissionRate:rate});
  }
  function estimateFees(row,rate=commissionRate()) {
    const amount=amountCents(row.price,row.shares)/100;
    const commission=commissionForAmount(amount,rate);
    const stock=/^(?:sh(?:60[0135]|68[89])|sz(?:00[0-3]|30[01]))\d{3}$/.test(row.symbol);
    const date=String(row.time??Live.clock()).slice(0,10);
    if(commission===null||!Number.isFinite(amount)||amount<0||stock&&date<'2022-04-29')return null;
    const stampDuty=stock&&row.side==='sell'?Math.round(amount*(date>='2023-08-28'?0.0005:0.001)*100+1e-9)/100:0;
    // 华鑫公示佣金包含深圳过户费，沪市 A 股的过户费在佣金外收取。
    const transferFee=stock&&row.symbol.startsWith('sh')?Math.round(amount*0.00001*100+1e-9)/100:0;
    return {commission,stampDuty,transferFee,otherFee:0,fee:(cents(commission)+cents(stampDuty)+cents(transferFee))/100};
  }
  function feeDetails(row) {
    const legacyEstimate=row.feeMode===undefined&&Number.isFinite(row.commission)&&Number.isFinite(row.commissionRate)&&row.otherFee===0&&cents(row.fee)===cents(row.commission);
    if(legacyEstimate) {
      const estimate=estimateFees(row,row.commissionRate);
      if(estimate)return {...estimate,commission:row.commission,fee:(cents(row.commission)+cents(estimate.stampDuty)+cents(estimate.transferFee))/100,estimated:true,adjusted:true};
    }
    return {commission:row.commission??0,stampDuty:row.stampDuty??0,transferFee:row.transferFee??0,otherFee:row.otherFee??0,fee:row.fee,estimated:row.feeMode==='huaxin',adjusted:false};
  }
  function exitPrice(stock,date,rate,digits) {
    const basis=cents(stock.cost);
    if(!Number.isSafeInteger(basis)||basis<=0)return null;
    const scale=10**digits;
    const row={symbol:stock.symbol,shares:stock.shares,side:'sell',time:date,price:0};
    let grossNeeded=basis;
    let ticks=0;
    while(Number.isSafeInteger(grossNeeded)) {
      // 成交额四舍五入到分，因此从目标金额减半分后向上取到最小报价单位。
      ticks=Math.max(ticks+1,Math.ceil((grossNeeded-.5)*scale/(100*stock.shares)));
      if(!Number.isSafeInteger(ticks))return null;
      row.price=ticks/scale;
      const gross=amountCents(row.price,stock.shares);
      const fees=estimateFees(row,rate);
      if(!fees||!Number.isSafeInteger(gross))return null;
      grossNeeded=basis+cents(fees.fee);
      if(gross>=grossNeeded)return row.price;
    }
    return null;
  }
  function recoveryMarkup(stock,date,rate) {
    if(stock.cost<=0)return '<strong>0.00%</strong><small class="value-sub">已回本</small>';
    const digits=/^(sh5|sz1)/.test(stock.symbol)?3:2;
    const target=exitPrice(stock,date,rate,digits);
    if(target===null)return '—';
    const move=stock.price>0?Math.max(0,(target-stock.price)/stock.price*100):null;
    const label=move===null?'—':move===0?'0.00%':move<.01?'<0.01%':Live.change(move);
    return `<strong>${e(label)}</strong><small class="value-sub">${move===0?'已回本 · ':''}回本价 ${Live.fmt(target,digits)} 元</small>`;
  }
  function holdingDaysMarkup(stock,date) {
    const started=stock.cycle.trades[0]?.time.slice(0,10);
    const days=(Date.parse(date)-Date.parse(started))/86400000+1;
    return days>=1?`${int(days)} 天<small class="value-sub">${e(started)} 起</small>`:'—';
  }
  function openTrade(options={}) {
    const record=options.record;
    const side=record?.side??options.side??'buy';
    const symbol=record?.symbol??options.symbol??'';
    const name=record?.name??options.name??'';
    const price=record?.price??options.price??'';
    const current=Live.clock().slice(0,16).replace(' ','T');
    const digits=(record||/^(sh5|sz1)/.test(symbol))?3:2;
    const fees=record?feeDetails(record):null;
    const feeMode=record?(fees.estimated?'huaxin':'actual'):'huaxin';
    const rate=record?(record.commissionRate??0):commissionRate();
    const otherFee=record?.otherFee??0;
    const feeHint='账户佣金沿用万 1.3 免五，可逐笔修改。华鑫估算按成交日计算印花税与沪市过户费，深市过户费已含佣金。交割单实际总费用可直接填写。每笔录入应对应一笔委托的合并成交，以核对最终结算。';
    const form=`<form id="portfolio-trade-form" data-trade-id="${e(record?.id??'')}"><div class="fields"><label class="field">证券代码<input name="symbol" value="${e(symbol?symbol.slice(2):'')}" required placeholder="六位代码"></label><label class="field">名称<input name="name" value="${e(name)}" placeholder="可留空，自动取行情名称"></label><label class="field">方向<select name="side"><option value="buy" ${side==='buy'?'selected':''}>买入</option><option value="sell" ${side==='sell'?'selected':''}>卖出</option></select></label><label class="field">成交时间（北京时间）<input type="datetime-local" name="time" value="${e(record?.time??current)}" max="${current}" required></label><label class="field">成交价（元）<input name="price" type="number" min="0.001" step="0.001" value="${e(typeof price==='number'?price.toFixed(digits):price)}" required></label><label class="field">数量（手）<input name="lots" type="number" min="0.01" max="1000000" step="0.01" value="${record?record.shares/100:1}" required></label><label class="field">费用计算<select name="feeMode"><option value="huaxin" ${feeMode==='huaxin'?'selected':''}>华鑫公示估算</option><option value="actual" ${feeMode==='actual'?'selected':''}>交割单实际费用</option></select></label><label class="field">佣金费率（万分之）<input name="commissionRate" type="number" min="0" max="100" step="0.1" value="${rate}" required></label><label class="field" data-auto-fee>额外费用（元）<input name="otherFee" type="number" min="0" step="0.01" value="${otherFee}"></label><label class="field" data-actual-fee>交割单总费用（元）<input name="actualFee" type="number" min="0" step="0.01" value="${fees?.fee??0}"></label><label class="field" data-actual-fee>其中佣金（元）<input name="actualCommission" type="number" min="0" step="0.01" value="${fees?.commission??0}"></label></div><p id="portfolio-fill-total" aria-live="polite"></p><p class="chart-tip fee-hint">${e(feeHint)}</p><p class="form-error" id="portfolio-form-error" role="status"></p><div class="form-footer">${record?`<button class="button button-white" type="button" data-portfolio-remove="${e(record.id)}">删除记录</button>`:''}<button class="button button-primary" type="submit">${icon('check')}保存到成交复盘</button></div></form>`;
    showDialog(record?'编辑成交记录':'手工记一笔成交','五档价格只作预填，可按实际成交修改。佣金及费用会计入买入成本、卖出净额和盈亏。',form);
    updateTradeTotal();
  }
  function updateTradeTotal() {
    const form=document.querySelector('#portfolio-trade-form');if(!form)return;
    const values=new FormData(form),row=tradeValues(values);
    const actual=row.feeMode==='actual';
    for(const label of form.querySelectorAll('[data-auto-fee]'))label.hidden=actual;
    for(const label of form.querySelectorAll('[data-actual-fee]'))label.hidden=!actual;
    form.elements.commissionRate.closest('label').hidden=actual;
    const net=cashCents(row)/100;
    const cash=row.price>0&&row.shares>0&&Number.isFinite(row.fee)&&row.fee>=0?`佣金 ${money(row.commission)}${actual?' · 交割单实际费用':` · 印花税 ${money(row.stampDuty)} · 另收过户费 ${money(row.transferFee)} · 额外费用 ${money(row.otherFee)}`} · 总费用 ${money(row.fee)} · ${row.side==='sell'?'预计到账':'预计支出'} ${money(net)} · ${int(row.shares)} 股`:'请核对成交信息。2022 年 4 月 29 日以前的成交请填写交割单实际费用。';
    document.querySelector('#portfolio-fill-total').textContent=cash;
  }
  function tradeValues(form) {
    const row={symbol:Live.symbol(String(form.get('symbol')??'').normalize('NFKC').trim()),price:Number(form.get('price')),shares:Math.round(Number(form.get('lots'))*100),side:form.get('side'),time:String(form.get('time')||''),commissionRate:Number(form.get('commissionRate')),feeMode:form.get('feeMode')};
    if(row.feeMode==='actual')return {...row,commission:Number(form.get('actualCommission')),otherFee:0,fee:Number(form.get('actualFee'))};
    const detail=estimateFees(row,row.commissionRate),otherFee=Number(form.get('otherFee'));
    return {...row,...detail,otherFee,fee:detail&&(Number.isFinite(otherFee)&&otherFee>=0)?(cents(detail.fee)+cents(otherFee))/100:NaN};
  }
  function costDetails(symbol) {
    const stock=summarize(state.entries).holdings.get(symbol);
    if(!stock?.shares)return;
    const {buys,sales,trades}=stock.cycle;
    const days=new Map();
    for(const trade of trades) {
      const date=trade.time.slice(0,10);
      if(!days.has(date))days.set(date,{shares:0,net:0,trades:[]});
      const day=days.get(date);
      const buy=trade.side==='buy';
      const cash=cashCents(trade);
      day.shares+=buy?trade.shares:-trade.shares;
      day.net+=buy?-cash:cash;
      const fees=feeDetails(trade);
      day.trades.push(`<div><span>${e(trade.time.slice(11))} ${buy?'买入':'卖出'} ${int(trade.shares)} 股 × ${Live.fmt(trade.price,3)}<small class="value-sub">${fees.estimated?'华鑫估算':'已录实际'}费用 ${money(fees.fee)} · 佣金 ${money(fees.commission)}${fees.estimated?` · 印花税 ${money(fees.stampDuty)} · 另收过户费 ${money(fees.transferFee)}`:''}</small></span><b class="num">${buy?'−':'+'}${money(cash/100)}</b></div>`);
    }
    const ledger=[...days].reverse().map(([date,day])=>{
      const summary=day.shares===0?`做 T 净收益 ${gains(day.net/100)}`:'';
      return `<section class="detail-table"><div><b>${e(date)}</b><strong>${summary}</strong></div>${day.trades.join('')}</section>`;
    }).join('');
    showDialog(`${e(stock.name)} · 持仓成本明细`,'本轮买入含费用，卖出按净到账计算。当日卖清再买回，盈亏继续计入成本。',`
      <div class="detail-callout">每股摊薄成本 <strong class="num">${Live.fmt(stock.costPrice,4)} 元</strong></div>
      <div class="detail-table">
        <div><span>买入总支出</span><b class="num">${money(buys/100)}</b></div>
        <div><span>减去卖出净到账</span><b class="num">${money(sales/100)}</b></div>
        <div><span>剩余成本 ÷ 持股数量</span><b class="num">${money(stock.cost)} ÷ ${int(stock.shares)} 股</b></div>
      </div>
      <p>本轮成交按日列出。买卖股数相等时，显示当天扣费后的做 T 净收益。</p>${ledger}`);
  }
  function positions(mark) {
    if(!mark.positions.length)return empty('还没有持仓','从个股五档点价格记账，或录入一笔实际成交。');
    const date=Live.clock().slice(0,10),rate=commissionRate();
    return `<div class="table-wrap"><table class="table portfolio-table portfolio-positions" aria-label="持仓明细">
      <thead><tr><th>股票</th><th class="align-right">最新价</th><th class="align-right">涨跌幅</th><th class="align-right">数量</th><th class="align-right">摊薄成本价 / 成本</th><th class="align-right">回本涨幅</th><th class="align-right">持股天数</th><th class="align-right">持仓市值</th><th class="align-right">持仓盈亏</th><th class="align-right">历史已结算</th><th>记账</th></tr></thead>
      <tbody>${mark.positions.map(stock=>`<tr data-position-symbol="${e(stock.symbol)}">
        <td><button class="ticker" data-symbol="${e(stock.symbol)}"><strong>${e(stock.name)}</strong><small class="mono">${e(stock.symbol.slice(2))}</small></button></td>
        ${Live.cells(stock.symbol)}
        <td class="align-right num">${Live.fmt(stock.shares/100)} 手<small class="value-sub">${int(stock.shares)} 股</small></td>
        <td class="align-right num"><button class="button-text num" data-portfolio-cost="${e(stock.symbol)}" aria-label="查看${e(stock.name)}持仓成本明细">${Live.fmt(stock.costPrice,4)} ${icon('info')}</button><small class="value-sub">${money(stock.cost)}</small></td>
        <td class="align-right num" data-position-recovery>${recoveryMarkup(stock,date,rate)}</td>
        <td class="align-right num" data-position-days>${holdingDaysMarkup(stock,date)}</td>
        <td class="align-right num" data-position-value>${money(stock.value)}</td>
        <td class="align-right num" data-position-profit>${gains(stock.unrealized)}</td>
        <td class="align-right num">${gains(stock.realized)}</td>
        <td><button class="button-text" data-portfolio-sell="${e(stock.symbol)}">记卖出</button>　<button class="button-text" data-portfolio-archive="${e(stock.symbol)}">移出持仓</button></td>
      </tr>`).join('')}</tbody></table></div>`;
  }
  function historyTable() {
    const filtered=state.entries.filter(row=>matchesScope(row.symbol));
    if(!filtered.length)return empty('暂无成交记录','当前股票范围内的买入和卖出会显示在这里。');
    return `<div class="table-wrap"><table class="table portfolio-table" aria-label="成交记录"><thead><tr><th>成交时间</th><th>股票</th><th>方向</th><th class="align-right">成交价</th><th class="align-right">数量</th><th class="align-right">佣金 / 总费用</th><th class="align-right">净支出 / 到账</th><th>操作</th></tr></thead><tbody>${sort(filtered).reverse().map(row=>{
      const fees=feeDetails(row);
      return `<tr><td class="num">${e(row.time.replace('T',' '))}</td><td><button class="ticker" data-symbol="${e(row.symbol)}"><strong>${e(row.name)}</strong><small class="mono">${row.symbol.slice(2)}</small></button></td><td class="${row.side==='buy'?'pos':'neg'}">${row.side==='buy'?'买入':'卖出'}</td><td class="align-right num">${Live.fmt(row.price,3)}</td><td class="align-right num">${Live.fmt(row.shares/100)} 手</td><td class="align-right num">${money(fees.commission)}<small class="value-sub">总费用 ${money(fees.fee)} · ${fees.estimated?'华鑫估算':'已录实际'}</small>${fees.estimated?`<small class="value-sub">印花税 ${money(fees.stampDuty)} · 另收过户费 ${money(fees.transferFee)}</small>`:''}</td><td class="align-right num">${money(cashCents(row)/100)}</td><td><button class="button-text" data-portfolio-edit="${e(row.id)}">编辑</button></td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  function profitPanel() {
    const timeline=state.historyKey===JSON.stringify([state.entries,state.archives,data.mainBoardOnly])?state.history:[];
    return `${headerCard('我的盈亏 K 线','按每天开盘与收盘两次估值绘制，费用计入成本。高低值表示两次估值的范围。',button('更新盈亏图','swap','data-profit-reload'))}${timeline.length?`<div class="chart-readout mono" id="profit-readout"></div><canvas id="profit-chart" aria-label="持仓盈亏K线"></canvas><p class="chart-tip">单位 元 · 已结算盈亏 + 持仓盈亏 · 仅显示有可核验估值的日期</p>`:empty(state.loading?'正在读取历史价格':'暂无可绘制的盈亏记录',state.entries.length?'行情返回后按已有成交日期估值。':'先保存一笔真实成交记录。')}`;
  }
  function page() {
    const book=summarize(state.entries.filter(row=>matchesScope(row.symbol)));
    const mark=valuation(book,code=>Live.get(code)?.price);
    return `${title('成交复盘','管理买入和卖出记录，按最新可用报价追踪持仓。',button('记一笔成交','plus','data-portfolio-new','primary'))}
      <div class="portfolio-kpis" data-holding-symbols="${e(mark.positions.map(stock=>stock.symbol).join(','))}">
        ${kpi('累计买入含费',money(book.spent),'买入成交额与费用','wallet')}
        ${kpi('持仓成本',money(mark.cost),`${mark.positions.length} 只在持 · 已摊入做 T 盈亏`,'chart')}
        ${kpi('持仓市值',money(mark.market),`行情覆盖 ${mark.priced} / ${mark.positions.length} 只`,'pulse')}
        ${kpi('已结算盈亏',gains(book.realized),'已结束的持仓周期','check')}
        ${kpi('持仓盈亏',gains(mark.unrealized),'持仓市值 − 摊薄成本','chart')}
        ${kpi('累计盈亏',gains(mark.total),'已结算 + 持仓盈亏','flag')}
        ${kpi('累计佣金',money(book.commissions),'已计入每笔成交费用','wallet')}
      </div>
      <p class="chart-tip">费用采用华鑫公示估算，账户佣金沿用自定义费率。持仓显示本轮现金流摊薄成本，逐笔交割单费用可在「实际成交 → 编辑」中填写。${state.entries.some(row=>feeDetails(row).adjusted)?'历史仅含佣金的自动记录已补估税费，原录费用在编辑保存前保留。':''}</p>
      <div class="segments portfolio-tabs"><button class="segment ${state.tab==='positions'?'active':''}" data-portfolio-tab="positions">我的持仓</button><button class="segment ${state.tab==='trades'?'active':''}" data-portfolio-tab="trades">实际成交</button><button class="segment ${state.tab==='profit'?'active':''}" data-portfolio-tab="profit">我的盈亏 K 线</button></div>
      <section class="card portfolio-content">${state.tab==='positions'?headerCard('持仓明细','回本涨幅按现价和预计卖出费用计算。持股按本轮首笔买入起算自然日，买入当天为第 1 天。同日做 T 延续原持仓周期。')+positions(mark):state.tab==='trades'?headerCard('成交明细',`共 ${state.entries.filter(row=>matchesScope(row.symbol)).length} 笔`)+historyTable():profitPanel()}</section>`;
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
    if(view!=='review')return;
    const book=summarize(state.entries.filter(row=>matchesScope(row.symbol)));const mark=valuation(book,code=>Live.get(code)?.price);
    const header=document.querySelector('.portfolio-kpis');
    if(!header)return;
    const blocks=header.querySelectorAll('strong');
    if(blocks.length>=6) {
      blocks[2].innerHTML=money(mark.market);
      header.querySelectorAll('.kpi small')[2].textContent=`行情覆盖 ${mark.priced} / ${mark.positions.length} 只`;
      blocks[4].innerHTML=gains(mark.unrealized);blocks[5].innerHTML=gains(mark.total);
    }
    if(state.tab!=='positions')return;
    const positionsBySymbol=new Map(mark.positions.map(stock=>[stock.symbol,stock]));
    const date=Live.clock().slice(0,10),rate=commissionRate();
    for(const row of document.querySelectorAll('[data-position-symbol]')) {
      const stock=positionsBySymbol.get(row.dataset.positionSymbol);
      if(!stock)continue;
      row.querySelector('[data-position-recovery]').innerHTML=recoveryMarkup(stock,date,rate);
      row.querySelector('[data-position-days]').innerHTML=holdingDaysMarkup(stock,date);
      row.querySelector('[data-position-value]').textContent=money(stock.value);
      row.querySelector('[data-position-profit]').innerHTML=gains(stock.unrealized);
    }
  }
  document.addEventListener('input',event=>{if(event.target.closest('#portfolio-trade-form'))updateTradeTotal();});
  document.addEventListener('change',event=>{if(event.target.closest('#portfolio-trade-form'))updateTradeTotal();});
  document.addEventListener('submit',event=>{
    if(event.target.id!=='portfolio-trade-form')return;
    event.preventDefault();
    const form=new FormData(event.target),values=tradeValues(form);
    const {symbol,price,shares,commissionRate:rate,fee,commission,otherFee,side,time,feeMode}=values;
    const invalid=!security.test(symbol)||!Number.isFinite(price)||!(price>0)||!Number.isSafeInteger(shares)||!(shares>0)||!Number.isSafeInteger(amountCents(price,shares))||!Number.isFinite(rate)||rate<0||rate>100||!Number.isSafeInteger(cents(fee))||fee<0||!Number.isFinite(commission)||commission<0||commission>fee||!Number.isFinite(otherFee)||otherFee<0||!['buy','sell'].includes(side)||!['huaxin','actual'].includes(feeMode)||time.length!==16||!Number.isFinite(Date.parse(time))||time>Live.clock().slice(0,16).replace(' ','T');
    const error=document.querySelector('#portfolio-form-error');
    if(invalid){error.textContent='请核对证券代码、价格、数量、费用及成交时间。其中佣金应小于或等于交割单总费用。早于 2022 年 4 月 29 日的成交请填写实际费用。';return;}
    if(side==='sell'&&cents(fee)>amountCents(price,shares)){error.textContent='卖出费用不能超过该笔成交金额。';return;}
    const record=state.entries.find(row=>row.id===event.target.dataset.tradeId);
    const name=String(form.get('name')||'').trim()||Live.get(symbol)?.name||symbol.slice(2);
    if(!matchesScope(symbol)&&!record){error.textContent='当前仅看主板，请切换股票范围后再记录这笔成交。';return;}
    const row={...values,id:record?.id??recordId(),created:record?.created??Date.now(),name};
    const next=[...state.entries.filter(item=>item.id!==row.id),row];
    try{summarize(next);write(next);}catch(failure){error.textContent=failure.message||'浏览器无法保存成交记录。';return;}
    let settingsSaved=true;
    if(feeMode==='huaxin')try{saveCommissionRate(rate);}catch{settingsSaved=false;}
    dialog.close();state.tab='positions';navigate('review');notify(settingsSaved?'成交已记入本机复盘':'成交已保存，默认佣金费率保存失败。');
  });
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button||button.disabled)return;
    const {portfolioTab,portfolioCost,portfolioSell,portfolioEdit,portfolioRemove,portfolioArchive,recordQuote}=button.dataset;
    if(portfolioCost)costDetails(portfolioCost);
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
  return {page,mount,revalue,summarize,valuation,chartData,commissionRate,commissionForAmount,saveCommissionRate,estimateFees,exitPrice,feeDetails,reload};
})();

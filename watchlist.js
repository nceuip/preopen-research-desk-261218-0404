const Watchlist=(()=>{
  const histories=new Map(), pending=new Set();
  const size=12;
  let pageNumber=0;
  function visible() {
    return Object.values(data.saved.real).filter(stock=>matchesScope(stock.code))
      .sort((a,b)=>(b.addedAt??'').localeCompare(a.addedAt??''));
  }
  function page() {
    const rows=visible(), total=Object.keys(data.saved.real).length;
    const pages=Math.max(1,Math.ceil(rows.length/size));
    pageNumber=Math.min(pageNumber,pages-1);
    const listing=rows.length?`<div class="table-wrap"><table class="table favorites-table" aria-label="自选股票"><thead><tr><th>股票</th><th>所属板块</th><th>加入时间</th><th class="align-right">最新价</th><th class="align-right">涨跌幅</th><th class="align-right">加入以来</th><th>近 20 日 K 线</th><th>操作</th></tr></thead><tbody>${rows.slice(pageNumber*size,(pageNumber+1)*size).map(stock=>{
      const symbol=Live.symbol(stock.code);
      const fallback=stock.theme||'待更新';
      return `<tr><td><button class="ticker" data-symbol="${e(symbol)}"><strong>${e(stock.name)}</strong><small class="mono">${e(stock.code)}</small></button></td><td><span data-context-board="${e(symbol)}" data-board-fallback="${e(fallback)}">${e(Live.board(symbol,fallback).name)}</span></td><td class="num" title="${e(stock.addedAt||'旧记录未保存加入时间')}">${e(stock.addedAt?.slice(0,10)??'—')}</td>${Live.cells(symbol)}<td class="align-right num" data-favorite-return="${e(symbol)}" title="${stock.addedPrice>0?`加入时 ${Live.fmt(stock.addedPrice)} 元（未复权）`:'暂无加入时的有效报价'}">—</td><td><canvas class="favorite-mini" data-favorite-chart="${e(symbol)}" width="208" height="72" aria-label="近 20 日 K 线"></canvas><small data-favorite-status="${e(symbol)}"></small></td><td><button class="button button-white" data-terminal="remove-real-favorite" data-code="${e(stock.code)}">移除</button></td></tr>`;
    }).join('')}</tbody></table></div><div class="table-foot"><span>显示 ${rows.length} / ${total} 只</span>${pager(pageNumber,pages,'watchlist-page')}</div>`:empty(total?'当前范围没有自选股':'暂无自选股',total?'切换顶部主板筛选可查看其他自选。':'在个股详情中点击加入自选。');
    return `${title('我的自选','对照加入时的价格和当前行情。')}<section class="card">${headerCard('行情自选',`已保存 ${total} 只`)}${listing}</section>`;
  }
  function paint() {
    if(view!=='watchlist')return;
    for(const node of document.querySelectorAll('[data-favorite-return]')) {
      const symbol=node.dataset.favoriteReturn;
      const entry=data.saved.real[symbol.slice(2)];
      const price=Live.get(symbol)?.price;
      const change=entry?.addedPrice>0&&price>0?100*(price/entry.addedPrice-1):null;
      node.textContent=Live.change(change);
      node.classList.toggle('pos',change>0);
      node.classList.toggle('neg',change<0);
    }
  }
  function draw(canvas,bars) {
    if(!bars?.length)return;
    const ctx=canvas.getContext('2d');
    const low=Math.min(...bars.map(bar=>bar.low)), high=Math.max(...bars.map(bar=>bar.high));
    const y=value=>64-(value-low)*56/(high-low||1);
    const spacing=(canvas.width-8)/bars.length;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    bars.forEach((bar,i)=>{
      const x=4+(i+.5)*spacing;
      ctx.fillStyle=bar.close>=bar.open?'#bd444a':'#258367';
      ctx.fillRect(x-1,y(bar.high),2,Math.max(1,y(bar.low)-y(bar.high)));
      ctx.fillRect(x-spacing*.3,Math.min(y(bar.open),y(bar.close)),spacing*.6,Math.max(2,Math.abs(y(bar.close)-y(bar.open))));
    });
  }
  function drawVisible() {
    for(const canvas of document.querySelectorAll('[data-favorite-chart]')) {
      const symbol=canvas.dataset.favoriteChart;
      const history=histories.get(symbol);
      const caption=canvas.nextElementSibling;
      caption.textContent=history?.bars?.length?'':history?'暂缺历史':Live.connected?'读取中':'';
      draw(canvas,history?.bars);
    }
  }
  function mount() {
    paint();
    drawVisible();
    if(!Live.connected)return;
    const symbols=[...document.querySelectorAll('[data-favorite-chart]')].map(node=>node.dataset.favoriteChart);
    for(const symbol of symbols) {
      if(pending.has(symbol)||Date.now()-(histories.get(symbol)?.at??0)<120_000)continue;
      pending.add(symbol);
      void Live.api('bars',{symbol,period:'day'})
        .then(payload=>histories.set(symbol,{bars:payload.bars.slice(-20),at:Date.now()}))
        .catch(()=>{if(!histories.has(symbol))histories.set(symbol,{at:Date.now()});})
        .finally(()=>{pending.delete(symbol);if(view==='watchlist')drawVisible();});
    }
  }
  document.addEventListener('click',event=>{
    const control=event.target.closest('[data-action="watchlist-page"]');
    if(control&&view==='watchlist'){pageNumber=Math.max(0,pageNumber+Number(control.dataset.delta));render();}
  });
  return {page,mount,paint};
})();

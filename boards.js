const Boards=(()=>{
  const state={kind:'concept',query:'',cardPage:0,memberPage:0,item:null,members:null,bars:null,loading:false,error:'',chartError:'',stamp:0,sequence:0,studies:new Map(),sort:'percent'};
  const numbers = value=>Number.isFinite(value)?Live.fmt(value,2):'—';
  const dataSource=()=>Live.state.sectors;
  const cardSource=()=>{
    const search=state.query.toLowerCase().trim();
    return (dataSource()?.[state.kind]??[]).filter(row=>!search||`${row.name} ${row.code}`.toLowerCase().includes(search));
  };
  function cardGrid() {
    const rows=cardSource();
    const max=Math.max(1,Math.ceil(rows.length/12));
    state.cardPage=Math.min(state.cardPage,max-1);
    if(!rows.length)return `<section class="card">${empty('暂无匹配板块',dataSource()?'可切换行业、概念或搜索关键词。':'等待板块行情自动更新。')}</section>`;
    return `<div class="board-cards">${rows.slice(state.cardPage*12,state.cardPage*12+12).map(item=>{
      const tone=Live.direction(item.percent);
      const breadth=item.up!==null&&item.up!==undefined&&item.up+item.down>0?item.up/(item.up+item.down)*100:null;
      return `<button class="card market-board-card ${tone}" data-board-open="${e(item.code)}"><span class="board-card-head"><strong>${e(item.name)}</strong><span>${icon('chevron')}</span></span><b class="num">${Live.change(item.percent)}</b><span class="board-card-meta">${item.leader?`领涨 ${e(item.leader)} ${Live.change(item.leaderPercent)}`:'查看成分股'}</span>${breadth!==null?`<span class="board-breadth"><i style="width:${breadth}%"></i></span>`:''}</button>`;
    }).join('')}</div><div class="table-foot board-page"><span>共 ${rows.length} 个${state.kind==='concept'?'概念':'行业'}</span>${pager(state.cardPage,max,'board-card-page')}</div>`;
  }
  function list() {
    const source=dataSource();
    const chosen=source?.sourceMap?.[state.kind];
    return `${title('热点题材','按板块涨幅观察资金关注方向。点击板块看 K 线、龙头观察和成分股。')}
      <div class="board-controls"><div class="segments"><button class="segment ${state.kind==='concept'?'active':''}" data-board-kind="concept">概念题材</button><button class="segment ${state.kind==='industry'?'active':''}" data-board-kind="industry">行业板块</button></div><label class="searchbox wide-search">${icon('search')}<input id="board-query" placeholder="搜索板块" value="${e(state.query)}"></label><small>${chosen?`${e(chosen)} · ${Live.fmt(source[state.kind].length,0)} 个板块`:'等待公开行情'}</small></div><div id="board-grid">${cardGrid()}</div>`;
  }
  function memberRows() {
    const rows=(state.members?.members??[]).filter(row=>matchesScope(row.symbol));
    return [...rows].sort((a,b)=>{
      if(state.sort==='amount')return (Live.get(b.symbol)?.amount??b.amount??0)-(Live.get(a.symbol)?.amount??a.amount??0);
      return (Live.get(b.symbol)?.percent??b.percent??-99)-(Live.get(a.symbol)?.percent??a.percent??-99);
    });
  }
  function memberTable() {
    const rows=memberRows();
    const max=Math.max(1,Math.ceil(rows.length/12));
    state.memberPage=Math.min(state.memberPage,max-1);
    if(!rows.length)return empty(state.error?'成分股暂不可用':state.members?'当前范围没有成分股':'读取成分股',e(state.error||(state.members?'可切换顶部的主板筛选。':'等待板块数据源。')));
    const lead=[...rows].sort((a,b)=>(Live.get(b.symbol)?.percent??b.percent??-Infinity)-(Live.get(a.symbol)?.percent??a.percent??-Infinity))[0];
    const leaderCode=data.mainBoardOnly?lead?.code:state.item.leaderCode;
    const current=rows.slice(state.memberPage*12,state.memberPage*12+12);
    return `<div class="table-wrap"><table class="table board-members" aria-label="板块成分股"><thead><tr><th>股票</th><th class="align-right">最新价</th><th class="align-right">涨跌幅</th><th>龙头与技术信号</th></tr></thead><tbody>${current.map(row=>{
      const q=Live.get(row.symbol);
      const leader=row.code===leaderCode;
      const tags=[...(leader?['龙头观察 · 板块领涨']:[]),...(q?.upper>0&&q.price>=q.upper-0.005?['触及涨停']:[]),...(state.studies.get(row.symbol)??[])];
      return `<tr><td><button class="ticker" data-symbol="${e(row.symbol)}"><strong>${e(row.name)}</strong><small class="mono">${e(row.code)}</small></button></td>${Live.cells(row.symbol)}<td class="board-tags">${tags.length?tags.map(text=>`<span class="tag ${text.startsWith('龙头')?'priority':'pending'}">${e(text)}</span>`).join(''):'<small>—</small>'}</td></tr>`;
    }).join('')}</tbody></table></div><div class="table-foot"><span>显示 ${rows.length} / ${state.members.total} 只</span>${pager(state.memberPage,max,'board-member-page')}</div>`;
  }
  function detail() {
    const item=state.item;
    if(!item)return list();
    const history=state.bars;
    const settled=history?.bars?.length?Terminal.closedBars(history.bars,'day',history.source):[];
    const levels=Terminal.levelsPanel(settled,settled.length?Technical.analyze(settled):null,history?.bars.at(-1)?.close,2,'板块日 K','点');
    const note=history?.sample?` · ${history.sample} 只今日成分等权 · 每根显示开收区间`:'';
    return `<button class="button-text board-return" data-board-return>${icon('left')}返回热点题材</button>${title(e(item.name),`${e(item.code)} · ${state.kind==='concept'?'概念题材':'行业板块'} · ${Live.change(item.percent)}`,button('更新板块','swap','data-board-refresh'))}
      <div class="board-workspace"><section class="card chart-card">${headerCard('板块日 K',history?`${e(history.source)}${note}${history.stale?' · 缓存':''}`:'读取实际板块走势')}
      ${history?.bars?.length?`<div class="chart-readout mono" id="board-readout"></div><div class="chart-surface"><canvas id="board-chart" aria-label="板块日K图"></canvas><div class="chart-hover" hidden></div></div><p class="chart-tip">滚轮缩放 · 拖动查看历史</p>`:empty(state.chartError?'暂未取得板块历史':'正在载入板块 K 线',e(state.chartError||'正在同步板块指数和成分报价。'),state.chartError?button('重试','swap','data-board-refresh'):'')}</section>
      <div class="side-stack">${levels}<section class="card">${headerCard('板块成分股',`${state.members?.source??'等待成分'} · 日 K 信号用收完的 K 线确认。`)}<div class="segments board-sort"><button class="segment ${state.sort==='percent'?'active':''}" data-board-sort="percent">涨幅</button><button class="segment ${state.sort==='amount'?'active':''}" data-board-sort="amount">成交额</button></div><div id="board-member-list">${memberTable()}</div></section></div></div>`;
  }
  function syncCards() {
    if(view!=='themes')return;
    const node=document.querySelector('#board-grid');if(node)node.innerHTML=cardGrid();
    const panel=document.querySelector('.board-controls small');
    if(panel){const source=dataSource();panel.textContent=source?.sourceMap?.[state.kind]?`${source.sourceMap[state.kind]} · ${source[state.kind].length} 个板块`:'等待公开行情';}
  }
  function syncMembers(){const target=document.querySelector('#board-member-list');if(target){target.innerHTML=memberTable();Live.queue();}}
  let queuedSignals=false;
  async function refreshSignals() {
    if(state.loading||queuedSignals||view!=='board')return;
    const symbols=memberRows().slice(state.memberPage*12,state.memberPage*12+12).filter(row=>!state.studies.has(row.symbol));
    if(!symbols.length)return;
    queuedSignals=true;
    const id=state.sequence;
    let position=0;
    await Promise.all(Array.from({length:4},async()=>{
      while(position<symbols.length&&id===state.sequence&&view==='board') {
        const row=symbols[position++];
        try {
          const history=await Live.api('bars',{symbol:row.symbol,period:'day'});
          if(id!==state.sequence)continue;
          const bars=Terminal.closedBars(history.bars,'day',history.source);
          const study=Technical.analyze(bars);
          state.studies.set(row.symbol,study.active.slice(0,3));
        } catch{if(id===state.sequence)state.studies.set(row.symbol,[]);}
      }
    }));
    queuedSignals=false;
    if(view==='board'){syncMembers();if(id!==state.sequence)void refreshSignals();}
  }
  async function load(force=false) {
    if(!state.item||state.loading||(!force&&Date.now()-state.stamp<90000))return;
    state.loading=true;state.stamp=Date.now();
    const id=state.sequence;
    const params={code:state.item.code,name:state.item.name};
    const member=Live.api('board',params).then(value=>{
      if(id!==state.sequence)return;
      state.members=value;
      state.error='';
      if(view==='board')syncMembers();
      return value;
    }).catch(error=>{if(id===state.sequence)state.error=error.message;});
    async function loadChart(){
      if(params.code.startsWith('BK')||sampleSite){
        try{return await Live.api('board',{...params,part:'bars'},15000);}
        catch{/* Use the verified member list to rebuild the series. */}
      }
      const response=await member;
      if(!response?.members?.length)throw Error('此板块缺少可用成分股。');
      try{return await DirectFeed.boardHistory(response.members);}
      catch{return Live.api('board',{...params,part:'bars'});}
    }
    const chart=loadChart().then(value=>{
      if(id===state.sequence){state.bars=value;state.chartError='';}
    }).catch(error=>{if(id===state.sequence)state.chartError=error.message;});
    await Promise.all([member,chart]);
    if(id===state.sequence){state.loading=false;if(view==='board'){render();void refreshSignals();}}
  }
  function mount() {
    const node=document.querySelector('#board-chart');
    if(view==='board'&&node&&state.bars?.bars?.length) {
      const data=state.bars.bars;
      PriceChart.mount(node,{bars:data,study:Technical.analyze(data),period:'day',overlay:'ma',indicators:[],turns:false,showGaps:state.bars.sample===null,readout:document.querySelector('#board-readout'),chartState:state.viewport});
    }
  }
  function open(row,kind=state.kind){
    if(!row)return;
    Object.assign(state,{kind,item:row,members:null,bars:null,loading:false,error:'',chartError:'',stamp:0,memberPage:0,sequence:state.sequence+1,studies:new Map(),viewport:{}});
    view='board';render();window.scrollTo(0,0);void load(true);
  }
  document.addEventListener('click',event=>{
    const target=event.target.closest('button');
    if(!target||target.disabled)return;
    if(target.dataset.boardKind){state.kind=target.dataset.boardKind;state.cardPage=0;render();}
    if(target.dataset.boardOpen) {
      open(cardSource().find(item=>item.code===target.dataset.boardOpen));
    }
    if(target.hasAttribute('data-board-return'))navigate('themes');
    if(target.hasAttribute('data-board-refresh'))void load(true);
    if(target.dataset.boardSort){state.sort=target.dataset.boardSort;state.memberPage=0;render();void refreshSignals();}
    if(target.dataset.action==='board-card-page'){state.cardPage=Math.max(0,state.cardPage+Number(target.dataset.delta));syncCards();}
    if(target.dataset.action==='board-member-page'){state.memberPage=Math.max(0,state.memberPage+Number(target.dataset.delta));syncMembers();void refreshSignals();}
  });
  document.addEventListener('input',event=>{if(event.target.id==='board-query'){state.query=event.target.value;state.cardPage=0;syncCards();}});
  return {list,detail,mount,load,syncCards,refreshSignals,open};
})();

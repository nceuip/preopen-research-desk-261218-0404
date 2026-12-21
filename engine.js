const Model = (() => {
  const presets = {
    exit: { name:'次日退出优先', score:75, watch:60, market:10, theme:10, volume:1.2, minGap:0.01, minAmount:0, maxStep:0.70, peers:5, samples:8, full:0.90, profit:0.50, lookback:60 },
    hot: { name:'热点强势', score:80, watch:65, market:10, theme:18, volume:1.5, minGap:0.02, minAmount:0, maxStep:0.75, peers:5, samples:8, full:0.90, profit:0.50, lookback:60 },
    volume: { name:'竞价放量', score:74, watch:59, market:10, theme:10, volume:2.5, minGap:0.01, minAmount:0, maxStep:0.70, peers:5, samples:8, full:0.90, profit:0.50, lookback:60 }
  };
  const stockColumns = ['股票代码','股票简称','主归属题材','昨收价','涨停价','竞价成交价','竞价额_万元','前5日竞价均额_万元','昨日成交额_万元','昨日状态','排除'];
  const historyColumns = ['买入日','次交易日','股票代码','主归属题材','买入状态','买入股数','买入总成本_元','次日状态','卖出股数','卖出净额_元'];
  const stockKeys = ['code','name','theme','prev','limit','price','amount','avg','dayAmount','prevStatus','excluded'];
  const historyKeys = ['entryDate','exitDate','code','theme','entry','bought','cost','exit','sold','net'];
  const entryStates = ['已成交','未成交','未委托'];
  const exitStates = ['全部成交','部分成交','未成交','全天停牌','未委托'];
  const day = (value) => {
    const stamp = /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? Date.parse(value+'T00:00:00Z') : NaN;
    return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10) === value ? stamp / 86400000 : NaN;
  };
  const number = (value) => value === undefined || value === null || String(value).trim() === '' ? null : Number(value);
  const cents = (value) => Math.round(value * 100);
  const rate = (n,d) => d ? n/d : null;
  const band = (value,high,mid,top=10,middle=5) => value >= high ? top : value >= mid ? middle : 0;
  const text = (x) => String(x ?? '').trim();

  function snapshotDate(date,time) {
    if (!Number.isFinite(day(date))) throw Error('请填写有效的交易日期。');
    const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time || '');
    if (!match) throw Error('请填写北京时间，格式为 HH:MM 或 HH:MM:SS。');
    const [,hh,mm,ss='00'] = match;
    if (+hh !== 9 || +mm < 25 || +mm >= 30 || +ss > 59) throw Error('数据齐备时间需在 09:25:00 至 09:29:59。');
    return `${hh}:${mm}:${ss}`;
  }

  function normalizeCode(value) {
    return text(value).toUpperCase().replace(/[.](SH|SZ)$/,'').replace(/^(SH|SZ)/,'').padStart(6,'0');
  }
  const realCode = /^(00[0-3]|30[01]|60[0135]|68[89])\d{3}$/;
  function normalizeStock(raw) {
    const code = normalizeCode(raw.code);
    if (!realCode.test(code)) throw Error('股票代码须为沪深 A 股六位代码。');
    const name = text(raw.name) || code;
    const theme = text(raw.theme);
    const prevStatus = text(raw.prevStatus) || '普通';
    const flag = text(raw.excluded).toLowerCase();
    if (!['','0','1','否','是','true','false'].includes(flag)) throw Error('排除字段请填写 0 或 1。');
    const excluded = ['1','是','true'].includes(flag) || /^(?:\*?ST|退市)/i.test(name);
    if (!theme && !excluded) throw Error('请填写一个盘前主归属题材。');
    if (!['涨停','跌停','普通','未知'].includes(prevStatus)) throw Error('昨日状态须为涨停、跌停、普通或未知。');
    const numeric = {};
    for (const key of ['prev','limit','price','amount','avg','dayAmount']) {
      const value = number(raw[key]);
      if (value !== null && (!Number.isFinite(value) || value < 0)) throw Error(`价格和金额须为非负数字。`);
      numeric[key] = value;
    }
    const { prev,limit,price } = numeric;
    if (!excluded && prev > 0 && limit > 0 && (cents(limit) <= cents(prev) || (price > 0 && cents(price) > cents(limit)))) {
      throw Error('涨停价须高于昨收，竞价成交价须在涨停价以内。');
    }
    return {code,name,theme,excluded,prevStatus,...numeric};
  }

  function normalizeHistory(raw) {
    const entryDate = text(raw.entryDate);
    const exitDate = text(raw.exitDate);
    const code = normalizeCode(raw.code);
    const theme = text(raw.theme);
    const entry = text(raw.entry);
    const exit = text(raw.exit);
    const bought = number(raw.bought);
    const cost = number(raw.cost);
    const sold = number(raw.sold);
    const net = number(raw.net);
    if (!Number.isFinite(day(entryDate)) || !realCode.test(code) || !theme) throw Error('需填写买入日、沪深股票代码及盘前题材。');
    if (!entryStates.includes(entry)) throw Error('买入状态须为已成交、未成交或未委托。');
    if (exit && !exitStates.includes(exit)) throw Error('次日状态与模板的选项不符。');
    if (exitDate && (!Number.isFinite(day(exitDate)) || day(exitDate) <= day(entryDate))) throw Error('次交易日应晚于买入日。');
    if (entry !== '已成交') {
      if (exit || [bought,cost,sold,net].some(x=>x !== null && x !== 0)) throw Error('未买入的记录请清空成交明细。');
    } else {
      if (!Number.isInteger(bought) || bought <= 0 || !Number.isFinite(cost) || cost <= 0) throw Error('已买入需填写有效股数和含费成本。');
      if (exit && !exitDate) throw Error('已填次日状态时请填写实际次交易日。');
      if (exit === '全部成交' || exit === '部分成交') {
        if (!Number.isInteger(sold) || sold <= 0 || !Number.isFinite(net) || net <= 0) throw Error('有卖出成交时需填写成交股数及净额。');
        if (exit === '全部成交' ? sold !== bought : sold >= bought) throw Error('卖出股数与次日成交状态不符。');
      } else if ([sold,net].some(x => x !== null && x !== 0)) throw Error('无卖出成交时请清空成交股数及净额。');
    }
    return {entryDate,exitDate,code,theme,entry,exit,bought,cost,sold,net};
  }

  function csvRecords(source,kind) {
    const matrix = [];
    const clean = source.replace(/^\uFEFF/,'');
    const header = clean.split(/\r?\n/,1)[0];
    const delimiter = header.includes('\t') ? '\t' : ',';
    let row=[], field='', quoted=false;
    for (let i=0;i<clean.length;i++) {
      const ch=clean[i];
      if (ch==='"') {
        if (quoted && clean[i+1]==='"') { field+='"'; i++; }
        else if (quoted || field==='') { quoted=!quoted; }
        else { throw Error('CSV 引号格式有误。'); }
      } else if (!quoted && ch===delimiter) {
        row.push(field); field='';
      } else if (!quoted && (ch==='\n' || ch==='\r')) {
        if (ch==='\r' && clean[i+1]==='\n') i++;
        row.push(field); matrix.push(row); row=[]; field='';
      } else { field+=ch; }
    }
    if (quoted) throw Error('CSV 有未闭合的引号。');
    if (row.length || field) matrix.push([...row,field]);
    const headings=matrix.shift()?.map(text) ?? [];
    const columns=kind==='stocks' ? stockColumns : historyColumns;
    const keys=kind==='stocks' ? stockKeys : historyKeys;
    const indices=columns.map((column,i)=>headings.indexOf(column)===-1 ? headings.indexOf(keys[i]) : headings.indexOf(column));
    const missing=columns.filter((_,i)=>indices[i]===-1 && !(kind==='stocks' && [1,10].includes(i)));
    if (missing.length) throw Error(`CSV 缺少列：${missing.join('、')}`);
    return matrix.filter(cells=>cells.some(x=>text(x)!=='')).map(cells=>Object.fromEntries(keys.map((key,j)=>[key,cells[indices[j]]??''])));
  }

  function validateRows(rows,kind) {
    if (!Array.isArray(rows) || !rows.length) throw Error('文件中没有可导入的数据。');
    if (rows.length > (kind==='stocks' ? 7000 : 30000)) throw Error('文件行数超过上限，请拆分后重试。');
    const lookup=new Set();
    return rows.map((raw,i)=>{
      try {
        const value=kind==='stocks' ? normalizeStock(raw) : normalizeHistory(raw);
        const key=kind==='stocks' ? value.code : `${value.entryDate}|${value.code}`;
        if (lookup.has(key)) throw Error('存在重复股票记录。同一买入日每股只留一行。');
        lookup.add(key);
        return value;
      } catch(error) { throw Error(`第 ${i+1} 条数据：${error.message}`); }
    });
  }

  function mergeHistory(oldRows,newRows) {
    const joined=new Map(oldRows.map(row=>[`${row.entryDate}|${row.code}`,row]));
    for (const row of newRows) joined.set(`${row.entryDate}|${row.code}`,row);
    if (joined.size > 30000) throw Error('成交记录超过 30,000 条，无法保存。');
    return [...joined.values()];
  }

  function summarizeHistory(rows,asOf,lookback) {
    const end=day(asOf), start=end-lookback;
    const byTheme=new Map();
    const aggregate={n:0,full:0,profit:0,partial:0,unfilled:0,halt:0,untried:0,noBuy:0};
    for (const row of rows) {
      if (row.entry === '未成交' && day(row.entryDate) >= start && day(row.entryDate) < end) aggregate.noBuy++;
      if (row.entry !== '已成交' || !(day(row.exitDate) >= start && day(row.exitDate) < end)) continue;
      if (row.exit === '未委托') { aggregate.untried++; continue; }
      if (!['全部成交','部分成交','未成交','全天停牌'].includes(row.exit)) continue;
      const full=row.exit==='全部成交';
      const profit=full && cents(row.net)>cents(row.cost);
      if (!byTheme.has(row.theme)) byTheme.set(row.theme,{n:0,full:0,profit:0});
      const theme=byTheme.get(row.theme);
      for (const stat of [aggregate,theme]) {
        stat.n++; stat.full+=Number(full); stat.profit+=Number(profit);
      }
      if (row.exit==='部分成交') aggregate.partial++;
      if (row.exit==='未成交') aggregate.unfilled++;
      if (row.exit==='全天停牌') aggregate.halt++;
    }
    const withRates=(x)=>({...x,fullRate:rate(x.full,x.n),profitRate:rate(x.profit,x.n)});
    return {aggregate:withRates(aggregate),byTheme:new Map([...byTheme].map(([name,value])=>[name,withRates(value)]))};
  }

  function scan(snapshot,records,rules) {
    const pool=snapshot.stocks.filter(stock=>!stock.excluded && stock.prev>0 && stock.limit>0 && cents(stock.limit)>cents(stock.prev));
    const active=pool.filter(stock=>stock.price>0 && stock.amount>0 && cents(stock.price)<=cents(stock.limit)).map(stock=>({
      ...stock, gap: (cents(stock.price)-cents(stock.prev))/cents(stock.prev),
      step:(cents(stock.price)-cents(stock.prev))/(cents(stock.limit)-cents(stock.prev)),
      volume:stock.avg>0 ? stock.amount/stock.avg : null,
      share:stock.dayAmount>0 ? stock.amount/stock.dayAmount : null,
      room:(cents(stock.limit)-cents(stock.price))/cents(stock.price)
    }));
    const up=active.filter(stock=>stock.gap>0).length;
    const yUp=pool.filter(stock=>stock.prevStatus==='涨停').length;
    const yDown=pool.filter(stock=>stock.prevStatus==='跌停').length;
    const prevWinners=active.filter(stock=>stock.prevStatus==='涨停');
    const feedback=rate(prevWinners.filter(stock=>stock.gap>0).length,prevWinners.length);
    const breadth=rate(up,active.length);
    const coverage=rate(active.length,pool.length);
    const marketParts=[band(breadth??0,0.60,0.50),yUp<=yDown ? 0 : (yUp>=2*Math.max(yDown,1) ? 10 : 5),band(feedback??0,0.60,0.50)];
    const marketScore=marketParts.reduce((a,b)=>a+b,0);
    const ready=active.length>0 && coverage>=0.8;
    const market={score:marketScore,breadth,coverage,feedback,up,yUp,yDown,active:active.length,pool:pool.length,parts:marketParts,ready,
      direction:!ready?'数据待补':marketScore>=25?'偏强':marketScore>=15?'分化':'偏弱'};
    const groups=new Map();
    for (const stock of active) {
      if (!groups.has(stock.theme)) groups.set(stock.theme,{name:stock.theme,n:0,up:0,strong:0,yUp:0,gapTotal:0});
      const theme=groups.get(stock.theme);
      theme.n++; theme.up+=Number(stock.gap>0); theme.strong+=Number(stock.gap>=0.02);
      theme.yUp+=Number(stock.prevStatus==='涨停'); theme.gapTotal+=stock.gap;
    }
    const history=summarizeHistory(records,snapshot.date,rules.lookback);
    const themes=[...groups.values()].map(theme=>({...theme, breadth:theme.up/theme.n, avg:theme.gapTotal/theme.n, exit:history.byTheme.get(theme.name)}))
      .sort((a,b)=>b.breadth-a.breadth || b.strong-a.strong || b.avg-a.avg || a.name.localeCompare(b.name,'zh-CN'));
    const stocks=active.map(stock=>{
      const group=groups.get(stock.theme);
      const peers=group.n-1;
      const peerBreadth=rate(group.up-Number(stock.gap>0),peers);
      const strongPeers=group.strong-Number(stock.gap>=0.02);
      const winnerPeers=group.yUp-Number(stock.prevStatus==='涨停');
      const themeScore=band(peerBreadth??0,0.60,0.50)+band(strongPeers,3,1)+band(winnerPeers,2,1,5,3);
      const priceScore=stock.step>=0.20 && stock.step<=0.55 ? 15 : stock.step>=0.10 && stock.step<=0.70 ? 8 : 0;
      const volumeScore=band(stock.volume??0,2.5,1.5,15,8);
      const shareScore=band(stock.share??0,0.08,0.03,15,8);
      const auctionScore=priceScore+volumeScore+shareScore;
      const exit=history.byTheme.get(stock.theme)??{n:0,fullRate:null,profitRate:null};
      let score=null, tier='inactive', reason='';
      if (stock.step>=1) { tier='risk'; reason='开盘已涨停，排队买入存在成交不确定性。'; }
      else if (!ready) { tier='pending'; reason='导入池有效竞价覆盖率须达到 80%。'; }
      else if (peers<rules.peers) { tier='pending'; reason=`同题材有效同伴仅 ${peers} 只。`; }
      else if (stock.volume===null || stock.share===null) { tier='pending'; reason='缺少历史竞价额或昨日成交额。'; }
      else {
        score=marketScore+themeScore+auctionScore;
        if (exit.n>=rules.samples && (exit.fullRate<rules.full || exit.profitRate<rules.profit)) {
          tier='risk'; reason='同题材次日全部卖出率或净赚率低于门槛。';
        } else if (score<rules.watch) { reason=`总分低于观察线 ${rules.watch} 分。`; }
        else if (exit.n<rules.samples) { tier='watch'; reason=`次日成交记录仅 ${exit.n} 笔，达到 ${rules.samples} 笔后才可进入优先。`; }
        else if (score>=rules.score && marketScore>=rules.market && themeScore>=rules.theme && stock.volume>=rules.volume && stock.gap>=rules.minGap && stock.amount>=rules.minAmount && stock.step>0 && stock.step<=rules.maxStep) {
          tier='priority'; reason='总分、竞价条件和同题材次日退出反馈均已达标。';
        } else { tier='watch'; reason='评分达到观察线，部分优先条件仍待满足。'; }
      }
      return {...stock,marketScore,themeScore,auctionScore,priceScore,volumeScore,shareScore,peers,peerBreadth,strongPeers,winnerPeers,exit,score,tier,reason};
    });
    const order={priority:0,watch:1,risk:2,pending:3,inactive:4};
    stocks.sort((a,b)=>order[a.tier]-order[b.tier] || (b.score??-1)-(a.score??-1) || b.gap-a.gap || a.code.localeCompare(b.code));
    const counts={priority:0,watch:0,risk:0,pending:0,inactive:0};
    for (const stock of stocks) counts[stock.tier]++;
    return {market,themes,stocks,counts,history};
  }

  return {presets,stockColumns,historyColumns,snapshotDate,csvRecords,validateRows,normalizeHistory,mergeHistory,summarizeHistory,scan};
})();

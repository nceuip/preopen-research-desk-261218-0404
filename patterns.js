const Patterns=(()=>{
  const categories=['强势','弱势','震荡','反转'];
  const shapes=[
    ['N字放量回踩','强势','前段长阳至少涨 5%，2–8 根缩量回踩守住长阳实体中点，收盘放量上破整理区。'],
    ['红二兵','强势','两根阳线，开盘、收盘逐根抬高。'],['红三兵','强势','三根阳线，开盘、收盘逐根抬高。'],['四串阳','强势','四根阳线，开盘、收盘逐根抬高。'],
    ['三个白武士','强势','三根较实阳线，后两根开在前一根实体内，收盘接近最高位。'],['巨量长阳','强势','实体涨幅至少 3%，当根成交量至少为前五根均量两倍。'],
    ['出水芙蓉','强势','长阳从三条均线下方穿至 MA5、MA10、MA20 上方，成交量至少为前五根均量 1.3 倍。'],['鱼跃龙门','强势','两根收盘位于 MA20 下方之后，长阳从 MA20 上方跳空打开。'],
    ['双飞燕','强势','大阳后连续两根小实体，且两根低点均守住大阳实体上半部。'],['双响炮','强势','相隔 2 至 6 根的两根长阳，中间整理，后炮收盘高于第一个长阳高点。'],
    ['上升三角形','强势','近段两个顶部相差至多 2%，两个底部逐次上移，收盘上破顶部。'],['旗形','强势','先上涨至少 6%，随后四根窄幅回撤，收盘向上突破整理区。'],
    ['穿头破脚','弱势','阴线实体覆盖前一根阳线实体。'],['黄昏十字星','弱势','长阳后出现高位十字星，第三根阴线跌进长阳实体一半以下。'],['三只乌鸦','弱势','三根阴线，开盘、收盘逐根走低。'],
    ['强势整理','震荡','一根长阳后两根小实体，收盘留在第一根阳线中点上方。'],['仙人指路','震荡','阳线带明显长上影，收盘高于前收与 MA20。'],['揉搓线','震荡','相邻两根短实体分别带明显上影、下影。'],
    ['十字星','震荡','实体长度不超过该根振幅的 12%。'],['平底','震荡','相邻两根低点相差不超过 0.5%，后一根收阳。'],['三棒撑地','震荡','三根明显长下影，低点区间不超过 1.5%。'],
    ['聚宝盆','震荡','长阴后四根窄实体整理，长阳突破整理区上沿。'],['喜鹊闹梅','震荡','长阳后三根小实体，最近三根低点保持在长阳实体中点上方。'],
    ['早晨十字星','反转','长阴后出现低位十字星，第三根阳线收复长阴实体一半。'],['阳盖阴','反转','阳线实体覆盖前一根阴线实体。'],['两红夹一黑','反转','阳、阴、阳排列，第三根高于第一根收盘。'],
    ['T字线','反转','开收靠近该根高点，下影占振幅至少 60%。'],['V形底','反转','三根连续走低后，三根连续反弹，左右两侧振幅各至少 4%。'],
    ['双底','反转','两个确认底部相差至多 3%，中间有明显反弹，收盘上破颈线。'],['圆形底','反转','16 根 K 线按四段观察，均价先逐段下行再回升，底部较平缓，末段站上 MA10。'],
    ['金蜘蛛','反转','MA5、10、20 从近距离缠绕转为多头排列，三线向上。'],['龙腾四海','反转','KDJ 的 K 值从 20 以下向上穿越 20，且强于 D。']
  ];
  const indicators=[
    ['PPO金叉','PPO(12,26) 上穿 EMA9 信号线。'],['CMF转正','20 周期佳庆资金流从非正转正。'],['唐奇安上轨突破','收盘突破前 20 根最高价。'],['EMA多头转换','EMA12 上穿 EMA26 且 EMA26 高于 EMA50。'],
    ['MACD金叉','DIF 上穿 DEA。'],['MACD死叉','DIF 下穿 DEA。'],['MACD零轴上穿','DIF 由非正转正。'],['底背离','价格底部创新低且零轴下 DIF 抬高。'],['顶背离','价格顶部创新高且零轴上 DIF 降低。'],['底分型','包含处理后三根 K 线的中间高低点均较低。'],['顶分型','包含处理后三根 K 线的中间高低点均较高。'],
    ['KDJ金叉','K 上穿 D。'],['KDJ死叉','K 下穿 D。'],['RSI离开超卖','RSI(14) 上穿 30。'],['RSI离开超买','RSI(14) 下穿 70。'],['均线金叉','MA5 上穿 MA10。'],['均线死叉','MA5 下穿 MA10。'],
    ['BOLL上轨突破','收盘上穿 BOLL(20,2) 上轨。'],['BOLL下轨收回','收盘由下轨下方重新穿回。'],['CCI上穿100','CCI(20) 上穿 100。'],['MFI离开超卖','MFI(14) 上穿 20。'],['DMI多头交叉','+DI 上穿 −DI。'],['放量突破20日高点','收盘突破前 20 根最高点，成交量超过前五根均量 1.5 倍。'],
    ['ROC转正','12 周期变动率上穿 0。'],['PSY上穿50','近 12 根上涨比例上穿 50%。'],['CMO转正','14 周期钱德动量值上穿 0。'],['TRIX转正','12 周期三重 EMA 的涨跌幅上穿 0。']
  ];
  const body=b=>Math.abs(b.close-b.open);
  const range=b=>b.high-b.low;
  const top=b=>Math.max(b.open,b.close);
  const bottom=b=>Math.min(b.open,b.close);
  const upper=b=>b.high-top(b);
  const lower=b=>bottom(b)-b.low;
  const bull=b=>b.close>b.open;
  const bear=b=>b.close<b.open;
  const long=b=>body(b)/b.open>=0.025 && body(b)>=range(b)*0.52;
  const small=b=>body(b)/b.open<=0.016;
  const doji=b=>range(b)>0 && body(b)<=range(b)*0.12;
  const longLower=b=>range(b)>0 && lower(b)>=Math.max(body(b)*1.8,range(b)*0.55);
  const longUpper=b=>range(b)>0 && upper(b)>=Math.max(body(b)*1.8,range(b)*0.55);
  const middle=b=>(b.open+b.close)/2;
  const min=(items,key)=>Math.min(...items.map(item=>item[key]));
  const max=(items,key)=>Math.max(...items.map(item=>item[key]));
  const rising=(sequence,key)=>sequence.every((item,i)=>i===0 || item[key]>sequence[i-1][key]);
  const falling=(sequence,key)=>sequence.every((item,i)=>i===0 || item[key]<sequence[i-1][key]);
  function classify(bars,study,last) {
    const hits=[];
    const flag=(rule,condition)=>{if(condition)hits.push(rule);};
    const recent=(n,off=0)=>bars.slice(Math.max(0,last+1-off-n),last+1-off);
    const [a,b,c]=recent(3), before=recent(5,1);
    if(!a||!b||!c)return hits;
    const ma=study.ma;
    const maValues=[5,10,20].map(i=>ma[i][last]);
    const volumeReady=before.length===5 && before.every(x=>Number.isFinite(x.volume)) && before.some(x=>x.volume>0);
    const volumeRatio=volumeReady && Number.isFinite(c.volume)?c.volume/(before.reduce((s,x)=>s+x.volume,0)/5):null;
    const up=(x,y,px,py)=>[x,y,px,py].every(Number.isFinite)&&px<=py&&x>y;
    const down=(x,y,px,py)=>up(y,x,py,px);
    const risingPair=(x,y)=>up(x[last],y[last],x[last-1],y[last-1]);
    const fallingPair=(x,y)=>down(x[last],y[last],x[last-1],y[last-1]);
    for(const event of study.signals)if(event.confirmed===last)flag(event.name,true);
    flag('MACD零轴上穿',last>34 && up(study.dif[last],0,study.dif[last-1],0));
    const k=study.kdj[last], prevK=study.kdj[last-1];
    flag('KDJ金叉',last>=9&&up(k.k,k.d,prevK.k,prevK.d));
    flag('KDJ死叉',last>=9&&down(k.k,k.d,prevK.k,prevK.d));
    flag('RSI离开超卖',up(study.rsi[last],30,study.rsi[last-1],30));
    flag('RSI离开超买',down(study.rsi[last],70,study.rsi[last-1],70));
    flag('均线金叉',risingPair(ma[5],ma[10]));
    flag('均线死叉',fallingPair(ma[5],ma[10]));
    flag('BOLL上轨突破',up(c.close,study.boll.high[last],b.close,study.boll.high[last-1]));
    flag('BOLL下轨收回',up(c.close,study.boll.low[last],b.close,study.boll.low[last-1]));
    flag('CCI上穿100',up(study.cci[last],100,study.cci[last-1],100));
    flag('MFI离开超卖',up(study.mfi[last],20,study.mfi[last-1],20));
    const dmi=study.dmi[last],lastDMI=study.dmi[last-1];
    flag('DMI多头交叉',up(dmi.plus,dmi.minus,lastDMI.plus,lastDMI.minus));
    flag('PPO金叉',last>=35&&risingPair(study.ppo,study.ppoSignal));
    flag('CMF转正',up(study.cmf[last],0,study.cmf[last-1],0));
    flag('唐奇安上轨突破',up(c.close,study.donchian.high[last],b.close,study.donchian.high[last-1]));
    flag('EMA多头转换',last>=50&&risingPair(study.averages[12],study.averages[26])&&study.averages[26][last]>study.averages[50][last]);
    flag('N字放量回踩',bull(c)&&volumeRatio>=1.25&&[3,4,5,6,7,8,9].some(distance=>{
      const lead=bars[last-distance],prior=bars[last-distance-1],base=bars.slice(last-distance+1,last);
      return prior&&lead.close/prior.close>=1.05&&bull(lead)&&lead.volume>0&&base.every(row=>row.volume>0&&row.volume<lead.volume)
        &&min(base,'low')>=middle(lead)&&min(base,'close')<lead.close&&c.close>max(base,'high');
    }));
    for(const [key,level,rule] of [['roc',0,'ROC转正'],['psy',50,'PSY上穿50'],['cmo',0,'CMO转正'],['trix',0,'TRIX转正']])flag(rule,up(study[key][last],level,study[key][last-1],level));
    flag('放量突破20日高点',last>=20&&volumeRatio>=1.5&&c.close>max(recent(20,1),'high'));

    for(const [size,name] of [[2,'红二兵'],[3,'红三兵'],[4,'四串阳']]) {
      const group=recent(size);
      flag(name,group.length===size&&group.every(bull)&&rising(group,'close')&&rising(group,'open'));
    }
    flag('三个白武士',[a,b,c].every(item=>bull(item)&&body(item)>=range(item)*0.48&&upper(item)<=range(item)*0.23)&&rising([a,b,c],'close')&&b.open>=a.open&&b.open<=a.close&&c.open>=b.open&&c.open<=b.close);
    flag('三只乌鸦',[a,b,c].every(bear)&&falling([a,b,c],'close')&&falling([a,b,c],'open'));
    flag('巨量长阳',bull(c)&&body(c)/c.open>=0.03&&volumeRatio>=2);
    flag('出水芙蓉',maValues.every(Number.isFinite)&&bull(c)&&long(c)&&c.open<=Math.min(...maValues)&&c.close>Math.max(...maValues)&&volumeRatio>=1.3);
    flag('鱼跃龙门',ma[20][last-2]>0&&a.close<ma[20][last-2]&&b.close<ma[20][last-1]&&c.open>Math.max(ma[20][last],b.high)&&bull(c)&&long(c));
    const _4=recent(4), lead=_4[0];
    const base=bull(a)&&long(a)&&small(b)&&small(c)&& Math.min(b.close,c.close)>middle(a);
    flag('强势整理',base);
    flag('双飞燕',base && Math.min(b.low,c.low)>=middle(a));
    flag('喜鹊闹梅',_4.length===4&&bull(lead)&&long(lead)&&_4.slice(1).every(item=>small(item)&&item.low>=middle(lead)));
    flag('穿头破脚',bull(b)&&bear(c)&&c.open>=b.close&&c.close<=b.open&&(c.open>b.close||c.close<b.open));
    flag('阳盖阴',bear(b)&&bull(c)&&c.open<=b.close&&c.close>=b.open&&(c.open<b.close||c.close>b.open));
    flag('两红夹一黑',bull(a)&&bear(b)&&bull(c)&&c.close>a.close&&body(b)<Math.max(body(a),body(c)));
    flag('十字星',doji(c));
    flag('T字线',doji(c)&&longLower(c)&&upper(c)<=range(c)*0.12&&lower(c)>=range(c)*0.60);
    flag('平底',bull(c)&&Math.abs(c.low/b.low-1)<=0.005&&range(b)>0&&range(c)>0);
    flag('揉搓线',small(b)&&small(c)&&longUpper(b)&&longLower(c));
    flag('仙人指路',bull(c)&&c.close>b.close&&ma[20][last]>0&&c.close>ma[20][last]&&longUpper(c));
    flag('三棒撑地',[a,b,c].every(longLower)&&max([a,b,c],'low')/min([a,b,c],'low')<=1.015);
    flag('早晨十字星',bear(a)&&long(a)&&doji(b)&&top(b)<=a.close*1.008&&bull(c)&&c.close>middle(a));
    flag('黄昏十字星',bull(a)&&long(a)&&doji(b)&&bottom(b)>=a.close*0.992&&bear(c)&&c.close<middle(a));
    const v=recent(7);
    flag('V形底',v.length===7&&falling(v.slice(0,4),'close')&&rising(v.slice(3),'close')&&v[0].close>=v[3].close*1.04&&c.close>=v[3].close*1.04);
    const basin=recent(6);
    flag('聚宝盆',basin.length===6&&bear(basin[0])&&long(basin[0])&&basin.slice(1,-1).every(small)&&bull(c)&&long(c)&&c.close>max(basin.slice(1,-1),'high'));
    const priorRange=recent(16);
    if(priorRange.length===16) {
      const mean=group=>group.reduce((s,item)=>s+item.close,0)/group.length;
      const [left,first,second,right]=[0,4,8,12].map(i=>mean(priorRange.slice(i,i+4)));
      flag('圆形底',left>first*1.018&&right>second*1.018&&Math.abs(first/second-1)<=0.025&&c.close>ma[10][last]);
    }
    if(ma[20][last-3]>0) {
      const older=[5,10,20].map(i=>ma[i][last-3]);
      flag('金蜘蛛',Math.max(...older)/Math.min(...older)<=1.022&&maValues[0]>maValues[1]&&maValues[1]>maValues[2]&&maValues.every((value,i)=>value>older[i])&&!(older[0]>older[1]&&older[1]>older[2]));
    }
    flag('龙腾四海',last>=12&&up(k.k,20,prevK.k,20)&&k.k>k.d);
    const pole=recent(5,4), consolidation=recent(4,1);
    flag('旗形',last>=9&&pole.at(-1).close/pole[0].close>=1.06&&falling(consolidation.filter((_,i)=>i%3===0),'high')&&max(consolidation,'high')/min(consolidation,'low')<=1.075&&c.close>max(consolidation,'high'));
    flag('双响炮',bull(c)&&long(c)&&[2,3,4,5,6].some(offset=>{
      const first=bars[last-offset];
      const inside=first?bars.slice(last-offset+1,last):[];
      return first&&bull(first)&&long(first)&&c.close>first.high&& inside.every(item=>item.close<=first.high*1.025 && item.low>=middle(first)*0.98);
    }));
    const turns=study.points.filter(p=>p.confirmed<=last&&p.index>=last-50);
    const tops=turns.filter(p=>p.type==='top').slice(-2), bottoms=turns.filter(p=>p.type==='bottom').slice(-2);
    if(tops.length===2&&bottoms.length===2) {
      const cap=Math.max(...tops.map(p=>p.price));
      flag('上升三角形',cap/Math.min(...tops.map(p=>p.price))<=1.02&&bottoms[1].price>=bottoms[0].price*1.015&&bottoms[1].index>tops[0].index&&b.close<=cap&&c.close>cap);
    }
    if(bottoms.length===2) {
      const [first,second]=bottoms;
      const between=turns.filter(p=>p.type==='top'&&p.index>first.index&&p.index<second.index);
      const peak=between.length?Math.max(...between.map(p=>p.price)):null;
      flag('双底',second.index-first.index>=5&&Math.abs(second.price/first.price-1)<=0.03&&peak>Math.max(first.price,second.price)*1.035&&b.close<=peak&&c.close>peak);
    }
    return [...new Set(hits)];
  }
  function recentMatches(bars,study,lookback) {
    const output=new Map();
    for(let i=Math.max(2,bars.length-lookback);i<bars.length;i++)for(const name of classify(bars,study,i))output.set(name,bars[i].time);
    return output;
  }
  return {categories,shapes,indicators,recentMatches,classify};
})();

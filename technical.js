const Technical = (()=>{
  const sma=(values,period)=>values.map((_,i)=>i+1<period?null:values.slice(i+1-period,i+1).reduce((a,b)=>a+b,0)/period);
  function ema(values,period) {
    const weight=2/(period+1);
    let previous=null;
    return values.map(value=>{
      previous=previous===null?value:value*weight+previous*(1-weight);
      return previous;
    });
  }
  function relativeStrength(values,period) {
    let gains=0,losses=0;
    return values.map((value,i)=>{
      if (i===0) return null;
      const delta=value-values[i-1];
      const gain=Math.max(delta,0), loss=Math.max(-delta,0);
      gains=i<=period?gains+gain:gains*(period-1)/period+gain;
      losses=i<=period?losses+loss:losses*(period-1)/period+loss;
      return i<period?null:gains+losses===0?50:100*gains/(gains+losses);
    });
  }
  function mergeBars(bars) {
    const stack=[];
    for (const [index,bar] of bars.entries()) {
      const prior=stack.at(-1);
      const includes=prior && ((bar.high<=prior.high && bar.low>=prior.low)||(prior.high<=bar.high && prior.low>=bar.low));
      if (!includes) { stack.push({high:bar.high,low:bar.low,hiIndex:index,loIndex:index,start:index,end:index}); continue; }
      const earlier=stack.at(-2);
      const rising=earlier ? prior.high>earlier.high : bar.close>=bars[prior.end].close;
      const high=rising?Math.max(bar.high,prior.high):Math.min(bar.high,prior.high);
      const low=rising?Math.max(bar.low,prior.low):Math.min(bar.low,prior.low);
      stack[stack.length-1]={high,low,hiIndex:high===prior.high?prior.hiIndex:index,loIndex:low===prior.low?prior.loIndex:index,start:prior.start,end:index};
    }
    return stack;
  }
  function fractals(merged) {
    const points=[];
    for(let i=1;i<merged.length-1;i++) {
      const [left,middle,right]=merged.slice(i-1,i+2);
      const top=middle.high>Math.max(left.high,right.high)&&middle.low>Math.max(left.low,right.low);
      const bottom=middle.high<Math.min(left.high,right.high)&&middle.low<Math.min(left.low,right.low);
      if(top||bottom) points.push({type:top?'top':'bottom',m:i,price:top?middle.high:middle.low,index:top?middle.hiIndex:middle.loIndex,confirmed:right.start});
    }
    return points;
  }
  function strokes(points) {
    const turns=[];
    for(const point of points) {
      const prior=turns.at(-1);
      if(!prior) { turns.push(point); continue; }
      if(point.type===prior.type) {
        if(point.type==='top'?point.price>=prior.price:point.price<=prior.price) turns[turns.length-1]=point;
      } else if(point.m-prior.m>=4 && (point.type==='top'?point.price>prior.price:point.price<prior.price)) turns.push(point);
    }
    return turns;
  }
  function zones(turns) {
    const areas=[];
    for(let i=3;i<turns.length;i++) {
      const four=turns.slice(i-3,i+1);
      const spans=four.slice(1).map((p,j)=>[Math.min(p.price,four[j].price),Math.max(p.price,four[j].price)]);
      const low=Math.max(...spans.map(p=>p[0])),high=Math.min(...spans.map(p=>p[1]));
      if(high>low) areas.push({low,high,start:four[0].index,end:four[3].index});
    }
    return areas;
  }
  function analyze(bars) {
    const closes=bars.map(bar=>bar.close);
    const ma=Object.fromEntries([5,10,20,30,60,120].map(period=>[period,sma(closes,period)]));
    const fast=ema(closes,12),slow=ema(closes,26);
    const dif=closes.map((_,i)=>fast[i]-slow[i]),dea=ema(dif,9),hist=dif.map((value,i)=>2*(value-dea[i]));
    const rsi=relativeStrength(closes,14),boll={high:[],low:[]};
    let k=50,d=50,averageTR=null;
    const kdj=[],atr=[],cci=[],wr=[],obv=[],bias=[],mfi=[],dmi=[],roc=[],psy=[],cmo=[];
    const typical=bars.map(bar=>(bar.high+bar.low+bar.close)/3);
    let balance=0, smoothUp=0, smoothDown=0, smoothTR=0, adx=null, dxSeed=0;
    bars.forEach((bar,i)=>{
      const middle=ma[20][i];
      const deviation=middle===null?null:Math.sqrt(closes.slice(i-19,i+1).reduce((s,v)=>s+(v-middle)**2,0)/20);
      boll.high.push(middle===null?null:middle+2*deviation);
      boll.low.push(middle===null?null:middle-2*deviation);
      const nine=bars.slice(Math.max(0,i-8),i+1);
      const low=Math.min(...nine.map(x=>x.low)),high=Math.max(...nine.map(x=>x.high));
      const rsv=high>low?100*(bar.close-low)/(high-low):50;
      k=(k*2+rsv)/3; d=(d*2+k)/3;
      kdj.push({k,d,j:3*k-2*d});
      const prev=bars[i-1]?.close??bar.open;
      const tr=Math.max(bar.high-bar.low,Math.abs(bar.high-prev),Math.abs(bar.low-prev));
      averageTR=i<14?((averageTR??0)*i+tr)/(i+1):(averageTR*13+tr)/14;
      atr.push(i<13?null:averageTR);
      const window20=typical.slice(Math.max(0,i-19),i+1);
      const avg=window20.reduce((a,b)=>a+b,0)/window20.length;
      const meanDeviation=window20.reduce((sum,v)=>sum+Math.abs(v-avg),0)/window20.length;
      cci.push(i<19?null:meanDeviation?(typical[i]-avg)/(0.015*meanDeviation):0);
      wr.push(i<8?null:high>low?100*(high-bar.close)/(high-low):50);
      if(i && Number.isFinite(bar.volume))balance+=Math.sign(bar.close-prev)*bar.volume;
      obv.push(Number.isFinite(bar.volume)?balance:null);
      bias.push(ma[10][i]>0?100*(bar.close/ma[10][i]-1):null);
      let positiveFlow=0,negativeFlow=0;
      let volumeReady=true;
      for(let j=Math.max(1,i-13);j<=i;j++) {
        if(!Number.isFinite(bars[j].volume)){volumeReady=false;continue;}
        const money=typical[j]*bars[j].volume;
        if(typical[j]>typical[j-1])positiveFlow+=money;
        if(typical[j]<typical[j-1])negativeFlow+=money;
      }
      mfi.push(i<14||!volumeReady?null:positiveFlow+negativeFlow?100*positiveFlow/(positiveFlow+negativeFlow):50);
      const last=bars[i-1];
      const upMove=last?bar.high-last.high:0,downMove=last?last.low-bar.low:0;
      smoothUp=(i<=14?smoothUp:smoothUp*13/14)+(upMove>Math.max(downMove,0)?upMove:0);
      smoothDown=(i<=14?smoothDown:smoothDown*13/14)+(downMove>Math.max(upMove,0)?downMove:0);
      smoothTR=(i<=14?smoothTR:smoothTR*13/14)+(i?tr:0);
      const plus=i>=14&&smoothTR>0?100*smoothUp/smoothTR:null;
      const minus=i>=14&&smoothTR>0?100*smoothDown/smoothTR:null;
      if(i>=14) {
        const dx=plus+minus?100*Math.abs(plus-minus)/(plus+minus):0;
        if(i<=27){dxSeed+=dx;if(i===27)adx=dxSeed/14;}
        else adx=(adx*13+dx)/14;
      }
      dmi.push({plus,minus,adx});
      roc.push(i<12?null:100*(bar.close/closes[i-12]-1));
      let upDays=0, gain=0, loss=0;
      for(let j=Math.max(1,i-13);j<=i;j++) {
        const change=closes[j]-closes[j-1];
        if(j>i-12&&change>0)upDays++;
        gain+=Math.max(change,0);loss+=Math.max(-change,0);
      }
      psy.push(i<12?null:100*upDays/12);
      cmo.push(i<14?null:gain+loss?100*(gain-loss)/(gain+loss):0);
    });
    const points=fractals(mergeBars(bars)),turns=strokes(points);
    const signals=[];
    if(bars.length>=35) {
      for(let i=34;i<bars.length;i++) {
        if(hist[i-1]<=0 && hist[i]>0) signals.push({name:'MACD金叉',index:i,confirmed:i});
        if(hist[i-1]>=0 && hist[i]<0) signals.push({name:'MACD死叉',index:i,confirmed:i});
      }
      const previousPoints={top:null,bottom:null};
      for(const point of points) {
        const bottom=point.type==='bottom';
        const prior=previousPoints[point.type];
        if(point.confirmed>=34) signals.push({name:bottom?'底分型':'顶分型',index:point.index,confirmed:point.confirmed,price:point.price});
        const gap=prior?point.index-prior.index:0;
        if(prior && prior.index>=30 && gap>=4 && gap<=70 &&
          (bottom?point.price<prior.price && dif[point.index]>dif[prior.index] && dif[point.index]<0:
            point.price>prior.price && dif[point.index]<dif[prior.index] && dif[point.index]>0)) {
          signals.push({name:bottom?'底背离':'顶背离',index:point.index,confirmed:point.confirmed,price:point.price,from:prior.index});
        }
        previousPoints[point.type]=point;
      }
    }
    const last=bars.at(-1), lastIndex=bars.length-1;
    const lookback=signals.filter(signal=>lastIndex-signal.confirmed<=8);
    const has=name=>lookback.some(signal=>signal.name===name);
    const technicalScore=bars.length>=35?Math.min(100,(has('MACD金叉')?28:0)+(has('底背离')?32:0)+(has('底分型')?20:0)+(last.close>ma[20].at(-1)?12:0)+((rsi.at(-1)??0)>=45 && rsi.at(-1)<=72?8:0)):null;
    const triple=ema(ema(ema(closes,12),12),12);
    const trix=triple.map((value,i)=>i<33?null:100*(value/triple[i-1]-1));
    const ppo=closes.map((_,i)=>slow[i]>0?100*dif[i]/slow[i]:0);
    const ppoSignal=ema(ppo,9);
    const donchian={high:[],low:[],mid:[]},cmf=[],volRatio=[];
    const averages={12:fast,26:slow,50:ema(closes,50)};
    const money=bars.map(bar=>bar.high===bar.low?0:(2*bar.close-bar.high-bar.low)/(bar.high-bar.low)*(bar.volume??0));
    bars.forEach((bar,i)=>{
      const preceding=bars.slice(Math.max(0,i-20),i);
      const high=preceding.length===20?Math.max(...preceding.map(row=>row.high)):null;
      const low=preceding.length===20?Math.min(...preceding.map(row=>row.low)):null;
      donchian.high.push(high);donchian.low.push(low);donchian.mid.push(high===null?null:(high+low)/2);
      const window=bars.slice(Math.max(0,i-19),i+1);
      const sum=window.reduce((total,row)=>total+(row.volume??0),0);
      cmf.push(window.length===20&&sum>0&&window.every(row=>Number.isFinite(row.volume))?money.slice(i-19,i+1).reduce((a,b)=>a+b,0)/sum:null);
      const previous=bars.slice(Math.max(0,i-5),i);
      const avg=previous.reduce((total,row)=>total+(row.volume??0),0)/5;
      volRatio.push(previous.length===5&&previous.every(row=>Number.isFinite(row.volume))&&avg>0&&Number.isFinite(bar.volume)?bar.volume/avg:null);
    });
    return {ma,averages,donchian,ppo,ppoSignal,cmf,volRatio,dif,dea,hist,rsi,boll,kdj,atr,cci,wr,obv,bias,mfi,dmi,roc,psy,cmo,trix,points,turns,zones:zones(turns),signals,technicalScore,active:['MACD金叉','底背离','底分型'].filter(has)};
  }
  function levels(bars,study,price,floor=0,ceiling=Infinity) {
    if(!study||bars.length<3||!(price>0))return {support:null,resistance:null};
    const points=study.points.filter(point=>point.index>=bars.length-60);
    const lows=points.filter(point=>point.type==='bottom'&&point.price<price&&point.price>=floor).map(point=>point.price);
    const highs=points.filter(point=>point.type==='top'&&point.price>price&&point.price<=ceiling).map(point=>point.price);
    return {support:lows.length?Math.max(...lows):null,resistance:highs.length?Math.min(...highs):null};
  }
  function reference(bars,study,price,upper=null,lower=null,digits=2) {
    if(bars.length<20 || !(price>0) || !(study.atr.at(-1)>0)) return null;
    const precision=10**digits;
    const floor=lower>0?lower:1/precision, ceiling=upper>0?upper:Infinity;
    const range=study.atr.at(-1);
    const {support,resistance}=levels(bars,study,price,floor,ceiling);
    const clamp=value=>Math.round(Math.min(ceiling,Math.max(floor,value))*precision)/precision;
    const buy=support===null?null:[clamp(support),clamp(Math.min(price,support+0.35*range))];
    const sell=resistance===null?null:[clamp(Math.max(price,resistance-0.35*range)),clamp(resistance)];
    const risk=support===null?null:clamp(support-range*0.5);
    const target=buy && sell && risk<buy[1] && sell[0]>buy[1]?(sell[0]-buy[1])/(buy[1]-risk):null;
    return {support,resistance,range,buy,sell,risk,target};
  }
  function demoBars(symbol,period) {
    let seed=[...symbol].reduce((a,b)=>((a*31)+b.charCodeAt(0))>>>0,17);
    const random=()=>{seed=(1664525*seed+1013904223)>>>0; return seed/4294967296;};
    if(period==='line') return Array.from({length:121},(_,i)=>({time:`${String(9+Math.floor((30+i)/60)).padStart(2,'0')}:${String((30+i)%60).padStart(2,'0')}`,close:12.8+0.25*Math.sin(i/14)+0.1*random(),average:12.8+0.10*Math.sin(i/26),volume:800+3000*random()}));
    const result=[];
    const minutes=period.startsWith('m') && period!=='month'?Number(period.slice(1)):0;
    const step=minutes?60000*minutes:86400000*(period==='week'?7:period==='month'?30:1);
    for(let i=0;i<160;i++) {
      const time=new Date(Date.UTC(2026,11,1,7)-(159-i)*step).toISOString().slice(0,minutes?16:10).replace('T',' ');
      const base=18-(i*0.027)+0.66*Math.sin(i/5.3)+0.58*Math.sin(i/15)+Math.max(0,i-123)*0.033;
      const close=base+(random()-0.5)*0.29,open=close+(random()-0.5)*0.36;
      result.push({time,close,open,high:Math.max(open,close)+0.25*random(),low:Math.min(open,close)-0.25*random(),volume:53000+170000*random()*(0.6+Math.abs(close-open)*3)});
    }
    return result;
  }
  return {analyze,reference,levels,demoBars};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Technical;

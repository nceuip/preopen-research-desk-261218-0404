const TdxSignals=(()=>{
  const definitions=[
    ['尾盘捞金','执行原公式中实际参与“捞金”输出的条件。换手按成交量（手）÷ 当前流通盘（手）计算，严格大于 5%。'],
    ['起涨点','最近 3 根最低价等于最近 60 根最低价，收盘较前收涨幅至少 4%。触发后屏蔽接下来 5 根 K 线。']
  ];
  const price=value=>Math.round(value*10_000);
  const product=(value,bps)=>price(value)*bps;
  const above=(a,b,bps)=>product(a,10_000)>product(b,bps);
  const below=(a,b,bps)=>product(a,10_000)<product(b,bps);
  function scan(bars,lookback,capitalLots){
    const matches=new Map();
    const from=Math.max(0,bars.length-lookback);
    let nextStart=59, goldReady=0;
    for(let i=29;i<bars.length;i++){
      const {open,close,high,low,volume,time}=bars[i];
      const previous=bars[i-1],before=bars[i-2],third=bars[i-3];
      if(i>=from){
        const recent=bars.slice(i-29,i+1);
        if(capitalLots>0&&recent.every(row=>Number.isFinite(row.volume))){
          goldReady++;
          const maximum=Math.max(...recent.map(row=>row.volume));
          const precedingMin=Math.min(...bars.slice(i-15,i).map(row=>row.volume));
          // Only the AB terms referenced by the supplied output affect the signal.
          if(previous.close<before.close&&open<close&&2*(price(high)-price(close))>3*(price(open)-price(low))
            &&above(high,open,10100)&&below(high,open,10900)&&volume*20>capitalLots
            &&below(high,before.high,9950)&&above(before.close,previous.close,10340)&&volume*5>=maximum
            &&above(close,previous.close,10240)&&below(low,before.low,9950)&&below(high,close,10600)
            &&below(high,previous.high,10150)&&volume<=precedingMin*4
            &&below(Math.max(third.open,third.close),Math.min(third.open,third.close),10400))matches.set(definitions[0][0],time);
        }
      }
      if(i<nextStart||!(low>0)||product(close,10_000)<product(previous.close,10400))continue;
      const shortLow=Math.min(...bars.slice(i-2,i+1).map(row=>price(row.low)));
      const longLow=Math.min(...bars.slice(i-59,i+1).map(row=>price(row.low)));
      if(shortLow!==longLow)continue;
      nextStart=i+6;
      if(i>=from)matches.set(definitions[1][0],time);
    }
    return {matches,goldReady,startReady:Math.max(0,bars.length-Math.max(59,from))};
  }
  return {definitions,scan};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TdxSignals;

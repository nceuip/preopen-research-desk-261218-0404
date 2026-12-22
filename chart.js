const PriceChart=(()=>{
  const colors={grid:'#e7ece8',text:'#65756b',up:'#c24e45',down:'#2a8a67',blue:'#426da8',amber:'#b87c2b',purple:'#845ba2',green:'#418269'};
  const panels={VOL:'成交量',MACD:'MACD',RSI:'RSI',KDJ:'KDJ',CCI:'CCI',WR:'WR',OBV:'OBV',BIAS:'BIAS',ATR:'ATR',MFI:'MFI',DMI:'DMI',ROC:'ROC',PSY:'PSY',CMO:'CMO',TRIX:'TRIX'};
  const captions={VOL:'成交量',MACD:'MACD  12 / 26 / 9',RSI:'RSI  14',KDJ:'KDJ  9 / 3 / 3',CCI:'CCI  20',WR:'WR  9',OBV:'OBV',BIAS:'BIAS  10',ATR:'ATR  14',MFI:'MFI  14',DMI:'DMI  14 / ADX',ROC:'ROC  12',PSY:'PSY  12',CMO:'CMO  14',TRIX:'TRIX  12'};
  let cleanup=()=>{};
  Object.assign(panels,{PPO:'PPO',CMF:'CMF',VRATIO:'量比'});
  Object.assign(captions,{PPO:'PPO  12 / 26 / 9',CMF:'CMF  20',VRATIO:'成交量 / 前 5 根均量'});
  const fmt=(value,digits=2)=>Number.isFinite(value)?value.toFixed(digits):'—';
  const compact=value=>!Number.isFinite(value)?'—':Math.abs(value)>=1e8?`${fmt(value/1e8)}亿`:Math.abs(value)>=1e4?`${fmt(value/1e4)}万`:fmt(value,0);
  const signed=(value,digits=2)=>Number.isFinite(value)?`${value>0?'+':''}${fmt(value,digits)}`:'—';
  const minutes=time=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
  const openMinute=570, lunchMinute=690, afternoonMinute=780, closeMinute=900;
  const sessionSlot=time=>{
    const minute=minutes(time);
    if(minute>=openMinute&&minute<=lunchMinute)return minute-openMinute;
    if(minute>=afternoonMinute&&minute<=closeMinute)return minute-afternoonMinute+121;
    return null;
  };
  const lastSessionSlot=sessionSlot('15:00');
  const lineUp='#c91f39', lineDown='#148161';
  const lineTone=(price,reference)=>price>reference?lineUp:price<reference?lineDown:colors.text;
  const week=date=>{const day=new Date(`${date.slice(0,10)}T00:00:00Z`);return (day.getTime()/86400000)-((day.getUTCDay()+6)%7);};
  function mapTrades(bars,period,sessionDate,trades) {
    const markers=new Map();
    for(const trade of trades) {
      const date=trade.time.slice(0,10),time=trade.time.slice(11,16);
      let index=-1;
      if(period==='line'&&sessionDate===date)index=bars.findIndex(bar=>bar.time>=time&&minutes(bar.time)-minutes(time)<=2);
      if(period==='day')index=bars.findIndex(bar=>bar.time.slice(0,10)===date);
      if(period==='week')index=bars.findIndex(bar=>week(bar.time)===week(date));
      if(period==='month')index=bars.findIndex(bar=>bar.time.slice(0,7)===date.slice(0,7));
      if(/^m\d+$/.test(period))index=bars.findIndex(bar=>bar.time.slice(0,10)===date&&bar.time.slice(11,16)>=time&&minutes(bar.time.slice(11,16))-minutes(time)<Number(period.slice(1)));
      if(index>=0){if(!markers.has(index))markers.set(index,[]);markers.get(index).push(trade);}
    }
    return markers;
  }
  function findGaps(bars) {
    const gaps=[];
    for(let index=1;index<bars.length;index++) {
      const previous=bars[index-1],current=bars[index];
      let gap=null;
      if(Number.isFinite(previous.high)&&Number.isFinite(current.low)&&current.low>previous.high) {
        gap={index,direction:'up',low:previous.high,high:current.low,filledIndex:null};
        for(let fill=index+1;fill<bars.length;fill++)if(bars[fill].low<=gap.low){gap.filledIndex=fill;break;}
      } else if(Number.isFinite(previous.low)&&Number.isFinite(current.high)&&current.high<previous.low) {
        gap={index,direction:'down',low:current.high,high:previous.low,filledIndex:null};
        for(let fill=index+1;fill<bars.length;fill++)if(bars[fill].high>=gap.high){gap.filledIndex=fill;break;}
      }
      if(gap)gaps.push(gap);
    }
    return gaps;
  }
  function indicatorValues(panel,index,bar,study) {
    const vals=(keys,values,tints,precision=2)=>keys.map((key,i)=>[key,fmt(values[i],precision),tints[i]]);
    if(panel==='VOL')return [['VOL',compact(bar.volume),colors.blue]];
    if(!study)return [];
    if(panel==='MACD')return vals(['DIF','DEA','MACD'],[study.dif[index],study.dea[index],study.hist[index]],[colors.amber,colors.purple,study.hist[index]>=0?colors.up:colors.down],3);
    if(panel==='KDJ')return vals(['K','D','J'],['k','d','j'].map(key=>study.kdj[index][key]),[colors.amber,colors.blue,colors.purple]);
    if(panel==='DMI')return vals(['+DI','−DI','ADX'],['plus','minus','adx'].map(key=>study.dmi[index][key]),[colors.blue,colors.amber,colors.purple]);
    if(panel==='OBV')return [['OBV',compact(study.obv[index]),colors.blue]];
    if(panel==='PPO')return vals(['PPO','信号'],[study.ppo[index],study.ppoSignal[index]],[colors.blue,colors.amber]);
    if(panel==='VRATIO')return [['量比',`${fmt(study.volRatio[index])}×`,colors.blue]];
    return vals([panel],[study[panel.toLowerCase()]?.[index]],[colors.blue],panel==='TRIX'?3:2);
  }
  function mount(canvas,{bars,study,period,overlay,indicators,turns,showGaps=false,readout,chartState,digits=2,previousPrice=null,sessionDate=null,position=null}) {
    cleanup();
    const context=canvas.getContext('2d');
    const isLine=period==='line';
    let visible=chartState?.visible??80;
    let offset=chartState?.offset??0;
    let hover=null,hoverX=null,hoverY=null,drag=null,geometries=null;
    let tradeMarkers, slots, gaps;
    function prepare() {
      gaps=showGaps&&!isLine?findGaps(bars):[];
      if(isLine) {
        bars=bars.filter(bar=>sessionSlot(bar.time)!==null&&Number.isFinite(bar.close));
        slots=bars.map(bar=>sessionSlot(bar.time));
      }
      tradeMarkers=mapTrades(bars,period,sessionDate,position?.trades??[]);
      canvas.dataset.tradeMarkers=String(tradeMarkers.size);
    }
    prepare();
    if(Number.isFinite(position?.cost))canvas.dataset.cost=String(position.cost);else delete canvas.dataset.cost;
    const surface=canvas.closest('.chart-surface');
    const tooltip=surface?.querySelector('.chart-hover');
    function positionTooltip(width,height) {
      const gap=10, edge=5, bounds=canvas.getBoundingClientRect();
      const right=Math.min(width,window.innerWidth-bounds.left)-edge;
      const left=Math.max(0,-bounds.left)+edge;
      const top=Math.max(0,-bounds.top)+edge;
      const bottom=Math.min(height,window.innerHeight-bounds.top)-edge;
      const maxLeft=Math.max(left,right-tooltip.offsetWidth);
      const maxTop=Math.max(top,bottom-tooltip.offsetHeight);
      const preferredX=hoverX+gap<=maxLeft?hoverX+gap:hoverX-gap-tooltip.offsetWidth;
      const preferredY=hoverY+gap<=maxTop?hoverY+gap:hoverY-gap-tooltip.offsetHeight;
      tooltip.style.transform=`translate(${Math.min(maxLeft,Math.max(left,preferredX))}px,${Math.min(maxTop,Math.max(top,preferredY))}px)`;
    }
    const panelReadouts=[...surface?.querySelectorAll('.subchart-readout')??[]];
    const gapSummary=surface?.querySelector('#chart-gap-summary');
    const save=()=>{if(chartState){chartState.visible=visible;chartState.offset=offset;}};
    function draw() {
      const width=canvas.clientWidth;
      if(width<100||!bars.length) return;
      const mainHeight=isLine?(width<320?282:width<520?324:386):width<520?313:386;
      const rows=isLine?['VOL']:indicators;
      const subHeight=width<520?129:145;
      const height=mainHeight+rows.length*subHeight+(isLine?-12:25);
      const ratio=Math.min(2,window.devicePixelRatio||1);
      canvas.style.height=`${height}px`;
      if(canvas.width!==Math.round(width*ratio)||canvas.height!==Math.round(height*ratio)) {
        canvas.width=Math.round(width*ratio); canvas.height=Math.round(height*ratio);
      }
      const ctx=context;
      ctx.setTransform(ratio,0,0,ratio,0,0);
      ctx.clearRect(0,0,width,height);
      const narrow=width<300;
      const left=isLine&&!narrow?44:14,right=width-(isLine&&narrow?42:width<520?49:61),plotWidth=right-left;
      const end=isLine?bars.length:bars.length-offset,start=isLine?0:Math.max(0,end-visible);
      const index=(hover!==null&&hover>=start&&hover<end)?hover:end-1;
      const active=bars[index];
      const points=bars.slice(start,end);
      if(!points.length) return;
      const spacing=plotWidth/(isLine?lastSessionSlot:points.length);
      const x=index=>left+(isLine?slots[index]:index-start+0.5)*spacing;
      const visibleGaps=gaps.filter(gap=>gap.index<end&&(gap.filledIndex===null||gap.filledIndex>=start));
      geometries={left,right,spacing,start,end};
      for(const control of canvas.parentElement.querySelectorAll('.subchart-toolbar')) {
        control.style.top=`${mainHeight+(Number(control.dataset.slot)+1)*subHeight-31}px`;
      }
      const plotLine=(values,y,color,weight=1.25)=>{
        ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=weight;
        let drawing=false;
        for(let i=start;i<end;i++) {
          const value=values[i];
          if(!Number.isFinite(value)) {drawing=false;continue;}
          if(!drawing||isLine&&slots[i]-slots[i-1]>1)ctx.moveTo(x(i),y(value));else ctx.lineTo(x(i),y(value));
          drawing=true;
        }
        ctx.stroke();
      };
      function label(value,xPos,yPos,color=colors.text,align='left',size=10) {
        ctx.font=`${size}px Inter, "Microsoft YaHei UI", sans-serif`;
        ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(String(value),xPos,yPos);
      }
      function grid(top,bottom,min,max,ticks,format,priceAxis=false) {
        const y=value=>bottom-(value-min)*(bottom-top)/(max-min||1);
        ctx.strokeStyle=colors.grid;ctx.lineWidth=1;
        for(let i=0;i<=ticks;i++) {
          const value=min+(max-min)*i/ticks,pos=y(value);
          ctx.beginPath();ctx.moveTo(left,Math.round(pos)+.5);ctx.lineTo(right,Math.round(pos)+.5);ctx.stroke();
          if(priceAxis&&previousPrice>0) {
            const change=100*(value/previousPrice-1);
            const tone=i===ticks/2?colors.text:change>0?lineUp:lineDown;
            if(!narrow)label(fmt(value,digits),left-5,pos,tone,'right');
            label(i===ticks/2?'0.00%':`${signed(change)}%`,right+4,pos,tone);
          }else label(format(value),right+5,pos);
        }
        return y;
      }
      let low=Math.min(...points.map(bar=>bar.low??bar.close)),high=Math.max(...points.map(bar=>bar.high??bar.close));
      if(isLine)for(const point of points)if(Number.isFinite(point.average)){low=Math.min(low,point.average);high=Math.max(high,point.average);}
      const overlaySeries=study?({
        boll:[[study.boll.high,colors.purple],[study.ma[20],colors.amber],[study.boll.low,colors.purple]],
        ma:[5,10,20,60].map((n,i)=>[study.ma[n],[colors.amber,colors.blue,colors.purple,colors.green][i]]),
        ema:[12,26,50].map((n,i)=>[study.averages[n],[colors.amber,colors.blue,colors.purple][i]]),
        donchian:[[study.donchian.high,colors.blue],[study.donchian.mid,colors.amber],[study.donchian.low,colors.blue]]
      }[overlay]??[]):[];
      const extra=overlaySeries.map(([series])=>series);
      for(const series of extra)for(const value of series.slice(start,end))if(Number.isFinite(value)){low=Math.min(low,value);high=Math.max(high,value);}
      const plotTop=isLine?15:31,plotBottom=mainHeight-(isLine?30:10);
      const spread=isLine&&previousPrice>0?Math.max(previousPrice-low,high-previousPrice,10**-digits):null;
      const pad=spread?spread*0.08:(high-low||Math.max(0.1,high*0.002))*0.11;
      if(spread){low=previousPrice-spread;high=previousPrice+spread;}
      const y=grid(plotTop,plotBottom,low-pad,high+pad,isLine?4:5,value=>value.toFixed(digits),isLine);
      geometries.mainHeight=mainHeight;
      if(isLine) {
        const minuteAxis=[['09:30',0,'left'],['11:30 / 13:00',120.5,'center'],['15:00',lastSessionSlot,'right']];
        for(const [caption,slot,align] of minuteAxis) {
          const at=left+slot*spacing;
          ctx.strokeStyle=colors.grid;ctx.beginPath();ctx.moveTo(at,plotTop);ctx.lineTo(at,plotBottom);ctx.stroke();
          label(caption,at,plotBottom+13,colors.text,align,narrow?9:10);
        }
        if(previousPrice>0) {
          ctx.beginPath();ctx.setLineDash([4,3]);ctx.strokeStyle='#a3b0a9';ctx.moveTo(left,y(previousPrice));ctx.lineTo(right,y(previousPrice));ctx.stroke();ctx.setLineDash([]);
          for(let i=start+1;i<end;i++) {
            if(slots[i]-slots[i-1]>1)continue;
            const a=bars[i-1].close,b=bars[i].close;
            const x0=x(i-1),x1=x(i);
            if((a>=previousPrice)===(b>=previousPrice)) {
              ctx.strokeStyle=lineTone(a===previousPrice?b:a,previousPrice);ctx.lineWidth=1.65;ctx.beginPath();ctx.moveTo(x0,y(a));ctx.lineTo(x1,y(b));ctx.stroke();
            } else {
              const cross=x0+(x1-x0)*(previousPrice-a)/(b-a);
              ctx.lineWidth=1.65;ctx.strokeStyle=a>=previousPrice?lineUp:lineDown;ctx.beginPath();ctx.moveTo(x0,y(a));ctx.lineTo(cross,y(previousPrice));ctx.stroke();
              ctx.strokeStyle=b>=previousPrice?lineUp:lineDown;ctx.beginPath();ctx.moveTo(cross,y(previousPrice));ctx.lineTo(x1,y(b));ctx.stroke();
            }
          }
        } else plotLine(bars.map(bar=>bar.close),y,colors.blue,1.6);
        plotLine(bars.map(bar=>bar.average),y,colors.amber);
        const last=points.at(-1),tint=previousPrice>0?lineTone(last.close,previousPrice):colors.blue;
        ctx.fillStyle=tint;ctx.beginPath();ctx.arc(x(end-1),y(last.close),2.6,0,Math.PI*2);ctx.fill();
      } else {
        if(visibleGaps.length) {
          ctx.save();ctx.beginPath();ctx.rect(left,plotTop,plotWidth,plotBottom-plotTop);ctx.clip();
          for(const gap of visibleGaps) {
            const startX=Math.max(left,x(gap.index)-spacing/2);
            const endX=Math.min(right,gap.filledIndex===null?right:x(gap.filledIndex)+spacing/2);
            const top=y(gap.high),bottom=y(gap.low),tone=gap.direction==='up'?'#c91f39':'#148161';
            ctx.fillStyle=gap.direction==='up'?'#c91f391c':'#1481611c';ctx.fillRect(startX,top,Math.max(1,endX-startX),Math.max(1,bottom-top));
            ctx.setLineDash([4,3]);ctx.strokeStyle=tone;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(startX,top);ctx.lineTo(endX,top);ctx.moveTo(startX,bottom);ctx.lineTo(endX,bottom);ctx.stroke();ctx.setLineDash([]);
            if(gap.index>=start)label(gap.direction==='up'?'向上跳空':'向下跳空',Math.min(right-3,startX+3),top+8,tone,'left',9);
          }
          ctx.restore();
        }
        if(turns&&study)for(const zone of study.zones.slice(-12)) {
          if(zone.end<start||zone.start>=end)continue;
          const x0=Math.max(left,x(zone.start)),x1=Math.min(right,x(zone.end));
          ctx.fillStyle='#6b91c427';ctx.fillRect(x0,y(zone.high),x1-x0,y(zone.low)-y(zone.high));
        }
        for(const [index,bar] of points.entries()) {
          const pos=x(start+index),widthBar=Math.min(11,Math.max(1,spacing*0.63));
          ctx.strokeStyle=ctx.fillStyle=bar.close>=bar.open?colors.up:colors.down;
          ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(pos,y(bar.high));ctx.lineTo(pos,y(bar.low));ctx.stroke();
          ctx.fillRect(pos-widthBar/2,Math.min(y(bar.open),y(bar.close)),widthBar,Math.max(1,Math.abs(y(bar.close)-y(bar.open))));
        }
        for(const [series,tint] of overlaySeries)plotLine(series,y,tint);
        if(turns&&study) {
          ctx.save();ctx.beginPath();ctx.rect(left,16,plotWidth,mainHeight-18);ctx.clip();
          ctx.lineWidth=1.35;ctx.setLineDash([4,3]);ctx.strokeStyle='#4878b0';ctx.beginPath();
          study.turns.forEach((point,i)=>i?ctx.lineTo(x(point.index),y(point.price)):ctx.moveTo(x(point.index),y(point.price)));
          ctx.stroke();ctx.setLineDash([]);
          for(const point of study.turns) if(point.index>=start && point.index<end) {
            ctx.beginPath();ctx.fillStyle=point.type==='bottom'?colors.blue:colors.purple;ctx.arc(x(point.index),y(point.price),3,0,Math.PI*2);ctx.fill();
            label(point.type==='bottom'?'底':'顶',x(point.index),y(point.price)+(point.type==='bottom'?11:-11),colors.blue,'center',10);
          }
          for(const signal of study.signals.filter(s=>['底背离','顶背离'].includes(s.name)&&s.index>=start&&s.index<end)) {
            const bearish=signal.name==='顶背离';
            label(signal.name,Math.min(right-20,Math.max(left+20,x(signal.index))),y(signal.price)+(bearish?-22:22),bearish?'#a24837':colors.purple,'center',10);
          }
          ctx.restore();
        }
      }
      if(Number.isFinite(position?.cost)) {
        const raw=y(position.cost), level=Math.min(plotBottom-5,Math.max(36,raw));
        ctx.setLineDash([6,3]);ctx.strokeStyle='#b87820';ctx.beginPath();ctx.moveTo(left,level);ctx.lineTo(right,level);ctx.stroke();ctx.setLineDash([]);
        const cost=position.cost.toLocaleString('zh-CN',{minimumFractionDigits:4,maximumFractionDigits:4});
        const caption=`成本 ${cost}${raw<36?' ↑':raw>plotBottom-5?' ↓':''}`;
        ctx.fillStyle='#fff7e5';ctx.fillRect(left+2,level-15,Math.max(103,ctx.measureText(caption).width+12),14);
        label(caption,left+5,level-8,'#87530d');
      }
      for(const [i,trades] of tradeMarkers) {
        if(i<start||i>=end)continue;
        const point=bars[i], at=x(i);
        for(const side of ['buy','sell']) {
          if(!trades.some(trade=>trade.side===side))continue;
          const buy=side==='buy',tip=Math.max(32,Math.min(plotBottom-6,y(buy?(point.low??point.close):(point.high??point.close))+(buy?15:-15)));
          ctx.fillStyle=buy?colors.up:colors.down;ctx.fillRect(at-6,tip-6,12,12);
          label(buy?'B':'S',at,tip,'#fff','center',10);
        }
      }
      if(!isLine) {
        const snapshot=points.at(-1);
        ctx.setLineDash([3,3]);ctx.strokeStyle='#8da398';ctx.beginPath();ctx.moveTo(left,y(snapshot.close));ctx.lineTo(right,y(snapshot.close));ctx.stroke();ctx.setLineDash([]);
        ctx.fillStyle='#345d49';ctx.fillRect(right+1,y(snapshot.close)-7,Math.min(56,width-right-2),14);label(snapshot.close.toFixed(digits),right+4,y(snapshot.close),'#fff');
      }
      for(const [p,panel] of rows.entries()) {
        const top=mainHeight+p*subHeight,bottom=top+subHeight-(isLine?22:35);
        ctx.strokeStyle=colors.grid;ctx.beginPath();ctx.moveTo(left,top);ctx.lineTo(right,top);ctx.stroke();
        const readoutNode=panelReadouts[p];
        const values=indicatorValues(panel,index,active,study);
        if(readoutNode){
          readoutNode.style.top=`${top+2}px`;
          readoutNode.innerHTML=`<strong>${captions[panel]}</strong><span>${values.map(([key,value,tint])=>`<b style="color:${tint}">${key} ${value}</b>`).join('')}</span>`;
        }else{
          label(captions[panel],left+2,top+9,'#42594c',11);
          let labelX=left+2;
          for(const [key,value,tint] of values) {
            const text=`${key} ${value}`;
            label(text,labelX,top+23,tint, 'left',11);labelX+=ctx.measureText(text).width+12;
          }
        }
        const gridTop=top+33;
        if(panel==='VOL') {
          const max=Math.max(1,...points.map(bar=>bar.volume??0));
          const volY=grid(gridTop,bottom,0,max,2,num=>num>=10000?`${(num/10000).toFixed(1)}万`:Math.round(num));
          points.forEach((bar,i)=>{
            const up=isLine?bar.close>=(bars[start+i-1]?.close??bar.close):bar.close>=bar.open;
            ctx.fillStyle=up?'#d67a70':'#67a68f';const tip=volY(bar.volume??0);
            const barWidth=Math.max(1,Math.min(10,spacing*0.6));ctx.fillRect(x(start+i)-barWidth/2,tip,barWidth,bottom-tip);
          });
        } else if(panel==='MACD'&&study) {
          const border=Math.max(0.001,...[study.dif,study.dea,study.hist].flatMap(s=>s.slice(start,end).map(Math.abs)))*1.16;
          const macdY=grid(gridTop,bottom,-border,border,2,value=>value.toFixed(2));
          for(let i=start;i<end;i++) {
            const value=study.hist[i],a=macdY(value), b=macdY(0);
            const barWidth=Math.max(1,Math.min(8,spacing*0.6));ctx.fillStyle=value>=0?'#d67a70':'#67a68f';ctx.fillRect(x(i)-barWidth/2,Math.min(a,b),barWidth,Math.max(1,Math.abs(a-b)));
          }
          plotLine(study.dif,macdY,colors.amber);plotLine(study.dea,macdY,colors.purple);
          for(const signal of study.signals) if(signal.index>=start&&signal.index<end&&signal.name==='MACD金叉') {
            ctx.beginPath();ctx.arc(x(signal.index),macdY(study.dif[signal.index]),2.6,0,Math.PI*2);ctx.fillStyle=colors.blue;ctx.fill();
          }
          ctx.save();ctx.beginPath();ctx.rect(left,top+31,plotWidth,bottom-top-30);ctx.clip();
          for(const signal of study.signals) if((signal.name==='底背离'||signal.name==='顶背离')&&signal.index>=start&&signal.index<end) {
            const bearish=signal.name==='顶背离',tint=bearish?'#a24837':'#704293';
            const pos=x(signal.index), tip=macdY(study.dif[signal.index]);
            const old=macdY(study.dif[signal.from]);
            ctx.strokeStyle=tint;ctx.lineWidth=1.15;ctx.setLineDash([3,2]);ctx.beginPath();ctx.moveTo(x(signal.from),old);ctx.lineTo(pos,tip);ctx.stroke();ctx.setLineDash([]);
            ctx.fillStyle=tint;ctx.beginPath();ctx.arc(pos,tip,2.6,0,Math.PI*2);ctx.fill();
            const labelX=Math.min(right-20,Math.max(left+20,pos));
            const labelY=Math.max(top+39,Math.min(bottom-7,tip+(bearish?-12:12)));
            ctx.fillStyle='rgba(255,255,255,.88)';ctx.fillRect(labelX-16,labelY-6,32,12);
            label(signal.name,labelX,labelY,tint,'center',10);
          }
          ctx.restore();
        } else if(panel==='RSI'&&study) {
          const rsiY=grid(gridTop,bottom,0,100,2,value=>Math.round(value));
          plotLine(study.rsi,rsiY,colors.blue,1.3);
        } else if(panel==='KDJ'&&study) {
          const values=study.kdj.slice(start,end).map(item=>item.j);
          const kdjY=grid(gridTop,bottom,Math.min(0,...values),Math.max(100,...values),2,value=>Math.round(value));
          ['k','d','j'].forEach((key,i)=>plotLine(study.kdj.map(item=>item[key]),kdjY,[colors.amber,colors.blue,colors.purple][i]));
        } else if(study) {
          const series=panel==='DMI'?['plus','minus','adx'].map(key=>study.dmi.map(value=>value[key]))
            :panel==='PPO'?[study.ppo,study.ppoSignal]:panel==='VRATIO'?[study.volRatio]:[study[panel.toLowerCase()]];
          const values=series.flatMap(line=>line.slice(start,end).filter(Number.isFinite));
          const fixed=['WR','MFI','DMI','PSY'].includes(panel);
          const bounds=panel==='CMO'?[-100,100]:fixed?[0,100]:[Math.min(0,...values),Math.max(0,...values)];
          if(bounds[0]===bounds[1])bounds[1]+=1;
          const yIndicator=grid(gridTop,bottom,...bounds,2,value=>Math.abs(value)>10000?`${(value/10000).toFixed(1)}万`:value.toFixed(1));
          series.forEach((line,i)=>plotLine(line,yIndicator,[colors.blue,colors.amber,colors.purple][i],1.35));
        }
      }
      const dateCount=width<520?4:7;
      const multiday=!isLine&&points[0].time.includes(' ')&&points[0].time.slice(0,10)!==points.at(-1).time.slice(0,10);
      for(let n=0;!isLine&&n<dateCount;n++) {
        const i=Math.min(end-1,start+Math.round((end-start-1)*n/(dateCount-1)));
        const value=bars[i].time;
        const caption=multiday?value.slice(5):value.includes(' ')?value.slice(11):value.slice(5);
        const edge=multiday?33:12;
        label(caption,Math.min(right-edge,Math.max(left+edge,x(i))),height-11,colors.text,'center');
      }
      if(hover!==null&&hover>=start&&hover<end) {
        ctx.setLineDash([4,3]);ctx.strokeStyle='#64756e';ctx.beginPath();ctx.moveTo(x(hover),plotTop);ctx.lineTo(x(hover),height-(isLine?10:23));ctx.stroke();ctx.setLineDash([]);
        if(hoverY>=plotTop&&hoverY<=plotBottom) {
          ctx.setLineDash([4,3]);ctx.beginPath();ctx.moveTo(left,hoverY);ctx.lineTo(right,hoverY);ctx.stroke();ctx.setLineDash([]);
          const axis=low-pad+(high-low+2*pad)*(plotBottom-hoverY)/(plotBottom-plotTop);
          ctx.fillStyle='#526258';ctx.fillRect(right,hoverY-7,width-right,14);label(fmt(axis,digits),right+4,hoverY,'#fff');
        }
      }
      const previous=isLine?previousPrice:bars[index-1]?.close;
      const change=previous>0?active.close-previous:null;
      const percent=previous>0?100*change/previous:null;
      const fields=isLine?[['现价',fmt(active.close,digits)],['均价',fmt(active.average,digits)]]:[['开',fmt(active.open,digits)],['高',fmt(active.high,digits)],['低',fmt(active.low,digits)],['收',fmt(active.close,digits)]];
      fields.push(['涨跌',signed(change,digits),change],['涨幅',Number.isFinite(percent)?`${signed(percent)}%`:'—',percent],['成交量',compact(active.volume)]);
      if(Number.isFinite(active.amount))fields.push(['成交额',compact(active.amount)]);
      readout.textContent=`${active.time}   ${fields.map(([key,value])=>`${key} ${value}`).join('   ')}`;
      if(tooltip) {
        tooltip.hidden=hover===null||hover<start||hover>=end;
        if(!tooltip.hidden) {
          const relatedGaps=visibleGaps.filter(gap=>index>=gap.index&&(gap.filledIndex===null||index<=gap.filledIndex));
          const gapFields=relatedGaps.map(gap=>[gap.direction==='up'?'向上跳空':'向下跳空',`${fmt(gap.low,digits)} – ${fmt(gap.high,digits)} · ${gap.filledIndex===index?'本 K 回补':'当时未回补'}`]);
          const markup=`<strong>${e(isLine&&sessionDate?`${sessionDate} ${active.time}`:active.time)}</strong><dl>${fields.map(([key,value,change])=>`<div><dt>${key}</dt><dd class="${change>0?'pos':change<0?'neg':''}">${value}</dd></div>`).join('')}${gapFields.map(([key,value])=>`<div><dt>${key}</dt><dd>${value}</dd></div>`).join('')}${(tradeMarkers.get(index)??[]).map(trade=>`<div><dt>${trade.side==='buy'?'B 买入':'S 卖出'}</dt><dd>${fmt(trade.price,digits)} · ${trade.shares}股</dd></div>`).join('')}</dl>`;
          if(tooltip.innerHTML!==markup)tooltip.innerHTML=markup;
          positionTooltip(width,height);
        }
      }
      if(gapSummary) {
        const up=visibleGaps.filter(gap=>gap.direction==='up'),down=visibleGaps.filter(gap=>gap.direction==='down');
        const open=gap=>gap.filledIndex===null||gap.filledIndex>=end;
        gapSummary.textContent=visibleGaps.length?`跳空缺口 ${visibleGaps.length} 处 · 向上 ${up.length}（未回补 ${up.filter(open).length}） · 向下 ${down.length}（未回补 ${down.filter(open).length}）`:'当前可见区间无跳空缺口';
        gapSummary.hidden=!showGaps||isLine;
      }
    }
    const wheel=event=>{
      if(isLine||Math.abs(event.deltaY)<1)return;
      event.preventDefault();visible=Math.max(Math.min(22,bars.length),Math.min(bars.length,Math.round(visible*(event.deltaY>0?1.16:0.86))));
      offset=Math.max(0,Math.min(offset,bars.length-visible));save();draw();
    };
    const move=event=>{
      if(!geometries)return;
      const rect=canvas.getBoundingClientRect();
      if(drag&&!isLine){offset=Math.max(0,Math.min(bars.length-visible,drag.offset+Math.round((event.clientX-drag.x)/geometries.spacing)));save();}
      const {left,right,start,end,spacing}=geometries;
      const x=event.clientX-rect.left;
      hoverX=x;
      hoverY=event.clientY-rect.top;
      hover=null;
      if(x>=left&&x<=right) {
        const offset=(x-left)/spacing;
        if(!isLine)hover=Math.max(start,Math.min(end-1,start+Math.floor(offset)));
        else if(offset<=slots.at(-1)+2) {
          const next=slots.findIndex(slot=>slot>=offset);
          hover=next===-1?end-1:next>0&&offset-slots[next-1]<slots[next]-offset?next-1:next;
        }
      }
      draw();
    };
    const down=event=>{if(!isLine && event.pointerType==='mouse'){drag={offset,x:event.clientX};canvas.setPointerCapture(event.pointerId);}if(event.pointerType!=='mouse')move(event);};
    const up=()=>{drag=null;};
    const leave=()=>{hover=null;draw();};
    canvas.addEventListener('wheel',wheel,{passive:false});canvas.addEventListener('pointermove',move);
    canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);canvas.addEventListener('pointerleave',leave);
    const resized=new ResizeObserver(draw);resized.observe(canvas);draw();
    cleanup=()=>{resized.disconnect();canvas.removeEventListener('wheel',wheel);canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerdown',down);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointercancel',up);canvas.removeEventListener('pointerleave',leave);};
    return {update(next,reference,date,metrics=null){
      const hoveredTime=date===sessionDate&&hover!==null?bars[hover]?.time:null;
      const rightTime=!isLine&&offset?bars.at(-1-offset)?.time:null;
      bars=next;previousPrice=reference;sessionDate=date;study=metrics;
      prepare();
      if(rightTime&&bars.length){
        const right=bars.findLastIndex(bar=>bar.time<=rightTime);
        offset=Math.max(0,Math.min(bars.length-visible,bars.length-1-right));
        save();
      }
      const hoveredIndex=hoveredTime?bars.findIndex(row=>row.time===hoveredTime):-1;
      hover=hoveredIndex<0?null:hoveredIndex;
      draw();
    }};
  }
  return {mount,panels,sessionSlot,findGaps,release:()=>cleanup()};
})();

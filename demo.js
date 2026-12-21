const Demo = (() => {
  const industries = [
    {name:'机器人',short:'机器人', names:['智造样本','灵动样本','精驱样本','传感样本','智控样本','工装样本','精工样本','机电样本','智臂样本','动力样本'],up:[4.36,3.48,2.82,4.92,2.23,1.66,1.28,0.42,-0.28,-0.74],volume:[3.28,2.36,2.14,1.91,1.7,1.2,0.8,1,0.6,1.1],wins:[0,2,4],full:12,profit:8},
    {name:'算力基建',short:'算力',names:['云算样本','光链样本','存储样本','互联样本','云端样本','数通样本','节点样本','底座样本','引擎样本'],up:[3.72,3.06,2.52,1.68,1.44,0.82,0.12,-0.24,-0.62],volume:[2.84,2.62,2.18,1.62,1.28,1.6,0.7,0.9,1.12],wins:[0,3,5],full:11,profit:7},
    {name:'低空经济',short:'低空',names:['航行样本','空域样本','飞控样本','航空样本','导航样本','旋翼样本','遥感样本','观测样本'],up:[5.18,3.24,2.76,2.41,1.62,0.22,-0.44,-0.94],volume:[3.26,2.84,2.24,1.4,1.8,1,1.1,0.7],wins:[0,2],full:8,profit:4},
    {name:'固态电池',short:'电池',names:['固电样本','电解样本','新材样本','储能样本','电芯样本','电极样本','材料样本','新能源样本'],up:[2.82,2.45,1.44,1.1,0.64,-0.22,-0.78,-1.12],volume:[2.48,2,1.54,1.01,1.2,0.8,0.7,0.68],wins:[0,1],full:4,profit:3},
    {name:'半导体设备',short:'半导体',names:['蚀刻样本','晶圆样本','封装样本','薄膜样本','真空样本','微测样本','光罩样本','微电子样本'],up:[10,4.15,2.21,1.35,0.54,-0.36,-1.02,-2],volume:[5.4,2.56,1.98,1.2,1.03,0.84,0.91,1.1],wins:[0,1],full:10,profit:6},
    {name:'医药创新',short:'医药',names:['医创样本','医研样本','生物样本','靶向样本','诊断样本','试剂样本','临床样本','合成样本'],up:[1.92,1.25,0.78,0.22,-0.47,-0.97,-1.27,-2.08],volume:[1.4,1.1,1.2,0.83,0.6,1.01,0.82,1.1],wins:[0],full:9,profit:5}
  ];
  const round=x=>Math.round(x*100)/100;
  const stocks=[];
  const history=[];
  industries.forEach((industry,groupIndex)=>{
    industry.names.forEach((name,i)=>{
      const prev=round(12.8+i*2.18+groupIndex*4.56);
      const annualLimit = i===5 && groupIndex===1 ? 0.20 : 0.10;
      const limit=round(prev*(1+annualLimit));
      const gap=industry.up[i];
      const amount=round(325 + (i%3)*187 + groupIndex*96 + Math.max(gap,0)*111);
      stocks.push({code:`99${String(groupIndex*100+i+1).padStart(4,'0')}`,name,theme:industry.name,prev,limit,
        price:gap===10 ? limit : round(prev*(1+gap/100)),amount,avg:round(amount/industry.volume[i]),
        dayAmount:round(amount/([0.096,0.089,0.081,0.081,0.054,0.046,0.028,0.02][i%8])),
        excluded:false,prevStatus:industry.wins.includes(i) ? '涨停' : i===7 && groupIndex%2===0 ? '跌停' : '普通'});
    });
    const total=groupIndex===3 ? 5 : 12;
    for (let i=0;i<total;i++) {
      const isFull=i<industry.full;
      const exitDate=['2026-11-12','2026-11-13','2026-11-17','2026-11-18'][i%4];
      const entryDate=['2026-11-11','2026-11-12','2026-11-16','2026-11-17'][i%4];
      const exit=isFull?'全部成交':i%3===0?'部分成交':i%3===1?'未成交':'全天停牌';
      history.push({entryDate,exitDate,code:`998${String(groupIndex*100+i+1).padStart(3,'0')}`,theme:industry.name,entry:'已成交',bought:100,cost:1250+i*40,exit,
        sold:isFull?100:exit==='部分成交'?40:0,net:isFull ? (1250+i*40)*(i<industry.profit?1.035:0.98) : exit==='部分成交'?472:0});
    }
  });
  history.push({entryDate:'2026-11-26',exitDate:'',code:'999951',theme:'机器人',entry:'未成交',exit:'',bought:null,cost:null,sold:null,net:null});
  return {snapshot:{date:'2026-12-01',time:'09:27:16',stocks,source:'演示行情'},history,shorts:Object.fromEntries(industries.map(item=>[item.name,item.short]))};
})();

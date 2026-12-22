const PersonalBackup=(() => {
  const feeSettingsKey='research-trading-fees-v1';
  const keys=[storageKey,'research-portfolio-v1','research-portfolio-archives-v1','research-dashboard-v1',feeSettingsKey];
  const format='preopen-desk-backup';
  const isObject=row=>!!row&&typeof row==='object'&&!Array.isArray(row);
  const validFavorite=row=>isObject(row)&&typeof row.code==='string'&&typeof row.name==='string'&&(row.addedAt==null||typeof row.addedAt==='string');
  const tradeBase=row=>isObject(row)&&typeof row.id==='string'&&typeof row.symbol==='string'&&Number.isFinite(row.created)&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(row.time??'');
  const validFee=row=>(row.feeMode===undefined||['huaxin','actual'].includes(row.feeMode))&&['stampDuty','transferFee'].every(key=>row[key]===undefined||Number.isFinite(row[key])&&row[key]>=0);
  const validators={
    [storageKey]:row=>isObject(row)&&isObject(row.rules)&&isObject(row.saved)&&['demo','real'].every(mode=>isObject(row.saved[mode])&&Object.values(row.saved[mode]).every(validFavorite))&&Array.isArray(row.history),
    'research-portfolio-v1':rows=>Array.isArray(rows)&&rows.every(row=>tradeBase(row)&&validFee(row)&&['buy','sell'].includes(row.side)&&Number.isFinite(row.price)&&row.price>0&&Number.isSafeInteger(row.shares)&&row.shares>0&&Number.isFinite(row.fee)&&row.fee>=0&&(row.commission===undefined||Number.isFinite(row.commission)&&row.commission>=0)&&(row.commissionRate===undefined||Number.isFinite(row.commissionRate)&&row.commissionRate>=0&&row.commissionRate<=100)&&(row.otherFee===undefined||Number.isFinite(row.otherFee)&&row.otherFee>=0)),
    'research-portfolio-archives-v1':rows=>Array.isArray(rows)&&rows.every(row=>tradeBase(row)&&row.side==='archive'),
    'research-dashboard-v1':row=>isObject(row)&&(row.watch==null||isObject(row.watch))&&(row.rules==null||Array.isArray(row.rules))&&(row.events==null||Array.isArray(row.events)),
    [feeSettingsKey]:row=>isObject(row)&&Number.isFinite(row.commissionRate)&&row.commissionRate>=0&&row.commissionRate<=100
  };
  function read(){
    return Object.fromEntries(keys.map(key=>[key,JSON.parse(localStorage.getItem(key))]));
  }
  function exportBackup(records=read()){
    const createdAt=new Date().toISOString();
    const json=JSON.stringify({format,version:1,createdAt,records},null,2);
    const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;
    link.download=`盘前研究台-个人备份-${createdAt.slice(0,10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function restoreBackup(file){
    if(!file?.size||file.size>16*1024*1024)throw Error('请选择小于 16 MB 的个人备份 JSON。');
    let backup;
    try{backup=JSON.parse((await file.text()).replace(/^\uFEFF/,''));}
    catch{throw Error('备份文件无法读取。');}
    apply(backup);
  }
  function apply(backup){
    const requiredKeys=keys.filter(key=>key!==feeSettingsKey);
    if(backup?.format!==format||backup.version!==1||!isObject(backup.records)||
       !requiredKeys.every(key=>Object.hasOwn(backup.records,key)&&(backup.records[key]===null||validators[key](backup.records[key])))||
       Object.hasOwn(backup.records,feeSettingsKey)&&backup.records[feeSettingsKey]!==null&&!validators[feeSettingsKey](backup.records[feeSettingsKey])){
      throw Error('备份格式或数据不完整。请选择从本网站导出的备份。');
    }
    Portfolio.summarize(backup.records['research-portfolio-v1']??[],backup.records['research-portfolio-archives-v1']??[]);
    const previous=new Map(keys.map(key=>[key,localStorage.getItem(key)]));
    function write(key,value){
      if(value===null)localStorage.removeItem(key);
      else localStorage.setItem(key,value);
    }
    try{
      for(const key of keys)if(Object.hasOwn(backup.records,key)&&backup.records[key]===null)localStorage.removeItem(key);
      const changes=keys.filter(key=>Object.hasOwn(backup.records,key)&&backup.records[key]!==null).map(key=>[key,JSON.stringify(backup.records[key])]);
      changes.sort(([a,x],[b,y])=>(x.length-(previous.get(a)?.length??0))-(y.length-(previous.get(b)?.length??0)));
      for(const [key,value] of changes)write(key,value);
    }catch{
      for(const key of keys)localStorage.removeItem(key);
      for(const [key,value] of previous)write(key,value);
      throw Error('浏览器空间不足，已保留原记录。');
    }
  }
  for(const trigger of document.querySelectorAll('[data-backup-open]')){
    trigger.addEventListener('click',()=>{
      showDialog('迁移个人数据','换电脑或浏览器时，可用个人备份恢复现有记录。',`
        <div class="personal-backup">
          <p>备份包含自选、成交、持仓归档、佣金费率、告警和选股设置。文件中含个人交易记录，请自行保管。</p>
          <div>${button('下载个人备份','download','type="button" data-backup-export','primary')}</div>
          <form id="personal-restore" class="personal-backup">
            <label>选择个人备份 <input name="backup" type="file" accept=".json,application/json" required></label>
            <label><input name="replace" type="checkbox" required> 用该备份替换这个浏览器当前的个人记录</label>
            <div>${button('恢复备份','upload','type="submit"')}</div>
            <p role="status" id="personal-restore-status"></p>
          </form>
        </div>`);
    });
  }
  dialog.addEventListener('click',event=>{
    if(!event.target.closest('[data-backup-export]'))return;
    try{exportBackup();notify('已下载个人数据备份。');}
    catch{notify('个人数据读取出错，无法生成备份。');}
  });
  dialog.addEventListener('submit',async event=>{
    if(event.target.id!=='personal-restore')return;
    event.preventDefault();
    const form=event.target;
    const submit=form.querySelector('button[type="submit"]');
    const status=form.querySelector('#personal-restore-status');
    if(!form.elements.replace.checked)return;
    submit.disabled=true;
    try{await restoreBackup(form.elements.backup.files[0]);location.reload();}
    catch(error){status.textContent=error.message;submit.disabled=false;}
  });
  return {read,exportBackup,apply,format,keys};
})();

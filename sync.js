(() => {
  const service=document.querySelector('meta[name="desk-cloud"]')?.content;
  const launch=document.querySelector('[data-sync-open]');
  const label=document.querySelector('#sync-label');
  if(!service||sampleSite||!window.isSecureContext||location.protocol==='file:')return;
  const deviceKey='research-sync-device-v1';
  const local=location.origin==='http://127.0.0.1:60391'||location.origin==='http://localhost:60391';
  const encoder=new TextEncoder();
  const endpoint=new URL('notebook',service);
  let busy=false, timer, conflict=null, message='',lastChecked=0;
  function device(){
    try{return JSON.parse(localStorage.getItem(deviceKey));}catch{return null;}
  }
  const snapshot=()=>JSON.stringify(PersonalBackup.read());
  const empty=records=>PersonalBackup.keys.every(name=>records[name]===null);
  function base64(bytes){
    let binary='';
    for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  }
  function decode(value){
    return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  }
  async function hash(text){
    return base64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text))));
  }
  async function encrypt(code,version,plain){
    const key=await crypto.subtle.importKey('raw',decode(code),'AES-GCM',false,['encrypt']);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const options={name:'AES-GCM',iv,additionalData:encoder.encode('desk-v1/'+version)};
    const bytes=new Uint8Array(await crypto.subtle.encrypt(options,key,encoder.encode(plain)));
    const joined=new Uint8Array(iv.length+bytes.length);
    joined.set(iv);
    joined.set(bytes,12);
    return base64(joined);
  }
  async function decrypt(code,row){
    const key=await crypto.subtle.importKey('raw',decode(code),'AES-GCM',false,['decrypt']);
    const bytes=decode(row.ciphertext);
    const options={name:'AES-GCM',iv:bytes.slice(0,12),additionalData:encoder.encode('desk-v1/'+row.version)};
    const plain=await crypto.subtle.decrypt(options,key,bytes.slice(12));
    return new TextDecoder().decode(plain);
  }
  async function request(code,version,body){
    const headers={Authorization:'Bearer '+await hash('desk-sync:'+code)};
    if(version!=null)headers[body?'If-Match':'If-None-Match']='"'+version+'"';
    const response=await fetch(endpoint,{method:body?'PUT':'GET',body,headers,cache:'no-store',
      credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});
    if(response.status===304)return null;
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'同步失败，请重试。');
    if(!Number.isSafeInteger(result.version)||result.version<0)throw Error('同步版本无效。');
    return result;
  }
  function status(title,detail,state=''){
    label.textContent=title;
    launch.dataset.state=state;
    launch.title=detail;
    message=detail;
    const notice=dialog.querySelector('[data-sync-status]');
    if(notice)notice.textContent=message;
  }
  function summarize(records){
    return '自选 '+Object.keys(records[storageKey]?.saved?.real??{}).length+' 只 · 成交 '+(records['research-portfolio-v1']?.length??0)+' 笔';
  }
  function show(){
    const paired=device()?.code;
    const buttonFor=(name,title,style='white')=>button(title,'swap','type="button" data-pair="'+name+'"',style);
    let actions='';
    if(conflict){
      actions='<p class="sync-details">其他设备也修改了记录，请核对后选择。替换前会下载被替换版本的备份。</p>'+
        '<p>本机　'+summarize(PersonalBackup.read())+'</p><p>云端　'+summarize(JSON.parse(conflict.plain))+' · '+e(new Date(conflict.row.updated).toLocaleString('zh-CN'))+'</p>'+
        '<div class="sync-actions">'+buttonFor('receive','使用云端记录','primary')+buttonFor('send','使用本机记录')+buttonFor('cancel','稍后处理')+'</div>';
    }else if(paired){
      actions='<p class="sync-details">'+summarize(PersonalBackup.read())+' · 云端版本 '+device().version+'</p>'+
        '<div class="sync-actions">'+buttonFor('refresh','立即同步','primary')+buttonFor('copy','复制配对码')+buttonFor('reveal','查看配对码')+'</div>'+
        '<input aria-label="本机配对码" readonly hidden autocomplete="off">'+
        '<p>在自己的另一台设备打开网站，点击「个人同步」并粘贴配对码。持有码可读写账本，请妥善保管。</p>'+
        '<div>'+buttonFor('unlink','断开此设备')+'</div>';
    }else{
      actions='<p class="sync-details">在原电脑的「个人同步」中复制配对码，粘贴到这里即可连接。</p>'+
        (local?'<div>'+buttonFor('local','连接这台电脑的账本','primary')+'</div>':'')+
        '<form id="pair-form" class="sync-panel"><label>配对码<input name="pair" type="password" required autocomplete="off" placeholder="粘贴原设备的配对码"></label>'+
        '<div>'+button('连接并同步','swap','type="submit"','primary')+'</div></form>';
    }
    showDialog('个人同步','自选、成交、持仓归档、佣金、告警和选股设置在设备端加密。','<div class="sync-panel">'+actions+
      '<p role="status" data-sync-status>'+e(message)+'</p><div>'+button('下载本机备份','download','type="button" data-backup-export')+'</div></div>');
  }
  function refreshView(){
    data=load();
    if(publicPage)data.mode='real';
    Portfolio.reload();
    Research.reload();
    recalculate();
    render();
    Screener.scopeChanged();
    Terminal.scopeChanged();
    Funds.scopeChanged();
  }
  function accepted(code,row,digest){
    localStorage.setItem(deviceKey,JSON.stringify({code,version:row.version,digest}));
    lastChecked=Date.now();
    conflict=null;
    status('已同步','上次检查 '+Live.localClock(lastChecked)+' · 云端版本 '+row.version,'ok');
  }
  function receive(code,row,plain,digest){
    const records=JSON.parse(plain);
    if(!PersonalBackup.keys.every(key=>Object.hasOwn(records,key)))throw Error('云端数据缺项。');
    PersonalBackup.apply({format:PersonalBackup.format,version:1,records});
    accepted(code,row,digest);
    refreshView();
  }
  async function send(code,version,plain,digest){
    const body=await encrypt(code,version+1,plain);
    const result=await request(code,version,body);
    accepted(code,result,digest);
  }
  function editing(){
    return (dialog.open&&!dialog.querySelector('.sync-panel'))||document.activeElement?.matches('#panel input,#panel textarea,#panel select');
  }
  async function sync(code,force=false){
    if(busy||conflict)return;
    const saved=device();
    code=code||saved?.code;
    if(!code)return;
    busy=true;
    try {
      if(!/^[A-Za-z0-9_-]{43}$/.test(code)||base64(decode(code))!==code)throw Error('请粘贴完整配对码。');
      const original=snapshot();
      const digest=await hash(original);
      const paired=saved?.code===code;
      const dirty=paired&&digest!==saved.digest;
      if(!force&&!dirty&&Date.now()-lastChecked<12000)return;
      if(dirty||force)status('同步中','正在核对云端版本…');
      const row=await request(code,paired?saved.version:null);
      if(snapshot()!==original||JSON.stringify(saved)!==JSON.stringify(device()))return;
      if(!row||row.version===0){
        if(dirty||!paired&&!empty(JSON.parse(original))){
          await send(code,row?.version??saved.version,original,digest);
        }else accepted(code,row??saved,digest);
      }else{
        const plain=await decrypt(code,row);
        const remoteDigest=await hash(plain);
        if(snapshot()!==original||JSON.stringify(saved)!==JSON.stringify(device()))return;
        if(remoteDigest===digest)accepted(code,row,digest);
        else if(dirty||!paired&&!empty(JSON.parse(original))){
          conflict={code,row,plain};
          status('同步待确认','两个版本均已保留，请选择要同步的记录。','error');
        }else if(editing()){
          status('等待同步','请先完成当前编辑。');
          return;
        }else receive(code,row,plain,remoteDigest);
      }
      if(dialog.open&&dialog.querySelector('.sync-panel')&&(!paired||conflict||dirty||row))show();
    }catch(error){
      lastChecked=Date.now();
      const reason=/[\u4e00-\u9fff]/.test(error.message)?error.message:'连接失败，原记录保存在本机。请检查网络后重试。';
      status('同步待重试',reason,'error');
    }finally{busy=false;}
  }
  async function resolve(choice){
    if(busy||!conflict)return;
    busy=true;
    const {code,row,plain}=conflict;
    try{
      const original=snapshot();
      const useRemote=choice==='receive';
      const digest=await hash(useRemote?plain:original);
      if(original!==snapshot())throw Error('记录刚有变化，请重新核对。');
      PersonalBackup.exportBackup(JSON.parse(useRemote?original:plain));
      if(useRemote)receive(code,row,plain,digest);
      else await send(code,row.version,original,digest);
      show();
    } catch(error){
      status('同步待重试',error.message,'error');
      if(error.message.includes('其他设备已更新'))conflict=null;
      show();
    }finally{busy=false;}
  }
  async function connectLocal(){
    try{
      const res=await fetch('/api/local-pair',{headers:{'X-Desk-Pair':'local'},cache:'no-store'});
      if(!res.ok)throw Error();
      const {code}=await res.json();
      await sync(code,true);
    }catch{status('个人同步','请使用原电脑复制的配对码连接。');}
  }
  launch.hidden=false;
  launch.addEventListener('click',show);
  dialog.addEventListener('submit',event=>{
    if(event.target.id!=='pair-form')return;
    event.preventDefault();
    void sync(event.target.elements.pair.value.trim(),true);
  });
  dialog.addEventListener('click',async event=>{
    const action=event.target.closest('[data-pair]')?.dataset.pair;
    if(!action||busy)return;
    if(action==='local')return connectLocal();
    if(action==='refresh')return sync(null,true);
    if(action==='send'||action==='receive')return resolve(action);
    if(action==='cancel'){dialog.close();return;}
    if(action==='unlink'){
      if(!confirm('断开后，本浏览器会保留已有的自选和账本。确定断开？'))return;
      localStorage.setItem(deviceKey,JSON.stringify({disconnected:true}));
      status('个人同步','已断开自动同步。');
      show();
      return;
    }
    if(action==='copy'){
      try{await navigator.clipboard.writeText(device().code);notify('配对码已复制，请在自己的设备上粘贴。');return;}
      catch{ /* Offer manual selection. */ }
    }
    const input=dialog.querySelector('input[readonly]');
    input.value=device().code;
    input.hidden=false;
    input.select();
  });
  function changed(){
    if(!device()?.code)return;
    clearTimeout(timer);
    timer=setTimeout(()=>void sync(null,true),450);
  }
  window.addEventListener('desk-saved',changed);
  window.addEventListener('storage',event=>{
    if(PersonalBackup.keys.includes(event.key)&&!editing())refreshView();
    if(event.key===deviceKey&&!device()?.code)status('个人同步','已断开自动同步。');
  });
  document.addEventListener('visibilitychange',()=>void sync(null,true));
  setInterval(()=>{if(!document.hidden&&device()?.code)void sync();},4000);
  if(device()?.code)void sync(null,true);
  else if(local&&!device()?.disconnected)void connectLocal();
})();

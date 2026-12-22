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
  async function request(code,version,body,method=body?'PUT':'GET'){
    const headers={Authorization:'Bearer '+await hash('desk-sync:'+code)};
    if(version!=null)headers[body?'If-Match':'If-None-Match']='"'+version+'"';
    const response=await fetch(endpoint,{method,body,headers,cache:'no-store',
      credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});
    if(response.status===304)return null;
    // A retry after a lost creation response must open the same ledger.
    if(method==='POST'&&response.status===409)return request(code);
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'同步失败，请重试。');
    if(!Number.isSafeInteger(result.version)||result.version<0)throw Error('同步版本无效。');
    if(method==='POST'&&result.version!==1)throw Error('同步版本无效。');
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
    const entries=records['research-portfolio-v1']??[];
    const book=Portfolio.summarize(entries,records['research-portfolio-archives-v1']??[]);
    const holdings=[...book.holdings.values()].filter(item=>item.shares>0).length;
    return '持仓 '+holdings+' 只 · 成交 '+entries.length+' 笔 · 自选 '+Object.keys(records[storageKey]?.saved?.real??{}).length+' 只';
  }
  function show(){
    const saved=device();
    const records=PersonalBackup.read();
    const buttonFor=(name,title,style='white')=>button(title,'swap','type="button" data-pair="'+name+'"',style);
    let actions='';
    if(conflict){
      const remote=JSON.parse(conflict.plain);
      actions='<p class="sync-details">两边记录有差异，请选择要保留的版本。替换前会下载另一份记录的备份。</p>'+
        '<p>本机　'+summarize(records)+'</p><p>云端　'+summarize(remote)+'<br>'+e(new Date(conflict.row.updated).toLocaleString('zh-CN'))+'</p>'+
        '<div class="sync-actions">'+(empty(remote)?'':buttonFor('receive','使用云端记录','primary'))+
        (empty(records)?'':buttonFor('send','使用本机记录'))+buttonFor('cancel','稍后处理')+'</div>';
    }else if(saved?.code){
      actions='<p class="sync-details">'+summarize(records)+' · <span class="sync-version">云端版本 '+e(saved.version)+'</span></p>'+
        '<label><strong>本机配对码</strong><textarea rows="2" aria-label="本机配对码" readonly autocomplete="off" spellcheck="false"></textarea></label>'+
        '<div class="sync-actions">'+buttonFor('copy','复制配对码','primary')+buttonFor('refresh','立即同步')+'</div>'+
        '<p>在另一台设备打开「个人同步」，粘贴此码后点「连接并同步」。持码人可查看和修改账本，请只在自己的设备间传递。</p>'+
        '<div>'+buttonFor('unlink','断开此设备')+'</div>';
    }else{
      const create='<section class="sync-details"><strong>首次配对</strong><p>在记录最全的设备生成一次，其他设备用同一个码连接。</p>'+
        '<div class="sync-actions">'+buttonFor('create',saved?.pending?'重试生成配对码':'生成配对码',empty(records)?'white':'primary')+
        (local?buttonFor('local','连接本机原账本'):'')+'</div></section>';
      const join='<form id="pair-form" class="sync-panel"><label><strong>已有配对码</strong>'+
        '<input name="pair" type="password" required autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="粘贴另一台设备的配对码"></label>'+
        '<div>'+button('连接并同步','swap','type="submit"',empty(records)?'primary':'white')+'</div></form>';
      actions='<p>本机　'+summarize(records)+'</p>'+(empty(records)?join+create:create+join);
    }
    showDialog('个人同步','自选、成交、持仓归档、佣金、告警和选股设置在设备端加密。','<div class="sync-panel">'+
      '<p role="status" data-sync-status>'+e(message)+'</p>'+actions+
      '<div>'+button('下载本机备份','download','type="button" data-backup-export')+'</div></div>');
    const field=dialog.querySelector('textarea[readonly]');
    if(field)field.value=saved.code;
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
    status('已同步','已同步 · 上次检查 '+Live.localClock(lastChecked),'ok');
  }
  function receive(code,row,plain,digest){
    const records=JSON.parse(plain);
    if(!PersonalBackup.keys.every(key=>Object.hasOwn(records,key)))throw Error('云端数据缺项。');
    PersonalBackup.apply({format:PersonalBackup.format,version:1,records});
    accepted(code,row,digest);
    refreshView();
  }
  async function send(code,version,plain,digest){
    const before=localStorage.getItem(deviceKey);
    const body=await encrypt(code,version+1,plain);
    if(before!==localStorage.getItem(deviceKey)||snapshot()!==plain)throw Error('本机记录刚有变化，请重新核对。');
    const result=await request(code,version,body);
    if(before===localStorage.getItem(deviceKey))accepted(code,result,digest);
  }
  function editing(){
    return (dialog.open&&!dialog.querySelector('.sync-panel'))||document.activeElement?.matches('#panel input,#panel textarea,#panel select');
  }
  async function sync(code,force=false,creating=false){
    if(busy||conflict)return;
    let saved=device();
    if(creating&&saved?.code)return show();
    if(!creating&&!code&&!saved?.code)return;
    busy=true;
    try {
      if(creating){
        // Persist the pending code first, so a retry can recover a completed POST.
        code=saved?.pending||base64(crypto.getRandomValues(new Uint8Array(32)));
        saved={pending:code};
        localStorage.setItem(deviceKey,JSON.stringify(saved));
      }else code=code||saved.code;
      if(!/^[A-Za-z0-9_-]{43}$/.test(code)||base64(decode(code))!==code)throw Error('请粘贴完整配对码。');
      const original=snapshot();
      const digest=await hash(original);
      const paired=saved?.code===code;
      const dirty=paired&&digest!==saved.digest;
      if(!force&&!dirty&&Date.now()-lastChecked<12000)return;
      let row;
      if(creating){
        status('生成中','正在加密并保存本机记录…');
        row=await request(code,null,await encrypt(code,1,original),'POST');
        if(JSON.stringify(saved)!==JSON.stringify(device()))return;
        if(!row.ciphertext){
          accepted(code,row,digest);
          if(dialog.open&&dialog.querySelector('.sync-panel'))show();
          if(snapshot()!==original)changed();
          return;
        }
      }else{
        if(dirty||force)status('同步中','正在核对云端版本…');
        const cleared=dirty&&empty(JSON.parse(original));
        row=await request(code,paired&&!cleared?saved.version:null);
      }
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
          conflict={code,row,plain,original};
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
    const {code,row,plain,original}=conflict;
    try{
      const useRemote=choice==='receive';
      const digest=await hash(useRemote?plain:original);
      if(useRemote&&await request(code,row.version))throw Error('其他设备已更新，请重新核对。');
      if(original!==snapshot()){
        conflict.original=snapshot();
        throw Error('记录刚有变化，请重新核对。');
      }
      if(empty(JSON.parse(useRemote?plain:original)))throw Error('请保留有记录的版本。');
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
    const initial=localStorage.getItem(deviceKey);
    try{
      const res=await fetch('/api/local-pair',{headers:{'X-Desk-Pair':'local'},cache:'no-store'});
      if(!res.ok)throw Error();
      const {code}=await res.json();
      if(initial===localStorage.getItem(deviceKey))await sync(code,true);
    }catch{
      if(initial===localStorage.getItem(deviceKey))status('个人同步','可生成配对码，或使用其他设备的配对码连接。');
    }
  }
  launch.hidden=false;
  launch.addEventListener('click',show);
  dialog.addEventListener('submit',event=>{
    if(event.target.id!=='pair-form')return;
    event.preventDefault();
    const code=event.target.elements.pair.value.replace(/\s+/g,'');
    if(!code)return status('个人同步','请粘贴完整配对码。','error');
    void sync(code,true);
  });
  dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    const field=dialog.querySelector('.sync-panel textarea[readonly],#pair-form input');
    if(field)field.value='';
  });
  dialog.addEventListener('click',async event=>{
    const action=event.target.closest('[data-pair]')?.dataset.pair;
    if(!action)return;
    if(action==='copy'){
      const field=dialog.querySelector('textarea[readonly]');
      const notice=dialog.querySelector('[data-sync-status]');
      try{
        await navigator.clipboard.writeText(field.value);
        notice.textContent='配对码已复制，请在自己的另一台设备上粘贴。';
      }catch{
        field.focus();
        field.select();
        notice.textContent='配对码已选中，请长按复制或按 Ctrl+C。';
      }
      return;
    }
    if(busy)return;
    if(action==='local')return connectLocal();
    if(action==='create')return sync(null,true,true);
    if(action==='refresh')return sync(null,true);
    if(action==='send'||action==='receive')return resolve(action);
    if(action==='cancel'){
      if(!device()?.code){
        conflict=null;
        status('个人同步','已取消连接，本机记录已保留。');
      }
      dialog.close();
      return;
    }
    if(action==='unlink'){
      if(!confirm('断开后，本浏览器会保留已有的自选和账本。确定断开？'))return;
      localStorage.setItem(deviceKey,JSON.stringify({disconnected:true}));
      status('个人同步','已断开自动同步。');
      show();
      return;
    }
  });
  function changed(){
    if(!device()?.code)return;
    clearTimeout(timer);
    timer=setTimeout(()=>void sync(null,true),450);
  }
  window.addEventListener('desk-saved',changed);
  window.addEventListener('storage',event=>{
    if(PersonalBackup.keys.includes(event.key)&&!editing())refreshView();
    if(event.key===deviceKey){
      conflict=null;
      if(device()?.code)status('已同步','此浏览器已连接云端账本。','ok');
      else status('个人同步',device()?.pending?'正在建立配对。':'已断开自动同步。');
      if(dialog.open&&dialog.querySelector('.sync-panel'))show();
    }
  });
  document.addEventListener('visibilitychange',()=>void sync(null,true));
  setInterval(()=>{if(!document.hidden&&device()?.code)void sync();},4000);
  if(device()?.code)void sync(null,true);
  else if(local&&!device()?.disconnected&&!device()?.pending)void connectLocal();
})();

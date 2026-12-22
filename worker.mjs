import {marketRequest} from './market-core.mjs';

const clients = new Set(['https://nceuip.github.io','http://127.0.0.1:60391','http://localhost:60391']);
const maxSize = 1_800_000;

async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('');
}

async function allowCreation(request, db) {
  const hour = Math.floor(Date.now()/3600000);
  const address = request.headers.get('CF-Connecting-IP') || 'local';
  const bucket = await digest('pairing/'+hour+'/'+address);
  const [,result] = await db.batch([
    db.prepare('DELETE FROM pairing_limits WHERE hour < ?').bind(hour),
    db.prepare('INSERT INTO pairing_limits(bucket,hour,attempts) VALUES(?,?,1) '+
      'ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts<8').bind(bucket,hour)
  ]);
  return result.meta.changes===1;
}

async function notebook(request, db) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  const denied = () => Response.json({error:'配对码无效，请在原设备核对。'}, {status:401});
  if (!token) return denied();
  const id = await digest(token);
  const current = await db.prepare('SELECT version, updated FROM notebooks WHERE access_hash=?').bind(id).first();
  const creating = request.method === 'POST';
  if (!current && !creating) return denied();
  if (request.method === 'GET') {
    if (request.headers.get('If-None-Match') === '"'+current.version+'"') return new Response(null,{status:304});
    const row = await db.prepare('SELECT version,ciphertext,updated FROM notebooks WHERE access_hash=?').bind(id).first();
    return Response.json(row);
  }
  if (!creating && request.method !== 'PUT') return new Response(null, {status:405});
  const version = Number(request.headers.get('If-Match')?.match(/^"(\d+)"$/)?.[1]);
  const conflict = () => Response.json({error:'其他设备已更新，请核对两个版本。'}, {status:409});
  if (creating ? current : current.version !== version) return conflict();
  const size = Number(request.headers.get('Content-Length'));
  if (!size || size > maxSize) return Response.json({error:'同步数据过大，请下载个人备份。'},{status:413});
  const value = await request.text();
  if (value.length !== size || value.length < 40 || !/^[\w-]+$/.test(value)) {
    return Response.json({error:'同步数据格式无效。'},{status:400});
  }
  const updated = Date.now();
  if (creating) {
    if (!await allowCreation(request,db)) {
      return Response.json({error:'生成过于频繁，请稍后重试。已有配对码可直接连接。'},{status:429});
    }
    const inserted = await db.prepare(
      'INSERT INTO notebooks(access_hash,version,ciphertext,updated) VALUES(?,1,?,?) ON CONFLICT(access_hash) DO NOTHING'
    ).bind(id,value,updated).run();
    if (!inserted.meta.changes) return conflict();
    return Response.json({version:1,updated},{status:201});
  }
  const result = await db.prepare(
    'UPDATE notebooks SET version=version+1, ciphertext=?, updated=? WHERE access_hash=? AND version=?'
  ).bind(value,updated,id,version).run();
  if (!result.meta.changes) return conflict();
  return Response.json({version:version+1,updated});
}

function snapshotKey(url) {
  if (url.pathname==='/api/sectors') return 'sectors';
  if (url.pathname==='/api/indices') return 'indices';
  if (url.pathname==='/api/board'&&url.searchParams.get('part')!=='bars') {
    const code=url.searchParams.get('code');
    if(/^(?:new_|gn_|chgn_)\w{1,25}$/.test(code))return 'members/'+code;
  }
  if (url.pathname==='/api/fund-ranks') {
    const kind=url.searchParams.get('kind')||'stock';
    if (['stock','industry','concept'].includes(kind)) return 'funds/'+kind+'/'+(kind==='stock'&&url.searchParams.get('scope')==='main'?'main':'all');
  }
  if (url.pathname==='/api/universe') {
    const part=Number(url.searchParams.get('part')||0);
    if(Number.isInteger(part)&&part>=0&&part<15)return 'list/'+part;
  }
  return null;
}

async function snapshot(url,db,ctx,key) {
  const ttl=key.startsWith('list/')?110000:key.startsWith('members/')?60000:key==='indices'?12000:key==='sectors'?50000:28000;
  const saved=await db.prepare('SELECT received,payload FROM market_snapshots WHERE name=?').bind(key).first().catch(()=>null);
  if(saved&&Date.now()-saved.received<ttl)return new Response(saved.payload,{headers:{'Content-Type':'application/json'}});
  const {status,body}=await marketRequest(url,{splitListings:true});
  const complete=status===200&&!body.stale&&!body.partial
    &&(key!=='sectors'||body.concept.length&&body.industry.length)
    &&(!key.startsWith('list/')||body.pages===Math.min(8,body.totalPages-Number(key.slice(5))*8));
  if(complete){
    const payload=JSON.stringify(body);
    const received=Date.parse(body.at);
    if(Number.isFinite(received)&&received>(saved?.received??0)){
      ctx.waitUntil(db.prepare('INSERT INTO market_snapshots(name,received,payload) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET received=excluded.received,payload=excluded.payload WHERE excluded.received>market_snapshots.received')
        .bind(key,received,payload).run());
    }
    return new Response(payload,{headers:{'Content-Type':'application/json'}});
  }
  if(saved&&Date.now()-saved.received<14*86400000 && (status!==200||Date.now()-saved.received<ttl*3)){
    return Response.json({...JSON.parse(saved.payload),stale:true});
  }
  return Response.json(body,{status});
}

async function market(url, db, ctx) {
  if (url.pathname === '/api/health') return Response.json({ok:true});
  const key=snapshotKey(url);
  if(key)return snapshot(url,db,ctx,key);
  const {body,status}=await marketRequest(url,{splitListings:true});
  return Response.json(body,{status});
}

export default {
  async fetch(request,env,ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const sync = url.pathname === '/api/notebook';
    if (origin && origin!==url.origin && !clients.has(origin)) return new Response(null,{status:403});
    let response;
    try {
      if (request.method==='OPTIONS') response=new Response(null,{status:204});
      else if (sync) response=await notebook(request,env.DB);
      else if (!['GET','HEAD'].includes(request.method)) response=new Response(null,{status:405});
      else if (url.pathname.startsWith('/api/')) response=await market(url,env.DB,ctx);
      else return env.ASSETS.fetch(request);
    } catch {
      response=Response.json({error:sync?'个人数据服务暂时无法访问。':'行情请求失败，请稍后刷新。'},{status:503});
    }
    const headers = new Headers(response.headers);
    headers.set('Cache-Control','no-store');
    headers.set('X-Content-Type-Options','nosniff');
    headers.set('Referrer-Policy','no-referrer');
    headers.set('X-Frame-Options','DENY');
    headers.set('Vary','Origin');
    if (origin) headers.set('Access-Control-Allow-Origin', origin);
    if (request.method==='OPTIONS') {
      headers.set('Access-Control-Allow-Methods',sync?'GET,POST,PUT':'GET');
      headers.set('Access-Control-Allow-Headers','Authorization,If-Match,If-None-Match,Content-Type');
      headers.set('Access-Control-Max-Age','3600');
    }
    return new Response(request.method==='HEAD'?null:response.body,{status:response.status,headers});
  }
};

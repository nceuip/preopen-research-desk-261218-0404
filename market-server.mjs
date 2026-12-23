import {cached,fastPeriod,marketRequest} from './market-core.mjs';
import fs from 'node:fs/promises';
import http from 'node:http';
import { once } from 'node:events';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const publicMode = process.argv.includes('--public');
const port = Number((publicMode&&process.env.PORT) || process.env.RESEARCH_PORT || 60391);
const pagePath = process.env.RESEARCH_HTML || fileURLToPath(new URL('./盘前研究台.html', import.meta.url));
const shared = process.argv.includes('--lan');
const localAddress = '127.0.0.1';
const allowedHosts = new Set([localAddress, 'localhost', '[::1]']);
function configuredFeed(setting) {
  const raw=process.env[setting];
  if(!raw)return null;
  const url=new URL(raw);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash){
    throw Error(`${setting} 必须是不含凭证或查询参数的 HTTPS 地址。`);
  }
  url.pathname=url.pathname.replace(/\/?$/,'/');
  return url;
}
const dataService=publicMode?configuredFeed('RESEARCH_DATA_URL'):null;
const sharedFeed=publicMode?null:configuredFeed('RESEARCH_SHARED_API');
const sampleFeed = publicMode&&process.argv.includes('--demo')&&!dataService?(await import('./public-feed.mjs')).sampleFeed:null;
// Enable the existing quote adapters on a hosted server when they may serve its audience.
const directFeed = publicMode&&!dataService&&!sampleFeed&&process.env.RESEARCH_PUBLIC_SOURCE==='local';
const publicRoutes = new Set(['indices','universe','sectors','hot-ranks','board','auction','quotes','context','quote','bars','fund-flow','fund-ranks','security-search']);
for(const hostname of [publicMode?process.env.RENDER_EXTERNAL_HOSTNAME:'',...(process.env.RESEARCH_HOSTS??'').split(',')]) {
  if(hostname?.trim())allowedHosts.add(hostname.trim().toLowerCase());
}
const sharedAddresses = new Map();
if (shared) {
  for (const [name, interfaces] of Object.entries(networkInterfaces())) {
    for (const { address, family, internal } of interfaces) {
      if (internal || family !== 'IPv4') continue;
      const [first, second] = address.split('.').map(Number);
      const privateAddress = first === 10 || (first === 172 && second >= 16 && second <= 31)
        || (first === 192 && second === 168);
      const tailscaleAddress = name.toLowerCase().startsWith('tailscale')
        && first === 100 && second >= 64 && second <= 127;
      if (privateAddress || tailscaleAddress) sharedAddresses.set(address, name);
    }
  }
}
const send = (response,status,value)=>{
  response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  response.end(JSON.stringify(value));
};
async function publicPrices(route,params,response) {
  if(!publicRoutes.has(route))return send(response,404,{error:'页面不存在。'});
  if(sampleFeed) {
    const result=sampleFeed(route,params);
    return send(response,result.error?404:200,result);
  }
  if(!dataService)return send(response,503,{error:'公网行情源尚未配置。'});
  try {
    const endpoint=new URL(route,dataService);
    endpoint.search=params.toString();
    const token=process.env.RESEARCH_DATA_TOKEN;
    const headers=token?{Authorization:`Bearer ${token}`}:{};
    const ttl=route==='quote'||route==='bars'&&fastPeriod(params.get('period'))?750:route==='universe'?110_000:10_000;
    const body=await cached(`published:${endpoint.href}`,ttl,async()=>{
      const result=await fetch(endpoint,{headers,redirect:'error',signal:AbortSignal.timeout(8500)});
      if(!result.ok)throw Error('授权行情返回异常。');
      return result.json();
    });
    return send(response,200,body);
  }catch{return send(response,502,{error:'授权行情暂不可用。'});}
}
async function sharedPrices(route,params,response){
  if(!publicRoutes.has(route))return send(response,404,{error:'页面不存在。'});
  const endpoint=new URL(route,sharedFeed);
  endpoint.search=params.toString();
  const timeout=['universe','board','auction'].includes(route)?28_000:11_000;
  try{
    const result=await fetch(endpoint,{redirect:'error',signal:AbortSignal.timeout(timeout),cache:'no-store'});
    return send(response,result.status,await result.json());
  }catch{
    return send(response,502,{error:'共用行情服务暂时无法访问。'});
  }
}
const handleRequest = async(request,response)=>{
  let url;
  try{url=new URL(request.url,'http://127.0.0.1');}
  catch{return send(response,400,{error:'无效的请求地址。'});}
  if (!['GET','HEAD'].includes(request.method)) return send(response,405,{error:'仅开放读取行情。'});
  const host=(request.headers.host||'').replace(/:\d+$/,'').toLowerCase();
  if (!allowedHosts.has(host)) return send(response,403,{error:'请使用启动窗口所显示的地址。'});
  const siteOrigin=process.env.RESEARCH_CORS_ORIGIN;
  if(publicMode&&siteOrigin){
    response.setHeader('Vary','Origin');
    if(request.headers.origin===siteOrigin)response.setHeader('Access-Control-Allow-Origin',siteOrigin);
  }
  if (url.pathname==='/') {
    try {
      const raw=await fs.readFile(pagePath,'utf8');
      const mode=sampleFeed?'sample':publicMode?'public':'';
      const page=Buffer.from(mode?raw.replace('<html lang="zh-CN">',`<html lang="zh-CN" data-market-mode="${mode}">`)
        .replace('</head>',`<meta name="market-api" content="${dataService||directFeed?'/api/':''}"></head>`):raw);
      response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':page.length,'Cache-Control':'no-cache'});
      return response.end(request.method==='GET'?page:undefined);
    } catch { return send(response,500,{error:'找不到配套的盘前研究台.html。'}); }
  }
  if (url.pathname==='/api/health') return send(response,200,{ok:true});
  if (url.pathname==='/api/local-pair' && !publicMode && [localAddress,'::1'].includes(request.socket.localAddress)
      && request.socket.remoteAddress===request.socket.localAddress && request.headers['sec-fetch-site']==='same-origin'
      && request.headers['x-desk-pair']==='local' && process.env.LOCALAPPDATA) {
    try {
      const code=(await fs.readFile(path.join(process.env.LOCALAPPDATA,'PreopenDesk','pair.key'),'utf8')).trim();
      if(/^[A-Za-z0-9_-]{43}$/.test(code))return send(response,200,{code});
    } catch { /* Other computers pair manually. */ }
    return send(response,404,{error:'此设备尚未配对。'});
  }
  const route=url.pathname.startsWith('/api/')?url.pathname.slice('/api/'.length):'';
  if(publicMode&&!directFeed)return publicPrices(route,url.searchParams,response);
  if(sharedFeed)return sharedPrices(route,url.searchParams,response);
  const {status,body}=await marketRequest(url);
  return send(response,status,body);
};

async function listen(address, listenPort) {
  const server = http.createServer(handleRequest);
  server.listen(listenPort, address);
  await once(server, 'listening');
  allowedHosts.add(address);
  return server.address().port;
}

async function listenLocal() {
  try {
    return {host:localAddress,activePort:await listen(localAddress,port)};
  } catch(error) {
    // Windows may reserve the usual IPv4 port for an outgoing connection.
    if(error.code!=='EACCES'||port!==60391)throw error;
    return {host:'localhost',activePort:await listen('::1',port)};
  }
}

try {
  if(publicMode) {
    const activePort=await listen('0.0.0.0',port);
    console.log(`公开网站监听端口 ${activePort} · ${sampleFeed?'模拟行情':dataService?'授权行情':directFeed?'与本机共用行情适配器':'待接入授权行情'}`);
  } else {
  const {host,activePort} = await listenLocal();
  console.log(`本机电脑  http://${host}:${activePort}/  ${path.basename(pagePath)}${sharedFeed?' · 已设置共用行情':''}`);
  if(host==='localhost')console.log('原地址被占用，已切换到 localhost。不同网址的浏览器记录各自保存，请核对配对账本。');
  for (const [address, name] of sharedAddresses) {
    try {
      await listen(address, activePort);
      console.log(`${name}  http://${address}:${activePort}/`);
    } catch (error) {
      console.warn(`${name} ${address} 启动失败（${error.code || error.message}）`);
    }
  }
  if (shared && !sharedAddresses.size) console.log('暂时没有可用的局域网地址。连上路由器后重新启动。');
  }
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? `本机端口 ${port} 已被使用。请关闭之前的启动窗口后重试。` : error.message);
  process.exitCode = 1;
}

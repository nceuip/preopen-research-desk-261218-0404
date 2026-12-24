import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {fileURLToPath} from 'node:url';
const output=process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL('../../outputs/',import.meta.url));
const template=existsSync(new URL('./template.html',import.meta.url))?'template.html':'index.html';
const files = Object.fromEntries(await Promise.all(['index.html','style.css','terminal.css','live.css','workspace.css','research.css','engine.js','demo.js','technical.js','patterns.js','tdx-signals.js','chart.js','market-check.js','app.js','live.js','backup.js','screener.js','auction.js','boards.js','portfolio.js','watchlist.js','stock-search.js','funds.js','research.js','today.js','terminal.js','sync.js'].map(async name=>[name,await readFile(new URL(name==='index.html'?template:name,import.meta.url),'utf8')])));
const [parser,feed,symbols]=await Promise.all(['quote-source.mjs','direct-feed.js','symbols.txt'].map(name=>readFile(new URL(name,import.meta.url),'utf8')));
const directory=symbols.trim().split(/\s+/);
if(!directory.every(symbol=>/^(sh|sz)\d{6}$/.test(symbol)))throw Error('股票代码表格式异常');
const directFeed=`const DirectFeed=((initialSymbols)=>{\n${parser.replace(/^export \{.*$/m,'')}\n${feed}\n})(${JSON.stringify(directory)});`;
const html = files['index.html']
  .replace('</head>',()=>'<meta name="desk-cloud" content="https://preopen-desk-261218.pages.dev/api/"></head>')
  .replace('/* ENGINE */',()=>directFeed+'\n/* ENGINE */')
  .replace('/* STYLES */',()=>[files['style.css'],files['terminal.css'],files['live.css'],files['workspace.css'],files['research.css']].join('\n'))
  .replace('/* ENGINE */',()=>[files['engine.js'],files['demo.js'],files['technical.js'],files['patterns.js'],files['tdx-signals.js'],files['chart.js'],files['market-check.js']].join('\n'))
  .replace('/* APP */',()=>[files['app.js'],files['live.js'],files['backup.js'],files['screener.js'],files['auction.js'],files['boards.js'],files['portfolio.js'],files['watchlist.js'],files['stock-search.js'],files['funds.js'],files['research.js'],files['today.js'],files['terminal.js'],files['sync.js']].join('\n'));
const marketUrl=new URL(process.env.RESEARCH_PUBLIC_API||'https://preopen-desk-261218.pages.dev/api/');
if(marketUrl&&(marketUrl.protocol!=='https:'||marketUrl.username||marketUrl.password||marketUrl.search||marketUrl.hash)){
  throw Error('RESEARCH_PUBLIC_API 必须是不含凭证或查询参数的 HTTPS 地址。');
}
const attribute=marketUrl?.href.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')??'';
const pagesHtml=html.replace('<html lang="zh-CN">','<html lang="zh-CN" data-market-mode="public">')
  .replace('</head>',()=>`<meta name="market-api" content="${attribute}"></head>`);
const pagesDir=join(output,'盘前研究台-GitHub-Pages');
await mkdir(pagesDir,{recursive:true});
await Promise.all([
  writeFile(join(output,'盘前研究台.html'),html),
  writeFile(join(pagesDir,'index.html'),pagesHtml),
  writeFile(join(pagesDir,'.nojekyll'),'')
]);
if(process.env.RESEARCH_BUILD_DEMO==='1'){
  const feed=await readFile(new URL('./public-feed.mjs',import.meta.url),'utf8');
  const browserFeed=feed.replace(/^import Technical from '\.\/technical\.js';\r?\n/,'').replace('export function sampleFeed','function sampleFeed');
  const demoHtml=html.replace('<html lang="zh-CN">','<html lang="zh-CN" data-market-mode="sample">')
    .replace('</script>\n  <script>',()=>`</script>\n  <script>globalThis.marketSample=(()=>{\n${browserFeed}\nreturn sampleFeed;\n})();</script>\n  <script>`);
  await writeFile(new URL('../public-preview.html',import.meta.url),demoHtml);
}
if(process.argv.includes('--cloud')){
  const directory=fileURLToPath(new URL('./cloud-site/',import.meta.url));
  await mkdir(directory,{recursive:true});
  await Promise.all([
    writeFile(join(directory,'index.html'),pagesHtml.replace(/<meta name="market-api" content="[^"]*">/,'<meta name="market-api" content="/api/">')),
    writeFile(join(directory,'_worker.js'),"export { default } from '../worker.mjs';\n"),
    writeFile(join(directory,'_routes.json'),JSON.stringify({version:1,include:['/api/*'],exclude:[]})),
    writeFile(join(directory,'_headers'),'/*\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n  Cache-Control: no-cache\n')
  ]);
}

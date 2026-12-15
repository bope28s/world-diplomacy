/** v9.2 화면 확인용 스크린샷 — 보드·시트·결과를 360×700과 1280×800에서 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
const ROOT = path.resolve('dist');
const PORT = Number(process.env.PORT ?? 4193);
const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json', '.webp':'image/webp', '.png':'image/png', '.svg':'image/svg+xml', '.ico':'image/x-icon' };
const server = http.createServer((req,res)=>{ const url=(req.url??'/').split('?')[0]; let f=path.join(ROOT,url==='/'?'index.html':url); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()) f=path.join(ROOT,'index.html'); res.writeHead(200,{'Content-Type':MIME[path.extname(f)]??'application/octet-stream'}); fs.createReadStream(f).pipe(res); });
await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
const BASE=`http://127.0.0.1:${PORT}/`;
const OUT=process.env.OUT??'screens/v92-check'; fs.mkdirSync(OUT,{recursive:true});
const browser=await chromium.launch({executablePath:'/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',env:{...process.env,LD_LIBRARY_PATH:['/workspace/tmp-browser/libs/lib','/workspace/.cache/chlibs/root/usr/lib/x86_64-linux-gnu','/workspace/.cache/chlibs/root/lib/x86_64-linux-gnu',process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')},args:['--no-sandbox','--disable-dev-shm-usage']});
const read=(f)=>JSON.parse(fs.readFileSync(`scripts/${f}`,'utf8'));
const S={r1:read('tmp-v91-r1.json'),r3:read('tmp-v91-r3bid.json'),ally:read('tmp-v91-ally.json'),final:read('tmp-v91-final.json')};
for(const [w,h] of [[360,700],[1280,800]]){
  const ctx=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,locale:'ko-KR',hasTouch:w<600,serviceWorkers:'block'});
  const p=await ctx.newPage(); p.setDefaultTimeout(8000);
  const wait=(ms)=>p.waitForTimeout(ms);
  const load=async(s)=>{ await p.goto(BASE,{waitUntil:'networkidle'}); await p.evaluate(()=>{localStorage.clear();sessionStorage.clear();}); await p.evaluate(x=>localStorage.setItem('wd.game.v7',JSON.stringify(x)),s); await p.reload({waitUntil:'networkidle'}); await wait(400); const r=p.locator('.home-cta .btn-ghost',{hasText:'이어하기'}); if(await r.count()){await r.first().click(); await wait(900);} };
  const closeBrief=async()=>{ const x=p.locator('.wb-x'); if(await x.count()){await x.first().click(); await wait(150);} };
  const closeOverlays=async()=>{ for(let i=0;i<4;i++){ if(!(await p.locator('.overlay').count())) return; let c=false; for(const t of ['나중에','거절','확인','모두 보기']){const b=p.locator('.overlay .btn',{hasText:t}); if(await b.count()){await b.first().click().catch(()=>{}); c=true; break;}} if(!c) await p.keyboard.press('Escape').catch(()=>{}); await wait(200);} };
  const shot=async(n)=>{ await p.screenshot({path:`${OUT}/${w}x${h}-${n}.png`}); console.log(' shot',`${w}x${h}-${n}.png`); };
  await load(S.r1); await closeBrief(); await closeOverlays(); await shot('01-board');
  await p.locator('.bact.act-trade').first().click(); await wait(400); await shot('02-trade');
  await p.locator('.tabs button',{hasText:'국제시장'}).first().click(); await wait(250); await shot('03-market');
  await p.keyboard.press('Escape'); await wait(200);
  await p.locator('.bact.act-dev').first().click(); await wait(350); await shot('04-dev');
  await p.keyboard.press('Escape'); await wait(200);
  await p.locator('.bact.act-ally').first().click(); await wait(350); await shot('05-ally');
  await p.keyboard.press('Escape'); await wait(200);
  await load(S.ally); await closeOverlays(); await closeBrief(); await p.locator('.bact.act-aid').first().click(); await wait(350); await shot('06-aid');
  await p.keyboard.press('Escape'); await wait(200);
  await load(S.r3); await closeOverlays(); await closeBrief(); const b=p.locator('.bd-contract').first(); if(await b.count()){ await b.click(); await wait(350); await shot('07-bid'); await p.keyboard.press('Escape'); await wait(200);} 
  await load(S.final); await closeOverlays(); const pass=p.locator('.bt-pass'); if(await pass.count()) await pass.first().click(); await p.waitForSelector('.result',{timeout:40000}).catch(()=>{}); await wait(2800); await shot('08-result');
  await p.locator('.star-chart').scrollIntoViewIfNeeded().catch(()=>{}); await wait(300); await shot('09-result-chart');
  await ctx.close();
}
await browser.close(); server.close();

import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const browser=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--enable-unsafe-swiftshader','--no-first-run','--remote-debugging-port=9227',`--user-data-dir=${join(tmpdir(),'daa-garage-browser')}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
let ws;
try{
 let targets;for(let i=0;i<30;i++){try{targets=await(await fetch('http://127.0.0.1:9227/json/list')).json();break;}catch{await new Promise(r=>setTimeout(r,200));}}
 ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 const pending=new Map();let id=0;ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){pending.get(m.id)(m.result);pending.delete(m.id);}});
 const call=(method,params={})=>new Promise(r=>{pending.set(++id,r);ws.send(JSON.stringify({id,method,params}));});
 const evaluate=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 await call('Page.enable');await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1080,deviceScaleFactor:1,mobile:false});await call('Page.navigate',{url:'http://127.0.0.1:5173'});
 for(let i=0;i<80;i++){if(await evaluate('Boolean(document.querySelector(".main-nav button"))'))break;await new Promise(r=>setTimeout(r,250));}
 await evaluate('[...document.querySelectorAll(".main-nav button")].find(b=>b.textContent.includes("Race")).click()');
 for(let i=0;i<80;i++){if(await evaluate('Boolean(document.querySelector(".garage-car-card"))'))break;await new Promise(r=>setTimeout(r,250));}
 await evaluate('[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Select McLaren MCL38").click()');
 for(let i=0;i<180;i++){if(await evaluate('document.querySelector(".car-model-viewer:not([hidden]) iframe")?.classList.contains("is-ready")'))break;await new Promise(r=>setTimeout(r,500));}
 await new Promise(r=>setTimeout(r,3000));
 console.log('Ready:',await evaluate('document.querySelector(".car-model-viewer:not([hidden]) iframe")?.className'));
 const screenshot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});const path=join(tmpdir(),'garage-colored-background.png');writeFileSync(path,Buffer.from(screenshot.data,'base64'));console.log(path);
 await call('Browser.close');
}finally{ws?.close();browser.kill();}

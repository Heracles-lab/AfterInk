import {spawn,execFileSync} from 'node:child_process';
import {chromium} from 'playwright-core';
import {DatabaseSync} from 'node:sqlite';
import {join,resolve} from 'node:path';
import {mkdtempSync} from 'node:fs';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';

const home=mkdtempSync(resolve('.build','测试 profile-'));
const exe=resolve('dist','AfterInk.exe');
const dbFile=join(home,'data','history.sqlite');
const key='offline-test-placeholder';
const mock=new URL('./mock.mjs',import.meta.url).href;
let browser;
const close=async()=>{
  execFileSync('powershell.exe',['-NoProfile','-Command',
    "Get-Process -Name Editor -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($env:JIAOZI_HOME+'\\') } | ForEach-Object { [void]$_.CloseMainWindow(); if (!$_.WaitForExit(5000)) {throw 'Close failed'} }; exit 0"],
    {windowsHide:true,env:{...process.env,JIAOZI_HOME:home}});
  await browser?.close().catch(()=>{});
  browser=null;
};
const read=()=>{
  const db=new DatabaseSync(dbFile,{readOnly:true});
  try{
    const latest=db.prepare('SELECT * FROM check_log ORDER BY id DESC LIMIT 1').get();
    if(latest?.engine==='agent')assert.equal(latest.applied,'主要内容');
    return db.prepare('SELECT payload FROM checks ORDER BY id').all().map(r=>JSON.parse(r.payload))}
  finally{db.close()}
};
async function start(){
  const portServer=createServer();
  await new Promise(r=>portServer.listen(0,'127.0.0.1',r));
  const {port}=portServer.address();
  await new Promise(r=>portServer.close(r));
  const endpoint='http://127.0.0.1:'+port;
  const child=spawn(exe,[],{cwd:home,windowsHide:true,stdio:'ignore',env:{...process.env,JIAOZI_HOME:home,
    NODE_OPTIONS:'--import='+mock,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port}});
  child.unref();
  for(let i=0;i<100;i++){
    await delay(180);
    const list=await fetch(endpoint+'/json/list').then(r=>r.json()).catch(()=>[]);
    if(list.some(x=>x.url.endsWith('/index.html')))break;
  }
  browser=await chromium.connectOverCDP(endpoint,{timeout:5000});
  const p=browser.contexts()[0].pages().find(p=>p.url().endsWith('/index.html'));
  p.setDefaultTimeout(7000);
  p.on('pageerror',e=>console.error(e.message));
  p.on('console',m=>{if(m.type()==='error')console.error(m.text(),m.location().url)});
  await p.waitForSelector('#connection[data-ready="false"]');
  assert.equal(await p.locator('#text').inputValue(),'');
  return p;
}
try{
  console.log('Isolated desktop test',home);
  let p=await start();
  console.log('PASS EXE launched, API key absent');
  await p.fill('#text','主要内热');
  await p.click('#check');
  await p.fill('#secret',key);
  await p.click('#link');
  await p.waitForSelector('#mirror mark');
  assert.equal(await p.locator('#text').inputValue(),'主要内容');
  await p.click('.entry button');
  assert.equal(await p.locator('#text').inputValue(),'主要内热');
  await p.fill('#text','需要拦截。');
  await p.click('#check');
  await p.waitForSelector('#logs.alert');
  assert.equal(await p.locator('#text').inputValue(),'需要拦截。');
  await p.selectOption('#engine','hybrid');
  await p.fill('#text','主要内热');
  await p.click('#check');
  await p.waitForFunction(()=>document.querySelector('#text').value==='主要内容');
  await p.waitForFunction(()=>document.querySelector('#logCount').textContent.includes('共 3 条'));
  const rows=read();
  assert.equal(rows[0].applied,'主要内容');
  assert.equal(rows[1].status,'已拦截');
  assert.match(rows[1].reason,/上限/);
  assert.equal(rows[2].trace[0].name,'propose_edit');
  assert(!JSON.stringify(rows).includes(key));
  console.log('PASS fast correction, highlight, undo, blocked suggestion, Pi and SQLite');
  await p.click('a[href="/connect"]');
  await delay(1100);
  const other=browser.contexts()[0].pages().find(q=>q.url().endsWith('/connect.html'));
  assert(other);
  await other.waitForSelector('#forget');
  await other.click('a[href="/"]');
  await delay(300);
  assert.equal(await p.locator('#text').inputValue(),'主要内容');
  await close();
  p=await start();
  await p.waitForSelector('#logs.alert');await p.click('#logs');
  await p.check('#onlyBlocked');
  await p.waitForFunction(()=>document.querySelectorAll('#logRows details').length===1);
  assert.equal(rows[1].input.target,'需要拦截。');
  assert.equal(await p.locator('#logRows .before').textContent(),'∅需要拦截。');
  assert.equal(await p.locator('#logRows .after').first().textContent(),rows[1].proposal);
  assert.match(await p.locator('#logRows').textContent(),/上限/);
  assert.deepEqual(read(),rows);
  console.log('PASS A/B window, relaunch, persisted original/proposal/reason, filter, no retained key');
  await p.uncheck('#onlyBlocked');
  await p.evaluate(async row=>{
    for(let i=0;i<50;i++)await desktopPost('history',{op:'add',row});
  },rows[0]);
  await p.click('#dismiss');await p.click('#logs');
  await p.waitForFunction(()=>document.querySelectorAll('#logRows details').length===50);
  await p.click('#nextLogs');
  await p.waitForFunction(()=>document.querySelectorAll('#logRows details').length===3);
  await p.evaluate(()=>{
    window.confirm=()=>true;
    const create=URL.createObjectURL.bind(URL);
    URL.createObjectURL=blob=>{window.exportData=blob.text();return create(blob)};
    HTMLAnchorElement.prototype.click=function(){};
  });
  await p.click('#exportLog');
  await p.waitForFunction(()=>!!window.exportData);
  assert.equal(await p.evaluate(async()=>JSON.parse(await window.exportData).length),53);
  await p.click('#clearLog');
  await p.waitForFunction(()=>document.querySelector('#logCount').textContent.includes('共 0 条'));
  assert.equal(read().length,0);
  await close();
  p=await start();
  await p.click('#logs');
  await p.waitForSelector('#logRows p');
  assert.equal(await p.locator('#logRows details').count(),0);
  console.log('PASS 53 rows, pagination, JSON export data, clear and reopen');
  await p.click('#dismiss');
  await p.click('#sample');
  await p.click('#auto');
  await p.fill('#secret',key);
  await p.click('#link');
  await p.waitForFunction(()=>document.querySelector('#logCount').textContent.includes('共 4 条'));
  await p.click('#auto');
  const autoRows=read();
  assert.deepEqual(autoRows.map(r=>r.input.target.length),[30,30,30,90]);
  assert.equal(autoRows[3].mode,'复查');
  assert.match(await p.locator('#text').inputValue(),/后续的内容/);
  console.log('PASS automatic corrections, 30+30+30+90 and saved context');
} catch(e) {
  const p=browser?.contexts()[0]?.pages()[0];
  if(p)console.error(await p.locator('body').innerText({timeout:1500}).catch(()=>''));
  throw e;
} finally{await close()}

import {spawn,execFileSync} from 'node:child_process';
import {chromium} from 'playwright-core';
import {existsSync,mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createServer} from 'node:net';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const home=mkdtempSync(resolve('.build','Crepe 试写-'));
const library=join(home,'我的文稿');
const draft=join(library,'随笔','雨天.md');
mkdirSync(join(library,'随笔'),{recursive:true});
mkdirSync(join(library,'读书笔记'));
writeFileSync(join(home,'folder.txt'),library);
writeFileSync(draft,'# 雨天\r\n\r\n窗外下起了小雨。\r\n');
writeFileSync(join(library,'父亲的旧书店.md'),'');
writeFileSync(join(library,'夏日来信.md'),'初夏');
writeFileSync(join(library,'忽略.json'),'{}');
const preview=resolve('dist','preview','writer');
mkdirSync(preview,{recursive:true});
const capture=process.env.AFTERINK_SKIP_PREVIEWS!=='1';
const server=createServer();
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const {port}=server.address();
await new Promise(r=>server.close(r));
const endpoint='http://127.0.0.1:'+port;
const mock=new URL('./mock.mjs',import.meta.url).href;
const child=spawn(resolve('dist','AfterInk.exe'),[],{cwd:home,windowsHide:true,stdio:'ignore',
  env:{...process.env,JIAOZI_HOME:home,NODE_OPTIONS:'--import='+mock,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --remote-debugging-port='+port}});
child.unref();
const checkFrame=theme=>execFileSync('powershell.exe',
  ['-NoProfile','-File',resolve('desktop','check-frame.ps1'),theme],
  {windowsHide:true,env:{...process.env,JIAOZI_HOME:home},stdio:'inherit'});
function checkExport(name,cancel=false){
  const out=execFileSync('powershell.exe',['-NoProfile','-File',resolve('desktop','check-export.ps1'),
    '-File',join(library,name),...(cancel?['-Cancel']:[])],
    {windowsHide:true,env:{...process.env,JIAOZI_HOME:home},encoding:'utf8',timeout:19000});
  if(!cancel)return JSON.parse(out);
}
let browser,p;
try{
  for(let i=0;i<100;i++){
    await wait(180);
    const list=await fetch(endpoint+'/json/list').then(r=>r.json()).catch(()=>[]);
    if(list.some(x=>x.url.endsWith('/index.html')))break;
  }
  browser=await chromium.connectOverCDP(endpoint,{timeout:6000});
  const bundle=readdirSync(home).find(name=>/^app-[0-9a-f]{16}$/i.test(name));
  assert.ok(bundle,'Writer package was not extracted');
  const licenses=join(home,bundle,'licenses');
  const notices=readFileSync(join(licenses,'Editor.txt'),'utf8');
  for(const [pkg,source] of [
    ['@milkdown/crepe','node_modules/@milkdown/crepe/LICENSE'],
    ['remark-math','desktop/licenses/remark-math-6.0.0.txt'],
    ['@nodable/entities','desktop/licenses/nodable-entities-3.1.0.txt']
  ]){
    const {version}=JSON.parse(readFileSync(join('node_modules',pkg,'package.json'),'utf8'));
    const header=pkg+' '+version+' · MIT\n\n';
    assert.ok(notices.includes(header+readFileSync(source,'utf8').trim()),'Missing license for '+pkg);
  }
  assert.deepEqual(readFileSync(join(licenses,'KaTeX-fonts.txt')),readFileSync('desktop/licenses/katex-fonts.txt'));
  console.log('PASS bundled Crepe, math, entities and font licenses');
  p=browser.contexts()[0].pages().find(p=>p.url().endsWith('/index.html'));
  p.setDefaultTimeout(7500);
  const errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,260))});
  const editor=p.locator('.milkdown .ProseMirror[contenteditable=true]').first();
  const marks=editor.locator('.ink-change');
  const type=str=>p.keyboard.insertText(str);
  const key=k=>p.keyboard.press(k);
  const read=()=>editor.innerText();
  const reset=async()=>{await editor.focus();await key('Control+a');await key('Backspace')};
  const tail='这一段写的是书店里的旧书和来来往往的读者。每到周末，我都会去那里坐一会儿，听父亲讲那些有趣的故事。';
  await p.waitForSelector('#access[data-state="off"]');
  assert.equal(await p.locator('footer').count(),0);
  assert.equal(await p.locator('#floating button').count(),1);
  assert.equal(await p.locator('#connection #exportWord').count(),0);
  async function checkExportIcon(){
    const visible=await p.evaluate(()=>{
      const button=document.getElementById('exportWord');
      const box=button.getBoundingClientRect();
      const tree=document.getElementById('tree').getBoundingClientRect();
      const gear=document.getElementById('access').getBoundingClientRect();
      return button.querySelector('svg')!==null && !button.disabled &&
        box.left===12 && innerHeight-box.bottom===12 && box.top===gear.top &&
        tree.bottom<=box.top && button.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
    });
    assert.ok(visible,'Word export must stay accessible at the lower left');
  }
  const item=name=>p.locator('vscode-tree-item[title$="'+name+'"]');
  async function checkTree(theme){
    await checkExportIcon();
    const layout=await item('父亲的旧书店.md').evaluate(row=>{
      const part=name=>row.shadowRoot.querySelector('[part="'+name+'"]');
      const rect=part('wrapper').getBoundingClientRect();
      const rail=document.querySelector('#sidebar').getBoundingClientRect();
      const center=el=>{const r=el.getBoundingClientRect();return r.y+r.height/2};
      return {
        background:getComputedStyle(part('wrapper')).backgroundColor,
        insetDifference:Math.abs((rect.left-rail.left)-(rail.right-rect.right)),
        offsets:[part('label'),row.querySelector('svg')].map(el=>Math.abs(center(el)-center(part('wrapper'))))
      };
    });
    assert.ok(layout.insetDifference<=1&&layout.offsets.every(n=>n<=0.5),JSON.stringify(layout));
    assert.equal(layout.background,theme==='light'?'rgb(228, 230, 233)':'rgb(56, 57, 59)');
    if(capture)await p.screenshot({path:join(preview,'tree-'+theme+'.png'),clip:await p.locator('#tree').boundingBox(),timeout:20000});
    console.log('PASS centered file selection',theme,layout);
  }
  await item('随笔').waitFor();
  assert.equal(await item('忽略.json').count(),0);
  assert.equal(await item('雨天.md').count(),0);
  await item('随笔').click();
  await item('雨天.md').click();
  await p.waitForFunction(()=>document.querySelector('#paper').innerText.includes('小雨'));
  await key('Control+End');await type('听雨');
  await item('夏日来信.md').click();
  await p.click('#unsaved [value=cancel]');
  assert.match(await read(),/听雨/);
  await key('Control+s');
  await p.waitForFunction(()=>document.querySelector('#notice').innerText.includes('已保存'));
  assert.match(readFileSync(draft,'utf8'),/听雨/);
  await item('夏日来信.md').click();
  await p.waitForFunction(()=>document.querySelector('#paper').innerText.includes('初夏'));
  await key('Control+z');
  assert.equal((await read()).trim(),'初夏');
  await item('父亲的旧书店.md').click();
  await p.waitForFunction(()=>!document.querySelector('#paper').innerText.trim());
  await key('Control+Shift+l');
  assert.equal(await p.locator('#sidebar').isVisible(),false);
  await checkExportIcon();
  await key('Control+Shift+l');
  await p.locator('#sidebar').waitFor({state:'visible'});
  console.log('PASS real folder tree, switching, unsaved protection, native save and separate histories');
  assert.equal(await p.locator('#logs,#preferences,#panel,.crepe-top-bar').count(),0);
  await p.evaluate(()=>{
    const post=window.desktopPost;
    window.jobs=[];
    window.desktopPost=(path,data,signal)=>{
      if(path==='check')window.jobs.push(data);
      return post(path,data,signal);
    };
  });
  await editor.focus();
  await type('#');await key('Space');await type('父亲的旧书店');await key('Enter');
  await type('上个月，编辑读完初稿，劝我把序言的');
  await key('Control+b');await type('内热');await key('Control+b');
  await type('再删去一半，只留下那件最难忘的事。');
  await key('Enter');await type(tail);
  await key('Enter');await type('那几年，雨下到几点，书店就开到几点。');
  await wait(900);
  assert.equal(await p.evaluate(()=>window.jobs.length),0);
  await p.click('#access');
  await p.fill('#secret','offline-test-placeholder');
  await p.click('#enable');
  await p.waitForSelector('#access[data-state="idle"]');
  await marks.first().waitFor();
  assert.ok((await read()).includes('序言的内容'));
  assert.equal(await editor.locator('strong').first().innerText(),'内容');
  assert.ok((await read()).endsWith('书店就开到几点。'));
  await p.waitForFunction(()=>window.jobs.some(x=>x.target.length>45));
  await p.waitForSelector('#access[data-state="idle"]');
  await p.locator('#notice').waitFor({state:'hidden'});
  if(!await p.locator('#sidebar').isVisible())await p.click('#toggle');
  if(capture)await p.screenshot({path:join(preview,'writing.png')});
  await checkTree('light');
  await p.click('#access');
  if(capture)await p.screenshot({path:join(preview,'settings.png')});
  await p.click('#theme');
  await p.click('#dismiss');
  await p.waitForTimeout(200);
  if(capture)await p.screenshot({path:join(preview,'night.png')});
  await checkTree('dark');
  checkFrame('dark');
  await p.click('#access');
  await p.click('#theme');
  await p.click('#dismiss');
  await p.waitForTimeout(200);
  checkFrame('light');
  console.log('PASS no key, Crepe headings, formatted corrections, highlights, review and themes');
  await editor.focus();await key('Control+Shift+w');
  const corrected=checkExport('父亲的旧书店.docx');
  assert.match(corrected.xml,/内容/);
  assert.match(corrected.xml,/<w:b[ />]/);
  assert.doesNotMatch(corrected.xml,/内热|ink-change|<w:highlight/);
  assert.equal(readFileSync(join(library,'父亲的旧书店.md'),'utf8'),'');
  await marks.first().waitFor();
  console.log('PASS Word shortcut exports unsaved corrections without highlighting or saving Markdown');
  await editor.focus();await key('Control+s');
  await p.waitForFunction(()=>document.querySelector('#notice').innerText.includes('已保存 父亲的旧书店'));
  const markdown=readFileSync(join(library,'父亲的旧书店.md'),'utf8');
  assert.match(markdown,/^# 父亲的旧书店/);
  assert.match(markdown,/\*\*内容\*\*/);
  assert.doesNotMatch(markdown,/ink-change|内热|<span/);
  console.log('PASS Ctrl+S serializes clean Markdown');
  await editor.focus();await key('Control+z');
  assert.ok((await read()).includes('序言的内热'));
  assert.equal(await marks.count(),0);
  await wait(1800);
  assert.ok((await read()).includes('序言的内热'));
  await key('Control+y');
  await marks.first().waitFor();
  await marks.first().click({modifiers:['Control']});
  assert.ok((await read()).includes('序言的内热'));
  console.log('PASS undo, redo and restore one correction');
  await reset();
  await type('慢请求，请确认主要内热。'+tail);
  await p.waitForSelector('#access[data-state="checking"]');
  await key('Control+Home');await key('Shift+End');await type('编辑已经换掉了原稿。');
  await wait(1150);
  assert.ok(!(await read()).includes('主要内容'));
  await reset();
  await editor.dispatchEvent('compositionstart');
  const before=await p.evaluate(()=>window.jobs.length);
  await type('需要确认主要内热。'+tail);
  await wait(1100);
  assert.equal(await p.evaluate(()=>window.jobs.length),before);
  await editor.dispatchEvent('compositionend');
  await marks.first().waitFor();
  assert.match(await read(),/主要内容/);
  console.log('PASS stale document, IME pause and resume');
  await reset();
  await type('慢请求，序言的内热。'+tail);
  await p.waitForSelector('#access[data-state="checking"]');
  await type('继续写');
  await wait(620);
  assert.match(await read(),/序言的内热/);
  await marks.first().waitFor();
  assert.ok((await read()).endsWith('继续写'));
  await type('下去');
  assert.ok((await read()).endsWith('继续写下去'));
  console.log('PASS writing during request, preserved caret');
  await reset();
  await type('重复复输入。'+tail);
  const marker=editor.locator('.ink-deletion');
  await marker.waitFor();
  assert.match(await read(),/重复输入/);
  await marker.click({modifiers:['Control']});
  assert.match(await read(),/重复复输入/);
  console.log('PASS deletion marker and undo');
  await reset();
  await type('拦截这段内热。'+tail);
  await wait(1600);
  assert.match(await read(),/拦截这段内热/);
  assert.equal(await marks.count(),0);
  await p.click('#access');await p.click('#disable');
  assert.equal(await p.locator('#access').getAttribute('data-state'),'off');
  const external=join(library,'父亲的旧书店.md');
  writeFileSync(external,'另一窗口的修订。');
  await key('Control+s');
  await p.waitForFunction(()=>document.querySelector('#notice').innerText.includes('外部更改'));
  assert.equal(readFileSync(external,'utf8'),'另一窗口的修订。');
  assert.match(await read(),/拦截这段内热/);
  await key('Control+n');
  await p.click('#unsaved [value=discard]');
  await p.waitForFunction(()=>!document.querySelector('#paper').innerText.trim());
  await p.click('#refresh');
  await item('雨天.md').waitFor();
  console.log('PASS external change retained, new draft and folder refresh');
  const context=async(name,command)=>{
    const row=name?item(name).locator('[part=wrapper]').first():p.locator('#rootName');
    await row.click({button:'right'});
    await p.click('#fileMenu [data-command="'+command+'"]');
  };
  const nameEntry=async name=>{
    await p.fill('#entryName',name);
    await key('Enter');
    await p.locator('#entryDialog').waitFor({state:'hidden'});
  };
  await context(null,'mkdir');
  await nameEntry('新目录');
  await context('新目录','create');
  await nameEntry('待修改');
  await item('待修改.md').waitFor();
  await editor.focus();await type('保留这段未保存的文字');
  await key('Control+Shift+e');await key('F2');
  await nameEntry('第一篇');
  await item('第一篇.md').waitFor();
  assert.match(await read(),/保留这段/);
  await context('新目录','cut');
  await context('读书笔记','paste');
  const moved=join(library,'读书笔记','新目录','第一篇.md');
  await item('读书笔记').locator('vscode-tree-item[title="第一篇.md"]').waitFor();
  assert.equal(readFileSync(moved,'utf8'),'');
  await editor.focus();await key('Control+z');
  assert.equal((await read()).trim(),'');
  await key('Control+y');await key('Control+s');
  await p.waitForFunction(()=>document.querySelector('#notice').innerText.includes('已保存 第一篇'));
  assert.match(readFileSync(moved,'utf8'),/保留这段/);
  assert.equal(existsSync(join(library,'新目录')),false);
  await context('读书笔记','cut');
  await context('新目录','paste');
  await p.waitForFunction(()=>document.querySelector('#notice').innerText.includes('子目录'));
  assert.equal(existsSync(moved),true);
  await key('Control+Shift+e');
  await key('Escape');
  await key('Delete');
  await p.waitForSelector('#entryDialog[open]');
  await key('Escape');
  assert.equal(existsSync(moved),true);
  await context('第一篇.md','recycle');
  await p.click('#entryCancel');
  assert.equal(existsSync(moved),true);
  console.log('PASS create, F2 rename, move active parent, undo, save at new path, cancel recycle');
  await context(null,'create');await nameEntry('夏日来信');
  await p.waitForFunction(()=>document.querySelector('#notice').innerText.includes('同名'));
  assert.equal(readFileSync(join(library,'夏日来信.md'),'utf8'),'初夏');
  await context(null,'mkdir');await nameEntry('..\\非法');
  await p.waitForFunction(()=>document.querySelector('#notice').innerText.includes('有效的 Windows'));
  writeFileSync(join(library,'第10章.md'),'第十章');
  writeFileSync(join(library,'第2章.md'),'第二章');
  await item('第2章.md').waitFor();
  const titles=await p.locator('#tree > vscode-tree-item').evaluateAll(rows=>rows.map(row=>row.title));
  assert.ok(titles.indexOf('第10章.md')>titles.indexOf('第2章.md'));
  await item('第一篇.md').waitFor();
  await item('第2章.md').evaluate(row=>window.rowAtLastRefresh=row);
  writeFileSync(join(library,'临时数据.json'),'{}');
  await wait(550);
  assert.equal(await p.evaluate(()=>window.rowAtLastRefresh.isConnected),true);
  await context(null,'collapse');
  await item('雨天.md').waitFor({state:'hidden'});
  await key('Control+p');
  await p.fill('#query','雨天');
  await p.locator('#results button').waitFor();
  await key('Enter');
  await p.waitForFunction(()=>document.querySelector('#paper').innerText.includes('听雨'));
  await item('雨天.md').waitFor();
  await editor.focus();await key('Control+End');await type('新的草稿');
  await context(null,'create');await nameEntry('不应创建');
  await p.click('#unsaved [value=cancel]');
  assert.equal(existsSync(join(library,'不应创建.md')),false);
  assert.match(await read(),/新的草稿/);
  console.log('PASS conflict, invalid path, folder watcher, natural order, quick open and cancelled creation');
  await p.click('#exportWord');
  checkExport('雨天.docx',true);
  await p.waitForFunction(()=>!document.querySelector('#paper').inert);
  assert.equal(existsSync(join(library,'雨天.docx')),false);
  await p.click('#exportWord');
  assert.match(checkExport('雨天.docx').xml,/新的草稿/);
  assert.doesNotMatch(readFileSync(draft,'utf8'),/新的草稿/);
  writeFileSync(join(library,'示例 图片.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
  writeFileSync(join(library,'图表.markdown'),'# 月报\n\n|条目|完成量|\n|---|---|\n|甲|2|\n\n$x^2$\n\n![例](示例%20图片.png)\n\n![外部](https://example.invalid/photo.png)');
  await context('图表.markdown','exportWord');
  const report=checkExport('图表.docx');
  assert.equal(report.images,1);
  assert.match(report.xml,/<w:tbl>/);
  assert.match(report.xml,/<m:oMath/);
  assert.match(report.xml,/月报/);
  await p.waitForFunction(()=>document.querySelector('#notice').innerText.includes('1 张图片未嵌入'));
  assert.match(await read(),/新的草稿/);
  await key('Control+n');
  await p.click('#unsaved [value=discard]');
  console.log('PASS floating export, cancel, other document, table, formula, local image, offline fallback, dirty state');
  await p.waitForFunction(()=>!document.querySelector('#paper').inert&&!document.querySelector('#paper').innerText.trim());
  await editor.focus();await type('一份尚未命名的文稿');
  await key('Control+Shift+w');
  assert.match(checkExport('未命名.docx').xml,/一份尚未命名的文稿/);
  assert.equal(existsSync(join(library,'未命名.md')),false);
  await p.waitForFunction(()=>!document.querySelector('#paper').inert);
  await key('Control+n');
  await p.click('#unsaved [value=cancel]');
  assert.match(await read(),/尚未命名/);
  console.log('PASS untitled document exports offline and retains unsaved state');
  assert.equal(existsSync(join(home,'data','history.sqlite')),false);
  assert.deepEqual(errors,[]);
  console.log('PASS blocked result retained, key cleared, no lab database');
}catch(e){
  if(p){
    console.error((await p.locator('body').innerText().catch(()=>'')).slice(0,280));
    console.error(await p.evaluate(()=>window.jobs?.map(j=>j.target)).catch(()=>[]));
    await p.screenshot({path:resolve('.build','writer-error.png')}).catch(()=>{});
  }
  throw e;
}finally{
  await p?.evaluate(()=>window.chrome.webview.postMessage('clean')).catch(()=>{});
  await wait(150);
  execFileSync('powershell.exe',['-NoProfile','-Command',
    "Get-Process -Name Editor -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($env:JIAOZI_HOME+'\\') } | ForEach-Object { [void]$_.CloseMainWindow(); if (!$_.WaitForExit(5000)) {throw 'Close failed'} }; exit 0"],
    {windowsHide:true,env:{...process.env,JIAOZI_HOME:home}});
  await browser?.close().catch(()=>{});
}

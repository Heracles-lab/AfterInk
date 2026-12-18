import {Crepe} from '@milkdown/crepe';
import {editorViewCtx} from '@milkdown/kit/core';
import {proofingPlugin} from './document.mjs';
import {checker} from './checker.mjs';
import {files,fileTree} from './files.mjs';
import './style.css';

const $=id=>document.getElementById(id);
const host=window.chrome.webview;
const dialog=$('connection'),secret=$('secret');
let active,connected=false,enabled=false,busy=false,noticeTimer;
const rangeKey='afterink.writer.range';
const validSize=n=>Number.isInteger(n)&&n>=1&&n<=160;
function loadRanges(){
  try{
    const saved=JSON.parse(localStorage.getItem(rangeKey));
    if(validSize(saved?.size)&&validSize(saved?.gap))return saved;
  }catch{}
  return {size:30,gap:30};
}
let ranges=loadRanges(),hasSavedKey=false,configuring=false;
const credential=(op,options={})=>window.desktopPost('writerKey',{op,...options});
const names={off:'未开启',checking:'正在纠错…',idle:'已开启'};

function notify(message){
  clearTimeout(noticeTimer);
  $('notice').textContent=message;
  $('notice').hidden=false;
  noticeTimer=setTimeout(()=>$('notice').hidden=true,3800);
}
function theme(dark){
  document.documentElement.classList.toggle('dark',dark);
  $('night').media=dark?'all':'not all';
  host.postMessage(dark?'theme:dark':'theme:light');
  $('theme').setAttribute('aria-checked',String(dark));
}
theme(localStorage.getItem('theme')==='dark');
$('theme').onclick=()=>{
  const dark=!document.documentElement.classList.contains('dark');
  theme(dark);
  localStorage.setItem('theme',dark?'dark':'light');
};

function status(mode,message){
  $('access').dataset.state=mode;
  $('state').textContent=message||names[mode];
  $('access').title='设置 (Ctrl+,) · '+(message||'自动纠错'+names[mode]);
}
function pause(){active?.proof.pause(!!document.querySelector('dialog[open]')||busy)}
function syncDirty(draft){
  const next=!draft.savedDoc||!draft.view.state.doc.eq(draft.savedDoc);
  if(next!==draft.dirty){
    draft.dirty=next;
    host.postMessage(next?'dirty':'clean');
  }
}

// Each document has its own history, correction ranges and request lifetime.
// Build the next view first, so a failed open leaves the current draft intact.
async function mount(path=null,markdown=''){
  const root=document.createElement('div');
  root.hidden=true;
  $('paper').append(root);
  const draft={path,dirty:false};
  const proof=checker({
    ...ranges,
    request:(input,signal)=>window.desktopPost('check',input,signal),
    status:(...args)=>{if(active===draft)status(...args)},
    count:n=>{
      draft.count=n;
      if(active===draft)$('count').textContent=n+' 字';
    },
    failed:error=>{
      if(active!==draft)return;
      enabled=false;
      if(error.status===401)connected=false;
      status('error',error.message);
      notify(error.message+'，请到设置中重新连接');
    }
  });
  const editor=new Crepe({
    root,defaultValue:markdown,preserveSource:true,
    featureConfigs:{[Crepe.Feature.Placeholder]:{mode:'doc',text:'从这里开始写…'}}
  });
  editor.editor.use(proofingPlugin((view,old)=>{
    proof.update(view,old);
    if(active===draft&&view.state.doc!==old.doc)syncDirty(draft);
  }));
  const previous=active;
  try{
    await editor.create();
    const view=editor.editor.action(ctx=>ctx.get(editorViewCtx));
    view.dom.setAttribute('aria-label','正文');
    view.dom.setAttribute('spellcheck','false');
    Object.assign(draft,{editor,root,proof,view,savedDoc:view.state.doc});
    proof.attach(view);
    if(previous)await files('activate',{path});
  }catch(error){
    root.remove();
    await editor.destroy().catch(()=>{});
    throw error;
  }
  previous?.proof.enable(false);
  previous?.root.remove();
  active=draft;
  root.hidden=false;
  $('count').textContent=draft.count+' 字';
  $('paper').scrollTop=0;
  pause();
  proof.enable(enabled);
  tree.opened(path);
  if(previous)await previous.editor.destroy().catch(()=>{});
}

const tree=fileTree(path=>switchDoc('open',path),manage,notify,()=>busy);
for(const modal of document.querySelectorAll('#entryDialog,#quick')){
  new MutationObserver(pause).observe(modal,{attributes:true,attributeFilter:['open']});
}
async function transact(action){
  if(!active||active.view.composing||busy)return;
  busy=true;
  pause();
  $('paper').inert=true;
  try{return await action()}
  catch(error){notify(error.message)}
  finally{
    busy=false;
    $('paper').inert=false;
    pause();
    active.view.focus();
  }
}
async function save(copy=false){
  const doc=active.view.state.doc;
  const result=await files(copy?'saveAs':'save',{markdown:active.editor.getMarkdown()});
  if(!result)return false;
  const changed=active.path!==result.path;
  active.savedDoc=doc;
  active.path=result.path;
  syncDirty(active);
  tree.select(result.path);
  if(changed){await tree.refresh();await tree.reveal(result.path)}
  notify('已保存 '+result.path.split('\\').pop());
  return !active.dirty;
}
async function maySwitch(){
  if(!active.dirty)return true;
  const ask=$('unsaved');
  ask.returnValue='cancel';
  const answer=new Promise(resolve=>ask.addEventListener('close',()=>resolve(ask.returnValue),{once:true}));
  ask.showModal();
  const choice=await answer;
  if(choice==='save')return save();
  return choice==='discard';
}
function switchDoc(op,path){
  return transact(async()=>{
    if(path&&path===active.path)return;
    if(!await maySwitch())return;
    if(op==='new')return mount();
    // A save-as while switching may have refreshed the tree since the search.
    if(path)await tree.reveal(path);
    const next=await files('open',{path});
    if(next)await mount(next.path,next.markdown);
  });
}
function manage(op,args){
  return transact(async()=>{
    if(op==='exportWord'){
      const current=!args.path||args.path.toLowerCase()===active.path?.toLowerCase();
      const data=current?{markdown:active.editor.getMarkdown()}:args;
      const result=await files(op,data);
      if(result){
        const suffix=result.skipped?'，有 '+result.skipped+' 张图片未嵌入，已保留引用文本':'';
        notify('已导出 '+result.path.split('\\').pop()+suffix);
      }
      return;
    }
    if(op==='create'&&!await maySwitch())return;
    const result=await files(op,args);
    if(!result)return;
    if(op==='create'){
      const next=await files('open',{path:result.path});
      await mount(next.path,next.markdown);
    }else if(result.affected){
      // Keep the editor instance, undo history and unsaved changes intact.
      active.path=result.active??null;
      if(result.removed){
        active.savedDoc=null;
        syncDirty(active);
        notify('文档内容已保留，按 Ctrl+S 可另存为新文件');
      }
      tree.select(active.path);
    }
    return result;
  });
}
const actions={
  exportWord:()=>manage('exportWord',{}),
  new:()=>switchDoc('new'),open:()=>switchDoc('open'),
  save:()=>transact(()=>save()),saveAs:()=>transact(()=>save(true))
};
for(const [id,action] of Object.entries(actions)){
  $(id).onclick=()=>{if(dialog.open)dialog.close();action()};
}
function rangeHint(){
  const size=$('size').valueAsNumber,gap=$('gap').valueAsNumber;
  $('rangeHint').textContent=validSize(size)&&validSize(gap)?
    '停笔后按词句边界分段，保留最后 '+gap+' 字。每 3 段复查约 '+Math.min(160,size*3)+' 字。':
    '请填写 1 至 160 之间的整数。';
}
$('size').oninput=$('gap').oninput=rangeHint;
function keyHint(){
  $('keyHint').textContent=$('remember').checked?
    '密钥由当前 Windows 账户加密保存，下次开启时可直接使用。':
    hasSavedKey?'保存后会删除本机密钥，仅在本次会话中使用。':'密钥仅在本次会话中使用。';
}
$('remember').onchange=keyHint;
function keyFields(){
  $('remember').checked=hasSavedKey;
  $('forget').hidden=!hasSavedKey;
  $('disable').hidden=!enabled;
  $('applySettings').hidden=enabled;
  $('enable').textContent=enabled?'保存设置':'开启纠错';
  secret.placeholder=hasSavedKey?'已加密保存，留空沿用或输入新密钥':connected?'留空沿用本次会话的密钥':'sk-…';
  keyHint();
}
$('access').onclick=async()=>{
  if(busy||configuring||!active||dialog.open)return;
  $('size').value=ranges.size;
  $('gap').value=ranges.gap;
  rangeHint();
  $('error').textContent='';
  setConfiguring(true);
  dialog.showModal();
  pause();
  try{
    const [session,storage]=await Promise.all([window.desktopPost('status'),credential('status')]);
    connected=session.ready;
    hasSavedKey=storage.saved;
    if(!connected&&enabled){
      enabled=false;
      active.proof.enable(false);
    }
    keyFields();
  }catch(error){$('error').textContent=error.message}
  finally{setConfiguring(false)}
};
function setConfiguring(value){
  configuring=value;
  for(const el of dialog.querySelectorAll('button,input'))el.disabled=value;
}
dialog.oncancel=e=>{if(configuring)e.preventDefault()};
$('dismiss').onclick=()=>dialog.close();
dialog.onclose=()=>{
  secret.value='';
  pause();
  if(!busy)active.view.focus();
};
async function disconnect(forget){
  if(configuring)return;
  setConfiguring(true);
  try{
    if(forget)await credential('forget');
    else await window.desktopPost('logout');
    enabled=connected=false;
    active.proof.enable(false);
    if(forget){
      hasSavedKey=false;
      secret.value='';
      $('error').textContent='';
      keyFields();
      $('keyHint').textContent='已删除本机密钥并关闭纠错。';
    }else{
      dialog.close();
      notify(hasSavedKey?'已关闭纠错，密钥仍保存在本机':'已关闭纠错');
    }
  }catch(error){$('error').textContent=error.message}
  finally{setConfiguring(false)}
}
$('disable').onclick=()=>disconnect(false);
$('forget').onclick=()=>disconnect(true);
$('settings').onsubmit=async e=>{
  e.preventDefault();
  if(configuring)return;
  const next={size:$('size').valueAsNumber,gap:$('gap').valueAsNumber};
  const key=secret.value.trim(),remember=$('remember').checked;
  const activate=enabled||e.submitter!==$('applySettings');
  if(!validSize(next.size)||!validSize(next.gap)){$('error').textContent='字数须为 1 至 160 之间的整数';return}
  if(!key&&!hasSavedKey&&(remember||activate&&!connected)){
    $('error').textContent=remember?'请输入需要保存的密钥':'请输入自己的 DeepSeek API 密钥';
    secret.focus();return;
  }
  setConfiguring(true);
  try{
    if(key||hasSavedKey&&(!remember||activate&&!connected)){
      await credential('login',{key,remember});
      connected=true;
      hasSavedKey=remember;
    }
    localStorage.setItem(rangeKey,JSON.stringify(next));
    ranges=next;
    enabled=activate;
    active.proof.enable(enabled,ranges);
    dialog.close();
    notify((enabled?'已开启自动纠错':'已保存设置')+(hasSavedKey?' · 密钥已加密保存':''));
  }catch(error){$('error').textContent=error.message}
  finally{setConfiguring(false)}
};
document.addEventListener('keydown',event=>{
  if(!event.ctrlKey||event.altKey||event.isComposing||busy||!active)return;
  const commands=event.shiftKey?
    {KeyS:actions.saveAs,KeyL:tree.toggle,KeyO:tree.choose,KeyE:tree.locate,KeyW:actions.exportWord}:
    {KeyS:actions.save,KeyN:actions.new,KeyO:actions.open,KeyP:tree.quick,Comma:()=>$('access').click()};
  const command=commands[event.code];
  if(!command)return;
  event.preventDefault();
  event.stopPropagation();
  if(!document.querySelector('dialog[open],:popover-open'))command();
},true);
try{
  await mount();
  $('access').disabled=false;
  $('exportWord').disabled=false;
  active.view.focus();
  await tree.refresh();
}catch(error){
  notify('编辑器加载失败，请重新打开 AfterInk');
  console.error(error);
}

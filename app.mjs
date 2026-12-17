import {approvedEdit,safeRight,windowFor,reviewFor,relocate,replace,withPreference,parseDictionary,agentData,remap,conflicts} from './engine.mjs';
const $=id=>document.getElementById(id);
const text=$('text'),auto=$('auto'),button=$('check');
const records=[];
let initialCount=0,dictionary=[],deferred=null,held=0;
const vocabKey='jiaozi.dictionary.v1';
try{
  $('wordList').value=localStorage.getItem(vocabKey)||'';
  dictionary=parseDictionary($('wordList').value);
}catch{$('wordProblem').textContent='无法载入本机词典，请检查词条或存储权限。'}
let saved='',cursor=0,manualEnd=null,composing=false,ready=false,pending=null,timer,requests=0,hint=null,skipped=0,manualStart=0;
const sample='比如说我当前说的这一段话，就是没有问题的，但是没有办法保证我后续的内热是否会出问题。\n我还要继续写好几段文字，等整篇文章写完以后再回头看看有没有打错字。\n今天先整理开头和结尾，明天再补上中间的两个案例，最后把这篇稿子发给编辑，请他帮我校对。';
const say=(message,error=false)=>{
  $('state').textContent=message;
  $('state').className=error?'error':'';
};
const prefs=$('preferences'),panel=$('panel'),historyToggle=$('showHistory');
const overlayHistory=()=>getComputedStyle(panel).position==='absolute';
function setTheme(value){
  const dark=value==='dark';
  document.documentElement.dataset.theme=dark?'dark':'light';
  $('theme').title=dark?'切换浅色模式':'切换深色模式';
  $('theme').setAttribute('aria-label',$('theme').title);
}
try{setTheme(localStorage.getItem('afterink.theme'))}catch{setTheme('light')}
$('theme').onclick=()=>{
  setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
  try{localStorage.setItem('afterink.theme',document.documentElement.dataset.theme)}catch{}
};
$('showSettings').onclick=()=>prefs.showModal();
$('closeSettings').onclick=()=>prefs.close();
prefs.querySelector('a').onclick=()=>prefs.close();

function showHistory(open){
  panel.hidden=!open;
  historyToggle.setAttribute('aria-expanded',String(open));
  if(open)renderHistory();
}
historyToggle.onclick=()=>showHistory(panel.hidden);
$('closeHistory').onclick=()=>{showHistory(false);text.focus({preventScroll:true})};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!panel.hidden&&!e.isComposing&&!document.querySelector('dialog[open]')){
    showHistory(false);
    text.focus({preventScroll:true});
  }
});
text.addEventListener('pointerdown',()=>{
  if(!panel.hidden&&overlayHistory())showHistory(false);
});

let copyTimer;
$('copy').onclick=async()=>{
  try{
    await navigator.clipboard.writeText(text.value);
    const copy=$('copy');
    copy.classList.add('copied');
    copy.querySelector('span').textContent='已复制';
    clearTimeout(copyTimer);
    copyTimer=setTimeout(()=>{
      copy.classList.remove('copied');
      copy.querySelector('span').textContent='复制全文';
    },1600);
  }catch{
    text.focus();text.select();
    say('已选中全文，请按 Ctrl+C 复制',true);
  }
};
async function post(path,data={},signal){
  if(globalThis.desktopPost)return desktopPost(path,data,signal);
  let r,body;
  try{
    r=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:signal||AbortSignal.timeout(5000)});
    body=await r.json();
  }catch{throw Error('本地服务未响应，请运行项目里的 start.cmd 后重试')}
  if(!r.ok)throw Object.assign(Error(body.error||'请求失败，HTTP '+r.status),{status:r.status});
  return body;
}
function stop(){
  clearTimeout(timer);timer=null;
  pending?.controller.abort();
  pending=null;manualEnd=null;button.textContent='检查并纠正';
}
const dialog=$('access'),secret=$('secret');
let action='',connectionVersion=0;
function showConnection(ok,offline=false){
  ready=ok;
  $('connection').textContent=offline?'本地服务离线':ready?'DeepSeek · V4.1 Flash':'未接入 API';
  $('connection').dataset.ready=String(ok);
  if(!ready){auto.checked=false;stop()}
}
async function connection(next=''){
  const version=++connectionVersion;
  if(next)say('正在确认 API 连接…');
  try{
    const status=await post('status');
    if(version!==connectionVersion)return;
    showConnection(status.ready);
  }catch(e){
    if(version!==connectionVersion)return;
    showConnection(false,true);say(e.message,true);return;
  }
  if(next==='settings'||(!ready&&next)){openAccess(next);return}
  if(next){begin(next);return}
  if(!ready)say('');
  else if(!pending&&$('state').textContent.includes('接入'))say('已接入 DeepSeek');
}
function openAccess(next,reason){
  action=next;
  $('reason').textContent=reason||(ready?'已接入，可更换或清除密钥。':'纠错需要你的 API 密钥。也可以关闭此窗口，继续写作。');
  $('link').textContent=next==='auto'?'接入并开启自动纠错':next==='check'?'接入并检查正文':ready?'更换密钥':'仅接入';
  $('forget').hidden=!ready;
  $('problem').textContent='';
  say(ready?'可在设置中更换密钥':'等待接入 DeepSeek');
  if(!dialog.open)dialog.showModal();
  secret.focus();
}
$('close').onclick=()=>dialog.close();
dialog.onclose=()=>{
  secret.value='';
  if(!ready)say('');
};
async function changeKey(remove){
  const controls=dialog.querySelectorAll('button');
  controls.forEach(b=>b.disabled=true);
  $('problem').textContent='';
  ++connectionVersion;
  try{
    if(remove)await post('logout');
    else await post('login',{key:secret.value.trim()});
    secret.value='';
    const status=await post('status');
    showConnection(status.ready);
    if(!remove&&!ready)throw Error('浏览器未保留会话。请允许本机 Cookie，或在普通浏览器里打开编辑器。');
    if(!dialog.open)return;
    dialog.close();
    if(remove)say('已清除密钥');
    else if(action==='settings')say('密钥已接入，可开始检查');
    else begin(action);
  }catch(e){$('problem').textContent=e.message}
  finally{controls.forEach(b=>b.disabled=false)}
}
$('accessForm').onsubmit=e=>{e.preventDefault();changeKey(false)};
$('forget').onclick=()=>changeKey(true);
$('settings').onclick=()=>{prefs.close();connection('settings')};
$('words').onclick=()=>{prefs.close();$('vocabulary').showModal()};
$('closeWords').onclick=()=>$('vocabulary').close();
$('saveWords').onclick=()=>{
  try{
    const source=$('wordList').value.trim(),entries=parseDictionary(source);
    if(source)localStorage.setItem(vocabKey,source);else localStorage.removeItem(vocabKey);
    stop();deferred=null;dictionary=entries;$('wordProblem').textContent='';
    $('vocabulary').close();say('已保存 '+entries.length+' 条词典规则，下一次检查生效');schedule();
  }catch(e){$('wordProblem').textContent=e.message}
};
$('engine').onchange=$('limit').onchange=()=>{
  stop();deferred=null;initialCount=0;
  const hybrid=$('engine').value==='hybrid';
  $('engineHint').textContent=hybrid?'快速初查 · Pi 复查和手动检查，最多 3 轮':'初查和复查各调用一次模型';
  say(hybrid?'Pi 可按需读取前后各 600 字、相关词条和近期修改':'快速模式 · 每段最多增删 '+$('limit').value+' 字');
  schedule();
};
function node(tag,cls,content){
  const el=document.createElement(tag);el.className=cls;el.textContent=content;return el;
}
const mirror=$('mirror'),journal=$('journal'),logs=[];
function align(){
  // Let CSS track the writing surface, even when its padding changes but
  // its content width stays the same. Only the scrollbar needs compensation.
  mirror.style.right=(text.offsetWidth-text.clientWidth)+'px';
  mirror.scrollTop=text.scrollTop;
  mirror.scrollLeft=text.scrollLeft;
}
function highlight(){
  const fragment=document.createDocumentFragment();
  let end=0;
  for(const r of records.filter(r=>!r.undone&&!r.stale).sort((a,b)=>a.at-b.at)){
    if(r.at<end||!saved.startsWith(r.to,r.at))continue;
    r.mark=node('mark',r.to?'':'deletion',r.to);
    fragment.append(saved.slice(end,r.at),r.mark);
    end=r.at+r.to.length;
  }
  fragment.append(saved.slice(end)+(saved.endsWith('\n')?'\u200b':''));
  mirror.replaceChildren(fragment);align();
}
new ResizeObserver(align).observe(text);
text.addEventListener('scroll',align);
function locate(r){
  if(overlayHistory())showHistory(false);
  text.focus({preventScroll:true});
  text.setSelectionRange(r.at,r.at+(r.undone?r.from:r.to).length);
  if(!r.undone&&r.mark?.isConnected){
    text.scrollTop=Math.max(0,r.mark.offsetTop-text.clientHeight/2);
    r.mark.classList.add('focused');
    setTimeout(()=>r.mark?.classList.remove('focused'),1400);
  }else{text.blur();text.focus()}
  align();
}
// The mirror is behind the textarea. A simple click on a painted edit
// reveals its record, while drags and IME interactions stay in the editor.
text.addEventListener('click',e=>{
  if(composing||e.detail!==1||text.selectionStart!==text.selectionEnd)return;
  const edit=records.find(r=>!r.undone&&!r.stale&&r.mark?.isConnected&&
    Array.from(r.mark.getClientRects()).some(box=>
      e.clientX>=box.left-2&&e.clientX<=box.right+2&&e.clientY>=box.top&&e.clientY<=box.bottom));
  if(!edit)return;
  if(panel.hidden)showHistory(true);
  const item=edit.entry;
  item.scrollIntoView({block:'nearest'});
  item.classList.add('focused');
  setTimeout(()=>item.classList.remove('focused'),1400);
});
let offset=0,revision=0;
const pageSize=50,unsaved=[],anchors=new Map();
let deciding=false;
$('approvalFilter').hidden=!globalThis.desktopPost;
async function storeLog(op,options={}){
  if(globalThis.desktopPost)return desktopPost('history',{op,...options});
  // The legacy web preview keeps its original 50-entry in-memory buffer.
  if(op==='add'){unsaved.unshift(options.row);unsaved.splice(pageSize)}
  return {rows:[],blocked:0,total:0};
}
function logError(){
  $('logError').hidden=false;
  $('logError').textContent='检查日志读写失败。未保存的记录仅留在当前窗口，请及时导出并检查磁盘空间。';
  $('logCount').textContent=$('logError').textContent;
}
async function readLogs(blocked,offset,limit,pendingOnly=false){
  const local=blocked?unsaved.filter(row=>row.status==='已拦截'):unsaved;
  const recent=limit<0?local:local.slice(offset,offset+limit);
  const saved=await storeLog('list',{blocked,pendingOnly,offset:Math.max(0,offset-local.length),limit:limit<0?-1:limit-recent.length});
  return {pending:(saved.pending??0)+unsaved.filter(row=>row.status==='已拦截').length,total:saved.total+unsaved.length,blocked:saved.blocked+unsaved.filter(row=>row.status==='已拦截').length,rows:recent.concat(saved.rows)};
}
async function logResult(job,status,details={}){
  const row={uid:crypto.randomUUID(),time:new Date().toLocaleString('zh-CN',{hour12:false}),status,
    position:job.position,input:job.input,mode:job.mode,engine:job.engine,limit:job.limit,...job.usage,...details};
  if(globalThis.desktopPost&&row.editable)anchors.set(row.uid,{at:job.until-job.input.target.length,to:job.input.target});
  try{await storeLog('add',{row})}catch{anchors.delete(row.uid);unsaved.unshift(row);logError()}
  refreshLogs();
}
async function refreshLogs(){
  const version=++revision,onlyPending=$('pendingOnly').checked,filter=onlyPending||$('onlyBlocked').checked;
  let result;
  try{result=await readLogs(filter,offset,journal.open?pageSize:0,onlyPending)}
  catch{
    logError();
    result={rows:unsaved.filter(row=>!filter||row.status==='已拦截').slice(offset,offset+pageSize),
      total:unsaved.length,blocked:unsaved.filter(row=>row.status==='已拦截').length};
  }
  if(version!==revision)return;
  const {total,blocked:count,rows,pending:todo=0}=result;
  $('logs').textContent=todo&&globalThis.desktopPost?'检查日志 · 待审批 '+todo:count?'检查日志 · 拦截 '+count:'检查日志';
  $('logs').classList.toggle('alert',todo>0);
  $('pendingDot').hidden=!todo||!globalThis.desktopPost;
  if(!journal.open){
    $('logCount').textContent='共 '+total+' 条 · 拦截 '+count+' 条';
    return;
  }
  logs.splice(0,logs.length,...rows);
  const size=onlyPending?todo:filter?count:total;
  if(size<=offset&&offset){offset=Math.max(0,offset-pageSize);return refreshLogs()}
  $('previousLogs').disabled=!offset;
  $('nextLogs').disabled=offset+pageSize>=size;
  $('logCount').textContent=($('logError').hidden?'':$('logError').textContent+' ')+
    (size?'第 '+(offset+1)+'–'+(offset+rows.length)+' 条 · ':'')+'共 '+total+' 条 · 拦截 '+count+' 条'+(globalThis.desktopPost?' · 待审批 '+todo+' 条':'');
  $('exportLog').disabled=$('clearLog').disabled=!total;
  showLogs();
}
function diffLine(value,other,cls){
  const line=node('p',cls,'');
  if(typeof other!=='string'||value===other){line.textContent=value||'（空）';return line}
  const a=Array.from(value),b=Array.from(other);
  let i=0,j=0;
  while(i<a.length&&a[i]===b[i])i++;
  while(j<Math.min(a.length,b.length)-i&&a.at(-1-j)===b.at(-1-j))j++;
  line.append(a.slice(0,i).join(''),node('mark','',a.slice(i,a.length-j).join('')||'∅'),a.slice(a.length-j).join(''));
  return line;
}
function availableEdit(row){
  const edit=approvedEdit(saved,anchors.get(row.uid),row);
  return edit&&!records.some(r=>conflicts(edit,r))?edit:null;
}
function reviewControls(row,item){
  if(row.review){
    const labels={applied:'已通过并应用',accepted:'已认可 · 仅记录',rejected:'已拒绝'};
    const {decision,time,note,undone}=row.review;
    item.append(node('p','review-result',labels[decision]+(undone?' · 已撤销':'')+' · '+
      new Date(time).toLocaleString('zh-CN')+(note?'\n备注 · '+note:'')));
    return;
  }
  const panel=node('div','review-actions','');
  const edit=availableEdit(row);
  const accept=node('button','primary approve',edit?'通过并应用':'认可建议');
  const reject=node('button','reject','拒绝');
  const note=node('input','review-note','');
  note.maxLength=300;note.placeholder='审批备注（选填）';
  note.setAttribute('aria-label','审批备注');
  const canRate=row.proposal&&row.proposal!==row.input.target&&row.editable!==false;
  if(!edit)panel.append(node('span','meta',canRate?'历史记录或原文已变化，仅记录判断，不修改正文。':'没有可用的文字建议，可拒绝并备注原因。'));
  panel.append(note);
  if(canRate)panel.append(accept);
  panel.append(reject);
  accept.onclick=()=>decide(row,edit?'applied':'accepted',note.value);
  reject.onclick=()=>decide(row,'rejected',note.value);
  item.append(panel);
}
async function decide(row,decision,note){
  if(deciding)return;
  const edit=decision==='applied'?availableEdit(row):null;
  if(decision==='applied'&&(!edit||text.value!==saved||composing)){
    $('reviewStatus').textContent='原文已变化，未写入。请重新检查。';return;
  }
  deciding=true;
  $('reviewStatus').textContent='正在保存审批…';
  $('dismiss').disabled=$('clearLog').disabled=true;
  try{
    await storeLog('review',{row,decision,note});
    if(edit){
      stop();deferred=null;initialCount=0;
      edit.source='人工审批';
      apply([edit]);
      remember([edit],row.ms??0,row);
      render();
      say('已应用审批建议，可在修改记录中撤销');
    }
    anchors.delete(row.uid);
    $('reviewStatus').textContent=edit?'已通过并写入，可撤销。':decision==='accepted'?'已记录认可，正文未改。':'已拒绝，原文保留。';
    await refreshLogs();
  }catch{
    $('reviewStatus').textContent='审批未完成，请重新打开日志核对记录。';
  }finally{
    deciding=false;$('dismiss').disabled=$('clearLog').disabled=false;
  }
}
function showLogs(){
  const out=$('logRows');
  out.replaceChildren();
  out.scrollTop=0;
  for(const row of logs){
    const blocked=row.status==='已拦截';
    if($('onlyBlocked').checked&&!blocked)continue;
    const item=node('details','','');
    item.open=!out.childElementCount||blocked;
    const {target,left,right}=row.input;
    const candidate=row.proposal;
    item.append(node('summary',blocked?'blocked':'',row.status+' · '+row.time+' · '+row.mode+' '+Array.from(target).length+' 字 · 第 '+row.position+' 字起'+(row.ms!=null?' · '+row.ms+' ms':'')));
    item.append(node('p','meta',(row.engine==='agent'?'Pi Agent':'快速')+' · '+(row.rounds??'—')+' 轮 · '+(row.tokens??'—')+' Token · 增删上限 '+row.limit+' 字'));
    for(const step of row.trace??[]){
      item.append(node('span','meta','工具 · '+step.name));
      item.append(node('pre','',step.result===undefined?'已提交':JSON.stringify({参数:step.args,结果:step.result},null,2)));
    }
    if(row.reason)item.append(node('p','blocked',row.reason));
    item.append(node('span','meta','原文'),diffLine(target,candidate,'before'));
    if(candidate!=null)item.append(node('span','meta','模型建议'),diffLine(candidate,target,'after'));
    if(row.applied!=null && row.applied!==candidate)item.append(node('span','meta','实际写入'),diffLine(row.applied,target,'after'));
    if(row.personal)item.append(node('span','meta','已使用个人规则 · 回复尝试 → 恢复尝试'));
    if(left||right)item.append(node('span','meta','只读上下文 · 前 '+Array.from(left).length+' 字 / 后 '+Array.from(right).length+' 字'),node('p','',left+'〔检查片段〕'+right));
    if(blocked&&globalThis.desktopPost&&row.id)reviewControls(row,item);
    out.append(item);
  }
  if(!out.childElementCount)out.append(node('p','',$('pendingOnly').checked?'没有待审批的建议':$('onlyBlocked').checked?'没有拦截记录':'还没有检查日志'));
}
refreshLogs();
$('logs').onclick=()=>{offset=0;$('reviewStatus').textContent='';journal.showModal();refreshLogs()};
journal.oncancel=e=>{if(deciding)e.preventDefault()};
journal.onclose=()=>{if(!pending&&manualEnd!=null)run();else schedule()};
$('onlyBlocked').onchange=()=>{offset=0;$('pendingOnly').checked=false;refreshLogs()};
$('pendingOnly').onchange=()=>{offset=0;$('onlyBlocked').checked=false;refreshLogs()};
$('previousLogs').onclick=()=>{offset=Math.max(0,offset-pageSize);refreshLogs()};
$('nextLogs').onclick=()=>{offset+=pageSize;refreshLogs()};
$('dismiss').onclick=()=>journal.close();
$('clearLog').onclick=async()=>{
  if(!confirm('确定清空本机全部检查日志吗？清空后无法恢复。'))return;
  try{
    await storeLog('clear');
    anchors.clear();$('reviewStatus').textContent='';unsaved.length=0;offset=0;$('logError').hidden=true;
    await refreshLogs();
  }catch{logError()}
};
$('exportLog').onclick=async()=>{
  let rows;
  try{rows=(await readLogs(false,0,-1)).rows}
  catch{
    logError();
    if(!unsaved.length||!confirm('无法读取历史记录，仅导出当前窗口未保存的日志？'))return;
    rows=unsaved;
  }
  const blob=new Blob([JSON.stringify(rows,null,2)],{type:'application/json'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);link.download='AfterInk-日志-'+Date.now()+'.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
function render(){
  highlight();
  $('sample').hidden=!!saved;
  $('copy').hidden=$('draftHint').hidden=!saved;
  $('count').textContent=Array.from(saved).length+' 字';
  const active=records.filter(r=>!r.undone&&!r.stale).length;
  $('changeCount').hidden=!active;
  $('changeCount').textContent=String(active);
  $('total').textContent=records.length+' 处';
  $('requests').textContent=requests+' 次检查';
  if(!panel.hidden)renderHistory();
}
// Give a single-character replacement enough context to read in the
// sidebar. The original edit range still owns highlighting and undo.
const wordSegments=new Intl.Segmenter('zh-CN',{granularity:'word'});
function displayChange({from,to},context,index){
  if(!/^\p{Script=Han}$/u.test(from)||!/^\p{Script=Han}$/u.test(to))return;
  const word=wordSegments.segment(context).containing(index);
  if(!word?.isWordLike||word.segment.length>4||word.segment.length===to.length)return;
  const offset=index-word.index;
  return {from:word.segment.slice(0,offset)+from+word.segment.slice(offset+to.length),to:word.segment};
}
function renderHistory(){
  const list=$('history');
  list.replaceChildren();
  if(!records.length){
    list.innerHTML='<div class="blank"><svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M30 21V9a3 3 0 0 0-3-3H10a3 3 0 0 0-3 3v26a3 3 0 0 0 3 3h14M13 14h11m-11 7h8m-8 7h4"/><path d="m24 33 5 5 10-13" stroke="var(--mint)" stroke-width="2.5"/></svg>暂无修改<p>纠正后可定位原文，逐字撤销。</p></div>';
  }
  for(const r of records){
    const item=node('div','entry',''),top=node('div','row',''),diff=node('b','','');
    r.entry=item;
    const {from,to}=r.display??r;
    diff.append(node('del','',from||'新增'),'  →  ',node('strong','',to||'已删除'));
    const undoButton=node('button','',r.undone?'已撤销':r.stale?'已编辑':'撤销');
    undoButton.disabled=r.stale||r.undone;
    undoButton.onclick=()=>undo(r);
    top.append(diff,undoButton);
    const row=node('div','row meta',''),loc=node('button','link',r.stale?'原位置已失效':'定位 · 第 '+(Array.from(saved.slice(0,r.at)).length+1)+' 字');
    loc.disabled=r.stale;
    loc.onclick=()=>locate(r);
    row.append(loc,(r.source?r.source+' · ':'')+r.time);
    item.append(top,node('p','',r.context.replace(/^[，。！？；、\s]+/u,'')),row);
    list.append(item);
  }
}
function apply(changes,excluded=null){
  const next=replace(saved,changes);
  const {selectionStart:a,selectionEnd:b,selectionDirection:dir,scrollTop:y}=text;
  for(const c of [...changes].reverse())text.setRangeText(c.to,c.at,c.at+c.from.length,'preserve');
  text.setSelectionRange(remap(a,changes),remap(b,changes),dir);text.scrollTop=y;
  for(const r of records)if(!r.stale&&r!==excluded)r.at=remap(r.at,changes);
  cursor=remap(cursor,changes);
  if(manualEnd!==null)manualEnd=remap(manualEnd,changes);
  for(const [uid,a] of anchors){
    if(changes.some(c=>conflicts(c,a)))anchors.delete(uid);
    else a.at=remap(a.at,changes);
  }
  saved=next;
}
function remember(changes,ms,approval){
  let shift=0;
  for(const c of changes){
    const at=c.at+shift;
    const start=Math.max(0,at-8),context=saved.slice(start,at+c.to.length+8);
    records.unshift({...c,at,approval,context,display:displayChange(c,context,at-start),
      ms,time:new Date().toLocaleTimeString('zh-CN',{hour12:false})});
    shift+=c.to.length-c.from.length;
  }
}
function undo(r){
  if(composing||r.stale||r.undone||!saved.startsWith(r.to,r.at))return;
  stop();deferred=null;
  apply([{at:r.at,from:r.to,to:r.from}],r);r.undone=true;
  say('已撤销，本次不会重复修改此处');render();schedule();
  if(r.approval)storeLog('undo',{row:r.approval}).then(refreshLogs).catch(()=>say('已撤销，审批记录未同步',true));
}
const idleMs=800;
let lastInput=-Infinity;
function typing(){
  lastInput=performance.now();
  clearTimeout(timer);timer=null;
}
async function waitForPause(job){
  while(pending===job){
    if(journal.open)await new Promise(resolve=>journal.addEventListener('close',resolve,{once:true}));
    else if(composing)await new Promise(resolve=>text.addEventListener('compositionend',resolve,{once:true}));
    else{
      const delay=idleMs-(performance.now()-lastInput);
      if(delay<=0||job.mode==='手动'&&job.sent>=lastInput)return;
      await new Promise(resolve=>setTimeout(resolve,delay));
    }
  }
}
function changed(){
  typing();
  const value=text.value;
  if(value===saved){hint=null;schedule();return}
  const at=relocate(records,saved,value,hint);
  relocate(anchors.values(),saved,value,hint);
  for(const [uid,a] of anchors)if(a.stale)anchors.delete(uid);
  if(deferred&&at<deferred.snapshotEnd)deferred=null;
  hint=null;
  if((pending && at<pending.end) || (manualEnd!=null && at<manualEnd)){
    stop();say('原文已变动，旧结果已取消');
  }
  if(at<cursor){
    initialCount=0;
    const start=value.slice(0,at);
    cursor=Math.max(start.lastIndexOf('。'),start.lastIndexOf('\n'),start.lastIndexOf('！'),start.lastIndexOf('？'))+1;
  }
  if(ready&&!auto.checked&&!pending&&manualEnd===null)say('有新输入，可检查正文');
  saved=value;render();schedule();
}
function schedule(){
  if(pending||!auto.checked||!ready||composing||journal.open)return;
  clearTimeout(timer);
  timer=setTimeout(()=>{timer=null;run()},Math.max(160,idleMs-(performance.now()-lastInput)));
}
function completePass(job){
  pending=null;
  if(job.mode==='补查')deferred=null;
  else if(job.mode==='复查')initialCount=0;
  else{
    cursor=job.until;
    if(job.mode==='初查'&&Number($('review').value))initialCount++;
  }
  if(job.mode==='手动')setTimeout(run,0);
  else schedule();
}
async function run(){
  if(!ready||pending||journal.open||composing)return;
  const manual=manualEnd!=null;
  if(!manual&&performance.now()-lastInput<idleMs){schedule();return}
  if(!manual&&!auto.checked)return;
  const gap=manual?0:Number($('gap').value);
  const every=Number($('review').value);
  const retry=!manual&&deferred&&Array.from(saved.slice(deferred.snapshotEnd)).length>=30&&
    Array.from(saved.slice(deferred.until,text.selectionStart)).length>=gap;
  const review=!retry&&!manual&&every>0&&initialCount>=every;
  const mode=manual?'手动':retry?'补查':review?'复查':'初查';
  const useAgent=$('engine').value==='hybrid'&&mode!=='初查';
  const input=retry?{...deferred.input,right:safeRight(saved,deferred.until,120,dictionary)}:
    review?reviewFor(saved,cursor,text.selectionStart,gap,every,dictionary):
    windowFor(saved,cursor,text.selectionStart,gap,manualEnd,dictionary);
  if(!input){
    if(review){initialCount=0;schedule();return}
    if(manual){
      stop();
      const edits=records.length-manualStart;
      const summary=edits?'已修改 '+edits+' 处':'没有新的修改';
      say('检查完成 · '+summary+(held?'，暂缓 '+held+' 段':'')+(skipped?'，已拦截 '+skipped+' 段不符合规则的建议':''),skipped>0);
      schedule();
    }
    else if(!requests||!$('state').textContent.includes('完成'))say('等待更多后文 · 保护光标前 '+gap+' 字');
    return;
  }
  const {left,target,right}=input,start=retry?deferred.until-target.length:review?cursor-target.length:cursor,until=start+target.length;
  if(retry&&saved.slice(start-left.length,until)!==left+target){deferred=null;schedule();return}
  if(!/[一-鿿]/.test(target)){cursor=until;if(review)initialCount=0;setTimeout(run,0);return}
  const extra=useAgent?agentData(saved,start,input,dictionary,records):null;
  const job={sent:performance.now(),controller:new AbortController(),end:until+(extra?.after??right).length,input,until,mode,
    engine:useAgent?'agent':'fast',snapshotEnd:saved.length,limit:Number($('limit').value),
    position:Array.from(saved.slice(0,start)).length+1};
  pending=job;
  say((useAgent?'Pi 正在':'正在')+(manual?'检查':mode)+' '+Array.from(target).length+' 字，可继续输入…');
  requests++;$('requests').textContent=requests+' 次检查';
  try{
    const result=await post('check',{...input,engine:job.engine,limit:job.limit,...(extra?{extra}:{})},job.controller.signal);
    job.usage={rounds:result.rounds??1,tokens:result.tokens,trace:result.trace};
    await waitForPause(job);
    if(pending!==job)return;
    if(composing || text.value!==saved || saved.slice(start-left.length,job.end)!==left+target+(extra?.after??right) ||
       (!manual && Array.from(saved.slice(until,text.selectionStart)).length<gap)){
      stop();say('输入位置已变化，已跳过旧结果');schedule();return;
    }
    if(result.deferred){
      const later=review&&Array.from(extra.after).length<600;
      if(later)deferred={snapshotEnd:job.snapshotEnd,input,until};
      held++;
      const reason=later?'上下文不足，再输入 30 字后补查一次':'上下文不足，保留原文';
      logResult(job,'暂缓',{ms:result.ms,reason});say(reason);
      $('timing').textContent=result.ms+' ms';completePass(job);return;
    }
    if(result.blocked){
      const proposal=typeof result.output?.text==='string'?result.output.text:JSON.stringify(result.output);
      logResult(job,'已拦截',{proposal,editable:typeof result.output?.text==='string'&&!!proposal.trim()&&proposal!==target,reason:result.blocked,ms:result.ms,applied:target});
      skipped++;
      $('timing').textContent=result.ms+' ms';
      say('已拦截模型建议，原文未改。可在「检查日志」审批',true);
      completePass(job);
      return;
    }
    const proposal=replace(target,result.changes);
    const changes=withPreference(input,result.changes,dictionary)
      .map(c=>({...c,at:start+c.at,source:c.source||(useAgent?'Pi '+mode:review?'复查':'')}))
      .filter(c=>!records.some(r=>conflicts(c,r)));
    if(changes.length){
      apply(changes);
      job.until=remap(until,changes);
    }
    logResult(job,changes.length?'已修改':'未修改',{proposal,ms:result.ms,applied:saved.slice(start,job.until),
      personal:changes.some(c=>c.source==='个人规则')});
    remember(changes,result.ms);
    $('timing').textContent=result.ms+' ms';
    const progress=mode==='初查'&&every?' · '+(initialCount+1)+'/'+every+' 段':'';
    say((useAgent?'Pi ':'')+mode+'完成 · '+changes.length+' 处修改'+progress);
    completePass(job);render();
  }catch(e){
    if(pending!==job)return;
    if(/模型增删|疑似改写|无效的建议|位置不唯一/.test(e.message)){
      logResult(job,'已拦截',{reason:e.message+'。旧服务未返回模型建议。'});
      skipped++;
      say('本段完成 · 建议不符合规则，保留原文',true);
      completePass(job);
      return;
    }
    logResult(job,'检查失败',{reason:e.message});
    stop();auto.checked=false;
    if(e.status===401||e.message==='密钥无效'){
      showConnection(false);
      openAccess(manual?'check':'auto',e.status===401?'密钥会话已失效。重新接入后可继续，正文已保留。':'DeepSeek 拒绝了当前密钥，请检查后重新接入。');
      return;
    }
    say(e.message+'，已停止检查并保留原文',true);
  }
}
text.addEventListener('beforeinput',()=>{typing();hint=text.selectionStart});
text.addEventListener('input',changed);
text.addEventListener('compositionstart',()=>{typing();composing=true;say('正在选字，暂停写入')});
text.addEventListener('compositionend',()=>{
  composing=false;changed();say(pending?'正在检查…':'选字结束');
  if(manualEnd!=null&&!pending)run();else schedule();
});
text.addEventListener('click',schedule);
text.addEventListener('keyup',schedule);
function insertSample(){
  const pos=text.selectionEnd;
  text.setRangeText((pos?'\n':'')+sample,pos,pos,'end');hint=pos;changed();text.focus();
}
$('sample').onclick=insertSample;
$('insertSample').onclick=()=>{prefs.close();insertSample()};
auto.onchange=()=>{
  stop();
  if(auto.checked){auto.checked=false;connection('auto')}
  else say('自动纠错已关闭');
};
$('gap').onchange=()=>{stop();schedule()};
$('review').onchange=()=>{
  deferred=null;
  if(manualEnd!=null)return;
  if(['复查','补查'].includes(pending?.mode))stop();
  initialCount=0;
  const n=Number($('review').value);
  say(n?'每 '+n+' 次初查后复查约 '+(n*30)+' 字':'已关闭复查');
  schedule();
};
button.onclick=()=>{
  if(manualEnd!=null){stop();auto.checked=false;say('已停止检查');return}
  connection('check');
};
function begin(next){
  if(next==='auto'){auto.checked=true;say('已开启，按光标位置分段检查');schedule();return}
  if(!saved.trim()||composing){say('请先输入正文并完成选字',true);text.focus();return}
  stop();deferred=null;held=0;initialCount=0;skipped=0;manualStart=records.length;cursor=0;manualEnd=saved.length;button.textContent='停止检查';run();
}
window.addEventListener('focus',()=>{if(!dialog.open)connection()});
render();connection();

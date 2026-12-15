import {windowFor,reviewFor,relocate,replace,withPreference,parseDictionary,agentData,remap,conflicts} from './engine.mjs';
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
  $('notice').textContent=error?message:'';
  $('notice').hidden=!error;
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
  if(!ready)say('尚未接入，点击纠错按钮即可设置密钥');
  else if(!pending&&(!$('state').textContent||$('state').textContent.includes('接入')))say('已就绪，可检查正文');
}
function openAccess(next,reason){
  action=next;
  $('reason').textContent=reason||(ready?'已接入，可更换或清除密钥。':'本地服务已启动。当前没有有效的密钥会话，接入后可继续，正文会保留。');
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
  if(!ready)say('尚未接入，点击纠错按钮即可设置密钥');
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
$('settings').onclick=()=>connection('settings');
$('words').onclick=()=>$('vocabulary').showModal();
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
  mirror.style.width=text.clientWidth+'px';
  mirror.style.height=text.clientHeight+'px';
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
  text.focus({preventScroll:true});
  text.setSelectionRange(r.at,r.at+(r.undone?r.from:r.to).length);
  if(!r.undone&&r.mark?.isConnected){
    text.scrollTop=Math.max(0,r.mark.offsetTop-text.clientHeight/2);
    r.mark.classList.add('focused');
    setTimeout(()=>r.mark?.classList.remove('focused'),1400);
  }else{text.blur();text.focus()}
  align();
}
let offset=0,revision=0;
const pageSize=50,unsaved=[];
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
async function readLogs(blocked,offset,limit){
  const local=blocked?unsaved.filter(row=>row.status==='已拦截'):unsaved;
  const recent=limit<0?local:local.slice(offset,offset+limit);
  const saved=await storeLog('list',{blocked,offset:Math.max(0,offset-local.length),limit:limit<0?-1:limit-recent.length});
  return {total:saved.total+unsaved.length,blocked:saved.blocked+unsaved.filter(row=>row.status==='已拦截').length,rows:recent.concat(saved.rows)};
}
async function logResult(job,status,details={}){
  const row={time:new Date().toLocaleString('zh-CN',{hour12:false}),status,
    position:job.position,input:job.input,mode:job.mode,engine:job.engine,limit:job.limit,...job.usage,...details};
  try{await storeLog('add',{row})}catch{unsaved.unshift(row);logError()}
  refreshLogs();
}
async function refreshLogs(){
  const version=++revision,filter=$('onlyBlocked').checked;
  let result;
  try{result=await readLogs(filter,offset,journal.open?pageSize:0)}
  catch{
    logError();
    result={rows:unsaved.filter(row=>!filter||row.status==='已拦截').slice(offset,offset+pageSize),
      total:unsaved.length,blocked:unsaved.filter(row=>row.status==='已拦截').length};
  }
  if(version!==revision)return;
  const {total,blocked:count,rows}=result;
  $('logs').textContent=count?'检查日志 · 拦截 '+count:'检查日志';
  $('logs').classList.toggle('alert',count>0);
  if(!journal.open){
    $('logCount').textContent='共 '+total+' 条 · 拦截 '+count+' 条';
    return;
  }
  logs.splice(0,logs.length,...rows);
  const size=filter?count:total;
  $('previousLogs').disabled=!offset;
  $('nextLogs').disabled=offset+pageSize>=size;
  $('logCount').textContent=($('logError').hidden?'':$('logError').textContent+' ')+
    (size?'第 '+(offset+1)+'–'+(offset+rows.length)+' 条 · ':'')+'共 '+total+' 条 · 拦截 '+count+' 条';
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
    out.append(item);
  }
  if(!out.childElementCount)out.append(node('p','',$('onlyBlocked').checked?'没有拦截记录':'还没有检查日志'));
}
refreshLogs();
$('logs').onclick=()=>{offset=0;journal.showModal();refreshLogs()};
$('onlyBlocked').onchange=()=>{offset=0;refreshLogs()};
$('previousLogs').onclick=()=>{offset=Math.max(0,offset-pageSize);refreshLogs()};
$('nextLogs').onclick=()=>{offset+=pageSize;refreshLogs()};
$('dismiss').onclick=()=>journal.close();
$('clearLog').onclick=async()=>{
  if(!confirm('确定清空本机全部检查日志吗？清空后无法恢复。'))return;
  try{
    await storeLog('clear');
    unsaved.length=0;offset=0;$('logError').hidden=true;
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
  const list=$('history');
  $('count').textContent=Array.from(saved).length+' 字';
  $('total').textContent=records.length+' 处';
  $('requests').textContent=requests+' 次检查';
  list.replaceChildren();
  if(!records.length){
    list.innerHTML='<div class="blank"><svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M30 21V9a3 3 0 0 0-3-3H10a3 3 0 0 0-3 3v26a3 3 0 0 0 3 3h14M13 14h11m-11 7h8m-8 7h4"/><path d="m24 33 5 5 10-13" stroke="var(--mint)" stroke-width="2.5"/></svg>暂无修改<p>纠正后可定位原文，逐字撤销。</p></div>';
  }
  for(const r of records){
    const item=node('div','entry',''),top=node('div','row',''),diff=node('b','','');
    diff.append(node('del','',r.from||'新增'),'  →  ',node('strong','',r.to||'已删除'));
    const undoButton=node('button','',r.undone?'已撤销':r.stale?'已编辑':'撤销');
    undoButton.disabled=r.stale||r.undone;
    undoButton.onclick=()=>undo(r);
    top.append(diff,undoButton);
    const row=node('div','row meta',''),loc=node('button','link',r.stale?'原位置已失效':'定位 · 第 '+(Array.from(saved.slice(0,r.at)).length+1)+' 字');
    loc.disabled=r.stale;
    loc.onclick=()=>locate(r);
    row.append(loc,(r.source?r.source+' · ':'')+r.time+' · '+r.ms+' ms');
    item.append(top,node('p','',r.context),row);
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
  saved=next;
}
function undo(r){
  if(composing||r.stale||r.undone||!saved.startsWith(r.to,r.at))return;
  stop();deferred=null;
  apply([{at:r.at,from:r.to,to:r.from}],r);r.undone=true;
  say('已撤销，本次不会重复修改此处');render();schedule();
}
function changed(){
  const value=text.value;
  if(value===saved){hint=null;return}
  const at=relocate(records,saved,value,hint);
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
  if(pending||!auto.checked||!ready||timer!=null)return;
  timer=setTimeout(()=>{timer=null;run()},450);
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
  if(!ready||pending)return;
  if(composing){schedule();return}
  const manual=manualEnd!=null;
  if(!manual&&!auto.checked)return;
  const gap=manual?0:Number($('gap').value);
  const every=Number($('review').value);
  const retry=!manual&&deferred&&Array.from(saved.slice(deferred.snapshotEnd)).length>=30&&
    Array.from(saved.slice(deferred.until,text.selectionStart)).length>=gap;
  const review=!retry&&!manual&&every>0&&initialCount>=every;
  const mode=manual?'手动':retry?'补查':review?'复查':'初查';
  const useAgent=$('engine').value==='hybrid'&&mode!=='初查';
  const input=retry?{...deferred.input,right:Array.from(saved.slice(deferred.until)).slice(0,120).join('')}:
    review?reviewFor(saved,cursor,text.selectionStart,gap,every):
    windowFor(saved,cursor,text.selectionStart,gap,manualEnd);
  if(!input){
    if(manual){
      stop();
      const edits=records.length-manualStart;
      const summary=edits?'已修改 '+edits+' 处，可逐条撤销':'没有新的修改';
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
  const job={controller:new AbortController(),end:until+(extra?.after??right).length,input,until,mode,
    engine:useAgent?'agent':'fast',snapshotEnd:saved.length,limit:Number($('limit').value),
    position:Array.from(saved.slice(0,start)).length+1};
  pending=job;
  say((useAgent?'Pi 正在':'正在')+(manual?'检查':mode)+' '+Array.from(target).length+' 字，可继续输入…');
  requests++;$('requests').textContent=requests+' 次检查';
  try{
    const result=await post('check',{...input,engine:job.engine,limit:job.limit,...(extra?{extra}:{})},job.controller.signal);
    job.usage={rounds:result.rounds??1,tokens:result.tokens,trace:result.trace};
    while(composing && pending===job)await new Promise(resolve=>text.addEventListener('compositionend',resolve,{once:true}));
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
      logResult(job,'已拦截',{proposal,reason:result.blocked,ms:result.ms,applied:target});
      skipped++;
      $('timing').textContent=result.ms+' ms';
      say('已拦截模型建议，原文未改。可在「检查日志」查看详情',true);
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
    let shift=0;
    for(const c of changes){
      const at=c.at+shift;
      records.unshift({...c,at,context:saved.slice(Math.max(0,at-8),at+c.to.length+8),
        ms:result.ms,time:new Date().toLocaleTimeString('zh-CN',{hour12:false})});
      shift+=c.to.length-c.from.length;
    }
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
text.addEventListener('beforeinput',()=>{hint=text.selectionStart});
text.addEventListener('input',changed);
text.addEventListener('compositionstart',()=>{composing=true;say('正在选字，暂停写入')});
text.addEventListener('compositionend',()=>{
  composing=false;changed();say(pending?'正在检查…':'选字结束');
  if(manualEnd!=null&&!pending)run();else schedule();
});
text.addEventListener('click',schedule);
text.addEventListener('keyup',schedule);
$('sample').onclick=()=>{
  const pos=text.selectionEnd;
  text.setRangeText((pos?'\n':'')+sample,pos,pos,'end');hint=pos;changed();text.focus();
};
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
  say(n?'每 '+n+' 次初查后复查最近 '+(n*30)+' 字':'已关闭复查');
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

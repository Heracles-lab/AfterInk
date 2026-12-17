const $=x=>document.getElementById(x);
try{if(localStorage.getItem('afterink.theme')==='dark')document.documentElement.dataset.theme='dark'}catch{}
let controller;
async function post(path,data={},signal){
  if(globalThis.desktopPost)return desktopPost(path,data,signal);
  const r=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal});
  const obj=await r.json();
  if(!r.ok)throw Error(obj.error||'请求失败');
  return obj;
}
function ready(ok){
  $('key').placeholder=ok?'已接入，留空可沿用当前密钥':'sk-…';
  $('forget').hidden=!ok;
  $('compare').textContent=ok?'运行 A/B 对比':'接入并运行 A/B 对比';
}
post('status').then(s=>ready(s.ready));
$('forget').onclick=async()=>{await post('logout');ready(false);$('key').value='';$('status').textContent='已清除'};
async function start(test){
  const status=$('status');
  const buttons=document.querySelectorAll('button');
  buttons.forEach(b=>b.disabled=true);
  try{
    if($('key').value.trim()){
      await post('login',{key:$('key').value.trim()});
      $('key').value='';ready(true);
    }else if(!(await post('status')).ready)throw Error('请先输入密钥');
    if(!test){location.href='/';return}
    $('details').replaceChildren();
    status.textContent='正在逐条请求模型，请保持页面打开…';
    controller=new AbortController();
    $('cancel').hidden=$('cancel').disabled=false;
    if(test==='compare'){
      const {results,summary,limit}=await post('compare',{limit:Number($('limit').value)},controller.signal);
      status.textContent='对比完成 · 增删上限 '+limit+' 字 · 按参考答案完全一致计分';
      const add=line=>{
        const p=document.createElement('p');p.className='result';p.textContent=line;$('details').append(p);
      };
      for(const [name,s] of Object.entries(summary)){
        add((name==='fast'?'快速纠错':'Pi Agent')+'  ·  通过 '+s.passed+'/10  ·  纠正 '+s.correct+'/'+s.errors+
          '  ·  误改 '+s.falseEdits+'/'+s.controls+'  ·  拦截 '+s.blocked+'  ·  暂缓 '+s.deferred+
          '\n平均 '+(s.averageMs??'—')+' ms  ·  '+s.calls+' 次请求  ·  '+(s.tokens??'—')+' Token');
      }
      const describe=r=>(r.pass?'✓ ':'× ')+(r.error|| (r.deferred?'暂缓判断':r.actual))+'  ·  '+(r.ms??'—')+' ms  ·  '+(r.tokens??'—')+' Token'+
        (r.trace?.length?'\n工具   '+r.trace.map(t=>t.name).join(' → '):'');
      results.fast.forEach((r,i)=>add((i+1)+'. '+r.target+r.right+'\n预期   '+r.expected+'\n快速   '+describe(r)+'\nPi       '+describe(results.agent[i])));
      return;
    }
    const {rows}=await post('bench',{},controller.signal);
    const timed=rows.filter(x=>x.ms);
    status.textContent='通过 '+rows.filter(x=>x.pass).length+' / '+rows.length+' 条'+(timed.length?' · 单次平均 '+Math.round(timed.reduce((n,x)=>n+x.ms,0)/timed.length)+' ms':'');
    for(const row of rows){
      const p=document.createElement('p');p.className='result';
      p.textContent=(row.pass?'✓ ':'× ')+row.target+row.right+'\n'+(row.error||((row.target===row.actual?'无改动':row.actual)+' · '+row.ms+' ms'))+(row.pass?'':'\n预期  '+row.expected);
      if(row.output)p.textContent+='\n模型返回  '+JSON.stringify(row.output);
      $('details').append(p);
    }
  }catch(e){status.textContent=e.name==='AbortError'?'已停止，已发出的请求可能计费':e.message}
  finally{controller=null;$('cancel').hidden=true;buttons.forEach(b=>b.disabled=false)}
}
$('save').onclick=()=>start(false);
$('run').onclick=()=>start(true);
$('compare').onclick=()=>start('compare');
$('cancel').onclick=()=>controller?.abort();

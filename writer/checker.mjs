import {windowFor,reviewFor,remap,withPreference,relocate} from '../engine.mjs';
import {project,commit} from './document.mjs';

const every=3,idle=800;

// Only one in-flight request. Results received during typing stay queued until
// the next pause, and are rechecked against the current document and caret.
export function checker({request,status,count,failed,size=30,gap=30}){
  let view,snapshot,cursor=0,passes=0,timer,pending,enabled=false;
  let composing=false,applying=false,paused=false,lastInput=0;

  function cancel(){
    clearTimeout(timer);
    pending?.controller.abort();
    pending=null;
  }
  function schedule(){
    clearTimeout(timer);
    if(!enabled||!view||composing||paused||pending&&!pending.result)return;
    timer=setTimeout(run,Math.max(150,idle-(performance.now()-lastInput)));
  }
  function update(current,old){
    view=current;
    if(!snapshot||view.state.doc!==old?.doc){
      const before=snapshot;
      snapshot=project(view.state.doc);
      count(snapshot.count);
      if(!before||applying)return;
      lastInput=performance.now();
      if(before.text!==snapshot.text){
        const hint=before.offset(old.selection.from);
        const at=relocate([],before.text,snapshot.text,hint);
        if(pending&&at<pending.end)cancel();
        if(at<cursor){
          passes=0;
          const prefix=snapshot.text.slice(0,at);
          cursor=Math.max(...['。','！','？','\n'].map(s=>prefix.lastIndexOf(s)))+1;
        }
      }else if(pending)cancel(); // Formatting changes can split an editable run.
    }else if(old.selection.eq(view.state.selection))return;
    if(!applying)schedule();
  }
  function finish(job){
    const {input,until,start,result}=job;
    const {text}=snapshot;
    pending=null;
    if(text.slice(start-input.left.length,job.end)!==input.left+input.target+input.right||
      Array.from(text.slice(until,snapshot.offset(view.state.selection.from))).length<gap){
      status('idle');
      return;
    }
    const edits=result.blocked?[]:withPreference(input,result.changes).map(c=>({...c,at:start+c.at}));
    applying=true;
    try{
      const changed=commit(view,snapshot,edits);
      cursor=remap(until,changed);
      passes=job.review?0:passes+1;
    }finally{applying=false}
    status('idle');
    schedule();
  }
  async function run(){
    if(!enabled||paused||composing)return;
    if(view.composing||performance.now()-lastInput<idle){schedule();return}
    if(!view.state.selection.empty){status('idle');return}
    try{
      if(pending){
        if(pending.result)finish(pending);
        return;
      }
      const {text}=snapshot;
      const caret=snapshot.offset(view.state.selection.from);
      const review=passes>=every;
      const input=review?reviewFor(text,cursor,caret,gap,every,[],size):windowFor(text,cursor,caret,gap,null,[],size);
      if(!input){
        if(review){passes=0;schedule();return}
        status('idle',text.trim()&&cursor===0?'自动纠错 · 等待更多后文':undefined);
        return;
      }
      const start=review?cursor-input.target.length:cursor;
      const until=start+input.target.length;
      if(!/[一-鿿]/.test(input.target)){
        cursor=until;
        if(review)passes=0;
        schedule();
        return;
      }
      const job={start,until,input,review,end:until+input.right.length,controller:new AbortController()};
      pending=job;
      status('checking');
      try{job.result=await request(input,job.controller.signal)}
      catch(error){if(pending!==job)return;throw error}
      if(job===pending)schedule();
    }catch(error){
      cancel();
      enabled=false;
      failed(error);
    }
  }
  return {
    update,
    attach(editor){
      update(editor);
      editor.dom.addEventListener('compositionstart',()=>{composing=true;clearTimeout(timer)},true);
      editor.dom.addEventListener('compositionend',()=>{
        composing=false;lastInput=performance.now();schedule();
      },true);
      editor.dom.addEventListener('beforeinput',()=>{lastInput=performance.now();schedule()},true);
    },
    pause(value){paused=value;schedule()},
    enable(value,options){
      cancel();
      if(options&&(size!==options.size||gap!==options.gap)){
        ({size,gap}=options);
        passes=0;
      }
      enabled=value;
      status(value?'idle':'off');
      schedule();
    }
  };
}

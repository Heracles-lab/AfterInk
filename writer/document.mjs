import {Plugin,PluginKey} from '@milkdown/kit/prose/state';
import {Decoration,DecorationSet} from '@milkdown/kit/prose/view';
import {closeHistory,isHistoryTransaction} from '@milkdown/kit/prose/history';
import {$prose} from '@milkdown/kit/utils';
import {conflicts} from '../engine.mjs';

// The engine counts UTF-16 offsets in visible text. Markdown delimiters and
// ProseMirror's structural tokens have no offsets in that string.
export function project(doc){
  const runs=[];
  let text='',count=0;
  doc.descendants((node,pos)=>{
    if(node.isTextblock){
      if(text)text+='\n';
      if(node.type.spec.code||node.type.name==='code_block')return false;
    }
    if(node.isText){
      count+=Array.from(node.text.replace(/\s/g,'')).length;
      if(node.marks.some(m=>m.type.spec.code||/code|link|math/.test(m.type.name))){
        text+='\n';
      }else{
        runs.push({start:text.length,end:text.length+node.text.length,pos,marks:node.marks});
        text+=node.text;
      }
    }else if(node.isLeaf&&node.isInline)text+='\n';
  });
  return {
    text,count,
    offset(pos){
      let n=0;
      for(const r of runs){
        if(pos<r.pos)break;
        n=Math.min(r.end,r.start+pos-r.pos);
      }
      return n;
    },
    locate(edit){
      const end=edit.at+edit.from.length;
      if(!text.startsWith(edit.from,edit.at))return null;
      const r=runs.find(r=>r.start<=edit.at&&end<=r.end);
      if(!r)return null; // Never splice across markup, block boundaries or protected nodes.
      return {...edit,at:r.pos+edit.at-r.start,marks:r.marks};
    }
  };
}

const key=new PluginKey('afterink');
let serial=0;
function track(tr,records){
  if(!tr.docChanged)return records;
  const next=[];
  for(const r of records){
    const current=r.undone?r.from:r.to;
    const end=r.at+current.length;
    const a=tr.mapping.mapResult(r.at,1),b=tr.mapping.mapResult(end,-1);
    const matches=(p,q,str)=>q-p===str.length&&tr.doc.textBetween(p,q,'\n','\n')===str;
    if(!a.deleted&&!b.deleted&&matches(a.pos,b.pos,current)){
      next.push({...r,at:a.pos});
    }else if(isHistoryTransaction(tr)||tr.getMeta(key)?.restore===r.id){
      // Ctrl+Z / redo must also swap the correction's protected range.
      const start=tr.mapping.map(r.at,-1),stop=tr.mapping.map(end,1);
      if(matches(start,stop,r.undone?r.to:r.from))
        next.push({...r,at:start,undone:!r.undone});
    }
  }
  return next.concat(tr.getMeta(key)?.added??[]);
}

function decorations(doc,records){
  const list=[];
  for(const r of records){
    if(r.undone)continue;
    const attrs={class:'ink-change','data-ink':String(r.id),
      title:(r.from||'插入')+' → '+(r.to||'删除')+'　Ctrl + 单击还原'};
    if(r.to)list.push(Decoration.inline(r.at,r.at+r.to.length,attrs));
    else list.push(Decoration.widget(r.at,()=>{
      const marker=document.createElement('span');
      for(const [k,v] of Object.entries(attrs))marker.setAttribute(k,v);
      marker.classList.add('ink-deletion');
      return marker;
    },{key:'deleted-'+r.id}));
  }
  return DecorationSet.create(doc,list);
}

function splice(tr,p,remove,str,marks){
  if(str)tr.replaceWith(p,p+remove.length,tr.doc.type.schema.text(str,marks));
  else tr.delete(p,p+remove.length);
}

export function proofingPlugin(onUpdate){
  return $prose(()=>new Plugin({
    key,
    state:{
      init:()=>({records:[],marks:DecorationSet.empty}),
      apply(tr,prev){
        if(!tr.docChanged)return prev;
        const records=track(tr,prev.records);
        return {records,marks:decorations(tr.doc,records)};
      }
    },
    props:{
      decorations:state=>key.getState(state).marks,
      handleDOMEvents:{mousedown(view,event){
        const id=event.target.closest('[data-ink]')?.dataset.ink;
        if(!id||!event.ctrlKey||view.composing||event.button!==0)return false;
        const r=key.getState(view.state).records.find(r=>String(r.id)===id&&!r.undone);
        if(!r)return false;
        event.preventDefault();
        const tr=closeHistory(view.state.tr);
        const marks=r.to?tr.doc.nodeAt(r.at)?.marks:r.marks;
        splice(tr,r.at,r.to,r.from,marks);
        view.dispatch(tr.setMeta(key,{restore:r.id}));
        view.dispatch(closeHistory(view.state.tr));
        return true;
      }}
    },
    view:()=>({update:onUpdate})
  }));
}

export function commit(view,snapshot,edits){
  const records=key.getState(view.state).records;
  const accepted=[];
  const added=[];
  const tr=closeHistory(view.state.tr);
  let delta=0;
  for(const change of edits){
    const r=snapshot.locate(change);
    if(!r||records.some(prev=>conflicts(r,prev)))continue;
    const at=r.at+delta;
    splice(tr,at,r.from,r.to,r.marks);
    added.push({...r,at,id:++serial});
    delta+=r.to.length-r.from.length;
    accepted.push(change);
  }
  if(added.length){
    view.dispatch(tr.setMeta(key,{added}));
    view.dispatch(closeHistory(view.state.tr));
  }
  return accepted;
}

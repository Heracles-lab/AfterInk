import {treeCommands} from './tree-commands.mjs';
import '@vscode-elements/elements/dist/vscode-tree/index.js';
import '@vscode-elements/elements/dist/vscode-tree-item/index.js';
const $=id=>document.getElementById(id);
const pending=new Map();
const pipe=window.chrome.webview;
pipe.addEventListener('message',({data})=>{
  const item=pending.get(data?.files);
  if(!item)return;
  pending.delete(data.files);
  if(data.error)item.reject(Error(data.error));
  else item.resolve(data.result);
});
export function files(op,data={}){
  return new Promise((resolve,reject)=>{
    const id=crypto.randomUUID();
    pending.set(id,{resolve,reject});
    try{pipe.postMessage('files:'+JSON.stringify({id,op,...data}))}
    catch(e){pending.delete(id);reject(e)}
  });
}

const svg='http://www.w3.org/2000/svg';
function icon(id,slot){
  const image=document.createElementNS(svg,'svg');
  const use=document.createElementNS(svg,'use');
  use.setAttribute('href','#'+id);
  image.setAttribute('class',id);
  image.setAttribute('aria-hidden','true');
  image.slot=slot;
  image.append(use);
  return image;
}

export function fileTree(open,manage,notify,editing){
  const panel=$('sidebar'),tree=$('tree');
  const compact=matchMedia('(max-width:700px)');
  let expanded=new Set();
  let current=null,root=null,busy=false;
  function show(visible,persist=true){
    panel.hidden=!visible;
    $('toggle').setAttribute('aria-expanded',String(visible));
    $('showTree').setAttribute('aria-checked',String(visible));
    if(persist)localStorage.setItem('sidebar',visible?'open':'closed');
  }
  function toggle(){show(panel.hidden)}
  $('toggle').onclick=toggle;
  $('showTree').onclick=toggle;
  show((localStorage.getItem('sidebar')??(compact.matches?'closed':'open'))==='open',false);
  $('paper').addEventListener('pointerdown',()=>{if(compact.matches)show(false,false)});
  function select(path){
    current=path;
    for(const item of tree.querySelectorAll('vscode-tree-item'))
      item.selected=item.dataset.filePath.toLowerCase()===current?.toLowerCase();
  }
  const children=new WeakMap();
  const pathOf=item=>item.dataset.filePath;
  const contains=(parent,path)=>path?.toLowerCase().startsWith(parent.replace(/\\$/,'').toLowerCase()+'\\');
  const expandedPaths=()=>[...tree.querySelectorAll('vscode-tree-item[open]')].map(pathOf);
  function remember(){
    if(root&&!busy)localStorage.setItem('treeState',JSON.stringify({root,paths:expandedPaths()}));
  }
  function savedPaths(folder){
    try{
      const state=JSON.parse(localStorage.getItem('treeState'));
      if(state?.root===folder)return state.paths;
    }catch{}
    return [];
  }
  // The component owns selection, focus and keyboard navigation. Share a
  // pending listing between manual expansion, refresh and locate.
  async function populate(parent,entries){
    const fragment=document.createDocumentFragment(),restore=[];
    for(const entry of entries){
      const item=document.createElement('vscode-tree-item');
      item.dataset.filePath=entry.path;
      item.title=entry.name;
      item.textContent=entry.name;
      if(entry.folder){
        item.branch=true;
        if(expanded.has(entry.path)){
          item.open=true;
          restore.push(item);
        }
        item.append(icon('folder','icon-branch'),icon('folder','icon-branch-opened'));
      }else item.append(icon('file','icon-leaf'));
      fragment.append(item);
    }
    parent.append(fragment);
    for(const item of parent.children){
      if(current&&item.dataset.filePath?.toLowerCase()===current.toLowerCase())item.selected=true;
    }
    await Promise.all(restore.map(loadChildren));
  }
  function loadChildren(item){
    if(!children.has(item)){
      children.set(item,files('list',{path:pathOf(item)}).then(({entries})=>{
        if(item.isConnected)return populate(item,entries);
      }).catch(e=>{
        children.delete(item);
        if(item.isConnected){item.open=false;notify(e.message)}
      }));
    }
    return children.get(item);
  }
  new MutationObserver(events=>{
    for(const {target} of events){
      if(target.open&&target.isConnected)loadChildren(target);
    }
    remember();
  }).observe(tree,{attributes:true,subtree:true,attributeFilter:['open']});
  async function reveal(path,focus=false){
    if(!root||!contains(root,path))return false;
    let parent=tree;
    while(parent.isConnected){
      const row=[...parent.children].find(el=>el.dataset.filePath&&(
        pathOf(el).toLowerCase()===path.toLowerCase()||contains(pathOf(el),path)));
      if(!row)return false;
      if(pathOf(row).toLowerCase()===path.toLowerCase()){
        await row.updateComplete;
        if(focus){row.active=true;row.focus({preventScroll:true})}
        row.shadowRoot.querySelector('[part=wrapper]')?.scrollIntoView({block:'nearest'});
        return true;
      }
      row.open=true;
      await loadChildren(row);
      parent=row;
    }
    return false;
  }
  tree.addEventListener('vsc-tree-select',async event=>{
    const [item]=event.detail;
    if(!item?.isConnected||item.branch)return;
    await open(pathOf(item));
    select(current);
  });
  let timer;
  async function load(op,from,to){
    if(busy)return;
    clearTimeout(timer);
    busy=true;
    try{
      const dir=await files(op);
      if(!dir)return;
      const paths=root===dir.path?expandedPaths():savedPaths(dir.path);
      expanded=new Set(paths.flatMap(p=>{
        if(!from||!(p===from||contains(from,p)))return [p];
        return to?[to+p.slice(from.length)]:[];
      }));
      const scroll=root===dir.path?tree.scrollTop:0;
      const focused=document.activeElement?.dataset.filePath;
      root=dir.path;
      $('empty').hidden=true;
      $('refresh').hidden=false;
      $('rootName').textContent=dir.name;
      $('rootName').title=root;
      for(const item of tree.querySelectorAll('vscode-tree-item')){
        item.selected=false;
        item.active=false;
      }
      tree.replaceChildren();
      await populate(tree,dir.entries);
      tree.scrollTop=scroll;
      if(focused&&document.activeElement===document.body)await reveal(focused,true);
      if(op==='choose')show(true);
    }catch(e){notify(e.message)}
    finally{busy=false;remember()}
  }
  const choose=()=>load('choose');
  const refresh=(from,to)=>load(root?'refresh':'restore',from,to);
  $('refresh').onclick=()=>refresh();
  $('choose').onclick=$('pick').onclick=choose;
  function schedule(){
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(busy||editing()||document.querySelector('dialog[open],:popover-open'))schedule();
      else refresh();
    },350);
  }
  pipe.addEventListener('message',({data})=>{if(data?.treeChanged)schedule()});
  async function locate(){
    show(true);
    if(!root){$('pick').focus();return}
    if(current&&await reveal(current,true))return;
    if(current)notify('当前文档不在此文件夹中');
    const first=tree.firstElementChild;
    if(first){first.active=true;first.focus()}
    else $('choose').focus();
  }
  const quick=treeCommands({files,open,manage,notify,refresh,locate,reveal,choose,
    root:()=>root,blocked:()=>busy||editing()});
  return {toggle,choose,refresh,select,locate,reveal,quick,opened(path){
    select(path);
    if(compact.matches)show(false,false);
    else if(!panel.hidden)reveal(path);
  }};
}

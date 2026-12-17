const $=id=>document.getElementById(id);
const rowOf=event=>event.composedPath().find(el=>el.localName==='vscode-tree-item');
const labels={create:'新建文档',mkdir:'新建文件夹',exportWord:'导出为 Word',rename:'重命名',cut:'剪切',paste:'粘贴到此处',
  copy:'复制路径',explorer:'在资源管理器中显示',recycle:'移到回收站',locate:'定位当前文档',collapse:'折叠全部',quick:'快速打开'};
const keys={create:'Insert',mkdir:'Ctrl Shift N',rename:'F2',cut:'Ctrl X',paste:'Ctrl V',
  recycle:'Del',locate:'Ctrl Shift E',quick:'Ctrl P'};
function ask(command,item,folder){
  const dialog=$('entryDialog'),input=$('entryName');
  const recycle=command==='recycle',rename=command==='rename';
  $('entryTitle').textContent=labels[command];
  $('entryHint').textContent=recycle?
    '将“'+item.title+'”'+(item.branch?'及其中的全部内容（包括未显示的文件）':'')+'移到回收站？若系统无法回收，请留意 Windows 提示。':
    folder;
  input.hidden=input.disabled=recycle;
  input.required=!recycle;
  input.value=rename?item.title:'';
  input.placeholder=command==='create'?'文档名称，默认使用 .md':'输入名称';
  $('entryOK').textContent=recycle?'移到回收站':'确定';
  $('entryCancel').onclick=()=>dialog.close('cancel');
  dialog.returnValue='cancel';
  const result=new Promise(resolve=>dialog.addEventListener('close',()=>{
    resolve(dialog.returnValue==='ok'?input.value.trim():null);
  },{once:true}));
  dialog.showModal();
  if(recycle)$('entryCancel').focus();
  else{
    input.focus();
    input.setSelectionRange(0,rename&&!item.branch?input.value.lastIndexOf('.'):input.value.length);
  }
  return result;
}
function searchDialog({files,root,open,choose,blocked}){
  const dialog=$('quick'),input=$('query'),results=$('results'),hint=$('matches');
  let timer,sequence=0,index=0;
  function select(next){
    const count=results.children.length;
    if(!count)return;
    results.children[index]?.removeAttribute('aria-current');
    index=(next+count)%count;
    const row=results.children[index];
    row.setAttribute('aria-current','true');
    row.scrollIntoView({block:'nearest'});
  }
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Enter')results.children[index]?.click();
    else if(['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();
      select(index+(e.key==='ArrowDown'?1:-1));
    }
  };
  input.oninput=()=>{
    const name=input.value.trim(),id=++sequence;
    clearTimeout(timer);
    index=0;
    results.replaceChildren();
    hint.textContent=name?'正在查找…':'在当前文件夹和子文件夹中按名称查找';
    timer=setTimeout(async()=>{
      try{
        const paths=await files('find',{name});
        if(!name||id!==sequence||!paths)return;
        hint.textContent=paths.length===80?'显示前 80 个结果，请输入更完整的名称':
          paths.length?'↑ ↓ 选择，Enter 打开':'没有匹配的 Markdown 文档';
        for(const path of paths){
          const button=document.createElement('button');
          button.textContent=path.slice(root().length).replace(/^\\/,'');
          button.onclick=()=>{dialog.close();open(path)};
          results.append(button);
        }
        select(0);
      }catch(e){if(id===sequence)hint.textContent=e.message}
    },160);
  };
  dialog.onclose=()=>{
    clearTimeout(timer);
    sequence++;
    files('find',{name:''}).catch(()=>{});
  };
  return ()=>{
    if(blocked())return;
    if(!root())return choose();
    input.value='';
    input.oninput();
    dialog.showModal();
  };
}

export function treeCommands(api){
  const {root,blocked,files,manage,refresh,notify,locate,reveal}=api;
  const panel=$('sidebar'),tree=$('tree'),menu=$('fileMenu');
  const quick=searchDialog(api);
  let cut;
  function target(item){
    return (item?.branch?item:item?.parentElement)?.dataset.filePath??root();
  }
  async function run(command,item){
    if(blocked()||!root())return;
    const path=item?.dataset.filePath??root(),folder=target(item);
    try{
      switch(command){
        case 'quick':return quick();
        case 'exportWord':return await manage(command,{path});
        case 'collapse':return tree.collapseAll();
        case 'locate':return await locate();
        case 'explorer':return await files('explorer',{path});
        case 'copy':
          await navigator.clipboard.writeText(path);
          return notify('已复制路径');
        case 'cut':
          cut={path,root:root()};
          return notify('已剪切 '+item.title+'，请在目标文件夹粘贴');
      }
      let op=command,args;
      if(command==='paste'){
        if(!cut||cut.root!==root())return;
        op='move';
        args={path:cut.path,destination:folder};
      }else{
        const name=await ask(command,item,command==='rename'?path:folder);
        if(name===null||(command==='rename'&&name===item.title))return;
        args={path:['create','mkdir'].includes(command)?folder:path,name};
      }
      const result=await manage(op,args);
      if(!result)return;
      if(op==='move'||cut?.path===args.path||cut?.path.startsWith(args.path+'\\'))cut=null;
      const from=['move','rename','recycle'].includes(op)?args.path:null;
      await refresh(from,result.path);
      if(result.path)await reveal(result.active||result.path,op!=='create');
    }catch(e){notify(e.message)}
  }
  function showMenu(item,x,y){
    if(blocked()||!root())return;
    const commands=['create','mkdir'];
    if(item&&!item.branch)commands.push('exportWord');
    if(item)commands.push('rename','cut');
    if(cut?.root===root())commands.push('paste');
    commands.push('copy','explorer','quick','locate','collapse');
    if(item)commands.push('recycle');
    menu.replaceChildren();
    for(const command of commands){
      const button=document.createElement('button');
      button.setAttribute('role','menuitem');
      button.textContent=labels[command];
      button.dataset.command=command;
      if(keys[command]){
        const key=document.createElement('kbd');
        key.textContent=keys[command];
        button.append(key);
      }
      button.onclick=()=>{menu.hidePopover();run(command,item)};
      menu.append(button);
    }
    menu.showPopover();
    menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-4))+'px';
    menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-4))+'px';
    menu.firstElementChild.focus();
  }
  menu.onkeydown=e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const next=e.key==='ArrowDown'?e.target.nextElementSibling??menu.firstElementChild:
        e.target.previousElementSibling??menu.lastElementChild;
      next.focus();
    }
  };
  panel.addEventListener('contextmenu',e=>{
    e.preventDefault();
    if(!menu.contains(e.target))showMenu(rowOf(e),e.clientX,e.clientY);
  });
  panel.addEventListener('keydown',e=>{
    if(menu.contains(e.target)||e.altKey||e.isComposing||!root())return;
    if(e.key==='Escape'&&cut){cut=null;notify('已取消剪切');return}
    const item=rowOf(e);
    if(e.shiftKey&&e.key==='F10'){
      e.preventDefault();
      const rect=e.target.getBoundingClientRect();
      return showMenu(item,rect.left+24,rect.top+20);
    }
    const command=e.ctrlKey?(e.shiftKey?{KeyN:'mkdir'}:{KeyX:'cut',KeyV:'paste'})[e.code]:
      {Insert:'create',F2:'rename',Delete:'recycle'}[e.key];
    if(!command||(!item&&['rename','cut','recycle'].includes(command)))return;
    e.preventDefault();
    run(command,item);
  },true);
  return quick;
}

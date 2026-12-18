(()=>{
  const pipe=window.chrome.webview;
  const requests=new Map();
  pipe.addEventListener('message',({data:{id,status,body}})=>{
    const pending=requests.get(id);
    if(!pending)return;
    pending.finish();
    if(status>=400)pending.reject(Object.assign(Error(body.error||'请求失败'),{status}));
    else pending.resolve(body);
  });
  window.desktopPost=(path,data={},signal)=>new Promise((resolve,reject)=>{
    const id=crypto.randomUUID();
    const timeout=setTimeout(()=>abort('本机服务未响应，请重新打开 AfterInk。'),
      ['compare','bench'].includes(path)?1800000:path==='check'?150000:20000);
    const finish=()=>{clearTimeout(timeout);requests.delete(id);signal?.removeEventListener('abort',cancel)};
    const abort=message=>{
      finish();reject(Error(message));
      pipe.postMessage(JSON.stringify({path:'cancel',id}));
    };
    const cancel=()=>abort('已取消');
    if(signal?.aborted)return cancel();
    signal?.addEventListener('abort',cancel);
    requests.set(id,{finish,resolve,reject});
    try{pipe.postMessage((path==='writerKey'?'key:':'')+JSON.stringify({id,path,data}))}
    catch(error){finish();reject(error)}
  });
})();

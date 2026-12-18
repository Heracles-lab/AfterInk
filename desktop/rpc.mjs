import {createInterface} from 'node:readline';

export function listen(check,history,close){
  let session;
  const active=new Map();
  setInterval(()=>{if(session && !session.remembered && Date.now()-session.last>3600000)session=null},60000).unref();
  async function handle({id,path,data}){
    if(path==='cancel'){active.get(id)?.abort();return}
    const controller=new AbortController();
    active.set(id,controller);
    const send=(body,status=200)=>{
      if(!controller.signal.aborted)process.stdout.write(JSON.stringify({id,body,status})+'\n');
    };
    try{
      if(history&&path==='history')return send(history(data));
      if(path==='login'){
        if(typeof data.key!=='string'||!/^\S{8,256}$/.test(data.key))return send({error:'请检查密钥格式'},400);
        session={key:data.key,last:Date.now(),remembered:!history&&data.remembered===true};
        return send({ok:true});
      }
      if(path==='logout'){session=null;return send({ok:true})}
      if(path==='status')return send({ready:!!session});
      if(!session)return send({error:'请先连接 API'},401);
      session.last=Date.now();
      await check('/'+path,data,session,controller.signal,send);
    }catch{
      send({error:path==='history'?'无法读写检查日志，请检查本机存储权限和剩余空间。':'本机服务异常'},500);
    }finally{active.delete(id)}
  }
  const input=createInterface({input:process.stdin,crlfDelay:Infinity});
  input.on('line',line=>{
    try{void handle(JSON.parse(line))}catch{}
  });
  input.on('close',()=>{close?.();process.exit(0)});
}

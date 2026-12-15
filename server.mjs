import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {runCheck} from './service.mjs';
const host='127.0.0.1',port=Number(process.env.PORT || 18732),address=host+':'+port;
const sessions=new Map();
setInterval(()=>{for(const [id,s] of sessions)if(Date.now()-s.last>3600000)sessions.delete(id)},60000).unref();
const files={'/':'index.html','/connect':'connect.html','/style.css':'style.css','/app.mjs':'app.mjs','/engine.mjs':'engine.mjs','/connect.js':'connect.js'};
export const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  const send=(v,status=200)=>{res.statusCode=status;res.end(JSON.stringify(v))};
  if(req.headers.host!==address)return send({},403);
  const path=req.url.split('?')[0];
  if(req.method==='GET'){
    if(path==='/favicon.ico'){res.writeHead(204);return res.end()}
    if(!Object.hasOwn(files,path))return send({},404);
    try{
      const content=await readFile(new URL(files[path],import.meta.url));
      res.setHeader('Content-Type',(path.endsWith('css')?'text/css':path.endsWith('js')?'text/javascript':'text/html')+'; charset=utf-8');
      return res.end(content);
    }catch{return send({},404)}
  }
  if(req.method!=='POST'||req.headers.origin!=='http://'+address||req.headers['content-type']!=='application/json')return send({},403);
  const controller=new AbortController();
  res.on('close',()=>controller.abort());
  try {
    let raw='';
    req.setEncoding('utf8');
    for await(const chunk of req){raw+=chunk;if(raw.length>24576)return send({},413)}
    const body=JSON.parse(raw);
    const sid=req.headers.cookie?.match(/(?:^|; )proof=([a-f0-9]+)/)?.[1];
    if(path==='/login'){
      if(typeof body.key!=='string'||!/^\S{8,256}$/.test(body.key))return send({error:'请检查密钥格式'},400);
      sessions.delete(sid);
      const id=randomBytes(24).toString('hex');
      sessions.set(id,{key:body.key,last:Date.now()});
      res.setHeader('Set-Cookie','proof='+id+'; HttpOnly; SameSite=Strict; Path=/');
      return send({ok:true});
    }
    if(path==='/logout'){sessions.delete(sid);return send({ok:true})}
    const s=sessions.get(sid);
    if(path==='/status')return send({ready:!!s});
    if(!s)return send({error:'请先连接 API'},401);
    s.last=Date.now();
    return await runCheck(path,body,s,controller.signal,send);
  }catch(e){
    send({error:e instanceof SyntaxError?'数据异常':e.message},422);
  }
});
server.listen(port,host,()=>console.log('http://'+address));

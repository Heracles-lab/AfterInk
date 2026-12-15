import {DatabaseSync} from 'node:sqlite';
import {createInterface} from 'node:readline';
import {join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runCheck} from '../service.mjs';

const home=process.argv[2];
const folder=pathToFileURL(home+sep);
let db,session;
function history({op,row,blocked=false,offset=0,limit=50}){
  if(!db){
    const next=new DatabaseSync(join(home,'history.sqlite'));
    next.exec(`
      PRAGMA busy_timeout=3000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS checks (id INTEGER PRIMARY KEY, blocked INTEGER NOT NULL, payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS by_status ON checks(blocked,id);
      CREATE VIEW IF NOT EXISTS check_log AS SELECT id, blocked,
        payload ->> '$.time' AS checked_at, payload ->> '$.status' AS status,
        payload ->> '$.position' AS position, payload ->> '$.mode' AS mode,
        payload ->> '$.engine' AS engine, payload ->> '$.input.target' AS original,
        payload ->> '$.proposal' AS proposal, payload ->> '$.applied' AS applied,
        payload ->> '$.reason' AS reason, payload ->> '$.ms' AS duration_ms,
        payload ->> '$.tokens' AS tokens FROM checks;
    `);
    db=next;
  }
  if(op==='add'){
    if(typeof row?.input?.target!=='string')throw Error('日志缺少正文片段');
    db.prepare('INSERT INTO checks(blocked,payload) VALUES (?,?)').run(Number(row.status==='已拦截'),JSON.stringify(row));
    return {};
  }
  if(op==='clear'){db.exec('DELETE FROM checks');return {}}
  if(op!=='list')throw Error('未知日志操作');
  const where=blocked?' WHERE blocked=1':'';
  const counts=db.prepare('SELECT (SELECT count(*) FROM checks) AS total, (SELECT count(*) FROM checks WHERE blocked=1) AS blocked').get();
  if(limit===0)return {...counts,rows:[]};
  const rows=db.prepare('SELECT payload FROM checks'+where+' ORDER BY id DESC LIMIT ? OFFSET ?').all(limit,offset);
  return {...counts,rows:rows.map(r=>JSON.parse(r.payload))};
}
const active=new Map();
setInterval(()=>{if(session && Date.now()-session.last>3600000)session=null},60000).unref();
async function handle({id,path,data}){
  if(path==='cancel'){active.get(id)?.abort();return}
  const controller=new AbortController();
  active.set(id,controller);
  const send=(body,status=200)=>{
    if(!controller.signal.aborted)process.stdout.write(JSON.stringify({id,body,status})+'\n');
  };
  try{
    if(path==='history')return send(history(data));
    if(path==='login'){
      if(typeof data.key!=='string'||!/^\S{8,256}$/.test(data.key))return send({error:'请检查密钥格式'},400);
      session={key:data.key,last:Date.now()};
      return send({ok:true});
    }
    if(path==='logout'){session=null;return send({ok:true})}
    if(path==='status')return send({ready:!!session});
    if(!session)return send({error:'请先连接 API'},401);
    session.last=Date.now();
    await runCheck('/'+path,data,session,controller.signal,send,folder);
  }catch{
    send({error:path==='history'?'无法读写检查日志，请检查本机存储权限和剩余空间。':'本机服务异常'},500);
  }finally{active.delete(id)}
}
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
input.on('line',line=>{
  try{void handle(JSON.parse(line))}catch{}
});
input.on('close',()=>{db?.close();process.exit(0)});

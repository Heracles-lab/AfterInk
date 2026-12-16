import {DatabaseSync} from 'node:sqlite';
import {createInterface} from 'node:readline';
import {join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runCheck} from '../service.mjs';

const home=process.argv[2];
const folder=pathToFileURL(home+sep);
let db,session;
function history({op,row,blocked=false,pendingOnly=false,offset=0,limit=50,decision,note}){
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
      CREATE VIEW IF NOT EXISTS check_feedback AS SELECT check_log.*,
        payload ->> '$.review.decision' AS decision, payload ->> '$.review.note' AS note,
        payload ->> '$.review.time' AS reviewed_at, payload ->> '$.review.undone' AS undone_at
        FROM checks JOIN check_log USING(id) WHERE checks.blocked=1;
    `);
    db=next;
  }
  if(op==='add'){
    if(typeof row?.input?.target!=='string')throw Error('日志缺少正文片段');
    db.prepare('INSERT INTO checks(blocked,payload) VALUES (?,?)').run(Number(row.status==='已拦截'),JSON.stringify(row));
    return {};
  }
  if(op==='review'||op==='undo'){
    const existing=db.prepare('SELECT payload FROM checks WHERE id=? AND blocked=1').get(row.id);
    if(!existing)throw Error('记录不存在');
    const original=JSON.parse(existing.payload);
    if(original.uid!==row.uid||original.time!==row.time||original.input.target!==row.input.target||
        original.proposal!==row.proposal)throw Error('记录已变化');
    const time=new Date().toISOString();
    if(op==='undo'){
      if(original.review?.decision!=='applied'||original.review.undone)throw Error('无法撤销');
      original.review.undone=time;
    }else{
      if(original.review||!['applied','accepted','rejected'].includes(decision))throw Error('审批无效');
      if(decision==='applied'&&!original.editable)throw Error('无法写入');
      original.review={decision,time,note:String(note||'').trim().slice(0,300)};
      if(decision==='applied')original.applied=original.proposal;
    }
    const result=db.prepare('UPDATE checks SET payload=? WHERE id=? AND payload=?').run(JSON.stringify(original),row.id,existing.payload);
    if(!result.changes)throw Error('记录已变化');
    return original.review;
  }
  if(op==='clear'){db.exec('DELETE FROM checks');return {}}
  if(op!=='list')throw Error('未知日志操作');
  const open=" WHERE blocked=1 AND json_extract(payload,'$.review') IS NULL";
  const where=pendingOnly?open:blocked?' WHERE blocked=1':'';
  const counts=db.prepare('SELECT (SELECT count(*) FROM checks) AS total, (SELECT count(*) FROM checks WHERE blocked=1) AS blocked, (SELECT count(*) FROM checks'+open+') AS pending').get();
  if(limit===0)return {...counts,rows:[]};
  const rows=db.prepare('SELECT id,payload FROM checks'+where+' ORDER BY id DESC LIMIT ? OFFSET ?').all(limit,offset);
  return {...counts,rows:rows.map(r=>({...JSON.parse(r.payload),id:r.id}))};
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

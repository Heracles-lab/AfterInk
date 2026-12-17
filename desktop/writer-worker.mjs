import {predict} from '../model.mjs';
import {listen} from './rpc.mjs';

// The writing edition exposes only the fast checker. No history database or lab commands.
listen(async (path,body,session,signal,send)=>{
  if(path!=='/check')return send({},404);
  const {left,target,right}=body;
  if(!target || [left,target,right].some(s=>typeof s!=='string'||Array.from(s).length>160))
    return send({error:'无效的检查片段'},400);
  try{
    const {changes}=await predict(session.key,{left,target,right},signal,{limit:2});
    send({changes});
  }catch(e){
    if(e.diagnostic)return send({blocked:true});
    send({error:e.message},e.message==='密钥无效'?401:422);
  }
});

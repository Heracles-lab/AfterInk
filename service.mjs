import {writeFile} from 'node:fs/promises';
import {predict,benchmark} from './model.mjs';
import {compare} from './comparison.mjs';
async function agent(...args){
  const {agentPredict}=await import('./agent.mjs');
  return agentPredict(...args);
}
const short=(s,max)=>typeof s==='string'&&Array.from(s).length<=max;
function validExtras({before,after,dictionary,history},input){
  const pairs=(a,n)=>Array.isArray(a)&&a.length<=n&&a.every(d=>d&&short(d.from,24)&&short(d.to,24));
  return short(before,600)&&short(after,600)&&before.endsWith(input.left)&&after.startsWith(input.right)
    &&pairs(dictionary,50)&&pairs(history,12)&&history.every(r=>typeof r.undone==='boolean');
}

export async function runCheck(path,body,s,signal,send,folder=new URL('./',import.meta.url)){
  try{
    const limit=body.limit??0;
    if(!Number.isInteger(limit)||limit<0||limit>3)return send({error:'无效的增删上限'},400);
    if(path==='/bench')return send(await benchmark(s.key,signal,new URL('results.json',folder)));
    if(path==='/compare'){
      if(s.comparing)return send({error:'当前已有对比测试在运行'},409);
      s.comparing=true;
      try{
        const report=await compare(s.key,signal,agent,predict,limit);
        await writeFile(new URL('comparison.json',folder),JSON.stringify(report,null,2));
        return send(report);
      }finally{s.comparing=false}
    }
    if(path!=='/check')return send({},404);
    const {left,target,right}=body;
    if(!target || [left,target,right].some(t=>typeof t!=='string'||Array.from(t).length>160))return send({},400);
    if(body.engine==='agent'){
      const input={left,target,right};
      if(!body.extra||!validExtras(body.extra,input))return send({error:'上下文或词典格式不正确'},400);
      const {before,after,dictionary,history}=body.extra;
      const sanitize=({from,to})=>({from,to});
      return send(await agent(s.key,input,signal,{
        limit,before,after,dictionary:dictionary.map(sanitize),
        history:history.map(d=>({...sanitize(d),undone:d.undone}))
      }));
    }
    return send(await predict(s.key,{left,target,right},signal,{limit}));
  }catch(e){
    if(path==='/check' && e.diagnostic){
      return send({...e.diagnostic,blocked:e.message,changes:[]});
    }
    send({error:e instanceof SyntaxError?'数据异常':e.message},422);
  }
}

import {cases,model,predict} from './model.mjs';
import {replace} from './engine.mjs';

export function metrics(rows){
  const errors=rows.filter(r=>r.expected!==r.target);
  const controls=rows.filter(r=>r.expected===r.target);
  const timed=rows.filter(r=>Number.isFinite(r.ms));
  const metered=rows.filter(r=>Number.isFinite(r.tokens));
  return {
    correct:errors.filter(r=>r.pass).length,errors:errors.length,
    falseEdits:controls.filter(r=>r.actual!=null && r.actual!==r.target).length,
    controls:controls.length,passed:rows.filter(r=>r.pass).length,
    blocked:rows.filter(r=>r.error).length,deferred:rows.filter(r=>r.deferred).length,
    averageMs:timed.length?Math.round(timed.reduce((n,r)=>n+r.ms,0)/timed.length):null,
    tokens:metered.length===rows.length?metered.reduce((n,r)=>n+r.tokens,0):null,
    calls:rows.reduce((n,r)=>n+(r.rounds??0),0)
  };
}

// Keep expected answers exclusively in the scorer. Both engines see identical examples.
export async function compare(key,signal,agent,fast=predict,limit=0){
  const results={fast:[],agent:[]};
  for(const [target,right='',expected=target] of cases){
    for(const [name,run] of Object.entries({fast,agent})){
      signal.throwIfAborted();
      const row={target,right,expected};
      try{
        const result=await run(key,{left:'',target,right},signal,{limit});
        Object.assign(row,result,{actual:replace(target,result.changes)});
      }catch(e){
        if(!e.diagnostic)throw e;
        Object.assign(row,e.diagnostic,{error:e.message});
      }
      row.pass=!row.error&&!row.deferred&&row.actual===expected;
      results[name].push(row);
    }
  }
  return {time:new Date().toISOString(),model,limit,results,
    summary:{fast:metrics(results.fast),agent:metrics(results.agent)}};
}

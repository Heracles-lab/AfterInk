import {prompt,validate,replace,lengthPolicy} from './engine.mjs';
import {writeFile} from 'node:fs/promises';
export const model='deepseek-flash';
export async function predict(key, input, signal,{limit=0}={}){
  const start=Date.now();
  const instructions=limit?prompt.replace('不增删，不调序',lengthPolicy(limit)+'不调序').replace('必须与 target 等长，',''):prompt;
  let response;
  try{
    response=await fetch('https://api.deepseek.com/chat/completions',{
      method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),
      body:JSON.stringify({model,thinking:{type:'disabled'},temperature:0,max_tokens:512,
        response_format:{type:'json_object'},messages:[{role:'system',content:instructions},
          {role:'user',content:JSON.stringify(input)}]})
    });
  }catch(e){throw Error(e.name==='TimeoutError'?'请求超时':'无法连接 DeepSeek')}
  if(!response.ok) throw Error(({401:'密钥无效',402:'账户余额不足',429:'请求过于频繁'})[response.status]||'DeepSeek HTTP '+response.status);
  const body=await response.json(), choice=body.choices?.[0];
  const meta={engine:'fast',rounds:1,ms:Date.now()-start,model:body.model,tokens:body.usage?.total_tokens};
  const raw=choice?.message?.content;
  let data;
  try{
    if(choice?.finish_reason!=='stop') throw Error('模型输出未完成');
    try{data=JSON.parse(raw)}catch{throw Error('未返回有效 JSON')}
    return {...meta,changes:validate(input.target,data,limit)}
  }catch(e){e.diagnostic={...meta,output:data===undefined?{raw:raw??''}:data};throw e}
}
const original='比如说我当前说的这一段话，就是没有问题的，但是没有办法保证我后续的内热是否会出问题';
export const cases=[
  [original,'',original.replace('热','容')],
  [original,'。我还要继续写好几段文字，等整篇文章写完以后再回头看看有没有打错字。',original.replace('热','容')],
  ['就比如我打的之一段字','，我常常在写字时按错拼音。','就比如我打的这一段字'],
  ['我想在考虑一下这个问题。','','我想再考虑一下这个问题。'],
  ['请把会议记路发给同事。','','请把会议记录发给同事。'],
  ['他是一个外冷内热的人。'],
  ['他最近总说自己有点内热。'],
  ['这是我最喜欢的作品之一。'],
  ['我在考虑这个问题，明天再讨论。'],
  [original.replace('热','容')]
];
export async function benchmark(key, signal, reportFile=new URL('./results.json',import.meta.url)) {
  const rows=[];
  for(const [target,right='',expected=target] of cases){
    signal.throwIfAborted();
    const row={target,right,expected};
    try {
      const result=await predict(key,{left:'',target,right},signal);
      Object.assign(row,result,{actual:replace(target,result.changes)});
    }catch(e){
      if(/密钥|余额|连接|频繁|超时|HTTP/.test(e.message)) throw e;
      Object.assign(row,e.diagnostic);
      row.error=e.message;
    }
    row.pass=row.actual===expected;
    rows.push(row);
  }
  const report={time:new Date().toISOString(),model,protocol:'target-text',rows};
  await writeFile(reportFile,JSON.stringify(report,null,2));
  return report;
}

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {agentPredict} from './agent.mjs';
import {agentData,validate,replace,remap,parseDictionary,withPreference,conflicts} from './engine.mjs';
import {compare} from './comparison.mjs';

const input={left:'',target:'主要内热',right:'以附件为准。'};
const signal=()=>new AbortController().signal;
function simulatedProvider(t,steps){
  const payloads=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    const body=JSON.parse(opts.body);
    assert.equal(url,'https://api.deepseek.com/chat/completions');
    assert.equal(body.model,'deepseek-flash');
    assert.equal(body.thinking.type,'disabled');
    assert.ok(!body.tools.some(x=>x.function.name==='bash'));
    payloads.push(body);
    const [name,args]=steps[payloads.length-1]??['read_context',{size:100}];
    const tc={index:0,id:'test_'+payloads.length,type:'function',function:{name,arguments:JSON.stringify(args)}};
    const chunk={id:'demo',object:'chat.completion.chunk',model:body.model,created:1,
      choices:[{index:0,delta:{role:'assistant',tool_calls:[tc]},finish_reason:'tool_calls'}],
      usage:{prompt_tokens:20,completion_tokens:10,total_tokens:30}};
    return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
  });
  return payloads;
}
test('Pi 实际循环与 DeepSeek 流式协议：按需获取段落、读取历史、提交、统计',async t=>{
  const sent=simulatedProvider(t,[['read_paragraph',{}],['get_edit_history',{}],['propose_edit',{text:'主要内容'}]]);
  const result=await agentPredict('fake-key',input,signal(),{before:'正文标题',after:'以附件为准。',history:[{from:'前',to:'后',undone:true}]});
  assert.equal(sent.length,3);
  assert(!JSON.stringify(sent[0]).includes('正文标题'));
  assert(JSON.stringify(sent[1]).includes('正文标题'));
  assert(JSON.stringify(sent[2]).includes('undone'));
  assert.equal(result.rounds,3);assert.equal(result.tokens,90);
  assert.equal(replace(input.target,result.changes),'主要内容');
});
test('查询词典与搜索后暂缓，不产生改动',async t=>{
  simulatedProvider(t,[['lookup_dictionary',{}],['search_text',{word:'内热'}],['defer_check',{}]]);
  const result=await agentPredict('test',input,signal(),{dictionary:[{from:'内热',to:'内热'}]});
  assert.equal(result.trace[0].result[0].from,'内热');
  assert.ok(result.trace[1].result[0].includes('内热'));
  assert.ok(result.deferred);assert.deepEqual(result.changes,[]);
});
test('最多三轮，无提交不写入，已取消的请求不上网',async t=>{
  const calls=simulatedProvider(t,[]);
  await assert.rejects(agentPredict('test',input,signal()),/达到调用上限/);
  await assert.rejects(agentPredict('test',input,AbortSignal.abort()),{name:'AbortError'});
  assert.equal(calls.length,3);
});
test('Pi 允许一次补字，禁止超过上限',async t=>{
  const calls=simulatedProvider(t,[['propose_edit',{text:'主要的内容'}],['propose_edit',{text:'主要的内容'}]]);
  const result=await agentPredict('test',input,signal(),{limit:1});
  assert.equal(replace(input.target,result.changes),'主要的内容');
  assert.ok(calls[0].messages[0].content.includes('最多 1 个字符，含标点'));
  await assert.rejects(agentPredict('test',input,signal(),{limit:0}),/增删/);
});
test('本地工具仅获得相邻 600 字与相关词条，最多 12 条非过期操作',()=>{
  const dict=parseDictionary('内热\n校对=校队');
  const context=agentData('甲'.repeat(650)+input.target+'乙'.repeat(720),650,input,dict,
    Array.from({length:21},(_,i)=>({from:'甲',to:'乙',stale:i<2,undone:true})));
  assert.equal(context.before.length,600);assert.equal(context.after.length,600);
  assert.equal(context.history.length,12);assert.equal(context.dictionary.length,1);
  assert.deepEqual(withPreference(input,[{at:3,from:'热',to:'容'}],dict),[]);
  assert.throws(()=>parseDictionary('校对=校对错'));
});
test('多处增删和撤销位置，数字、人称、否定和意愿保护',()=>{
  const a='他今天气好，花儿开开了。',b='他今天天气好，花儿开了。';
  const changes=validate(a,{text:b},2);
  assert.equal(replace(a,changes),b);
  assert.equal(remap(a.indexOf('花'),changes),b.indexOf('花'));
  assert.throws(()=>validate(a,{text:b},1));
  assert.ok(conflicts({at:2,from:'字'},{at:2,to:'',from:'字'}));
  for(const [src,out] of [['我想在考虑','我再考虑'],['今天不去','今天去'],['她同意','他同意'],['买3支','买8支'],['两小时','三小时'],['下雨','今天真的下雨']])
    assert.throws(()=>validate(src,{text:out},2));
});
test('对比计分只用本地参考答案，相同输入和配额，暂缓不计成功',async()=>{
  const seen=[];
  const run=async(k,x,s,{limit})=>{
    assert.deepEqual(Object.keys(x),['left','target','right']);assert.equal(limit,2);
    seen.push(x);
    return {changes:[],ms:10,tokens:5,rounds:1};
  };
  const report=await compare('test',signal(),async(...args)=>({...await run(...args),deferred:true}),run,2);
  for(let n=0;n<seen.length;n+=2)assert.deepEqual(seen[n],seen[n+1]);
  assert.equal(report.summary.agent.deferred,10);
  assert.equal(report.summary.agent.passed,0);
  assert.equal(report.summary.fast.tokens,50);assert.equal(report.summary.fast.passed,5);
});

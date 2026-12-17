// Loaded only by smoke.mjs in the isolated test process. Never included in the EXE.
globalThis.fetch=async(url,options)=>{
  if(String(url)!=='https://api.deepseek.com/chat/completions')throw Error('unexpected endpoint');
  const body=JSON.parse(options.body);
  if(body.tools){
    const tc={index:0,id:'test',type:'function',function:{name:'propose_edit',arguments:JSON.stringify({text:'主要内容'})}};
    const chunk={id:'test',object:'chat.completion.chunk',model:body.model,created:1,
      choices:[{index:0,delta:{role:'assistant',tool_calls:[tc]},finish_reason:'tool_calls'}],
      usage:{prompt_tokens:20,completion_tokens:10,total_tokens:30}};
    return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
  }
  const {target}=JSON.parse(body.messages[1].content);
  if(target.includes('慢请求'))await new Promise(resolve=>setTimeout(resolve,550));
  const text=target.includes('拦截')?'模型增加的无关文字'+target:target.replace('内热','内容').replace('好吗。','好吗？').replace('重复复输入','重复输入');
  return Response.json({model:body.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({text})}}]});
};

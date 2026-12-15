import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validate,replace,relocate,windowFor,reviewFor,withPreference} from './engine.mjs';
import {cases,predict} from './model.mjs';

// Replay the fixed examples without requiring a local API report.
const changesByInput=new Map([
  [cases[0][0],{at:34,from:'热',to:'容'}],
  ['就比如我打的之一段字',{at:6,from:'之',to:'这'}],
  ['请把会议记路发给同事。',{at:5,from:'路',to:'录'}],
]);
const rows=cases.map(([target,right='',expected=target])=>{
  if(target==='我想在考虑一下这个问题。'){
    return {target,right,expected,output:{text:'我再考虑一下这个问题。'}};
  }
  const edit=changesByInput.get(target);
  const changes=edit?[edit]:[];
  return {target,right,expected,actual:replace(target,changes),changes};
});
test('回放服务接口，验证只发送局部文本，拒绝增删',async t=>{
 let row;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   assert.equal(url,'https://api.deepseek.com/chat/completions');
   const req=JSON.parse(options.body);
   assert.equal(req.model,'deepseek-flash');
   assert.equal(req.messages.length,2);
   assert.deepEqual(JSON.parse(req.messages[1].content),{left:'',target:row.target,right:row.right});
   const content=JSON.stringify(row.output||{text:row.actual});
   return Response.json({model:req.model,choices:[{finish_reason:'stop',message:{content}}]});
 });
 for(row of rows){
   const response=predict('dummy',{left:'',target:row.target,right:row.right},new AbortController().signal);
   if(row.output)await assert.rejects(response,e=>e.message.includes('增删')&&e.diagnostic.output.text===row.output.text);
   else assert.equal(replace(row.target,(await response).changes),row.expected);
 }
});
test('回复尝试作为一次两字更正，不误改引用、回复结果或一般回复',()=>{
 const target='回复消息。回复尝试。请回复尝试结果。示例「回复尝试」。';
 const changes=withPreference({left:'',target,right:''},[]);
 assert.equal(changes.length,1);
 const corrected=replace(target,changes);
 assert.equal(corrected,'回复消息。恢复尝试。请回复尝试结果。示例「回复尝试」。');
 const modelChanges=validate(target,{text:corrected});
 assert.deepEqual(withPreference({left:'',target,right:''},modelChanges),changes);
 relocate(changes,corrected,corrected.replace('恢复','恢覆'));
 assert.ok(changes[0].stale);
});
test('个人规则不会跨过窗口边界',()=>{
 const target='文'.repeat(119)+'回复尝试。';
 const w=windowFor(target,0,0,0,target.length);
 assert.equal(w.target.length,119);
 assert.equal(windowFor(target,119,0,0,target.length).target,'回复尝试。');
});
test('定位同词中的第二处，保留前面真实词',()=>{
 const source='他外冷内热。这段内热已改。';
 const text='他外冷内热。这段内容已改。';
 const edits=validate(source,{text});
 assert.equal(edits.length,1);
 assert.equal(replace(source,edits),text);
});
test('限制人称、标点、增删和改写',()=>{
 for(const [a,b] of [['他','她'],['，','。'],['我想在看','我再看'],['他的稿件','他的作品集'],['好好的','真不错'],['B','A']]){
  assert.throws(()=>validate(a,{text:b}));
 }
 assert.throws(()=>validate('测试',null));
});
test('中文和 emoji 的窗口边界',()=>{
 const t='请检查。'+'😀'.repeat(30);
 assert.equal(windowFor(t,0,t.length-2,30),null);
 assert.equal(windowFor(t,0,t.length,30).target,'请检查。');
 assert.equal(windowFor(t,0,t.length,50),null);
 assert.equal(windowFor(t,0,0,0,t.length).target,t);
});
test('长文本仅发送目标附近的字',()=>{
 const t='文'.repeat(1500);
 const w=windowFor(t,400,800,100);
 assert.deepEqual([w.left.length,w.target.length,w.right.length],[60,30,100]);
 const m=windowFor(t,400,800,0,t.length);
 assert.deepEqual([m.left.length,m.target.length,m.right.length],[60,120,40]);
});
test('长窗口从最新正文向前取 60 或 90 个字符，增加上下文且保护光标前的文字',()=>{
 const prefix='文'.repeat(130),body='😀'.repeat(89)+'容',suffix='甲'.repeat(125);
 const text=prefix+body+suffix,end=prefix.length+body.length;
 assert.deepEqual(reviewFor(text,end,end+30,30,3),{left:'文'.repeat(120),target:body,right:'甲'.repeat(120)});
 assert.equal(reviewFor(text,end,end+30,30,2).target,'😀'.repeat(59)+'容');
 assert.equal(reviewFor(text,end,end+29,30,3),null);
 assert.equal(reviewFor(text,end,end+90,100,2),null);
 assert.equal(reviewFor(text,end,end+30,30,0),null);
 assert.equal(reviewFor(text,10,40,30,3).target,'文'.repeat(10));
});
test('原位置偏移、覆盖后撤销失效',()=>{
 const r=[{at:2}];relocate(r,'abc','😀abc');assert.equal(r[0].at,4);
 relocate(r,'😀abc','😀abd');assert.equal(r[0].stale,true);
});
test('验证固定样例的逐字改动，禁止不等长改写',()=>{
 for(const r of rows){
  if(r.output){assert.throws(()=>validate(r.target,r.output));continue}
  assert.deepEqual(validate(r.target,{text:r.actual}),r.changes);
  assert.equal(replace(r.target,r.changes),r.expected);
 }
});

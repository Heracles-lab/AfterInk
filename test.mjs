import {test} from 'node:test';
import assert from 'node:assert/strict';
import {approvedEdit,validate,replace,relocate,windowFor,reviewFor,withPreference} from './engine.mjs';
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
test('自动初查和光标保护距离分别配置，每三段复查最多 160 字',()=>{
  const text='文'.repeat(400);
  assert.equal(windowFor(text,0,23,8,null,[],16),null);
  assert.equal(windowFor(text,0,24,8,null,[],16).target.length,16);
  assert.equal(reviewFor(text,200,208,8,3,[],16).target.length,48);
  assert.equal(reviewFor(text,200,208,8,3,[],80).target.length,160);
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
test('限制人称、非中文字符、增删和改写',()=>{
 for(const [a,b] of [['他','她'],['我想在看','我再看'],['他的稿件','他的作品集'],['好好的','真不错'],['B','A']]){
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
test('初查、手动、复查和只读上下文不截断连续英文、专名和词典词组',()=>{
  for(const token of ['react','HITL','模型','屏幕','foo.bar()','test_v1.2','AfterInk','临时专用名']){
    const dict=[{from:'临时专用名',to:'临时专用名'}];
    for(const cap of [30,120]){
      const text='文'.repeat(cap-1)+token+'信息'+'后'.repeat(160);
      const input=windowFor(text,0,text.length,cap===30?30:0,text.length,dict);
      assert.equal(input.target,'文'.repeat(cap-1),token);
      assert.ok(input.right.startsWith(token));
    }
    const s='前'+token+'甲'.repeat(90-token.length+1)+'后'.repeat(50);
    assert.equal(reviewFor(s,s.length-50,s.length,30,3,dict).target,'甲'.repeat(90-token.length+1));
  }
  const t='文'.repeat(30)+'甲'.repeat(39)+'AfterInk'+'后'.repeat(50);
  assert.equal(windowFor(t,0,t.length,30).right,'甲'.repeat(39));
});
test('按句读选择边界，滞后范围不因延伸而缩短，长标识符不会卡住手动检查',()=>{
  const t='句'.repeat(33)+'。'+'后'.repeat(30);
  assert.equal(windowFor(t,0,t.length,30).target.length,34);
  assert.ok(windowFor(t,0,t.length-1,30).target.length<=33);
  const technical='A'.repeat(220)+'检查。';
  const w=windowFor(technical,0,0,0,technical.length);
  assert.equal(w.target,'A'.repeat(220));
  assert.equal(windowFor(technical,w.target.length,0,0,technical.length).target,'检查。');
});
test('允许常见标点纠正，保护标识符和数字，拒绝复制已有上下文',()=>{
  for(const [from,to,n] of [['好吗。','好吗？',0],['主要内热,','主要内容，',0],['你好朋友','你好，朋友',1],['很好，，谢谢','很好，谢谢',1]]){
    assert.equal(replace(from,validate(from,{text:to},n)),to);
  }
  for(const [from,to] of [['3.14','3，14'],['api.test','api。test'],['A.B','AB'],['你，','你们'],['一直','一。']])
    assert.throws(()=>validate(from,{text:to},2));
  assert.throws(()=>validate('我看屏',{text:'我看屏幕'},2,{right:'幕上'}),/上下文/);
});
test('审批按原始位置和上下文复核，支持 emoji，旧建议不能覆盖新输入',()=>{
  const row={editable:true,input:{left:'前',target:'😀可以',right:'。'},proposal:'😀完全可以'};
  assert.deepEqual(approvedEdit('前😀可以。',{at:1},row),{at:3,from:'',to:'完全'});
  assert.equal(approvedEdit('前😀可以。',null,row),null);
  assert.equal(approvedEdit('前😀不行。',{at:1},row),null);
  assert.equal(approvedEdit('后😀可以。',{at:1},row),null);
  assert.equal(approvedEdit('前😀可以。',{at:1,stale:true},row),null);
});

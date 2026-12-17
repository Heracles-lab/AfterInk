import test from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '@milkdown/kit/prose/model';
import {project} from './document.mjs';

const schema=new Schema({
  nodes:{
    doc:{content:'block+'}, paragraph:{group:'block',content:'inline*'},
    code_block:{group:'block',content:'text*',code:true},
    image:{group:'inline',inline:true},text:{group:'inline'}
  },
  marks:{strong:{},inlineCode:{code:true},link:{}}
});
const text=(str,mark)=>schema.text(str,mark?[schema.mark(mark)]:[]);
const para=(...nodes)=>schema.node('paragraph',null,nodes);

test('Crepe maps UTF-16 offsets to formatted text without crossing marks or paragraphs',()=>{
  const doc=schema.node('doc',null,[
    para(text('🪶主要'),text('内热','strong')),
    para(text('第二段'))
  ]);
  const map=project(doc);
  assert.equal(map.text,'🪶主要内热\n第二段');
  assert.equal(map.count,8);
  const edit=map.locate({at:5,from:'热',to:'容'});
  assert.equal(edit.marks[0].type.name,'strong');
  assert.equal(doc.textBetween(edit.at,edit.at+1),'热');
  assert.equal(map.offset(edit.at),5);
  assert.equal(map.locate({at:3,from:'要内',to:'改动'}),null);
  assert.equal(map.locate({at:5,from:'热\n第',to:'改动'}),null);
  assert.equal(map.locate({at:5,from:'人',to:'容'}),null);
  const end=map.locate({at:map.text.length,from:'',to:'。'});
  assert.equal(end.at,doc.content.size-1);
});

test('Code, URLs and inline objects stay outside the proofreading input',()=>{
  const doc=schema.node('doc',null,[
    para(text('正文'),text('链接','link'),schema.node('image'),text('内联','inlineCode')),
    schema.node('code_block',null,text('代码')),
    para(text('结尾'))
  ]);
  const map=project(doc);
  assert.equal(map.text.replaceAll('\n',''),'正文结尾');
  assert.equal(map.offset(doc.content.size-1),map.text.length);
  assert.equal(map.locate({at:1,from:'文结',to:'合并'}),null);
});

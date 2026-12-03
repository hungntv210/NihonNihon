import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesGrammarFunction} from './grammar-function.ts';
import {grammarTokens} from './tokenizer.ts';
import {candidates,validateV2,type V2Question} from './deterministic.ts';
import {hash,plusDays} from './model.ts';
import type {V2Context,V2Source} from './v2-data.ts';
import {runDeterministic,type V2Run} from './v2-run.ts';
import {verifierHash} from './v2-verifier.ts';

// Original regression sentences; no examination content.
const source:V2Source={id:'openjlpt:grammar:kute-de',kind:'grammar',title:'で',reading:null,level:'N5',hash:'authored',english:['authored connector'],pos:[],vietnamese:null,on:[]};
const matches=(sentence:string,surface:string,start=sentence.indexOf(surface))=>matchesGrammarFunction(source,surface,sentence,start);
const positive=[
 ['この本は安くておもしろいです。','くて'],
 ['父は医者であり、先生です。','で'],
 ['この部屋は静かで明るいです。','で'],
];
const negative=[
 ['バスで学校に行きます。','で'],
 ['学校で本を読みます。','で'],
 ['病気で学校を休みます。','で'],
];
for(const [sentence,surface]of positive)test('kute-de accepts original connector: '+sentence,()=>{
 assert.ok(matches(sentence,surface));
 const tokens=grammarTokens(sentence);
 if(surface==='で')assert.ok(tokens.some(t=>t.surface_form==='で'&&t.pos==='助動詞'&&t.basic_form==='だ'&&t.conjugated_form==='連用形'));
 else assert.ok(tokens.some(t=>t.pos==='形容詞'&&t.conjugated_form==='連用テ接続'));
});
for(const [sentence,surface]of negative)test('kute-de rejects case particle: '+sentence,()=>{
 assert.ok(grammarTokens(sentence).some(t=>t.surface_form==='で'&&t.pos_detail_1==='格助詞'));
 assert.equal(matches(sentence,surface),false);
 // The standalone case-particle target keeps its prior behavior.
 assert.ok(matchesGrammarFunction({...source,id:'openjlpt:grammar:de'},surface,sentence,sentence.indexOf(surface)));
});

test('kute-de fails closed on ambiguous nominal tags, nonconnective copulas and verb te-forms',()=>{
 for(const sentence of ['兄は学生で、弟は先生です。','ここは学校ではありません。','父は医者である。','父は医者であります。','静かで。','静かで。学校で本を読みます。','この本は安くても買いません。','あの店に行ってください。']){
  const surface=sentence.includes('くて')?'くて':sentence.includes('で')?'で':'て';
  assert.equal(matches(sentence,surface),false,sentence);
 }
});

function context(text:string):V2Context{
 const catalog=[source,...[...new Set(grammarTokens(text).filter(t=>t.pos==='名詞'||t.pos==='動詞'||t.pos==='形容詞').map(t=>t.basic_form))].map(title=>({...source,id:'authored:'+title,kind:'vocab' as const,title,pos:['n']}))];
 return {date:'2026-12-07',mode:'draft_roadmap',level:'N5',catalog,dictionary:catalog,knownKanji:[...text].filter(c=>/\p{Script=Han}/u.test(c)),examples:[{id:'authored:sentence',targetId:source.id,text,english:'Self-authored fixture',notation:null,sourceId:'openjlpt',releaseId:'fixture',attribution:'Self-authored test'}]};
}

test('both grammar and order validation reject saved case-particle labels with a stable reason',()=>{
 for(const [sentence]of negative){
  const c=context(sentence),de=sentence.indexOf('で');
  const common={version:2 as const,mode:c.mode,id:'authored',date:c.date,day:0,position:0,targetId:source.id,sourceHash:source.hash,fingerprint:'authored',explanation:'Self-authored fixture',distractors:[],sentence};
  const grammar:V2Question={...common,type:'grammar',stem:sentence.slice(0,de)+'＿'+sentence.slice(de+1),choices:['で','は','が','を'],correct:0,order:[],starSlot:0};
  const parts=grammarTokens(sentence).map(t=>t.surface_form),choices=[...parts.slice(0,3),parts.slice(3).join('')];
  const order:V2Question={...common,type:'order',stem:'＿ ★ ＿ ＿',choices,correct:1,order:[0,1,2,3],starSlot:1};
  for(const q of [grammar,order])assert.throws(()=>validateV2(q,c),/^Error: KUTE_DE_PARTICLE_MISMATCH$/);
 }
});

test('candidate construction excludes particle-only kute-de sources',()=>{
 for(const [sentence]of negative){
  const c=context(sentence),rows=candidates(c).questions.filter(q=>q.targetId===source.id);
  assert.equal(rows.length,0);
 }
});

test('order construction preserves a proven adjective connector without cutting its token',()=>{
 const c=context(positive[0][0]);c.catalog[0]={...source,title:'くて／で'};
 const pool=candidates(c),rows=pool.questions.filter(q=>q.targetId===source.id&&q.type==='order');
 assert.ok(rows.length>0,JSON.stringify(pool.rejected));
 for(const q of rows)assert.doesNotThrow(()=>validateV2(q,c));
});

test('a valid connective outside the movable span cannot justify a particle inside it',()=>{
 const sentence='静かで、学校で本を読みます。',c=context(sentence),de=sentence.lastIndexOf('で');
 const q:V2Question={version:2,mode:c.mode,id:'authored',date:c.date,day:0,position:0,targetId:source.id,sourceHash:source.hash,fingerprint:'authored',explanation:'Self-authored fixture',distractors:[],sentence,type:'grammar',stem:sentence.slice(0,de)+'＿'+sentence.slice(de+1),choices:['で','は','が','を'],correct:0,order:[],starSlot:0};
 assert.throws(()=>validateV2(q,c),/KUTE_DE_PARTICLE_MISMATCH/);
});

test('pre-guard checkpoints cannot reuse accepted rows or their audits',async()=>{
 const c=context(negative[0][0]),contexts=Array.from({length:7},(_,day)=>({...c,date:plusDays(c.date,day)}));
 const seed={inputHash:hash({orderSourceVersion:1,contexts,history:[],verifierHash,supplement:false})} as V2Run;
 await assert.rejects(runDeterministic(contexts,[],{noVerifier:true,seed}),/RESUME_CONTEXT_CHANGED/);
});

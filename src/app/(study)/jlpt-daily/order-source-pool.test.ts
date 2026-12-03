import test from 'node:test';
import assert from 'node:assert/strict';
import {candidates,validateV2,phrases} from './deterministic.ts';
import {draftCollisionIssues,orderSourceKey} from './hard-qa.ts';
import {fingerprint,hash,plusDays,repetitionKey,validateQuestion} from './model.ts';
import type {V2Context,V2Source} from './v2-data.ts';
import {grammarTokens,tokenEdges} from './tokenizer.ts';
import {orderBoundaries} from './v2-hardening.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {publishBank} from './repository.ts';
import {runDeterministic,type V2Run} from './v2-run.ts';
import {verifierHash} from './v2-verifier.ts';
import type {Bank} from './model.ts';

// Self-authored plumbing fixtures, unrelated to private source content.
function context():V2Context{
 const source=(title:string,kind:V2Source['kind']='vocab'):V2Source=>({id:'openjlpt:'+kind+':authored-'+title,title,reading:title,kind,pos:kind==='vocab'?['n']:[],level:'N5',hash:hash(title),english:['authored fixture'],vietnamese:null,on:[]});
 const catalog=['この','ほん','ねこ','ひみつ'].map(w=>source(w));
 const grammar=source('です','grammar');catalog.push(grammar);
 return {date:'2026-12-07',mode:'draft_roadmap',level:'N5',catalog,dictionary:catalog,knownKanji:[],examples:['このほんはひみつです。','このねこはひみつです。'].map((text,i)=>({id:'authored:'+i,targetId:grammar.id,text,english:'Self-authored fixture',notation:null,sourceId:'openjlpt',releaseId:'fixture',attribution:'Self-authored test'}))};
}
function pair(){const c=context(),pool=candidates(c).questions.filter(q=>q.type==='order');const a=pool.find(q=>q.sentence===c.examples[0].text&&pool.some(b=>b.sentence!==q.sentence&&b.stem===q.stem));assert.ok(a,JSON.stringify({pool,rejected:candidates(c).rejected}));const b=pool.find(q=>q.sentence!==a.sentence&&q.stem===a.stem)!;return {c,a,b};}

test('different order sources survive identical visible stems, IDs, fingerprints and history',()=>{
 const {c,a,b}=pair();assert.equal(a.stem,b.stem);assert.equal(a.fingerprint,b.fingerprint);assert.notEqual(a.id,b.id);assert.notEqual(repetitionKey(a),repetitionKey(b));
 assert.ok(!draftCollisionIssues(a,[b],c.catalog).includes('DUPLICATE_BASE_STEM'));
 assert.doesNotThrow(()=>validateV2(a,c,[b]));
 assert.doesNotThrow(()=>validateQuestion(a,c.catalog,c.date,'N5',[b]));
});

test('same full order source blocks different cuts and star positions through day 30',()=>{
 const {c,a}=pair(),other={...a,stem:'＿ ★ ＿ ＿です。',choices:['この','ほん','は','ひみつ'],order:[0,1,2,3],starSlot:1,correct:1};
 assert.equal(orderSourceKey(a),orderSourceKey(other));
 const shifted={...other,stem:other.stem.replace('＿ ★ ＿ ＿','★ ＿ ＿ ＿'),starSlot:0,correct:0};
 assert.equal(repetitionKey(a),repetitionKey(shifted));
 assert.ok(draftCollisionIssues(a,[shifted],c.catalog).includes('DUPLICATE_BASE_STEM'));
 for(const day of [0,29,30])assert.throws(()=>validateV2(a,c,[{...shifted,date:plusDays(c.date,-day)}]),/COLLISION/);
 assert.doesNotThrow(()=>validateV2(a,c,[{...shifted,date:plusDays(c.date,-31)}]));
 const nfkc={...shifted,choices:shifted.choices.map(v=>v==='ほん'?'ﾎﾝ':v)};
 const fullWidth={...nfkc,choices:nfkc.choices.map(v=>v==='ﾎﾝ'?'ホン':v)};
 assert.equal(orderSourceKey(nfkc),orderSourceKey(fullWidth));
});

test('finer order cuts retain source reconstruction, protected words and tokenizer boundaries',()=>{
 const {c,a}=pair();assert.ok(phrases(a.sentence!).length<4,'old phrase-only construction misses this source');
 const edges=tokenEdges(grammarTokens(a.sentence!)),allowed=orderBoundaries(a.sentence!,c,a.example);
 const marker=a.stem.indexOf('＿');let offset=marker;
 for(const cut of [offset,...a.order.map(i=>offset+=a.choices[i].length)]){assert.ok(edges.has(cut));assert.ok(allowed.has(cut));}
 assert.equal(orderSourceKey(a),a.sentence);
 assert.doesNotThrow(()=>validateV2(a,c));
});

test('non-order repetition keys preserve the original fingerprint and base-stem policy',()=>{
 const {a}=pair();
 for(const type of ['reading','spelling','context','grammar'] as const){const q={...a,type,stem:'この＿です。'};assert.equal(repetitionKey(q),fingerprint(q.stem));assert.ok(draftCollisionIssues(q,[{...q,stem:'この （　）です。'}],[]).includes('DUPLICATE_BASE_STEM'));}
});

test('publication uses the full order source even with legacy stored stem fingerprints',t=>{
 const {a,b}=pair(),directory=fs.mkdtempSync(path.join(os.tmpdir(),'order-source-'));
 t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const bank=(week:string,questions:typeof a[]):Bank=>({version:1,week,level:'N5',questions,generatedAt:'2026-12-03T00:00:00Z',model:'fixture',verifierModel:'fixture',promptHash:'fixture',auditPromptHash:'fixture',sourceHashes:{},audit:[]});
 publishBank(bank('2026-11-30',[{...a,date:'2026-11-30'}]),directory);
 assert.doesNotThrow(()=>publishBank(bank('2026-12-07',[b]),directory));
 assert.throws(()=>publishBank(bank('2026-12-14',[{...a,date:'2026-12-14'}]),directory),/REPEATED_WITHIN_THIRTY_DAYS/);
});

test('checkpoints made before the order source policy must be validated again',async()=>{
 const c=context(),contexts=Array.from({length:7},(_,i)=>({...c,date:plusDays(c.date,i)}));
 const seed={inputHash:hash({contexts,history:[],verifierHash,supplement:false})} as V2Run;
 await assert.rejects(runDeterministic(contexts,[],{noVerifier:true,seed}),/RESUME_CONTEXT_CHANGED/);
});

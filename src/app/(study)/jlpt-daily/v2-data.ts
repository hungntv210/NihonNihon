import type {DatabaseSync} from 'node:sqlite';
import {sourceCatalog} from './catalog.ts';
import {selectedCatalogTranslation,type Translation} from '../../../core/content.ts';
import {allocateRoadmap,defaults} from '../today-roadmap/model.ts';
import {hash,type Source,type Level,requireValue} from './model.ts';
import {translationSenseEvidence} from './v2-hardening.ts';
export type LearningMode='srs'|'draft_roadmap';
export type V2Source=Source&{vietnamese:Translation|null;translationReported?:boolean;translationSenseProven?:boolean;translationSenseGloss?:string;on:string[];kun?:string[]};
export type Example={id:string;targetId:string;text:string;english:string;notation:string|null;sourceId:string;releaseId:string;attribution:string};
type DistractorKanji=Pick<V2Source,'id'|'title'|'on'|'kun'>&{radical:number|null;strokes:number|null};
export type V2Context={mode:LearningMode;date:string;level:Level;catalog:V2Source[];dictionary:Source[];boundaryWords?:Source[];grammarCatalog?:Source[];distractorKanji?:DistractorKanji[];examples:Example[];knownKanji:string[]};
export function contextAt(content:DatabaseSync,learning:DatabaseSync,date:string,mode:LearningMode,start=defaults.startDate,level:Level='N5'):V2Context{
 const all=sourceCatalog(content),allowed=new Set<string>();
 if(mode==='srs')for(const row of learning.prepare('SELECT DISTINCT c.item_id FROM srs_cards c JOIN srs_reviews r USING(card_id) WHERE r.reviewed_at<=?').all(new Date(date+'T23:59:59.999+07:00').toISOString()))allowed.add(String(row.item_id));
 else{
  const ranks=new Map(content.prepare('SELECT item_id,frequency_rank FROM kanji').all().map(r=>[String(r.item_id),r.frequency_rank==null?null:Number(r.frequency_rank)]));
  for(const week of allocateRoadmap(all.map(s=>({...s,frequency:ranks.get(s.id)??null})),start)){
   const days=Math.floor((Date.parse(date)-Date.parse(week.date))/86400000)+1;if(days<=0)continue;
   for(const kind of ['vocab','kanji','grammar']){const items=week.items.filter(s=>s.kind===kind);for(const s of items.slice(0,Math.ceil(items.length*Math.min(7,days)/7)))allowed.add(s.id);}
  }
 }
 // Reports live in the app DB, while generation reads the immutable content snapshot.
 // Match the reported translation's provenance, not its local row ID or just the word.
 const reports=[content,learning].flatMap(db=>db.prepare(`SELECT t.* FROM translation_reports r JOIN vi_translations t USING(translation_id) WHERE r.status='open' AND t.field='meaning'`).all());
 const catalog=all.filter(s=>allowed.has(s.id)&&s.level===level).map(s=>{
  const vietnamese=selectedCatalogTranslation(content,s.id,'meaning');
  const translationReported=!!vietnamese&&reports.some(r=>r.item_id===s.id&&r.base_content_hash===s.hash&&String(r.text_vi).normalize('NFC')===vietnamese.text&&r.source_id===vietnamese.sourceId&&r.release_id===vietnamese.releaseId);
  const row=vietnamese?content.prepare("SELECT context_json FROM vi_translations WHERE item_id=? AND field='meaning' AND status='selected' AND needs_refresh=0 AND base_content_hash=? AND source_id=? AND release_id=? AND text_vi=?").get(s.id,s.hash,vietnamese.sourceId,vietnamese.releaseId,vietnamese.text):null;
  const evidence=row?JSON.parse(String(row.context_json)):null;
  const translationSenseProven=translationSenseEvidence(s,evidence);
  return {...s,vietnamese,translationReported,translationSenseProven,translationSenseGloss:translationSenseProven?evidence.gloss_en:undefined,kun:s.kind==='kanji'?JSON.parse(String(content.prepare('SELECT kunyomi FROM kanji WHERE item_id=?').get(s.id)!.kunyomi)):[],on:s.kind==='kanji'?JSON.parse(String(content.prepare('SELECT onyomi FROM kanji WHERE item_id=?').get(s.id)!.onyomi)):[]};
 });
 const examples=content.prepare(`SELECT s.item_id id,l.item_id targetId,s.text_ja text,COALESCE(s.text_en,'') english,s.furigana_notation notation,l.source_id sourceId,l.release_id releaseId,s.author_attribution attribution FROM sentences s JOIN content_items i USING(item_id) JOIN item_sentences l ON l.sentence_id=s.item_id WHERE i.is_active=1 AND l.source_id IN ('openjlpt','tatoeba') ORDER BY l.item_id,l.position`).all().filter(r=>allowed.has(String(r.targetId))).map(r=>({id:String(r.id),targetId:String(r.targetId),text:String(r.text),english:String(r.english),notation:r.notation==null?null:String(r.notation),sourceId:String(r.sourceId),releaseId:String(r.releaseId),attribution:String(r.attribution)}));
 const knownKanji=[...new Set(catalog.flatMap(s=>[...s.title,...s.reading??'']).filter(ch=>/\p{Script=Han}/u.test(ch)))];
 // A character already learned through a word may have its kanji lesson later.
 const distractorKanji=level==='N5'?content.prepare(`SELECT k.item_id,k.character,k.radical_number,k.strokes,k.onyomi,k.kunyomi
  FROM kanji k JOIN content_items i USING(item_id)
  WHERE k.level IN ('N5','N4') AND i.is_active=1 AND i.source_id='openjlpt' ORDER BY k.item_id`).all()
  .filter(row=>knownKanji.includes(String(row.character)))
  .map(row=>({id:String(row.item_id),title:String(row.character),radical:row.radical_number==null?null:Number(row.radical_number),
   strokes:row.strokes==null?null:Number(row.strokes),on:JSON.parse(String(row.onyomi)) as string[],kun:JSON.parse(String(row.kunyomi)) as string[]})):undefined;
 return {mode,date,level,catalog,dictionary:all.filter(s=>s.level===level),boundaryWords:all.filter(s=>s.kind==='vocab'),grammarCatalog:all.filter(s=>s.kind==='grammar'),examples,knownKanji,...(distractorKanji?{distractorKanji}:{})};
}
const han=(s:string)=>[...s].filter(c=>/\p{Script=Han}/u.test(c));
export function safeExample(example:Example,context:V2Context):string|null{
 const known=new Set(context.knownKanji);if(han(example.text).every(c=>known.has(c)))return example.text.normalize('NFC');
 let text=example.text;
 if(example.notation&&example.notation.replace(/\{([^{}|]+)\|([^{}|]+)\}/gu,'$1')===example.text){text=example.notation.replace(/\{([^{}|]+)\|([^{}|]+)\}/gu,(_m,base,reading)=>han(base).every(c=>known.has(c))?base:reading);}
 for(const s of [...context.dictionary].filter(s=>s.kind==='vocab'&&s.reading&&/^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(s.reading)).sort((a,b)=>b.title.length-a.title.length))if(han(s.title).some(c=>!known.has(c)))text=text.replaceAll(s.title,s.reading!);
 return han(text).every(c=>known.has(c))?text.normalize('NFC'):null;
}
export function exampleEvidence(q:{example?:Example;sentence?:string},context:V2Context){
 requireValue(q.example&&q.example.sourceId&&q.example.releaseId,'EXAMPLE_SOURCE_REQUIRED');
 const original=context.examples.find(e=>e.id===q.example!.id&&e.targetId===q.example!.targetId);requireValue(original&&hash(original)===hash(q.example)&&safeExample(original,context)===q.sentence,'EXAMPLE_SOURCE_CHANGED');
}

import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {openContentDatabase,selectedCatalogTranslation} from '../../../core/content.ts';
import {applyLibraryTranslations,translationPath} from './machine-vi-library.ts';import {databasePath} from '../../../core/config.ts';
import {parsePrivateClip,parseYoutubeClip,syntheticClip,type Clip} from './clip-model.ts';
import {USER_CLIP_PREFIX,listUserShadowingClips,resolveUserClipMedia} from './clip-maker-store.ts';
const sql="SELECT c.item_id id,r.manifest_json,m.storage_ref,m.private_only FROM content_items c JOIN source_releases r ON r.release_id=c.release_id JOIN media_assets m ON m.item_id=c.item_id WHERE c.kind='clip' AND c.source_id='user-media' AND c.is_active=1 AND m.asset_kind='video' AND m.private_only=1";
export function listShadowingClips(
  file = databasePath(),
  youtubeFile = process.env.NIHON_YOUTUBE_CLIP_PATH || path.resolve('data/private/youtube-clip.json'),
): Clip[] {
  const db = openContentDatabase(file);
  try {
    const sentences = db.prepare(`SELECT s.item_id, s.text_ja, s.text_en FROM clip_segments cs
      JOIN sentences s ON s.item_id=cs.sentence_id WHERE cs.clip_id=? ORDER BY cs.position`);
    const library = db.prepare(sql + ' ORDER BY c.item_id').all().map((row) => {
      const clip = parsePrivateClip(String(row.id), JSON.parse(String(row.manifest_json)));
      const references = sentences.all(clip.id);
      return {
        ...clip,
        segments: clip.segments.map((segment, index) => {
          const reference = references[index];
          if (!reference || reference.text_ja !== segment.ja) return segment;
          const translation = segment.vi?.trim() ? null : selectedCatalogTranslation(db, String(reference.item_id), 'text');
          const en = segment.en ?? (typeof reference.text_en === 'string' ? reference.text_en : null);
          return {
            ...segment,
            ...(en?.trim() ? { en } : {}),
            ...(translation ? { vi: translation.text, ...(translation.method === 'machine' ? { method: 'machine' as const } : {}) } : {}),
          };
        }),
      };
    });
    return applyLibraryTranslations([
      syntheticClip,
      ...(fs.existsSync(youtubeFile) ? [parseYoutubeClip(JSON.parse(fs.readFileSync(youtubeFile, 'utf8')))] : []),
      ...library,
      ...listUserShadowingClips(file),
    ], translationPath(file));
  } finally {
    db.close();
  }
}
const verified=new Map<string,string>();
export async function privateClipMedia(id:string,file=databasePath()){
 if(id.startsWith(USER_CLIP_PREFIX))return resolveUserClipMedia(id,file);
 const db=openContentDatabase(file);let row;try{row=db.prepare(sql+' AND c.item_id=?').get(id);}finally{db.close();}if(!row)throw Error('CLIP_NOT_FOUND');
 const metadata=JSON.parse(String(row.manifest_json));parsePrivateClip(id,metadata);const actual=fs.realpathSync(String(row.storage_ref)),stat=fs.statSync(actual),root=process.env.NIHON_SHADOWING_MEDIA_ROOT;
 if(!stat.isFile())throw Error('INVALID_MEDIA_FILE');if(root){const relative=path.relative(fs.realpathSync(root),actual);if(relative.startsWith('..')||path.isAbsolute(relative))throw Error('MEDIA_OUTSIDE_PRIVATE_ROOT');}
 const mime={'.mp4':'video/mp4','.webm':'video/webm'}[path.extname(actual).toLowerCase()];if(!mime)throw Error('UNSUPPORTED_MEDIA_TYPE');
 const key=actual+':'+stat.size+':'+stat.mtimeMs+':'+metadata.origin.sha256;
 if(!verified.has(key)){const hash=createHash('sha256');for await(const bytes of fs.createReadStream(actual))hash.update(bytes);if(hash.digest('hex')!==metadata.origin.sha256)throw Error('PRIVATE_MEDIA_HASH_MISMATCH');verified.set(key,metadata.origin.sha256);}
 return {path:actual,size:stat.size,mime};
}

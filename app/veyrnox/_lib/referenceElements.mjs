import { isUuidLoose } from '../../../lib/validate.js';
import { elements } from './motionPlans.mjs';

export const referenceFormats=['image/jpeg','image/png','image/webp'];
export const maxReferences=50;

export function referenceKey(account,brand) {
  if(typeof account!=='string' || !isUuidLoose(account))return null;
  if(brand && (typeof brand!=='string' || !/^[a-z0-9_-]{1,128}$/i.test(brand)))return null;
  return 'vx:motion:elements:v1:'+account+':'+(brand ? 'brand:'+brand : 'personal');
}

export function validReferenceName(value) {
  return typeof value==='string' && !!value.trim() && value.length<=60 &&
    !/[\u0000-\u001f\u007f]|https?:\/\/|data:|blob:|[?&](token|signature)=/i.test(value);
}

// A saved entry is only a private Library bookmark. Never serialise a picker
// result, a temporary link, a file, an original filename or a generation prompt.
export function readReferences(value) {
  if(!Array.isArray(value) || value.length>maxReferences)return null;
  const result=[];
  const names=new Set();
  for(const row of value){
    if(!validReferenceName(row?.name) || typeof row.id!=='string' ||
      !isUuidLoose(row.id) || !elements.includes(row.category)) return null;
    const name=row.name.trim();
    if(names.has(name.toLowerCase()))return null;
    names.add(name.toLowerCase());
    result.push({id:row.id,name,category:row.category});
  }
  return result;
}

export function matchingReferences(rows,category,text,labels) {
  const searchTerms=text.trim().replace(/^@/,'').toLowerCase().split(/\s+/);
  return rows.filter(row=>{
    if(category && category!==row.category)return false;
    const term=(row.name+' '+labels[row.category]).toLowerCase();
    return searchTerms.every(word=>term.includes(word));
  });
}

export function selectedReference(row,asset) {
  const clean=readReferences([row])?.[0];
  if(!clean || !referenceFormats.includes(asset?.mime_type) || typeof asset.url!=='string')return null;
  try {
    const url=new URL(asset.url);
    if(url.protocol!=='https:' || url.username || url.password)return null;
    return {id:clean.id,label:clean.name,url:asset.url,mimeType:asset.mime_type};
  } catch { return null; }
}

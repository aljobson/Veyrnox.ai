'use client';
import { useState } from 'react';
import { campaignDraft, campaignFormats, campaignPack, sequences } from '../_lib/motionCampaign.mjs';
import { downloadMotion } from '../_lib/motionExport.mjs';
import { field, button, primary } from './motionControls.js';

const inputs={product:'adProduct',hook:'adHook',detail:'adDetail',offer:'adOffer',action:'adAction'};

export default function MotionCampaign({project,images,apply,say}){
  const [copy,setCopy]=useState(()=>({product:project.subject,hook:'',detail:project.elements?.productDetail||'',
    offer:project.product?.sku?project.scenes[0].line:'',action:''}));
  const [angle,setAngle]=useState(0);
  const [format,setFormat]=useState(0);
  const draft=campaignDraft(project,copy,angle,format);
  const length=draft.scenes.length;
  const end=length*project.seconds;
  const conflict=images.slice(length).some(Boolean) || project.cues?.at(-1)?.end>end || images.voice?.spans.at(-1)?.end>end;
  return <section className="space-y-3 rounded-2xl border border-vx-border p-3">
    <p className="text-xs text-vx-fg-muted">{say('adHelp')}</p>
    <label className="block">{say('adSequence')}
      <select className={field} value={angle} onChange={e=>setAngle(Number(e.target.value))}>
        {sequences.map((_,i)=><option key={i} value={i}>{say('adStyle'+i)}</option>)}
      </select>
    </label>
    <label className="block">{say('adFormat')}
      <select className={field} value={format} onChange={e=>setFormat(Number(e.target.value))}>
        {campaignFormats.map((ratio,i)=><option key={i} value={i}>{say('adChannel'+i)} · {ratio}</option>)}
      </select>
    </label>
    {Object.entries(inputs).map(([key,label])=><label className="block" key={key}>{say(label)}
      <input className={field} value={copy[key]} maxLength={key==='product'?160:100}
        onChange={e=>setCopy({...copy,[key]:e.target.value})}/>
    </label>)}
    <ol className="list-decimal space-y-2 break-words pl-5">{draft.scenes.map((scene,i)=>
      <li key={i}>{scene.step}<p className="text-vx-accent">{scene.line}</p></li>)}</ol>
    <p className="text-xs text-vx-fg-muted">{say('adWarning')}</p>
    {conflict && <p role="status">{say('adBlocked')}</p>}
    <button type="button" className={primary} disabled={conflict || !draft.subject}
      onClick={()=>apply({scenes:draft.scenes,ratio:draft.ratio,direction:draft.direction,subject:draft.subject,
        footage:false,trim:undefined,treatment:'realFrame',product:draft.subject===project.subject?project.product:undefined})}>
      {say('adApply')}
    </button>
    <button type="button" className={button} disabled={!draft.subject}
      onClick={()=>downloadMotion(campaignPack(project,copy,angle),'veyrnox-campaign.zip')}>{say('adBatch')}</button>
  </section>;
}

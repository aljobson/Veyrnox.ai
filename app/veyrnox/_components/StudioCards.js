'use client';

import { useEffect, useRef, useState } from 'react';
import { studioCards, studioProject } from '../_lib/studioCards.mjs';
import { paintCard } from '../_lib/cardArt.mjs';
import { motionMedia, remixMedia } from '../_lib/motionMedia.mjs';
import { motionQuote } from '../_lib/motionDraft.js';
import { projectArchive } from '../_lib/projectArchive.mjs';
import { downloadMotion } from '../_lib/motionExport.mjs';
import { button, field, generate } from './motionControls.js';
import { TemplatePhoto } from './MotionPromptDraft.js';
import { getStoredUserId, onSessionChange } from '../../lib/authClient.js';

const groups=Array.from(new Set(studioCards.map(item=>item.group)));
const pixels=(canvas)=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('png'))));
const colourFor=card=>card.accent || '#71f2cd';

// A style example is display-only. Single shots and sets use the same product art.
const styleFrames={
  'smoked-lens':'/showcase/creator-sculptural-sunglasses-ad.jpg',
  'rose-cap':'/showcase/creator-community-urban-style-walk.jpg',
  'dog-shades':'/showcase/creator-community-synchronized-pet-portrait.jpg',
  'black-bag':'three-points', 'watch-detail':'midnight', boots:'floating', sage:'invite', lake:'field',
  crossing:'/showcase/viral-community-urban-crosswalk-walk.jpg',
  optics:'thumbnail', tea:'bundle', footwear:'drop-day', fragrance:'in-hand',
  skin:'/showcase/creator-community-skincare-routine.jpg',
  'coffee-pack':'demo', jacket:'on-body', time:'midnight', leather:'three-points',
  table:'listing-set', drink:'weekend', paper:'proof', cycling:'orbit',
  home:'/showcase/viral-candle-wish-world.jpg', water:'pour',
  jewellery:'/showcase/creator-community-macro-product-montage.jpg',
};

function StylePreview({card,say,small=false}) {
  const key=card.id.replace(/^(shot|set)-/,'');
  const frame=styleFrames[key] || card.template;
  const src=frame.startsWith('/') ? frame : motionMedia(frame)+'.jpg';
  return <span className="relative block overflow-hidden rounded-lg bg-vx-panel">
    <img src={src} alt="" loading={small?'lazy':'eager'}
      className={small?'aspect-square w-full object-cover':'h-64 w-full object-contain'} />
    {!small && <span className="absolute bottom-2 start-2 rounded-lg bg-black/70 px-2 py-1 text-xs text-white">{say('style')}</span>}
  </span>;
}

function Artwork({card,title,detail,colour,canvasRef,small=false}) {
  const local=useRef(null);
  const mark=card.group==='marks';
  useEffect(()=>{
    paintCard(local.current,card,title ?? card.title,detail ?? card.detail,colour || colourFor(card));
  },[card,title,detail,colour]);
  return <canvas ref={node=>{local.current=node;if(canvasRef)canvasRef.current=node;}}
    width={small?192:mark?1200:1920} height={small?(mark?192:108):mark?1200:1080}
    className={'mx-auto w-full object-contain '+(mark?'bg-white ':'bg-slate-500 ')+(small?'max-h-20':'max-h-64')}
    aria-label={card.name} />;
}

function CardEditor({card,say,catalog,launch}) {
  const [title,setTitle]=useState(card.title || '');
  const [detail,setDetail]=useState(card.detail || '');
  const [colour,setColour]=useState(colourFor(card));
  const [subject,setSubject]=useState(card.subject);
  const [choice,setChoice]=useState('');
  const [photoSession,setPhotoSession]=useState(0);
  const [busy,setBusy]=useState(false);
  const [reading,setReading]=useState(false);
  const [reference,setReference]=useState(null);
  const video=card.kind==='video';
  useEffect(()=>{
    let owner=getStoredUserId();
    return onSessionChange(()=>{
      if (owner===getStoredUserId()) return;
      owner=getStoredUserId();
      setReference(null);
      setPhotoSession(value=>value+1);
      setReading(false);
      setChoice('');
    });
  },[]);
  const [error,setError]=useState(false);
  const ref=useRef(null);
  const active=useRef(false);
  useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  const artwork=!!card.title;
  const [steps,setSteps]=useState(card.steps);
  const ready=(!!reference || !!subject.trim()) && steps.every(step=>!!step.trim());
  const project=studioProject({...card,steps},subject);
  const {live,models,loading,reload}=catalog;
  const priced=live && !loading ? models : [];
  const quote=motionQuote(priced,project,0,card.kind,!!reference,choice);
  const photoAvailable=reading || !!reference || !!motionQuote(priced,project,0,card.kind,true).total;
  const options={kind:card.kind,reference,choice:quote.selected?.id};
  const ratio=reference && quote.selected?.draft.aspect===null ? say('referenceRatio') : project.ratio;
  const starter=video && remixMedia(card.id);
  const player=useRef(null);
  const alternative=video && card.alternative;
  const untouched=version=>subject===version.subject && steps.every((value,i)=>value===version.steps[i]);
  async function download(all) {
    setBusy(true);
    setError(false);
    try {
      if(!all){
        const image=await pixels(ref.current);
        if(active.current)downloadMotion(image,card.id+'.png');
        return;
      }
      const files={};
      const canvas=document.createElement('canvas');
      canvas.width=ref.current.width;canvas.height=ref.current.height;
      for(const item of studioCards.filter(item=>item.group===card.group)){
        if(!active.current)return;
        const logo=item.group==='marks';
        paintCard(canvas,item,logo || item===card ? title : item.title,item===card?detail:item.detail,
          item===card?colour:colourFor(item));
        files[item.id+'.png']=new Uint8Array(await (await pixels(canvas)).arrayBuffer());
      }
      if(active.current)downloadMotion(new Blob([projectArchive('Veyrnox.ai',files)],{type:'application/zip'}),card.group+'.zip');
    } catch {setError(true);}
    finally {setBusy(false);}
  }
  function open(offer) {
    player.current?.pause();
    launch(project,card.kind,offer,options);
  }
  return <div className="min-w-0 space-y-3 rounded-xl border border-vx-border bg-vx-base p-4">
    <h4 className="text-lg font-bold">{card.name}</h4>
    {starter && <video controls playsInline muted preload="none" className="max-h-80 w-full rounded-xl bg-black"
      ref={player} poster={starter.poster} src={starter.src} aria-label={say('starterExample')}/>}
    {!video && !artwork && <StylePreview card={card} say={say}/>}
    {artwork && <section className="space-y-3 rounded-xl border border-vx-border p-3">
      <Artwork card={card} title={title} detail={detail} colour={colour} canvasRef={ref}/>
      <div className="flex items-end gap-2">
        <label className="min-w-0 grow">{say('designTitle')}<input type="text" className={field} maxLength={48} value={title} onChange={e=>setTitle(e.target.value)}/></label>
        <input type="color" className="size-11" aria-label={say('designaccent')} value={colour} onChange={e=>setColour(e.target.value)}/>
      </div>
      {card.group==='panels' && <label className="block">{say('cardCaption')}<input className={field} value={detail} maxLength={65} onChange={e=>setDetail(e.target.value)}/></label>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className={button} onClick={()=>download(false)}>{say('transparentPng')}</button>
        <button type="button" disabled={busy} className={button} onClick={()=>download(true)}>{say(card.group==='marks'?'logoArchive':'overlayArchive')}</button>
      </div>
      {error && <p role="alert">{say('designSaveError')}</p>}
      <p className="text-xs text-vx-fg-body">{say(card.group==='marks'?'logoNote':'overlayNote')}</p>
    </section>}
    {photoAvailable && <TemplatePhoto key={photoSession} reference={reference} say={say} busy={reading} setBusy={setReading}
      select={value=>{setReference(value);setChoice('');}} />}
    <div className="flex flex-wrap items-center justify-between gap-x-3 border-t border-vx-border text-sm text-vx-fg-muted">
      <span aria-live="polite">{ratio} · {quote.total
        ? video ? say('clips',{count:steps.length,length:quote.selected.length})
          : say(steps.length===1?'singleCost':'shotCost',{count:steps.length,price:quote.selected.credits})
        : say(loading?'checking':'unpriced')}</span>
      <button type="button" className="min-h-11 font-semibold text-vx-accent hover:underline"
        disabled={!ready || reading} onClick={()=>open(null)}>{say('editTemplate')}</button>
    </div>
    <button type="button" className={generate} aria-live="polite" disabled={loading||!ready||reading}
      onClick={()=>quote.total?open(quote.selected):reload()}>
      {quote.total?say('projectGenerate',{total:quote.total}):say(loading?'checking':'priceRetry')}
    </button>
    <details data-testid={video?'remix-shots':'image-shots'} className="space-y-3">
      <summary className="cursor-pointer py-2 font-semibold">{say(video?'editShots':'changeSetup')}</summary>
      {!!quote.offers.length && <select className={field} aria-label={say('cardModel')} value={quote.selected.id} onChange={e=>setChoice(e.target.value)}>
        {quote.offers.map(offer=><option value={offer.id} key={offer.id}>{offer.name} {offer.length && !offer.name.includes(offer.length) ? offer.length : ''} · {say('estimate',{count:offer.credits})}</option>)}
      </select>}
      <label className="block font-semibold">{say('cardSubject')}
        <textarea className={field} rows={3} value={subject} placeholder={reference ? card.subject : undefined}
          maxLength={160} onChange={e=>setSubject(e.target.value)}/>
      </label>
      {starter && <>
        <a className="inline-flex min-h-11 items-center text-vx-accent underline" href={starter.src}
          download={'Veyrnox.ai-'+card.id+'.mp4'}>{say('downloadExample')}</a>
        <div className="flex flex-wrap gap-2" data-testid="shot-cues">
          {starter.cue.map((time,index)=><button key={time} type="button" className={button} onClick={()=>{
            const el=player.current;
            el.currentTime=time;
            el.play().catch(()=>{});
          }}>{say('playShot',{number:index+1})}</button>)}
        </div>
        {alternative && (untouched(card) || untouched(alternative)) && <button type="button" className={button} onClick={()=>{
          const next=untouched(card)?alternative:card;
          setSubject(next.subject);
          setSteps(next.steps);
        }}>{say(untouched(card)?'tryVariation':'matchCut')}</button>}
      </>}
      {video ? <>
        {steps.map((step,index)=><label className="block" key={index}>
          {say('shotNumber',{number:index+1})}
          <textarea rows={3} className={field} maxLength={200} value={step} onChange={event=>{
            const next=event.target.value;
            setSteps(previous=>previous.map((value,i)=>i===index ? next : value));
          }} />
        </label>)}
        <button type="button" className={button} disabled={steps.every((step,i)=>step===card.steps[i])}
          onClick={()=>setSteps(card.steps)}>{say('restoreShots')}</button>
      </> : <>
        <ol className="list-inside list-decimal text-vx-fg-body">{steps.map(step=><li key={step}>{step}</li>)}</ol>
        <p className="text-xs text-vx-fg-muted">{say('cardImages',{count:card.steps.length,ratio})}</p>
      </>}
    </details>
  </div>;
}

export default function StudioCards({initial,say,catalog,launch}) {
  const [selected,setSelected]=useState(initial);
  const card=studioCards.find(item=>item.id===selected) || studioCards[0];
  function select(item) {
    setSelected(item.id);
    const url=new URL(window.location.href);
    url.searchParams.set('studioCard',item.id);
    url.hash='motion-templates';
    window.history.replaceState(window.history.state,'',url);
  }
  return <section className="mt-5 space-y-4 text-sm" data-testid="studio-cards">
    <h3 className="vx-display text-2xl">{say('studioCards')}</h3>
    <div className="flex flex-wrap gap-2">
      {groups.map(group=><button type="button" key={group} aria-pressed={group===card.group}
        className={button+' aria-pressed:border-vx-accent aria-pressed:text-vx-accent'}
        onClick={()=>select(studioCards.find(item=>item.group===group))}>{say('cards'+group)}</button>)}
    </div>
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <div className="grid max-h-64 grid-cols-2 gap-2 overflow-auto pe-1 sm:grid-cols-3 lg:max-h-[38rem]">
        {studioCards.filter(item=>item.group===card.group).map(item=><button type="button"
          key={item.id} aria-pressed={item.id===card.id} onClick={()=>select(item)}
          className="min-h-14 min-w-0 space-y-2 rounded-xl border border-vx-border bg-vx-panel p-2 text-start font-semibold hover:border-vx-accent aria-pressed:border-vx-accent aria-pressed:text-vx-accent">
          {item.kind==='video' && <img src={remixMedia(item.id).poster} alt="" loading="lazy" className="aspect-video w-full rounded-lg object-cover" />}
          {item.title && <Artwork small card={item}/>}
          {item.kind==='image' && !item.title && <StylePreview card={item} say={say} small/>}
          <span className="block">{item.name}</span>
        </button>)}
      </div>
      <CardEditor key={card.id} card={card} catalog={catalog} say={say} launch={launch}/>
    </div>
  </section>;
}

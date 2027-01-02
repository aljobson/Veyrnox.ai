'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { caseTabs, caseText } from '../../../lib/i18n/messages/motion/useCases.mjs';
import { useCatalog } from '../_lib/useCatalog.js';
import { buildUseCases } from '../_lib/useCaseGroups.mjs';
import { searchUseCases } from '../_lib/searchUseCases.mjs';
import { motionText } from '../_lib/motionText.js';
import { useNearViewport } from '../_lib/useNearViewport.js';
import { paintCard } from '../_lib/cardArt.mjs';
import { studioCards } from '../_lib/studioCards.mjs';
import { designs, paintDesign } from '../_lib/designFormats.mjs';
import { renderMockup } from '../_lib/motionMockups.mjs';
import { TemplatePreview } from './TemplatePreview.js';
import s from './UseCases.module.css';

function LayoutSample({product, design, artwork}) {
  const canvas=useRef(null);
  useEffect(()=>{
    const node=canvas.current;
    const c=node.getContext('2d');
    if (!c) return;
    if (artwork) {
      const card=studioCards.find(c=>c.id===artwork);
      node.width=320;
      node.height=card.group==='marks' ? 320 : 180;
      paintCard(node,card,card.title,card.detail,card.accent || '#71f2cd');
      return;
    }
    const sample=designs.find(d=>d.id===design);
    const palette={accent:'#aa2936',ink:'#12231d',background:'#e1f3e6',photos:[],zoom:100,light:100,x:50,y:50};
    if (sample) {
      node.width=400;
      node.height=Math.round(400*sample.h/sample.w);
      c.scale(node.width/sample.w,node.height/sample.h);
      paintDesign(c,sample,{...palette,title:sample.title,detail:sample.detail});
    } else {
      const art=document.createElement('canvas');
      art.width=400;
      art.height=400;
      paintDesign(art.getContext('2d'),{id:'print',w:400,h:400},{...palette,title:'Veyrnox.ai',detail:''});
      renderMockup(c,art,{product,background:'#b8cdc4',surface:'#fffcf6',contain:true,scale:98,rotation:0});
    }
  },[product,design,artwork]);
  return <canvas ref={canvas} data-artwork={artwork ? "yes" : undefined} className={s.layout} width={400} height={270} aria-hidden="true" />;
}

function CaseArt({item}) {
  const {poster,video,name,product,design,artwork}=item;
  if (artwork || product || design) return <LayoutSample artwork={artwork} product={product} design={design}/>;
  if (video) return <TemplatePreview src={video} poster={poster} name={name}/>;
  return <img className={s.image} loading="lazy" src={poster} alt="" />;
}

function CaseCard({item,labels,first}) {
  const {href,name,price}=item;
  const visual=useRef(null);
  const near=useNearViewport(visual,{initial:first,margin:'600px 0px'});
  return <li className={s.card}>
    <div ref={visual} className={s.visual}>
      {near && <CaseArt item={item}/>}
      {item.sample && <span className={s.badge}>{labels.sample}</span>}
    </div>
    <Link prefetch={false} href={href} title={name} className={s.caption}>
      <span>{name}</span>
      {price>0 && <small>{price} {labels.credits}</small>}
    </Link>
  </li>;
}

function Shelf({group,labels,first}) {
  const [limit,setLimit]=useState(24);
  const more=group.items.length>limit;
  return <section id={group.id} className={s.shelf} aria-labelledby={'heading-'+group.id}>
    <h2 id={'heading-'+group.id}>{group.title}</h2>
    <ul className={s.grid}>
      {group.items.slice(0,limit).map((item,i)=><CaseCard key={item.href} item={item} labels={labels} first={first && i<SERVER_DRAWN_PICTURES}/>)}
    </ul>
    {group.items.length>24 && <button type="button" className={s.more}
      onClick={()=>{
        setLimit(more ? limit+24 : 24);
        if(!more) document.getElementById(group.id)?.scrollIntoView({block:'start'});
      }}>{more ? labels.more : labels.less}</button>}
  </section>;
}

const SERVER_DRAWN_PICTURES=12;
const empty=[];
export function UseCases({section,presets,workspace=false}) {
  const {t}=useI18n();
  const say=useMemo(()=>motionText(t),[t]);
  const labels=useMemo(()=>Object.fromEntries(Object.entries(caseText).map(([key,value])=>
    [key,t.messages?.['app.useCases.'+key] || value])),[t]);
  const [query,setQuery]=useState('');
  const {live,models}=useCatalog();
  const groups=useMemo(()=>buildUseCases(section,presets,live ? models : empty,say,labels),
    [section,presets,live,models,say,labels]);
  const results=useMemo(()=>searchUseCases(groups,query),[groups,query]);
  const [selected,setSelected]=useState('');
  const current=results.find(g=>g.id===selected)?.id || results[0]?.id;
  return <div className={s.page}>
    <h1 className="sr-only">{t('app.useCases.title')}</h1>
    <div className={s.top}>
      <nav className={s.tabs} aria-label={labels.sections}>
        {caseTabs.map(([id,label])=><Link key={id} prefetch={false} aria-current={id===section ? 'page' : undefined}
          href={workspace ? '/app/use-cases?section='+id : '/'+id}>{t.messages?.['app.useCases.'+id] || label}</Link>)}
      </nav>
      <input aria-label={say('guideSearch')} type="search" value={query} placeholder={say('guideSearch')}
        maxLength={90} onChange={e=>{setQuery(e.target.value);setSelected('');}}/>
    </div>
    {results.length ? <>
      <nav className={s.strip} aria-label={labels.categories}>
        {results.map(g=><a key={g.id} aria-current={current===g.id ? 'location' : undefined}
          href={'#'+g.id} onClick={()=>setSelected(g.id)}>{g.title}</a>)}
      </nav>
      {results.map((group,i)=><Shelf key={group.id+':'+query} group={group} labels={labels} first={i===0}/>)}
    </> : <div className={s.none} role="status">
      {say('guideEmpty')}
      <button type="button" className={s.more} onClick={()=>setQuery('')}>{labels.clear}</button>
    </div>}
  </div>;
}

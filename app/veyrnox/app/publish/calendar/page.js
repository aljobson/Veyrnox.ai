'use client';
import { tOr, pluralKey } from '../../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../../lib/i18n/locales.mjs';
import { useI18n } from '../../../../../components/I18nProvider';
import { useCallback, useLayoutEffect, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { AppNav } from '../../../_components/NavBar';
import { Main } from '../../../_components/Main';
import { Modal } from '../../../_components/Modal';
import NetworkLogo from '../NetworkLogo';
import BrandSwitcher from '../BrandSwitcher';
import { getSession, onSessionChange } from '../../../../lib/authClient';
import { NETWORKS } from '../../../../lib/socialConnectClient';
import { calendarClient, classifyCalendarWriteError } from '../../../../lib/calendarClient';
import { getSocialBrandRevision, getSocialBrandSnapshot, onSocialBrandChange } from '../../../../lib/socialBrandSelection';
import { calendarWindow, shiftCalendar, dateKey, droppedSchedule, localInput, localSchedule, POST_STATUSES } from '../../../../../lib/social/calendar.js';
import { BrandName } from '../../../_components/BrandName';

const button='rounded-full border border-vx-border px-4 py-2 text-sm font-bold disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent';
const input='rounded-lg border border-vx-border bg-vx-panel px-3 py-2 text-sm';
const noAccount=()=>'';
const currentAccount=()=>getSession()?.user?.id||'';
const today=()=>dateKey(new Date());
const noSubscription=()=>()=>{};
const dayLabel=(day,locale)=>new Date(`${day}T12:00:00`).toLocaleDateString(localeTag(locale),{weekday:'short',day:'numeric',month:'short'});
const timeLabel=(at,locale)=>new Date(at).toLocaleTimeString(localeTag(locale),{hour:'2-digit',minute:'2-digit'});
// View ids come only from this closed list; translated labels never become state.
const CALENDAR_VIEWS = [{ id: 'month', key: 'cinema.pass.month' }, { id: 'week', key: 'cinema.pass.week' }, { id: 'list', key: 'app.library.view.list' }];
const networkLabel=(key)=>NETWORKS.find(n=>n.key===key)?.label||key;
const weekdayLabel=(index,locale)=>locale==='en'?['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][index]:new Date(Date.UTC(2026,9,19+index)).toLocaleDateString(localeTag(locale),{weekday:'short',timeZone:'UTC'});
const restoreDefault=(post)=>localInput(new Date(Math.max(Date.parse(post.scheduled_at)||0,Date.now()+60*60*1000)));

export default function Calendar() {
  const { t } = useI18n();
    const account=useSyncExternalStore(onSessionChange,currentAccount,noAccount);
    const revision=useSyncExternalStore(onSocialBrandChange,getSocialBrandRevision,()=>0);
    const date=useSyncExternalStore(noSubscription,today,noAccount);
    return <><AppNav/><Main className="max-w-[1100px] mx-auto px-4 sm:px-8 py-10">
        <Link href="/app/publish" className="text-sm text-vx-accent underline"><BrandName>Veyrnox.ai Publish</BrandName></Link>
        <h1 data-testid="publish-calendar-title" className="text-3xl font-black mt-3 mb-4 break-words hyphens-auto">{t("label.Publishing calendar")}</h1>
        {account && <BrandSwitcher />}
        {account&&date?<CalendarAccess account={account} revision={revision} key={JSON.stringify([account,revision])} today={date}/>:<p className="text-sm">{t("app.publish.calendar.signIn")}{' '}<button type="button" className={button} onClick={()=>window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))}>{t("oauth.signIn")}</button></p>}
    </Main></>;
}

function CalendarAccess({account,revision,today}) {
    const {t}=useI18n();
    const [access,setAccess]=useState(null);
    const [attempt,retry]=useState(0);
    useEffect(()=>{
        const snapshot=getSocialBrandSnapshot();
        if(snapshot.accountId!==account || snapshot.revision!==revision)return;
        const client=calendarClient(snapshot,()=>setAccess(false));
        client.bootstrap().then(identity=>{
            if(client.current())setAccess({client,identity});
        }).catch(()=>{if(client.current()){client.retire();setAccess(false);}});
        return client.retire;
    },[account,revision,attempt]);
    if(access===false)return <section><p role="alert">{t('app.publish.calendar.accessChanged')}</p>
        <button type="button" className={button} onClick={()=>{setAccess(null);retry(n=>n+1);}}>{t('app.publish.developer.refresh')}</button></section>;
    if(!access || !access.client.current())return <p>{t('app.publish.analytics.loadingPlan')}</p>;
    return <CalendarControls today={today} client={access.client} planTier={access.identity.tier} brandRole={access.identity.role}/>;
}

function CalendarControls({today,client,planTier,brandRole}) {
    const {t,locale}=useI18n();
    const [anchor,setAnchor]=useState(today),[view,setView]=useState('month');
    const [status,setStatus]=useState(''),[network,setNetwork]=useState('');
    const pageOwner=useRef(null);
    const [refresh,setRefresh]=useState(0),[result,setResult]=useState(null),[loadError,setLoadError]=useState('');
    const [moreLoading,setMoreLoading]=useState(false),[edit,setEdit]=useState(null),[cancelPost,setCancelPost]=useState(null),[message,setMessage]=useState('');
    const [stalePosts,setStalePosts]=useState(()=>new Set()),[recoveryAlert,setRecoveryAlert]=useState(''),[recoveryKind,setRecoveryKind]=useState('');
    const requestId=useRef(0);
    const displayed=useRef(null), drag=useRef(null);
    const moreController=useRef(null);
    const pendingUnconfirmed=useRef(new Set());
    const refreshButtonRef=useRef(null);
    const focusRefresh=useRef(false);
    const listSocialCalendar=useCallback((args,valid=()=>true,signal)=>{
        const generation=requestId.current;
        return client.list(args,()=>requestId.current===generation && valid(),signal);
    },[client]);
    const range=calendarWindow(anchor,view);
    const queryKey=JSON.stringify([range.from,range.to,status,network,refresh]);
    useEffect(()=>{
        if(planTier!=='publish')return;
        const id=++requestId.current;
        let active=true;
        const loadController=new AbortController();
        moreController.current?.abort();
        moreController.current=null;
        const current=()=>active && id===requestId.current && client.current();
        pageOwner.current=null;
        setResult(null);
        setLoadError('');
        setMoreLoading(false);
        function failed(errorMessage){
            if(!current())return;
            requestId.current++;
            setMessage('');
            setResult({posts:[],next:null,key:queryKey});
            setLoadError(errorMessage);
        }
        listSocialCalendar({from:range.from,to:range.to,status,network},current,loadController.signal).then(data=>{
            if(!current())return;
            const loaded={...data,key:queryKey};
            pageOwner.current={result:loaded,current};
            setResult(loaded);
            setStalePosts(new Set());
            if(pendingUnconfirmed.current.size>0 && loaded.readOnly)return;
            if(pendingUnconfirmed.current.size>0){
                const missing=[...pendingUnconfirmed.current].some(pid=>!loaded.posts.some(row=>row.id===pid));
                if(missing && (status!=='' || network!=='' || !!loaded.next)){
                    setRecoveryAlert(t("app.publish.calendar.filteredUnconfirmed"));
                    setRecoveryKind('filtered');
                }else{
                    pendingUnconfirmed.current=new Set();
                    setRecoveryAlert('');
                    setRecoveryKind('');
                }
            }else{
                setRecoveryAlert('');
                setRecoveryKind('');
            }
        }).catch(err=>{
            if(!current())return;
            const errorMessage=err?.code==='request_timeout'?t("app.publish.calendar.timeout")
                :err?.code==='calendar_busy'?t("app.publish.calendar.busy")
                :t("app.publish.calendar.loadFailed");
            failed(errorMessage);
        });
        return()=>{active=false;loadController.abort();moreController.current?.abort();moreController.current=null;};
    },[queryKey,range.from,range.to,status,network,planTier,t,listSocialCalendar,client]);
    useLayoutEffect(()=>{
        displayed.current={result,queryKey,edit,cancelPost};
        return ()=>{displayed.current=null;};
    },[result,queryKey,edit,cancelPost]);
    useLayoutEffect(()=>{
        drag.current=null;
        setEdit(null);
        setCancelPost(null);
        return ()=>{drag.current=null;};
    },[queryKey]);
    const loading=result?.key!==queryKey;
    useEffect(()=>{
        if(edit || cancelPost || !focusRefresh.current)return;
        refreshButtonRef.current?.focus();
        if(!loading)focusRefresh.current=false;
    },[edit,cancelPost,loading]);
    if(planTier===null)return <p className="text-sm text-vx-fg-muted">{t("app.publish.analytics.loadingPlan")}</p>;
    if(planTier!=='publish')return <section className="rounded-2xl border border-vx-accent/40 bg-vx-accent/[0.06] p-6"><p className="text-sm font-semibold text-vx-accent">{t("publish.plan.colPlan")}</p><h2 className="mt-2 text-2xl font-black">{t("app.publish.calendar.unlock")}</h2><p className="mt-3 text-sm text-vx-fg-body">{t("app.publish.calendar.planIncludes")}</p><Link href="/app/publish/plan" className="mt-5 inline-block rounded-full bg-vx-accent px-5 py-2.5 text-sm font-bold text-vx-accent-ink">{t("app.publish.smartlink.viewPlan")}</Link></section>;
    const posts=loading?[]:result.posts;
    const currentDay=dateKey(new Date());
    const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    const title=view==='week'?`${dayLabel(range.days[0],locale)} – ${dayLabel(range.days[6],locale)}`
        :new Date(`${anchor}T12:00:00`).toLocaleDateString(localeTag(locale),{month:'long',year:'numeric'});
    function triggerRefresh(fromDialog=false){
        setMessage('');
        if(fromDialog)focusRefresh.current=true;
        setRefresh(n=>n+1);
    }
    async function more(){
        const owner=pageOwner.current;
        if(!result?.next || result.key!==queryKey || owner?.result!==result || !owner.current())return;
        const pending={};
        pageOwner.current=pending;
        const controller=new AbortController();
        moreController.current?.abort();
        moreController.current=controller;
        const current=()=>owner.current() && pageOwner.current===pending;
        setMoreLoading(true);
        try{
            const data=await listSocialCalendar({from:range.from,to:range.to,status,network,afterAt:result.next.at,afterId:result.next.id},current,controller.signal);
            if(!current())return;
            const loaded={...data,key:queryKey,posts:[...result.posts,...data.posts]};
            pageOwner.current={result:loaded,current:owner.current};
            setResult(loaded);
            setLoadError(previous=>[t("app.publish.calendar.moreFailed"),t("app.publish.calendar.busy"),t("app.publish.calendar.timeout")].includes(previous)?'':previous);
            if(recoveryKind==='filtered' && pendingUnconfirmed.current.size>0){
                const missing=[...pendingUnconfirmed.current].some(pid=>!loaded.posts.some(row=>row.id===pid));
                if(!missing || (!loaded.next && status==='' && network==='')){
                    pendingUnconfirmed.current=new Set();
                    setRecoveryAlert('');
                    setRecoveryKind('');
                }
            }
        }catch(err){
            if(!current())return;
            pageOwner.current=owner;
            setLoadError(err?.code==='request_timeout'?t("app.publish.calendar.timeout")
                :err?.code==='calendar_busy'?t("app.publish.calendar.busy")
                :t("app.publish.calendar.moreFailed"));
        }finally{
            if(moreController.current===controller)moreController.current=null;
            if(owner.current())setMoreLoading(false);
        }
    }
    function rowPresent(post){
        const active=displayed.current;
        return active?.queryKey===queryKey && active.result?.key===queryKey &&
            active.result.posts.find(row=>row.id===post.id)===post && client.current();
    }
    function eligible(post,mode){
        return rowPresent(post) && !stalePosts.has(post) && client.rowAllowed(post,mode);
    }
    function open(post,mode,value){
        if(!eligible(post,mode))return;
        setMessage('');
        if(mode==='cancel')setCancelPost(post);
        else setEdit({post,mode,value});
    }
    function begin(post){
        if(!eligible(post,'reschedule')){drag.current=null;return false;}
        setMessage('');
        drag.current=post;
        return true;
    }
    function drop(event,day){
        event.preventDefault();
        const post=drag.current;
        drag.current=null;
        if(post && event.dataTransfer.getData('application/x-veyrnox-post')===post.id)
            open(post,'reschedule',droppedSchedule(post,day));
    }
    function requireRefresh(post,kind,alertText){
        setMessage('');
        setStalePosts(previous=>{
            if(previous.has(post))return previous;
            const next=new Set(previous);
            next.add(post);
            return next;
        });
        if(kind==='uncertain')pendingUnconfirmed.current.add(post.id);
        setRecoveryAlert(alertText);
        setRecoveryKind(kind);
    }
    const editing=()=>!!edit && displayed.current?.edit===edit && rowPresent(edit.post);
    const canceling=()=>!!cancelPost && displayed.current?.cancelPost===cancelPost && rowPresent(cancelPost);
    const groups=new Map(range.days.map(day=>[day,posts.filter(p=>dateKey(p.scheduled_at)===day)]));
    const showPageRecovery=!!recoveryAlert && !edit && !cancelPost;
    return <div className="space-y-5">
        <div className="flex flex-wrap gap-2" role="group" data-assistant-target="publish.calendar" aria-label={t("app.publish.calendar.view")}>
            {CALENDAR_VIEWS.map(option=><button key={option.id} type="button" className={`${button} capitalize ${view===option.id?'bg-vx-accent text-vx-accent-ink':''}`} aria-pressed={view===option.id} onClick={()=>{setMessage('');setView(option.id);}}>{t(option.key)}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={button} onClick={()=>{setMessage('');setAnchor(shiftCalendar(anchor,view,-1));}} aria-label={t(view === 'week' ? 'app.publish.calendar.previousWeek' : 'app.publish.calendar.previousMonth')}>{t('app.publish.calendar.previous')}</button>
            <button type="button" data-testid="publish-calendar-today" className={button} onClick={()=>{setMessage('');setAnchor(dateKey(new Date()));}}>{t("app.publish.calendar.today")}</button>
            <button type="button" className={button} onClick={()=>{setMessage('');setAnchor(shiftCalendar(anchor,view,1));}} aria-label={t(view === 'week' ? 'app.publish.calendar.nextWeek' : 'app.publish.calendar.nextMonth')}>{t('app.publish.calendar.next')}</button>
            <h2 className="font-bold" aria-live="polite">{title}</h2>
        </div>
        <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm font-bold">{t("app.publish.developer.status")}<select data-testid="publish-calendar-status" className={`${input} block mt-1`} value={status} onChange={e=>{setMessage('');setStatus(e.target.value);}}><option value="">{t("app.publish.calendar.allStatuses")}</option>{POST_STATUSES.map(s=><option key={s} value={s}>{tOr(t, `app.publish.composer.status.${s}`, s)}</option>)}</select></label>
            <label className="text-sm font-bold">{t("app.publish.calendar.network")}<select className={`${input} block mt-1`} value={network} onChange={e=>{setMessage('');setNetwork(e.target.value);}}><option value="">{t("app.publish.calendar.allNetworks")}</option>{NETWORKS.map(n=><option key={n.key} value={n.key}>{tOr(t, `app.publish.network.${n.key}`, n.label)}</option>)}</select></label>
            <button ref={refreshButtonRef} type="button" className={button} aria-describedby={showPageRecovery?'calendar-recovery-alert':undefined} onClick={()=>triggerRefresh(false)}>{t("app.publish.developer.refresh")}</button>
        </div>
        <p className="text-xs text-vx-fg-muted">{t('app.publish.calendar.timezoneHelp',{timezone})}</p>
        {message&&<p role="status" className="text-sm text-vx-accent">{message}</p>}
        {showPageRecovery&&<p id="calendar-recovery-alert" role="alert" className="text-sm text-vx-danger">{recoveryAlert}</p>}
        {loading?<p role="status" className="text-sm text-vx-fg-muted">{t("app.publish.calendar.loading")}</p>:<>
            {!loadError && (result?.readOnly || !['owner','manager','editor'].includes(brandRole)) && <p role="status" className="text-sm">{t(result?.readOnly ? 'app.publish.calendar.readOnlyNow' : 'app.publish.calendar.readOnlyRole')}</p>}
            {loadError&&<p role="alert" className="text-sm text-vx-danger">{loadError}</p>}
            {!loadError&&posts.length===0&&<p className="text-sm text-vx-fg-muted">{t("app.publish.calendar.empty")}</p>}
            {view==='list'?<div className="space-y-4">{range.days.filter(day=>groups.get(day).length).map(day=><section key={day} aria-label={dayLabel(day,locale)}>
                <h3 className="font-bold mb-2">{dayLabel(day,locale)}</h3><ul className="space-y-2">{groups.get(day).map(post=><li key={post.id}><PostCard post={post} canWrite={!result?.readOnly && ['owner','manager','editor'].includes(brandRole)} needsRefresh={stalePosts.has(post)||client.isRowInvalidated(post)} onBegin={()=>begin(post)} onEnd={()=>{drag.current=null;}} onEdit={()=>open(post,'reschedule',localInput(post.scheduled_at))} onCancel={()=>open(post,'cancel')} onRestore={()=>open(post,'restore',restoreDefault(post))}/></li>)}</ul>
            </section>)}</div>:<div className="relative overflow-x-auto rounded-xl border border-vx-border focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent" tabIndex={0} role="region" aria-label={t('app.publish.calendar.scroll',{view:locale==='en'?view:t(CALENDAR_VIEWS.find(option=>option.id===view).key)})}>
                <table className="w-full min-w-[840px] table-fixed text-sm">
                    <caption className="sr-only">{t('app.publish.calendar.caption',{title})}</caption>
                    <thead><tr>{Array.from({length:7},(_,index)=>index).map(day=><th scope="col" key={day} className="p-3 text-start text-vx-fg-muted">{weekdayLabel(day,locale)}</th>)}</tr></thead>
                    <tbody>{Array.from({length:range.days.length/7},(_,week)=><tr key={week}>{range.days.slice(week*7,week*7+7).map(day=><td key={day} className={`align-top border-t border-e border-vx-border p-2 ${day===currentDay?'bg-vx-accent/10':''}`}
                        onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-veyrnox-post'))e.preventDefault();}} onDrop={e=>drop(e,day)} data-calendar-day={day}>
                        <div className="min-h-28"><h3 className="text-xs font-bold mb-2">{dayLabel(day,locale)}{day===currentDay&&<span className="sr-only">{t("app.publish.calendar.todaySuffix")}</span>}</h3>
                        <ul className="space-y-2">{groups.get(day).map(post=><li key={post.id}><PostCard post={post} canWrite={!result?.readOnly && ['owner','manager','editor'].includes(brandRole)} needsRefresh={stalePosts.has(post)||client.isRowInvalidated(post)} onBegin={()=>begin(post)} onEnd={()=>{drag.current=null;}} onEdit={()=>open(post,'reschedule',localInput(post.scheduled_at))} onCancel={()=>open(post,'cancel')} onRestore={()=>open(post,'restore',restoreDefault(post))}/></li>)}</ul></div>
                    </td>)}</tr>)}</tbody>
                </table>
            </div>}
            {result.next&&<div className="text-sm"><p className="text-vx-fg-muted mb-2">{t(pluralKey(t,locale,'app.publish.calendar.showing',posts.length),{count:locale==='en'?posts.length:posts.length.toLocaleString(localeTag(locale))})}</p><button type="button" className={button} disabled={moreLoading} onClick={more}>{moreLoading?t("cinema.titlePage.loading"):t("app.publish.calendar.loadMore")}</button></div>}
        </>}
        {edit&&posts.includes(edit.post)&&<ScheduleDialog client={client} valid={editing} key={`${edit.mode}:${edit.post.id}:${edit.value}`} {...edit} timezone={timezone} onAttemptStart={()=>setMessage('')} onRequireRefresh={(kind,alertText)=>requireRefresh(edit.post,kind,alertText)} onClose={(inRecovery)=>{if(editing()){if(inRecovery)focusRefresh.current=true;setEdit(null);}}} onRefresh={()=>{if(editing()){setEdit(null);triggerRefresh(true);}}} onSaved={()=>{if(editing()){setEdit(null);setMessage(edit.mode==='restore'?t("app.publish.calendar.restored"):t("app.publish.calendar.rescheduled"));setRefresh(n=>n+1);}}}/>}
        {cancelPost&&posts.includes(cancelPost)&&<CancelDialog client={client} valid={canceling} post={cancelPost} onAttemptStart={()=>setMessage('')} onRequireRefresh={(kind,alertText)=>requireRefresh(cancelPost,kind,alertText)} onClose={(inRecovery)=>{if(canceling()){if(inRecovery)focusRefresh.current=true;setCancelPost(null);}}} onRefresh={()=>{if(canceling()){setCancelPost(null);triggerRefresh(true);}}} onSaved={()=>{if(canceling()){setCancelPost(null);setMessage(t("app.publish.calendar.canceled"));setRefresh(n=>n+1);}}}/>}
    </div>;
}

function PostCard({post,onBegin,onEnd,canWrite,needsRefresh,onEdit,onCancel,onRestore}) {
  const { t, locale } = useI18n();
    const canReschedule=!needsRefresh&&canWrite&&post.can_reschedule===true;
    const canCancel=!needsRefresh&&canWrite&&post.can_cancel===true;
    const canRestore=!needsRefresh&&canWrite&&post.can_restore===true;
    return <article className="rounded-lg border border-vx-border bg-vx-panel p-2 space-y-2 wrap-break-word" draggable={canReschedule}
        onDragEnd={onEnd} onDragStart={e=>{if(!canReschedule||!onBegin()){e.preventDefault();return;}e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-veyrnox-post',post.id);}} data-calendar-post={post.id}>
        <p className="text-xs font-bold"><time dateTime={post.scheduled_at}>{timeLabel(post.scheduled_at,locale)}</time> · {tOr(t, `app.publish.composer.status.${post.status}`, post.status)}</p>
        <p className="text-sm line-clamp-3">{post.global_text||t("app.publish.calendar.mediaPost")}</p>
        <ul className="text-xs text-vx-fg-muted space-y-1">{(post.targets||[]).map(target=><li key={target.id} className="flex flex-wrap items-center gap-1"><NetworkLogo network={target.network} className="h-3.5 w-3.5" />{tOr(t, `app.publish.network.${target.network}`, networkLabel(target.network))}: {target.publish_status==='delivered'?t('app.publish.calendar.delivered'):target.publish_status==='submitted'?t("app.publish.composer.status.submitted"):tOr(t, `app.publish.composer.status.${target.publish_status}`, target.publish_status)}
            {target.publish_status==='published'&&/^https:\/\//.test(target.platform_post_url||'')&&<> · <a href={target.platform_post_url} target="_blank" rel="noreferrer" className="underline">{t("app.publish.calendar.viewPost")}</a></>}
        </li>)}</ul>
        {needsRefresh?<p className="text-xs font-medium text-vx-danger">{t("app.publish.calendar.refreshRequired")}</p>
            :canReschedule||canCancel?<div className="flex flex-wrap gap-3">{canReschedule&&<button type="button" className="text-xs font-bold text-vx-accent underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent" onClick={onEdit}>{t("app.publish.calendar.reschedule")}<span className="sr-only"> {post.global_text||t("app.publish.calendar.mediaPostLower")}</span></button>}{canCancel&&<button type="button" className="text-xs font-bold text-vx-danger underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent" onClick={onCancel}>{t("app.publish.calendar.cancelPost")}<span className="sr-only"> {post.global_text||t("app.publish.calendar.mediaPostLower")}</span></button>}</div>
            :canRestore?<button type="button" className="text-xs font-bold text-vx-accent underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent" onClick={onRestore}>{t("app.publish.calendar.restorePost")}<span className="sr-only"> {post.global_text||t("app.publish.calendar.mediaPostLower")}</span></button>
                :<p className="text-xs text-vx-fg-muted">{canWrite?t("app.publish.calendar.locked"):t("app.publish.calendar.readOnly")}</p>}
    </article>;
}

function ScheduleDialog({client,valid,mode,post,value,timezone,onAttemptStart,onRequireRefresh,onClose,onRefresh,onSaved}) {
  const { t, locale } = useI18n();
    const [when,setWhen]=useState(value),[busy,setBusy]=useState(false),[error,setError]=useState(''),[needsRefresh,setNeedsRefresh]=useState(false);
    const inputRef=useRef(null), refreshRef=useRef(null), restoreFocusRef=useRef(true);
    const proposed=localSchedule(when);
    const submitted=useRef(false);
    const alertId='schedule-dialog-alert';
    useEffect(()=>{
        restoreFocusRef.current=!needsRefresh;
        if(needsRefresh)refreshRef.current?.focus();
    },[needsRefresh]);
    async function save(e){
        e.preventDefault();if(submitted.current||needsRefresh||!valid())return;setError('');
        const iso=localSchedule(when);
        if(!iso||Date.parse(iso)<=Date.now()+60000){setError(t("app.publish.calendar.invalidTime"));return;}
        submitted.current=true;
        onAttemptStart();
        setBusy(true);
        try{await client.write(post,mode,iso,valid);if(valid())onSaved();}
        catch(err){
            if(!valid())return;
            const kind=classifyCalendarWriteError(err);
            const alertText=kind==='conflict'?t("app.publish.calendar.changedForm")
                :kind==='busy'?t("app.publish.calendar.busy")
                :kind==='uncertain'?t("app.publish.calendar.uncertainOutcome")
                :kind==='rate_limited'?t("app.publish.calendar.tooManyChanges")
                :t(mode==='restore'?'app.publish.calendar.restoreFailed':'app.publish.calendar.rescheduleFailed');
            if(kind==='conflict'||kind==='busy'||kind==='uncertain'){
                restoreFocusRef.current=false;
                setNeedsRefresh(true);
                onRequireRefresh(kind,alertText);
            }
            setError(alertText);
        }
        finally{if(valid()){submitted.current=false;setBusy(false);}}
    }
    const restoring=mode==='restore';
    const dismiss=()=>onClose(needsRefresh);
    return <Modal onCancel={()=>{if(!busy)dismiss();}} initialFocusRef={needsRefresh?refreshRef:inputRef} restoreFocusRef={restoreFocusRef} className="items-center justify-center p-4" aria-labelledby="schedule-title">
        <form onSubmit={save} className="w-full max-w-lg rounded-2xl border border-vx-border bg-vx-base p-5 space-y-4">
            <h2 id="schedule-title" className="font-bold text-lg">{restoring?t("app.publish.calendar.restorePost"):t("app.publish.calendar.reschedulePost")}</h2>
            <p className="text-sm wrap-break-word line-clamp-3">{post.global_text||t("app.publish.calendar.mediaPost")}</p>
            <p className="text-xs text-vx-fg-muted">{restoring?t("app.publish.calendar.canceledSchedule"):t("app.publish.calendar.current")}: {new Date(post.scheduled_at).toLocaleString(localeTag(locale))} · {timezone}{t("app.publish.calendar.targetsMove")}</p>
            <label className="block text-sm font-bold">{t("app.publish.calendar.newDate")}<input ref={inputRef} type="datetime-local" required className={`${input} mt-2 block w-full`} value={when} disabled={busy||needsRefresh} onChange={e=>setWhen(e.target.value)}/></label>
            {proposed&&<p className="text-xs text-vx-fg-muted">{t('app.publish.calendar.utcTime',{time:proposed})}</p>}
            {error&&<p id={alertId} role="alert" className="text-sm text-vx-danger">{error}</p>}
            <div className="flex flex-wrap gap-3">{needsRefresh?<button ref={refreshRef} type="button" className={`${button} bg-vx-accent text-vx-accent-ink`} disabled={busy} aria-describedby={error?alertId:undefined} onClick={()=>{restoreFocusRef.current=false;onRefresh();}}>{t("app.publish.developer.refresh")}</button>:<button type="submit" className={`${button} bg-vx-accent text-vx-accent-ink`} disabled={busy} aria-describedby={error?alertId:undefined}>{busy?t("social.saving"):restoring?t("app.publish.calendar.restorePost"):t("app.publish.calendar.confirmTime")}</button>}<button type="button" className={button} disabled={busy} onClick={dismiss}>{t("authGate.close")}</button></div>
        </form>
    </Modal>;
}

function CancelDialog({client,valid,post,onAttemptStart,onRequireRefresh,onClose,onRefresh,onSaved}) {
  const { t } = useI18n();
    const [busy,setBusy]=useState(false),[error,setError]=useState(''),[needsRefresh,setNeedsRefresh]=useState(false);
    const confirmRef=useRef(null), refreshRef=useRef(null), restoreFocusRef=useRef(true);
    const submitted=useRef(false);
    const alertId='cancel-dialog-alert';
    useEffect(()=>{
        restoreFocusRef.current=!needsRefresh;
        if(needsRefresh)refreshRef.current?.focus();
    },[needsRefresh]);
    async function cancel(){
        if(submitted.current||needsRefresh||!valid())return;
        submitted.current=true;
        onAttemptStart();
        setBusy(true);setError('');
        try{await client.write(post,'cancel',undefined,valid);if(valid())onSaved();}
        catch(err){
            if(!valid())return;
            const kind=classifyCalendarWriteError(err);
            const alertText=kind==='conflict'?t("app.publish.calendar.changedDialog")
                :kind==='busy'?t("app.publish.calendar.busy")
                :kind==='uncertain'?t("app.publish.calendar.uncertainOutcome")
                :kind==='rate_limited'?t("app.publish.calendar.tooManyChanges")
                :t("app.publish.calendar.cancelFailed");
            if(kind==='conflict'||kind==='busy'||kind==='uncertain'){
                restoreFocusRef.current=false;
                setNeedsRefresh(true);
                onRequireRefresh(kind,alertText);
            }
            setError(alertText);
        }finally{if(valid()){submitted.current=false;setBusy(false);}}}
    const dismiss=()=>onClose(needsRefresh);
    return <Modal onCancel={()=>{if(!busy)dismiss();}} initialFocusRef={needsRefresh?refreshRef:confirmRef} restoreFocusRef={restoreFocusRef} className="items-center justify-center p-4" aria-labelledby="cancel-post-title">
        <section className="w-full max-w-lg rounded-2xl border border-vx-border bg-vx-base p-5 space-y-4">
            <h2 id="cancel-post-title" className="font-bold text-lg">{t("app.publish.calendar.cancelQuestion")}</h2>
            <p className="text-sm wrap-break-word line-clamp-3">{post.global_text||t("app.publish.calendar.mediaPost")}</p>
            <p className="text-xs text-vx-fg-muted">{t("app.publish.calendar.cancelHelp")}</p>
            {error&&<p id={alertId} role="alert" className="text-sm text-vx-danger">{error}</p>}
            <div className="flex flex-wrap gap-3">{needsRefresh?<button ref={refreshRef} type="button" className={`${button} bg-vx-accent text-vx-accent-ink`} disabled={busy} aria-describedby={error?alertId:undefined} onClick={()=>{restoreFocusRef.current=false;onRefresh();}}>{t("app.publish.developer.refresh")}</button>:<button ref={confirmRef} type="button" className={`${button} border-vx-danger text-vx-danger`} disabled={busy} aria-describedby={error?alertId:undefined} onClick={cancel}>{busy?t("app.publish.calendar.canceling"):t("app.publish.calendar.cancelPost")}</button>}{needsRefresh||error?<button type="button" className={button} disabled={busy} onClick={dismiss}>{t("authGate.close")}</button>:<button type="button" className={button} disabled={busy} onClick={dismiss}>{t("app.publish.calendar.keepScheduled")}</button>}</div>
        </section>
    </Modal>;
}

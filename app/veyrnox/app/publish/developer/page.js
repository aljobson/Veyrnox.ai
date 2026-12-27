'use client';
import { tOr } from '../../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../../lib/i18n/locales.mjs';
import { rich } from '../../../../../lib/i18n/rich';
import { useI18n } from '../../../../../components/I18nProvider';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { AppNav } from '../../../_components/NavBar';
import { ConfirmDialog } from '../../../_components/ConfirmDialog';
import { Main } from '../../../_components/Main';
import { getSession, onSessionChange } from '../../../../lib/authClient';
import { createSocialApiKey, createSocialWebhook, listSocialApiKeys, listSocialApiLogs, listSocialWebhooks, revokeSocialApiKey, revokeSocialWebhook } from '../../../../lib/socialDeveloperClient';
import { csvCell } from '../../../../../lib/social/analyticsSummary.js';
import BrandSwitcher from '../BrandSwitcher';
import { BrandName } from '../../../_components/BrandName';

const currentAccount=()=>getSession()?.user?.id||'';
const noAccount=()=>'';
const button='rounded-full border border-vx-border px-4 py-2 text-sm font-bold disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent';
const input='rounded-lg border border-vx-border bg-vx-panel px-3 py-2 text-sm';
const scopes=[['accounts:read','app.publish.developer.scope.accounts'],['posts:read','app.publish.developer.scope.posts'],['posts:write','app.publish.developer.scope.write']];
const initial={label:'',expiresInDays:90,scopes:['accounts:read','posts:read']};
const webhookEvents=[['post.published','app.publish.developer.event.published'],['post.delivered','app.publish.developer.event.delivered'],['post.failed','app.publish.developer.event.failed']];
const initialWebhook={label:'',url:'',events:['post.published','post.failed']};

export default function Developer(){
  const { t } = useI18n();
  const account=useSyncExternalStore(onSessionChange,currentAccount,noAccount);
  return <><AppNav/><Main className="mx-auto max-w-[900px] px-4 py-10 sm:px-8">
    <Link href="/app/publish" className="text-sm text-vx-accent underline"><BrandName>Veyrnox.ai Publish</BrandName></Link>
    <h1 data-testid="publish-developer-title" className="mb-4 mt-3 text-3xl font-black">{t("app.publish.developer.title")}</h1>
    {account&&<BrandSwitcher/>}
    {account?<DeveloperPanels key={account}/>:<p className="text-sm">{t("app.publish.developer.signIn")}{' '}<button type="button" className={button} onClick={()=>window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))}>{t("oauth.signIn")}</button></p>}
  </Main></>;
}

const refusalOf=(err)=>err?.status===402?'plan':['brand_role_forbidden','forbidden'].includes(err?.body?.error)?'role':'';

function DeveloperPanels(){
  const { t } = useI18n();
  const [refusal,setRefusal]=useState('');
  if(refusal==='plan')return <p role="alert" className="text-sm">{t("app.publish.developer.keysPlan")} <Link href="/app/publish/plan" className="font-bold text-vx-accent underline">{t("app.publish.smartlink.viewPlan")}</Link></p>;
  if(refusal==='role')return <p role="status" className="text-sm">{t("app.publish.developer.roleHelp")}</p>;
  return <div className="space-y-10"><ApiKeys onRefused={setRefusal}/><ApiLogs onRefused={setRefusal}/><Webhooks onRefused={setRefusal}/></div>;
}

function ApiLogs({onRefused}){
  const { t, locale } = useI18n();
  const [logs,setLogs]=useState(null),[filters,setFilters]=useState({status:'',route:'',q:''}),[query,setQuery]=useState(''),[live,setLive]=useState(false),[error,setError]=useState('');
  const load=useCallback(async()=>{setError('');try{const result=await listSocialApiLogs(filters);setLogs(result.logs||[]);}catch(err){if(err?.code==='customer_api_not_open'){setLogs(false);return;}setLogs([]);if(refusalOf(err))onRefused(refusalOf(err));else setError(t("app.publish.developer.logsFailed"));}},[filters,t,onRefused]);
  useEffect(()=>{void Promise.resolve().then(load);if(!live)return;const timer=setInterval(()=>void load(),10000);return()=>clearInterval(timer);},[load,live]);
  function search(event){event.preventDefault();setFilters((value)=>({...value,q:query.trim()}));}
  function exportCsv(){const rows=[[t('app.publish.developer.time'),t('app.publish.developer.apiKey'),t('app.publish.developer.method'),t('app.publish.developer.route'),t('app.publish.developer.status'),t('app.publish.developer.error')],...(logs||[]).map((log)=>[log.requested_at,log.api_key_label,log.method,log.route,log.response_status||t('social.status.pending'),log.error_code||''])];const blob=new Blob([rows.map((row)=>row.map(csvCell).join(',')).join('\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`veyrnox-api-logs-${new Date().toISOString().slice(0,10)}.csv`;link.click();URL.revokeObjectURL(url);}
  if(logs===null)return <p className="text-sm text-vx-fg-muted">{t("app.publish.developer.loadingLogs")}</p>;
  if(logs===false)return null;
  return <section className="space-y-4 border-t border-vx-border pt-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-2xl font-black">{t("app.publish.developer.logs")}</h2></div><div className="flex gap-2"><button type="button" className={button} onClick={()=>void load()}>{t("app.publish.developer.refresh")}</button><button type="button" className={button} disabled={!logs.length} onClick={exportCsv}>{t("app.publish.analytics.exportCsv")}</button></div></div>
    {error&&<p role="alert" className="text-sm text-vx-danger">{error}</p>}
    <form onSubmit={search} className="grid gap-3 rounded-2xl border border-vx-border p-4 sm:grid-cols-[1fr_auto_auto_auto]">
      <label className="text-sm font-bold">{t("ui.search")}<input className={`${input} mt-1 block w-full`} value={query} maxLength={80} data-testid="publish-api-log-query" placeholder={t("app.publish.developer.searchPlaceholder")} onChange={(event)=>setQuery(event.target.value)}/></label>
      <label className="text-sm font-bold">{t("app.publish.developer.status")}<select className={`${input} mt-1 block w-full`} value={filters.status} onChange={(event)=>setFilters({...filters,status:event.target.value})}><option value="">{t("presets.cat.ALL")}</option><option value="success">{t("app.publish.developer.success")}</option><option value="error">{t("app.publish.developer.errors")}</option><option value="pending">{t("social.status.pending")}</option></select></label>
      <label className="text-sm font-bold">{t("app.publish.developer.route")}<select className={`${input} mt-1 block w-full`} value={filters.route} onChange={(event)=>setFilters({...filters,route:event.target.value})}><option value="">{t("presets.cat.ALL")}</option><option value="/api/publish/v1/accounts">{t("app.publish.analytics.accounts")}</option><option value="/api/publish/v1/posts">{t("app.publish.analytics.posts")}</option></select></label>
      <div className="flex items-end gap-3"><button data-testid="publish-api-log-apply" type="submit" className={`${button} bg-vx-accent text-vx-accent-ink`}>{t("app.publish.developer.apply")}</button><label className="mb-2 flex items-center gap-2 whitespace-nowrap text-sm"><input type="checkbox" checked={live} onChange={(event)=>setLive(event.target.checked)}/>{t("app.publish.developer.live")}</label></div>
    </form>
    <div className="overflow-x-auto rounded-2xl border border-vx-border p-5">{!logs.length?<p className="text-sm text-vx-fg-muted">{t("app.publish.developer.emptyLogs")}</p>:<table className="w-full text-start text-sm"><thead><tr className="border-b border-vx-border"><th className="py-2 pe-4">{t("app.publish.developer.time")}</th><th className="py-2 pe-4">{t("app.publish.developer.apiKey")}</th><th className="py-2 pe-4">{t("app.publish.developer.request")}</th><th className="py-2 pe-4">{t("app.publish.developer.status")}</th><th className="py-2">{t("app.publish.developer.error")}</th></tr></thead><tbody>{logs.map((log)=><tr key={log.id} className="border-b border-vx-border/60"><td className="py-3 pe-4 whitespace-nowrap">{new Date(log.requested_at).toLocaleString(localeTag(locale))}</td><td className="py-3 pe-4">{log.api_key_label}<br/><code className="text-xs text-vx-fg-muted">{log.key_prefix}…</code></td><td className="py-3 pe-4"><code>{log.method} {log.route}</code></td><td className="py-3 pe-4">{log.response_status||t("social.status.pending")}</td><td className="py-3"><code>{log.error_code||'—'}</code></td></tr>)}</tbody></table>}</div>
  </section>;
}

function Webhooks({onRefused}){
  const { t, locale } = useI18n();
  const [data,setData]=useState(null),[form,setForm]=useState(initialWebhook),[created,setCreated]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revokeTarget,setRevokeTarget]=useState(null);
  const load=useCallback(async()=>{setError('');try{setData(await listSocialWebhooks());}catch(err){if(err?.code==='customer_webhooks_not_open'){setData({disabled:true});return;}setData({endpoints:[],deliveries:[]});if(refusalOf(err))onRefused(refusalOf(err));else setError(t("app.publish.developer.webhooksFailed"));}},[t,onRefused]);
  useEffect(()=>{void Promise.resolve().then(load);},[load]);
  async function create(event){event.preventDefault();setBusy(true);setError('');setCreated(null);try{const result=await createSocialWebhook(form);setCreated(result);setForm(initialWebhook);await load();}catch(err){if(refusalOf(err))onRefused(refusalOf(err));else setError(err?.code==='webhook_limit'?t("app.publish.developer.webhookLimit"):err?.code==='invalid_body'?t("app.publish.developer.invalidWebhook"):t("app.publish.developer.createWebhookFailed"));}finally{setBusy(false);}}
  async function revoke(id){setRevokeTarget(null);setBusy(true);setError('');try{await revokeSocialWebhook(id);await load();}catch{setError(t("app.publish.developer.revokeWebhookFailed"));}finally{setBusy(false);}}
  function toggle(value){setForm((current)=>({...current,events:current.events.includes(value)?current.events.filter((item)=>item!==value):[...current.events,value]}));}
  if(data===null)return <p className="text-sm text-vx-fg-muted">{t("app.publish.developer.loadingWebhooks")}</p>;
  if(data.disabled)return null;
  const endpoints=data.endpoints||[],deliveries=data.deliveries||[];
  return <section className="space-y-6 border-t border-vx-border pt-8">
    <div><h2 className="text-2xl font-black">{t("app.publish.developer.webhooks")}</h2><p className="mt-1 text-sm text-vx-fg-muted">{t("app.publish.developer.webhooksIntro")}</p></div>
    {error&&<p role="alert" className="text-sm text-vx-danger">{error}</p>}
    {created&&<div role="status" className="rounded-2xl border border-vx-accent bg-vx-panel p-5"><h3 className="font-black">{t("app.publish.developer.copySecretNow")}</h3><p className="mt-1 text-sm text-vx-fg-muted">{rich(t('app.publish.developer.verifySecret'), { header: <code>{t('app.publish.developer.protocol.signature')}</code> })}</p><code className="mt-3 block overflow-x-auto rounded-lg bg-black/30 p-3 text-sm text-vx-accent">{created.signing_secret}</code><div className="mt-3 flex gap-3"><button type="button" className={`${button} bg-vx-accent text-vx-accent-ink`} onClick={()=>navigator.clipboard.writeText(created.signing_secret)}>{t("app.publish.developer.copySecret")}</button><button type="button" className={button} onClick={()=>setCreated(null)}>{t("app.publish.developer.saved")}</button></div></div>}
    <form onSubmit={create} className="space-y-4 rounded-2xl border border-vx-border p-5"><h3 className="text-lg font-black">{t("app.publish.developer.addEndpoint")}</h3><div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-bold">{t("app.publish.developer.endpointName")}<input required maxLength={80} data-testid="publish-webhook-name" placeholder={t("app.publish.developer.productionEvents")} className={`${input} mt-1 block w-full`} value={form.label} onChange={(event)=>setForm({...form,label:event.target.value})}/></label><label className="text-sm font-bold">{t("app.publish.developer.httpsUrl")}<input required type="url" maxLength={2048} placeholder={t("app.publish.developer.protocol.exampleUrl")} className={`${input} mt-1 block w-full`} value={form.url} onChange={(event)=>setForm({...form,url:event.target.value})}/></label></div>
      <fieldset><legend className="text-sm font-bold">{t("app.publish.developer.events")}</legend><div className="mt-2 grid gap-2 sm:grid-cols-3">{webhookEvents.map(([value,label])=><label key={value} className="flex gap-2 rounded-xl border border-vx-border p-3 text-sm"><input type="checkbox" checked={form.events.includes(value)} onChange={()=>toggle(value)}/><span><strong className="block">{t(label)}</strong><code className="text-xs text-vx-fg-muted">{value}</code></span></label>)}</div></fieldset>
      <button type="submit" className={`${button} bg-vx-accent text-vx-accent-ink`} disabled={busy||form.events.length===0}>{busy?t("app.publish.composer.adding"):t("app.publish.developer.addEndpoint")}</button>
    </form>
    <div className="rounded-2xl border border-vx-border p-5"><h3 className="text-lg font-black">{t("app.publish.developer.endpoints")}</h3>{!endpoints.length?<p className="mt-3 text-sm text-vx-fg-muted">{t("app.publish.developer.emptyEndpoints")}</p>:<ul className="mt-4 space-y-3">{endpoints.map((endpoint)=><li key={endpoint.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-vx-border p-4"><div><h4 className="font-bold">{endpoint.label}</h4><p className="mt-1 break-all text-xs text-vx-fg-muted">{endpoint.url}</p><p className="mt-1 text-xs text-vx-fg-muted">{endpoint.events.join(', ')} · {endpoint.active?t("app.publish.plan.active"):t("social.status.revoked")}</p></div>{endpoint.active&&<button type="button" className={`${button} text-vx-danger`} disabled={busy} onClick={()=>setRevokeTarget(endpoint)}>{t("app.publish.developer.revoke")}</button>}</li>)}</ul>}</div>
    <div className="rounded-2xl border border-vx-border p-5"><h3 className="text-lg font-black">{t("app.publish.developer.deliveries")}</h3>{!deliveries.length?<p className="mt-3 text-sm text-vx-fg-muted">{t("app.publish.developer.emptyDeliveries")}</p>:<div className="mt-4 overflow-x-auto"><table className="w-full text-start text-sm"><thead><tr className="border-b border-vx-border"><th className="py-2 pe-4">{t("app.publish.developer.event")}</th><th className="py-2 pe-4">{t("app.publish.developer.endpoint")}</th><th className="py-2 pe-4">{t("app.publish.developer.status")}</th><th className="py-2">{t("app.publish.developer.attempts")}</th></tr></thead><tbody>{deliveries.map((delivery)=><tr key={delivery.id} className="border-b border-vx-border/60"><td className="py-3 pe-4"><code>{delivery.event_type}</code></td><td className="py-3 pe-4">{delivery.endpoint_label}</td><td className="py-3 pe-4">{tOr(t, `app.publish.developer.outcome.${delivery.outcome}`, delivery.outcome)}{delivery.last_status?t('app.publish.developer.protocol.http', { status: delivery.last_status }):''}{delivery.last_error?` · ${delivery.last_error}`:''}</td><td className="py-3">{locale === 'en' ? delivery.attempts : Number(delivery.attempts).toLocaleString(localeTag(locale))}</td></tr>)}</tbody></table></div>}</div>
    {revokeTarget&&<ConfirmDialog title={t('app.publish.developer.revokeTitle', { label: revokeTarget.label })} body={t("app.publish.developer.stopEndpoint")} confirmLabel={t("app.publish.developer.revokeEndpoint")} tone="danger" onCancel={()=>setRevokeTarget(null)} onConfirm={()=>revoke(revokeTarget.id)}/>}
  </section>;
}

function ApiKeys({onRefused}){
  const { t, locale } = useI18n();
  const [keys,setKeys]=useState(null),[form,setForm]=useState(initial),[created,setCreated]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revokeTarget,setRevokeTarget]=useState(null);
  const load=useCallback(async()=>{setError('');try{const result=await listSocialApiKeys();setKeys(result.keys||[]);}catch(err){if(err?.code==='customer_api_not_open'){setKeys(false);return;}setKeys([]);if(refusalOf(err))onRefused(refusalOf(err));else setError(t("app.publish.developer.keysFailed"));}},[t,onRefused]);
  useEffect(()=>{void Promise.resolve().then(load);},[load]);
  async function create(event){event.preventDefault();setBusy(true);setError('');setCreated(null);try{const result=await createSocialApiKey(form);setCreated(result);setForm(initial);await load();}catch(err){if(refusalOf(err))onRefused(refusalOf(err));else setError(err?.code==='api_key_limit'?t("app.publish.developer.keyLimit"):t("app.publish.developer.createKeyFailed"));}finally{setBusy(false);}}
  async function revoke(id){setRevokeTarget(null);setBusy(true);setError('');try{await revokeSocialApiKey(id);await load();}catch{setError(t("app.publish.developer.revokeKeyFailed"));}finally{setBusy(false);}}
  function toggle(scope){setForm((value)=>({...value,scopes:value.scopes.includes(scope)?value.scopes.filter((item)=>item!==scope):[...value.scopes,scope]}));}
  if(keys===null)return <p className="text-sm text-vx-fg-muted">{t("app.publish.developer.loadingKeys")}</p>;
  if(keys===false)return null;
  return <div className="space-y-6">
    {error&&<p role="alert" className="text-sm text-vx-danger">{error}</p>}
    {created&&<section role="status" className="rounded-2xl border border-vx-accent bg-vx-panel p-5"><h2 className="font-black">{t("app.publish.developer.copyKeyNow")}</h2><p className="mt-1 text-sm text-vx-fg-muted">{t("app.publish.developer.once")}</p><code className="mt-3 block overflow-x-auto rounded-lg bg-black/30 p-3 text-sm text-vx-accent">{created.api_key}</code><div className="mt-3 flex gap-3"><button type="button" className={`${button} bg-vx-accent text-vx-accent-ink`} onClick={()=>navigator.clipboard.writeText(created.api_key)}>{t("app.publish.developer.copyKey")}</button><button type="button" className={button} onClick={()=>setCreated(null)}>{t("app.publish.developer.saved")}</button></div></section>}
    <form data-testid="publish-api-key-form" onSubmit={create} className="space-y-4 rounded-2xl border border-vx-border p-5"><h2 className="text-lg font-black">{t("app.publish.developer.createApiKey")}</h2>
      <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-bold">{t("app.publish.developer.keyName")}<input required maxLength={80} data-testid="publish-api-key-name" placeholder={t("app.publish.developer.productionAutomation")} className={`${input} mt-1 block w-full`} value={form.label} onChange={(event)=>setForm({...form,label:event.target.value})}/></label><label className="text-sm font-bold">{t("app.publish.developer.expires")}<select className={`${input} mt-1 block w-full`} value={form.expiresInDays} onChange={(event)=>setForm({...form,expiresInDays:Number(event.target.value)})}><option value={30}>{t("app.publish.analytics.period30")}</option><option value={90}>{t("app.publish.analytics.period90")}</option><option value={365}>{t("app.publish.developer.year")}</option></select></label></div>
      <fieldset><legend className="text-sm font-bold">{t("app.publish.developer.permissions")}</legend><div className="mt-2 grid gap-2 sm:grid-cols-3">{scopes.map(([scope,label])=><label key={scope} className="flex gap-2 rounded-xl border border-vx-border p-3 text-sm"><input type="checkbox" checked={form.scopes.includes(scope)} onChange={()=>toggle(scope)}/><span><strong className="block">{t(label)}</strong><code className="text-xs text-vx-fg-muted">{scope}</code></span></label>)}</div></fieldset>
      <button type="submit" className={`${button} bg-vx-accent text-vx-accent-ink`} disabled={busy||form.scopes.length===0}>{busy?t("app.publish.developer.creating"):t("app.publish.developer.createKey")}</button>
    </form>
    <section className="rounded-2xl border border-vx-border p-5"><h2 className="text-lg font-black">{t("app.publish.developer.keys")}</h2>{!keys.length?<p className="mt-3 text-sm text-vx-fg-muted">{t("app.publish.developer.emptyKeys")}</p>:<ul className="mt-4 space-y-3">{keys.map((key)=>{const inactive=key.revoked_at||new Date(key.expires_at)<=new Date();return <li key={key.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-vx-border p-4"><div><h3 className="font-bold">{key.label}</h3><p className="mt-1 text-xs text-vx-fg-muted"><code>{key.key_prefix}…</code> · {key.scopes.join(', ')}</p><p className="mt-1 text-xs text-vx-fg-muted">{inactive?t("app.publish.developer.inactive"):t('app.publish.developer.expiresAt', { date: new Date(key.expires_at).toLocaleDateString(localeTag(locale)) })} · {key.last_used_at?t('app.publish.developer.lastUsed', { date: new Date(key.last_used_at).toLocaleString(localeTag(locale)) }):t("app.publish.developer.neverUsed")}</p></div>{!inactive&&<button type="button" className={`${button} text-vx-danger`} disabled={busy} onClick={()=>setRevokeTarget(key)}>{t("app.publish.developer.revoke")}</button>}</li>;})}</ul>}</section>
    <section className="rounded-2xl border border-vx-border p-5"><h2 className="text-lg font-black">{t("app.publish.developer.endpoints")}</h2><p className="mt-2 text-sm text-vx-fg-muted">{rich(t('app.publish.developer.endpointHelp'), { authorization: <code>{t('app.publish.developer.protocol.authorization')}</code>, accounts: <code>{t('app.publish.developer.protocol.accounts')}</code>, posts: <code>{t('app.publish.developer.protocol.posts')}</code> })}</p></section>
    {revokeTarget&&<ConfirmDialog title={t('app.publish.developer.revokeTitle', { label: revokeTarget.label })} body={t("app.publish.developer.stopKey")} confirmLabel={t("app.publish.developer.revokeKey")} tone="danger" onCancel={()=>setRevokeTarget(null)} onConfirm={()=>revoke(revokeTarget.id)}/>}
  </div>;
}

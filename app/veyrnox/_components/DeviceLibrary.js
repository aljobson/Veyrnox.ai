'use client';
import { helperCopy } from '../../../lib/i18n/helperCopy.mjs';
import { Icon } from './Icon';
import { ShelfIcon } from './ShelfIcon';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { useI18n } from '../../../components/I18nProvider';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {getStoredUserId,onSessionChange} from '../../lib/authClient.js';
import {listDeviceLibrary,saveDeviceLibrary} from '../_lib/deviceLibrary.mjs';
import {checkLocalFile,checkProbe,probeMedia} from '../_lib/editorMedia.mjs';
const guest=()=> 'guest',actorNow=()=>getStoredUserId() || 'guest';
const ACCEPT='video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/mp4,image/png,image/jpeg,image/webp';
const CHANGED='veyrnox:device-library-changed';
/** Saves chosen files to this account's Device Library; returns the first error, if any. */
async function saveFiles(actor,files,current){let failure='';
    for(const file of files){try{const problem=checkLocalFile(file).error;if(problem)throw new Error(problem);const probe=await probeMedia(file),bad=checkProbe(probe);if(bad)throw new Error(bad);await saveDeviceLibrary(actor,file,probe,{isCurrent:current});}catch(e){failure||=e.message;}}
    window.dispatchEvent(new Event(CHANGED));return failure;
}
/** The Library header's Upload button: same storage as the section below, then shows it. */
export function DeviceUploadButton({onUploaded}) {
    const { t, locale } = useI18n();
    const [busy,setBusy]=useState(false),[error,setError]=useState('');
    async function add(event){const files=[...event.target.files];event.target.value='';if(!files.length)return;setBusy(true);setError('');
        const actor=actorNow(),failure=await saveFiles(actor,files,()=>actor===actorNow());setBusy(false);setError(failure);onUploaded?.();
    }
    return <div className="flex flex-col items-start gap-1">
        <label data-testid="library-upload" className="vx-press inline-flex min-h-11 cursor-pointer items-center rounded-full bg-vx-fg px-4 text-sm font-bold text-vx-base focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-vx-accent"><Icon name="paperclip" size={16} className="me-1.5 inline align-[-2px]" />{busy?t("app.library.device.saving"):t("app.library.upload")}<input aria-label={t("app.library.uploadLabel")} className="sr-only" type="file" multiple accept={ACCEPT} disabled={busy} onChange={add}/></label>
        {error && <p role="alert" className="text-xs text-vx-danger">{helperCopy(t, locale, error)}</p>}
    </div>;
}
export function DeviceLibrary({visible=true,kind='all'}) {
    const actor=useSyncExternalStore(onSessionChange,actorNow,guest);
    return visible?<DeviceFiles key={actor} actor={actor} kind={kind}/>:null;
}
function DeviceFiles({actor,kind}) {
  const { t, locale } = useI18n();
    const [rows,setRows]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
    const alive=useRef(true);useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
    const current=()=>alive.current && actor===actorNow();
    useEffect(()=>{let active=true;listDeviceLibrary(actor).then(items=>active && setRows(items)).catch(e=>active && setError(e.message));return()=>{active=false;};},[actor,revision]);
    useEffect(()=>{const changed=()=>setRevision(n=>n+1);window.addEventListener(CHANGED,changed);return()=>window.removeEventListener(CHANGED,changed);},[]);
    async function add(event){const files=[...event.target.files];event.target.value='';setBusy(true);setError('');
        const failure=await saveFiles(actor,files,current);if(current()){setError(failure);setBusy(false);}
    }
    const shown=rows.filter(row=>kind==='all' || row.kind===kind);
    return <section id="device-library" aria-label={t("app.library.device.title")} className="scroll-mt-24 mx-auto max-w-[1400px] space-y-3 px-4 py-6 pb-16 sm:px-8"><h2 className="text-xl font-semibold">{t("app.library.device.onDevice")}</h2><p className="max-w-3xl text-sm text-vx-fg-muted">{t("app.library.device.help")}</p>
        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-vx-border px-4 text-sm font-semibold hover:border-vx-fg-muted focus-within:outline-2 focus-within:outline-vx-accent"><Icon name="paperclip" size={16} className="me-1.5 inline align-[-2px]" />{t("app.library.device.add")}<input aria-label={t("app.library.device.addLabel")} className="sr-only" type="file" multiple accept={ACCEPT} disabled={busy} onChange={add}/></label>
        {busy && <p role="status">{t("app.library.device.saving")}</p>}{error && <p role="alert">{helperCopy(t, locale, error)}</p>}
        {shown.length?<ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 xl:gap-4">{shown.map(row=><li key={row.id} className="flex items-start gap-3 rounded-2xl border border-vx-border bg-vx-panel p-3"><ShelfIcon name={row.kind} size={40} /><div className="min-w-0"><p className="line-clamp-2 break-words text-sm font-semibold">{row.label}</p><p className="text-xs text-vx-fg-muted">{tOr(t,`app.editor.media.kind.${row.kind}`,row.kind)} · {t('app.library.device.size',{size:locale === 'en' ? (row.size/1048576).toFixed(2) : new Intl.NumberFormat(localeTag(locale),{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2}).format(row.size/1048576)})}</p><a aria-label={t("app.library.device.editLabel",{name:row.label})} className="inline-flex min-h-11 items-center text-sm font-semibold text-vx-accent hover:underline" href={`/app/editor?device=${encodeURIComponent(row.id)}`}>{t("app.library.device.edit")}</a>{row.kind==='audio' && <a className="ms-4 inline-flex min-h-11 items-center text-sm font-semibold text-vx-accent hover:underline" href="/app/music/beats/new">{t("app.library.device.music")}</a>}</div></li>)}</ul>:<p className="text-sm text-vx-fg-muted">{t("app.library.device.empty")}</p>}
    </section>;
}

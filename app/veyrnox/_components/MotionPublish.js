'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { listSocialAccounts } from '../../lib/socialConnectClient.js';
import { uploadSocialFile } from '../../lib/socialUploadsClient.js';
import { assertSocialBrandSnapshot, getSocialBrandSnapshot } from '../../lib/socialBrandSelection.js';
import { gatewayFetch } from '../_lib/gateway.js';
import { checkSocialUpload } from '../../../lib/social/uploadPolicy.js';

export function MotionPublish({ movie, name, locked, say }) {
  const router = useRouter();
  const [rights,setRights] = useState(false);
  const [status,setPhase] = useState('');
  const [upload,setUpload] = useState(null);
  const request = useRef(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const allowed = checkSocialUpload(movie.type,movie.size).ok;
  const busy = status === 'busy';
  async function send() {
    if (!rights || !allowed || request.current || locked) return;
    const controller=new AbortController();
    const snapshot=getSocialBrandSnapshot();
    request.current=controller;
    setPhase('busy');
    try {
      const accounts=await listSocialAccounts();
      assertSocialBrandSnapshot(snapshot);
      if (!accounts.uploadsEnabled) {setPhase('disabled');return;}
      if (controller.signal.aborted) return;
      const file=new File([movie],'veyrnox-'+name+'.mp4',{type:movie.type});
      const result=await uploadSocialFile(file,{signal:controller.signal,
        call:(path,init)=>gatewayFetch(path,init,false,snapshot)});
      assertSocialBrandSnapshot(snapshot);
      if (!result?.id) throw Error('missing');
      setUpload({id:result.id,snapshot});
      setPhase('');
    } catch {setPhase('error');}
    finally { request.current=null; }
  }
  function open() {
    try {
      assertSocialBrandSnapshot(upload.snapshot);
      router.push('/app/publish?upload='+encodeURIComponent(upload.id));
    } catch { setPhase('error'); setUpload(null); }
  }
  return <div className="mt-3 space-y-2 rounded-xl border border-vx-border p-3 text-sm">
    <strong>{say('publishTitle')}</strong>
    {!allowed ? <p>{say('uploadType')}</p> :
      upload ? <button type="button" className="block min-h-11 text-vx-accent" onClick={open}>{say('compose')}</button> :
        <>
          <label className="block"><input type="checkbox" checked={rights} disabled={busy} onChange={e=>setRights(e.target.checked)} /> {say('publishRights')}</label>
          <button className="min-h-11 text-vx-accent disabled:opacity-50" type="button" disabled={locked||busy||!rights} onClick={send}>
            {busy?say('uploading'):say('send')}
          </button>
          {status==='disabled' && <p role="alert">{say('disabled')}</p>}
          {status==='error' && <p role="alert">{say('sendError')}</p>}
        </>}
    <p className="text-xs">{say('publishInfo')}</p>
  </div>;
}

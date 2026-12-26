'use client';
import { useEffect, useRef, useState } from 'react';
import { useAssetUrl } from '../_lib/useAssetUrl';
import { button, field } from './motionControls';
import WorkflowFinisher from './WorkflowFinisher';

const formats = { 'video/mp4':'mp4', 'video/webm':'webm', 'video/quicktime':'mov' };

async function fetchClip(url, signal) {
  if (new URL(url).protocol !== 'https:') throw Error('invalid');
  const response = await fetch(url, { credentials:'omit', referrerPolicy:'no-referrer', signal });
  const type = response.headers.get('content-type')?.split(';')[0].toLowerCase();
  const max = 100 * 1024 * 1024;
  if (!response.ok || !response.body || !Object.hasOwn(formats,type) || Number(response.headers.get('content-length')) > max) {
    await response.body?.cancel();
    throw Error('invalid');
  }
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw Error('invalid');
    }
    chunks.push(value);
  }
  if (!size) throw Error('invalid');
  return new File(chunks, 'Veyrnox.ai.'+formats[type], { type });
}

// The user chooses which completed output to fetch. Never send local inputs to another service.
function ImportClip({ job, say, draft }) {
  const asset = useAssetUrl(job.job_id, job.asset_url);
  const [file,setFile] = useState(null);
  const [loading,setLoading] = useState(false);
  const [failed,setFailed] = useState(false);
  const controller = useRef(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const [mode,setMode] = useState(draft?.mode || 'video');
  async function load() {
    if (controller.current || !asset.url) return;
    const request = new AbortController();
    controller.current = request;
    const timeout = setTimeout(()=>request.abort(),60000);
    setFailed(false);
    setLoading(true);
    try {
      const clip = await fetchClip(asset.url,request.signal);
      request.signal.throwIfAborted();
      setFile(clip);
      asset.onLoad();
    } catch {
      setFailed(true);
      if (!request.signal.aborted) asset.onError();
    } finally {
      clearTimeout(timeout);
      controller.current = null;
      setLoading(false);
    }
  }
  const seed = mode === draft?.mode ? draft.files : {};
  const initial = mode === 'frames' ? { ...seed, middle:file }
    : mode === 'extend' ? { ...seed, next:file } : { ...seed, original:file };
  return <div className="space-y-3">
    {!file ? <>
      <p>{say('loadInfo')}</p>
      <button type="button" className={button} disabled={loading || asset.loading} onClick={load}>
        {say(loading || asset.loading ? 'fetching' : 'loadResult')}
      </button>
      {failed && <p role="alert">{say('loadFailed')}</p>}
    </> : <>
      <label className="block">{say('finishAs')}
        <select className={field} value={mode} onChange={event=>setMode(event.target.value)}>
          {['video','frames','extend','restyle'].map(key=><option key={key} value={key}>{say(key)}</option>)}
        </select>
      </label>
      <WorkflowFinisher key={mode} mode={mode} say={say} initial={initial} target={draft?.target}
        lockEndpoints={mode === 'frames' && draft?.lockEndpoints} />
    </>}
  </div>;
}

export default function FinishGeneratedVideo({ jobs, say, draft }) {
  const [choice,setChoice] = useState('');
  const job = jobs.find(item=>item.job_id === choice) || jobs[0];
  if (!job) return null;
  return <section className="space-y-3 rounded-xl border border-vx-field p-3 text-sm" data-testid="finish-generated">
    <h3 className="text-base font-semibold">{say('resultTitle')}</h3>
    {jobs.length > 1 && <label className="block">{say('chooseOutput')}
      <select className={field} value={job.job_id} onChange={event=>setChoice(event.target.value)}>
        {jobs.map((item,index)=><option key={item.job_id} value={item.job_id}>
          {[say('videoNumber',{number:index+1}),item.model_name?.trim()].filter(Boolean).join(' · ')}
        </option>)}
      </select>
    </label>}
    <ImportClip key={job.job_id} job={job} say={say} draft={draft?.modelId === job.model_id ? draft : null} />
  </section>;
}

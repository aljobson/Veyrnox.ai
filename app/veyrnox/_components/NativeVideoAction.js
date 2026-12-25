'use client';

import { useState } from 'react';
import { Seedance25Actions } from './Seedance25Actions';
import { field } from './motionControls';

// Only mounted for an eligible whole-clip offer. The existing session owns
// authenticated uploads, per-clip quotes, explicit confirmation and retries.
export default function NativeVideoAction({ model, tr }) {
  const [file,setFile] = useState(null);
  return <details className="rounded-xl border border-vx-field p-3" data-testid="native-video">
    <summary className="min-h-11 cursor-pointer py-2 font-bold">{tr('wholeClip')} · {model.name}</summary>
    <p className="mb-3 text-sm text-vx-fg-body">{tr('wholeClipNote')}</p>
    {!file ? <label className="block">{tr('original')}
      <input className={field} type="file" accept="video/mp4" onChange={event=>setFile(event.target.files?.[0] || null)}/>
    </label> : <>
      <p className="break-all text-sm">{file.name}</p>
      <Seedance25Actions models={[model]} file={file}/>
    </>}
  </details>;
}

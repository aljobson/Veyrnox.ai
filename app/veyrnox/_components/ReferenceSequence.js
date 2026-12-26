'use client';

import { useEffect, useRef } from 'react';
import { field, button } from './motionControls';

function Thumbnail({ file }) {
  const ref = useRef(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img ref={ref} alt="" className="size-16 shrink-0 rounded-lg object-contain" />;
}

export function ReferenceSequence({ files, limit, change, read, say, tr }) {
  // Choosing the last photo first can leave a sparse array. Always render every slot.
  const slots = Array.from({ length:Math.max(2,files.length) }, (_,i)=>files[i]);
  function move(index, delta) {
    const next = slots.slice();
    const target = index + delta;
    [next[index], next[target]] = [next[target], next[index]];
    change(next);
  }
  return <fieldset className="min-w-0 space-y-3" data-testid="frame-sequence">
    <legend className="text-sm font-semibold">{tr('sequence')} · {slots.filter(Boolean).length}/{limit}</legend>
    {slots.map((file, index) => {
      const first = index === 0, last = index === slots.length-1;
      const label = first ? say('first') : last ? say('last') : tr('intermediate',{ number:index+1 });
      return <div key={index} className="min-w-0 space-y-1 rounded-xl border border-vx-field p-2">
        <label className="block">{label}
          <input type="file" className={field} accept="image/jpeg,image/png,image/webp"
            onChange={event=>{
              const photo=event.target.files?.[0];
              if (photo) read(photo,index);
              event.target.value='';
            }} />
        </label>
        {file && <div className="flex min-w-0 items-center gap-2"><Thumbnail file={file}/>
          <span className="break-all text-xs">{file.name?.trim() || label}</span></div>}
        {(file || slots.length>2) && <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
          {file && !first && <button className={button} type="button" onClick={()=>move(index,-1)}>{tr('earlier')}</button>}
          {file && !last && <button className={button} type="button" onClick={()=>move(index,1)}>{tr('later')}</button>}
          {slots.length>2 && <button className={button} type="button"
            onClick={()=>change(slots.filter((_,i)=>i!==index))}>{tr('removeFile')}</button>}
        </div>}
      </div>;
    })}
    {slots.length<limit && <button className={button} type="button" onClick={()=>change([...slots.slice(0,-1),null,slots.at(-1)])}>
      {tr('addFrame')}
    </button>}
    {slots.length>limit && <p role="alert">{tr('tooManyFrames')}</p>}
  </fieldset>;
}

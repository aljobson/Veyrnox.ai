'use client';

import { filmTools, personTool } from '../_lib/filmTools.mjs';
import { REPAIR_PRESETS } from '../_lib/filmRepair.mjs';
import { picturePresets } from './FilmPicture';
import { field } from './motionControls';

export function filmPreset(name) {
  const tool=filmTools.includes(name) ? name : 'resize';
  const patch=tool==='subtitles' ? 'band' : tool==='erase' ? 'box' : null;
  const picture=picturePresets.find(item=>item.key===tool)?.values;
  return {tool,picture,repair:patch ? {...REPAIR_PRESETS[patch],on:true} : undefined,
    processHeight:480,rate:60,strength:80,angle:45,colour:tool==='background'?'#15403d':tool==='glow'?'#46d7cc':'#ffe8d1',effect:'none',amount:100};
}

export function FilmControls({options,change,say,motion,onSelect}) {
  const {tool,rate,processHeight,colour,strength,angle}=options;
  return <>
    <label className="block font-semibold">{say('filmTool')}
      <select data-testid="film-tool" className={field} value={tool} onChange={e=>onSelect(e.target.value)}>
        {filmTools.map(key=><option key={key} value={key}>{say('film.'+key)}</option>)}
      </select>
    </label>
    <p className="text-xs text-vx-fg-muted">{say('filmReset')}</p>
    {tool==='animation' && <p>{say('filmAnimation')}</p>}
    {motion && <>
      {tool==='interpolate' ? <>
        <p>{say('filmOptical')}</p>
        <label className="block">{say('filmRate')}
          <select className={field} value={rate} onChange={e=>change('rate',Number(e.target.value))}>
            {[50,60].map(n=><option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </> : <>
        <p>{say(personTool(tool)?'subject.'+tool:tool==='stabilize'?'filmStabilize':'filmFlicker')}</p>
        {personTool(tool) && <label className="flex items-center gap-3">{say(tool==='background'?'filmColour':'filmLight')}
          <input type="color" value={colour} onChange={e=>change('colour',e.target.value)}/>
        </label>}
        {tool==='portrait' && <label className="block">{say('filmAngle')} · {angle}°
          <input type="range" className="block min-h-10 w-full accent-vx-accent" min={-180} max={180}
            value={angle} onChange={e=>change('angle',Number(e.target.value))}/>
        </label>}
        {tool!=='background' && <label className="block">{say('filmStrength')} · {strength}%
          <input type="range" className="block min-h-10 w-full accent-vx-accent" min={1} max={100}
            value={strength} onChange={e=>change('strength',Number(e.target.value))}/>
        </label>}
        <label className="block">{say('filmSize')}
          <select className={field} value={processHeight} onChange={e=>change('processHeight',Number(e.target.value))}>
            {[360,480,720].map(n=><option key={n} value={n}>{n}p</option>)}
          </select>
        </label>
      </>}
    </>}
  </>;
}

'use client';

import { useState } from 'react';
import { checkSettings, reviewDefaults, reviewFields, reviewModels, reviewModes } from '../../../../../lib/seedSettings.mjs';
import { adminControl } from './AdminPanel';

function Choice({ label, value, options, change }) {
    return <label className="grid min-w-0 gap-1">{label}
        <select className={adminControl} value={value} onChange={e => change(e.target.value)}>
            {Object.entries(options).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
    </label>;
}

function Setting({ field, value, change }) {
    const { label, values, min, max } = field;
    if (values) return <Choice label={label} value={value} change={change}
        options={Object.fromEntries(values.map(item => [item, item === '4k' ? '4K' : item]))} />;
    if (typeof field.initial === 'boolean') return <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={value} onChange={e => change(e.target.checked)} />{label}
    </label>;
    return <label className="grid gap-1">{label}{min !== max && ' (' + min + '–' + max + ')'}
        <input type="number" className={adminControl + ' min-w-0'} min={min} max={max} step={1}
            readOnly={min === max} value={value} onChange={e => change(e.target.value === '' ? '' : e.target.valueAsNumber)} />
    </label>;
}

function SettingsDraft({ id, mode }) {
    const [values, setValues] = useState(() => reviewDefaults(id, mode));
    const fields = reviewFields(id, mode, values);
    const issue = checkSettings(id, mode, values);
    function update(key, value) {
        const next = { ...values, [key]: value };
        // Keep incomplete numeric edits visible until corrected.
        const defaults = reviewDefaults(id, mode, next);
        for (const [name, field] of Object.entries(fields)) {
            if (field.min !== undefined && Object.hasOwn(defaults, name)) defaults[name] = next[name];
        }
        setValues(defaults);
    }
    const plan = JSON.stringify({ id, mode, values }, null, 2);
    return <>
        <div className="mt-4 grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(fields).map(([key, field]) => <Setting key={key} field={field}
                value={values[key]} change={value => update(key, value)} />)}
        </div>
        <div className="mt-4 space-y-2" role="status">
            {mode === 'upscale' && <p>Requires a completed 480p draft from this model less than 14 days old.</p>}
            {mode === 'edit' && <p>Uses the source video length.</p>}
            {mode === 'frames' && <p>The first image starts the video. The optional second image ends it.</p>}
            {id === 'seedream-5-pro' && values.background === 'transparent' && <p>The source image must contain an alpha channel.</p>}
            {issue && <p>{issue}</p>}
        </div>
        {!issue && <a className={adminControl + ' mt-4 inline-flex items-center'} download={'veyrnox-' + id + '-' + mode + '.json'}
            href={'data:application/json;charset=utf-8,' + encodeURIComponent(plan)}>Save settings draft</a>}
    </>;
}

export function ModelReview() {
    const [id, setId] = useState('seedance-2.6');
    const [mode, setMode] = useState('text');
    return <details className="my-6 rounded-xl border border-vx-border p-4 text-sm">
        <summary className="cursor-pointer font-medium">Review model settings</summary>
        <p className="my-4">Prepare a local settings draft for validation. These versions still need verified prices and delivery.
            No files are uploaded and no credits are spent.</p>
        <div className="grid gap-4 sm:grid-cols-2">
            <Choice label="Model" value={id} options={reviewModels} change={value => { setId(value); setMode('text'); }} />
            <Choice label="Mode" value={mode} options={reviewModes(id)} change={setMode} />
        </div>
        <SettingsDraft key={id + '/' + mode} id={id} mode={mode} />
    </details>;
}

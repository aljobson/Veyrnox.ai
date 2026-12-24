'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { voiceoverMime } from '../../_lib/editorVoiceover.mjs';
import { encodeAudioBufferAsWav } from '../../_lib/performanceStudio';
import { Button } from '../Button';

const RECORD_LIMIT_SECONDS = 30;
const TICK_MS = 250;
const clock = (seconds) => `0:${String(seconds).padStart(2, '0')}`;

async function toWavFile(blob) {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    return new File([encodeAudioBufferAsWav(decoded)], 'my-voice.wav', { type: 'audio/wav' });
  } finally { await context.close(); }
}

/** Records up to 30 seconds and hands back a WAV file. Nothing leaves the browser here. */
export function OwnVoiceRecorder({ disabled, onRecorded, onError }) {
  const { t } = useI18n();
  const [state, setState] = useState('idle');
  const [elapsed, setElapsed] = useState(0);
  const recorder = useRef(null);
  const stream = useRef(null);
  const timer = useRef(null);
  const mounted = useRef(true);

  function release() {
    clearInterval(timer.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (recorder.current) { recorder.current.onstop = null; if (recorder.current.state === 'recording') recorder.current.stop(); }
      release();
    };
  }, []);

  async function finish(chunks, type) {
    release();
    try {
      const file = await toWavFile(new Blob(chunks, { type }));
      if (mounted.current) onRecorded(file);
    } catch { if (mounted.current) onError(t('app.myVoice.error.mic')); }
    if (mounted.current) setState('idle');
  }

  async function start() {
    onError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { onError(t('app.myVoice.error.mic')); return; }
    setState('starting');
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (!mounted.current) { input.getTracks().forEach((track) => track.stop()); return; }
      stream.current = input;
      const mime = voiceoverMime();
      const active = new MediaRecorder(input, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      recorder.current = active;
      active.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      active.onstop = () => finish(chunks, active.mimeType || mime);
      active.start(TICK_MS);
      const startedAt = Date.now();
      setElapsed(0);
      setState('recording');
      timer.current = setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        setElapsed(Math.min(RECORD_LIMIT_SECONDS, seconds));
        if (seconds >= RECORD_LIMIT_SECONDS) stop();
      }, TICK_MS);
    } catch {
      release();
      if (mounted.current) { setState('idle'); onError(t('app.myVoice.error.mic')); }
    }
  }

  function stop() {
    if (recorder.current?.state !== 'recording') return;
    clearInterval(timer.current);
    setState('stopping');
    recorder.current.stop();
  }

  const recording = state === 'recording';
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant={recording ? 'danger' : 'primary'} disabled={disabled || state === 'starting' || state === 'stopping'} onClick={recording ? stop : start} className="min-h-11">
        {recording ? t('app.myVoice.stop') : t('app.myVoice.record')}
      </Button>
      {recording && <span role="timer" className="font-vx-mono text-sm">{clock(elapsed)} / {clock(RECORD_LIMIT_SECONDS)}</span>}
    </div>
  );
}

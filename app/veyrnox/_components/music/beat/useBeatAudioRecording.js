'use client';
import { assertBeatWritable, beatReadOnly, BEAT_READ_ONLY_MESSAGE, capabilityGeneration, assertBeatGeneration, subscribeBeatWrites } from '../../../_lib/music/beat/beatCompatibility.mjs';
import { BEAT_ACTIONS } from '../../../_lib/music/beat/beatActionLabels.mjs';
import { useI18n } from '../../../../../components/I18nProvider';
import { beatErrorMessage, beatFailure } from '../../../_lib/music/beat/beatErrors.mjs';
import { useEffect, useRef, useState } from 'react';
import { openBeatCapture } from '../../../_lib/music/beat/beatCapture.js';
import { readLatency } from '../../../_lib/music/beat/beatLatency.mjs';
import { assertPunchClear, createAudioRecording, audioRecordingRange, recordingLeadTicks, takeAsset } from '../../../_lib/music/beat/beatAudioRecordingSession.js';
import { commitRecording, recordingCapacity } from '../../../_lib/music/beat/beatTakeOps.mjs';
import { BEAT_TAKE_BYTES, beatTakeBytes, hydrateBeatTakes, documentHasTake, pendingBeatTakes, reconcileBeatTakes, discardBeatTakes } from '../../../_lib/music/beat/beatTakeStore.js';
import { tickSeconds } from '../../../_lib/music/beat/beatAudioSegments.mjs';
export function useBeatAudioRecording(current, edit, announce, audio, stop, playing = false) {
  const { t } = useI18n();
  const lastArm = useRef(null), recoveryFailed = useRef(false), recoveryDocument = useRef(current.current);
  const capture = useRef(null), session = useRef(null), intent = useRef(0), armed = useRef(null), mounted = useRef(true);
  const [state, setState] = useState({ status: 'idle', seconds: 0, pass: 1, error: '' });
  const [armedId, setArmedId] = useState(null), [deviceId, setDeviceId] = useState('default'), [devices, setDevices] = useState([]), [recovery, setRecovery] = useState([]);
  const latestStop = useRef(stop); useEffect(() => { latestStop.current = stop; });
  const stateRef = useRef(state);
  // Session-only settings: nothing here is saved in the beat or the browser.
  const [monitor, setMonitorState] = useState({ on: false, level: 0.8 }), monitorRef = useRef(monitor);
  const [punch, setPunchState] = useState({ on: false, inBar: 1, outBar: 5, preroll: 1 }), punchRef = useRef(punch);
  const applyMonitor = () => capture.current?.setMonitor(monitorRef.current.on ? monitorRef.current.level : 0);
  function setMonitor(patch) { monitorRef.current = { ...monitorRef.current, ...patch }; setMonitorState(monitorRef.current); applyMonitor(); }
  function setPunch(patch) { punchRef.current = { ...punchRef.current, ...patch }; setPunchState(punchRef.current); }
  function show(patch) { stateRef.current = { ...stateRef.current, ...patch }; if (mounted.current) setState(stateRef.current); }
  async function refreshDevices() {
    try { const all = await navigator.mediaDevices?.enumerateDevices(); if (mounted.current) setDevices((all || []).filter(d => d.kind === 'audioinput')); } catch { /* Input remains usable without a device list. */ }
  }
  const pendingError = () => session.current?.error || '';
  const idleStatus = () => capture.current ? 'armed' : 'idle';
  async function arm(trackId, selectedDevice = deviceId) {
    const generation = capabilityGeneration();
    if (trackId) try { assertBeatWritable(current.current); } catch { const message = t(BEAT_READ_ONLY_MESSAGE); show({ error: message }); announce(message); return; }
    if (session.current && !session.current.finishing) await latestStop.current();
    const token = ++intent.current;
    capture.current?.close(); capture.current = null; armed.current = null; setArmedId(null);
    if (!trackId) { show({ status: 'idle', error: pendingError() }); return; }
    lastArm.current = trackId; armed.current = trackId; setArmedId(trackId); show({ status: 'opening', error: pendingError() });
    function disconnected() {
      if (token !== intent.current) return;
      capture.current?.close(); capture.current = null; armed.current = null; setArmedId(null);
      const message = t('app.music.beat.status.s77');
      show({ status: 'error', error: pendingError() || message }); announce(message);
    }
    try {
      const { instance, resumed } = audio(); await resumed;
      assertBeatGeneration(generation); assertBeatWritable(current.current);
      const input = await openBeatCapture(instance.context, selectedDevice, { onEnded: () => {
        if (token !== intent.current) return;
        if (['recording', 'finishing'].includes(stateRef.current.status)) {
          announce(t('app.music.beat.status.s78'));
          void latestStop.current().then(() => disconnected());
        } else disconnected();
      } });
      if (generation !== capabilityGeneration() || beatReadOnly(current.current)) { input.close(); assertBeatGeneration(generation); assertBeatWritable(current.current); }
      if (token !== intent.current || !mounted.current) { input.close(); return; }
      capture.current = input; applyMonitor(); if (input.ended) { disconnected(); return; } show({ status: 'armed', error: pendingError() }); await refreshDevices();
    } catch (e) {
      if (token !== intent.current) return;
      armed.current = null; setArmedId(null); show({ status: 'error', error: beatErrorMessage(e, 'capture', t) }); announce(beatErrorMessage(e, 'capture', t));
    }
  }
  async function refreshRecovery(active = () => mounted.current) {
    try {
      const saved = recoveryDocument.current;
      await reconcileBeatTakes(saved);
      if (active()) { recoveryFailed.current = false; setRecovery(pendingBeatTakes(saved.id)); }
    } catch {
      if (active()) {
        recoveryFailed.current = true;
        const message = t('app.music.beat.status.s79');
        show({ error: message }); announce(message);
      }
    }
  }
  useEffect(() => subscribeBeatWrites(() => {
    if (!beatReadOnly(current.current)) return;
    intent.current++;
    const close = () => { capture.current?.close(); capture.current = null; armed.current = null; setArmedId(null); };
    if (session.current) void latestStop.current().finally(close); else close();
    const message = t(BEAT_READ_ONLY_MESSAGE); show({ error: message }); announce(message);
  }), [current, announce, t]);
  const projectId = current.current?.id;
  useEffect(() => {
    if (!projectId) return;
    let active = true; recoveryDocument.current = current.current;
    void refreshRecovery(() => active);
    return () => { active = false; };
  }, [projectId, current, announce]);
  useEffect(() => {
    mounted.current = true;
    const hide = () => { intent.current++; void latestStop.current(); capture.current?.close(); capture.current = null; armed.current = null; };
    const showPage = () => { if (!capture.current) { setArmedId(null); show({ status: 'idle' }); } };
    window.addEventListener('pageshow', showPage);
    navigator.mediaDevices?.addEventListener('devicechange', refreshDevices);
    window.addEventListener('pagehide', hide);
    return () => { mounted.current = false; hide(); navigator.mediaDevices?.removeEventListener('devicechange', refreshDevices); window.removeEventListener('pagehide', hide); window.removeEventListener('pageshow', showPage); };
  }, [projectId]);
  const trackPresent = !armedId || current.current?.tracks.some(t => t.id === armedId);
  useEffect(() => { if (!trackPresent) { intent.current++; capture.current?.close(); capture.current = null; armed.current = null; queueMicrotask(() => { setArmedId(null); show({ status: 'idle' }); }); } }, [trackPresent]);
  async function prepare(locator) {
    const generation = capabilityGeneration(); assertBeatWritable(current.current);
    if (!capture.current || !armed.current) throw beatFailure('recovery-r15');
    await hydrateBeatTakes();
    assertBeatGeneration(generation); assertBeatWritable(current.current);
    const availableSeconds = (BEAT_TAKE_BYTES - beatTakeBytes()) / (capture.current.context.sampleRate * 4);
    if (availableSeconds < 1) throw beatFailure('recovery-r16');
    const p = punchRef.current;
    const range = audioRecordingRange(current.current, locator, p.on ? { on: true, start: (p.inBar - 1) * 3840, end: p.outBar * 3840, preroll: p.preroll } : null);
    assertPunchClear(current.current.tracks.find(t => t.id === armed.current), range);
    const capacity = recordingCapacity(current.current, armed.current, { start: range.start, length: range.cycle || range.punch ? range.length : 240, single: !range.cycle, preflight: !range.cycle && !range.punch });
    if (!capacity.lanes) throw new Error(capacity.reason);
    return { ...range, maxSeconds: Math.min(600, availableSeconds) };
  }
  function sequence(range, countIn) {
    return { doc: { ...current.current, view: 'song' }, recording: true, startStep: (range.start - recordingLeadTicks(range, countIn)) / 240,
      endStep: (range.start + range.length) / 240, loop: range.cycle ? { start: range.start / 240, end: (range.start + range.length) / 240 } : null, recordStart: range.start };
  }
  function begin(range, contextStart, countIn) {
    assertBeatWritable(current.current);
    // Edits and arming stay available while assets load, so recheck the live document before the status changes.
    assertPunchClear(current.current.tracks?.find(t => t.id === armed.current), range);
    const input = capture.current, latency = readLatency(input.deviceId);
    const rtt = latency ? latency.ms / 1000 : (input.context.outputLatency || 0) + (input.context.baseLatency || 0);
    show({ status: 'recording', seconds: 0, pass: 1, error: '' });
    session.current = createAudioRecording({ doc: current.current, trackId: armed.current, range, capture: input, rtt, contextStart, countIn,
      current: () => current.current, edit, t, announce: message => announce(message === session.current?.error ? beatErrorMessage(null, 'save-take', t) : message), onSettled: () => { session.current = null; },
      onState: patch => show({ ...patch, ...(patch.error ? { error: beatErrorMessage(null, 'save-take', t) } : {}), ...(patch.status === 'armed' ? { status: idleStatus() } : {}) }), stop: () => latestStop.current() });
    return contextStart + tickSeconds(recordingLeadTicks(range, countIn), current.current.tempo.bpm);
  }
  async function recover(discard = false) {
    try {
      if (discard) await discardBeatTakes(recovery.map(r => r.id));
      else {
        const groups = new Map();
        for (const row of recovery) { const key = row.pending.recordingId; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(row); }
        for (const rows of groups.values()) {
          const unsaved = rows.filter(row => !documentHasTake(current.current, row)).sort((a, b) => a.pending.pass - b.pending.pass);
          if (!unsaved.length) continue;
          const { trackId, start, length, cycle } = unsaved[0].pending;
          if (!edit(d => commitRecording(d, { trackId, start, length, single: !cycle, takes: unsaved.map(row => ({ asset: takeAsset(row) })) }), { recordingCommit: true, label: BEAT_ACTIONS.a40 })) throw beatFailure('recovery-r17');
        }
      }
      setRecovery([]);
    } catch (e) { show({ status: 'error', error: beatErrorMessage(e, 'capture', t) }); announce(beatErrorMessage(e, 'capture', t)); }
  }
  return { ...state, error: pendingError() || state.error, displayError: session.current?.error ? beatErrorMessage(null, 'save-take', t) : state.error, calibrationDisabled: playing || ['recording', 'finishing'].includes(state.status), armedId, capture, deviceId, devices, recovery, recover, arm, monitor, setMonitor, punch, setPunch,
    // After a failed or unplugged input the track is disarmed; choosing another input re-arms it (REVIEW-003).
    selectDevice: id => { setDeviceId(id); const target = armedId ?? lastArm.current; return target ? arm(target, id) : undefined; },
    refreshDevices, prepare, sequence, begin, window: window => session.current?.window(window),
    armed: () => armed.current, locked: () => ['recording', 'finishing'].includes(stateRef.current.status),
    finish: () => ['recording', 'finishing'].includes(stateRef.current.status) ? session.current.finish() : Promise.resolve(current.current), retry: async () => {
      if (session.current?.error) return session.current.retry();
      if (recoveryFailed.current) { await refreshRecovery(); if (!recoveryFailed.current) show({ error: '' }); return; }
      if (lastArm.current) return arm(lastArm.current);
    },
    discard: () => session.current?.discard(),
    hasPending: () => !!session.current?.error,
  };
}

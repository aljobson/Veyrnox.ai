// Model timestamps are 30 fps. Keep exact source boundaries when excerpts are joined.
const round = seconds => Math.round(seconds * 1000) / 1000;

// Keep the original offsets when switching from phrases to individual words.
export function wordChoices(groups, chosen, skipFillers) {
  const clips = [], selected = [];
  for (const [index, group] of groups.entries()) {
    for (const word of group.words) {
      const filler = /^(?:um+|uh+|erm+|hmm+)[,.!?]*$/i.test(word.text.trim());
      if (chosen.includes(index) && !(skipFillers && filler)) selected.push(clips.length);
      clips.push({ text:word.text, start:group.start+word.start, len:word.len, words:[{...word,start:0}] });
    }
  }
  return { clips, selected };
}

export function speechEdit(groups, selected, shorten, duration) {
  const cues = [], words = [], spans = [];
  for (const [index, group] of groups.entries()) {
    if (!selected.includes(index)) continue;
    const from = group.start / 30;
    const to = Math.min(duration, (group.start + group.len) / 30);
    const start = shorten ? (spans.at(-1)?.end || 0) : from;
    const end = start + (to - from);
    if (to <= from || end > duration + 0.001) throw Error('range');
    spans.push({ start, end, from });
    cues.push({ start: round(start), end: round(end), text: group.text });
    for (const word of group.words) {
      const stop = Math.min(end, start + (word.start + word.len) / 30);
      const at = start + word.start / 30;
      if (stop > at) words.push({ start: round(at), end: round(stop), text: word.text });
    }
  }
  if (!shorten) spans.splice(0, spans.length, { start: 0, end: duration, from: 0 });
  if (!cues.length || cues.length > 80) throw Error('selection');
  return { cues, words, spans };
}

export function presenterTime(track, time) {
  const span = track?.spans.find(s => time >= s.start && time < s.end);
  return span ? track.offset + span.from + time - span.start : null;
}

// A short rolling amplitude trace follows the same edit list as playback.
// Sample each bar on the output timeline to avoid leaking excluded phrases.
export function amplitudeBars(track,time,count=48) {
  if (!track?.visual || !track.audio) return null;
  const data=track.audio.getChannelData(0);
  const rate=track.audio.sampleRate;
  return Array.from({length:count},(_,index)=>{
    const start=time-(count-index)*.02;
    const span=track.spans.find(item=>item.start<start+.02 && item.end>start);
    if(!span)return 0;
    const lo=Math.ceil((span.from+Math.max(start,span.start)-span.start)*rate);
    const hi=Math.min(data.length,Math.floor((span.from+Math.min(start+.02,span.end)-span.start)*rate));
    let peak=0;
    for(let n=Math.max(0,lo);n<hi;n+=4)peak=Math.max(peak,Math.abs(data[n]));
    return Math.min(1,Math.sqrt(peak*track.volume));
  });
}

// Decode only the requested window. Never send source bytes to an API.
export async function decodeVoice(file, offset, duration, signal) {
  if (!file?.size || file.size > 250000000 || !Number.isFinite(offset) || offset < 0 ||
      !Number.isFinite(duration) || duration <= 0 || duration > 80) throw Error('range');
  const { Input, BlobSource, ALL_FORMATS, AudioBufferSink } = await import('mediabunny');
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    signal.throwIfAborted();
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) throw Error('audio');
    const rate = 48000;
    const ctx = new OfflineAudioContext(1, Math.round(duration * rate), rate);
    let last = 0, bytes = 0;
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(offset, offset + duration)) {
      signal.throwIfAborted();
      bytes += buffer.length * buffer.numberOfChannels * 4;
      if (bytes > 96000000) throw Error('size');
      const at = Math.max(timestamp - offset, 0);
      const skip = Math.max(offset - timestamp, 0);
      if (skip >= buffer.duration || at >= duration) continue;
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(ctx.destination);
      node.start(at, skip);
      last = Math.min(duration, Math.max(last, at + buffer.duration - skip));
    }
    if (!last) throw Error('audio');
    const audio = await ctx.startRendering();
    signal.throwIfAborted();
    return { audio, length: last };
  } finally { input.dispose(); }
}

export async function recognizeVoice(audio, length, options) {
  const [{ recognizeSpeechPCM }, { resampleSpeechPCM }] = await Promise.all([
    import('./editorSpeechRecognition.mjs'), import('./editorSpeechAudio.mjs'),
  ]);
  const pcm = await resampleSpeechPCM([audio.getChannelData(0).subarray(0, Math.round(length * audio.sampleRate))], audio.sampleRate, options);
  return recognizeSpeechPCM(pcm, options);
}

// Use the same Web Audio graph for monitoring and the recording destination.
export function startVoice(track, time, duration, exporting = false) {
  if (!track?.audible) return null;
  const context = new AudioContext();
  try {
    const output = exporting ? context.createMediaStreamDestination() : context.destination;
    const volume = context.createGain();
    volume.gain.value = track.volume;
    if(track.focus){
      const lowCut=context.createBiquadFilter();
      lowCut.type='highpass';
      lowCut.frequency.value=85;
      const compressor=context.createDynamicsCompressor();
      compressor.threshold.value=-22;
      compressor.ratio.value=3;
      volume.connect(lowCut).connect(compressor).connect(output);
    } else volume.connect(output);
    const ready = context.resume();
    let closed = false;
    return {
      ready, stream: output.stream,
      play() {
        const now = context.currentTime;
        for (const span of track.spans) {
          const start = Math.max(time, span.start);
          const length = Math.min(span.end, duration) - start;
          if (length <= 0) continue;
          const source = context.createBufferSource();
          source.buffer = track.audio;
          const fade = context.createGain();
          const at = now + start - time;
          const edge = Math.min(0.008, length / 3);
          fade.gain.setValueAtTime(0, at);
          fade.gain.linearRampToValueAtTime(1, at + edge);
          fade.gain.setValueAtTime(1, at + length - edge);
          fade.gain.linearRampToValueAtTime(0, at + length);
          source.connect(fade).connect(volume);
          source.start(at, span.from + start - span.start, length);
        }
      },
      close() {
        if (closed) return;
        closed = true;
        output.stream?.getTracks().forEach(item => item.stop());
        void context.close();
      },
    };
  } catch (error) { void context.close(); throw error; }
}

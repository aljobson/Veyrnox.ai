import { startVoice } from './motionVoice.mjs';
import { drawMotion } from './motionRenderer.mjs';
import { coreFormats, formats, outputSize, videoSizes } from './motionFormats.mjs';
import { clipRange } from './motionCuts.mjs';
import { shotPrompt } from './motionTemplates.mjs';
import { projectArchive } from './projectArchive.mjs';
import { subtitlesSrt, subtitlesVtt } from './subtitleTranscript.js';
import { motionFrame, pauseMotion, seekMotion } from './motionPlayback.mjs';

export function motionDocuments(project) {
  const timestamp = seconds => [0, Math.floor(seconds / 60), seconds % 60]
    .map(part => String(part).padStart(2, '0')).join(':') + ',000';
  const cues = [];
  const shots = [];
  project.scenes.forEach((scene, index) => {
    const start = index * project.seconds;
    const end = start + project.seconds;
    const text = [scene.title, scene.line].map(value => value.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
    if (text) cues.push([cues.length + 1, timestamp(start) + ' --> ' + timestamp(end), text].join('\n'));
    shots.push((index + 1) + '. ' + start + '–' + end + 's\n' + shotPrompt(project, index));
  });
  return {
    'project.json': JSON.stringify(project, null, 2),
    ...(project.words?.length ? { 'words.json': JSON.stringify({ words: project.words.map(({text,start,end})=>({word:text,start,end})) },null,2) } : {}),
    'shots.txt': shots.join('\n\n'),
    ...(project.cues?.length ? {
      'transcript.srt': subtitlesSrt(project.cues, project.seconds * project.scenes.length),
      'transcript.vtt': subtitlesVtt(project.cues, project.seconds * project.scenes.length),
    } : {}),
    ...(cues.length ? { 'titles.srt': cues.join('\n\n') + '\n' } : {}),
  };
}

export async function scenePack(template, project, pictures, reel) {
  const files = motionDocuments(project);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  for (const [ratio, [width, height]] of Object.entries({ ...coreFormats, [project.ratio]:formats[project.ratio] })) {
    canvas.width = width;
    canvas.height = height;
    for (let i = 0; i < project.scenes.length; i++) {
      const time = (i + 0.45) * project.seconds;
      drawMotion(ctx, template, project, time, await seekMotion(project, pictures, reel, time));
      const frame = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.93));
      if (!frame) throw new Error('frame');
      files[ratio.replace(':', 'x') + '/scene-' + (i + 1) + '.jpg'] = new Uint8Array(await frame.arrayBuffer());
    }
  }
  return new Blob([projectArchive('veyrnox-' + template.id, files)], { type: 'application/zip' });
}

export function downloadMotion(blob, file) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = 'veyrnox-' + file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function motionFormat(withAudio = false) {
  if (!globalThis.MediaRecorder?.isTypeSupported || !globalThis.HTMLCanvasElement?.prototype.captureStream) return null;
  const audioFormats = withAudio ? ['video/mp4;codecs=avc1.42E01F,mp4a.40.2'] : [];
  return [...audioFormats, 'video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4']
    .find(type => MediaRecorder.isTypeSupported(type)) || null;
}

// Record the same full-resolution canvas the creator sees. A hidden tab
// throttles animation frames, so cancel instead of returning a frozen movie.
export async function recordMotion(canvas, template, project, pictures, signal, onTime, reel, draw = drawMotion) {
  const {from,to} = clipRange(project);
  const original=[canvas.width,canvas.height];
  const voice = startVoice(pictures.voice, from, to, true);
  try {
    await Promise.all([voice?.ready, seekMotion(project, pictures, reel, from, signal)]);
    if(project.movieSize) [canvas.width,canvas.height]=outputSize(project.ratio,project.movieSize,videoSizes);
    return await capture(canvas, template, project, pictures, signal, onTime, reel, voice, draw);
  } finally {
    if(project.movieSize) [canvas.width,canvas.height]=original;
    voice?.close();
  }
}

function capture(canvas, template, project, pictures, signal, onTime, reel, voice, draw) {
  return new Promise((resolve, reject) => {
    const mimeType = motionFormat(!!voice);
    if (!mimeType || signal.aborted || document.hidden) return reject(new Error('unsupported'));
    const stream = canvas.captureStream(30);
    if (voice) stream.addTrack(voice.stream.getAudioTracks()[0]);
    const chunks = [];
    const {from,to} = clipRange(project);
    let recorder, frame, finished = false;
    function stop() {
      pauseMotion(pictures, reel);
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', visibility);
      signal.removeEventListener('abort', cancel);
      if (recorder?.state === 'recording') recorder.stop();
      stream.getTracks().forEach(track => track.stop());
    }
    function cancel() {
      finished = false;
      stop();
      reject(new Error('cancelled'));
    }
    function visibility() {
      if (document.hidden) cancel();
    }
    function fail(error) {
      stop();
      reject(error);
    }
    try {
      const ctx = canvas.getContext('2d');
      const videoBitsPerSecond = Math.min(30000000,Math.max(5000000,canvas.width*canvas.height*4));
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond });
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => fail(new Error('encoder'));
      recorder.onstop = () => {
        stop();
        if (!finished || !chunks.length) return reject(new Error('incomplete'));
        resolve(new Blob(chunks, { type: mimeType.split(';')[0] }));
      };
      signal.addEventListener('abort', cancel, { once: true });
      document.addEventListener('visibilitychange', visibility);
      recorder.start();
      voice?.play();
      const start = performance.now();
      function paint(now) {
        try {
          const time = from + Math.max(0, (now - start) / 1000);
          if (time >= to) {
            finished = true;
            stop();
            return;
          }
          draw(ctx, template, project, time, motionFrame(project, pictures, reel, time, true, fail));
          onTime(time);
          frame = requestAnimationFrame(paint);
        } catch (error) { fail(error); }
      }
      paint(start);
    } catch (error) { fail(error); }
  });
}

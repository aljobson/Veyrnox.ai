import { drawSource } from './motionCamera.mjs';
import { storyFrame } from './storyBooks.mjs';
import { paintStory } from './storyIllustration.mjs';
// One drawing path for the card, timeline, PNG and video. All motion is
// parametric. The source photo, when supplied, is cropped at its native ratio.
const TAU = Math.PI * 2;
const clamp = value => Math.max(0, Math.min(1, value));

function sculpture(ctx, layout, variant, phase, color) {
  const angle = phase * TAU;
  const detail = 3 + (variant % 6);
  ctx.rotate((variant - 4) * 0.21);
  ctx.lineWidth = 0.009;
  ctx.lineJoin = 'round';
  const ink = ctx.createLinearGradient(-1, -1, 0.8, 0.8);
  ink.addColorStop(0, color + '44');
  ink.addColorStop(0.36, '#ffffff');
  ink.addColorStop(0.62, color);
  ink.addColorStop(1, color + '55');
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  if (layout === 'grid') {
    const n = detail + 2;
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
      const u = (x + 0.5) / n - 0.5;
      const v = (y + 0.5) / n - 0.5;
      const wave = Math.cos(angle + 10 * Math.hypot(u, v));
      const d = (0.62 + 0.32 * wave) / n;
      ctx.beginPath();
      ctx.roundRect(u * 1.7 - d, v * 1.7 - d, d * 2, d * 2, d * (0.3 + 0.28 * wave));
      if ((x + y + variant) % 3) ctx.fill();
      else ctx.stroke();
    }
    return;
  }
  for (let i = 0; i < 44; i++) {
    const t = i / 44;
    const spin = TAU * t;
    const wave = Math.sin(spin + angle);
    ctx.beginPath();
    if (layout === 'orbit') {
      ctx.ellipse(0, 0, 1, 0.13 + 0.1 * Math.cos(angle), t * (1.7 + detail / 4) + angle * 0.5, 0, TAU);
    } else if (layout === 'bloom') {
      const a = spin + angle / 2;
      const r = 0.48 + 0.12 * Math.sin(detail * spin + angle);
      ctx.ellipse(r * Math.cos(a), r * Math.sin(a), 0.46, 0.17, a + 0.4, 0, TAU);
    } else if (layout === 'window') {
      ctx.save();
      ctx.rotate(0.6 * t * wave + angle * 0.5);
      const d = 0.15 + t * 0.78;
      ctx.roundRect(-d * 0.8, -d, d * 1.6, d * 2, d * 0.7);
      ctx.restore();
    } else if (layout === 'tunnel') {
      ctx.save();
      ctx.rotate(t * detail * 0.48 + angle / 4);
      ctx.rect(-t, -t, t * 2, t * 2);
      ctx.restore();
    } else if (layout === 'split') {
      const y = 1.8 * t - 0.9;
      const length = 0.86 * Math.sqrt(1 - y * y);
      const drift = 0.24 * Math.sin(spin * 1.5 + angle);
      ctx.lineWidth = 0.026;
      ctx.moveTo(drift - length, y);
      ctx.lineTo(drift + length, y);
    } else if (layout === 'horizon') {
      const y = 1.6 * t - 0.7;
      ctx.moveTo(-1.3, y);
      ctx.bezierCurveTo(-0.5, y - 1.2 + wave * 0.8, 0.3, y + 1 - t * 2, 1.3, y - 0.4);
    } else {
      const a = spin + angle * 0.12;
      const r = 0.72 + 0.31 * Math.sin(detail * spin + angle);
      ctx.lineWidth = 0.048;
      ctx.moveTo(0.28 * Math.cos(a), 0.28 * Math.sin(a));
      ctx.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    ctx.stroke();
  }
}

function lines(ctx, value, width) {
  const result = [];
  let line = '';
  for (const word of value.trim().split(/\s+/u)) {
    const next = line ? line + ' ' + word : word;
    if (ctx.measureText(next).width <= width) {
      line = next;
      continue;
    }
    if (line) result.push(line);
    line = '';
    for (const ch of word) {
      if (line && ctx.measureText(line + ch).width > width) {
        result.push(line);
        line = '';
      }
      line += ch;
    }
  }
  if (line) result.push(line);
  return result;
}

function copy(ctx, text, x, bottom, width, maxHeight, initial, weight, color) {
  if (!text.trim()) return bottom;
  let size = initial;
  let rows;
  do {
    ctx.font = weight + ' ' + size + 'px system-ui, sans-serif';
    rows = lines(ctx, text, width);
    if (rows.length * size * 1.13 <= maxHeight) break;
    size *= 0.91;
  } while (size > 2);
  ctx.fillStyle = color;
  ctx.textBaseline = 'bottom';
  for (let i = rows.length - 1; i >= 0; i--) {
    ctx.fillText(rows[i], x, bottom, width);
    bottom -= size * 1.13;
  }
  return bottom;
}

function drawWave(ctx,w,h,accent,{style,bars}) {
  const unit=Math.min(w,h);
  ctx.save();
  ctx.translate(w*.5,h*.5);
  ctx.fillStyle=accent;
  ctx.shadowColor='#04060b99';
  ctx.shadowBlur=unit*.008;
  const step=w*.78/bars.length;
  for(const [index,level] of bars.entries()){
    const height=unit*(.007+level*.21);
    if(style==='ring'){
      ctx.rotate(TAU/bars.length);
      ctx.fillRect(-unit*.006,unit*.19,unit*.012,height*.72);
    }else{
      const x=(index-bars.length/2)*step;
      ctx.fillRect(x,-height/2,step*.7,height);
    }
  }
  ctx.restore();
}

export function drawMotion(ctx, template, project, time, pictures = [], artwork = false) {
  const { width: w, height: h } = ctx.canvas;
  const raw = Math.max(0, time / project.seconds);
  const index = Math.floor(raw) % project.scenes.length;
  const phase = raw - Math.floor(raw);
  const scene = project.scenes[index];
  const image = pictures[index];
  const frame = storyFrame(scene.storyFrame);
  const next=pictures[index+1];
  const blending=image && scene.camera?.blend && next && !next.videoWidth && project.scenes[index+1];
  const accent = project.accent;
  const size = Math.min(w, h);
  const pad = size * 0.078;
  ctx.save();
  ctx.fillStyle = '#080b10';
  ctx.fillRect(0, 0, w, h);
  if (image) {
    drawSource(ctx,scene,index,phase,pictures);
    if(blending){
      ctx.save();
      ctx.globalAlpha=phase*phase*(3-2*phase);
      drawSource(ctx,project.scenes[index+1],index+1,0,pictures);
      ctx.restore();
    }
  } else if (frame) {
    paintStory(ctx,frame,phase);
  } else {
    ctx.save();
    const wide = w > h * 1.2;
    ctx.translate(w * (artwork ? 0.5 : wide ? 0.71 : 0.53), h * (artwork ? 0.5 : wide ? 0.44 : 0.35));
    const radius = size * (artwork ? 0.35 : 0.4);
    ctx.scale(radius, radius);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.65);
    glow.addColorStop(0, accent + '68');
    glow.addColorStop(1, accent + '00');
    ctx.fillStyle = glow;
    ctx.fillRect(-2, -2, 4, 4);
    sculpture(ctx, template.layout, template.index + index, phase, accent);
    ctx.restore();
  }
  if (pictures.voice?.video) {
    const { video, layout, scale } = pictures.voice;
    const full = layout === 'full';
    const width = full ? w : size * scale;
    const height = full ? h : Math.min(h * 0.38, width * video.videoHeight / video.videoWidth);
    const x = full ? 0 : layout === 'right' ? w - width - pad : pad;
    const y = full ? 0 : pad + (h - height - pad*2) * (pictures.voice.vertical ?? .5);
    const fit = Math.max(width / video.videoWidth, height / video.videoHeight);
    const sw = width / fit, sh = height / fit;
    ctx.drawImage(video, (video.videoWidth-sw)/2, (video.videoHeight-sh)/2, sw, sh, x,y,width,height);
    if (!full) { ctx.strokeStyle = accent; ctx.lineWidth = size * .004; ctx.strokeRect(x,y,width,height); }
  }
  if (pictures.wave && !artwork) drawWave(ctx,w,h,accent,pictures.wave);
  if (!artwork) {
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#04060bbd');
    shade.addColorStop(0.24, '#04060b00');
    shade.addColorStop(0.57, frame && !image ? '#04060b00' : '#04060b55');
    if (frame && !image) shade.addColorStop(0.72, '#04060b25');
    shade.addColorStop(1, '#04060bf5');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    ctx.shadowColor = '#0009';
    ctx.shadowBlur = size * 0.018;
    copy(ctx, project.brand, pad, pad + 0.04 * size, w - 2 * pad, h * 0.095, size * 0.041, 750, '#fff');
    const rise = (1 - clamp(phase * 5)) ** 3;
    const anchor = scene.position === 'upper' ? .44 : scene.position === 'middle' ? .68 : 1;
    const bottom = h * anchor - pad + size * 0.05 * rise;
    const y = copy(ctx, scene.line, pad, bottom, w - pad * 2, h * 0.15, size * 0.045, 500, '#f1f5fc');
    const top = copy(ctx, scene.title, pad, y - size * 0.02, w - pad * 2, h * 0.3, size * 0.12, 850, '#fff');
    ctx.fillStyle = accent;
    ctx.fillRect(pad, top - size * 0.035, size * (0.09 + 0.16 * (1 - rise)), size * 0.009);
    if (project.burn !== false && project.cues?.length) {
      const cue = (project.wordMode && project.words?.length ? project.words : project.cues).find(item => time >= item.start && time < item.end);
      const bandY = h * (project.captionTop ?? 22) / 100;
      if (project.coverBand) {
        ctx.fillStyle = '#050711';
        ctx.fillRect(0, bandY, w, h * 0.19);
      } else if (cue) {
        ctx.fillStyle = '#050711cf';
        ctx.fillRect(pad * 0.75, bandY, w - pad * 1.5, h * 0.19);
      }
      if (cue) copy(ctx, cue.text, pad, bandY + h * 0.17, w - 2 * pad, h * 0.15, size * 0.056, 650, '#fff');
    }
    ctx.fillStyle = '#050711';
    if (project.transition === 'fade') {
      const joined=image && !image.videoWidth && project.scenes[index-1]?.camera?.blend && pictures[index-1];
      ctx.globalAlpha = clamp(Math.max(joined?0:1 - phase * 10, blending?0:phase * 10 - 9));
      ctx.fillRect(0,0,w,h);
    } else if (!blending && project.transition !== 'cut') {
      ctx.fillRect(0, 0, w, h * clamp((phase - 0.93) / 0.07));
    }
  }
  ctx.restore();
}

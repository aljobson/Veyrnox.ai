const chart = 'plan-bar-chart', story = 'plan-data-story', type = 'plan-kinetic';
export const graphicKeys = new Set([chart, story, type]);
export const graphicSeconds = 9;
export const maxDataBytes = 16384;

// One label and one decimal per record, with optional quoted CSV fields.
// Display the source decimal as entered. Only use numeric conversion for geometry.
export function parseSeries(source) {
  if (typeof source !== 'string' || source.length > maxDataBytes) return null;
  const lines = source.replace(/^\uFEFF/, '').trim().split(/\r\n|\r|\n/).filter(line => line.trim());
  if (!lines.length || lines.length > 9) return null;
  const result = [], names = new Set();
  for (const line of lines) {
    const fields = line.match(/^\s*(?:"((?:[^"]|"")*)"|([^,"\t]*?))[ ]*[,\t][ ]*("[^"]*"|[^",\t]+)[ ]*$/u);
    if (!fields) return null;
    const name = (fields[1] ?? fields[2]).replaceAll('""','"').trim();
    const text = fields[3].replace(/^"|"$/g,'').trim();
    if (!name || name.length > 24 || names.has(name.toLowerCase()) || Array.from(name).some(ch=>ch.charCodeAt(0)<32 || ch.charCodeAt(0)===127)) return null;
    if (!result.length && /^(label|name|category)$/i.test(name) && /^value$/i.test(text)) continue;
    if (!/^[+-]?\d{1,8}(?:\.\d{1,4})?$/.test(text)) return null;
    names.add(name.toLowerCase());
    result.push({ name, text, value:Number(text) });
  }
  return result.length >= 2 && result.length <= 8 ? result : null;
}

export function parseWords(source) {
  const rows = source.trim().split(/\r\n|\r|\n/).map(x=>x.trim());
  if (rows.length !== 3 || rows.some(word => !word || word.length > 24)) return null;
  const splitter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined,{granularity:'grapheme'}) : null;
  return rows.map(word=>splitter
    ? Array.from(splitter.segment(word),part=>part.segment) : Array.from(word));
}

const clamp = value => Math.max(0, Math.min(1, value));
const ease = value => 1 - (1-clamp(value)) ** 3;

// Map all bars to one scale including zero. Never stretch a single bar to
// fill its row or silently adjust a signed value to make it visible.
export function barsFor(rows, time) {
  const high = Math.max(0,...rows.map(r=>r.value));
  const low = Math.min(0,...rows.map(r=>r.value));
  const span = high-low || 1;
  const zero = -low/span;
  const peak = Math.max(...rows.map(r=>r.value));
  return rows.map((row,i) => {
    const amount = ease((time - i*2.5/(rows.length-1))/2.4);
    return {...row, zero, end:zero + row.value/span*amount, amount, peak:row.value === peak};
  });
}

export function glyphsAt(words, time) {
  const index = Math.max(0, Math.min(2, Math.floor(time / 3)));
  const at = time - index * 3;
  return words[index].map((char, i, chars) => {
    const local = at - i * .92 / chars.length;
    const p = ease(local/.7);
    return {char, opacity:p, dy:(1-p)*124, scale:index===1 ? .3+p*.7 : 1,
      angle:index===0 ? (1-p)*-.4 : 0};
  });
}

const mint = '#7cf5be', red = '#ff7168', paper = '#f6f4eb', ink = '#0c1818';
const paint = [mint,red,'#ffd58b','#a8c3ff','#e4acf8','#96eee6','#e4ef85','#ffaf88'];
function label(ctx, text, x,y,size,width,align='left',color=paper) {
  ctx.fillStyle=color;
  ctx.textAlign=align;
  ctx.font='bold '+size+'px system-ui, sans-serif';
  ctx.fillText(text,x,y,width);
}

function typography(ctx,words,t) {
  const index=Math.min(2,Math.floor(t/3));
  const color=[mint,red,paper][index];
  const glyphs=glyphsAt(words,t);
  ctx.fillStyle=index===2 ? mint : ink;
  ctx.fillRect(0,0,720,1280);
  const foreground=index===2 ? ink : color;
  const start=clamp((t%3)/1.2);
  ctx.fillStyle=foreground;
  for (let i=0;i<3;i++) {
    ctx.globalAlpha=i===index ? 1 : .2;
    ctx.fillRect(48+211*i,105,196,8);
  }
  ctx.globalAlpha=1;
  const band=146+ease(start)*69;
  ctx.fillRect(48,640-band,624,6);
  ctx.fillRect(48,640+band,624,6);
  ctx.font='900 202px system-ui, sans-serif';
  const widths=glyphs.map(({char})=>ctx.measureText(char).width);
  const width=widths.reduce((a,b)=>a+b,0);
  const ratio=Math.min(1,620/Math.max(1,width));
  ctx.textAlign='center';
  let x=360-width*ratio/2;
  for (const [i,glyph] of glyphs.entries()) {
    ctx.save();
    ctx.translate(x+widths[i]*ratio/2,630+glyph.dy);
    ctx.rotate(glyph.angle);
    ctx.scale(ratio*glyph.scale,ratio);
    ctx.globalAlpha=glyph.opacity;
    ctx.fillText(glyph.char,0,0);
    ctx.restore();
    x+=widths[i]*ratio;
  }
  label(ctx,'Veyrnox.ai',48,1160,31,360,'left',foreground);
  label(ctx,'0'+(index+1)+' / 03',672,1160,23,180,'right',foreground);
}

export function drawGraphic(ctx, { key, title, rows }, seconds) {
  ctx.save();
  ctx.textBaseline='middle';
  const time=Math.max(0,Math.min(graphicSeconds-.001,seconds));
  if (key===type) {
    ctx.scale(ctx.canvas.width/720,ctx.canvas.height/1280);
    typography(ctx,rows,time);
  } else {
    ctx.scale(ctx.canvas.width/1280,ctx.canvas.height/720);
    ctx.fillStyle=ink;
    ctx.fillRect(0,0,1280,720);
    const bars=barsFor(rows,time);
    const count=bars.length;
    label(ctx,title,64,89,54,1148);
    const horizontal=key===story;
    const base=horizontal ? 348+642*bars[0].zero : 515-285*bars[0].zero;
    ctx.fillStyle='#ffffff27';
    if(horizontal) ctx.fillRect(base-1,160,2,420);
    else ctx.fillRect(60,base-1,1160,2);
    for (const [i,row] of bars.entries()) {
      const highlight=time>5.3 && row.peak;
      const color=paint[i];
      ctx.fillStyle=color;
      const pitch=(horizontal?420:1160)/count;
      const x=horizontal?base:60+pitch*(i+.5);
      const y=horizontal?160+pitch*(i+.5):base;
      const extent=(row.end-row.zero)*(horizontal?642:-285);
      const thickness=Math.min(horizontal?68:116,pitch*.61);
      const rect=horizontal?[x,y-thickness/2,extent,thickness]:[x-thickness/2,y,thickness,extent];
      ctx.fillRect(...rect);
      if (highlight && extent) {
        ctx.lineWidth=3;
        ctx.strokeStyle=paper;
        ctx.strokeRect(...rect);
      }
      if (horizontal) label(ctx,row.name,64,y,27,260);
      else label(ctx,row.name,x,596,26,pitch-14,'center');
      // Intermediate heights never carry a fabricated data label.
      if (row.amount===1) {
        const labelY=horizontal?y:y+extent+(row.value<0?30:-30);
        label(ctx,row.text,horizontal?1214:x,labelY,32,horizontal?207:pitch-12,
          horizontal?'right':'center',highlight?color:paper);
      }
    }
    ctx.fillStyle='#ffffff2b';
    ctx.fillRect(64,644,1152,2);
    label(ctx,'Veyrnox.ai',64,680,23,215,'left',mint);
  }
  ctx.restore();
}

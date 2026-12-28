const NAVY = '#1b2348', TEAL = 'rgba(10, 90, 100, 0.34)', PEACH = '#ffa38a', TAU = Math.PI * 2;
const IDS = ['hedgehog','badger','bunny','tortoise','puppy','puppy2','owl','mouse','squirrel',
  'robot','broccoli','cat','adult','child','elephant','sheep'];

export function paintActor(c, id, phase) {
  const blink = (phase + IDS.indexOf(id) * .137) % 1 > .93;
  const sway = Math.sin(phase * TAU) * .4;

  // Path builders: each returns a closure that traces a path on the active context.
  const ell = (x, y, rx, ry, r = 0) => () => c.ellipse(x, y, rx, ry, r, 0, TAU);
  const box = (x, y, w, h, r) => () => c.roundRect(x - w / 2, y - h / 2, w, h, r);
  const poly = (...p) => () => { c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); };
  const curve = (...p) => () => { c.moveTo(p[0], p[1]); c.bezierCurveTo(...p.slice(2)); };
  const star = (x, y, r1, r2, n) => () => {
    for (let i = 0; i < n * 2; i++) {
      const r = i % 2 ? r2 : r1, a = (i / n) * Math.PI, px = x + Math.sin(a) * r, py = y - Math.cos(a) * r;
      i ? c.lineTo(px, py) : c.moveTo(px, py);
    }
    c.closePath();
  };
  const cloud = (x, y, rx, ry, n) => () => {
    c.moveTo(x + rx, y);
    for (let i = 1; i <= n; i++) {
      const a = (i / n) * TAU, m = ((i - 0.5) / n) * TAU;
      c.quadraticCurveTo(x + Math.cos(m) * rx * 1.3, y + Math.sin(m) * ry * 1.3, x + Math.cos(a) * rx, y + Math.sin(a) * ry);
    }
    c.closePath();
  };

  // Painting primitives: fill, teal inner shadow (lower right), navy keyline.
  const ink = (lw, col = NAVY) => { c.lineWidth = lw; c.strokeStyle = col; c.stroke(); };
  function draw(fill, build, shade = true, line = 4.5) {
    c.beginPath(); build(); c.fillStyle = fill; c.fill();
    if (shade) {
      c.save(); c.clip(); c.beginPath(); c.rect(-300, -300, 600, 600);
      c.translate(-7, -9); build(); c.fillStyle = TEAL; c.fill('evenodd'); c.restore();
    }
    if (line) { c.beginPath(); build(); ink(line); }
  }
  const E = (x, y, rx, ry, f, r = 0, s = true) => draw(f, ell(x, y, rx, ry, r), s);
  const R = (x, y, w, h, r, f, s = true) => draw(f, box(x, y, w, h, r), s);
  const P = (f, ...p) => draw(f, poly(...p), false);
  const dot = (x, y, rx, ry, f, r = 0) => draw(f, ell(x, y, rx, ry, r), false, 0);
  const feet = (dx, f, rx = 9) => [-dx, dx].forEach((x) => E(x, 89, rx, 6, f, 0, false));
  function tail(f, wd, build) { c.beginPath(); build(); ink(wd + 9); ink(wd, f); }
  function arm(x, y, a, len, f, wd = 13, hand) {
    c.save(); c.translate(x, y); c.rotate(a); R(0, len / 2 - 5, wd, len, wd / 2, f, false);
    if (hand) E(0, len - 5, wd / 2 + 1.5, wd / 2 + 1.5, hand, 0, false);
    c.restore();
  }
  function face(x, y, s = 1) {
    for (const d of [-1, 1]) {
      const ex = x + d * 10 * s;
      if (blink) { c.beginPath(); c.arc(ex, y + 1, 4 * s, Math.PI * 1.15, Math.PI * 1.85); ink(3); }
      else { dot(ex, y, 4.2 * s, 4.8 * s, NAVY); dot(ex - 1.4 * s, y - 1.8 * s, 1.6 * s, 1.6 * s, '#fff'); dot(ex + 1.5 * s, y + 1.7 * s, 0.8 * s, 0.8 * s, '#fff'); }
      dot(x + d * 19 * s, y + 8 * s, 5.5 * s, 3.6 * s, PEACH);
    }
    c.beginPath(); c.arc(x, y + 5 * s, 6 * s, 0.2 * Math.PI, 0.8 * Math.PI); ink(3);
  }

  // Each actor receives w (gentle sway offset) and u (raised waving-arm angle).
  const ACTORS = {
    hedgehog: (w, u) => {
      draw('#7a4a32', star(0, -6, 84, 66, 22)); feet(16, '#e3a979'); E(0, 14, 46, 74, '#f8dcb6');
      arm(-40, 18, 0.5, 24, '#e3a979'); arm(40, 10, u, 26, '#e3a979'); E(-48, 40, 8, 9, '#e8494f', 0, false); face(0, -22, 1.35); dot(0, -16, 5, 3.8, NAVY);
    },
    badger: (w) => {
      feet(18, '#3a3d52'); E(0, 32, 44, 54, '#8c93a8'); E(0, 40, 28, 38, '#e9e6f0'); arm(-40, 6, 2.5 - w * 0.5, 28, '#5d6378'); arm(40, 6, -2.5 + w * 0.5, 28, '#5d6378');
      E(-26, -76, 10, 10, '#3a3d52', 0, false); E(26, -76, 10, 10, '#3a3d52', 0, false); E(0, -50, 40, 32, '#fbf8f2');
      dot(-24, -64, 7, 15, '#3a3d52', 0.6); dot(24, -64, 7, 15, '#3a3d52', -0.6); face(0, -50); dot(0, -46, 5, 3.4, NAVY);
    },
    bunny: (w, u) => {
      E(-14, -78, 10, 22, '#f6f2fc', -0.12); E(16, -74, 10, 22, '#f6f2fc', 0.35 + w * 0.4); dot(-14, -78, 4.5, 14, '#ffb3c4', -0.12); feet(14, '#f6f2fc');
      E(0, 34, 36, 54, '#9b86e8'); arm(-34, 8, 0.4, 28, '#f6f2fc'); arm(34, 4, u, 30, '#f6f2fc'); E(0, -46, 34, 30, '#f6f2fc'); face(0, -46); dot(0, -42, 4, 3, '#ff8fa6');
    },
    tortoise: (w, u) => {
      feet(22, '#7cc46a'); E(0, 30, 60, 54, '#2f8a5a'); [[-44, 28], [44, 28], [-34, 62], [34, 62], [0, -4]].forEach(([x, y]) => dot(x, y, 12, 8, '#5fb877'));
      E(0, 44, 26, 36, '#f3d27a'); arm(-34, 14, 0.9, 24, '#7cc46a'); arm(42, 12, u + 0.3, 24, '#7cc46a'); E(0, -44, 30, 28, '#8fd07a');
      E(0, -78, 18, 10, '#f4b942', 0, false); E(0, -70, 36, 7, '#f4b942', 0, false); face(0, -44, 0.9);
    },
    puppy: (w, u) => {
      feet(15, '#fff3e0'); E(0, 31, 36, 57, '#d9894a'); E(0, 44, 22, 34, '#ffe9cf'); arm(-32, 10, 0.4, 28, '#d9894a'); arm(32, 6, u, 30, '#d9894a');
      E(0, -50, 38, 32, '#e89a5a'); E(-36, -46, 11, 24, '#7a4128', 0.35 + w * 0.2); E(36, -46, 11, 24, '#7a4128', -0.35 - w * 0.2);
      E(0, -36, 6, 7, '#ff6f7d', 0, false); face(0, -52); dot(0, -48, 5, 3.4, NAVY);
    },
    puppy2: (w) => {
      tail('#f7f4ef', 9, curve(28, 56, 52, 50, 50 + w * 16, 24, 60 + w * 28, 4)); feet(15, '#f7f4ef'); E(0, 36, 36, 52, '#f7f4ef');
      dot(-14, 32, 7, 6, '#2d3350'); dot(16, 58, 6, 5, '#2d3350'); arm(-32, 10, 0.4, 28, '#f7f4ef'); arm(32, 10, -0.4, 28, '#f7f4ef'); R(0, -14, 50, 10, 5, '#e8494f', false);
      E(-30, -74, 10, 16, '#2d3350', -0.4); E(0, -48, 36, 32, '#fbf9f5'); E(34, -38, 11, 22, '#2d3350', -0.3 - w * 0.3); dot(-20, -66, 7, 5, '#2d3350');
      face(0, -50); dot(0, -46, 5, 3.4, NAVY);
    },
    owl: (w, u) => {
      P('#6b4fa8', -40, -56, -34, -92, -12, -70); P('#6b4fa8', 40, -56, 34, -92, 12, -70); feet(12, '#f2a23a', 7); E(0, 8, 48, 80, '#7b5cc4');
      dot(0, 36, 30, 40, '#c9b6f2'); E(-46, 16, 12, 28, '#5a3f9a', 0.35, false); arm(44, -6, u, 34, '#5a3f9a', 18); R(-34, 46, 26, 20, 4, '#e8494f', false);
      dot(-12, -42, 15, 15, '#efe7ff'); dot(12, -42, 15, 15, '#efe7ff'); P('#f2a23a', -5, -39, 5, -39, 0, -31); face(0, -42, 1.1);
    },
    mouse: (w, u) => {
      tail('#f0a0b0', 5, curve(24, 70, 70, 82, 74, 30 + w * 20, 54, 22)); E(-30, -76, 22, 22, '#b7bccb'); E(30, -76, 22, 22, '#b7bccb');
      dot(-30, -76, 13, 13, '#ffb6c4'); dot(30, -76, 13, 13, '#ffb6c4'); feet(12, '#ffb6c4', 7); E(0, 32, 30, 56, '#f2c14e');
      arm(-28, 12, 0.5, 24, '#b7bccb', 11); arm(28, 10, u, 26, '#b7bccb', 11); E(0, -46, 32, 28, '#c4c9d8'); face(0, -46, 0.9); dot(0, -42, 4, 3, '#ff7d95');
    },
    squirrel: (w) => {
      E(42, 0, 32, 66, '#c8642e', 0.35 + w * 0.15); dot(46, -10, 16, 40, '#e88a4a', 0.35 + w * 0.15); feet(13, '#a84f24'); E(-4, 31, 32, 57, '#d9733a');
      E(-4, 46, 20, 32, '#ffe2c0'); arm(-30, 10, -0.9, 22, '#d9733a', 11); arm(22, 10, 0.9, 22, '#d9733a', 11); E(-4, 20, 9, 10, '#a0673a', 0, false);
      R(-4, 11, 20, 7, 3.5, '#6b4226', false); P('#d9733a', -34, -62, -30, -88, -14, -70); P('#d9733a', 26, -62, 22, -88, 6, -70);
      E(-4, -48, 32, 28, '#e27f42'); face(-4, -48, 0.9); dot(-4, -44, 4, 3, NAVY);
    },
    robot: (w, u) => {
      const glow = blink ? '#ffd23f' : '#ff6b6b';
      R(0, -10, 27, 39, 6, '#8193af');
      feet(16, '#5b6b8c', 10); R(0, 42, 66, 80, 18, '#4fb3d9'); R(0, 36, 34, 26, 8, '#dff3fb', false); dot(-8, 36, 4, 4, glow); dot(8, 36, 4, 4, '#7be07b');
      arm(-36, 14, 0.4, 30, '#8aa0c8', 12, '#5b6b8c'); arm(36, 8, u, 32, '#8aa0c8', 12, '#5b6b8c'); c.beginPath(); c.moveTo(0, -78); c.lineTo(0, -88); ink(4);
      E(0, -92, 6, 6, glow, 0, false); R(0, -50, 76, 56, 20, '#6cc6e6'); R(0, -48, 58, 38, 14, '#e8f7fd', false); face(0, -52, 0.95);
    },
    broccoli: (w, u) => {
      feet(14, '#3f8f3a'); R(0, 36, 46, 92, 18, '#a6dc7a'); arm(-22, 34, 0.6, 24, '#8ccc62', 11); arm(22, 30, u, 26, '#8ccc62', 11);
      draw('#3f9b4a', cloud(0, -48, 52, 36, 9)); dot(-20, -56, 14, 11, '#56b85c'); dot(18, -62, 12, 10, '#56b85c'); dot(2, -36, 12, 9, '#56b85c'); face(0, 12);
    },
    cat: (w, u) => {
      tail('#f08a3c', 10, curve(28, 70, 66, 70, 58, 20, 62 + w * 26, -4)); feet(13, '#fff1e0'); E(0, 32, 34, 56, '#f08a3c'); E(0, 46, 20, 32, '#fff1e0');
      arm(-30, 10, 0.4, 28, '#f08a3c'); arm(30, 6, u, 30, '#f08a3c'); P('#f08a3c', -36, -58, -30, -92, -8, -72); P('#f08a3c', 36, -58, 30, -92, 8, -72);
      E(0, -48, 38, 30, '#f59a4c'); dot(0, -70, 4, 7, '#c5622a'); dot(-11, -68, 3, 6, '#c5622a'); dot(11, -68, 3, 6, '#c5622a'); face(0, -50); dot(0, -46, 4, 3, '#ff7d95');
      c.beginPath(); for (const d of [-1, 1]) { c.moveTo(d * 26, -45); c.lineTo(d * 40, -49); c.moveTo(d * 26, -40); c.lineTo(d * 40, -38); } ink(2.5);
    },
    adult: (w, u) => {
      feet(14, '#2d3350', 10); R(0, 70, 44, 30, 10, '#2f4f8f'); R(0, -24, 16, 16, 4, '#c98a5e', false); R(0, 22, 60, 72, 22, '#e85a6a');
      P('#f4b942', -5, -12, 5, -12, 7, 20, 0, 28, -7, 20); arm(-30, -4, 0.3, 44, '#e85a6a', 15, '#c98a5e'); arm(30, -8, u, 44, '#e85a6a', 15, '#c98a5e');
      E(0, -90, 11, 9, '#3b2a4a', 0, false); E(0, -60, 30, 30, '#c98a5e'); draw('#3b2a4a', cloud(0, -80, 28, 11, 7), false); face(0, -56);
    },
    child: (w) => {
      E(-34, -44, 10, 15, '#8a4b2a'); E(34, -44, 10, 15, '#8a4b2a'); E(-34, -58, 7, 5, '#e8494f', 0, false); E(34, -58, 7, 5, '#e8494f', 0, false);
      R(-9, 78, 9, 14, 4, '#f2c29b', false); R(9, 78, 9, 14, 4, '#f2c29b', false); feet(12, '#e8494f', 8);
      arm(-22, -6, 2.5 - w, 30, '#f4b942', 12, '#f2c29b'); arm(22, -6, -2.5 + w, 30, '#f4b942', 12, '#f2c29b'); draw('#f4b942', poly(-16, -16, 16, -16, 34, 72, -34, 72));
      E(0, -46, 32, 30, '#f2c29b'); draw('#8a4b2a', cloud(0, -66, 28, 10, 6), false); face(0, -44);
    },
    elephant: (w) => {
      feet(18, '#8f9cc6', 11); E(0, 30, 42, 58, '#9fb0e0'); arm(-38, 10, 0.4, 26, '#9fb0e0'); arm(38, 10, -0.4, 26, '#9fb0e0');
      E(-44, -52, 24, 30, '#8f9cc6', -0.2 - w * 0.15); E(44, -52, 24, 30, '#8f9cc6', 0.2 + w * 0.15); dot(-44, -52, 14, 19, '#ffb6c4', -0.2 - w * 0.15); dot(44, -52, 14, 19, '#ffb6c4', 0.2 + w * 0.15);
      E(0, -52, 36, 32, '#a9b9e8'); tail('#a9b9e8', 12, curve(0, -38, 2, -14, 30, -12, 34 + w * 10, -36 + w * 20)); face(0, -62);
    },
    sheep: (w, u) => {
      feet(14, '#2d3350', 8); draw('#fdf8ee', cloud(0, 30, 46, 50, 11)); arm(-40, 10, 0.4, 24, '#4a4f6e', 11); arm(40, 6, u, 26, '#4a4f6e', 11);
      E(-32, -52, 13, 7, '#4a4f6e', -0.35 - w * 0.2, false); E(32, -52, 13, 7, '#4a4f6e', 0.35 + w * 0.2, false); E(0, -48, 28, 30, '#f4dcc4');
      draw('#fdf8ee', cloud(0, -76, 22, 10, 7)); R(0, -18, 48, 12, 6, '#3fb6a8', false); face(0, -48, 0.85);
    },
  };
  if (!Object.hasOwn(ACTORS,id)) return;
  c.save();
  c.lineJoin = c.lineCap = 'round';
  ACTORS[id](sway,-2.4 + sway);
  c.restore();
}

import { paintPremiere } from './premiereArt.mjs';
import { paintActor } from './storyCast.mjs';

// Coordinates are relative to the centre of a square stage. Extend the set,
// rather than cropping the cast, when the editor changes aspect ratio.
const ink = '#24334e', cream = '#fffae4', sun = '#ffd15d', berry = '#f25257', teal = '#087c77';
const settings = {
  meadow: ['#63cdda', '#fff0b6', '#9ccb66', '#488961'],
  room: ['#db875b', '#ffe8b6', '#d68261', '#934e50'],
  dusk: ['#32355f', '#b07591', '#874067', '#443457'],
  coast: ['#5687bd', '#94ece3', '#ffd79a', '#369296'],
  snow: ['#7c94c5', '#d3fffe', '#eefdf6', '#6485a6'],
};
function setting(key) {
  if (['book','door','pumpkin','power'].includes(key)) return 'dusk';
  if (['toys','scarf','bowl','volcano','train','gallery'].includes(key)) return 'room';
  if (['beach','fish','cone'].includes(key)) return 'coast';
  return key === 'snow' ? 'snow' : 'meadow';
}

export function paintStory(ctx, {book, index}, phase) {
  const {width, height} = ctx.canvas;
  const {key, cast} = book;
  if (!cast) return paintPremiere(ctx, key, index, phase);
  const scale = Math.min(width,height) / 620;
  const t = phase * Math.PI * 2;
  const p = phase * phase * (3 - 2 * phase);
  const last = index === 2;
  const scene = setting(key);
  const [sky, horizon, floor, hill] = settings[scene];
  const progress = index + p;
  ctx.save();
  ctx.translate(width/2, height*.46);
  ctx.scale(scale,scale);
  ctx.lineJoin = ctx.lineCap = 'round';
  function finish(fill, stroke = ink, weight = 5) {
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = weight; ctx.stroke(); }
  }
  function oval(x,y,w,h,fill,stroke=null,angle=0) {
    ctx.beginPath(); ctx.ellipse(x,y,w,h,angle,0,Math.PI*2); finish(fill,stroke);
  }
  function block(x,y,w,h,r,fill,stroke=ink) {
    ctx.beginPath(); ctx.roundRect(x,y,w,h,r); finish(fill,stroke);
  }
  function path(points, fill=null, stroke=ink, weight=5) {
    ctx.beginPath(); ctx.moveTo(points[0],points[1]);
    for(let i=2;i<points.length;i+=2) ctx.lineTo(points[i],points[i+1]);
    if (fill) ctx.closePath();
    finish(fill,stroke,weight);
  }
  function rainbow(x,y,r) {
    [berry,sun,teal,'#9581df'].forEach((c,i)=>{
      ctx.beginPath(); ctx.arc(x,y,r-i*9,Math.PI,2*Math.PI); finish(null,c,10);
    });
  }
  const grad = ctx.createLinearGradient(0,-330,0,85);
  grad.addColorStop(0,sky); grad.addColorStop(1,horizon);
  ctx.fillStyle=grad; ctx.fillRect(-900,-900,1800,1800);
  const drift = (progress-1.5)*14;
  if (scene==='room') {
    for(let i=-10;i<11;i++) block(i*76+drift,-820,18,930,0,'#fff7ca24',null);
    block(-132+drift,-240,264,178,18,cream,hill);
    block(-121+drift,-229,242,156,12,'#7ad3dc',null);
    oval(55+drift,-180,31,31,sun);
    path([-121+drift,-73,-25+drift,-172,19+drift,-122,47+drift,-144,121+drift,-73],'#368c85',null);
    if(key!=='gallery') block(-4+drift,-232,8,162,0,cream,null);
  } else {
    oval(146+drift,-183,90,90,'#fff7cc44');
    oval(146+drift,-183,61,61,scene==='dusk'?cream:sun);
    for(let i=-3;i<4;i++){
      const x=i*212+drift, y=-141+Math.sin(i*4)*56;
      if(scene!=='dusk') {
        oval(x-24,y,57,15,'#fffde6bc');
        oval(x-15,y-12,25,25,'#fffde6bc');
      }
      oval(x,109,183,133+28*Math.cos(i),hill);
      if (scene==='meadow'||scene==='snow') {
        block(x+63,12,12,75,4,'#623e48',null);
        oval(x+69,-4,40,72,i%2?'#146a61':'#398671');
        oval(x+60,-32,20,30,'#e2ff9744');
      }
    }
  }
  if (key==='rain' && last) rainbow(0,-24,210);
  block(-900,79,1800,900,0,floor,null);
  for(let i=0;i<30;i++) {
    const x=(i*157)%906-451, y=97+(i*63)%254;
    oval(x,y,10+i%7,3,'#fff6d655');
    if (scene==='dusk'||key==='snow'||(key==='rain'&&!last))
      oval(x,(y*2+phase*540)%540-342,3,key==='rain'?11:3,cream);
  }
  if (['bridge','train'].includes(key)) {
    if(key==='bridge') path([-80,79,80,79,290,700,-290,700],'#54b9ca',null);
    for (let i=-4;i<=4;i++) if (key==='bridge'||i!==0||index)
      block(i*50-24,92-(i===0&&index===1&&key==='train'?55*(1-p):0),48,39,5,'#bf7a4c');
    if(key==='bridge') {
      for (let i=-2;i<=2;i++) block(i*105-6,3,12,88,5,'#8c553e');
      block(-227,-8,454,16,8,'#fdc374');
    }
  }
  if (key==='crossing') {
    block(-156,79,312,400,0,'#56657a',null);
    for(let i=-2;i<=2;i++) block(i*57-16,99,32,90,1,cream,null);
    block(188,-168,14,254,4,ink);
    block(157,-192,76,100,14,ink);
    oval(195,-143,26,26,index?'#58ef8e':berry);
  }
  if(key==='door'||key==='zoo'||key==='gate') {
    block(-91,-129,182,223,68,'#944936');
    block(-76,-111,152,204,55,last?'#fff2b5':'#bf7253');
    if(!last) oval(43,11,11,11,sun,ink);
    else path([-77,-78,-23,-55,-23,109,-77,92],'#aa533d');
  }
  if(key==='fish') {
    block(-900,-65,1800,960,0,'#2287a8',null);
    for(let i=0;i<14;i++) oval(-268+i*41,165-((i*51+phase*204)%204),7,7,'#ffffff77');
  }
  if(key==='snow') {
    oval(182,58,78,82,cream,ink); oval(182,-55,57,57,cream,ink);
    block(122,-120,120,17,7,ink);block(143,-170,78,54,5,ink);
    oval(164,-61,5,5,ink);oval(200,-61,5,5,ink);path([180,-45,143,-40,180,-35],berry);
    block(132,-8,100,21,10,berry);
  }
  const travel = ['crossing','gate','zoo','bridge'].includes(key);
  const bob = Math.sin(t*2);
  function actor(id,slot) {
    if(!id || (key==='pumpkin'&&progress<1.8) || (key==='crossing'&&!slot&&!index)) return;
    const single = !cast[1] || !cast[0];
    const x = key==='pumpkin'?0:key==='snow'?slot?0:-147:travel?
      (slot?1:-1)*79+(progress-1.5)*99:single?-103: (slot?1:-1)*(142-16*index);
    const zoom = (slot ? 1.02 : 1.13) * (index===1?1.13:1);
    const bounce = key==='leaves'&&last&&slot?94*Math.sin(phase*Math.PI):
      (travel||key==='rain'||key==='power'&&last)?11*Math.abs(bob):3*bob;
    ctx.save();
    ctx.translate(x,key==='pumpkin'? 0:112);
    oval(0,0,80*zoom,14,'#30264b40');
    ctx.translate(0,-92*zoom-bounce);
    ctx.rotate(.04*Math.sin(t+slot*3));
    ctx.scale((slot?-1:1)*zoom,zoom);
    paintActor(ctx,id,phase);
    if(key==='scarf'&&!slot) block(-49,20,98,21,9,index?berry:'#778391');
    if(key==='snow'&&!slot) {
      oval(0,53,64,47,cream,ink);
      if(index) { block(-54,9,108,19,9,berry);block(-63,-100,126,14,6,ink);block(-40,-146,80,46,5,ink); }
    }
    ctx.restore();
  }
  cast.forEach(actor);
  ctx.save();
  const lift = Math.sin(t)*5;
  switch(key) {
    case 'kite': {
      const y=60-93*progress, x=-15+30*Math.sin(t);
      path([-85,32,0,72,x,y+46],null,ink,3);
      path([x,y-60,x+48,y-10,x,y+56,x-48,y-10],berry);
      path([x,y-60,x+48,y-10,x,y+56],sun);
      break;
    }
    case 'toys': case 'beach':
      for(const i of [-1,1]){
        const x=68*i;
        oval(x+(index?0:i*100),index?106-100*(last?0:1-p):159,24,24,i===1?sun:berry,ink);
        block(x-52,113,104,64,15,i===1?teal:'#3087c7');
        block(x-57,106,114,17,7,cream);
      }
      if(key==='beach'&&last) for(const i of [-1,1]) path([i*82-38,-162+lift,i*82,-145,i*82+38,-162+lift],null,ink,8);
      break;
    case 'scarf': case 'book': case 'gallery':
      ctx.translate(0,126+lift);
      for(const i of [-1,1]) path([0,0,i*91,-18,i*91,52,0,70],cream);
      if(key==='scarf') path([0,0,-15,21,12,40,0,70],null,last?berry:ink);
      if (key==='book') {
        oval(0,-230,42,40,ink);
        for(const i of [-1,1]) oval(i*19,-282,13,42,ink,null,.2*i);
      }
      break;
    case 'leaves':
      for(let i=0;i<22;i++) oval((i*67)%190-95,142-(i*19)%57+lift,24,12,[berry,sun,'#bb6427'][i%3],ink,i);
      if(last) for(const i of [-1,0,1]) oval(110+i*22,-56-94*Math.sin(phase*Math.PI),12,25,berry,ink,.4*i);
      break;
    case 'bone':
      for(let i=0;i<6;i++) oval(-35+i*37,170-i*13,7,5,'#714828');
      ctx.translate(112,-42+lift);ctx.rotate(-.28);
      block(-67,-21,134,42,12,cream);
      for(const i of [-1,1]) for(const j of [-1,1]) oval(i*63,j*17,20,20,cream,ink);
      break;
    case 'power':
      block(-83,106,166,64,16,ink);
      for(const i of [-1,0,1]) block(48*i-16,119,32,38,3,i<index?'#7dea7d':berry,null);
      break;
    case 'bowl':
      for(let i=0;i<6;i++) oval(99+14*Math.sin(i+t),74-61*(3-progress)+i*8,54,20,sun,'#c86c29',.5*Math.sin(t+i));
      block(10,80,183,78,36,'#4589bc');block(-1,76,205,19,9,cream);
      break;
    case 'pumpkin': {
      for(const i of [-1,1,0]) oval(i*65,64,77,87,i?'#ed6427':'#ff972e',ink);
      const opened=Math.min(1,Math.max(0,progress-1));
      ctx.translate(-154*opened,-16-150*opened+lift);
      ctx.rotate(-.55*opened);
      block(-9,-37,18,41,6,teal); oval(0,0,101,24,sun,ink);
      break;
    }
    case 'rain':
      for(const i of [-1,1]) {
        for(let j=0;j<2;j++) oval(i*114,127,66+(p+j)*28,10+(p+j)*9,null,cream);
        for(const j of [-1,1]) block(i*114+j*21-18,78-lift*j,36,37,8,sun);
      }
      break;
    case 'train':
      ctx.translate(last?-190+380*p:0,117);
      block(-62,-52,124,65,6,index?berry:ink);
      block(-54,-43,108,31,3,'#98e7ea',null);
      if(index) for(const i of [-1,1]) oval(35*i,12,18,18,sun,ink);
      break;
    case 'bubble': {
      for(let i=0;i<8;i++) oval(106+54*Math.cos(i*Math.PI/4),39+54*Math.sin(i*Math.PI/4),33,23,sun,ink,i*Math.PI/4);
      oval(106,39,39,39,'#a94c32',ink);
      if(last && p>=.26){
        for(let i=0;i<10;i++){
          const angle=i*Math.PI/5;
          oval(106+Math.cos(angle)*p*134,39+Math.sin(angle)*p*134,7,7,cream);
        }
      } else {
        ctx.translate(-160+81*progress,-61+lift);
        oval(0,0,74,74,'#f3fff477',cream);rainbow(0,17,60); oval(-29,-37,13,6,cream);
      }
      break;
    }
    case 'volcano':
      for(let i=-3;i<=3;i++) path([0,18,i*26,-100*index+lift*i],null,i%2?berry:sun,12);
      path([-112,155,-31,7,31,7,112,155],'#934242');
      path([-47,28,-31,7,31,7,47,28,25,20,11,47,-6,20,-24,36],sun);
      break;
    case 'cone':
      for(const i of [-1,1]) {
        const x=i*68;
        path([x-36,66,x+36,66,x,162],'#dc8349');
        oval(x,53,42,44-progress*6,'#ff9dba',ink);
        oval(x+27*i,73+p*93,7,10,'#ff9dba');
      }
      if(index) block(-136,163,272,19,8,cream);
      break;
    case 'fish':
      if(index!==1) {
        block(-227,-130,111,71,12,ink);
        block(-206,-148,52,25,6,ink);
        oval(-169,-96,24,24,'#57afb8',cream);
        if(!index && phase<.12) oval(-120,-126,20,20,cream);
      }
      ctx.translate(136-96*index+61*Math.sin(t)/(index+1),16+lift);
      path([52,0,126,-62,126,62],sun);
      oval(0,0,90,63,'#adf3e9',ink);
      oval(-42,-12,14,14,ink);oval(-46,-16,4,4,cream);oval(20,15,35,14,'#56b8ba',ink,.44);
      break;
  }
  ctx.restore();
  for (let i=0;i<8;i++){
    const x=(i*167)%538-246, y=-116-Math.cos(t+i)*25-(i*73)%130;
    const r=3+(1+Math.sin(i+t))*3;
    path([x,y-r*1.7,x+r*.4,y-r*.4,x+r,y,x+r*.4,y+r*.4,x,y+r*1.7,x-r*.4,y+r*.4,x-r,y,x-r*.4,y-r*.4],cream,null);
  }
  ctx.restore();
}

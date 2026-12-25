export const movements=['auto','still','push','pull','left','right','rise','drop','hand','zoom','turn','whip','custom'];
export const layouts=['full','duo','strip','quad','mirror','instant','pair','tiles'];
export const looks={
  clean:'',bw:'grayscale(1)',gold:'sepia(.33) saturate(1.35)',cool:'hue-rotate(15deg) saturate(.85)',
  film:'sepia(.22) contrast(.84) brightness(1.1)',retro:'contrast(1.28) saturate(1.4) sepia(.16)',
  stage:'contrast(1.13)',noir:'grayscale(1) contrast(1.55)',dream:'blur(1.6px) brightness(1.08)',
  bright:'brightness(1.22) contrast(.9)',low:'brightness(.74) contrast(1.18)',
};

export function readCamera(value) {
  if (!value || typeof value!=='object') return {};
  const clean={};
  if (movements.includes(value.move)) clean.move=value.move;
  if (layouts.includes(value.layout)) clean.layout=value.layout;
  if (typeof value.look==='string' && Object.hasOwn(looks,value.look)) clean.look=value.look;
  if (value.blend===true) clean.blend=true;
  if (value.flip===true) clean.flip=true;
  for(const id of ['x','y','z','light','contrast','colour']){
    const n=value[id];
    const lo=id==='z'?100:0;
    const hi=id==='z'?250:id==='x'||id==='y'?100:200;
    if(Number.isInteger(n) && n>=lo && n<=hi) clean[id]=n;
  }
  return Object.values(clean).length?{camera:clean}:{};
}

export function framing(scene,phase,video) {
  const camera=scene.camera || {};
  const t=phase*phase*(3-2*phase);
  let z=(scene.zoom??100)/100, x=(scene.horizontal??50)/100, y=(scene.vertical??50)/100, roll=0;
  switch(camera.move){
    case 'custom':
      z+=((camera.z??130)/100-z)*t;
      x+=((camera.x??50)/100-x)*t;
      y+=((camera.y??50)/100-y)*t;
      break;
    case 'push':z*=1+.32*t;break;
    case 'pull':z*=1.32-.32*t;break;
    case 'left':z*=1.25;x=1-t;break;
    case 'right':z*=1.25;x=t;break;
    case 'rise':z*=1.3;y=1-t;break;
    case 'drop':z*=1.3;y=t;break;
    case 'hand':z*=1.12;x=.5+.07*Math.sin(phase*23);y=.5+.05*Math.sin(phase*17);roll=.009*Math.cos(phase*15);break;
    case 'zoom':z*=1+.3*Math.sin(Math.PI*phase)**2;break;
    case 'turn':z*=1.35;x=y=.5;roll=(t-.5)*.24;break;
    case 'whip':z*=1.38;x=.5+Math.tanh((phase-.5)*12)*.5;break;
    case 'still':break;
    default: if(!video) z*=1+.06*phase;
  }
  return {z,x,y,roll};
}

export function drawSource(ctx,scene,index,phase,pictures) {
  const {width:w,height:h}=ctx.canvas;
  const cam=scene.camera || {};
  const treatment=[looks[cam.look],cam.light!==undefined && 'brightness('+cam.light+'%)',
    cam.contrast!==undefined && 'contrast('+cam.contrast+'%)',cam.colour!==undefined && 'saturate('+cam.colour+'%)'].filter(Boolean).join(' ');
  const base=pictures[index];
  const panel=(n,x,y,width,height,reverse=false,angle=0,paper=0)=>{
    const other=pictures[(index+n)%pictures.length];
    const image=other && (!other.videoWidth || other===base) ? other : base;
    const iw=image.videoWidth||image.width, ih=image.videoHeight||image.height;
    const crop=framing(scene,phase,!!image.videoWidth);
    const scale=Math.max(width/iw,height/ih)*crop.z;
    const sw=iw*scale,sh=ih*scale;
    ctx.save();
    ctx.translate(x+width/2,y+height/2);ctx.rotate(angle);
    if(paper){
      ctx.fillStyle='#fffaf0';ctx.fillRect(-width/2-paper,-height/2-paper,width+2*paper,height+4*paper);
    }
    ctx.beginPath();ctx.rect(-width/2,-height/2,width,height);ctx.clip();
    ctx.rotate(crop.roll);
    if(!!cam.flip!==reverse) ctx.scale(-1,1);
    if(treatment) ctx.filter=treatment;
    ctx.drawImage(image,-width/2+(width-sw)*crop.x,-height/2+(height-sh)*crop.y,sw,sh);
    ctx.restore();
  };
  const gap=Math.min(w,h)*.009;
  if(cam.layout==='mirror'){
    panel(0,0,0,w/2,h);panel(0,w/2,0,w/2,h,true);
  } else if(cam.layout==='instant' || cam.layout==='pair'){
    const pair=cam.layout==='pair';
    const pw=Math.min(w*(pair ? .53 : .77),h*.72),ph=Math.min(pw*1.14,h*.7);
    panel(0,w*(pair ? .34 : .5)-pw/2,h*.44-ph/2,pw,ph,false,-.07,gap*2);
    if(pair) panel(1,w*.66-pw/2,h*.52-ph/2,pw,ph,false,.09,gap*2);
  } else if(['duo','strip','quad','tiles'].includes(cam.layout)) {
    const count=cam.layout==='duo'?2:cam.layout==='strip'?3:cam.layout==='quad'?4:9;
    const columns=count>3?Math.sqrt(count):w>h?count:1;
    const rows=count/columns, pw=(w-gap*(columns-1))/columns,ph=(h-gap*(rows-1))/rows;
    for(let n=0;n<count;n++)panel(n,(n%columns)*(pw+gap),Math.floor(n/columns)*(ph+gap),pw,ph);
  } else panel(0,0,0,w,h);
  if(cam.look==='stage'||cam.look==='retro'){
    const shade=ctx.createRadialGradient(w*.5,h*.44,0,w*.5,h*.44,Math.max(w,h)*.67);
    shade.addColorStop(0,'#00000000');shade.addColorStop(.4,'#00000000');shade.addColorStop(1,cam.look==='stage'?'#020413ed':'#12072a70');
    ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
  }
}

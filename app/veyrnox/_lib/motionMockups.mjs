export const mockups = ["sticker","paper","magazine","notebook","stationery","poster","tablet","candle","phone","cup","tote","banner","invite","billboard","box","business","bag","postcard","brand","brochure","mug"];
export const mockSizes = {mockSquare:[1600,1600],mockWide:[1920,1280],mockTall:[1440,1800]};

export function renderMockup(c, art, { product, background, surface, contain, scale, rotation }) {
  const { width, height } = c.canvas;
  const unit = Math.min(width,height)/1000;
  c.save();
  c.fillStyle=background;
  c.fillRect(0,0,width,height);
  const light=c.createLinearGradient(0,0,width,height);
  light.addColorStop(0,'#ffffff5c');light.addColorStop(.5,'#ffffff08');light.addColorStop(1,'#00000035');
  c.fillStyle=light;c.fillRect(0,0,width,height);
  c.translate(width/2,height/2);c.scale(unit,unit);
  c.rotate(rotation*Math.PI/180);
  const ink='#191c26';
  function slab(x,y,w,h,r,fill,shadow=false) {
    c.save();
    if (shadow) {c.shadowColor='#10122352';c.shadowBlur=32*unit;c.shadowOffsetY=18*unit;c.shadowOffsetX=12*unit;}
    c.fillStyle=fill;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();c.restore();
  }
  function face(x,y,w,h,r=0,shade=true) {
    c.save();
    c.beginPath();c.roundRect(x,y,w,h,r);c.clip();
    const ratio=(contain?Math.min:Math.max)(w/art.width,h/art.height)*scale/100;
    const aw=art.width*ratio,ah=art.height*ratio;
    c.drawImage(art,x+(w-aw)/2,y+(h-ah)/2,aw,ah);
    if(shade) {
      const shine=c.createLinearGradient(x,y,x+w,y+h);
      shine.addColorStop(0,'#ffffff36');shine.addColorStop(.46,'#ffffff06');shine.addColorStop(1,'#00000017');
      c.fillStyle=shine;c.fillRect(x,y,w,h);
    }
    c.restore();
  }
  function side(points,color) {
    c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=color;c.fill();
  }
  function bend(x,y,w,h,thickness,color) {
    c.save();c.strokeStyle=color;c.lineWidth=thickness;
    c.beginPath();c.moveTo(x,y);c.bezierCurveTo(x,y-h,x+w,y-h,x+w,y);c.stroke();c.restore();
  }
  function card(x,y,w,h,angle=0,margin=0,r=3) {
    c.save();c.translate(x,y);c.rotate(angle);
    slab(-w/2,-h/2+5,w,h,r,'#00000022',true);
    slab(-w/2,-h/2,w,h,r,surface);
    face(-w/2+margin,-h/2+margin,w-2*margin,h-2*margin,Math.max(0,r-margin));
    c.restore();
  }
  if(product==='phone' || product==='tablet' || product==='notebook') {
    const laptop=product==='notebook';
    const w=laptop?812:product==='phone'?384:600;
    const h=laptop?502:780;
    const x=-w/2,y=-h/2-(laptop?22:0),r=laptop?24:product==='phone'?62:38;
    slab(x-4,y-4,w+8,h+8,r+4,'#9ba0ac',true);
    slab(x,y,w,h,r,ink);slab(x+13,y+13,w-26,h-26,r-13,surface);
    face(x+13,y+13,w-26,h-26,r-13);
    if(laptop) {
      slab(-454,y+h,908,31,13,'#bbc4ce',true);slab(-80,y+h,160,11,6,'#797f88');
    } else if(product==='phone') {
      slab(-52,y+23,104,27,16,'#060710');slab(-48,y+h-32,96,5,3,'#ffffffba');
    }
  } else if (['cup','candle','mug'].includes(product)) {
    const mug=product==='mug',jar=product==='candle',takeout=product==='cup';
    const w=mug?444:jar?452:468,h=takeout?590:440,x=-w/2-(mug?52:0),y=-h/2+20;
    if(mug) {
      c.save();c.translate(x+w-20,-85);c.rotate(Math.PI/2);
      bend(0,0,240,184,48,surface);c.restore();
    }
    if(takeout){
      side([[x,y],[x+w,y],[x+w-64,y+h],[x+64,y+h]],surface);
      slab(x-14,y-38,w+28,58,16,ink,true);slab(x-26,y-5,w+52,28,10,'#282b36');
    } else {
      slab(x,y,w,h,28,surface,true);
      if(jar) slab(x-4,y-25,w+8,59,15,'#ac8348',true);
      else {slab(x,y-14,w,37,20,surface);slab(x+15,y-5,w-30,20,10,'#211512');}
    }
    const inset=takeout?63:24;
    face(x+inset,y+h*.19,w-2*inset,h*.64,8,false);
    const curve=c.createLinearGradient(x,y,x+w,y);
    for(const [at,colour] of [[0,'#09091555'],[.24,'#ffffff48'],[.52,'#ffffff00'],[.86,'#10122433'],[1,'#06071055']]) curve.addColorStop(at,colour);
    if(takeout) side([[x,y+23],[x+w,y+23],[x+w-64,y+h],[x+64,y+h]],curve);
    else slab(x,y+26,w,h-26,22,curve);
  } else if (product==='tote'||product==='bag') {
    const tote=product==='tote';
    bend(-118,-165,236,300,tote?32:13,tote?surface:ink);
    if(!tote)side([[290,-180],[365,-242],[365,306],[290,368]],'#513a2d');
    slab(-290,-180,580,548,tote?30:2,surface,true);
    slab(-286,-151,572,4,2,'#00000019');
    face(-222,-98,444,392,1);
    if(tote)for(const x of [-134,102])slab(x,-180,32,65,3,'#00000010');
  } else if(product==='box') {
    side([[-325,-235],[-164,-345],[335,-345],[176,-235]],surface);
    side([[176,-235],[335,-345],[335,199],[176,310]],surface);
    side([[176,-235],[335,-345],[335,199],[176,310]],'#0000003d');
    slab(-325,-235,501,545,1,surface,true);face(-325,-235,501,545);
    c.save();c.transform(.316,-.22,0,1,176,-235);face(0,0,500,545);slab(0,0,500,545,0,'#00000047');c.restore();
  } else if(product==='billboard'||product==='banner') {
    if(product==='billboard'){
      slab(-36,82,72,364,3,ink);slab(-438,-296,876,474,4,ink,true);face(-422,-280,844,442);
      slab(-456,176,912,16,4,ink);
    } else {
      c.save();c.lineWidth=5;c.strokeStyle=ink;c.beginPath();c.moveTo(-250,-311);c.lineTo(0,-430);c.lineTo(250,-311);c.stroke();c.restore();
      card(0,30,548,680,0,12);slab(-299,-325,598,22,7,'#885837');slab(-299,362,598,22,7,'#885837');
    }
  } else if(product==='brand'||product==='stationery') {
    card(-103,-56,504,660,-.09,25);card(194,85,352,228,.14,9,8);card(55,267,364,208,-.03,7,7);
    if(product==='brand') card(246,-210,260,260,.07,14,130);
  } else if(product==='magazine'||product==='brochure') {
    const w=product==='magazine'?562:814,h=product==='magazine'?732:520;
    slab(-w/2+12,-h/2+10,w,h,4,'#d4d5cf',true);card(0,0,w,h);
    for(const x of product==='magazine'?[-w/2+13]:[-w/6,w/6]) {
      const fold=c.createLinearGradient(x-18,0,x+16,0);
      fold.addColorStop(0,'#00000000');fold.addColorStop(.48,'#0000003d');fold.addColorStop(.52,'#ffffff42');fold.addColorStop(1,'#ffffff00');
      slab(x-18,-h/2,34,h,0,fold);
    }
  } else if(product==='sticker') {
    card(0,0,594,594,-.14,22,297);
  } else if(product==='business') {
    card(-60,-105,556,316,-.12,10,13);card(68,120,556,316,.085,10,13);
  } else if(product==='invite') {
    slab(-300,-165,600,495,10,'#bd906e',true);
    side([[-300,-165],[0,-373],[300,-165]],'#d5af8d');
    card(0,-44,420,570,-.08,24);
    side([[-300,16],[0,151],[300,16],[300,330],[-300,330]],'#d7b695');
  } else if(product==='poster') {
    slab(-310,-406,620,812,2,ink,true);card(0,0,582,774,0,30);
  } else if(product==='postcard') card(0,0,725,480,-.08,28);
  else card(0,0,552,772,.04,32);
  c.restore();
}

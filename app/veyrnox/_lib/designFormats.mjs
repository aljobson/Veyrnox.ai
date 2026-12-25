import { renderMockup } from './motionMockups.mjs';

// Output sizes are local canvas pixels. An AI draft requests the nearest
// supported composition only, and has its own price and resolution in Create.
import { designRecords } from '../../../lib/i18n/messages/motion/workshop.mjs';
export const designs = designRecords;
export const colourFields = ['accent','background','ink'];
export const photoFields = ['zoom','light','x','y'];

export function designBrief(design, title, detail, accent) {
  const ratio = design.w / design.h;
  return {
    aspect: ratio > 1.55 ? '16:9' : ratio < 0.7 ? '2:3' : ratio > 1 ? '4:3' : ratio < 1 ? '4:5' : '1:1',
    prompt: ['Create an original '+design.label.toLowerCase()+' design.',
      'Use strong visual hierarchy, generous margins and a restrained palette with '+accent+' accents.',
      title && 'Headline: '+title, detail && 'Supporting text: '+detail,
      design.id==='plan' && 'Draw an illustrative concept, never a construction drawing.'].filter(Boolean).join(' '),
  };
}

export function paintDesign(c, design, {title,detail,accent,ink,background,photos,zoom,light,x,y}) {
  const {id,w,h}=design;
  c.clearRect(0,0,w,h);
  c.save();
  const u=Math.min(w,h);
  const box=(x,y,a,b,color)=>{
    c.fillStyle=color;
    c.fillRect(x*w,y*h,a*w,b*h);
  };
  function disc(x,y,r,color){
    c.beginPath();c.arc(x*w,y*h,r*u,0,Math.PI*2);c.fillStyle=color;c.fill();
  }
  function text(value,x,y,size,color,align='center',width=.84,weight=800) {
    if (!value) return;
    c.save();
    c.textAlign=align;c.textBaseline='middle';
    c.font=weight+' '+(size*u)+'px system-ui, sans-serif';
    c.fillStyle=color;
    c.fillText(value,x*w,y*h,w*width);
    c.restore();
  }
  function photo(left,top,width,height,n=0) {
    c.save();
    c.beginPath();c.rect(left*w,top*h,width*w,height*h);c.clip();
    const image=photos[n] || photos[0];
    if (image) {
      const factor=Math.max(w*width/image.width,h*height/image.height)*zoom/100;
      const a=factor*image.width,b=factor*image.height;
      c.filter='brightness('+light+'%)';
      c.drawImage(image,left*w+(w*width-a)*x/100,top*h+(h*height-b)*y/100,a,b);
    } else {
      box(left,top,width,height,accent);
      disc(left+.78*width,top+.33*height,.38*width,background);
      disc(left+.15*width,top+.84*height,.46*width,ink);
      disc(left+.15*width,top+.84*height,.23*width,accent);
    }
    c.restore();
  }
  function plate(){
    box(0,0,1,1,background);
    disc(.5,.35,.2,accent);
    text(title,.5,.66,.13,ink);text(detail,.5,.81,.055,ink);
  }
  function roundPhoto(){
    c.save();c.beginPath();c.arc(w/2,h/2,u*.48,0,Math.PI*2);c.clip();
    photo(0,0,1,1);
    c.restore();
  }
  const lines=detail.split('\n').slice(0,7);
  if(!['overlay','avatar','sticker','logo','signature'].includes(id))box(0,0,1,1,background);
  switch (id) {
    case 'crop': photo(0,0,1,1); break;
    case 'overlay': case 'signature': {
      const top=id==='overlay'?.67:.04;
      const size=id==='overlay'?.25:.92;
      box(.03,top,.75,size,background);box(.03,top,.012,size,accent);
      text(title,.07,top+size*.36,size*.35,ink,'left',.66);
      text(detail,.07,top+size*.74,size*.19,ink,'left',.66,500);
      break;
    }
    case 'mockup': case 'tote': {
      const art=document.createElement('canvas');art.width=art.height=1200;
      paintDesign(art.getContext('2d'),{id:'print',w:1200,h:1200},{title,detail,accent,ink,background,photos,zoom,light,x,y});
      renderMockup(c,art,{product:id==='mockup'?'box':'tote',background:accent,surface:'#fffaf1',contain:true,rotation:0,scale:95});
      break;
    }
    case 'print': if(photos[0])photo(0,0,1,.54);
      else disc(.5,.3,.2,accent);
      text(title,.5,.68,.12,ink);text(detail,.5,.84,.048,ink);break;
    case 'avatar': case 'sticker':
      roundPhoto();
      if(id==='sticker'||!photos[0]){
        box(.12,.41,.76,.18,background);text(title,.5,.5,.12,ink,'center',.7);
      }
      break;
    case 'logo': {
      const initials=title.trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('').toUpperCase();
      disc(.5,.43,.37,accent);text(initials,.5,.43,.32,background);
      text(title,.5,.9,.064,ink);break;
    }
    case 'plan': {
      box(.08,.16,.84,.69,ink);box(.09,.174,.82,.66,background);
      box(.33,.17,.01,.31,ink);box(.33,.6,.01,.24,ink);
      box(.09,.52,.12,.014,ink);box(.27,.52,.07,.014,ink);
      box(.73,.17,.01,.34,ink);box(.73,.51,.1,.014,ink);
      box(.41,.26,.2,.09,accent);box(.41,.35,.06,.11,accent);
      box(.13,.24,.14,.2,accent);box(.57,.58,.22,.12,accent);
      text(title,.5,.08,.062,ink);text(detail,.5,.92,.041,ink);break;
    }
    case 'pattern':
      for(let i=0;i<6;i++)for(let j=0;j<6;j++){
        const a=(i+.5)/6,b=(j+.5)/6;
        if(photos[0])photo(a-.07,b-.07,.14,.14);
        else {disc(a,b,.067,(i+j)%2?ink:accent);text(title,a,b,.035,background,'center',.12);}
      }
      break;
    case 'brochure':
      for(let i=0;i<3;i++){
        const left=i/3;
        photo(left+.015,.04,.303,.58,i);
        text(lines[i],left+1/6,.75,.063,ink,'center',.28);
        text(title,left+1/6,.9,.031,accent,'center',.28);
      }
      break;
    case 'menu':
      text(title,.5,.13,.11,ink);box(.1,.22,.8,.009,accent);
      lines.forEach((line,i)=>text(line,.5,.31+i*.09,.05,ink,'center',.78,500));break;
    case 'meme':
      photo(0,.15,1,.7);text(title,.5,.075,.085,ink);text(detail,.5,.922,.085,ink);break;
    case 'collage':
      photo(.03,.03,.55,.73);photo(.6,.03,.37,.355,1);photo(.6,.405,.37,.355,2);
      text(title,.5,.84,.078,ink);text(detail,.5,.93,.036,ink);break;
    case 'name': case 'certificate': case 'label':
      box(.025,.04,.95,.92,accent);box(.037,.058,.926,.884,background);
      if(id==='name'){box(.04,.06,.92,.26,accent);text(detail,.5,.19,.09,background);text(title,.5,.58,.23,ink);}
      else {disc(.5,.25,.1,accent);text(title,.5,.51,.135,ink);text(detail,.5,.72,.052,ink);}
      break;
    case 'ticket': case 'coupon':
      box(.74,0,.26,1,accent);text(title,.06,.4,.15,ink,'left',.63);text(detail,.06,.66,.064,ink,'left',.63);
      if(photos[0])photo(.77,.14,.2,.72);
      else for(let i=0;i<11;i++)box(.78+i*.017,.22,.004+(i%3)*.002,.56,background);
      break;
    case 'backdrop': case 'cover': case 'thumbnail':
      photo(0,0,1,1);box(0,0,1,1,'#00000052');
      if(id==='backdrop'){text(title,.05,.12,.06,'white','left',.32);text(detail,.05,.2,.034,'white','left',.32);}
      else {text(title,.5,.45,id==='cover'?.21:.18,'white');text(detail,.5,.72,.068,'white');}
      break;
    case 'card': case 'postcard':
      photo(.04,.06,.43,.88);text(title,.735,.43,.105,ink,'center',.43);text(detail,.735,.61,.041,ink,'center',.43);break;
    case 'album': case 'book': case 'poster':
      photo(.04,.03,.92,.94);box(.04,.03,.92,.94,'#00000060');
      text(title,.5,id==='book'?.21:.52,.135,'white');text(detail,.5,.87,.047,'white');break;
    case 'invite': case 'game': case 'character':
      text(title,.5,.095,.095,ink);photo(.075,.18,.85,.57);box(.075,.75,.85,.015,accent);text(detail,.5,.87,.054,ink);break;
    case 'ad': case 'announcement': case 'flyer': case 'post':
      photo(0,0,1,.61);text(title,.06,.73,.099,ink,'left');
      box(.06,.825,.88,.11,accent);text(detail,.5,.88,.052,background);break;
    default: plate();
  }
  c.restore();
}

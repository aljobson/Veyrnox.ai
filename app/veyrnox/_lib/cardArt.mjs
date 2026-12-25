// Original line art. Paths are static, user type is always drawn with fillText.
const marks = {
  arch:'M27 79V40A23 23 0 0 1 73 40V79ZM36 78V42A14 14 0 0 1 64 42V78M50 53V76M44 76L39 59M56 76L61 59',
  coral:'M15 75H85M23 67A32 32 0 1 1 77 67',
  spray:'M20 32L10 26M19 40L7 39M75 61L90 55M74 70L87 74M68 78L69 86M25 78L54 69',
  facet:'M50 8L88 43L50 82L12 43ZM50 18L88 55L50 91L12 55Z',
  world:'M50 16A32 32 0 1 1 49.99 16M50 16C30 28 30 68 50 80C70 68 70 28 50 16M19 48H81M25 28Q50 40 75 28M25 68Q50 56 75 68M15 34A38 38 0 0 1 74 18',
  shoot:'M50 82V33M50 57Q20 59 17 30Q47 30 50 57ZM50 70Q80 68 83 40Q53 43 50 70ZM50 32Q40 22 50 13Q60 22 50 32Z',
  peak:'M50 9A39 39 0 1 1 49.99 9M16 66L43 27L72 70H21M53 42L65 30L85 61M34 40L43 45L48 37',
  coffee:'M20 39H66V50Q66 72 43 72Q20 72 20 50ZM67 41C90 35 88 58 66 58M18 78H77M38 31C48 24 31 22 40 14M51 31C61 24 44 22 53 14',
  room:'M17 78V30L50 13L83 30V78M17 30L32 37V76L17 78H83L69 76V37L83 30M32 37H69',
  ridge:'M9 70H91M13 61L32 36L42 45L58 23L89 62M32 36L26 57L39 52M58 23L50 55L65 46L76 62',
  leaf:'M50 79C12 77 7 32 32 19M50 79C88 77 93 32 68 19M50 79V40M50 64Q23 47 50 21Q77 47 50 64ZM21 36L12 25M21 55L10 49M79 36L88 25M79 55L90 49',
  tide:'M13 66Q32 56 50 66T87 66M13 75Q32 65 50 75T87 75',
  eclipse:'M50 12A36 36 0 1 1 49.99 12M14 48Q45 69 86 48M50 12Q24 48 50 84',
  lilac:'M14 62C2 25 80 5 87 37C96 71 27 91 14 62Z',
  west:'M18 20L50 12L82 20V55Q82 75 50 87Q18 75 18 55ZM27 42Q50 47 73 42M35 42L40 26L50 29L60 26L65 42M38 46Q39 56 44 59L31 68M62 46Q61 56 56 59L69 68M44 59L50 69L56 59',
  script:'M14 73C35 58 79 82 87 57M16 79Q39 70 57 76',
  paw:'M25 67C25 55 40 35 50 35C60 35 75 55 75 67C75 84 60 73 50 73C40 73 25 84 25 67Z',
  whisk:'M43 53L20 76Q20 85 28 84L51 61ZM43 53C26 27 72 6 82 20C95 34 74 76 51 61M46 55Q48 33 81 20Q67 54 49 58ZM26 78L32 72',
};
const initials = {coral:'Georgia',spray:'system-ui',facet:'sans-serif',room:'Georgia',tide:'Georgia',lilac:'Georgia',script:'cursive'};
function type(c,value,x,y,size,width,colour,face='system-ui',italic=false){
  c.fillStyle=colour;c.textBaseline='middle';c.textAlign='center';
  c.font=(italic?'italic ':'')+'bold '+size+'px '+face;
  c.fillText(value,x,y,width);
}
function logo(c,card,title,colour){
  const id=card.id;
  c.translate(0,-5);
  c.strokeStyle=colour;c.fillStyle=colour;c.lineWidth=id==='spray'?4:2;c.lineCap='round';c.lineJoin='round';
  const path=new Path2D(marks[id]);
  c.stroke(path);
  if(id==='paw')c.fill(path);
  const dots=id==='paw'?[[19,40,7],[37,22,8],[63,22,8],[81,40,7]]:id==='peak'?[[31,27,4]]:id==='world'?[[80,20,3]]:[];
  dots.forEach(([x,y,r])=>{c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();});
  const face=initials[id];
  if(face) type(c,Array.from(title.trim())[0]?.toUpperCase()||'',50,id==='room'?57:id==='tide'?37:48,
    id==='room'?24:id==='facet'?29:39,44,colour,face,['spray','lilac','script'].includes(id));
  type(c,title,50,97,8,88,colour,face||'system-ui');
}

function overlay(c,id,title,detail,colour) {
  const ink='#0e1729',paper='#f8fbff';
  function box(x,y,w,h,fill,r=1){
    c.fillStyle=fill;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
  }
  const left=['reader','guide','people','controls','market','phone','basket'].includes(id);
  const x=left?4:22;
  const y=['play','score','grid'].includes(id)?3:43;
  if(left){
    const phone=id==='phone';
    box(x-1,6,phone?21:34,34,ink,2);
    if(phone)c.clearRect(x,8,19,30);
    else if(id==='market'){
      for(let i=0;i<9;i++)box(x+2+i*3.2,35-[6,8,5,9,16,13,10,21,24][i],2,[6,8,5,9,16,13,10,21,24][i],i%3?colour:paper,.3);
    }else if(id==='people'){
      for(let i=0;i<4;i++)c.clearRect(x+(i%2)*16,7+Math.floor(i/2)*16,15,15);
    }else if(id==='reader'){
      box(x+1,9,29,28,paper);
      for(let i=0;i<8;i++)box(x+3,12+i*3,i===7?14:24,.7,i===3?colour:ink);
    }else if(id==='controls'){
      for(let i=0;i<4;i++){
        box(x+3,12+i*7,26,.8,paper);box(x+5+[10,5,17,3][i],11+i*7,2.8,2.8,colour);
      }
    }else{
      for(let i=0;i<3;i++){
        box(x+2,9+i*8,5,5,colour);type(c,String(i+1),x+4.5,11.5+i*8,3,4,ink);box(x+9,11+i*8,19-i*3,1,paper);
      }
      if(id==='basket')box(x+2,33,27,4,colour);
    }
  }
  const width=left?36:56;
  box(x,y,width,10,ink);
  if(id==='score'||id==='play'){
    box(x+28,y,28,10,colour);
    type(c,title,x+14,y+5,3.8,24,paper);type(c,detail,x+42,y+5,3.8,24,ink);
    if(id==='play')box(x,y+10,18,.8,colour);
  }else{
    box(x,y,1.5,10,colour);
    type(c,title,x+width/2,y+3.5,3.45,width-5,paper);
    type(c,detail,x+width/2,y+7.4,2,width-5,colour);
    if(id==='cinema')for(let i=0;i<12;i++)box(x+3+i*4.3,y-1.2,2.6,.7,paper);
    if(id==='recap'||id==='grid')for(let i=0;i<3;i++){
      const top=id==='grid'?14:37;
      box(x+i*19,top,18,5,i===0?colour:ink);type(c,'0'+(i+1),x+i*19+9,top+2.5,3,12,i===0?ink:paper);
    }
  }
}

export function paintCard(canvas,card,title,detail,colour) {
  const c=canvas.getContext('2d');
  c.clearRect(0,0,canvas.width,canvas.height);
  c.save();
  c.scale(canvas.width/100,canvas.width/100);
  if(card.group==='marks')logo(c,card,title,colour);
  else overlay(c,card.id,title,detail,colour);
  c.restore();
}

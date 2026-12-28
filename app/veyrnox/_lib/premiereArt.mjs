// Three camera beats per short. Logical stage centred on the action, with
// overscan for landscape, portrait and the cropped cards on Home.
export function paintPremiere(c, key, shot, phase) {
  const {width:w, height:h}=c.canvas;
  const k=Math.min(w,h)/600;
  const t=phase*2*Math.PI;
  const p=phase*phase*(3-2*phase);
  const progress=(shot+p)/3;
  const lift=Math.sin(t);
  const {sin,cos}=Math;
  const ink='#11233e', milk='#fff7db', snow='#deffff', red='#ee314d', green='#007c69', gold='#ffca59';
  const dance=['laser','lanterns','dancers','boutique','basket','platform'].includes(key);
  const day=['powder','penguin','morph','crane','mail','sled'].includes(key);
  const sky=c.createLinearGradient(0,0,0,h);
  const colours=dance?['#10092e','#603088','#170d38']:day?['#2b74ad','#9fecee','#ffecce']:['#102040','#265285','#ff9972'];
  colours.forEach((v,i)=>sky.addColorStop(i/2,v));
  c.save();
  c.fillStyle=sky;c.fillRect(0,0,w,h);
  c.translate(w/2,h*.465);c.scale(k,k);
  c.lineJoin=c.lineCap='round';
  function place(x,y,scale,angle,draw) {
    c.save();c.translate(x,y);c.rotate(angle);c.scale(scale,scale);draw();c.restore();
  }
  function fill(colour) {c.fillStyle=colour;c.fill();}
  function box(x,y,a,b,r,col) {c.beginPath();c.roundRect(x,y,a,b,r);fill(col);}
  function oval(x,y,a,b,col,angle=0) {c.beginPath();c.ellipse(x,y,a,b,angle,0,7);fill(col);}
  function path(points,col,weight) {
    c.beginPath();c.moveTo(points[0],points[1]);
    for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
    if(weight){c.lineWidth=weight;c.strokeStyle=col;c.stroke();}else fill(col);
  }
  function glow(x,y,r,col) {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,col+'ce');g.addColorStop(1,col+'00');oval(x,y,r,r,g);
  }
  function spark(x,y,s) {path([x,y-s,x+2,y-2,x+s,y,x+2,y+2,x,y+s,x-2,y+2,x-s,y,x-2,y-2],milk);}
  function tree(x,y,s,lit=false) {
    place(x,y,s,0,()=>{
      box(-6,-33,12,36,4,'#6b3e47');
      for(let i=0;i<3;i++){
        const b=-14-i*28, a=44-i*7;
        path([-a,b,0,b-69,a,b],i%2?'#007b70':'#094857');
        path([-a,b,0,b-69,a,b,a/3,b-18,0,b-8,-a/2,b-21],snow);
        if(lit)for(const j of [-1,1]) oval(j*(a/2-3),b-7,4,4,j===1?red:gold);
      }
      if(lit) spark(0,-141,14+4*lift);
    });
  }
  function house(x,y,s,lit=true) {
    place(x,y,s,0,()=>{
      box(-51,-65,102,67,4,'#a84a40');box(23,-103,15,50,2,ink);
      path([-63,-65,0,-116,63,-65],'#7b3042');
      path([-61,-62,0,-116,61,-62],snow,11);
      box(-10,-39,20,41,8,ink);oval(-4,-15,2,2,gold);
      for(const j of [-1,1]){
        if(lit)glow(j*32,-36,35,gold);
        box(j*32-10,-49,20,26,3,lit?gold:ink);
        path([32*j,-49,32*j,-23],ink,2);path([32*j-10,-36,32*j+10,-36],ink,2);
      }
      oval(0,-76,9,9,lit?gold:ink);
    });
  }
  function bow(x,y,s) {
    for(const j of [-1,1]){
      oval(x+j*24*s,y-12*s,29*s,15*s,red,j*-.55);
      oval(x+j*27*s,y-12*s,15*s,6*s,'#9a1737',j*-.55);
      path([x,y,x+j*32*s,y+46*s,x+j*10*s,y+38*s],'#bf1832');
    }
    oval(x,y,13*s,12*s,'#ff5567');
  }
  function gift(x,y,s,col=red,angle=0) {
    place(x,y,s,angle,()=>{
      box(-45,-35,90,72,5,col);box(-45,-30,90,14,0,'#31072845');
      box(-49,-40,98,18,4,col);box(-8,-40,16,77,2,gold);bow(0,-42,.69);
      path([-36,13,-16,13],milk,4);
    });
  }
  function person(x,y,s,col,step=0,reach=0,hat=true) {
    place(x,y,s,step*.055,()=>{
      for(const j of [-1,1]){
        const foot=j*(23+20*step);
        path([j*12,21,foot*.9+9,55,foot,91-Math.max(0,j*step)*21],ink,18);
        box(foot-12,84-Math.max(0,j*step)*21,34,14,6,milk);
        const end=48+step*15;
        path([j*20,-27,j*44,-9-reach*29,j*end,10-reach*81+j*step*20],col,19);
        oval(j*end,10-reach*81+j*step*20,12,13,gold);
      }
      box(-31,-45,62,80,20,col);box(-26,9,52,6,2,ink);
      oval(0,-68,34,36,'#572538');oval(1,-65,29,27,'#ffc490');
      for(const j of [-1,1])oval(j*11,-66,3,4,ink);
      path([-6,-54,0,-51,6,-54],ink,3);
      if(hat){
        path([-34,-83,-12,-125,28+5*lift,-115,32,-80],col);
        oval(28+5*lift,-115,11,11,milk);box(-36,-89,72,14,7,milk);
      }
      box(-32,-45,65,13,6,gold);box(9,-44,12,31,4,gold);
    });
  }
  function vehicle(x,y,s,col,kind=0) {
    place(x,y,s,0,()=>{
      const high=kind===1?43:kind===2?25:0;
      box(-94,-42-high,124,69+high,18,col);box(-87,-34-high,106,34+high,12,'#a2e9f9');
      box(-47,-39-high,9,45+high,3,col);box(-102,0,199,43,14,col);
      box(-97,28,195,10,4,'#861c39');box(74,7,25,13,4,milk);
      for(const j of [-1,1]){
        oval(j*61,39,22,22,ink);oval(j*61,39,11,11,milk);
        oval(j*61+5*cos(t*3),39+5*sin(t*3),3,3,ink);
      }
    });
  }
  function train(x,y,s) {
    for(let i=0;i<4;i++)place(x-i*s*99,y,s,0,()=>{
      box(-49,-38,94,60,8,i?green:red);box(-49,10,94,8,3,gold);
      for(let j=-1;j<=1;j++)box(24*j-10,-28,20,21,4,milk);
      for(const j of [-1,1])oval(j*30,24,10,10,ink);
    });
  }
  // Set and parallax layers.
  const sea=['penguin','beacon','window'].includes(key);
  const city=['goodbye','crane','motor'].includes(key);
  if(!dance){
    glow(149,-162,134,'#fff8c3');oval(149,-162,42,42,milk);
    for(let i=0;i<40;i++)spark((i*139)%775-380,-259+(i*97)%221,1.7+sin(t+i)*1.4);
    for(let i=-6;i<=6;i++){
      const x=i*128-44*progress;
      if(city){
        const height=105+92*cos(i*47);
        box(x,-height,115,300,1,ink);
        for(let j=0;j<13;j++)box(x+14+(j%4)*25,-height+12+25*Math.floor(j/4),12,14,2,j%3?gold:'#5581ab');
      } else {
        const y=33+110*sin(i*7);
        path([x-185,135,x,y-78,x+185,135],'#346287');
        path([x-54,y-17,x,y-78,x+54,y-17,x+12,y-36,x-12,y-23],snow);
      }
    }
    box(-800,94,1600,630,0,sea?'#056186':'#b1daef');
    if(sea){
      for(let i=0;i<42;i++)box((i*79)%820-420+9*sin(t+i),99+(i*51)%235,18+i%6*6,3,2,'#b8f8ff88');
    } else {
      oval(0,333,870,208,snow);
      for(const j of [-1,1])tree(j*270,156,1.1+.3*j);
    }
  }else{
    for(let i=-5;i<=5;i++)path([i*180,310,i*27,57],'#af78ff55',3);
    for(let i=0;i<8;i++)box(-800,65+i*i*6,1600,2,0,'#ecacff55');
    for(const j of [-1,1])path([j*148,-365,j*334,156,j*64+58*lift,156],'#fc42be29');
    glow(0,35,262,'#b53d96');
  }
  c.save();
  const zoom=[.9,1.09,1][shot]+p*.04;
  c.scale(zoom,zoom);
  oval(0,155,204,17,'#14214b38');
  switch(key){
    case 'chimney': {
      if(shot<2){
        box(-87,-29,174,311,8,'#a6472b');
        for(let i=0;i<6;i++)box(-83,12+i*49,166,6,4,'#f29868');
        const y=shot===0?-174+p*85:-88+p*200;
        gift(0,y,1.33,'#ac5f36',sin(t)*.08);
        box(-108,-45,216,43,10,'#da7442');box(-111,-49,222,14,7,milk);
      }else{
        house(0,153,2.68);
        gift(-37,80-p*18,1.9,'#b35727',.09);
        for(let i=0;i<5;i++)oval(-105+49*i,137,23,14,'#e29349',i*.1);
      }
      break;
    }
    case 'penguin':
      place(-123+235*progress,25+8*lift,1,lift*.08,()=>{
        oval(0,112,132,25,'#80c7e1');oval(0,103,132,23,snow);
        for(const j of [-1,1])oval(j*35,89,31,14,gold);
        oval(0,-14,86,112,ink);oval(0,10,69,88,milk);
        for(const j of [-1,1]){oval(j*25,-65,23,26,milk);oval(j*23,-65,6,8,ink);}
        path([-18,-50,20,-50,2,-29],gold);
        box(-80,-29,160,18,9,red);gift(8,32,1.04);
        for(const j of [-1,1])oval(j*62,22,21,53,ink,j*.65);
      });
      break;
    case 'powder':
      place(135*sin(progress*Math.PI*2),-52+150*progress,1.13,cos(progress*7)*.36,()=>{
        for(let i=0;i<20;i++)oval(-92-i*6,104-i*(1+sin(t+i))*3,7+i%7,6,milk);
        box(-133,92,266,21,11,red);person(0,0,1,green,lift*.34,.46);
        box(-37,-76,74,17,8,ink);box(-25,-74,29,6,2,snow);
      });
      break;
    case 'thread':
    case 'village':
      for(let i=-2;i<=2;i++) {
        if(key==='thread')tree(i*113,64,1.36,true);
        else house(i*113,62,.96,i<progress*7-3);
      }
      for(let i=0;i<90;i++){
        const x=-262+6*i, y=79+sin(t-i*.17)*22;
        glow(x,y,14,gold);oval(x,y,4,4,milk);
      }
      person((progress-.5)*300,61,.91,key==='thread'?green:red,sin(2*t),.9);
      break;
    case 'lanterns':case 'dancers':case 'laser':
      if(key==='lanterns')for(let i=-3;i<=3;i++){
        const x=75*i+sin(t+i)*15,y=-175+23*cos(i);
        path([75*i,-351,x,y],gold,2);glow(x,y,57,gold);box(x-15,y-22,30,44,8,red);oval(x,y+14,10,8,milk);
      }
      if(key==='laser'){
        for(let i=0;i<145;i++){
          const u=t-i/26;
          oval(172*sin(u),102*cos(u*2)-35,3+2*i/145,3,i%2?'#7ff9ff':'#ff83ed');
        }
        person(83*lift,33,1.45,'#d73294',lift,.6+.5*cos(t),false);
      } else for(const j of [-1,1]){
        const beat=key==='dancers'&&shot<2?t*2+j*1.1:t;
        person(j*101+20*sin(beat),23+Math.abs(sin(beat))*19,1.25,j<0?green:red,sin(beat),.58+.49*cos(beat),false);
      }
      break;
    case 'crane':
      box(-161,5,322,143,5,'#35b1ba');
      path([-161,5,0,-83,161,5],'#a7f9fc');
      for(let i=-2;i<=2;i++) {tree(61*i,138,.79);box(i*61-4,8,8,139,2,milk);}
      path([-161,5,0,-83,161,5,161,148,-161,148,-161,5,161,5],milk,9);
      path([-255,134,-255,-247,131,-247],gold,15);
      path([0,-247,0,-158+84*progress],ink,4);bow(0,-155+84*progress,2.1);break;
    case 'sled':case 'workshop':
      if(key==='workshop'){
        house(0,40,2.2);
        for(const j of [-1,1]){
          oval(j*142,-85,54,54,gold);oval(j*142,-85,47,47,milk);
          path([142*j,-118,142*j,-85,142*j+29*sin(t),-85-29*cos(t)],ink,6);
        }
      }else person(-123,-6,1.12,red,.2,.36);
      place(key==='sled'?53:progress*330-162,82+lift*2,1,0,()=>{
        box(-97,-25,194,44,8,'#8d3933');box(-96,-20,188,14,3,'#ffb268');
        for(const j of [-1,1]){
          if(key==='workshop'){oval(j*61,35,21,21,ink);gift(j*45,-61,.94,j>0?green:red);}
          else box(j*61,19,10,32,4,gold);
        }
        if(key==='sled'){path([-116,53,103,53,132,27],red,11);bow(0,-38,1.73-1.55*progress);}
      });break;
    case 'mitten':case 'antlers':
      oval(0,0,346,346,ink);oval(0,0,286,286,'#366c8a');
      for(const j of [-1,1])tree(167*j,108,1.23,true);
      if(key==='mitten'){
        person(-79+64*progress,26,1.39,red,lift*.4,.9);
        oval(-43+58*progress,-44,32,24,milk);
        box(104,-29+17*lift,56,89,25,green);oval(105,21+17*lift,14,26,green,-.48);box(97,49+17*lift,72,16,6,milk);
      }else place(0,-15+9*lift,1+progress*.21,0,()=>{
        for(const j of [-1,1]){
          path([j*42,-46,j*84,-100,j*88,-151],gold,13);
          path([j*57,-105,j*78,-86,j*133,-124],gold,13);
          oval(j*87,-26,41,19,'#dd8858',-j*.39);
        }
        oval(0,0,82,91,'#ad5b37');oval(0,33,49,40,'#ffca89');
        for(const j of [-1,1])oval(j*31,-12,7,9,ink);
        oval(0,22,21,16,red);gift(0,120,1.1,green);
      });break;
    case 'globe':case 'sphere':case 'bauble': {
      const ornament=key==='bauble';
      if(ornament){box(-4,-410,8,261,2,gold);box(-36,-189,72,39,6,gold);}
      else{box(-133,121,266,58,12,ink);box(-141,131,282,10,5,gold);}
      oval(0,-12,163,163,'#c8ffffca');
      c.save();c.clip();box(-192,-194,384,384,0,'#154779');
      if(ornament)c.rotate(Math.PI+lift*.09);
      oval(0,149,215,118,snow);
      for(let i=-2;i<=2;i++)tree(71*i,58,1.1+cos(i+t)*.16,true);
      if(key==='sphere')house(0,80,1.51,shot>0);
      if(key==='globe'){box(89,-22,87,133,42,ink);train(565*progress-180,51,.68);}
      for(let i=0;i<60;i++)oval((i*53)%357-178+sin(t+i)*15,(i*79+phase*180)%360-180,3,3,milk);
      c.restore();
      oval(-83,-101,47,12,'#ffffffaa',-.61);oval(132,26,6,49,'#ffffff99',.19);break;
    }
    case 'goodbye':
      train(910*progress-320,118,.96);person(-104,-32,.94,red,.04,.8+.2*lift);
      box(-309,50,340,24,3,ink);break;
    case 'morph':
      oval(0,134,206,61,ink);oval(0,116,206,52,milk);
      place(0,3,1.53,0,()=>{c.scale(.34+.66*Math.abs(cos(t/2)),1);vehicle(0,0,1,[red,green,gold][shot],shot);});
      break;
    case 'platform':
      train(107+124*p,-52,2.3);
      place(-104+202*p,62,1,0,()=>{
        c.save();c.scale(-1,-.32);c.translate(0,-416);c.globalAlpha=.36;person(0,0,1,red,sin(t*2),.32,false);c.restore();
        person(0,0,1,red,sin(t*2),.32,false);
      });break;
    case 'boutique':
      for(let i=-2;i<=2;i++) {
        const lead=i===shot-1;
        person(i*106,lead?27:1,lead?1.38:.86,[red,green,'#f56aa7','#687ce4',gold][i+2],lead?lift:.02,lead ? .52 : .05,false);
        if(lead)box(i*106+51,61,54,66,4,milk);
      }break;
    case 'beacon':case 'motor':
      if(key==='beacon'){
        path([74,86,94,-110,136,-110,158,86],milk);
        box(80,-133,70,44,7,red);glow(115,-112,67,gold);oval(115,-112,17,16,gold);
        path([115,-112,-356,-170+78*lift,-356,-70+78*lift],'#ffdb6144');
      }else for(let i=-2;i<=2;i++)house(122*i,71,1.1);
      oval(0,240,494,113,snow);
      place(-193+204*Math.min(1,progress*1.5),76+lift,1.13,0,()=>{
        vehicle(0,0,1,key==='beacon'?red:green,key==='beacon'?1:0);
        if(key==='motor') for(let i=0;i<2;i++)gift(-62+54*i,-71,.58);
      });break;
    case 'midnight':
      tree(-100,132,2.45,true);
      oval(87,115,66,35,'#df8349');
      place(134,96,1,0,()=>{
        oval(0,0,34,33,'#f79a58');
        // Ear tips and closed eyes relative to the centre of the cat's face.
        path([-32,-11,-23,-48,-4,-21,20,-49,31,-3],'#f79a58');
        for(const j of [-1,1])path([j*11-5,0,j*11+1,3,j*11+7,0],ink,3);
      });
      gift(-36,125,.87,green);gift(-6,-98+189*progress,1.02);break;
    case 'window':
      for(let i=-2;i<=2;i++)house(i*112,93,.83);
      for(let i=-2;i<4;i++)path([65*i,130,65*i+38,130,65*i+21,145],red);
      box(-300+600*progress,-550,1100,1100,0,'#d2f3ffac');
      box(-6,-422,12,855,0,ink);box(-810,-62,1620,15,0,ink);
      oval(-224+533*progress,37+41*lift,37,20,red,-.74);
      box(-305+533*progress,-48+41*lift,86,169,41,red);box(-311+533*progress,95+41*lift,96,35,9,milk);break;
    case 'market':
      path([-127,108,-274,35,-120,23,120,23,274,35,127,108],'#ffb574');
      for(let i=-1;i<=1;i++)house(127*i,38,progress*1.2+.03);
      box(-136,53,272,121,8,red);box(-16,53,32,121,0,gold);bow(0,99,1.1);break;
    case 'basket': {
      box(153,-173,20,250,3,milk);box(52,-111,121,9,4,red);
      path([58,-94,82,-35,129,-35,151,-94],milk,5);
      path([-16,141,22,68,60,141],gold);box(-24,138,91,10,3,milk);
      person(-143,40-67*Math.sin(Math.PI*p)*Number(shot===1),1,green,lift*.6,shot===1?1:.22,false);
      const x=shot===0?-71:shot===1?-71+174*p:104;
      const y=shot===0?116-105*Math.abs(sin(t)) :shot===1?11-p*152-149*sin(Math.PI*p):-141+257*p;
      oval(x,y,23,23,'#ff8056');path([x-22,y,x+22,y],ink,3);path([x,y-22,x,y+22],ink,3);
      break;
    }
    case 'mail':
      path([-174,20,0,-164,174,20],red);
      place(0,81-progress*151,1,lift*.13,()=>{
        oval(0,0,74,78,'#da884c');
        for(const j of [-1,1]){oval(j*26,-11,7,8,milk);path([j*22,96,j*95,39+28*lift],'#da884c',35);}
        path([-28,19,0,31,28,19],milk,6);bow(0,90,1);
      });
      box(-174,21,348,141,10,milk);path([-173,24,0,112,173,24],gold);oval(0,105,24,24,red);break;
    case 'evergreen':
      tree(0,143,2.45,true);
      for(const j of [-1,1]){
        person(j*166,54,1,red,lift*.08,.7+.25*lift);
        oval(j*85,7+32*lift,22,13,gold);path([j*67,2+32*lift,j*50,4+32*lift,j*67,8+32*lift],red);
      }
      break;
  }
  c.restore();
  for(let i=0;i<52;i++){
    const x=(i*401)%826-411+13*sin(t+i),y=(i*157+phase*123)%640-320;
    if(dance)spark(x,y,2.9+sin(t+i)*2);else oval(x,y,i%4+1,i%4+1,'#ffffffaf');
  }
  c.restore();
}

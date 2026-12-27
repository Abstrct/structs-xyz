/* Shieldwall • the emitter's four coils generate inverse pulses. */
import { clamp, seconds, type Brush, type Factory } from './station';
import { dot, glow, line, panel, poly, text } from './art';

const hot = '#ff819e', cold = '#65f8ef', ivory = '#edfdff', gold = '#ffd168';
const labels = ['↑ 100%', '↑ 50%', '↓ 50%', '↓ 100%'];
const levels = [2,1,-1,-2];
function wave(c: Brush, x: number, y: number, amplitude: number, color: string, w: number) {
  c.beginPath();
  for (let i=0; i<=48; i++) c.lineTo(x + w * i / 48,y - Math.sin(i * Math.PI / 24) * amplitude);
  c.lineCap = 'round';
  c.globalAlpha = .18; c.lineWidth = 10; c.strokeStyle = color; c.stroke();
  c.globalAlpha = 1; c.lineWidth = 3; c.stroke();
}
function city(c: Brush, health: number, t: number) {
  const sky = c.createLinearGradient(0,0,0,155);
  sky.addColorStop(0,'#040e27'); sky.addColorStop(.56,'#11387b'); sky.addColorStop(1,'#cc7083');
  c.fillStyle = sky; c.fillRect(0,0,480,164);
  for (let i=0; i<65; i++) dot(c,(i*431)%481,(i*19)%110,.4+i%2*.65,'#d8faffae');
  glow(c,391,68,94,'#9b7dff97'); dot(c,391,68,44,'#c8c8ff'); dot(c,383,61,41,'#233775');
  for (let i=0; i<32; i++) {
    const x = i*16, top = 85 + i*43%50;
    panel(c,x,top,18,161-top,'#212750','',0);
    line(c,x,top,x+14,top,'#eb98b6');
  }
  for (let i=-10;i<11;i++) {
    const x=240+i*25,y=68+Math.floor(Math.abs(i)*23.3)%54;
    poly(c,[x-12,161,x-12,y+13,x-4,y,x+8,y,x+12,y+7,x+12,161],'#091933','#344d74');
    line(c,x-4,y,x-4,y-10,'#0e2347');
    for (let j=0;j<4;j++) line(c,x-4,y+12+j*7,x+2,y+12+j*7,j%3?'#50bde8':'#ffc587',2.5);
  }
  c.save(); c.translate(240,160); c.scale(1,.51);
  c.beginPath(); c.arc(0,0,234,Math.PI,2*Math.PI); c.closePath();
  c.fillStyle=health<30?'#fb346533':'#08fff339'; c.fill();
  c.strokeStyle=health<30?hot:cold; c.lineWidth=4; c.stroke(); c.clip();
  for(let x=-240;x<260;x+=36) for(let y=-240;y<1;y+=42){
    c.beginPath();
    for(let n=0;n<7;n++) c.lineTo(x + (y%84 ? 18:0) + 21*Math.sin(n*Math.PI/3),y+21*Math.cos(n*Math.PI/3));
    c.strokeStyle='#acf9ff2b'; c.lineWidth=1.5; c.stroke();
  }
  glow(c,0,-216,65+Math.sin(t)*16,'#91fdffb2');
  c.restore();
}

export const create: Factory = ({ mode, random, sound }) => {
  let health=100, count=0, streak=0, perfect=0, best=0, select=0, age=100, pulse=0, flash='', bpm=92;
  const make = (n:number) => (random()<.5?-1:1)*(n<8||random()<.5?2:1);
  const queue=[make(0),make(1),make(2)];
  const guide=()=>mode==='practice'||count<8;
  return {
    score:0, tick:0, left:60*seconds(mode,360), done:false, buttons:labels,
    status:'Hold the glowing counter wave',
    get stats(): [string, number | string][]{return [['Perfect',perfect],['Top streak',best],['Shield',health+'%']];},
    step(c) {
      this.left--; age++;
      const held=c.held|c.press;
      select = c.down && c.y>=306 ? levels[clamp(Math.floor(c.x/120),0,3)]
        : c.dy ? -Math.sign(c.dy)*(held&1?1:2) : levels.find((_,i)=>held&(1<<i))??0;
      bpm=92+this.tick/60*(mode==='practice'?.25:.7);
      pulse+=bpm/7200;
      if(pulse>=1){
        pulse--; count++; age=0;
        const incoming=queue.shift()!;
        queue.push(make(count+2));
        const residual = Math.abs(incoming+select)/Math.abs(incoming);
        if(!residual){
          const bonus=3*Math.min(50,++streak);
          this.score+=bonus; perfect++; best=Math.max(best,streak);
          flash='Perfect  +'+bonus; sound('ping');
        } else {
          streak=0;
          health=Math.max(0,health-Math.min(4,2*residual));
          if (residual===.5) this.score++;
          flash=residual===.5?'Partial  +1':'Shield hit'; sound(residual===.5?'tick':'impact');
        }
        if (!health) this.done=true;
      }
      this.status=age<24?flash:guide()?'Hold '+labels[levels.indexOf(-queue[0])]+' at the gate':'Oppose the next pulse  /  ×'+Math.min(50,streak+1);
    },
    paint(c, reduced) {
      c.fillStyle='#060e21'; c.fillRect(0,0,480,540);
      city(c,health,reduced?0:this.tick/19);
      if(!reduced&&age<16) glow(c,240,70,155-age*6,streak?'#61ffdcaf':'#ff537a9c');
      panel(c,0,0,480,36,'#061627c9','',0);
      text(c,'SHIELD  '+health+'%',15,18,16,health<30?hot:ivory,'left');
      for(let i=0;i<20;i++) panel(c,152+i*10,13,8,10,i>=health/5?'#273952':health<30?hot:cold,'',1);
      text(c,'×'+Math.min(50,streak+1),464,19,21,gold,'right');
      panel(c,7,161,466,160,'#07152c','#436081',8);
      for(let i=25;i<470;i+=21) line(c,i,173,i,306,'#132d47',1);
      for(let i=178;i<310;i+=21) line(c,12,i,467,i,'#132d47',1);
      line(c,10,241,468,241,'#41617f');
      text(c,'INCOMING',20,183,15,hot,'left');
      text(c,'GATE',384,183,15,cold);
      panel(c,328,197,112,90,'#2eddd814','#60f7f58a',4);
      for(let i=2;i>=0;i--) {
        const x=334-(1-pulse+i)*153;
        wave(c,x,241,queue[i]*19,hot,100);
      }
      wave(c,334,241,select*19,cold,100);
      line(c,332,303,332+pulse*107,303,gold,4);
      text(c,Math.floor(bpm)+' BPM',21,301,15,ivory,'left');
      text(c,age<22?flash.toUpperCase():'COUNTER WAVE',240,353,23,age<22?(streak?cold:hot):ivory);
      levels.forEach((v,i)=>{
        const x=i*120+60, lit=select===v, target=guide()&&v===-queue[0];
        panel(c,x-55,383,110,139,lit?'#175980':'#0c223c',lit?ivory:target?gold:'#294567',8);
        if (lit||target) glow(c,x,443,63,lit?'#54dcff49':'#ffb33a4c');
        wave(c,x-37,439,v*16,lit?ivory:target?gold:cold,74);
        text(c,labels[i],x,493,19,target?gold:ivory);
        if(target) poly(c,[x-7,389,x+7,389,x,397],gold);
      });
    },
  };
};

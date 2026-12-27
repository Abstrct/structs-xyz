/* Hardshell • shuttle ore across a crater road. Weight changes inertia,
 * so a player can either rush a light load or read several impacts ahead. */
import { clamp, seconds, type Brush, type Factory } from './station';
import { dot, glow, line, panel, poly, text } from './art';

const night='#0b1930', gold='#ffd27c', mint='#6dffe1';
const road=403;
type Shot={ x:number; origin:number; kind:number; age:number; fly:number };

function backdrop(c: Brush, t: number) {
  const sky=c.createLinearGradient(0,0,0,410);
  sky.addColorStop(0,'#211742'); sky.addColorStop(.48,'#994064'); sky.addColorStop(.87,'#ff9057'); sky.addColorStop(1,'#ffcd86');
  c.fillStyle=sky; c.fillRect(0,0,480,540);
  glow(c,327,236,142,'#ff7e50'); dot(c,327,236,62,'#fff7be');
  for(let i=0;i<19;i++){
    const x=(i*327+t*(12+i%6))%720-150,y=45+i*71%212;
    poly(c,[x,y,x+30,y-4,x+95,y-4,x+126,y-7,x+177,y-8,x+121,y+1,x+27,y+3],i%3?'#ff8f878c':'#63224868');
  }
  for(let l=0;l<3;l++) {
    for(let i=0;i<10;i++){
      const x=i*72-73, y=232+Math.cos(i*9+l*4)*32+l*44;
      poly(c,[x-116,404,x-34,y+35,x,y,x+36,y+7,x+118,404],['#9c4d59','#61344f','#342840'][l]);
      poly(c,[x,y,x+35,y+7,x+56,y+52,x+21,y+20],'#ffc18a5c');
    }
  }
  for(const x of [58,109,396,419]){
    line(c,x-10,382,x,248,night,5); line(c,x+9,382,x,248,night,5);
    for (let i=0;i<5;i++) line(c,x-6,289+15*i,x+6,301+15*i,night,3);
    line(c,x-13,285,x+13,285,night,4);
    dot(c,x,247,3,'#ffdf82');
  }
  for(const dir of [1,-1]){
    c.save(); if(dir<0){c.translate(480,0);c.scale(-1,1);}
    poly(c,[0,298,63,298,88,325,88,411,0,411],night,'#ffac61',3);
    panel(c,0,326,80,83,'#274057'); panel(c,-5,344,80,62,'#080f22');
    for(let i=0;i<8;i++) poly(c,[i*10,329,i*10+6,329,i*10+1,338,i*10-5,338],gold);
    line(c,4,345,70,345,mint,3);
    c.restore();
  }
  text(c,'LOAD',35,315,15,ivory); text(c,'DROP',444,315,15,ivory);
  panel(c,0,405,480,135,'#101d33','',0);
  line(c,0,405,480,405,'#ffc585',4);
  for(let x=0;x<=480;x+=40) {
    poly(c,[x,416,x+32,416,x+16,437,x-16,437],'#334357');
    dot(c,x+12,422,2,'#8496a1');
  }
}
const ivory='#fff9da';
function truck(c: Brush, x: number, load:number, speed:number, t:number) {
  c.save(); c.translate(x,road);
  if(speed<0)c.scale(-1,1);
  for(let i=0;i<load;i++){
    panel(c,-27+i*13,-37,12,25,'#1e5573',mint,2); panel(c,-25+i*13,-34,8,14,mint,'',2);
  }
  poly(c,[-30,-17,8,-17,11,-29,24,-29,32,-16,32,-7,-30,-7],'#f78b38',night,2);
  poly(c,[14,-26,23,-26,27,-18,14,-18],mint,night);
  line(c,-27,-13,8,-13,'#ffda84',2);
  glow(c,31,-12,16,'#fff592cd'); dot(c,31,-12,2,ivory);
  for(const a of [-21,-8,21]){
    dot(c,a,-6,8,night,'#59677b'); dot(c,a,-6,4,'#acb9bf'); dot(c,a,-6,2,night);
  }
  for(let j=0;j<7&&Math.abs(speed)>.5;j++) {
    const k=(t+j*5)%32;
    dot(c,-30-k,-5-k*.35,2+k*.12,'#ffd08454');
  }
  c.restore();
}
const pos=(s:Shot)=>{
  const a=Math.min(1,s.age/s.fly);
  return { x:s.origin+(s.x-s.origin)*a, y:road-(1-a)*(s.kind===1?192+635*a:356) };
};
const points=[0,1,3,9];
export const create:Factory=({ mode, random, sound })=>{
  let x=38,v=0,load=0,choose=true,deliveries=0,ore=0,delay=110,notice=0,hit=false;
  let shots:Shot[]=[];
  function fire(t:number) {
    const target=120+random()*240;
    if(shots.some(s=>Math.abs(target-s.x)<87)) return 20;
    const kind=Math.floor(random()*(t>1800?3:t>840?2:1));
    const origin=kind===2?target:kind===1?(random()<.5?-10:490):random()*480;
    shots.push({x:target,origin,kind,age:0,fly:[135,124,84][kind]});
    sound('alert');
    return Math.round(Math.max(63,194-t/39)*(mode==='practice'?1.25:1)*(.8+random()*.4));
  }
  return {
    tick:0,left:60*seconds(mode,180),done:false,score:0,buttons:['1 ore','2 ore','3 ore','←','→'],
    status:'Choose your payload',
    get stats(): [string, number | string][]{return [['Delivered',ore],['Trips',deliveries],['Time',Math.floor(this.tick/60)+'s']];},
    step(c){
      this.left--; notice--;
      if(choose) {
        const pick=c.tap&&c.y>446?1+Math.min(2,Math.floor(c.x/160)):c.press&1?1:c.press&2?2:c.press&4?3:0;
        if(pick){load=pick; choose=false; sound('confirm');}
      }
      if(!choose) {
        const dir=c.dx||(c.held&8?-1:c.held&16?1:c.down?Math.sign(c.x-x):0);
        const a=.2/(1+.6*load);
        v+=clamp(dir*(3.7-load*.54)-v,-a,a);
        x=clamp(x+v,38,442);
        if (x===38||x===442) v=0;
        if(x>=433&&load){
          sound('confirm'); this.score+=points[load]; deliveries++; ore+=load;
          if(mode==='classic') this.left+=[0,5,10,20][load]*60;
          notice=75; load=0;
        } else if(x<=47&&!load){choose=true; v=0;}
      }
      if(--delay<=0) delay=fire(this.tick);
      for(const s of shots){
        s.age++;
        if(s.age===s.fly) sound('explosion');
        const p=pos(s);
        if(s.age<s.fly+120&&p.y>road-31&&Math.abs(x-p.x)<(s.age>=s.fly?42:29)){hit=true;this.done=true;sound('impact');}
      }
      shots=shots.filter(s=>s.age<s.fly+132);
      this.status=hit?'Convoy lost':choose?'Choose cargo · heavier rolls farther':notice>0?'Delivered! Return to the left':load?'Move right · avoid impact zones':'Return left for another load';
    },
    paint(c,reduced){
      const tick=reduced?0:this.tick;
      backdrop(c,tick/60);
      panel(c,11,12,458,50,'#060e26b5','#d8857144');
      text(c,load?load+' ORE   /   '+points[load]+' PTS':'EMPTY',26,38,17,ivory,'left');
      text(c,deliveries+' DROPS',454,38,17,gold,'right');
      line(c,195,37,327,37,'#65758b',6); line(c,195,37,195+(x-38)/404*132,37,mint,5);
      dot(c,195+(x-38)/404*132,37,6,ivory);
      truck(c,x,load,v,tick);
      for(const s of shots){
        const p=pos(s),a=s.age/s.fly;
        if(a<1){
          c.save(); c.setLineDash([6,6]);line(c,p.x,p.y,s.x,road,'#fff69e9e'); c.restore();
          panel(c,s.x-31,road-11,62,11,'#4a1323','#ffc38b',2);
          panel(c,s.x-30,road-10,60*a,9,'#ff542e','',2);
          text(c,'!',s.x,road-28,27,gold);
          const prev=pos({...s,age:s.age-10});
          line(c,prev.x,prev.y,p.x,p.y,'#ff903c',5);line(c,prev.x,prev.y,p.x,p.y,ivory,2);
          glow(c,p.x,p.y,29,'#ff5e29');dot(c,p.x,p.y,6,night,ivory);
        } else {
          const size=Math.min(1,(132-s.age+s.fly)/31);
          glow(c,s.x,road-5,size*75,'#ff4b00');
          for(let i=0;i<10;i++){
            const f=s.x-26+i*5.8, h=size*(39+18*Math.sin(i*23+tick*.22));
            poly(c,[f-6,404,f+3,400-h,f+9,404],'#ff671e');
            poly(c,[f-4,404,f+4,400-h*.54,f+6,404],'#ffea88');
          }
        }
      }
      if(choose) for(let j=1;j<=3;j++){
        panel(c,160*j-155,453,150,72,'#1d344f','#54758f');
        text(c,j+' ORE',160*j-80,475,19,ivory); text(c,'+'+points[j]+' PTS',160*j-80,503,18,gold);
      } else {
        text(c,hit?'CONVOY LOST':load?'DELIVER   →':'←   RETURN',240,485,27,hit?'#ff8063':mint);
        line(c,90,516,390,516,'#293a51',6);line(c,240,516,240+36*v,516,gold,6);
      }
    },
  };
};

// Cutaway paintings. Cache the cliff faces and the sky at display density so a
// moving stratum costs two blits. Nothing here reads or advances the game RNG.
export type Brush = CanvasRenderingContext2D;
type Ink = string | CanvasGradient;
export const abyss = '#030d1c';
export const tau = Math.PI * 2;

/** Ease a local beat on the station's opening camera track. */
export function cue(t: number, start: number, end: number) {
  const p = Math.min(1,Math.max(0,(t-start)/(end-start)));
  return p*p*(3-2*p);
}

export function box(c: Brush, fill: Ink, x: number, y: number, w: number, h: number) {
  c.fillStyle = fill;
  c.fillRect(x, y, w, h);
}
export function poly(c: Brush, fill: Ink, ...p: number[]) {
  c.beginPath();
  c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i+1]);
  c.closePath(); c.fillStyle = fill; c.fill();
}
export function dot(c: Brush, fill: Ink, x: number, y: number, r: number) {
  c.beginPath(); c.arc(x,y,r,0,tau); c.fillStyle = fill; c.fill();
}
export function line(c: Brush, fill: Ink, width: number, x: number, y: number, u: number, v: number) {
  c.beginPath(); c.moveTo(x,y); c.lineTo(u,v);
  c.lineWidth = width; c.strokeStyle = fill; c.stroke();
}
export function light(c: Brush, x: number, y: number, r: number, rgb: string) {
  const g = c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,rgb); g.addColorStop(1,rgb.slice(0,7)+'00');
  box(c,g,x-r,y-r,2*r,2*r);
}
export function shade(c: Brush, y: number, h: number, ...stops: string[]) {
  const g = c.createLinearGradient(0,y,0,y+h);
  stops.forEach((stop,i) => g.addColorStop(i/(stops.length-1), stop));
  return g;
}
export function noise(v: number) {
  return () => ((v = Math.imul(v, 1664525) + 1013904223 >>> 0) / 4294967296);
}
export function layer(w: number, h: number, scale: number, draw: (c: Brush) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w*scale); canvas.height = Math.ceil(h*scale);
  const c = canvas.getContext('2d')!;
  c.scale(canvas.width/w,canvas.height/h); draw(c);
  return canvas;
}

function horizon(c: Brush, offshore:boolean) {
  const rand = noise(616);
  box(c, offshore?shade(c,0,100,'#0d2353','#446aa6','#ffce99','#b0e7ed'):
    shade(c,0,100,'#252551','#94516a','#ff9043','#ffe19b','#ee5e21'),0,0,400,102);
  light(c,83,50,96,'#ff8b14'); light(c,83,50,40,'#ffde62');
  dot(c,'#fff4cb',83,50,14);
  for (let j=0; j<30; j++) {
    const x = rand()*400, y = 8+rand()*41;
    poly(c,j%2 ? '#ffb26988' : '#71446177',x,y,x+rand()*26,y-3,x+46,y);
  }
  // Escarpment silhouettes with a sunlit lip.
  for (let j=0; j<(offshore?1:3); j++) {
    const y = 58+14*j;
    let h = y;
    for (let x = 0; x < 400;) {
      const u = x+7+rand()*20, v = y-rand()*21;
      poly(c,offshore?'#73648b':['#bb5550','#652942','#1b1931'][j],x,h,u,v,u,100,x,100);
      if ((v>h)===(x<83)) line(c,'#ffcb6a',1,x,h,u,v);
      x = u; h = v;
    }
  }
  if(offshore) {
    box(c,shade(c,55,45,'#80ecff','#2c8eb5','#062c52'),0,55,400,45);
    for(let i=0;i<165;i++){
      const x=rand()*400,y=55+rand()*43;
      line(c,Math.abs(x-80)<(y-40)*.6?'#fff99e':i%2?'#02244c91':'#88f9ffad',1,x,y,x+rand()*16+1,y);
    }
    poly(c,'#10253d',283,58,325,58,318,63,290,63);
    box(c,'#202449',309,51,7,8); line(c,abyss,1,311,42,311,56);
    dot(c,'#fff2bd',311,42,1.3);
  }
  for (const x of offshore?[16,38,351,387]:[16,38,119,262,312,351,368,387]) {
    const y = 30+rand()*48;
    box(c,'#292039',x-3,y,8,95-y); box(c,'#673446',x-4,y+12,12,5);
    line(c,abyss,1,x,y,x,y-13);
    line(c,'#ffa052',1,x+5,y,x+5,y+21);
    dot(c,'#ff7548',x,y-13,1.3);
    box(c,'#ffb357',x-1,y+3,3,1);
  }
  for (const dir of [1,-1]) {
    c.save(); c.translate(200,0); c.scale(dir,1);
    for (const sag of [43,65]) {
      c.beginPath(); c.moveTo(7,12); c.quadraticCurveTo(125,sag+45,213,31);
      c.strokeStyle = '#151830'; c.lineWidth = 1.5; c.stroke();
    }
    // Lasersword's ivory derrick, copper crown and ceramic cooling fins.
    poly(c,abyss,25,19,49,10,110,85,90,91);
    poly(c,'#8094b9',32,19,47,14,105,83,93,84);
    poly(c,'#fff0c8',42,17,48,16,104,81,99,82);
    line(c,'#24324a',3,55,36,86,71);
    line(c,'#ff7733',2,58,36,89,71);
    box(c,abyss,78,76,37,22); box(c,'#8391af',81,78,30,11);
    box(c,'#ffe2a1',81,78,30,2); box(c,'#444567',87,83,26,5);
    for (let i=0;i<4;i++) line(c,'#d8eeff',3,88+i*6,83,85+i*6,88);
    // Service platforms.
    box(c,abyss,111,82,92,18);
    box(c,'#8997b5',114,84,91,3);
    line(c,abyss,2,122,71,200,71);
    for (let i=122;i<202;i+=14) {
      line(c,abyss,1.8,i,70,i,82); line(c,'#ff8e48',1.7,i,93,i+6,93);
    }
    poly(c,'#121b34',-1,5,32,5,40,12,40,38,26,52,-1,52);
    poly(c,'#a5b9cf',-1,7,28,7,37,14,37,33,24,47,-1,47);
    poly(c,'#fffcdf',-1,7,26,7,36,14,-1,14);
    poly(c,'#efeee1',-1,15,26,15,26,30,22,34,-1,34);
    box(c,'#ed5825',-1,26,38,5); box(c,'#ffad3d',-1,26,38,1);
    for (let i=0;i<4;i++) line(c,'#334460',2,16+i*4,23,19+i*4,17);
    box(c,abyss,37,20,8,20); box(c,'#f98c37',39,20,4,11);
    box(c,'#9a301c',39,31,4,7);
    box(c,abyss,-1,48,20,11); box(c,'#8699b4',9,49,6,9);
    poly(c,'#17233b',-1,59,21,59,17,72,-1,72);
    poly(c,'#d38054',13,60,20,60,16,68,11,68);
    box(c,'#73ecff',2,51,3,5);
    c.restore();
  }
  dot(c,abyss,200,27,16); dot(c,'#7b89a4',200,27,14);
  dot(c,'#f4ede0',200,27,12); dot(c,'#0d1930',200,27,11);
  dot(c,'#336886',200,27,8); dot(c,'#87faff',200,27,6);
  dot(c,'#f5ffff',200,27,4);
  box(c,'#030e21',181,69,38,5);
  box(c,'#ffc669',184,70,32,2);
}

/** The bright faces are deliberately sparse. Contrast belongs to the jaws. */
export function strata(c: Brush, seed: number) {
  const rand = noise(900+seed*379), tone = seed%3;
  box(c,shade(c,0,100,'#362c40','#1c1c36','#10172f','#0b142c'),0,0,360,100);
  const exposed = ['#a75b45','#964c42','#835056'][tone];
  for (let x=-20; x<360;) {
    const w = 17+rand()*46, v = 45+rand()*26, a = x+w*(rand()*.6+.2);
    poly(c,'#101125',x,0,x+w+1,0,x+w+9,66,x+18,97);
    poly(c,rand()>.6?'#393148':'#4d3440',x,0,x+w,0,x+w-2,v-15,a,v,x+2,v-16);
    poly(c,'#25213a',x,7,a,v,x+w,v*.6,x+w*.45,v*1.4);
    poly(c,'#714144',x,4,x+w,1,x+w-2,v*.42,a,v*.6);
    poly(c,exposed,x,2,x+w,1,a,v*.36,x+6,v*.26);
    poly(c,'#ff9c596e',x,2,x+w,1,x+w*.45,6);
    x += w;
  }
  for (let x=-20; x<360;) {
    const u = x+15+rand()*45, y = 84-rand()*38;
    poly(c,'#080f23',x,y+34,x+6,y,u,y-11,u+28,100,x-27,100);
    poly(c,'#343049',x+6,y,u,y-11,u-4,y+13,x-6,y+28);
    poly(c,'#191c35',x+8,y+1,u-9,y+9,u,100,x+8,100);
    poly(c,rand()>.8?'#e9774e':'#785060',x+5,y,u,y-12,u-6,y-6);
    x = u;
  }
  for (let i=0;i<65;i++) {
    const x = rand()*360, y = rand()*100;
    poly(c,i%8?'#090d2290':'#ffd89d8d',x,y,x+rand()*7,y-2,x+3,y+rand()*5);
  }
  box(c,shade(c,0,100,'#110d2400','#090d2144','#071025da'),0,0,360,100);
  box(c,'#ffbf72a8',0,0,360,1.4);
  box(c,'#030917',0,98,360,2);
}

function crystal(c: Brush, x: number, y: number, r: number, a: number) {
  c.save(); c.translate(x,y); c.rotate(a); c.scale(r,r);
  poly(c,'#5ac7ec',-1,0,-.8,-2,0,-3,1,-1.65,.85,0);
  poly(c,'#3875e4',-.9,0,-.74,-2,-.2,-1.6,.05,0);
  poly(c,'#bcfaff',-.8,-2,0,-3,-.2,-1.63);
  poly(c,'#70e5ff',-.2,-1.63,0,-3,1,-1.65);
  poly(c,'#263cb4',.35,-1.6,.95,-1.65,.85,0,-.05,0);
  poly(c,'#efffff',0,-3,.17,-2.71,-.25,-1.5,-.5,-1.8);
  poly(c,'#835efa',-1,0,-.83,-.46,.9,-1.15,.83,0);
  poly(c,'#332779',-.5,0,-.8,-.44,.15,-.65,0,0);
  c.restore();
}

export function setPainting(c: Brush, height: number, top: number, pit: number, offshore:boolean) {
  const rand = noise(918), bottom = height-pit;
  box(c,shade(c,0,height,'#07162a','#01091a','#051a45'),0,0,400,height);
  for (let x=22;x<400;x+=38) {
    box(c,'#091833',x,top,7,pit-top);
    line(c,'#204060',1,x,top,x,pit);
    for (let y=top; y<pit-12; y+=28) box(c,'#2e6680',x-1,y,2,1.3);
  }
  c.save(); c.scale(1,top/100); horizon(c,offshore); c.restore();
  c.save(); c.translate(0,pit); c.scale(1,bottom/100);
  box(c,shade(c,0,100,'#03286100','#094880','#040d21'),0,0,400,100);
  light(c,200,67,135,'#1ce9ffb9');
  for (let i=0; i<2;i++) {
    for (let x=-10;x<420;x+=rand()*25+15) {
      const y = 45+30*i+Math.abs(200-x)*-.12+rand()*22, w = 17+rand()*24;
      poly(c,i?'#071126':'#122654',x-25,100,x,y,x+w,y+6,x+w+32,100);
      poly(c,i?'#1a2448':'#1d4180',x-14,100,x,y,x+7,y+9);
      line(c,'#54b9d2',1,x,y,x+w,y+6);
    }
    for (const dir of [1,-1]) {
      for (let j=1;j<=8;j++) {
        const x = j*22+rand()*12;
        crystal(c,200+dir*x,62+24*i+rand()*14-x*.08,4+rand()*9,dir*(rand()-.32));
      }
    }
  }
  for (const dir of [1,-1]) {
    crystal(c,200+dir*14,90,13,.85*dir);
    crystal(c,200+dir*6,87,15,.45*dir);
  }
  crystal(c,200,83,20,0);
  box(c,shade(c,70,31,'#050c2000','#060f25'),0,70,400,31);
  for (let x=-12; x<410; x+=17) {
    const y = 88+rand()*10;
    poly(c,abyss,x-24,100,x,y,x+16,y+2,x+25,100);
    poly(c,'#182051',x-8,97,x,y,x+16,y+2);
  }
  c.restore();
}

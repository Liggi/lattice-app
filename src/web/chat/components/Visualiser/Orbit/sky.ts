import { type Studio, type Pen, random, lattice, light, noise, mix, rgb, clamp } from '../Quayside/paint'

import { ramp } from '../../Landscape/art/engine'
import type { RGB } from '../../Landscape/art/types'
import { wearing } from '../Elsewhere/dress'

// Match the wind belts and rings shown on Home at a different pixel scale.
export interface Skin { ink: RGB; dusk: RGB; ocean: RGB; ice: RGB; cream: RGB; salmon: RGB; lavender: RGB; blush: RGB; halo: string; ringed?: boolean; ring?: readonly [RGB, RGB]; night?: RGB }
const HOME: Skin = { ink: [27, 34, 88], dusk: [97, 77, 167], ocean: [53, 118, 197], ice: [132, 218, 241], cream: [255, 235, 194], salmon: [255, 151, 127], lavender: [178, 143, 228], blush: [234, 120, 169], halo: '#739aff', ring: [[148, 138, 228], [255, 169, 137]], night: [155, 187, 255] };

export function planet({p,padX,padY}: Studio, cx: number, cy: number, radius: number, { ink, dusk, ocean, ice, cream, salmon, lavender, blush, halo, ringed = true, ring: [ringShade, ringLit] = [lavender, salmon], night = ice }: Skin = HOME): void {
  const box = Math.ceil(radius * 2.04);
  light(p,cx,cy,radius*1.6,radius*1.6,halo,.43);
  const img = p.g.getImageData(cx + padX - box, cy + padY - radius, 2 * box, radius * 2 + 1);
  for (let j = -radius; j <= radius; j++) for (let i = -box; i < box; i++) {
    const k = 4 * ((j + radius) * box * 2 + i + box);
    const x = i / radius, y = j / radius;
    const a = x * 0.946 - y * 0.324, h = 0.324 * x + y * 0.946;
    const ring = Math.hypot(a, h / 0.137);
    const z2 = 1 - x * x - y * y;
    let c: RGB = [img.data[k], img.data[k + 1], img.data[k + 2]];
    if (z2 >= 0) {
      const z = Math.sqrt(z2);
      const edge = 1 - z;
      const light = clamp(0.46 + x * 0.59 + y * 0.18 - z * 0.18);
      const belt = (h - 0.135 * z) * 80;
      // Turbulence around the long storm in the sunlit hemisphere.
      const storm = Math.hypot((a - 0.45) / 0.25, (h + 0.20) / 0.084);
      const swirl = Math.sin(storm * 5 + a * 6) * clamp(2 - storm) * 1.9;
      const v = Math.round(belt + 1.7 * noise(a * 10, belt / 5) + noise(a * 32, belt / 2) + swirl);
      const band = noise(a * 0.76, v * 0.098) * 0.52 + noise(a * 3, v * 0.31) * 0.33 + lattice(87, v) * 0.15;
      const cloud = clamp((band - 0.45) * 4 + (storm < 1.15 ? Math.cos(storm * 9) * 0.2 : 0));
      const lat = 0.5 + 0.5 * Math.sin(v * 0.116 + 0.4);
      const base = mix(ocean, dusk, lat);
      const vapour = mix(ice, lavender, lat);
      c = mix(base, vapour, 0.63 * cloud);
      c = mix(ink, c, 0.28 + ramp(0.05, 0.59, light) * 0.72);
      c = mix(c, mix(salmon, cream, cloud), ramp(0.53, 1, light) * 0.96);
      c = mix(c, blush, ramp(0.25, 1.1, y) * 0.62);
      c = mix(c, mix(ice, cream, ramp(0.15, 0.72, light)), Math.pow(edge, 3.5) * 0.94);
      if (z2 < 0.026) c = mix(c, light > 0.47 ? cream : night, 0.87);
    }
    if (ringed && ring > 1.24 && ring < 2.01 && (h > 0 || z2 < 0)) {
      const stripe = Math.floor(ring * 57);
      const gap = (ring > 1.53 && ring < 1.57) || (ring > 1.76 && ring < 1.83) || (ring > 1.94 && ring < 1.985);
      const lit = 0.19 + 0.8 * ramp(-1.46, 0.72, a);
      const brightness = ring < 1.45 ? ramp(1.24, 1.45, ring) * 0.46 : ring > 1.84 ? 0.52 : 0.88;
      const hue = mix(ringShade, mix(ringLit, cream, lattice(stripe, 41)), lit);
      const rim = Math.abs(ring - 1.84) < 0.018 || Math.abs(ring - 1.58) < 0.039 || Math.abs(ring - 1.98) < 0.018;
      c = mix(c, rim ? cream : hue, gap ? 0.08 : rim ? (0.62 + lit * 0.38) : brightness * (0.61 + lattice(stripe, 36) * 0.45));
    }
    for (let channel = 0; channel < 3; channel++) img.data[k + channel] = c[channel];
  }
  p.g.putImageData(img, cx + padX - box, cy + padY - radius)
}

export function horizon(s:Studio):void {
  const {p,padX,padY,width,phone}=s
  const {r,px,line}=p
  const R=random(1473)
  for(let y=-padY;y<145;y++) {
    const high = mix([14,23,57],[63,53,133],clamp((y+14)/55))
    const low = mix([143,65,157],[255,146,130],clamp((y-26)/30))
    r(-padX,y,p.w,1,rgb(mix(high,low,clamp((y-7)/45))))
  }
  for(let i=0;i<(phone?260:645);i++) {
    const x=R()*p.w-padX,y=R()*(padY+48)-padY
    px(x,y,R()>.82?'#fff8dd':'#d9cffa98')
    if(R()<.048){
      line(x-1,y,x+1,y,'#d5eeffb5')
      line(x,y-1,x,y+1,'#fffbe6cb')
      px(x,y,'#fffbd6')
      light(p,x,y,4,4,'#64dfff',.5)
    }
  }
  const cx = phone ? 124 : 117
  planet(s,cx,42,phone?32:35)
  const moonX=phone?197:359,moonY=phone?24:22
  p.oval(moonX,moonY,7,7,'#ffad93')
  p.oval(moonX+1,moonY,6,6,'#ffdda2')
  p.oval(moonX-2,moonY-1,6,6,'#4a3880')
  light(p,moonX,moonY,19,19,'#ff9f86',.12)
  // Low streamers lie across the unlit edge.
  for(let i=0;i<(phone?12:38);i++){
    const x=R()*width,y=R()*50+17
    if((x-cx)**2+(y-28)**2<1250 || (x-cx-50)**2+(y-21)**2<390 || (x-moonX)**2+(y-moonY)**2<301) continue
    for(let j=0;j<5;j++){
      const span=R()*20+4
      r(x-span/2+R()*10,y-j,span,1,j<1?'#ffb898cd':'#d288bc7f')
    }
  }
  light(p,phone?183:382,65,phone?76:124,49,'#ff8e39',.87)
  light(p,phone?183:382,65,33,22,'#ffb051',.91)
  // Successive ledges have a continuous silhouette, with separate sunlit faces.
  for(let k=0;k<3;k++){
    const baseline = 65+17*k
    const colour=['#bc6091','#633876','#2d2758'][k]
    const flank=['#ffae86','#e0768b','#754877'][k]
    for(let x=-padX;x<width+padX;x++){
      const j=x+k*113
      const height=Math.max(0,noise(j/32,4+k)*23 + noise(j/7,17)*5 + noise(j/81,13)*22 - 16)
      const y=baseline-Math.round(height*(k===2?1.55:1))
      r(x,y,1,135-y,colour)
      const east=noise((j+3)/32,4+k)
      if(east<noise(j/32,4+k))r(x,y,1,Math.floor(height*noise(j/5,7))*.8,flank)
      if(k===1&&R()<.46)r(x,y,1,2,'#dda28c8c')
      if(k===0)r(x,y,1,2,'#ffbc86')
      if(k===2&&x%3===2)r(x,y,1,8+R()*17,'#23244b7f')
    }
    if(k===2)break
    for(let i=0;i<width/4;i++){
      const x=R()*p.w-padX, y=baseline+R()*10, w=3+R()*7, h=R()*9+1
      r(x,y-h,w,h+12,k?'#373464':'#6a4d7b')
      if(R()<.25){
        r(x+2,y-h-7,1,8,k?'#373464':'#6a4d7b')
        px(x+2,y-h-7,'#ffb379')
      }
      if(R()<.56)r(x+1,y-h+2,Math.max(1,w-3),1,R()<.5?'#ffaf75':'#ffcfa5')
    }
  }
  for(let i=0;i<width/2;i++) {
    const x=R()*p.w-padX,y=79+R()*16
    r(x,y,R()*2+1,1,R()<.6?'#ffaf75':'#f7d49a')
  }
  const ridge=phone?213:421
  for(const [peak,h,w] of [[ridge,59,25],[ridge-13,38,16],[ridge+21,52,27],[12,54,36],[34,37,29],[534,52,22],[555,72,25]]){
    const xp=phone&&peak===12?-20:peak
    for(let i=-w;i<=w;i++){
      const v=Math.abs(i/w)
      const y=91-Math.round(h*(1-Math.max(0,v-.18)-Math.sin(v*6)*.04))+noise(i*.22,peak)*5
      const side=noise(i*.19,peak*.1)-Math.sign(i)*.13
      const c=side>.77?'#a5547a':side>.5?'#683a72':side>.31?'#3d3067':'#30275a'
      r(xp+i,y,1,94-y,c)
      if(i<0)r(xp+i,y,1,1,'#ed878a')
      if(side>.74)r(xp+i,y+1,1,h/5,'#d47080')
    }
  }
  light(p,phone?164:364,81,55,36,'#ff7049',.54)
  // A tiny commuter climbing away on the evening run.
  if (phone) return
  const x=409, y=17
  line(x+2,y-1,x+31,y-10,'#ffbc985e')
  line(x+1,y,x+15,y-4,'#ffd3a5c0')
  r(x-4,y-1,7,3,'#483564')
  r(x-2,y-2,5,1,'#ffc398')
  px(x-5,y,'#ffe0a8')
  light(p,x+3,y,7,4,'#ff8745',.82)
  r(x+3,y-1,3,1,'#ffedbc')
}

// The reflected colony is broken into ripples down the central ravine.
export function channel({p,width,padX,padY,phone}: Studio):void {
  const {r}=p,own=wearing()?.moon?.channel
  const R=random(8300)
  for(let y=91;y<p.h-padY;y++){
    const u = clamp((y-82)/266), t=clamp((y-89)/43)
    const deep=mix(own?.[1]??[38,119,148],own?.[0]??[19,27,63],Math.sqrt(u))
    r(-padX,y,p.w,1,rgb(mix(own?.[2]??[142,119,166],deep,t)))
    for(let i=0;i<p.w/10;i++){
      const x=R()*p.w-padX
      r(x,y,1+R()*10,1,R()<.55?'#71d6e523':'#17183832')
    }
    const spout = phone ? 156 : 350
    for(const [x,size,shade] of [[spout,11,'#ffa281'],[spout-30,14,'#6fdfdb'],[spout+40,4,'#ffbb8c'],[98,15,'#ffab70'],[width-46,6,'#82ffff']] as const){
      const a=x+Math.sin(y*.29)*5+Math.sin(y*.03)*8+(R()-.5)*14
      const fade=clamp(1-u*.68)
      for(let j=0;j<4;j++){
        if(R()<.45)continue
        const v=(R()-.5)*size*(1+u)*2
        p.g.globalAlpha=fade*(.1+.65*R())*(1-Math.abs(v)/size*.45)
        r(a+v-4,y,2+R()*9,1,shade)
      }
      p.g.globalAlpha=1
    }
  }
}

export function reflections(p: Pen,x:number,y:number,size:number):void{
  for(let i=0;i<size;i++){
    const k=lattice(i,x)
    if(k>.7)continue
    p.g.globalAlpha=(1-i/size)*(.1+2*k)
    p.r(x+k*10-5+Math.sin(.61*i)*3,y+i,2+6*lattice(i,y),1,k<.42?'#ff8355':'#ffc07f')
  }
  p.g.globalAlpha=1
}

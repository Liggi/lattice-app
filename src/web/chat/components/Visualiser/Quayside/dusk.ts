import {type Studio, random, light, clamp, surface} from './paint'
import { wearing } from '../Elsewhere/dress'

// Tree shadows across the court and long soft-edged shade under the eaves.
// Running the wash before placing people leaves the small silhouettes clear.
export function shade(s:Studio):void {
  // In daylight the shadows are half as deep and the lamps are out.
  s.p.g.save()
  s.p.g.globalAlpha=wearing()?.shade??1
  const {p,phone}=s
  const {poly,oval}=p
  const canopy=(x:number,y:number,w:number,h:number)=>{
    const R=random(6183+x*98+y*907)
    for(let i=0;i<54;i++){
      const a=R()*Math.PI*2,dx=R()*w*Math.cos(a),dy=R()*h*Math.sin(a)
      const radius=4+R()*8
      oval(x+dx+dy*.6,y+dy,radius,radius*.55,'#10133e2b')
    }
  }
  if(phone){
    poly('#25204255',-81,74,107,74,151,92,38,101,-50,128)
    poly('#24204656',-89,153,42,153,79,192,28,222,-78,242)
    canopy(4,119,35,33);canopy(-1,259,40,32);canopy(224,145,24,54)
    light(p,101,100,72,47,'#ff8947',.32)
    light(p,98,216,53,39,'#ff9a4e',.27)
    light(p,182,233,53,58,'#fa8241',.16)
  }else{
    poly('#251a4045',-133,92,199,101,243,120,72,115,-122,168)
    poly('#160c4147',-119,195,112,192,140,213,97,236,-117,264)
    poly('#140d3d2c',402,109,707,123,716,190,502,163)
    canopy(23,129,38,43);canopy(24,264,52,32)
    canopy(535,158,38,44);canopy(515,236,29,50)
    light(p,128,115,91,54,'#ff8736',.33)
    light(p,235,142,72,49,'#ffae52',.24)
    light(p,197,248,57,36,'#ffae73',.25)
    light(p,457,133,71,50,'#ff894c',.22)
    light(p,443,220,54,58,'#ff8647',.17)
  }
  s.p.g.restore()
}

/** Part of a picture, in the canvas's own pixels. */
export type Run=readonly [x:number,y:number,w:number,h:number]

// Dusk colour script. Shorter wavelengths gather in the shadows, while light from
// the doors and lanterns falls across masonry and water. Apply at sprite resolution.
/**
 * Works out what dusk does at each place once, and says how to apply it to a
 * part of the picture. It gives back a whole picture with that part brought up
 * to date. From one picture to the next few pixels change, so the rest keep
 * the colour they had.
 */
export function dusk(s:Studio):(image:ImageData,run:Run)=>ImageData {
  const {phone,padX,padY,width,height}=s,{w,h}=s.p
  const across=Float32Array.from({length:w},(_,x)=>.18*clamp(((x-padX)/width-.67)*4.3))
  const down=Float32Array.from({length:h},(_,y)=>.08+.16*clamp(((y-padY)/height-.6)*2.2))
  const glowing=surface(w,h)
  glowing.r(0,0,w,h,'#000')
  glowing.g.translate(padX,padY)
  const pools=phone?
    [[72,83,38],[21,147,25],[82,201,34],[50,239,21],[73,286,29],[81,347,36],[219,345,32],[176,263,26]]:
    [[67,90,55],[149,89,76],[234,102,30],[254,148,44],[93,147,33],[72,172,32],[301,130,35],[386,136,30],[449,99,50],[515,112,51],[56,206,38],[130,253,40],[211,259,33],[344,266,34],[502,217,40],[260,293,33],[458,310,32]]
  const {grade,pool:lamps='#ff6b17'}=wearing()??{}
  for(const [x,y,size] of pools)light(glowing,x,y,size,size*.74,lamps,.18)
  if(!grade)light(glowing,phone?175:345,53,phone?31:56,64,'#4794bd',.18)
  const pool=glowing.g.getImageData(0,0,w,h).data
  const coloured=new ImageData(w,h),out=coloured.data,was=new Uint32Array(w*h)
  return (image,[left,top,rw,rh])=>{
    const a=image.data,now=new Uint32Array(a.buffer)
    for(let y=0;y<rh;y++){
      const drop=down[top+y]
      for(let x=0,m=y*rw,n=(top+y)*w+left;x<rw;x++,m++,n++){
        if(now[m]===was[n])continue
        was[n]=now[m]
        const i=m*4,j=n*4
        const r=a[i],g=a[i+1],b=a[i+2]
        const c=(r*.32+g*.55+b*.13)/255
        // Let the lights and reflections retain their peach and gold.
        const glow=clamp(((r>g?r:g)-139)/100)
        const ocean=clamp((b-r)/46)
        const shade=1-glow
        const falloff=1-(drop+across[left+x])*shade
        const cool=clamp(.35+c*.95-glow*.86)
        const red=clamp((r*1.21-g*.095-b*.08)*falloff+(21*glow-17*cool),0,255)
        const green=clamp((g*1.06-r*.08+b*.012)*falloff+(-3*shade+glow*8+ocean*5),0,255)
        const blue=clamp((b*1.02-g*.032)*falloff+cool*14+ocean*6-4*glow,0,255)
        if(grade){
          // A country's own light keeps more of what was painted, and has colours of its own.
          const R0=red*.45+r*.55,G0=green*.45+g*.55,B0=blue*.45+b*.55
          const R1=R0*grade[0]+G0*grade[1]+B0*grade[2]+grade[3],G1=R0*grade[4]+G0*grade[5]+B0*grade[6]+grade[7],B1=R0*grade[8]+G0*grade[9]+B0*grade[10]+grade[11]
          out[j]=R1+pool[j]*(1-R1/255)
          out[j+1]=G1+pool[j+1]*(1-G1/255)
          out[j+2]=B1+pool[j+2]*(1-B1/255)
        }else{
          out[j]=red+pool[j]*(1-red/255)
          out[j+1]=green+pool[j+1]*(1-green/255)
          out[j+2]=blue+pool[j+2]*(1-blue/255)
        }
        out[j+3]=a[i+3]
      }
    }
    return coloured
  }
}

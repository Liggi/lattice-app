import { type Studio, clamp, light, random } from '../Quayside/paint'
import { wearing } from '../Elsewhere/dress'
import type { Pen } from '../Quayside/surface'

/** Warm reflected light from the roofs on the ground and soft shadow near the walls. */
export function pools({p,phone}:Studio):void {
  const {oval}=p
  const R=random(741)
  const cove=(x:number,y:number,w:number,h:number)=>{
    for(let i=0;i<34;i++){
      const a=x+(R()-.5)*2*w,b=y+(R()-.5)*2*h
      oval(a,b,R()*8+5,R()*5+3,'#10113724')
    }
  }
  if(phone){
    cove(16,167,22,33)
    cove(3,248,17,53)
    cove(227,223,17,51)
    cove(209,343,25,12)
    light(p,47,119,80,49,'#ff883f',.39)
    light(p,102,222,67,41,'#f87d36',.23)
  }else{
    cove(7,141,40,34)
    cove(19,261,34,56)
    cove(552,203,30,63)
    cove(326,198,37,16)
    light(p,64,114,114,69,'#ff8438',.39)
    light(p,240,117,124,56,'#ff8d3e',.36)
    light(p,420,81,106,74,'#ff6e4e',.18)
    light(p,163,249,88,55,'#ff9752',.17)
    light(p,310,151,75,66,'#e39a7e',.12)
  }
}

export function evening(s:Studio):void {
  const {p,phone,padX,padY}=s,own=wearing()
  tint(s,p,-padX,-padY)
  const lights=phone
    ? [[41,157,34],[14,236,24],[111,230,33],[156,189,22],[54,311,24],[170,354,27],[139,253,23],[211,318,36],[96,288,32],[199,166,24]]
    : [[53,140,48],[57,166,41],[122,151,41],[207,177,41],[262,154,69],[455,111,53],[287,267,40],[324,174,36],[393,175,28],[51,245,51],[111,270,35],[238,280,37],[353,277,35],[463,272,43],[471,161,33],[508,245,37],[522,197,43]]
  for(const [x,y,radius] of lights) light(p,x,y,radius,radius*.81,own?.moon?.pool??'#ff722e',.24*(own?.lamps??1))
  if(!own?.country)light(p,phone?152:345,125,52,90,'#4ca3ff',.15)
}

/** The evening's colours over any picture whose corner is at (`left`, `top`) of the scene. */
export function tint({width,height}:Studio,q:Pen,left:number,top:number):void {
  const grade=wearing()?.moon?.grade
  const image=q.g.getImageData(0,0,q.w,q.h)
  const a=image.data
  for(let j=0;j<q.h;j++){
    const v=(j+top)/height
    for(let i=0;i<q.w;i++) {
      const k=(j*q.w+i)*4
      const u=(i+left)/width
      const r=a[k],g=a[k+1],b=a[k+2]
      if(!a[k+3])continue
      const energy=(r*.34+g*.5+b*.16)/255
      const warm=clamp((r-b)/120)
      const outside=clamp((Math.hypot((u-.5)*1.2,v-.42)-.25)*1.65)
      const light=clamp((Math.max(r,g)-110)/120)
      const shade=clamp((v-.15)*2.9)*(1-light)
      const exposure=1-shade*(.065+outside*.27+clamp((v-.6)*2)*.08)
      const d=clamp(.48+energy-light*.82)
      a[k]=(r*1.14-g*.079-b*.045)*exposure+11*warm+8*light-11*d
      a[k+1]=(g*1.11-r*.085-b*.038)*exposure+5*warm-6*d+6*light
      a[k+2]=(b*1.05-r*.05)*exposure+9*d-8*light
      if(grade){
        const R=a[k]*.4+r*.6,G=a[k+1]*.4+g*.6,B=a[k+2]*.4+b*.6
        a[k]=R*grade[0]+G*grade[1]+B*grade[2]+grade[3];a[k+1]=R*grade[4]+G*grade[5]+B*grade[6]+grade[7];a[k+2]=R*grade[8]+G*grade[9]+B*grade[10]+grade[11]
      }
    }
  }
  q.g.putImageData(image,0,0)
}

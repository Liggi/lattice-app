// At the dolphins. All drawing uses the walking map's integer lattice.
import type { Looks } from '../looks'
import type { Wardrobe } from '../../Elsewhere/dress'
import { CLOTH, SKIN, rim, type Ramp } from '../../Crew/palette'
import { light } from '../../Quayside/paint'

const {sin, cos, PI, round, min, max}=Math
const ivory:Ramp=['#795064','#c48264','#ffdb91','#fffdd6']
const red:Ramp=['#650f30','#ae2334','#ec4321','#ffa149']
const bronze:Ramp=['#462139','#aa5231','#eb9e31','#ffed8f']
const olive:Ramp=['#263446','#3b6138','#8caa38','#ffee72']
const gold=bronze[3], cream=ivory[3], wine=red[1], ink='#332030'

export const clothing:Wardrobe['clothing']=(p,who,f)=>{
  const {r,px,poly,line}=p
  const c=CLOTH[who.cloth],a=['cream','white','sand'].includes(who.cloth)?red:c
  const back=f.view==='away', w=who.build??0, dx=f.view==='side'?3:f.view==='near'?2:0
  const work=['apron','dungarees','jumpsuit','jumper'].includes(who.coat)
  const long=['dress','robe','shawl','wrap','sash','trench'].includes(who.coat)
  const mantle=!work||long||['cape','poncho','hoodie','suit','labcoat','cardigan','puffer'].includes(who.coat)||who.cloth==='rain'||who.cloth==='red'
  const body=work?c:ivory
  const to=long?min(0,(who.height??0)-1):-2
  const u=6+w+(long?2:0),end=-10-w-f.loose
  if(mantle){
    poly(rim,-6-w,-13,5+w,-13,8+w,to+1,end-2,to)
    poly(a[0],-5-w,-12,4+w,-12,7+w,to,end,to-1)
    line(-5,-11,end+1,to-2,a[2],2)
    line(-5,-11,end+1,to-2,a[1])
    r(end,to-2,6,1,gold);line(-6-w,-10,end-1,to-3,a[2],3);line(-6-w,-10,end-1,to-3,a[3])
  }
  // Two clavi down an undyed linen tunic, with a brighter sunlit shoulder.
  poly(rim,-6-w,-13,5+w,-13,u+1,to+1,-u-1,to+1)
  poly(body[1],-5-w,-12,4+w,-12,u,to,-u,to)
  poly(body[2],-2-w,-12,4+w,-12,u-1,to-1,-3-w,to-1)
  line(2,-12,u-2,to-2,body[3],2)
  for(const k of [-1,1]){
    const x=dx+k*3
    if(x>5+w)continue
    line(x,-12,x+k,-4,a[1],2);line(x,-12,x+k,-4,a[2])
    if(long)line(x+k,-5,x+2*k,to-1,body[0])
  }
  r(-6-w,-6,13+2*w,2,ink);r(-4-w,-6,10+2*w,1,bronze[1])
  if(!back){r(dx-1,-6,3,2,bronze[2]);px(dx,-6,cream)}
  r(-u,to-1,u*2+1,1,a[1])
  for(let i=-u+1;i<u;i+=3)px(i,to-1,gold)
  if(work){
    r(-4,-8,10,7,rim);r(-3,-8,8,6,bronze[1]);r(-1,-8,5,4,'#ce7643');r(-3,-6,8,1,bronze[0]);r(-2,-5,4,1,bronze[2])
  }else if(mantle&&back){
    poly(a[1],-6,-13,6,-13,u,to-1,-u,to-1);line(0,-12,4,to-2,a[2],3);line(-3,-11,-6,to-2,a[0])
  }else if(mantle){
    poly(rim,-7-w,-13,0,-14,6+w,-8,5+w,-4,-5-w,-8)
    poly(a[1],-7-w,-12,0,-13,5+w,-8,5+w,-5,-5-w,-9)
    line(-5-w,-11,4+w,-6,a[2],3);line(-5-w,-9,4+w,-4,gold)
    r(-5,-12,4,4,rim);r(-4,-11,3,2,bronze[2]);px(-3,-11,cream)
  }else{
    line(-5-w,-11,4+w,-5,ivory[0],3);line(-5-w,-12,4+w,-6,ivory[3],2)
    r(3+w,-10,3,3,bronze[0]);r(4+w,-10,2,2,gold)
  }
}
export const sleeves:Wardrobe['sleeves']=who=>[CLOTH[who.cloth],SKIN[who.skin]]
export const legs:NonNullable<Wardrobe['legs']>=who=>SKIN[who.skin]
export const headwear:NonNullable<Wardrobe['headwear']>=(p,who,look)=>{
  const {r,line,px,oval,poly}=p,c=CLOTH[who.hatCloth??who.cloth]
  const lead=who.hat==='souwester'||(who.cloth==='red'&&['black','brown'].includes(who.tint))
  if(!who.hat&&!lead)return
  if(who.hat&&['beanie','backcap','tam','toque','ushanka'].includes(who.hat)){
    poly(rim,-9,-5,-6,-13,-3,-15,2,-15,7,-10,8,-4)
    poly(c[1],-8,-6,-5,-12,-2,-14,1,-14,6,-9,7,-5)
    line(0,-13,5,-7,c[2],2);line(-5,-7,-4,-11,c[0])
    r(-9,-7,18,4,rim);r(-8,-6,16,2,ivory[2]);r(2,-6,6,1,cream)
  }else if(who.hat&&['straw','sunhat','boater','cowboy','visor'].includes(who.hat)){
    // A broad, tipped petasos with two crimson cords.
    line(-5,-6,-10,3,ink,2);line(-5,-6,-10,3,red[2])
    oval(0,-7,8,5,rim);oval(0,-7,7,4,bronze[2]);r(0,-10,4,2,gold)
    r(-7,-9,15,3,wine);r(1,-9,6,1,red[2])
    oval(0,-6,13,2,rim);oval(0,-6,12,1,bronze[2]);r(-2,-7,12,1,gold)
    r(5,-9,3,3,rim);px(6,-8,cream)
  }else{
    const leaf=lead?['#5e3233','#ce8119','#ffcf2b','#fff9b2']:olive
    const d=look.view==='side'?4:look.view==='near'?2:0
    for(const k of [-1,1]){
      line(k*8,-5,d+k,-7,rim,2)
      for(let i=0;i<4;i++){
        const x=round(k*(8-i*2.1)+i*d/3),y=-5-round(.84*i)
        line(x-1,y,x+k*2-1,y-1,rim,3);line(x,y,x+k*2,y-1,leaf[2],2)
        line(x,y,x+k*2,y-1,leaf[3]);px(x,y+1,leaf[1])
      }
    }
    if(look.view==='away'){r(-2,-8,5,3,wine);line(0,-7,-2,0,red[2],2);line(0,-7,3,-2,red[1],2)}
  }
}

export const fittings:NonNullable<Looks['fittings']>={
  0(p,layout,a,t){
    const [x,y]=layout.stations[0],{r,line,px,oval}=p
    p.at(x+(layout.phone?-32:32),y+2,layout.phone,()=>{
      oval(0,0,22,3,'#3a183863')
      for(const k of [-14,14]){
        r(k-4,-14,9,15,ink);r(k-3,-11,7,10,ivory[1]);r(k-1,-11,4,10,ivory[2])
        r(k-1,-11,1,9,ivory[0]);r(k+1,-11,1,9,cream)
        for(const y of [-10,-2]){r(k-5,y,11,3,ink);r(k-4,y,9,2,ivory[1]);r(k-3,y,7,1,ivory[2])}
      }
      r(-22,-18,45,10,ink);r(-21,-17,43,8,ivory[1]);r(-21,-17,43,6,ivory[2])
      r(-21,-17,43,1,cream);r(-20,-12,41,1,cream);r(-21,-10,43,1,wine)
      for(let i=-20;i<22;i+=4)px(i,-10,gold)
      const left=-14,right=left+round(25*a.open)
      if(a.open>0){
        r(left,-20,right-left,10,ivory[0]);r(left,-19,right-left,8,cream)
        for(let i=1;i<right-left;i++){
          const j=round(1.4*sin(i*.4)+i*.13)
          r(left+i,-16+j,1,4-j,'#55b6a8');px(left+i,-18+j,wine)
          if(i%7===0)r(left+i,-19+j,2,2,red[2])
        }
      }
      for(const k of [left,right]){
        r(k-2,-22,5,13,ink);r(k-1,-21,3,11,ivory[1]);r(k,-21,2,10,cream);r(k-1,-11,3,1,bronze[2])
      }
      oval(17,-17,4,2,ink);oval(17,-18,3,2,bronze[2]);r(14,-19,6,1,bronze[0])
      line(15,-18,13,-21,bronze[1],2)
      const h=round(sin(9*t));r(12,-23+h,3,3,'#ff6917');r(13,-24+h,1,4,gold)
      light(p,13,-23,16,13,'#ff9815',.22+.04*sin(9*t))
    })
  },
  9(p,layout,a,t,f){
    const [x,y]=layout.stations[9],{r,line,oval,px}=p
    p.at(x,y,false,()=>{
      const using=a.tool==='telescope',h=using?-17+f.lift+f.tilt:-15,s=using?(f.lens??0)*4:1
      for(const k of [-1,0,1]){
        line(-18,-15,-18+k*9,-1,ink,3);line(-17,-15,-17+k*9,-2,bronze[2])
        r(-19+k*9,-1,5,2,ink);r(-18+k*9,-1,3,1,bronze[2])
      }
      oval(-17,-15,11,4,ink);oval(-17,-16,10,3,bronze[2]);oval(-17,-16,7,2,bronze[0])
      for(let i=-25;i<-8;i+=3)px(i,-15,gold)
      r(-19,-22,5,9,ink);r(-18,-22,3,8,bronze[1]);r(-16,-21,1,7,gold)
      line(-28,h+s,-7,h,ink,3);line(-28,h+s+1,-7,h+1,bronze[2])
      for(const k of [-27,-8]){
        const v=round(h+(k===-27?s:0))
        r(k-2,v-6,5,9,ink);r(k-1,v-5,3,7,bronze[2]);r(k,v-4,1,3,ink);r(k-1,v-5,3,1,gold)
      }
      oval(-17,h,3,3,ink);oval(-17,h,2,2,bronze[2]);px(-17,h,cream)
    })
  }
}

// The treadwheel hoist and the sealed cargo beneath it.
export const machine:NonNullable<Looks['machine']>=(p,m,t)=>{
  const {r,px,line,oval}=p, running=m.moving&&(m.switchAt===undefined||m.switchAt<=t)
  const a=running?t*1.35:0, y=running?round(sin(t*2)*2):2
  p.at(m.x,m.y,false,()=>{
    oval(-3,0,21,3,'#341d425c')
    line(-14,-2,-4,-29,ink,5);line(-12,-2,-2,-28,bronze[1],2)
    line(-4,-30,18,-30,ink,5);line(-3,-29,17,-29,bronze[2],2)
    line(-2,-3,13,-26,ink,4);line(-1,-4,14,-26,bronze[1],2)
    r(-5,-31,6,31,ink);r(-4,-30,4,29,bronze[1]);r(-1,-30,1,27,bronze[2])
    for(const [x,v] of [[-8,-16],[15,-28]]){
      const k=x<0?11:3
      oval(x,v,k+1,k+1,ink);oval(x,v,k,k,bronze[1]);oval(x,v,k-1,k-1,bronze[2]);oval(x,v,k-2,k-2,ink)
      for(let i=0;i<8;i++){
        const u=a+i*PI*.25
        line(x,v,x+cos(u)*k,v+sin(u)*k,bronze[1],2);line(x,v,x+cos(u)*k,v+sin(u)*k,bronze[2])
      }
      oval(x,v,2,2,ink);px(x,v,gold)
    }
    line(16,-27,16,-19+y,ink);line(15,-27,15,-19+y,cream)
    for(const k of [-1,1])line(15,-19+y,15+k*5,-10+y,ink)
    oval(15,-12+y,5,5,ink);oval(15,-12+y,4,4,red[1]);oval(16,-13+y,2,3,red[2])
    r(12,-18+y,7,3,ink);r(13,-17+y,5,1,gold);r(11,-12+y,9,2,ink);r(12,-12+y,7,1,bronze[2])
    r(-19,-5,39,6,ink);r(-18,-4,37,4,bronze[1]);r(-18,-4,37,1,bronze[2])
    const u=running?-22:-26
    line(-16,-3,u,-10,ink,3);line(-16,-3,u,-10,bronze[2])
    oval(u,-10,3,3,ink);oval(u,-10,2,2,red[2]);px(u+1,-11,gold)
    const c=m.trouble||m.result?.stopped?'#ff6735':'#63ebc8'
    if(m.share!==undefined){
      r(-12,-5,25,5,ink);r(-11,-4,23,3,bronze[0])
      if(m.share>0)r(-11,-4,round(23*m.share),2,c)
    }else for(let j=0;j<min(6,m.count);j++)r(-8+j*3,-4,2,3,c)
    if(m.trouble||m.result?.stopped){r(-4,-35,4,9,ink);r(-3,-34,2,4,c);r(-3,-29,2,2,gold)}
  })
}
export const ride:NonNullable<Looks['ride']>=(p,[x,y],{sec:t,speed,plank,riders})=>{
  const {r,line,oval,px,poly}=p
  p.at(x,y,false,()=>{
    oval(0,5,58,6,'#16173296')
    for(let i=0;i<27;i++){
      const q=(t*.57+i*.313)%1
      r(-44+(i*17)%89+q*11,7+q*15,3+i%8,1,i%3?'#42233747':'#c1794641')
    }
    if(plank>0){
      const v=round(plank*33)
      r(-9,-v,19,v+1,ink);r(-8,-v+1,17,v-1,bronze[1])
      for(let j=0;j<v;j+=4){r(-8,-j,17,3,ivory[1]);r(-8,-j,17,1,ivory[2])}
      r(-8,-v,1,v,cream);r(7,-v,1,v,cream)
    }
    r(29,-56,5,52,ink);r(30,-55,3,52,bronze[1]);r(32,-55,1,52,bronze[2])
    line(31,-44,50,-16,ink);line(31,-45,-18,-13,ink)
    line(16,-43,47,-43,ink,3);line(16,-42,47,-42,bronze[2])
    for(let i=0;i<3;i++){
      oval(20+11*i,-40,6,5,ink);oval(20+11*i,-40,5,4,ivory[1])
      oval(20+11*i,-41,5,2,i===1?red[2]:ivory[2]);r(20+11*i,-42,4,1,cream)
    }
    for(let j=0;j<20;j++){
      const h=-56+round(sin(j*.31-t*5)*1.4)
      r(33+j,h,1,8-(j>>2),wine);r(33+j,h,1,5-(j>>2),red[2]);px(33+j,h,gold)
    }
    poly(ink,-54,-18,-33,-13,30,-13,52,-19,48,0,-40,0)
    poly('#80313a',-52,-16,-33,-12,30,-12,50,-17,43,-2,-41,-2)
    r(-42,-11,82,2,bronze[2]);r(-39,-8,77,6,bronze[1])
  })
  riders()
  p.at(x,y,false,()=>{
    poly(ink,-58,-22,-50,-13,-33,-8,28,-8,47,-15,52,-25,55,-21,47,-2,36,6,-42,6,-58,-11)
    poly('#802039',-56,-18,-47,-11,-33,-7,30,-7,48,-14,52,-20,48,-6,35,4,-42,4,-54,-9)
    for(let i=-46;i<=45;i++){
      const v=-7-round(max(0,Math.abs(i)-30)*.31)
      r(i,v,1,3,bronze[2]);px(i,v,gold);r(i,v+3,1,4,red[1])
      if(i%5===0)r(i,v+3,2,2,ivory[2])
    }
    r(-42,0,83,2,ink);r(-39,2,77,1,bronze[2]);r(-42,5,80,1,'#49b4ad')
    for(const k of [-1,1]){
      oval(52*k,-19,4,5,ink);oval(52*k,-19,3,4,bronze[2]);oval(52*k,-20,2,2,bronze[0]);px(51*k,-21,gold)
    }
    oval(-44,-8,4,3,ink);oval(-44,-8,3,2,cream);oval(-45,-8,1,2,ink)
    for(let j=0;j<5;j++){
      const from=-31+j*13,u=from+9+round(5*sin(t*4)*speed),v=9+round(2*cos(t*4)*speed)
      line(from,-5,u,v,ink,3);line(from+1,-5,u+1,v,bronze[2]);r(u,v,4,3,ivory[1]);r(u+1,v,2,2,gold)
      if(speed>.05)r(u-3,v+2,7,1,'#95fddf')
    }
    for(let i=0;i<28;i++){
      const s=(i*.341+t*1.33)%1,u=(i%2?43:-54)+s*(6+speed*43),v=3+sin(i*21)*4+s*2
      r(u,v,2+i%5,1,i%2?'#72dfcf':'#ecffe9')
    }
  })
}
export const under:NonNullable<Looks['under']>=(p,map,t)=>{
  const phone=map.spots[0][0]===136, cx=phone?114:276
  const x=(raw:number)=>round(cx+(raw-1086)*(phone?594:944)/2172)
  const y=(raw:number)=>round((phone?-66:-126)+raw*(phone?191:296)/724)
  const point=(a:number,b:number,c:number,d:number,s:number)=>a*(1-s)**3+3*b*(1-s)**2*s+3*c*(1-s)*s*s+d*s**3
  for(const [a,b,c,d,e,h,i,j] of [[938,286,901,302,890,374,893,554],[1240,332,1268,345,1280,394,1276,554]]){
    for(let k=0;k<19;k++){
      const q=(t*.72+k*.119)%1,u=x(point(a,c,e,i,q)),v=y(point(b,d,h,j,q))
      p.r(u+(k%3-1),v,1,1+round(3*q),k%4?'#e4fffaca':'#74e6f4aa')
    }
    for(let k=0;k<11;k++){
      const s=(t*1.73+.217*k)%1,z=s*2-1
      p.px(x(i)+(k%2?1:-1)*s*(phone?9:14),y(j)-(1-z*z)*(2+k%4),'#c8fff9')
      if(k%3===0)p.r(x(i)+(s-.5)*24,y(j)+k%4,4,1,'#befffd')
    }
  }
  for(let k=0;k<24;k++)p.r(x(740+((k*47+t*21)%684)),y(557+sin(t*2+k)*8),1+k%5,1,'#cdfff7af')
  for(let i=0;i<3;i++){
    const q=(t*.026+.16)%1,u=cx-315+q*650-i*12,v=y(124)+i*4+4*sin(t*.8-i*.3),h=round(2*sin(4*t+i))
    p.line(u-3,v-h,u,v,'#5c4363');p.line(u,v,u+3,v-h,'#5c4363');p.px(u,v-1,cream)
  }
}
export const above:NonNullable<Looks['above']>=(p,map,t)=>{
  const phone=map.spots[0][0]===136
  for(const [x,y] of phone?[[10,226],[218,229]]:[[64,162],[182,156],[384,172],[520,178],[224,247],[331,247]]){
    const q=(t*1.2+x*.39)%1
    p.px(x+sin(t*3+x)*2-q*3,y-4-q*8,'#ffec7e')
    p.r(x,y-4+sin(t*7+x)*1.2,1,3,cream)
  }
}

/**
 * The signals and the greeting: a lantern raised in the harbour, a wrist radio
 * on the Moon, and two halves of a wave. The first glove comes down as the
 * second goes up. Keep the pause between them and the long straight arm at the
 * end.
 */
import { clamp01, path, type Frame } from '../Crew/acting';
import { lookOf } from '../Elsewhere/dress';
import type { Part } from '../Crew/actors';
import { casebook, checks, print, sketchbook } from '../Belongings/paint';
import { clothes, rim } from '../Crew/portrait';
import { light, type Pen } from '../Quayside/paint';

export function gesture(a:Part,f:Frame,moon:boolean):Frame {
  if(!a.act)return f;
  const {kind,age:k,direction,quiet}=a.act;
  f.smile=true;
  if(kind==='walkLamp'){
    f.wrist=[10, -12-(a.step?.rise??0)];
    return f;
  }
  f.view='near';f.lean=0;f.lift=0;f.gaze=0;f.tilt=0;f.turn=0;
  f.wrist=[7,-7]; f.free=[-6,-7]; f.foot=0;
  const set=(key:readonly [number,...number[]][])=>{
    const [x,y,lean,lift,tilt]=path(k,key);
    f.wrist=[x,y];f.lean=lean;f.lift=lift;f.tilt=tilt;
  };
  switch(kind){
    case 'letter':
      // Watches it come, catches it in the right hand, glances down to read, nods, and looks back up. Post in Talk/Letter.tsx has it there at .56.
      f.flip=false;
      f.view=k<.25||k>1.06?'forward':'near';f.gaze=k<1.06?1:0;f.blink=k>.9&&k<1.02;
      set([[0,7,-8,0,0,0],[.26,9,-10,0,0,-1],[.5,12,-14,1,-1,0],[.66,10,-8,1,0,0],[.94,10,-8,1,1,1],[1.08,10,-8,0,0,0],[1.37,7,-7,0,0,0]]);
      if(k>.64&&k<1.1)f.free=[-2,-10];
      break;
    case 'hear':
      // Up from whatever it was, straight at whoever is talking, and a nod.
      if(a.step){if(k<1.1)f.wrist=[9,-21-Math.round(Math.sin(k*14))];return f}
      set([[0,7,-9,1,1,1],[.16,6,-8,0,0,-1],[.62,6,-8,0,0,-1],[.78,6,-8,0,1,1],[.98,6,-8,0,0,0],[1.4,6,-8,0,0,0]]);
      f.view=k>.08&&k<1.25?'forward':'near';f.blink=k>.1&&k<.2;f.free=[-6,-7];
      break;
    case 'speak':{
      // To whoever it is for, with a look aside now and then, and a hand that goes with the words.
      const m=k%4.6;
      const [x,y,lean,lift,tilt]=path(m,[[0,7,-8,0,0,0],[.3,10,-12,0,0,-1],[.7,12,-11,1,0,0],[1.1,9,-12,0,1,0],[1.5,11,-13,0,0,-1],[2.1,7,-8,0,0,0],[2.9,6,-7,0,1,0],[3.3,10,-11,1,0,0],[3.9,8,-9,0,0,1],[4.6,7,-8,0,0,0]]);
      f.wrist=[x,y];Object.assign(f,{lean,lift,tilt});f.free=[-6,-7];
      f.view=m>2.5&&m<3.5?'near':'forward';f.blink=m>2.45&&m<2.58||m>.9&&m<1;
      f.mouth=[1,2,0,1,2,1,0,2,1,1,0,0][Math.floor(k*8)%12];
      break;
    }
    case 'lamp':
      f.view=k<.32?'near':k>2.38?'near':'forward';
      set([[0,7,-9,1,1,1],[.14,10,-11,2,2,1],[.34,14,-18,1,0,0],[.56,11,-26,0,-2,-1],
        [.78,12,-25,0,-1,-1],[1.04,16,-22,2,0,0],[1.33,11,-26,0,-1,-1],
        [1.57,13,-24,0,0,0],[2.15,14,-23,1,0,0],[2.36,12,-15,1,1,1],[2.52,7,-8,0,0,0]]);
      f.free=[-7,-8];f.gaze=k<.36?1:0;
      if(quiet)f.wrist[1]=Math.max(-18,f.wrist[1]);
      break;
    case 'radio':
      f.view=k<.64?'near':'side';
      set([[0,6,-7,0,1,0],[.21,8,-10,1,2,1],[.37,11,-14,1,1,1],[.46,12,-17,2,1,1],
        [.64,14,-22,1,-1,-1],[.94,14,-22,1,0,-1],[1.14,13,-18,1,0,-1],[1.37,8,-11,1,0,0],[1.67,6,-7,0,0,-1]]);
      f.gaze=k<.58?1:-1;
      break;
    case 'look':
      f.view=k%2.5<.55?'forward':'near';
      f.wrist=[6,-8];f.free=[-6,-8];
      f.gaze=moon?-1:1;
      f.lift=Math.sin(k*3.7)>.6?1:0;
      break;
    case 'ride':
      // Over the side at where they are going, with a hand on it.
      f.view=k%3.1<.5?'near':'forward';f.wrist=[6,-7];f.lift=Math.sin(k*2.6)>.8?1:0
      f.gaze=-1;
      break;
    case 'host':
      if(a.act.familiar&&k<1.06){
        // Both arms up and off the ground for a moment: they know who this is.
        set([[0,7,-7,0,1,0],[.14,8,-9,0,2,1],[.3,11,-22,0,-2,-1],[.42,12,-23,0,0,0],[.56,10,-21,0,-2,-1],[.7,12,-23,0,0,0],[.9,9,-13,0,1,1],[1.06,6,-10,0,1,1]]);
        f.free=k>.2&&k<.86?[-f.wrist[0]-1,f.wrist[1]+1]:[-7,-9];
        f.view='forward';f.blink=k>.36&&k<.66;f.flip=direction==='left';
        break;
      }
      set([[0,7,-7,0,0,0],[.13,10,-11,1,1,1],[.32,11,-24,0,-1,-1],
        [.47,16,-21,2,0,0],[.64,10,-24,0,-1,0],[.92,9,-11,1,1,1],
        [1.06,6,-10,0,1,1],[1.23,14,-14,1,-1,-1],[1.34,16,-14,2,0,0],
        [1.7,16,-14,2,0,0],[1.9,10,-10,1,0,0],[2.02,6,-7,0,0,0]]);
      if(k>=1.05 && direction)f.flip=direction==='left';
      f.view=k>.96&&k<1.18?'forward':k>1.16?'side':'near';
      f.gaze=k>1.2?moon?1:-1:0; f.blink=k>.93&&k<1.07; f.free=[-6,-8];
      if(quiet)f.wrist[1]=Math.max(-18,f.wrist[1]);
      break;
    case 'guest':
      if(a.act.familiar){
        // What they still carry held up high, or with nothing to show, both hands.
        set([[0,6,-7,0,1,0],[.2,5,-7,0,2,1],[.42,8,-24,0,-1,-1],[.62,11,-25,1,0,0],[.82,7,-25,-1,-1,-1],[1.02,10,-25,1,0,0],[1.24,8,-14,0,1,1],[1.39,7,-8,0,0,0],[1.53,6,-7,0,0,0]]);
        if(!a.act.shows&&k>.3&&k<1.15)f.free=[-f.wrist[0],f.wrist[1]+1];
        f.view='forward';f.blink=k>.62&&k<.86;
        break;
      }
      set([[0,6,-7,0,1,0],[.2,6,-8,0,0,-1],[.38,9,-15,1,1,0],[.55,11,-23,0,-1,-1],
        [.7,16,-20,1,0,0],[.86,11,-23,0,-1,-1],[1.01,10,-18,1,0,0],
        [1.11,8,-19,2,2,1],[1.24,9,-18,1,0,0],[1.39,7,-8,0,0,0],[1.53,6,-7,0,0,0]]);
      f.blink=k>1.05&&k<1.21;
      f.view=k>1.31?'forward':'near';
      break;
  }
  return f;
}

const fire='#ff9834', glow='#ffffc2', teal='#65ffef', ice='#edffff';
function lantern(p:Pen,x:number,y:number,strength:number,swing:number){
  p.at(x,y,false,()=>{
    const {r,px,line}=p;
    const b=Math.round(swing);
    for(const d of [-3,3]){
      line(0,0,d+b,4,rim,2);line(0,0,d+b,4,'#ffcb70');
    }
    p.at(b,4,false,()=>{
      r(-4,0,9,10,rim);r(-5,0,11,2,rim);r(-5,9,11,2,rim);
      r(-4,0,9,1,'#ffbb52');r(-3,1,7,1,'#c95131');r(-4,9,9,1,fire);
      r(-3,2,7,6,'#f46b1b');r(-2,2,5,6,'#ffae24');r(-1,3,3,5,glow);px(-2,2,glow);
      r(-3,10,7,1,'#843339');
      light(p,0,5,22+strength*17,24+strength*17,'#ff761a',.36+strength*.57);
      light(p,0,5,7+strength*8,9+strength*7,'#ffb41e',.48+strength*.52);
      if(strength>.35){
        const d=Math.round(14-strength*4);
        line(0,-d+3,0,-d,glow);line(d,4,d+4,3,glow);
        line(d-3,5-d,d,2-d,'#fff0a3');line(d-2,3+d,d+1,6+d,'#ffdfa1');
      }
    });
  });
}

export function heldSignal(p:Pen,a:Part,f:Frame,moon:boolean):void {
  if(!a.act)return;
  const {kind,age:k,quiet,shows}=a.act;
  p.at(a.x,a.y,f.flip,()=>{
    const [x,y]=f.wrist;
    const {r,px,line,g}=p;
    if(kind==='letter'&&k>.54&&k<1.23){
      const fold=k<.68||k>1.1, w=fold?9:13;
      const l=x-w+3,b=y-4;
      r(l-1,b-1,w+2,10,rim);r(l,b,w,8,moon?'#a0fcff':'#ffecab');
      r(l,b,w,1,ice);r(l,b+7,w,1,moon?'#6abbdf':'#efa349');
      r(l+2,b+2,w-4,1,moon?'#3373a0':'#9c5250');
      r(l+2,b+4,w-6,1,moon?'#3373a0':'#9c5250');
      r(x-1,y,3,2,moon?ice:clothes(0).s[3]);
      light(p,x,y,18,14,moon?'#51fbff':'#ffb257',.36);
    }
    if(kind==='lamp'||kind==='walkLamp'){
      const pulse=kind==='walkLamp'?0:Math.max(0,1-Math.min(Math.abs(k-.62),Math.abs(k-1.56))*2.75);
      const raise=kind==='lamp'&&!quiet?clamp01((k-.17)/.36)*clamp01((2.48-k)/.30):0;
      const tipX=x+1+Math.round(7*raise), tipY=y-Math.round(15*raise);
      if(raise>.05){
        line(x,y+2,tipX-1,tipY,rim,3);
        line(x+1,y+2,tipX,tipY,'#ffbe51');
        r(tipX-1,tipY-1,4,2,rim);px(tipX,tipY,glow);
      }
      lantern(p,tipX,tipY,quiet?0:pulse,kind==='walkLamp'?Math.sin(k*14):1.5*Math.sin(k*8));
    }
    if(kind==='radio'){
      const hit=clamp01((k-.32)*9)*clamp01((1.56-k)*3.6);
      r(x-4,y+1,7,5,rim);r(x-3,y+2,5,3,'#20749b');r(x-2,y+2,3,2,teal);
      if(hit>0){
        r(x-2,y+2,2,1,ice);
        light(p,x-1,y+2,14,15,'#19e4ff',.85*hit);
        for(const delay of [.29,.48,.67]){
          const u=(k-delay)/.73;
          if(u<0||u>=1)continue;
          const radius=6+u*32;
          g.save();g.globalAlpha=1-u**3;
          for(const outline of [true,false])for(let j=0;j<=52;j++){
            const angle=-1.43+j/48;
            const X=x+Math.cos(angle)*radius,Y=y+Math.sin(angle)*radius;
            if(outline)r(X-1,Y-1,4,4,'#103151');
            else r(X,Y,2,2,j<33?ice:teal);
          }
          g.restore();
        }
      }
    }
    if(kind==='guest'&&shows&&k>.24&&k<1.32){
      const open={x:x+1,y:y-6,k,moon};
      if(shows==='sketchbook')sketchbook(p,open,1,true);else if(shows==='casebook')casebook(p,open,.72,0);else if(shows==='album')print(p,open);else checks(p,open,3);
      r(x-2,y-1,5,4,rim);r(x-1,y-1,3,3,moon?ice:clothes(lookOf(a.id)).s[3]);
    }
    const palm=!shows&&(kind==='host'&&k<.92||kind==='guest'&&k<1)&&y<-15;
    if(palm){
      const skin=moon?ice:clothes(lookOf(a.id)).s[3];
      r(x-2,y-4,5,6,rim);r(x-3,y-2,7,3,rim);
      r(x-1,y-3,3,4,skin);r(x-2,y-1,5,2,skin);px(x,y-3,ice);
      if(!quiet){
        const d=Math.round((kind==='host'?k-.26:k-.51)*8);
        if(d>=0&&d<5){
          line(x+4,y-5-d,x+6,y-8-d,moon?teal:glow);
          line(x+6,y-1,x+9,y-2,ice);
        }
      }
    }
    if(kind==='host'&&k>1.22&&k<1.76){
      const d=moon?1:-1;
      line(x,y-1,x+5,y+d-1,rim,3);
      line(x,y,x+5,y+d,moon?ice:clothes(lookOf(a.id)).s[3],2);
    }
  });
}

import { add, sub, scale, length, clamp, identity, product, multiply, translation, scaling, rotationY, rotationX, inverse, positionOf, yawOf, uniformScale, transformPoint, transformDirection, frameFromHands } from './math.js';
export function axis(value, deadzone=.16) {
  if(!Number.isFinite(value)||Math.abs(value)<=deadzone)return 0;
  return Math.sign(value)*Math.pow(clamp((Math.abs(value)-deadzone)/(1-deadzone),0,1),1.35);
}
export function readGamepad(gamepad) {
  const axes=gamepad?.axes||[],buttons=gamepad?.buttons||[];
  const offset=axes.length>=4?2:0;
  const value=i=>clamp(Number(buttons[i]?.value)||(buttons[i]?.pressed?1:0),0,1);
  return {x:axis(axes[offset]),y:axis(axes[offset+1]),trigger:value(0),grip:value(1),primary:value(4)>.5,secondary:value(5)>.5};
}
export class ButtonEdges {
  constructor(){this.states=new WeakMap();}
  read(source, pad) {
    const prior=this.states.get(source),now={primary:pad.primary,secondary:pad.secondary,trigger:pad.trigger>.6};
    this.states.set(source,now);
    // A newly connected/reconnected controller must release an already-held button first.
    return {primary:!!prior&&now.primary&&!prior.primary,secondary:!!prior&&now.secondary&&!prior.secondary,trigger:!!prior&&now.trigger&&!prior.trigger};
  }
  clear(){this.states=new WeakMap();}
}
export class TwoHandGrab {
  constructor(minScale, maxScale=1){this.minScale=minScale;this.maxScale=maxScale;this.anchor=null;this.justStarted=false;}
  reset(){this.anchor=null;this.justStarted=false;}
  update(root,left,right,pressed) {
    this.justStarted=false;
    if(!pressed||!left||!right){this.reset();return root;}
    const pair=frameFromHands(left,right);
    if(!pair){this.reset();return root;}
    if(!this.anchor){this.anchor={inverse:inverse(pair.matrix),distance:pair.distance,scale:uniformScale(root),root:new Float32Array(root)};this.justStarted=true;return root;}
    const a=this.anchor,ratio=clamp(a.scale*pair.distance/a.distance,this.minScale,this.maxScale)/a.scale;
    // Current two-hand frame × scale × inverse initial frame × initial object.
    // This preserves the grabbed point, permits translation and all 3 rotation axes,
    // and never compounds incremental errors or jumps when the second grip engages.
    return product(pair.matrix,scaling(ratio),a.inverse,a.root);
  }
}
export class Experience {
  constructor(manifest,settings={}) {
    this.manifest=manifest;this.mode='fly';
    this.settings={speed:8,turn:'smooth',quality:'balanced',vignette:true,birdEnvironment:'passthrough',...settings};
    this.rigPosition=[0,0,0];this.rigYaw=0;this.root=identity();this.snapReady=true;this.motion=0;
    this.center=manifest.bounds.min.map((v,i)=>(v+manifest.bounds.max[i])/2);
    this.span=Math.max(manifest.bounds.max[0]-manifest.bounds.min[0],manifest.bounds.max[2]-manifest.bounds.min[2]);
    this.fitScale=1.55/this.span;
    this.grab=new TwoHandGrab(this.fitScale*.35,1);
    this.reset(product(translation([0,1.65,0])));
  }
  get rig(){return product(translation(this.rigPosition),rotationY(this.rigYaw));}
  get modelToTracking(){return this.mode==='fly'?inverse(this.rig):this.root;}
  setMode(mode,head){if(!['fly','bird'].includes(mode))throw Error('Unknown mode');this.mode=mode;this.reset(head);}
  reset(head) {
    this.grab.reset();this.snapReady=true;this.motion=0;
    const hp=positionOf(head);
    if(this.mode==='fly') {
      const s=this.manifest.spawn;this.root=identity();this.rigYaw=s.yaw-yawOf(head);
      const offset=transformDirection(rotationY(this.rigYaw),[hp[0],0,hp[2]]);
      this.rigPosition=[s.position[0]-offset[0],s.position[1],s.position[2]-offset[2]];
    } else {
      this.rigPosition=[0,0,0];this.rigYaw=0;
      const yaw=yawOf(head),forward=transformDirection(rotationY(yaw),[0,0,-1.48]);
      const position=add(hp,add(forward,[0,-.48,0]));
      this.root=product(translation(position),rotationY(yaw+Math.PI-.12),scaling(this.fitScale),translation(scale(this.center,-1)));
    }
  }
  turn(delta,head) {
    if(Math.abs(delta)<1e-12)return; // Avoid Float32 position quantisation when no turn is requested.
    const hp=positionOf(head),before=transformPoint(this.rig,hp);
    this.rigYaw+=delta;
    const rotated=transformDirection(rotationY(this.rigYaw),hp);
    this.rigPosition[0]=before[0]-rotated[0];this.rigPosition[2]=before[2]-rotated[2];
  }
  fly(dt,left,right,head) {
    dt=clamp(dt,0,.05);const x=right?.x||0,y=right?.y||0,vertical=-(left?.y||0);
    if(this.settings.turn==='snap') {
      if(Math.abs(x)<.22)this.snapReady=true;
      if(Math.abs(x)>.65&&this.snapReady){this.turn(-Math.sign(x)*Math.PI/6,head);this.snapReady=false;}
    } else this.turn(-x*Math.PI/4*dt,head);
    // Travel follows the headset's horizontal heading, never its pitch: looking up does not cause ascent.
    const yaw=this.rigYaw+yawOf(head),distance=-y*this.settings.speed*dt;
    this.rigPosition[0]+=-Math.sin(yaw)*distance;this.rigPosition[2]+=-Math.cos(yaw)*distance;
    this.rigPosition[1]+=vertical*this.settings.speed*.7*dt;
    const b=this.manifest.bounds,hp=positionOf(head);
    this.rigPosition[0]=clamp(this.rigPosition[0],b.min[0]-250,b.max[0]+250);
    this.rigPosition[2]=clamp(this.rigPosition[2],b.min[2]-250,b.max[2]+250);
    this.rigPosition[1]=clamp(this.rigPosition[1],b.min[1]+.35-hp[1],b.max[1]+450);
    this.motion=Math.max(Math.abs(y),Math.abs(vertical),this.settings.turn==='smooth'?Math.abs(x):0);
  }
  updateBird(left,right,pressed){this.root=this.grab.update(this.root,left,right,pressed);}
  orbitBird(dx,dy) {
    const center=transformPoint(this.root,this.center);
    this.root=product(translation(center),rotationY(dx),rotationX(dy),translation(scale(center,-1)),this.root);
  }
  zoomBird(factor) {
    const old=uniformScale(this.root),next=clamp(old*factor,this.grab.minScale,this.grab.maxScale),center=transformPoint(this.root,this.center);
    this.root=product(translation(center),scaling(next/old),translation(scale(center,-1)),this.root);
  }
  panBird(dx,dy){this.root=multiply(translation([dx,dy,0]),this.root);}
}

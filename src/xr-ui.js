import { identity, product, multiply, translation, scaling, inverse, transformPoint, transformDirection, positionOf, billboard, add, scale, uniformScale } from './math.js';
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
function rounded(ctx,x,y,w,h,r,fill){ctx.fillStyle=fill;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();}
// Only these three district labels are drawn, in both modes and both Bird backgrounds.
// H&MC geometry remains in the model; its floating annotation is intentionally absent.
export const PROJECT_LABELS = Object.freeze([
  Object.freeze({text:'BANKS',anchor:Object.freeze([-26,158,-24]),accent:'#809c83'}),
  Object.freeze({text:'VISTA',anchor:Object.freeze([-258,162,-105]),accent:'#b1826c'}),
  Object.freeze({text:'GLADES',anchor:Object.freeze([206,157,94]),accent:'#6e9a85'})
]);
const LABEL_WIDTH=384,LABEL_HEIGHT=112;
export class XRUI {
  constructor(renderer,experience) {
    this.renderer=renderer;this.experience=experience;this.visible=false;this.matrix=identity();this.hover=null;this.environment={available:false,active:false};
    this.panel=canvas(1200,1080);this.panelTexture=renderer.texture(this.panel);
    this.wrist=canvas(640,200);this.wristTexture=renderer.texture(this.wrist);
    this.hint=canvas(1100,230);this.hintTexture=renderer.texture(this.hint);this.hintUntil=0;this.hintMatrix=identity();
    this.buttons=[
      {id:'fly',x:50,y:370,w:535,h:108,label:'FLY MODE'},
      {id:'bird',x:615,y:370,w:535,h:108,label:'BIRD MODE'},
      {id:'reset',x:50,y:505,w:535,h:94,label:'RESET VIEW  ·  B'},
      {id:'turn',x:615,y:505,w:535,h:94,label:'TURN'},
      {id:'quality',x:50,y:625,w:535,h:94,label:'DETAIL'},
      {id:'close',x:615,y:625,w:535,h:94,label:'CLOSE MENU  ·  X'},
      {id:'environment',x:50,y:745,w:1100,h:94,label:'BIRD BACKGROUND'},
      {id:'exit',x:50,y:950,w:1100,h:88,label:'LEAVE XR'}
    ];
    this.labels=PROJECT_LABELS.map(l=>{
      const c=canvas(LABEL_WIDTH,LABEL_HEIGHT),ctx=c.getContext('2d');
      rounded(ctx,0,0,LABEL_WIDTH,LABEL_HEIGHT,20,'rgba(28,47,40,.91)');
      rounded(ctx,20,29,7,54,3,l.accent);ctx.font='600 34px sans-serif';
      ctx.fillStyle='#f1f3e8';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(l.text,LABEL_WIDTH/2+7,57,LABEL_WIDTH-60);
      return {...l,texture:renderer.texture(c,true)};
    });
    this.sync();
  }
  sync(){
    const mode=this.experience.mode,s=this.experience.settings,ctx=this.panel.getContext('2d');ctx.clearRect(0,0,this.panel.width,this.panel.height);
    rounded(ctx,0,0,this.panel.width,this.panel.height,34,'#172d25');ctx.fillStyle='#adc6b6';ctx.font='500 26px sans-serif';ctx.fillText('ULU PANDAN   /   DISTRICT XR',50,62);
    ctx.fillStyle='#f6f4e9';ctx.font='600 59px sans-serif';ctx.fillText(mode==='fly'?'Fly through the district.':'Hold the whole district.',50,145);
    ctx.font='32px sans-serif';ctx.fillStyle='#c6d4c9';
    const lines=mode==='fly'?['Left stick: up / down.','Right stick: forward / back; left / right to turn.','A: switch mode.  B: return to the canal trail.']:['Hold BOTH side grips to pick up the model.','Spread / pinch: scale. Move / twist / tilt: transform.','Release either grip: hold still.  B: fit the full district.'];
    lines.forEach((line,i)=>ctx.fillText(line,50,220+i*48));
    for(const b of this.buttons){
      const selected=b.id===mode,disabled=this.isDisabled(b.id),hover=!disabled&&b.id===this.hover;
      rounded(ctx,b.x,b.y,b.w,b.h,16,hover?'#507862':selected?'#8eaf98':'#294438');
      ctx.fillStyle=disabled?'#9aafa1':selected?'#10271d':'#f4f3e9';ctx.font='600 29px sans-serif';ctx.textAlign='center';
      let label=b.label;if(b.id==='turn')label=`TURN: ${s.turn.toUpperCase()}  ·  Y`;if(b.id==='quality')label=`DETAIL: ${s.quality.toUpperCase()}`;
      if(b.id==='environment')label=!this.environment.available?'BIRD BACKGROUND: IMMERSIVE ONLY':`BIRD BACKGROUND: ${s.birdEnvironment==='immersive'?'FULL IMMERSIVE':'PASSTHROUGH'}  ↔`;
      ctx.fillText(label,b.x+b.w/2,b.y+b.h/2+10,b.w-30);
    }
    ctx.textAlign='left';ctx.fillStyle='#a9bfae';ctx.font='25px sans-serif';ctx.fillText(this.environment.available?'Bird background switches in place. Fly always stays fully virtual.':'Passthrough unavailable in this session; leave XR to retry.',50,879);
    ctx.fillText('All projects stay present. Movement pauses while this menu is open.',50,918);
    this.renderer.updateTexture(this.panelTexture,this.panel);
    const w=this.wrist.getContext('2d');w.clearRect(0,0,640,200);rounded(w,0,0,640,200,26,'rgba(24,45,36,.95)');
    w.fillStyle='#edf1df';w.font='600 45px sans-serif';w.fillText(mode==='bird'?`BIRD · ${this.environment.active?'PASSTHROUGH':'IMMERSIVE'}`:'FLY MODE',28,78,584);w.fillStyle='#b9cfbd';w.font='34px sans-serif';w.fillText('A  switch    B  reset    X  menu',28,147);
    this.renderer.updateTexture(this.wristTexture,this.wrist);
  }
  showHint(head,now=performance.now()){
    const mode=this.experience.mode,ctx=this.hint.getContext('2d');ctx.clearRect(0,0,1100,230);rounded(ctx,0,0,1100,230,26,'rgba(24,45,36,.93)');
    ctx.textAlign='center';ctx.fillStyle='#eef1e2';ctx.font='600 43px sans-serif';ctx.fillText(mode==='fly'?'FLY  /  LEFT STICK: UP & DOWN':'BIRD  /  HOLD BOTH SIDE GRIPS',550,65);
    ctx.font='35px sans-serif';ctx.fillStyle='#c7d5c6';ctx.fillText(mode==='fly'?'RIGHT STICK: FORWARD, BACK & TURN':'SPREAD TO ENLARGE  ·  TWIST / TILT TO ROTATE',550,122);
    ctx.font='31px sans-serif';ctx.fillText(mode==='bird'?`${this.environment.active?'PASSTHROUGH':this.environment.available?'FULL IMMERSIVE':'IMMERSIVE ONLY'}  ·  X: menu / background  ·  B: reset`:'A  switch mode    ·    B  reset view    ·    X  menu',550,184,1030);
    this.renderer.updateTexture(this.hintTexture,this.hint);this.hintUntil=now+7000;
    this.hintMatrix=product(head,translation([0,-.36,-1.05]),scaling([.82,.172,1]));
  }
  toggle(head){this.visible=!this.visible;this.hover=null;if(this.visible){this.matrix=product(head,translation([0,-.075,-1.02]),scaling([1.04,1.04*this.panel.height/this.panel.width,1]));this.hintUntil=0;}this.sync();}
  close(){this.visible=false;this.hover=null;}
  isDisabled(id){return id==='environment'&&!this.environment.available;}
  rayHit(rayMatrix){
    if(!this.visible||!rayMatrix)return null;
    const inv=inverse(this.matrix),origin=transformPoint(inv,positionOf(rayMatrix)),direction=transformDirection(inv,transformDirection(rayMatrix,[0,0,-1]));
    if(direction[2]>=-1e-6)return null;
    const t=-origin[2]/direction[2];if(t<0||t>5)return null;
    const x=origin[0]+direction[0]*t,y=origin[1]+direction[1]*t;
    if(Math.abs(x)>.5||Math.abs(y)>.5)return null;
    const px=(x+.5)*this.panel.width,py=(.5-y)*this.panel.height;
    const b=this.buttons.find(b=>!this.isDisabled(b.id)&&px>=b.x&&px<=b.x+b.w&&py>=b.y&&py<=b.y+b.h);
    return {id:b?.id||null,point:transformPoint(this.matrix,[x,y,0])};
  }
  setHover(id){if(this.hover!==id){this.hover=id;this.sync();}}
  draw(vp,model,eye,controllers,head,now){
    const r=this.renderer,e=this.experience,viewer=positionOf(head);
    // One physical label pose for BOTH eyes. Facing each eye separately gave
    // left/right images different geometry and could make near labels swim.
    this.drawLabels(vp,model,viewer);
    // Keep controls readable even after flying inside massing or enlarging Bird over the user.
    // Project labels above still obey normal scene depth.
    r.gl.disable(r.gl.DEPTH_TEST);
    if(this.visible){
      r.plane(vp,this.matrix,this.panelTexture);
      const lines=[];
      for(const c of controllers)if(c.rayMatrix){const hit=this.rayHit(c.rayMatrix),p=positionOf(c.rayMatrix);lines.push(p,hit?.point||add(p,scale(transformDirection(c.rayMatrix,[0,0,-1]),1.5)));}
      r.drawLines(vp,lines,[.68,.86,.70,.95]);
    } else if(now<this.hintUntil)r.plane(vp,this.hintMatrix,this.hintTexture);
    const left=controllers.find(c=>c.hand==='left'&&c.gripMatrix);
    if(left){const p=add(positionOf(left.gripMatrix),[0,.12,0]);r.plane(vp,product(billboard(p,viewer),scaling([.24,.075,1])),this.wristTexture);}
    if(e.grab.anchor){const [left,right]=['left','right'].map(hand=>controllers.find(c=>c.hand===hand&&c.gripMatrix));if(left&&right)r.drawLines(vp,[positionOf(left.gripMatrix),positionOf(right.gripMatrix)],[.97,.69,.32,.9]);}
    r.gl.enable(r.gl.DEPTH_TEST);
  }
  drawLabels(vp,model,viewer){
    const r=this.renderer,e=this.experience,s=uniformScale(model);
    // Compact cards preserve legibility without the empty width of the old long names.
    for(const l of this.labels){
      const p=transformPoint(model,l.anchor),width=e.mode==='fly'?22:Math.min(.21,Math.max(.105,24*s));
      r.plane(vp,product(billboard(p,viewer),scaling([width,width*LABEL_HEIGHT/LABEL_WIDTH,1])),l.texture);
    }
  }
}

import { Renderer, loadDistrict } from './renderer.js';
import { Experience, ButtonEdges, readGamepad } from './interaction.js';
import { XRUI } from './xr-ui.js';
import { XR_CONFIG } from './config.js';
import { birdEnvironment, preferredSessionMode, canShowPassthrough, showPassthrough } from './environment.js';
import { identity, product, translation, rotationX, inverse, multiply, perspective, positionOf, uniformScale, clamp } from './math.js';

const $=id=>document.getElementById(id),canvas=$('scene');
let renderer,experience,ui,manifest,session=null,referenceSpace=null,layer=null,sessionMode=null;
const supported={ar:false,vr:false};
let entering=false,ready=false,pendingReset=false,lastXRTime=0,lastDesktopTime=0;
let latestHead=translation([0,1.65,0]),desktopPitch=.18,controllers=[];
let edges=new ButtonEdges(),grips=new WeakMap(),lastDepthFar=0;
let toastTimer=null,callbackCount=0,statsTime=0,callbackHz=0,errors=[];
const keys=new Set();let pointer=null;
function storedSettings(){try{const v=JSON.parse(localStorage.getItem('upb-xr-settings')||'{}');return {turn:['snap','smooth'].includes(v.turn)?v.turn:'smooth',quality:['performance','balanced','detail'].includes(v.quality)?v.quality:'balanced',speed:[3,8,18].includes(v.speed)?v.speed:8,vignette:typeof v.vignette==='boolean'?v.vignette:true,birdEnvironment:birdEnvironment(v.birdEnvironment)};}catch{return {};}}
function saveSettings(){try{localStorage.setItem('upb-xr-settings',JSON.stringify(experience.settings));}catch{/* Private browsing can disable storage. */}}
function toast(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4500);}
function fatal(error){const text=error?.message||String(error);errors.push(text);console.error(error);$('loading').hidden=true;$('fatal-message').textContent=text;$('fatal').hidden=false;$('enter-vr').disabled=true;}
function desktopHead(){return product(translation([0,1.65,0]),rotationX(desktopPitch));}
function currentHead(){return session?latestHead:desktopHead();}
function passthroughActive(){return showPassthrough(experience?.mode,experience?.settings.birdEnvironment,sessionMode,session?.environmentBlendMode);}
function syncEntry(){
  $('enter-vr').disabled=!ready||entering||!!session;
  $('enter-vr').innerHTML=preferredSessionMode(supported)?'Enter XR <span>↗</span>':'Use a Quest headset <span>↗</span>';
  $('enter-immersive-fallback').disabled=!ready||entering||!!session;
}
function sync(){
  if(!experience)return;
  const bird=experience.mode==='bird';document.body.classList.toggle('bird-mode',bird);
  $('fly-button').classList.toggle('active',!bird);$('bird-button').classList.toggle('active',bird);
  $('fly-button').setAttribute('aria-pressed',String(!bird));$('bird-button').setAttribute('aria-pressed',String(bird));
  $('mode-title').innerHTML=bird?'A whole district.<br>In your hands.':'From the canal.<br>Into the skyline.';
  $('mode-subtitle').textContent=bird?'Hold the district in your room. Passthrough is the headset default.':'Fly at human scale. The surrounding projects stay with you.';
  $('scene-label').textContent=bird?'FULL DISTRICT · BIRD MODE':'CANAL TRAIL · FLY MODE';
  $('turn-setting').value=experience.settings.turn;$('speed-setting').value=String(experience.settings.speed);$('quality-setting').value=experience.settings.quality;$('vignette-setting').checked=experience.settings.vignette;
  $('bird-background-setting').value=experience.settings.birdEnvironment;
  const available=canShowPassthrough(sessionMode,session?.environmentBlendMode);
  $('bird-background-note').textContent=session&&!available?'Passthrough is unavailable in this session. Bird uses a fully virtual background.':supported.ar?'Bird uses your chosen background; Fly always stays fully virtual. Desktop preview stays virtual.':'Passthrough needs a compatible headset and browser. Desktop preview stays virtual.';
  if(ui){ui.environment={available,active:passthroughActive()};ui.sync();}
  syncEntry();saveSettings();
}
function setMode(mode){
  if(!ready)return;
  if(!session)desktopPitch=mode==='bird'?-.18:.18;
  experience.setMode(mode,currentHead());ui.close();sync();
  if(session)ui.showHint(latestHead);else canvas.focus({preventScroll:true});
  updateDepth();
}
function reset(){if(!ready)return;experience.reset(currentHead());ui?.sync();if(session)ui.showHint(latestHead);else toast(experience.mode==='fly'?'Back on the canal trail.':'Full district fitted to view.');updateDepth();}
function toggleHelp(){const panel=$('help-panel');panel.hidden=!panel.hidden;$('help-button').setAttribute('aria-expanded',String(!panel.hidden));}
function menuAction(id){
  if(['fly','bird'].includes(id))setMode(id);
  else if(id==='reset'){reset();ui.close();}
  else if(id==='close')ui.close();
  else if(id==='turn'){experience.settings.turn=experience.settings.turn==='smooth'?'snap':'smooth';sync();}
  else if(id==='quality'){const options=['performance','balanced','detail'];experience.settings.quality=options[(options.indexOf(experience.settings.quality)+1)%3];sync();}
  else if(id==='environment'&&canShowPassthrough(sessionMode,session?.environmentBlendMode)){experience.settings.birdEnvironment=experience.settings.birdEnvironment==='passthrough'?'immersive':'passthrough';sync();}
  else if(id==='exit')session?.end().catch(error=>toast(error.message));
}
function updateDepth(){
  if(!session)return;
  const bird=experience.mode==='bird';
  const far=bird?Math.max(XR_CONFIG.minimumBirdFar,experience.span*uniformScale(experience.root)*3+Math.hypot(experience.root[12],experience.root[13],experience.root[14])+8):XR_CONFIG.flyFar;
  const near=bird?XR_CONFIG.birdNear:XR_CONFIG.flyNear;
  if(Math.abs(lastDepthFar-far)>Math.max(1,lastDepthFar*.15)||session.renderState.depthNear!==near){session.updateRenderState({depthNear:near,depthFar:far});lastDepthFar=far;}
}
async function detectXR(){
  if(!globalThis.isSecureContext){$('support-message').textContent='XR needs HTTPS, or localhost on the headset. Desktop preview is available.';return;}
  if(!navigator.xr){$('support-message').textContent='Desktop preview · Open this HTTPS address in Meta Quest Browser to enter XR.';return;}
  // A failed AR probe must not mask a working VR-only device (or vice versa).
  const checks=await Promise.allSettled(['immersive-ar','immersive-vr'].map(mode=>navigator.xr.isSessionSupported(mode)));
  supported.ar=checks[0].status==='fulfilled'&&checks[0].value===true;
  supported.vr=checks[1].status==='fulfilled'&&checks[1].value===true;
  $('support-message').textContent=supported.ar?'Headset ready · Bird passthrough available · Use both Touch controllers.':supported.vr?'Headset ready · Immersive only; passthrough unavailable.':'Desktop preview · Immersive XR is not available in this browser.';
}
async function enterVR(mode=preferredSessionMode(supported)){
  if(!ready||entering||session)return;
  if(!mode){toast('Open this HTTPS site in Meta Quest Browser, with your controllers connected.');return;}
  entering=true;syncEntry();$('xr-recovery').hidden=true;
  let requested;
  try{
    // AR on capable devices even for Fly: background changes stay within ONE session.
    // Request directly from the click; do not await setup or an ended VR session first.
    requested=await navigator.xr.requestSession(mode,{requiredFeatures:[...XR_CONFIG.requiredFeatures],optionalFeatures:[...XR_CONFIG.optionalFeatures]});
    session=requested;sessionMode=mode;
    session.addEventListener('end',onSessionEnd);
    session.addEventListener('visibilitychange',()=>{experience.grab.reset();edges.clear();grips=new WeakMap();lastXRTime=0;});
    session.addEventListener('inputsourceschange',()=>{experience.grab.reset();edges.clear();grips=new WeakMap();});
    await renderer.gl.makeXRCompatible();
    layer=new XRWebGLLayer(session,renderer.gl,{alpha:mode==='immersive-ar',depth:true,stencil:false,antialias:true,framebufferScaleFactor:XR_CONFIG.framebufferScale});
    // Never override the browser's optical projection/lens correction. Disable
    // app-requested peripheral subsampling; unsupported controls remain optional.
    if('fixedFoveation'in layer){try{layer.fixedFoveation=XR_CONFIG.fixedFoveation;}catch{/* Capability is optional. */}}
    session.updateRenderState({baseLayer:layer,depthNear:XR_CONFIG.flyNear,depthFar:XR_CONFIG.flyFar});
    referenceSpace=await session.requestReferenceSpace('local-floor');
    referenceSpace.addEventListener('reset',()=>{pendingReset=true;experience.grab.reset();edges.clear();});
    pendingReset=true;lastXRTime=0;lastDepthFar=0;controllers=[];edges.clear();grips=new WeakMap();keys.clear();
    document.body.classList.add('xr-active');ui.close();sync();
    session.requestAnimationFrame(onXRFrame);
    const rates=Array.from(session.supportedFrameRates||[]);
    if(typeof session.updateTargetFrameRate==='function'&&rates.includes(XR_CONFIG.requestedFrameRate)){
      session.updateTargetFrameRate(XR_CONFIG.requestedFrameRate).catch(error=>console.info('Frame-rate preference not applied:',error.message));
    }
  }catch(error){
    if(requested){try{await requested.end();}catch{/* Already ended. */}}
    session=null;sessionMode=null;referenceSpace=null;layer=null;document.body.classList.remove('xr-active');
    const fallback=mode==='immersive-ar'&&supported.vr;
    $('xr-recovery-message').textContent=`Could not start ${mode==='immersive-ar'?'passthrough-capable XR':'immersive VR'}: ${error.message}. ${fallback?'Retry Enter XR, or choose the immersive-only option below.':'Use a secure, top-level page and allow immersive access, then retry Enter XR.'}`;
    $('enter-immersive-fallback').hidden=!fallback;$('xr-recovery').hidden=false;
    // No automatic request after rejection: fallback is a new, explicit user gesture.
    sync();
  }finally{entering=false;syncEntry();}
}
function onSessionEnd(){
  session=null;sessionMode=null;referenceSpace=null;layer=null;pendingReset=false;controllers=[];keys.clear();edges.clear();grips=new WeakMap();
  lastXRTime=0;lastDesktopTime=0;ui.close();document.body.classList.remove('xr-active');
  desktopPitch=experience.mode==='bird'?-.18:.18;experience.reset(desktopHead());renderer.updateControllers([],false);sync();
}
function haptic(source){try{const actuator=source?.gamepad?.hapticActuators?.[0];actuator?.pulse?.(.25,30)?.catch?.(()=>{});}catch{/* Haptics are optional. */}}
function readSources(frame,allowActions){
  const result=[];
  for(const source of session.inputSources){
    if(!['left','right'].includes(source.handedness)||source.hand||!source.gamepad)continue;
    const gripPose=source.gripSpace?frame.getPose(source.gripSpace,referenceSpace):null;
    const rayPose=source.targetRaySpace?frame.getPose(source.targetRaySpace,referenceSpace):null;
    const tracked=!!gripPose&&!gripPose.emulatedPosition;
    const pad=readGamepad(source.gamepad),pressed=edges.read(source,pad);
    const latched=(grips.get(source)||false)?pad.grip>.42:pad.grip>.68;
    grips.set(source,latched&&tracked);
    const c={source,hand:source.handedness,pad,pressed,gripping:latched&&tracked,
      gripMatrix:tracked?gripPose.transform.matrix:null,rayMatrix:rayPose&&!rayPose.emulatedPosition?rayPose.transform.matrix:null};
    if(!tracked||!allowActions){pad.x=pad.y=0;c.gripping=false;}
    if(allowActions&&tracked){
      if(c.hand==='right'&&pressed.primary){setMode(experience.mode==='fly'?'bird':'fly');haptic(source);}
      if(c.hand==='right'&&pressed.secondary){reset();haptic(source);}
      if(c.hand==='left'&&pressed.primary){ui.toggle(latestHead);experience.grab.reset();haptic(source);}
      if(c.hand==='left'&&pressed.secondary){menuAction('turn');haptic(source);}
    }
    result.push(c);
  }
  return result;
}
function onXRFrame(time,frame){
  if(!session||frame.session!==session||!referenceSpace)return;
  session.requestAnimationFrame(onXRFrame);
  const pose=frame.getViewerPose(referenceSpace);
  if(!pose){experience.grab.reset();lastXRTime=0;return;}
  latestHead=pose.transform.matrix;
  const dt=lastXRTime?clamp((time-lastXRTime)/1000,0,.05):0;lastXRTime=time;
  const active=session.visibilityState==='visible'&&!pose.emulatedPosition;
  if(pendingReset){experience.reset(latestHead);pendingReset=false;ui.showHint(latestHead,time);updateDepth();}
  controllers=readSources(frame,active);
  const left=controllers.find(c=>c.hand==='left'),right=controllers.find(c=>c.hand==='right');
  if(ui.visible){
    experience.grab.reset();experience.motion=0;
    const hits=controllers.filter(c=>c.rayMatrix).map(c=>({c,hit:ui.rayHit(c.rayMatrix)}));
    ui.setHover(hits.find(x=>x.c.hand==='right'&&x.hit?.id)?.hit.id||hits.find(x=>x.hit?.id)?.hit.id||null);
    for(const {c,hit}of hits)if(active&&hit?.id&&c.pressed.trigger){menuAction(hit.id);haptic(c.source);break;}
  }else if(active){
    if(experience.mode==='fly')experience.fly(dt,left?.pad,right?.pad,latestHead);
    else{
      experience.motion=0;experience.updateBird(left?.gripMatrix,right?.gripMatrix,!!left?.gripping&&!!right?.gripping);
      if(experience.grab.justStarted){haptic(left?.source);haptic(right?.source);}
    }
    if(experience.motion>.05||experience.grab.anchor)ui.hintUntil=0;
  }else{experience.grab.reset();experience.motion=0;}
  updateDepth();
  const activeLayer=session.renderState.baseLayer||layer;
  renderer.begin(activeLayer.framebuffer,passthroughActive());
  const model=experience.modelToTracking,headPosition=positionOf(latestHead),headInverse=inverse(latestHead),details=renderer.selectDetails(model,headPosition,experience.settings.quality);
  renderer.updateControllers(controllers,!!experience.grab.anchor);
  for(const view of pose.views){
    const viewport=activeLayer.getViewport(view);if(!viewport)continue;
    renderer.beginView(viewport);
    // Use the exact runtime eye matrices, including off-axis and canted views.
    const vp=multiply(view.projectionMatrix,view.transform.inverse.matrix),eye=positionOf(view.transform.matrix);
    renderer.district(vp,model,eye,details,experience.mode);
    if(experience.mode==='fly'&&experience.settings.vignette&&!ui.visible)renderer.comfort(experience.motion,view.projectionMatrix,multiply(headInverse,view.transform.matrix));
    renderer.drawControllers(vp);ui.draw(vp,model,eye,controllers,latestHead,time);
  }
  renderer.endViews();
  updateStats(time);
}
function updateStats(time){
  callbackCount++;
  if(time-statsTime>1000){callbackHz=callbackCount*1000/(time-statsTime);callbackCount=0;statsTime=time;
    const s=renderer.stats;$('performance-readout').textContent=`${s.calls} DRAW CALLS · ${Math.round(s.triangles/1000)}K TRIANGLES${session?' / STEREO FRAME':' / VIEW'}`;
    $('scale-readout').textContent=experience.mode==='bird'?`1:${Math.max(1,Math.round(1/uniformScale(experience.root)))} · DISTRICT MODEL`:'1:1 · HUMAN SCALE';
  }
}
function desktopFrame(time){
  requestAnimationFrame(desktopFrame);
  if(!ready||session||entering||document.hidden)return;
  const dt=lastDesktopTime?clamp((time-lastDesktopTime)/1000,0,.05):0;lastDesktopTime=time;
  const head=desktopHead();latestHead=head;
  const editing=['INPUT','SELECT','TEXTAREA','BUTTON'].includes(document.activeElement?.tagName);
  if(experience.mode==='fly'&&!editing){const down=k=>keys.has(k)?1:0;experience.fly(dt,{y:down('KeyQ')-down('KeyE')},{x:down('KeyD')+down('ArrowRight')-down('KeyA')-down('ArrowLeft'),y:down('KeyS')+down('ArrowDown')-down('KeyW')-down('ArrowUp')},head);}
  const [w,h]=renderer.resize(),model=experience.modelToTracking,eye=positionOf(head);
  const near=experience.mode==='fly'?.06:.01,far=experience.mode==='fly'?2500:Math.max(24,experience.span*uniformScale(model)*4+Math.hypot(model[12],model[13],model[14]));
  const vp=multiply(perspective(Math.PI*72/180,w/h,near,far),inverse(head));
  renderer.begin();renderer.gl.viewport(0,0,w,h);const details=renderer.selectDetails(model,eye,experience.settings.quality);
  renderer.district(vp,model,eye,details,experience.mode);ui.drawLabels(vp,model,eye);updateStats(time);
}
function bindEvents(){
  $('fly-button').addEventListener('click',()=>setMode('fly'));$('bird-button').addEventListener('click',()=>setMode('bird'));
  $('reset-button').addEventListener('click',reset);$('enter-vr').addEventListener('click',()=>enterVR());$('enter-immersive-fallback').addEventListener('click',()=>enterVR('immersive-vr'));$('reload').addEventListener('click',()=>location.reload());
  $('help-button').addEventListener('click',toggleHelp);$('close-help').addEventListener('click',toggleHelp);
  $('settings-button').addEventListener('click',()=>{const p=$('settings-panel');p.hidden=!p.hidden;$('settings-button').setAttribute('aria-expanded',String(!p.hidden));});
  for(const [id,key]of[['turn-setting','turn'],['speed-setting','speed'],['quality-setting','quality'],['vignette-setting','vignette'],['bird-background-setting','birdEnvironment']])$(id).addEventListener('change',event=>{
    if(!experience)return;experience.settings[key]=key==='speed'?Number(event.target.value):key==='vignette'?event.target.checked:event.target.value;sync();
  });
  window.addEventListener('keydown',event=>{
    if(!ready||session||['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))return;
    if(['KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.code)){keys.add(event.code);event.preventDefault();}
    if(event.repeat)return;
    if(event.code==='Digit1')setMode('fly');if(event.code==='Digit2')setMode('bird');if(event.code==='KeyR')reset();if(event.code==='KeyH')toggleHelp();
    if(event.code==='Escape'){$('help-panel').hidden=true;$('settings-panel').hidden=true;$('help-button').setAttribute('aria-expanded','false');$('settings-button').setAttribute('aria-expanded','false');}
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>{keys.clear();pointer=null;});
  document.addEventListener('visibilitychange',()=>{keys.clear();lastDesktopTime=0;});
  canvas.addEventListener('pointerdown',event=>{if(!ready||session||event.button>0)return;canvas.focus({preventScroll:true});pointer={id:event.pointerId,x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);});
  canvas.addEventListener('pointermove',event=>{
    if(!pointer||pointer.id!==event.pointerId||session)return;
    const dx=event.clientX-pointer.x,dy=event.clientY-pointer.y;pointer.x=event.clientX;pointer.y=event.clientY;
    if(experience.mode==='bird'){if(event.shiftKey)experience.panBird(dx*.002,-dy*.002);else experience.orbitBird(dx*.006,dy*.006);}
    else{experience.turn(-dx*.004,desktopHead());desktopPitch=clamp(desktopPitch-dy*.004,-1.2,1.2);}
  });
  const release=()=>{pointer=null;};canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);canvas.addEventListener('lostpointercapture',release);
  canvas.addEventListener('wheel',event=>{if(ready&&experience.mode==='bird'&&!session){event.preventDefault();const units=event.deltaMode===1?16:event.deltaMode===2?canvas.clientHeight:1;experience.zoomBird(Math.exp(-clamp(event.deltaY*units,-500,500)*.0015));}},{passive:false});
  canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();ready=false;session?.end().catch(()=>{});fatal(Error('Graphics context was lost. Reload the page to rebuild the model.'));});
}
async function start(){
  bindEvents();
  try{
    renderer=new Renderer(canvas);
    const support=detectXR();const data=await loadDistrict(message=>$('load-message').textContent=message);manifest=data.manifest;
    renderer.upload(manifest,data.binary);experience=new Experience(manifest,storedSettings());ui=new XRUI(renderer,experience);
    experience.reset(desktopHead());await support;ready=true;sync();
    $('loading').hidden=true;syncEntry();
    if(new URLSearchParams(location.search).get('mode')==='bird')setMode('bird');
    requestAnimationFrame(desktopFrame);
  }catch(error){fatal(error);}
}
// Read-only diagnostics for development and on-device browser inspection. No user data or network logging.
Object.defineProperty(window,'UPBXR',{value:Object.freeze({
  get snapshot(){return {version:'1.1.2',ready,mode:experience?.mode,xr:!!session,sessionVisible:session?.visibilityState||null,
    sessionMode,environmentBlendMode:session?.environmentBlendMode||null,xrSupport:{...supported},passthroughAvailable:canShowPassthrough(sessionMode,session?.environmentBlendMode),passthroughActive:passthroughActive(),
    root:experience?Array.from(experience.root):null,rig:experience?Array.from(experience.rig):null,
    modelToTracking:experience?Array.from(experience.modelToTracking):null,grabbed:!!experience?.grab.anchor,
    menuOpen:!!ui?.visible,settings:experience?{...experience.settings}:null,draw:{...renderer?.stats},
    callbackHz,requestedFrameRate:XR_CONFIG.requestedFrameRate,actualSessionFrameRate:session?.frameRate||null,
    projectLabels:ui?.labels.map(l=>l.text)||[],
    xrRendering:layer?{framebufferScaleRequested:XR_CONFIG.framebufferScale,fixedFoveationRequested:XR_CONFIG.fixedFoveation,
      fixedFoveationActual:typeof layer.fixedFoveation==='number'?layer.fixedFoveation:null,
      framebufferWidth:layer.framebufferWidth,framebufferHeight:layer.framebufferHeight}:null,
    projects:manifest?.projects,baseTriangleCount:manifest?.stats.baseTriangleCount,errors:[...errors]};}
})});
start();

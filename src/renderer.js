import { identity, multiply, inverse, transformPoint, uniformScale, intersectsFrustum, sub, cross, normalize, length, scale } from './math.js';
// Only authored display boards are mode-specific. Buildings, terrain, roads and
// all neighbouring projects remain present; colour/category never controls this.
export function meshVisibleInMode(mesh, mode) {
  return mode !== 'bird' || mesh.role !== 'model-base';
}
const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNorm; layout(location=2) in vec2 aUV;
layout(location=3) in vec3 iP; layout(location=4) in vec3 iX; layout(location=5) in vec3 iY; layout(location=6) in vec3 iZ;
layout(location=7) in vec3 iCol; layout(location=8) in vec4 iMeta;
layout(location=9) in vec3 aCol; layout(location=10) in vec4 aMeta;
uniform mat4 uVP, uModel; uniform bool uInstanced;
out vec3 vLocal,vNorm,vCol; out vec2 vUV; flat out vec4 vMeta;
void main(){vec3 p=aPos;vNorm=aNorm;vCol=aCol;vMeta=aMeta;
 if(uInstanced){p=iP+iX*aPos.x+iY*aPos.y+iZ*aPos.z;
 vNorm=normalize(iX*aNorm.x/max(dot(iX,iX),.000001)+iY*aNorm.y/max(dot(iY,iY),.000001)+iZ*aNorm.z/max(dot(iZ,iZ),.000001));vCol=iCol;vMeta=iMeta;}
 vLocal=p;vUV=aUV;gl_Position=uVP*uModel*vec4(p,1.);}`;
const fragment = `#version 300 es
precision highp float;
in vec3 vLocal,vNorm,vCol;in vec2 vUV;flat in vec4 vMeta;
uniform sampler2D uNumbers;out vec4 outColor;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){vec3 c=vCol,n=normalize(vNorm);int material=int(vMeta.x+.5);
 if(material==1){vec2 uv=vUV;float fine=1.-smoothstep(.08,.4,max(fwidth(uv.x),fwidth(uv.y)));
 float mull=step(.962,fract(uv.x*3.));float bar=step(abs(uv.y-.37),.018);
 float rim=max(max(step(uv.x,.018),step(.982,uv.x)),max(step(uv.y,.025),step(.975,uv.y)));
 c=mix(c*mix(.78,1.2,uv.y),vec3(.55,.56,.52),max(rim,max(mull,bar))*fine*.8);}
 else if(material==2){float fine=1.-smoothstep(.04,.2,fwidth(vUV.y));float slat=step(.42,fract(vUV.y*8.));c=mix(c*.7,mix(c*.38,vec3(.65,.65,.59),slat),fine);}
 else if(material==3||material==4||material==6){vec2 p=vLocal.xz*3.;float fine=1.-smoothstep(.3,1.3,length(fwidth(p)));c*=1.+fine*(hash(floor(p))-.5)*.12;}
 else if(material==8){float ix=mod(vMeta.w,8.),iy=floor(vMeta.w/8.);c=texture(uNumbers,(vec2(ix,7.-iy)+vUV)/8.).rgb;}
 else if(material==9&&n.y>.8){vec2 p=vec2(dot(vLocal.xz,vec2(.845847,.533426))/2.4,dot(vLocal.xz,vec2(-.533426,.845847))/.32);vec2 fw=max(fwidth(p),vec2(.0001));float fine=1.-smoothstep(.18,.85,max(fw.x,fw.y));vec2 edge=min(fract(p),1.-fract(p));float seam=max(1.-smoothstep(.014,.014+fw.y,edge.y),1.-smoothstep(.004,.004+fw.x,edge.x));c*=1.-fine*seam*.25;}
 vec3 sun=normalize(vec3(-.5,1.,-.55));float sky=.5+.5*n.y;
 float diffuse=max(dot(n,sun),0.),fill=max(dot(n,normalize(vec3(-.6,.4,.8))),0.);
 vec3 lit=c*(.43+.23*sky+.43*diffuse+.10*fill)*1.06;
 lit*=mix(.90,1.,smoothstep(0.,6.,vLocal.y));
 outColor=vec4(clamp(lit,0.,1.),material==10?clamp(vMeta.w,0.,1.):1.);}`;
const uiVertex=`#version 300 es
precision highp float;layout(location=0)in vec2 p;layout(location=1)in vec2 uv;uniform mat4 uMVP;out vec2 vUV;
void main(){vUV=uv;gl_Position=uMVP*vec4(p,0.,1.);}`;
const uiFragment=`#version 300 es
precision highp float;in vec2 vUV;uniform sampler2D uTexture;out vec4 color;void main(){color=texture(uTexture,vUV);if(color.a<.01)discard;}`;
const lineVertex=`#version 300 es
precision highp float;layout(location=0)in vec3 p;uniform mat4 uVP;void main(){gl_Position=uVP*vec4(p,1.);}`;
const lineFragment=`#version 300 es
precision highp float;uniform vec4 uColor;out vec4 color;void main(){color=uColor;}`;
const vignetteVertex=`#version 300 es
out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}`;
const vignetteFragment=`#version 300 es
precision highp float;
in vec2 uv;uniform float uStrength;uniform mat4 uInverseProjection,uEyeToHead;out vec4 color;
void main(){
 // XR frusta may be asymmetric or canted. Reconstruct the ray for THIS eye,
 // then evaluate the same head-relative angular aperture in both eye images.
 // This only blends a tint; it never warps/resamples the scene or changes FOV.
 vec4 eye=uInverseProjection*vec4(uv*2.-1.,-1.,1.);
 vec3 ray=normalize(mat3(uEyeToHead)*(eye.xyz/eye.w));
 float a=(1.-smoothstep(.573576436,.866025404,-ray.z))*uStrength*.72;
 color=vec4(.06,.09,.08,a);
}`;
function compile(gl,vs,fs) {
  const program=gl.createProgram(),shaders=[];
  for(const [type,source]of[[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
    const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(`Shader compile: ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(program,shader);shaders.push(shader);
  }
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(`Shader link: ${gl.getProgramInfoLog(program)}`);
  for(const shader of shaders)gl.deleteShader(shader);
  return {program,uniforms:new Map()};
}
export async function loadDistrict(status=()=>{}) {
  status('Reading district manifest');
  const url=new URL('../assets/district/manifest.json',import.meta.url),response=await fetch(url);
  if(!response.ok)throw Error(`Model manifest: HTTP ${response.status}`);
  const manifest=await response.json();
  if(manifest.format!=='UPBX-1')throw Error('Unsupported model format');
  status('Loading Banks and all surrounding projects');
  const binaryResponse=await fetch(new URL(manifest.binary,url));
  if(!binaryResponse.ok)throw Error(`Model data: HTTP ${binaryResponse.status}`);
  let binary=await binaryResponse.arrayBuffer();const magic=new Uint8Array(binary,0,Math.min(binary.byteLength,2));
  if(magic[0]===31&&magic[1]===139){
    if(typeof DecompressionStream==='undefined')throw Error('This browser needs native gzip decompression. Update Meta Quest Browser.');
    binary=await new Response(new Blob([binary]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  if(binary.byteLength!==manifest.uncompressedBytes)throw Error('Incomplete model download. Reload to retry.');
  if(globalThis.crypto?.subtle){const digest=await crypto.subtle.digest('SHA-256',binary);const hex=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');if(hex!==manifest.sha256)throw Error('Model checksum mismatch. Clear this site’s cache and reload.');}
  status('Preparing the district');
  return {manifest,binary};
}
export class Renderer {
  constructor(canvas) {
    this.canvas=canvas;
    const gl=this.gl=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:true,powerPreference:'high-performance',xrCompatible:true});
    if(!gl)throw Error('WebGL 2 is unavailable. Enable hardware acceleration or update the browser.');
    this.main=compile(gl,vertex,fragment);this.ui=compile(gl,uiVertex,uiFragment);this.line=compile(gl,lineVertex,lineFragment);this.vignette=compile(gl,vignetteVertex,vignetteFragment);
    this.emptyVAO=gl.createVertexArray();this.meshes=[];this.primitives={};this.stats={calls:0,triangles:0,eyes:0,detailInstances:0,modelBaseInstances:0};
    this.uiVAO=gl.createVertexArray();gl.bindVertexArray(this.uiVAO);
    const uiBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,uiBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-.5,-.5,0,0,.5,-.5,1,0,.5,.5,1,1,-.5,-.5,0,0,.5,.5,1,1,-.5,.5,0,1]),gl.STATIC_DRAW);
    for(const [i,n,o]of[[0,2,0],[1,2,2]]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,16,o*4);}
    this.lineVAO=gl.createVertexArray();gl.bindVertexArray(this.lineVAO);this.lineBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.lineBuffer);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,12,0);
    this.numbers=this.makeNumbers();
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.CULL_FACE);
    gl.clearColor(.87,.91,.89,1);
  }
  u(p,name){if(!p.uniforms.has(name))p.uniforms.set(name,this.gl.getUniformLocation(p.program,name));return p.uniforms.get(name);}
  makeNumbers(){const c=document.createElement('canvas');c.width=c.height=1024;const x=c.getContext('2d');x.fillStyle='#eeeadf';x.fillRect(0,0,1024,1024);x.fillStyle='#5f594a';x.textAlign='center';x.textBaseline='middle';x.font='500 64px sans-serif';for(let i=0;i<64;i++)x.fillText(String(i),i%8*128+64,Math.floor(i/8)*128+66);return this.texture(c,true);}
  texture(canvas,mipmap=false){const gl=this.gl,texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,mipmap?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);if(mipmap)gl.generateMipmap(gl.TEXTURE_2D);return texture;}
  updateTexture(texture,canvas){const gl=this.gl;gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);}
  upload(manifest,binary) {
    const gl=this.gl;this.manifest=manifest;
    for(const[kind,p]of Object.entries(manifest.primitives)){
      const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(binary,p.byteOffset,p.floatLength),gl.STATIC_DRAW);this.primitives[kind]={...p,buffer};
    }
    for(const item of manifest.meshes){
      const values=new Float32Array(binary,item.byteOffset,item.floatLength);
      const m=this.createMesh(item.primitive,values,item.transparent?gl.DYNAMIC_DRAW:gl.STATIC_DRAW);Object.assign(m,item);
      if(item.transparent){m.values=new Float32Array(values);m.sorted=new Float32Array(values.length);m.order=Array.from({length:values.length/45},(_,i)=>i);}
      this.meshes.push(m);
    }
    this.controllers=this.createMesh('box',new Float32Array(19*12),gl.DYNAMIC_DRAW);
    this.controllers.count=0;
  }
  createMesh(primitive,values,usage){
    const gl=this.gl,vao=gl.createVertexArray();gl.bindVertexArray(vao);
    const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,values,usage);
    const attr=(i,n,offset,stride,divisor=0)=>{gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,stride,offset*4);gl.vertexAttribDivisor(i,divisor);};
    if(primitive==='static'){
      for(const[i,n,o]of[[0,3,0],[1,3,3],[2,2,6],[9,3,8],[10,4,11]])attr(i,n,o,60);
      return {vao,buffer,primitive,count:values.length/15,vertices:values.length/15};
    }
    for(const[i,n,o]of[[3,3,0],[4,3,3],[5,3,6],[6,3,9],[7,3,12],[8,4,15]])attr(i,n,o,76,1);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.primitives[primitive].buffer);
    for(const[i,n,o]of[[0,3,0],[1,3,3],[2,2,6]])attr(i,n,o,32);
    return {vao,buffer,primitive,count:values.length/19,vertices:this.primitives[primitive].vertices};
  }
  resize(){const dpr=Math.min(globalThis.devicePixelRatio||1,1.5),w=Math.round(this.canvas.clientWidth*dpr),h=Math.round(this.canvas.clientHeight*dpr);if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}return [w,h];}
  begin(framebuffer=null,passthrough=false){
    const gl=this.gl;gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.disable(gl.SCISSOR_TEST);gl.depthMask(true);
    // Clear every frame: no residual transparent background on mode/session changes.
    // Transparent black is required for the premultiplied-alpha XR compositor.
    gl.clearColor(...(passthrough?[0,0,0,0]:[.87,.91,.89,1]));
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);this.stats={calls:0,triangles:0,eyes:0,detailInstances:0,modelBaseInstances:0};
  }
  beginView(viewport){
    // Do not infer side-by-side halves or use canvas/CSS dimensions in XR.
    // Scissor also confines wide lines / overlay fragments to their own eye.
    const gl=this.gl,{x,y,width,height}=viewport;
    gl.viewport(x,y,width,height);gl.scissor(x,y,width,height);gl.enable(gl.SCISSOR_TEST);
  }
  endViews(){this.gl.disable(this.gl.SCISSOR_TEST);}
  blend(){
    const gl=this.gl;gl.enable(gl.BLEND);
    // Straight-alpha shader output -> premultiplied framebuffer. In particular,
    // never reduce destination alpha below 1 over an immersive opaque background.
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  }
  selectDetails(modelToTracking,eye,quality){
    if(quality==='performance')return [];
    const local=transformPoint(inverse(modelToTracking),eye),maxDistance=quality==='detail'?140:85,budget=quality==='detail'?65000:23000;
    const candidates=this.meshes.filter(m=>m.detail).map(m=>{let d=0;for(let k=0;k<3;k++){const gap=Math.max(m.bounds.min[k]-local[k],0,local[k]-m.bounds.max[k]);d+=gap*gap;}return {mesh:m,d};}).filter(x=>x.d<maxDistance*maxDistance).sort((a,b)=>a.d-b.d);
    const result=[];let count=0;
    for(const {mesh}of candidates){if(count>=budget)break;result.push(mesh);count+=mesh.count;}
    this.stats.detailInstances=count;return result;
  }
  setMain(vp,model){const gl=this.gl,p=this.main;gl.useProgram(p.program);gl.uniformMatrix4fv(this.u(p,'uVP'),false,vp);gl.uniformMatrix4fv(this.u(p,'uModel'),false,model);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.numbers);gl.uniform1i(this.u(p,'uNumbers'),0);}
  drawMesh(m){const gl=this.gl;gl.bindVertexArray(m.vao);gl.uniform1i(this.u(this.main,'uInstanced'),m.primitive!=='static');if(m.primitive==='static'){gl.drawArrays(gl.TRIANGLES,0,m.count);this.stats.triangles+=m.count/3;}else{gl.drawArraysInstanced(gl.TRIANGLES,0,m.vertices,m.count);this.stats.triangles+=m.vertices/3*m.count;}this.stats.calls++;if(m.role==='model-base')this.stats.modelBaseInstances+=m.count;}
  district(vp,model,eye,details,mode='fly'){
    const gl=this.gl;this.stats.eyes++;gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.disable(gl.BLEND);this.setMain(vp,model);
    for(const m of this.meshes)if(!m.detail&&!m.transparent&&meshVisibleInMode(m,mode))this.drawMesh(m);
    const modelVP=multiply(vp,model);
    for(const m of details)if(meshVisibleInMode(m,mode)&&intersectsFrustum(modelVP,m.bounds))this.drawMesh(m);
    const localEye=transformPoint(inverse(model),eye);
    for(const m of this.meshes)if(m.transparent&&meshVisibleInMode(m,mode)){
      const distance=i=>{const j=i*45,p=[0,1,2].map(k=>(m.values[j+k]+m.values[j+15+k]+m.values[j+30+k])/3);return p.reduce((s,v,k)=>s+(v-localEye[k])**2,0);};
      m.order.sort((a,b)=>distance(b)-distance(a));m.order.forEach((j,i)=>m.sorted.set(m.values.subarray(j*45,j*45+45),i*45));
      gl.bindBuffer(gl.ARRAY_BUFFER,m.buffer);gl.bufferSubData(gl.ARRAY_BUFFER,0,m.sorted);this.blend();gl.depthMask(false);this.drawMesh(m);
    }
    gl.depthMask(true);gl.disable(gl.BLEND);
  }
  updateControllers(controllers,grabbed){
    const gl=this.gl,rows=[];
    const append=(m,offset,size,color)=>{const p=transformPoint(m,offset);rows.push(...p,...[m[0],m[1],m[2]].map(v=>v*size[0]),...[m[4],m[5],m[6]].map(v=>v*size[1]),...[m[8],m[9],m[10]].map(v=>v*size[2]),...color,0,0,0,0);};
    for(const c of controllers){if(!c.gripMatrix)continue;
      append(c.gripMatrix,[0,-.018,.018],[.032,.10,.033],[.21,.26,.24]);
      append(c.gripMatrix,[0,.025,-.008],[.054,.028,.064],[.78,.81,.74]);
      append(c.gripMatrix,[0,.041,-.01],[.027,.004,.035],grabbed?[.85,.55,.22]:c.hand==='left'?[.27,.65,.58]:[.79,.49,.24]);
    }
    this.controllers.count=rows.length/19;gl.bindBuffer(gl.ARRAY_BUFFER,this.controllers.buffer);gl.bufferSubData(gl.ARRAY_BUFFER,0,new Float32Array(rows));
  }
  drawControllers(vp){if(!this.controllers.count)return;this.setMain(vp,identity());this.drawMesh(this.controllers);}
  drawLines(vp,points,color=[.45,.8,.69,.8]){if(!points.length)return;const gl=this.gl,p=this.line;gl.useProgram(p.program);gl.bindVertexArray(this.lineVAO);gl.bindBuffer(gl.ARRAY_BUFFER,this.lineBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(points.flat()),gl.DYNAMIC_DRAW);gl.uniformMatrix4fv(this.u(p,'uVP'),false,vp);gl.uniform4fv(this.u(p,'uColor'),color);this.blend();gl.drawArrays(gl.LINES,0,points.length);gl.disable(gl.BLEND);this.stats.calls++;}
  plane(vp,model,texture){const gl=this.gl,p=this.ui;gl.useProgram(p.program);gl.bindVertexArray(this.uiVAO);gl.uniformMatrix4fv(this.u(p,'uMVP'),false,multiply(vp,model));gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(this.u(p,'uTexture'),0);this.blend();gl.depthMask(false);gl.drawArrays(gl.TRIANGLES,0,6);gl.depthMask(true);gl.disable(gl.BLEND);this.stats.calls++;this.stats.triangles+=2;}
  comfort(strength,projection,eyeToHead){
    if(strength<.01)return;
    const gl=this.gl,p=this.vignette;gl.useProgram(p.program);gl.bindVertexArray(this.emptyVAO);
    gl.uniform1f(this.u(p,'uStrength'),strength);
    gl.uniformMatrix4fv(this.u(p,'uInverseProjection'),false,inverse(projection));
    gl.uniformMatrix4fv(this.u(p,'uEyeToHead'),false,eyeToHead);
    gl.disable(gl.DEPTH_TEST);this.blend();gl.depthMask(false);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.depthMask(true);gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);this.stats.calls++;
  }
}

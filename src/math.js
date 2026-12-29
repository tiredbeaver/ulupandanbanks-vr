/** Small, dependency-free, column-major math. Distances are metres; angles radians. */
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const add = (a, b) => a.map((x, i) => x + b[i]);
export const sub = (a, b) => a.map((x, i) => x - b[i]);
export const scale = (a, s) => a.map(x => x * s);
export const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
export const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
export const length = a => Math.hypot(...a);
export function normalize(a, fallback = [0, 1, 0]) { const l = length(a); return l > 1e-9 ? scale(a, 1/l) : [...fallback]; }
export const identity = () => new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
export function multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    out[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3];
  }
  return out;
}
export const product = (...matrices) => matrices.reduce((a,b) => multiply(a,b), identity());
export function translation(p) { const m = identity(); m.set(p, 12); return m; }
export function scaling(s) { const m = identity(); const v = Array.isArray(s) ? s : [s,s,s]; m[0]=v[0];m[5]=v[1];m[10]=v[2];return m; }
export function rotationX(a) { const c=Math.cos(a),s=Math.sin(a);return new Float32Array([1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]); }
export function rotationY(a) { const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]); }
export function rotationZ(a) { const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]); }
export function transformPoint(m, p) {
  const [x,y,z]=p, w=m[3]*x+m[7]*y+m[11]*z+m[15];
  return [(m[0]*x+m[4]*y+m[8]*z+m[12])/w,(m[1]*x+m[5]*y+m[9]*z+m[13])/w,(m[2]*x+m[6]*y+m[10]*z+m[14])/w];
}
export const transformDirection = (m,p) => [m[0]*p[0]+m[4]*p[1]+m[8]*p[2],m[1]*p[0]+m[5]*p[1]+m[9]*p[2],m[2]*p[0]+m[6]*p[1]+m[10]*p[2]];
export const positionOf = m => [m[12],m[13],m[14]];
export const uniformScale = m => Math.hypot(m[0],m[1],m[2]);
export const yawOf = m => Math.atan2(m[8],m[10]);
export function inverse(a) {
  // Gauss-Jordan with partial pivoting; used on a handful of transforms, not geometry.
  const rows = Array.from({length:4},(_,r)=>Array.from({length:8},(_,c)=>c<4?a[c*4+r]:Number(c-4===r)));
  for(let c=0;c<4;c++) {
    let pivot=c; for(let r=c+1;r<4;r++)if(Math.abs(rows[r][c])>Math.abs(rows[pivot][c]))pivot=r;
    if(Math.abs(rows[pivot][c])<1e-12)throw Error('Singular transform');
    [rows[c],rows[pivot]]=[rows[pivot],rows[c]];
    const divisor=rows[c][c]; for(let k=0;k<8;k++)rows[c][k]/=divisor;
    for(let r=0;r<4;r++)if(r!==c){const f=rows[r][c];for(let k=0;k<8;k++)rows[r][k]-=f*rows[c][k];}
  }
  const out = new Float32Array(16);
  for(let c=0;c<4;c++)for(let r=0;r<4;r++)out[c*4+r]=rows[r][c+4];
  return out;
}
export function perspective(fov, aspect, near, far) {
  const f=1/Math.tan(fov/2),m=new Float32Array(16);
  m[0]=f/aspect;m[5]=f;m[10]=(far+near)/(near-far);m[11]=-1;m[14]=2*far*near/(near-far);return m;
}
export function frameFromHands(left, right) {
  const lp=positionOf(left),rp=positionOf(right),span=sub(rp,lp),distance=length(span);
  if(distance<.075)return null;
  const x=normalize(span),up=add([left[4],left[5],left[6]],[right[4],right[5],right[6]]);
  let y=sub(up,scale(x,dot(up,x)));
  if(length(y)<.08)y=sub([0,1,0],scale(x,x[1]));
  if(length(y)<.08)y=sub([0,0,1],scale(x,x[2]));
  y=normalize(y);const z=normalize(cross(x,y));y=normalize(cross(z,x));
  const mid=scale(add(lp,rp),.5),matrix=identity();matrix.set(x,0);matrix.set(y,4);matrix.set(z,8);matrix.set(mid,12);
  return {matrix,distance,mid};
}
export function billboard(position, viewer) {
  const z=normalize(sub(viewer,position),[0,0,1]),x=normalize(cross([0,1,0],z),[1,0,0]),y=normalize(cross(z,x));
  const m=identity();m.set(x,0);m.set(y,4);m.set(z,8);m.set(position,12);return m;
}
export function intersectsFrustum(vp, bounds) {
  // Conservative clip-space AABB test. Do not cull base meshes by project or mode.
  const planes = Array.from({length:6},()=>true);
  for(const x of [bounds.min[0],bounds.max[0]])for(const y of [bounds.min[1],bounds.max[1]])for(const z of [bounds.min[2],bounds.max[2]]) {
    const p=[x,y,z,1]; const q=[0,1,2,3].map(r=>p.reduce((s,v,c)=>s+vp[c*4+r]*v,0));
    const tests=[q[0]<-q[3],q[0]>q[3],q[1]<-q[3],q[1]>q[3],q[2]<-q[3],q[2]>q[3]];
    tests.forEach((v,i)=>planes[i]&&=v);
  }
  return !planes.some(Boolean);
}

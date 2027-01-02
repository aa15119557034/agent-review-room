// what moves: run the page's updaters at several times and compare
const W=worldBase,S=W.scene,st=W.station; const p=st.ctx.player.position.clone();
const P=st.toWorld(p.clone()); const THREE=await import('three');
const base=new Map(), out={}; const snap=()=>{const m=new Map();S.traverse(o=>{m.set(o,[o.position.toArray().join(),o.quaternion.toArray().join(),o.scale.toArray().join(),o.visible,o.isMesh&&!Array.isArray(o.material)?o.material.uuid:'',o.isMesh?o.geometry.attributes.position?.version:0,o.isInstancedMesh?o.instanceMatrix.version:0])});return m};
const nm=o=>{const w=[];for(let q=o;q&&q.parent&&w.length<5;q=q.parent)w.push(q.name||'#'+q.parent.children.indexOf(q));return w.join('<')};
const cam=W.camera.position.clone();
let a=snap();
for(const [t,x,z] of [[3,-6,8.5],[10,5.5,18],[24,6.3,43.5],[45,0,30],[52,-12,-30],[60,0,30],[110,0,30]]){ const f=st.toWorld(new THREE.Vector3(x,1,z)); for(let i=0;i<30;i++) st.update(0.05,t+i*.05,f); const b=snap(); for(const [o,v] of b){const u=a.get(o); if(!u)continue; const ch=['pos','rot','scl','vis','mat','geo','inst'].filter((k,i)=>u[i]!==v[i]); if(ch.length){const e=out[nm(o)]??=new Set(); ch.forEach(c=>e.add(c));}} a=b;}
st.update(0,14,P);
return Object.entries(out).map(([k,v])=>k+' : '+[...v].join(','));

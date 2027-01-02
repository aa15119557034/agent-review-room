const M=await import('/__x/farvis.js?'+Date.now());
const S=worldBase.scene,O=worldBase.station.root.position;S.updateMatrixWorld(true);
window.__far=M.farVisibility();
const G=new Map();let near=0;
for(const[o,mm]of window.__far){if(o.geometry.attributes.aNode)continue;const b=M.worldBox(o);if(M.inRegion(b,O)){near++;continue}
let p=[],q=o;while(q&&q!==S){p.unshift(q.name||'?');q=q.parent}const k=p.slice(0,3).join('/')+'|'+([].concat(o.material)[0].name||o.material.type);let e=G.get(k);if(!e)G.set(k,e=[0,0,0,0]);e[0]++;const t=(o.geometry.index?.count||o.geometry.attributes.position.count)/3;e[1]+=o.isInstancedMesh?mm.size:1;e[2]+=t*(o.isInstancedMesh?mm.size:1);for(const v of mm.values())e[3]=Math.max(e[3],v)}
return {near,n:window.__far.size,rows:[...G].sort((a,b)=>b[1][2]-a[1][2]).map(x=>[x[0],...x[1]].join(' '))};

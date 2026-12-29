const W=worldBase,S=W.scene,O=W.station.root.position;W.station.update(0,14,W.camera.position);S.updateMatrixWorld(true);
const L=[];const f=(v)=>+v.toFixed(1);
const tri=o=>{let t=0;o.traverse(m=>{if(m.isMesh)t+=(m.geometry.index?.count||m.geometry.attributes.position?.count||0)/3*(m.isInstancedMesh?m.count:1)});return t|0};
const nm=(o)=>{const e=o.matrixWorld.elements;return `${o.name||'·'}#${o.parent?.children.indexOf(o)}${o.isInstancedMesh?'I'+o.count:o.isMesh?'M':''}${o.visible?'':'!'} ${o.isMesh?[].concat(o.material)[0].name:''} t${tri(o)} @${f(e[12]-O.x)},${f(e[13]-O.y)},${f(e[14]-O.z)}`};
const walk=(o,d,max)=>{L.push(' '.repeat(d)+nm(o));if(d<max)for(const c of o.children.slice(0,60))walk(c,d+1,max)};
S.traverse(o=>{if(o.name==='dynamic')walk(o,0,2)});
L.push('=== top');for(const c of S.children)L.push(nm(c)+' ['+c.children.slice(0,12).map(x=>x.name).join()+']');
L.push('=== garden');const g=S.getObjectByName('garden');if(g)walk(g,0,1);
return L.map(l=>l.slice(0,190));

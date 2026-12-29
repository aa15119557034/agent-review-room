const THREE = await import('three');
const W=worldBase,S=W.scene; S.updateMatrixWorld(true);
const O=W.station.root.position; const rows=[];const b=new THREE.Box3();
S.traverse(o=>{ if(!(o.isMesh||o.isPoints||o.isLine||o.isSprite))return; let vis=true;const path=[];for(let p=o;p;p=p.parent){if(!p.visible)vis=false;if(p!==o)path.push(p.name||'?');}
 const m=[].concat(o.material)[0],g=o.geometry; let bb=null; try{ if(o.isInstancedMesh){o.computeBoundingBox();b.copy(o.boundingBox)}else{g.boundingBox||g.computeBoundingBox();b.copy(g.boundingBox)} b.applyMatrix4(o.matrixWorld); bb=[b.min.x-O.x,b.min.y-O.y,b.min.z-O.z,b.max.x-O.x,b.max.y-O.y,b.max.z-O.z].map(v=>+v.toFixed(1)); }catch(e){}
 const t=((g.index?g.index.count:g.attributes.position?.count||0)/3);
 rows.push({n:o.name,path:path.slice(0,4).join('<'),vis,k:o.isInstancedMesh?'inst':o.isSkinnedMesh?'skin':o.isPoints?'pts':o.isSprite?'spr':o.isLine?'line':'mesh',c:o.isInstancedMesh?o.count:(g.isInstancedBufferGeometry?'ibg'+g.instanceCount:1),t:Math.round(t),m:m.name,mt:m.type,mk:(m.isShaderMaterial?Object.keys(m.uniforms).slice(0,40).join(','):''),key:m.isShaderMaterial?'':m.customProgramCacheKey().slice(0,120),tr:m.transparent,at:m.alphaTest,bl:m.blending,bb,attr:Object.keys(g.attributes).join(','),lod:!!o.parent?.isLOD, arr:Array.isArray(o.material)?o.material.length:0});});
await fetch('/__save?name=../tmp/inv.json',{method:'POST',body:JSON.stringify(rows)});
return rows.length;

const W=worldBase,S=W.scene;const out=[];
S.traverseVisible(o=>{if(!o.isMesh)return;const m=[].concat(o.material)[0];if(!m.isShaderMaterial)return;const n=o.geometry.attributes;const key=Object.keys(n).join();if(!/^(_wind|position,normal,uv,tangent)/.test(key)&&key!=='position'&&!/env-distant/.test(m.name))return;if(out.length>400)return;
const u={};for(const[k,v]of Object.entries(m.uniforms))if(v.value?.isTexture&&!/^(uSky|uCloud|uLb|uSt|uTownS|uNoise|uHeight|uSplat|uLight|uShadow|uWake)/.test(k))u[k]=[v.value.image?.width,v.value.name];
out.push([o.name,o.parent?.name,key.slice(0,40),o.geometry.isInstancedBufferGeometry?o.geometry.instanceCount:0,(o.geometry.index?.count||n.position.count)/3|0,JSON.stringify(u),(m.fragmentShader.match(/discard/g)||[]).length,m.vertexShader.match(/attribute [^;]+;|in (vec|float|mat)[^;]+;/g)?.join(' ').slice(0,200),m.side])});
const seen=new Set();const r=out.filter(x=>{const k=x.slice(2,3).concat(x.slice(5)).join();if(seen.has(k))return false;seen.add(k);return true});
return {r,st:Object.keys(W.station).join(),tr:Object.keys(W.island).join(),phys:Object.keys(W.station.physics||{}).join(),wb:Object.keys(W).join()};

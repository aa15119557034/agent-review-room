import { BufferAttribute } from 'three';

// batch2 bakes station-local coordinates into static-batched. Its bins
// combine wall caps, vehicle bodies, roofs and indoor props. Use geometry,
// not material colour or renderer visibility, to decide what collects snow.
// This temporary 20 cm height field is discarded before the first frame.
function exposure(station, batches, rooms) {
  const { bounds } = station;
  const x0 = bounds.x0 - 10, z0 = bounds.z0 - 10;
  const scale = 5;
  const width = Math.ceil((bounds.x1 + 10 - x0)*scale);
  const height = Math.ceil((bounds.z1 + 10 - z0)*scale);
  const top = new Float32Array(width * height).fill(-Infinity);
  const origin = station.root.position;
  // Explicit room ceilings also protect cutaway shops and open entrances.
  for (const {aabb: box} of rooms) {
    const xa = Math.max(0, Math.floor((box[0] - origin.x - x0)*scale));
    const xb = Math.min(width, Math.ceil((box[3] - origin.x - x0)*scale));
    const za = Math.max(0, Math.floor((box[2] - origin.z - z0)*scale));
    const zb = Math.min(height, Math.ceil((box[5] - origin.z - z0)*scale));
    for (let z=za; z<zb; z++) for (let x=xa; x<xb; x++) {
      const j = x + z*width;
      top[j] = Math.max(top[j], box[4] - origin.y + .20);
    }
  }

  for (const {geometry} of batches) {
    const p = geometry.attributes.position.array;
    const index = geometry.index.array;
    for (let i=0; i<index.length; i+=3) {
      const a=3*index[i], b=3*index[i+1], c=3*index[i+2];
      const ax=p[a], az=p[a+2];
      const bx=p[b]-ax, bz=p[b+2]-az, cx=p[c]-ax, cz=p[c+2]-az;
      const det = bx*cz - bz*cx;
      // Ignore tiny occluders such as a thin seam or a wiper blade.
      if (Math.abs(det) < .09) continue;
      const x=(ax-x0)*scale-.5, z=(az-z0)*scale-.5;
      const xa=Math.max(0,Math.ceil(x+scale*Math.min(0,bx,cx)));
      const xb=Math.min(width-1,Math.floor(x+scale*Math.max(0,bx,cx)));
      const za=Math.max(0,Math.ceil(z+scale*Math.min(0,bz,cz)));
      const zb=Math.min(height-1,Math.floor(z+scale*Math.max(0,bz,cz)));
      const k=1/(det*scale);
      for (let row=za; row<=zb; row++) for (let col=xa; col<=xb; col++) {
        const u=((col-x)*cz-(row-z)*cx)*k, v=((row-z)*bx-(col-x)*bz)*k;
        if (u<0 || v<0 || u+v>1) continue;
        const j=row*width+col;
        const y=p[a+1]*(1-u-v) + p[b+1]*u + p[c+1]*v;
        if (y>top[j]) top[j]=y;
      }
    }
  }

  return geometry => {
    const p=geometry.attributes.position.array, n=geometry.attributes.normal.array;
    let mask;
    for (let i=0; i<p.length; i+=3) {
      if (n[i+1] < .42) continue;
      const x=p[i], y=p[i+1], z=p[i+2];
      const col=Math.floor((x-x0)*scale), row=Math.floor((z-z0)*scale);
      if (col<0 || row<0 || col>=width || row>=height) continue;
      if (top[row*width+col] > y+.19 || y < station.physics.heightAt(x,z)+.62) continue;
      mask ??= new Uint8Array(p.length/3);
      mask[i/3]=Math.round(255*Math.min(1,(n[i+1]-.42)/.55));
    }
    return mask;
  };
}

// Work in the material's existing, lit colour space before atmospheric
// blending. Keep the tile courses and panel seams, even in deep snow.
const coat = /* glsl */ `
  if (vRoofWeather.w > .005 && dot(uClimateWater,vec4(1.)) > .0001) {
    vec2 rfP = vRoofWeather.xz;
    float rfDist = length(cameraPosition-vRoofWeather.xyz);
    float rfFine = 1.-smoothstep(14.,63.,rfDist);
    float rfRipple = sin(dot(rfP,vec2(2.14,-3.71)));
    float rfDrift = .5+.23*rfRipple+.17*sin(dot(rfP,vec2(1.57,2.49))+.51*rfRipple);
    float rfGrain = rfFine*sin(rfP.x*23.+2.*rfRipple)*sin(rfP.y*29.-rfRipple);
    float rfSnow = smoothstep(.03,.67,uClimateWater.z-.31*(1.-vRoofWeather.w)
      + .29*(rfDrift-.64) + .046*rfGrain) * smoothstep(0.,.13,uClimateWater.z);
    float rfFrost = uClimateWater.w*(.37+.28*rfDrift+.13*rfGrain);
    float rfWet = max(uClimateWater.y,.68*uClimateWater.x);
    vec3 rfLuma = vec3(.2126,.7152,.0722);
    float rfBase = dot(outgoingLight, rfLuma);
    float rfLight = clamp(rfBase/max(.045,dot(diffuseColor.rgb,rfLuma)),0.,1.22);
    float rfGlance = 1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.);
    vec3 rfColour = outgoingLight * (1.-rfWet*(.12+.13*rfDrift));
    rfColour += vec3(.064,.089,.107)*rfLight*rfGlance*rfGlance*rfWet;
    vec3 rfIce = vec3(.57,.74,.86)*(.63*rfLight+.37*rfBase);
    rfColour = mix(rfColour,rfIce,rfFrost);
    vec3 rfWhite = vec3(.81,.91,.98)*(.76*rfLight+.24*rfBase)*(.95+.09*rfDrift+.03*rfGrain);
    rfColour = mix(rfColour,rfWhite,.94*rfSnow);
    outgoingLight = mix(outgoingLight,rfColour,smoothstep(.03,.77,vRoofWeather.w));
  }
`;

function attach(material, water, explicit) {
  const compile=material.onBeforeCompile, key=material.customProgramCacheKey;
  const defaults=material.defaultAttributeValues;
  if (!explicit) material.defaultAttributeValues={...defaults, roofExposure:[0]};
  const cache=key.call(material)+'|roof-weather-'+Number(explicit);
  material.customProgramCacheKey=()=>cache;
  material.onBeforeCompile=function(shader,renderer) {
    compile.call(this,shader,renderer);
    const vertex='#include <project_vertex>';
    const aerial='outgoingLight = mix( outgoingLight, bkCol,';
    const output=shader.fragmentShader.includes(aerial) ? aerial : '#include <opaque_fragment>';
    if (!shader.vertexShader.includes(vertex) || !shader.fragmentShader.includes(output)) {
      throw new Error('Roof shader chunks missing on '+material.name);
    }
    shader.uniforms.uClimateWater=water;
    const varying='varying vec4 vRoofWeather;\n';
    const weight=explicit ? 'smoothstep(.42,.97,normal.y)' : 'roofExposure';
    shader.vertexShader=varying+(explicit?'':'attribute float roofExposure;\n')+shader.vertexShader.replace(vertex,`
      vec4 rfPosition = vec4(transformed,1.);
      #ifdef USE_INSTANCING
        rfPosition = instanceMatrix * rfPosition;
      #endif
      vRoofWeather = vec4((modelMatrix*rfPosition).xyz,${weight});
      ${vertex}`);
    const uniform=/uniform\s+vec4\s+uClimateWater\b/.test(shader.fragmentShader)?'':'uniform vec4 uClimateWater;\n';
    shader.fragmentShader=varying+uniform+shader.fragmentShader.replace(output,coat+output);
  };
  material.needsUpdate=true;
  return () => {
    material.onBeforeCompile=compile;
    material.customProgramCacheKey=key;
    if (!explicit) {
      if (defaults) material.defaultAttributeValues=defaults;
      else delete material.defaultAttributeValues;
    }
    material.needsUpdate=true;
  };
}

export function createWeatherRoofs({station,scene,uniforms,rooms}) {
  const targets=new Map(), changed=[];
  const roofMaps=new Set(['kawara','kawaraEdge','ridge'].map(k=>station.ctx.services.houses.buildContext.M[k]?.map).filter(Boolean));
  const batches=[];
  const group=station.ctx.staticRoot.getObjectByName('static-batched');
  scene.traverse(mesh=>{
    if (!mesh.isMesh) return;
    const m=mesh.material;
    if (!(m.isMeshToonMaterial || m.isMeshStandardMaterial) || m.transparent || m.alphaTest>0 ||
        m.userData.wbEveningGlow || m.emissive?.getHex() || m.polygonOffset || m===station.wetRoad?.material) return;
    if (roofMaps.has(m.map) || m.name==='apartment-pbr-roof' || m.name==='env-farroof') targets.set(m,true);
    if (mesh.parent===group && mesh.geometry.index && mesh.geometry.attributes.normal &&
        !/^(foliage|env-|sakura|vegetation|street-|train|petal)/i.test(m.name)) batches.push(mesh);
  });
  const maskFor=exposure(station,batches,rooms);
  for (const {geometry,material} of batches) {
    if (targets.get(material) || material.customProgramCacheKey().includes('weather-ground-')) continue;
    const values=maskFor(geometry);
    if (!values) continue;
    geometry.setAttribute('roofExposure',new BufferAttribute(values,1,true));
    targets.set(material,false);
    changed.push(geometry);
  }
  const restore=[];
  for (const [m,explicit] of targets) restore.push(attach(m,uniforms.uClimateWater,explicit));
  return {
    stats:{batches:batches.length, covered:changed.length, materials:targets.size,
      bytes:changed.reduce((sum,g)=>sum+g.attributes.roofExposure.count,0)},
    dispose() {
      for (const undo of restore) undo();
      for (const geometry of changed) geometry.deleteAttribute('roofExposure');
      restore.length=changed.length=0;
    },
  };
}

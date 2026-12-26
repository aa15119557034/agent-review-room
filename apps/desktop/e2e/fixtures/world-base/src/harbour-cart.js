import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { NOISE, NOISE_TEX, ATMOSPHERE, CLOUD_SHADOW, TERRAIN_LOOKUP, SHADOW, TOWN_SHADOW }
  from '../upstream/petalwake/src/shaders/common.js';

function paintedCart(town, map, timeOfDay) {
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  return new THREE.ShaderMaterial({
    name: 'Larkhaven citrus cart',
    uniforms: {
      ...town.material.uniforms, uPigment: { value: map },
      uQuayBounce: { value: timeOfDay === 'night' ? 0.08 : timeOfDay === 'evening' ? 1.0 : 0.36 },
    },
    vertexShader: /* glsl */`
varying vec3 vWorld, vN;
varying vec2 vUv;
void main(){
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vN = mat3(modelMatrix) * normal;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
    fragmentShader: /* glsl */`
uniform sampler2D uPigment;
uniform float uTime, uQuayBounce;
varying vec3 vWorld, vN;
varying vec2 vUv;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
${CLOUD_SHADOW}
${TERRAIN_LOOKUP}
${SHADOW}
${TOWN_SHADOW}
void main(){
  vec3 N = normalize(vN);
  vec3 paint = texture(uPigment, vUv).rgb;
  float shadow = texture(uLightTex, worldUV(vWorld.xz)).r * townShadow(vWorld, N)
               * cloudShadow(vWorld.xz, uTime) * riderShadow(vWorld);
  float sun = smoothstep(0.03, 0.18, dot(N, uSunDir)) * (0.4 + 0.6 * saturate(dot(N, uSunDir)));
  vec3 sky = mix(uAmbGround, uAmbSky, N.y * 0.5 + 0.5) * 1.15;
  float fill = 0.53 + 0.47 * smoothstep(-0.5, 0.6, dot(N, vec3(-0.61, 0.6, 0.50)));
  sky += vec3(0.31, 0.195, 0.103) * fill * uQuayBounce;
  vec3 col = paint * (sky + sun * shadow * uSunColor);
  gl_FragColor = vec4(applyAtmosphere(col, vWorld), 1.0);
}`,
  });
}

// The upstream pack stores each level as a prefix of one shared index. Split the
// cart out of that stream, keeping its original medium LOD and every neighbour.
function separateCart(town, chunk, inversePose) {
  const { mesh, box, index } = chunk;
  const geometry = mesh.geometry, position = geometry.attributes.position;
  const local = inversePose.clone().multiply(mesh.matrixWorld);
  const v = new THREE.Vector3();
  const belongs = new Uint8Array(position.count);
  for (let i = 0; i < position.count; ++i) {
    v.fromBufferAttribute(position, i).applyMatrix4(local);
    belongs[i] = v.x >= -1.51 && v.x <= 1.57 && v.y >= -0.035 && v.y <= 1.41 && Math.abs(v.z) <= 0.74;
  }
  const kept = [], medium = [], levels = [];
  const source = geometry.index.array;
  for (let i = 0; i < source.length; i += 3) {
    const a = source[i], b = source[i+1], c = source[i+2];
    if (belongs[a] !== belongs[b] || belongs[b] !== belongs[c]) throw Error('Cart bounds cross another mesh');
    if (!belongs[a]) kept.push(a, b, c);
    else if (i < index[1]) medium.push(a, b, c);
    if (i+3 === index[levels.length]) levels.push(kept.length);
  }
  if (source.length - kept.length !== 2517 || medium.length !== 1749 || levels[0] !== index[0]) {
    throw Error('Unexpected Larkhaven cart geometry in pinned town pack');
  }
  geometry.setIndex(kept);
  chunk.index = levels;
  const far = mesh.clone();
  far.geometry = new THREE.BufferGeometry();
  far.geometry.attributes = { ...geometry.attributes };
  far.geometry.boundingSphere = geometry.boundingSphere;
  far.geometry.setIndex(medium);
  far.geometry.setDrawRange(0, 0);
  far.visible = false;
  mesh.parent.add(far);
  town.chunks.push({ mesh: far, box, index: [0, medium.length, 0], level: 2 });
  town.tris -= (source.length - kept.length) / 3;
}

export async function addHarbourCart(town, terrain, timeOfDay) {
  const pose = town.buildings.find(b => b.id === 'p_hand_cart' && b.town === 'larkhaven');
  const harbour = town.towns.find(t => t.id === 'larkhaven');
  if (!pose || !harbour) throw Error('Missing Larkhaven cart placement');
  const origin = new THREE.Vector3(...pose.pos);
  const chunks = town.chunks.filter(c => c.mesh.parent === harbour.group && c.box.containsPoint(origin));
  if (chunks.length !== 1) throw Error('Expected one harbour cart chunk');
  const base = '/station-foliage/harbour-cart/';
  const [model, map] = await Promise.all([
    new GLTFLoader().loadAsync(base + 'citrus.glb'),
    new THREE.TextureLoader().loadAsync(base + 'citrus.png'),
  ]);
  const [cart] = model.scene.children;
  if (!cart?.isMesh || model.scene.children.length !== 1) throw Error('Expected one cart mesh');
  cart.material.dispose();
  cart.material = paintedCart(town, map, timeOfDay);
  cart.position.copy(origin);
  cart.position.y = terrain.heightAt(origin.x, origin.z);
  cart.rotation.y = Math.PI - THREE.MathUtils.degToRad(pose.yaw);
  cart.updateMatrixWorld();
  cart.renderOrder = 290;
  const inverse = cart.matrixWorld.clone().invert();
  separateCart(town, chunks[0], inverse);
  harbour.group.add(cart);
  harbour.casters.push(cart);
  const count = cart.geometry.index.count;
  town.chunks.push({ mesh: cart, box: chunks[0].box, index: [0, 0, count], level: 2 });
  town.tris += count / 3;

  // The 4096 town shadow cannot resolve 8 cm feet. Add their diffuse contact
  // and the bed's sky occlusion directly to the paving, including at night.
  const material = terrain.material;
  const air = 'col = applyAtmosphere(col, P);';
  if (!material.fragmentShader.includes(air)) throw Error('Missing cart contact shader anchor');
  material.uniforms.uQuayToCart = { value: inverse };
  material.fragmentShader = material.fragmentShader.replace('void main(){', 'uniform mat4 uQuayToCart;\nvoid main(){')
    .replace(air, `vec3 deck = (uQuayToCart * vec4(P, 1.0)).xyz;
  if (abs(deck.z) < 1.35 && abs(deck.x) < 2.3) {
    vec2 base = vec2(deck.x, abs(deck.z));
    float wheel = length((base - vec2(-0.6, 0.572)) / vec2(0.26, 0.125));
    float leg = length((base - vec2(0.39, 0.438)) / vec2(0.108, 0.084));
    float bed = length((base - vec2(-0.49, 0.0)) / vec2(1.58, 0.91));
    col *= (1.0 - 0.64 * (1.0 - smoothstep(0.24, 1.0, min(wheel, leg))))
         * (1.0 - 0.34 * (1.0 - smoothstep(0.17, 1.0, bed)));
  }
  ${air}`);
}

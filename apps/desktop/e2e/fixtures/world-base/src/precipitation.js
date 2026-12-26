import * as THREE from 'three';

// One instanced draw per active medium. World-space wrap follows a moving
// camera without attaching individual droplets or flakes to the lens.
export function precipitation(scene, uniforms, night, rooms) {
  // Cull at the drop instead of turning the rain off behind the windows.
  const shelters = rooms.map(({ aabb }) => new THREE.Box3(
    new THREE.Vector3().fromArray(aabb), new THREE.Vector3().fromArray(aabb, 3),
  ));
  const nearby = Array.from({ length: 4 }, () => new THREE.Box3());
  const active = { value: 0 };
  const anchor = new THREE.Vector3(), drift = new THREE.Vector2();
  const base = new THREE.PlaneGeometry(1, 1);
  const all = [];
  function stream(kind, count) {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(base.index);
    for (const key of ['position', 'uv']) g.setAttribute(key, base.attributes[key]);
    let seed = 1751 + count;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    g.setAttribute('particle', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, random), 4));
    const mat = new THREE.ShaderMaterial({
      defines: { [kind]: 1 },
      uniforms: { ...uniforms, uShelters: { value: nearby.map(b => ({ lo: b.min, hi: b.max })) }, uRooms: active, uWindPath: { value: drift }, uDensity: { value: 0 },
        uLight: { value: night ? .37 : 1 }, uCenter: { value: anchor } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      vertexShader: `
        attribute vec4 particle;
        uniform vec4 uClimateWater, uClimateWind, uClimateSeason, uClimateFx;
        struct Shelter { vec3 lo; vec3 hi; };
        uniform Shelter uShelters[4];
        uniform int uRooms;
        uniform vec2 uWindPath;
        uniform vec3 uCenter;
        varying vec2 coord;
        varying float strength, seed;
        void main(){
          float t = uClimateFx.y;
          seed = particle.w;
          coord = uv * 2. - 1.;
          vec3 span = vec3(28., 17., 28.);
          vec3 d = particle.xyz * span;
          float phase = seed * 74. + t * (1.1 + particle.y * 1.6);
          float tumble = .42 * sin(phase) + .29 * cos(.49 * phase + seed);
          vec2 size;
          vec2 axis = vec2(0.,1.);
          float tilt = phase;
          #ifdef RAIN
            float speed = 11. + 8. * seed;
            d.y -= t * speed;
            d.xz += uWindPath * (.73 + .24 * seed);
            vec2 wind = uClimateWind.xy * 8. * uClimateFx.z;
            vec2 tangent = (viewMatrix * vec4(wind.x, -speed, wind.y, 0.)).xy;
            axis = normalize(tangent + vec2(.0001,0.));
            size = vec2(.009 + .006 * seed, (.095 + .23 * uClimateWater.x) * (.79 + .42 * seed));
          #else
            d.xz += uWindPath * (.5 + .47 * seed) + vec2(tumble,sin(phase * .67)) * .48;
            #ifdef SNOW
              d.y -= t * (.73 + 1.5 * seed);
              size = vec2(.021 + .046 * seed);
            #elif defined(DEBRIS)
              d.y += .45 * sin(phase) - t * (.38 + .69 * seed);
              size = vec2(.043, .081) * (.6 + .95 * seed);
              size.x *= .38 + .62 * abs(cos(phase));
            #else
              d.y += tumble * .65;
              size = vec2(.024 + .077 * seed);
            #endif
            axis = vec2(cos(tilt), sin(tilt));
          #endif
          vec3 center = mod(d - uCenter + .5 * span, span) - .5 * span;
          float range = length(center);
          strength = smoothstep(.62, 2.3, range) * (1. - smoothstep(8., 14., range));
          strength *= 1. - smoothstep(6.1, 8.45, abs(center.y));
          vec3 world = center + uCenter;
          for (int i = 0; i < 4; ++i) {
            if (i >= uRooms) break;
            if (all(greaterThanEqual(world,uShelters[i].lo)) && all(lessThanEqual(world,uShelters[i].hi))) {
              strength = 0.;
            }
          }
          vec4 eye = viewMatrix * vec4(world, 1.);
          vec2 pos = position.xy * size;
          eye.xy += axis * pos.y + vec2(axis.y, -axis.x) * pos.x;
          gl_Position = projectionMatrix * eye;
        }`,
      fragmentShader: `
        uniform vec4 uClimateSeason, uClimateFx;
        uniform float uLight, uDensity;
        varying vec2 coord;
        varying float strength, seed;
        void main(){
          float a = strength * (.45 + .55 * seed) * uDensity;
          vec3 col;
          #ifdef RAIN
            a *= .43 * (1. - smoothstep(.1,1.,abs(coord.x))) * (.5 + .5 * coord.y);
            col = vec3(.52,.76,.96);
          #elif defined(SNOW)
            a *= 1. - smoothstep(.38,1.,dot(coord,coord));
            col = vec3(.86,.95,1.);
          #elif defined(DEBRIS)
            float bend = coord.x + .33 * coord.y * coord.y;
            a *= .93 * (1. - smoothstep(.63,1.,abs(bend) + .81 * pow(abs(coord.y),1.52)));
            col = mix(vec3(1.,.51,.61), mix(vec3(.96,.32,.043),vec3(.58,.088,.014),seed), uClimateSeason.z);
            col *= .86 + .22 * smoothstep(-.15,.12,bend);
          #else
            a *= .55 * (1. - smoothstep(.0,1.,dot(coord,coord)));
            col = vec3(.88,.61,.32);
          #endif
          gl_FragColor = vec4(col * (uLight + uClimateFx.x), a);
        }`,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'weather-' + kind.toLowerCase();
    mesh.frustumCulled = mesh.visible = false;
    mesh.renderOrder = 11;
    scene.add(mesh);
    all.push(mesh);
    return amount => {
      g.instanceCount = Math.ceil(count * Math.min(1, amount));
      mat.uniforms.uDensity.value = Math.min(1, amount * 5);
      mesh.visible = amount > .001;
    };
  }
  const rain = stream('RAIN', 18400), snow = stream('SNOW', 9200);
  const dust = stream('DUST', 2400), debris = stream('DEBRIS', 460);
  return {
    prepare(renderer, camera, remember) {
      // compile() visits hidden objects. No need to show a single drop.
      for (const mesh of all) remember(renderer.compile(mesh, camera, scene));
    },
    inside(p) { return shelters.some(box => box.containsPoint(p)); },
    update(dt, s, camera) {
      anchor.copy(camera.position);
      drift.x += s.dx * s.gust * dt * 8;
      drift.y += s.dz * s.gust * dt * 8;
      active.value = 0;
      if (s.rain || s.snowfall || s.wind || s.dust) {
        for (const box of shelters) {
          if (box.distanceToPoint(anchor) > 14) continue;
          nearby[active.value++].copy(box);
          if (active.value === nearby.length) break;
        }
      }
      rain(s.rain);
      snow(s.snowfall);
      dust(s.dust * (1 - s.rain));
      debris((s.weights[0] * .54 + s.weights[2]) * s.wind * (1 - s.snowfall));
    },
    dispose() {
      for (const mesh of all) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      base.dispose();
    },
  };
}

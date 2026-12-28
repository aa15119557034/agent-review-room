// 立方体反射贴图分摊到多帧拍：一次拍完六个面会让那一帧卡六七十毫秒。

/** Draw one face of a THREE.CubeCamera. Mipmaps follow the last face, as in CubeCamera.update(). */
export function shootFace(cube, renderer, scene, face) {
  if (cube.parent === null) cube.updateMatrixWorld();
  if (cube.coordinateSystem !== renderer.coordinateSystem) {
    cube.coordinateSystem = renderer.coordinateSystem;
    cube.updateCoordinateSystem();
  }
  const { renderTarget } = cube, { texture } = renderTarget;
  const before = renderer.getRenderTarget(), auto = texture.mipmapsAutoUpdate;
  texture.mipmapsAutoUpdate = auto && face === 5;
  renderer.setRenderTarget(renderTarget, face);
  renderer.render(scene, cube.children[face]);
  texture.mipmapsAutoUpdate = auto;
  renderer.setRenderTarget(before);
}

/** Runs a fixed list of shots, one per step. The first round is done at once, so nothing is ever shown empty. */
export function createShotQueue(shots) {
  let next = shots.length, first = true, again = false;
  const queue = {
    get idle() { return next >= shots.length; },
    /** Asking again half way lets the round finish, then starts another. */
    start() {
      if (!queue.idle) { again = true; return; }
      next = 0;
      if (first) { first = false; queue.finish(); }
    },
    step() {
      if (queue.idle) return;
      shots[next++]();
      if (queue.idle && again) { again = false; next = 0; }
    },
    finish() { while (!queue.idle) queue.step(); },
  };
  return queue;
}

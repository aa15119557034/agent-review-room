const W=worldBase;
window.__shot=(view,hour,preset='clear',cam)=>{const T=[performance.now()],k=()=>T.push(performance.now());const key=preset+hour;const same=window.__key===key;window.__key=key;
 if(!same){W.weather.set({preset,season:'spring',auto:false},true);W.lab.setHour(hour);}k();if(view)W.setView(view);
 if(cam){const O=W.station.toWorld(W.camera.position.clone().set(5.6,0,17.4));W.camera.position.fromArray(cam.position).add(O);W.camera.quaternion.fromArray(cam.quaternion);W.camera.fov=cam.fovVerticalDeg;W.camera.updateProjectionMatrix();}
 if(!same){if(preset!=='clear')for(let i=0;i<60;i++){W.weather.update(.1,W.walker);W.lab.weather.update();}W.lab.settle();W.renderer.shadowMap.needsUpdate=true;}k();window.__step(1);k();window.__step(1);k();
 return [T.slice(1).map((t,i)=>Math.round((t-T[i])/1000)),W.weather.state.rain,W.weather.state.snow,W.weather.state.fog,W.weather.state.wet]};
return 'ok';

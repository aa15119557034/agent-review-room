// three.js reference shots: window.__shot(view, hour, weather) prepares a frame, then POST /shot saves it.
const W=worldBase;
if(!document.getElementById('__hide')){const s=document.createElement('style');s.id='__hide';s.textContent='body>*:not(canvas):not(:has(canvas)){visibility:hidden!important}';document.head.append(s)}
window.__t??=performance.now();
window.__step=(n,dt=33)=>{for(let i=0;i<n;i++){const f=window.__cb;window.__cb=null;f(window.__t+=dt);if(!window.__cb)throw new Error('frame loop ended: '+JSON.stringify(W.errors))}};
window.__shot=(view,hour,preset='clear',cam)=>{W.weather.set({preset,season:'spring',auto:false},true);W.lab.setHour(hour);if(view)W.setView(view);
 if(cam){const O=W.station.toWorld(W.camera.position.clone().set(5.6,0,17.4));W.camera.position.fromArray(cam.position).add(O);W.camera.quaternion.fromArray(cam.quaternion);W.camera.fov=cam.fovVerticalDeg;W.camera.updateProjectionMatrix();}
 W.lab.settle();W.renderer.shadowMap.needsUpdate=true;window.__step(preset==='clear'?4:30,preset==='clear'?16:50);W.lab.settle();W.renderer.shadowMap.needsUpdate=true;window.__step(2,16);
 return [W.weather.state.rain,W.weather.state.snow,W.weather.state.fog,W.weather.state.wet]};
return 'ok';

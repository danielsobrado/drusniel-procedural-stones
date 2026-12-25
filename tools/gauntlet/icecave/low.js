const s=lab.renderer,wait=ms=>new Promise(r=>setTimeout(r,ms));
lab.state.update('surface',d=>{d.surface.quality='low'});await wait(1500);for(let i=0;i<900&&!lab.settled;i++)await wait(100);
s.renderer.setAnimationLoop(null);s.renderer.setPixelRatio(1);s.renderer.setSize(640,360,false);const t=performance.now();s.tick();const f=performance.now()-t;
return {low:s.renderer.info.render.triangles,frame:f,steps:s.cave.uniforms.uIceSteps.value};

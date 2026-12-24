const s=lab.renderer;const wait=ms=>new Promise(r=>setTimeout(r,ms));
const t=performance.now();
document.querySelector('[data-mode="mine"]').click();
for(let i=0;i<600&&!(lab.mining.running?.counts.ready);i++) await wait(100);
s.renderer.setAnimationLoop(null);
const m=lab.mining.running;
return {ready:performance.now()-t,cliff:m?.cliffState,scene:m?.scene,counts:m?.counts};

const s=lab.renderer;const wait=ms=>new Promise(r=>setTimeout(r,ms));
const draw=()=>{s.draw();return s.renderer.domElement.toDataURL('image/png')};
document.querySelector('[data-mode="mine"]').click();
for(let i=0;i<900&&!(lab.mining.running?.counts.ready);i++) await wait(100);
const m=lab.mining.running;for(let i=0;i<900&&m.cliffState!=='ready';i++) await wait(100);
s.renderer.setAnimationLoop(null);
const loop=s.draw;const shots=[],log=[];
const jobs=JOBS;
const run=async(n,until)=>{for(let k=0;k<n;k++){m.update(1/60);await wait(0);if(m.cliffBlows.some(b=>b.result===null))for(let w=0;w<200&&m.cliffBlows.some(b=>b.result===null);w++)await wait(50);if(until&&until())return k}return n};
for(const j of jobs){
  if(j.eye){s.camera.position.set(...j.eye);s.controls.target.set(...j.at);s.controls.update();s.cave.confine(s.camera.position,s.controls.target);s.camera.lookAt(...j.at);s.camera.updateMatrixWorld();s.cave.flare(s.camera);}
  if(j.tool)lab.mining.change({tool:j.tool});
  const at=s.camera.position.clone().set(0,0,0);
  for(let b=0;b<(j.blows??1);b++){
    m.pointer.set(j.x??0,j.y??0);const hit=m.look();
    log.push(hit?[hit.key,hit.point.toArray().map(v=>+v.toFixed(2))]:null);
    if(hit)m.hit(hit);
    const n0=m.counts.pieces;
    if(j.crack)await run(200,()=>(m.cliffBlows[0]?.since??0)>0.06);
    if(j.crack&&b===(j.blows??1)-1)shots.push(draw());
    await run(40,()=>m.counts.pieces>n0);
    if(m.counts.pieces>n0&&!j.all)break;
  }
  if(j.early){await run(j.early);shots.push(draw());}
  if(j.after){await run(j.after);shots.push(draw());}
  log.push(m.counts);
}
return {shots,log,cliff:m.cliffState,events:m.ledger.events.length,say:document.querySelector('.mine-words')?.innerText};

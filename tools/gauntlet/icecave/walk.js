const s=lab.renderer,wait=ms=>new Promise(r=>setTimeout(r,ms));
document.querySelector('[data-mode="walk"]').click();
await wait(1500);for(let i=0;i<900&&!(lab.settled&&lab.walk);i++)await wait(100);
if(lab.state.state.arena.place!=='scene'){lab.state.update('arena',d=>{d.arena.place='scene'});await wait(1500);for(let i=0;i<900&&!(lab.settled&&lab.walk);i++)await wait(100);}
s.renderer.setAnimationLoop(null);await wait(2500);
const w=lab.walk.mode,shots=[],log=[];
const snap=()=>{const d=s.draw;s.tick();shots.push(s.renderer.domElement.toDataURL('image/png'))};
const feet=()=>w.body.feet.toArray().map(v=>+v.toFixed(2));
log.push(feet());for(let k=0;k<60;k++)w.update(1/60);snap();log.push(feet());
// towards the mouth
s.controls.target.copy(w.body.feet).setY(w.body.feet.y+1.1);
let inIce=0,low=0;
for(let k=0;k<60*9;k++){w.steer(0,1,false);w.update(1/60);const f=w.body.feet;if(s.cave.cave.ice(f.x,f.y+0.9,f.z)<0.0)inIce++;if(f.y<s.cave.groundAt(f.x,f.z)-0.12)low++;if(k===240)snap()}
log.push(feet());snap();
// into the wall on the left
for(let k=0;k<60*5;k++){w.steer(-1,0,false);w.update(1/60);const f=w.body.feet;if(s.cave.cave.ice(f.x,f.y+0.9,f.z)<0.0)inIce++;if(f.y<s.cave.groundAt(f.x,f.z)-0.12)low++}
log.push(feet(),{inIce,low,mode:lab.state.state.mode,place:lab.state.state.arena.place});w.steer(0,0,false);snap();
return {shots,log};

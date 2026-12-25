const s=lab.renderer,wait=ms=>new Promise(r=>setTimeout(r,ms));
const [{exportCave},{GLTFLoader}]=await Promise.all([import('/src/cave/CaveExport.ts'),import('/src/cave/devload.ts')]);
const {levels}=await lab.levels.build(lab.state.state);
const shots=[],log=[];
const Scene=s.scene.constructor;
for(const lit of [true,false]){
 const files=await exportCave(levels,s.cave,{name:'cave-test',layout:'together',collision:'mesh',lit});
 log.push([lit,files.map(f=>[f.name,f.data.length])]);
 const g=await new GLTFLoader().parseAsync(files[0].data.buffer.slice(0),'');
 const names=[];g.scene.traverse(o=>{if(o.isMesh)names.push([o.name,o.geometry.index.count/3,o.material.type,!!o.geometry.attributes.color])});
 if(lit){log.push(names);window.glbFile=files[0].data;}
 g.scene.traverse(o=>{if(/LOD[1-9]|colonly/.test(o.name))o.visible=false});
 if(lit){const sc=new Scene();sc.add(g.scene);const r=s.renderer;const e=r.toneMapping;r.setRenderTarget(null);r.toneMapping=0;r.setClearColor(0xbfd0e0,1);r.clear();r.render(sc,s.camera);shots.push(r.domElement.toDataURL('image/png'));r.toneMapping=e;}
}
const b=window.glbFile;let t='';for(let i=0;i<b.length;i+=32768)t+=String.fromCharCode(...b.subarray(i,i+32768));
return {shots,log,levels:levels.map(l=>l.triangles),glb:btoa(t)};

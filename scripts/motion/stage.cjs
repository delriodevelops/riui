module.exports=async function stage(spec){
 const T=await import("./three.module.js");
 const renderer=new T.WebGLRenderer({canvas:document.querySelector("canvas"),antialias:true,preserveDrawingBuffer:true});
 renderer.setSize(spec.width,spec.height);
 const station=spec.environment==="station";
 const world=station?await (await import("./aha-station.js")).station(renderer,()=>{}):null;
 const scene=world?.scene??new T.Scene(),camera=new T.PerspectiveCamera(50,spec.width/spec.height,.045,300);
 camera.rotation.order="YXZ";
 const scale=station?1/1.65:1;
 function place([x,y,z]){
   const d=7.65+z*scale;
   return station?new T.Vector3(x*scale-1.595-d*.0702,y*scale,d):new T.Vector3(x,y,z);
 }
 const depth=new T.ShaderMaterial({side:T.DoubleSide,vertexShader:"varying float d;void main(){vec4 v=modelViewMatrix*vec4(position,1.);d=-v.z;gl_Position=projectionMatrix*v;}",fragmentShader:"varying float d;void main(){gl_FragColor=vec4(vec3(1./(1.+d*"+(.18/scale)+")),1.);}"});
 scene.add(new T.HemisphereLight(0xfffaff,0xafbdca,2.1));
 const sun=new T.DirectionalLight(0xffeed9,1.8);sun.position.set(-2,6,3);scene.add(sun);
 const mesh=(parent,geo,color,xyz)=>{
   const m=new T.Mesh(geo,new T.MeshStandardMaterial({color,roughness:.8,side:T.DoubleSide}));
   m.position.set(...xyz);parent.add(m);return m;
 };
 const box=(parent,size,color,xyz)=>mesh(parent,new T.BoxGeometry(...size),color,xyz);
 let background;
 if(spec.background){
   const texture=await new T.TextureLoader().loadAsync("./frame.jpg");
   texture.colorSpace=T.SRGBColorSpace;
   if(spec.environment==="plate"){
     const plane=new T.PlaneGeometry(22*texture.image.width/texture.image.height,22);
     background=new T.Mesh(plane,new T.MeshBasicMaterial({map:texture,side:T.DoubleSide}));
     background.position.set(0,1.6,-10);scene.add(background);
   }else{
     texture.mapping=T.EquirectangularReflectionMapping;
     scene.background=texture;
     if(spec.environment==="sweep")scene.backgroundRotation.y=Math.PI;
   }
 }else if(!station){
   scene.background=new T.Color(0xc5d5e0);
   for(const g of spec.geometry){
     if(!g.sizeM)continue;
     const [w,h,d]=g.sizeM;
     const geo=g.kind==="cylinder"?new T.CylinderGeometry(w/2,w/2,h,20):g.kind==="sphere"?new T.SphereGeometry(w/2):new T.BoxGeometry(w,h,d);
     const m=mesh(scene,geo,g.color??(g.role==="ground"?0x9ca5ae:0xc2bdb2),g.centerM);
     m.rotation.y=(g.rotationYDeg??0)*Math.PI/180;
   }
 }
 let moveTrain;
 if(world){
   const {geometry,plume}=world;
   world.setDay(.14);
   const pos=geometry.attributes.position,base=pos.array.slice();
   if(pos.count!==778834)throw Error("Ha cambiado la malla de la estación.");
   const doorZ={value:0},mat=scene.children.find(o=>o.geometry===geometry).material;
   const aperture="if(abs(p.z-doorZ)<.235 && p.x+.0702*p.z < -2.05 && p.x+.0702*p.z > -2.65 && p.y>.165 && p.y<1.135)discard;";
   depth.vertexShader="varying vec3 p;"+depth.vertexShader.replace("main(){","main(){p=position;");
   depth.fragmentShader="varying vec3 p;"+depth.fragmentShader;
   for(const m of [mat,depth]){
     m.uniforms.doorZ=doorZ;
     m.fragmentShader="uniform float doorZ;\n"+m.fragmentShader.replace(/void main\(\)\s*\{/,s=>s+aperture);
   }
   const door=new T.Group();scene.add(door);door.scale.setScalar(scale);
   box(door,[.04,1.63,.89],0x281e17,[-1.88,1.04,0]);
   for(const side of [-1,1])box(door,[.86,1.6,.055],0x473325,[-1.46,1.04,side*.41]);
   box(door,[1.14,.1,.84],0x563920,[-1.33,.35,0]);
   box(door,[.79,.1,.86],0x39404a,[-.69,.2,0]);
   let last;
   moveTrain=z=>{
     if(last===z)return;
     last=z;
     const travel=(.9-z)*scale;
     door.position.copy(place([0,0,z-12]));doorZ.value=door.position.z;
     for(const [lo,hi] of [[503042,756712],[771636,778834]])for(let i=lo*3;i<hi*3;i+=3){
       pos.array[i]=base[i]+travel*.0702;pos.array[i+2]=base[i+2]-travel;
     }
     pos.needsUpdate=true;plume.position.set(travel*.0702,0,-travel);world.invalidateShadow();
   };
   moveTrain(0);
 }
 const objects=spec.tracks.map(track=>{
   const g=new T.Group();scene.add(g);g.scale.setScalar(scale);
   const [w,h,d]=track.sizeM,c=track.color;
   if(track.shape==="capsule"){
     const r=Math.min(w,h)/2;
     mesh(g,new T.CapsuleGeometry(r,h-2*r,12,24),c,[0,h/2,0]);
   }else if(track.shape==="vehicle"){
     box(g,[w,h*.53,d],c,[0,h*.4,0]);box(g,[w*.88,h*.36,d*.6],c,[0,h*.8,0]);
     for(const side of [-1,1])for(const end of [-1,1])mesh(g,new T.CylinderGeometry(h*.16,h*.16,w*.15,20),0x212329,[side*w*.44,h*.16,end*d*.31]).rotation.z=Math.PI/2;
   }else if(track.shape!=="train")box(g,[w,h,d],c,[track.shape==="door"?w/2:0,h/2,0]);
   return g;
 });
 function sample(keys,t){
   let i=0;while(i+1<keys.length&&keys[i+1].atS<=t)i++;
   const a=keys[i],b=keys[i+1]??a,u=a===b?0:(t-a.atS)/(b.atS-a.atS);
   const vec=k=>a[k].map((v,j)=>v+(b[k][j]-v)*u);
   return {position:vec("positionM"),target:a.targetM&&vec("targetM"),lens:T.MathUtils.lerp(a.focalLengthMm??32,b.focalLengthMm??32,u),yaw:T.MathUtils.lerp(a.yawDeg??0,b.yawDeg??0,u),visible:a.visible!==false};
 }
 window.renderFrame=t=>{
   const cam=sample(spec.camera,t);
   camera.position.copy(place(cam.position));camera.lookAt(place(cam.target));
   camera.fov=360/Math.PI*Math.atan(spec.sensor/(2*camera.aspect*cam.lens));camera.updateProjectionMatrix();
   spec.tracks.forEach((track,i)=>{
     const pose=sample(track.keys,t),obj=objects[i];
     if(track.shape==="train")moveTrain(pose.position[2]);
     obj.position.copy(place(pose.position));obj.rotation.y=pose.yaw*Math.PI/180;obj.visible=pose.visible;
   });
   return spec.kinds.map(kind=>{
     const bg=scene.background;
     if(kind==="depth"){
       scene.background=null;scene.overrideMaterial=depth;
       if(world)world.sky.visible=world.plume.visible=false;
       if(background)background.visible=false;
       renderer.setClearColor(0x000000);renderer.render(scene,camera);
       scene.overrideMaterial=null;scene.background=bg;
       if(world)world.sky.visible=world.plume.visible=true;
       if(background)background.visible=true;
     }else if(world)world.draw(renderer,camera,t);
     else renderer.render(scene,camera);
     return renderer.domElement.toDataURL("image/jpeg",.95).split(",")[1];
   });
 };
};

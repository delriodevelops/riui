import "server-only";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import type { Asset, Project, Shot, Resource } from "@/lib/domain/types";
import { guidanceFingerprint, type GuidanceFingerprint } from "@/lib/domain/spatial-guidance";
import { BadRequest, getMedia, mediaPath, newId, now, saveMedia, updateProject } from "@/lib/store/store";
import { buildContext, compileShotVideo } from "@/lib/prompting";

const run=promisify(execFile);
// Keep this list identical to the studio's PALETTE: the live preview and the
// exported MP4 must give a character the same capsule colour.
const palette=[
 ["Red","#ef233c"],["Blue","#186bff"],["Green","#16bf65"],["Yellow","#ffdb24"],
 ["Violet","#893bfc"],["Orange","#ff7814"],["Cyan","#19dce8"],["Pink","#ff68b2"],
 ["Brown","#844323"],["Cream","#ffe8b0"],["Teal","#027772"],["Lime","#bcfd45"]
];
async function backdrop(project:Project,shot:Shot,location:Asset,dir:string){
 const plan=shot.motion!;
 if(plan.environment==="station"||plan.environment==="scene")return false;
 const id=plan.resourceId?project.resources.find(r=>r.id===plan.resourceId)?.mediaId:
 location.refs.find(r=>r.role===(plan.environment==="plate"?"plate":"sweep"))?.mediaId;
 const media=id&&await getMedia(id);
 if(!media||!["image","video"].includes(media.type))throw new BadRequest("Falta la fuente visual de la escena.");
 const src=mediaPath(media),dest=path.join(dir,"frame.jpg");
 if(media.type==="image"){
   await sharp(src).rotate().resize({width:4096,withoutEnlargement:true}).jpeg({quality:94}).toFile(dest);
 } else if(plan.environment==="sweep"){
   // Sample narrow vertical strips at uniform angles. This assumes a level clockwise pan.
   const probe=await run("ffprobe",["-v","error","-show_entries","format=duration","-of","csv=p=0",src]);
   const duration=Number(probe.stdout.trim());
   if(!Number.isFinite(duration)||duration<=0)throw new BadRequest("No se pudo medir el barrido.");
   const filter="fps="+(120/duration)+",scale=768:432,crop=32:432:368:0,tile=120x1:padding=0:margin=0";
   const strip=path.join(dir,"strip.jpg");
   await run("ffmpeg",["-v","error","-i",src,"-vf",filter,"-frames:v","1","-q:v","2",strip],{timeout:120000});
   await sharp(strip).extend({top:744,bottom:744,extendWith:"copy"}).jpeg({quality:94}).toFile(dest);
 }else{
   await run("ffmpeg",["-v","error","-ss",String(plan.frameS),"-i",src,"-frames:v","1","-vf","scale=min(4096\\,iw):-2","-q:v","2",dest],{timeout:90000});
 }
 if(!(await fs.stat(dest).catch(()=>null))?.size)throw new BadRequest("No hay imagen en ese instante del vídeo.");
 return true;
}

export interface DirectedRenderOptions {
  onProgress?: (frame: number, frames: number) => void;
  /** Aborting writes a cancel file: the renderer closes Chrome and the encoders. */
  signal?: AbortSignal;
}

/** Render one scene with headless Chrome + FFmpeg, reporting frames as they encode. */
function runExport(dir: string, options: DirectedRenderOptions) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [path.resolve("scripts/motion/export.cjs"), dir], { windowsHide: true });
    const cancelFile = path.join(dir, "cancel");
    let stderr = "";
    let stdout = "";
    const onAbort = () => void fs.writeFile(cancelFile, "1").catch(() => undefined);
    if (options.signal?.aborted) onAbort();
    else options.signal?.addEventListener("abort", onAbort, { once: true });
    const watchdog = setTimeout(() => child.kill(), 600_000);
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      let newline: number;
      while ((newline = stdout.indexOf("\n")) >= 0) {
        const line = stdout.slice(0, newline).trim();
        stdout = stdout.slice(newline + 1);
        const match = /^PROGRESS (\d+) (\d+)$/.exec(line);
        if (match) options.onProgress?.(Number(match[1]), Number(match[2]));
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-4000); });
    child.on("error", (error) => {
      clearTimeout(watchdog);
      options.signal?.removeEventListener("abort", onAbort);
      reject(error);
    });
    child.on("exit", (code) => {
      clearTimeout(watchdog);
      options.signal?.removeEventListener("abort", onAbort);
      if (code === 0) resolve();
      else reject(new BadRequest("No se pudo exportar la escena 3D. " + (stderr.trim().slice(-600) || "Comprueba Chrome o Edge, WebGL y FFmpeg.")));
    });
  });
}

export async function exportDirected(project:Project,shot:Shot,assets:Record<string,Asset>,fp:GuidanceFingerprint,settings:{fps:number;width:number;height:number;frames:number;kinds:("rgb"|"depth")[]},options:DirectedRenderOptions={}){
 const motion=shot.motion!,resolved=fp.resolved!,cam=resolved.camera!;
 const {width,height,fps,frames,kinds}=settings;
 // Stable colour per asset, so a character keeps the same capsule colour in
 // every shot of a sequence whatever order the tracks arrive in.
 const taken=new Set<number>();
 const colourFor=(assetId:string)=>{
   let hash=0;
   for(let i=0;i<assetId.length;i++)hash=(hash*31+assetId.charCodeAt(i))|0;
   let index=Math.abs(hash)%palette.length;
   while(taken.has(index))index=(index+1)%palette.length;
   taken.add(index);
   return palette[index];
 };
 const tracks=[...motion.tracks].sort((a,b)=>a.assetId.localeCompare(b.assetId)).map((t)=>{
   const [label,color]=colourFor(t.assetId);
   return {...t,color,label:label+" "+t.shape};
 });
 const markers=tracks.filter(t=>t.shape!=="train").map(({assetId,label})=>({assetId,label}));
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"riui-stage-"));
 try {
   const background=await backdrop(project,shot,assets[resolved.locationId],dir);
   const camera=shot.blocking?.camera?.path?.length?shot.blocking.camera.path:[{...cam,atS:0}];
   const spec={...settings,environment:motion.environment,background,tracks,camera,sensor:cam.sensorWidthMm,geometry:resolved.scene.geometry??[]};
   await fs.writeFile(path.join(dir,"scene.json"),JSON.stringify(spec));
   await runExport(dir, options);
   const resources:Resource[]=[];
   for(const kind of kinds){
     const file=shot.slug+"-"+kind+".mp4";
     const media=await saveMedia(await fs.readFile(path.join(dir,kind+".mp4")),"video/mp4",{originalName:file});
     resources.push({id:newId("res"),slug:"",type:"video",mediaId:media.id,createdAt:now(),file,
       name:(kind==="rgb"?"Movimiento 3D":"Profundidad")+" · "+shot.title,
       note:kind==="rgb"?"Staging and motion only.":"Relative depth of modeled geometry only.",
       spatialMotionReference:{shotId:shot.id,locationId:resolved.locationId,kind,format:"mp4",durationS:shot.duration,fps,width,height,
         sceneHash:fp.sceneHash,blockingHash:fp.blockingHash,cameraHash:fp.cameraHash,aspect:fp.aspect,lightState:fp.lightState,
         providerId:"directed-3d",provenance:"estimated",markers:kind==="rgb"?markers:undefined}});
   }
   const rgb=resources.find(r=>r.spatialMotionReference?.kind==="rgb");
   const saved=await updateProject(project.id,current=>{
     const target=current.shots.find(s=>s.id===shot.id);
     const live=target&&guidanceFingerprint(current,target,assets,{aspect:current.settings.aspect});
     if(!target||!live||live.blockingHash!==fp.blockingHash||live.sceneHash!==fp.sceneHash||live.cameraHash!==fp.cameraHash||
        target.performance?.transfer?.mediaId!==shot.performance?.transfer?.mediaId)
       throw new BadRequest("El plano cambió durante la exportación. Vuelve a exportar.");
     current.resources.push(...resources);
     if(rgb)target.performance={...target.performance,transfer:{mediaId:rgb.mediaId,govern:"motion",preserveIdentity:true}};
   });
   const compiled=compileShotVideo(buildContext(saved,assets,saved.shots.find(s=>s.id===shot.id)!));
   const index=rgb?compiled.refVideos.indexOf(rgb.mediaId):-1;
   return {shotId:shot.id,provider:"directed-3d",references:resources.map(r=>({resourceId:r.id,mediaId:r.mediaId,kind:r.spatialMotionReference!.kind,width,height,fps,frames,durationS:shot.duration})),
     attached:index>=0?"@video"+(index+1):null,markers,issues:compiled.issues.filter(i=>i.severity==="error"||i.rule==="performance-ref-budget"),
     limitation:background?"Fondo visual estimado. La profundidad incluye solo geometría modelada.":undefined};
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}

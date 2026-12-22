import { z } from "zod";
import type { WorkspaceState } from "@/lib/domain/action-patch";
import type { Vec3, MotionTrack } from "@/lib/domain/types";
import { newAsset, newShot } from "@/lib/store/store";
import { CameraPathKeyframeInput } from "@/lib/http/schemas";
import { suggestProxyScene } from "@/lib/domain/spatial-proxy";
import { resolveIdsWith } from "./resolve";

const point = z.array(z.number().min(-500).max(500)).length(3);
const keys = z.array(z.object({
  atS: z.number().min(0).max(60), positionM: point,
  yawDeg: z.number().optional(), visible: z.boolean().optional(),
})).min(1).max(64);
const input = z.object({
  shotId: z.string().optional(), locationId: z.string().optional(), resourceId: z.string().optional(),
  title: z.string().min(1).optional(), action: z.string().optional(), duration: z.number().min(1).max(60).optional(),
  environment: z.enum(["scene","station","panorama","sweep","plate"]).optional(),
  frameS: z.number().min(0).optional(),
  cameraPath: z.array(CameraPathKeyframeInput).min(1).max(48).optional(),
  tracks: z.array(z.object({
    assetId: z.string(), shape: z.enum(["capsule","box","door","vehicle","train"]).optional(),
    sizeM: z.array(z.number().min(.01).max(100)).length(3).optional(), keys,
  })).max(32).optional(),
  remove: z.array(z.string()).optional(),
});
export const motionTool = {
  name: "direct_motion",
  description: "Crea un plano 3D o modifica por shotId solo las trayectorias indicadas. Usa @slug o id. Calcula tú metros y segundos. +X derecha, +Y altura desde suelo, -Z fondo. keys empieza en 0, repite posición para esperar. door gira por la bisagra, train mueve el tren de station en -Z desde [0,0,0]. station = El Andén AHA, puerta en [-0.54,0.25,-12], reloj en [1.12,0,0]. panorama = foto o fotograma equirectangular, sweep = vídeo de giro completo a la derecha, plate = foto o fotograma, scene = geometría del lugar. Para varios planos llama una vez por plano. El MP4 se obtiene después con render_spatial_motion_reference.",
  parameters: z.toJSONSchema(input,{target:"draft-7"}),
};
function checkTimes(path: {atS:number}[], duration:number) {
  if(path.some((k,i)=>k.atS>duration || (i===0 ? k.atS!==0 : k.atS<=path[i-1].atS)))
    throw Error("Los tiempos deben comenzar en cero, aumentar y caber en el plano.");
}
export function directMotion(state:WorkspaceState, args:Record<string,unknown>){
  const {project:p,library:l}=state;
  const x=input.parse(args);
  const resolve=(id:string)=>String(resolveIdsWith(p,l.assets,{id}).id);
  const asset=(id:string)=>l.assets.find(a=>a.id===resolve(id)&&p.assetIds.includes(a.id));
  const shot=x.shotId?p.shots.find(s=>s.id===resolve(x.shotId!)):newShot({title:x.title??"Toma 3D",duration:x.duration??8});
  if(!shot)throw Error("No existe el plano.");
  if(shot.cuts?.length)throw Error("Dirige cada corte como un plano independiente.");
  const old=shot.motion;
  const resourceId=x.resourceId?resolve(x.resourceId):old?.resourceId;
  const source=p.resources.find(r=>r.id===resourceId);
  if(resourceId&&(!source||!["image","video"].includes(source.type)))throw Error("Selecciona una imagen o vídeo de Recursos.");
  const environment=x.environment??old?.environment??(source?"plate":"scene");
  if(environment==="sweep"&&source?.type!=="video")throw Error("Para el barrido hace falta un vídeo.");
  let loc=x.locationId?asset(x.locationId):shot.assetIds.map(asset).find(a=>a?.kind==="location");
  if(!loc&&!x.locationId&&source){
    loc=l.assets.find(a=>a.kind==="location"&&p.assetIds.includes(a.id)&&a.refs.some(r=>r.mediaId===source.mediaId));
    if(!loc){
      loc=newAsset({kind:"location",name:source.name,handle:"the location",refs:[{role:source.type==="image"?"plate":"sweep",mediaId:source.mediaId}]});
      l.assets.push(loc);p.assetIds.push(loc.id);
    }
  }
  if(loc?.kind!=="location")throw Error("Elige un lugar del proyecto o un recurso visual.");
  if(["panorama","plate"].includes(environment)&&!source&&!loc.refs.some(r=>r.role==="plate"||r.role==="sweep"))throw Error("Falta la imagen o el vídeo de fondo.");
  const duration=x.duration??shot.duration;
  const tracks=new Map((old?.tracks??[]).map(t=>[t.assetId,t]));
  for(const id of x.remove??[])tracks.delete(resolve(id));
  for(const t of x.tracks??[]){
    const a=asset(t.assetId);
    if(!a||!["character","prop"].includes(a.kind))throw Error("Falta un personaje u objeto en este proyecto: "+t.assetId);
    const previous=tracks.get(a.id);
    const shape=t.shape??previous?.shape??(a.kind==="character"?"capsule":"box");
    if(shape==="train"&&environment!=="station")throw Error("Usa vehicle para un tren fuera de El Andén.");
    const sizeM=t.sizeM??previous?.sizeM??({capsule:[.48,1.75,.48],door:[.95,2.1,.08],box:[.45,.42,.3],vehicle:[1.9,1.6,4.4],train:[3,3,14]} as const)[shape];
    tracks.set(a.id,{assetId:a.id,shape,sizeM:[...sizeM] as Vec3,keys:t.keys as MotionTrack["keys"]});
  }
  const list=[...tracks.values()];
  if(list.length>16||list.filter(t=>t.shape==="train").length>1)throw Error("Máximo 16 trayectorias y un tren integrado por plano.");
  for(const t of list)checkTimes(t.keys,duration);
  const path=x.cameraPath??shot.blocking?.camera?.path;
  if(path?.length)checkTimes(path,duration);
  const camera=path?.length?{...path[0],path}:shot.blocking?.camera??{positionM:[0,1.55,5] as Vec3,targetM:[0,1,0] as Vec3,focalLengthMm:32};
  const removed=new Set((x.remove??[]).map(resolve));
  shot.assetIds=[...new Set([loc.id,...shot.assetIds.filter(id=>!removed.has(id)&&asset(id)?.kind!=="location"),...tracks.keys()])];
  const poses=(side:"before"|"after")=>[...(shot.blocking?.[side]??[]).filter(k=>!tracks.has(k.assetId)&&!removed.has(k.assetId)),...list.filter(t=>t.shape!=="train").map(t=>({assetId:t.assetId,positionM:t.keys[side==="before"?0:t.keys.length-1].positionM}))];
  shot.blocking={before:poses("before"),after:poses("after"),camera};
  shot.motion={environment,resourceId,frameS:x.frameS??old?.frameS??0,tracks:list};
  shot.duration=duration;
  if(x.title)shot.title=x.title;
  if(x.action!==undefined)shot.action=x.action;
  if(!p.spatialScenes?.some(s=>s.assetId===loc.id))(p.spatialScenes??=[]).push(suggestProxyScene(p,loc));
  if(!x.shotId)p.shots.push(shot);
  return shot.title;
}


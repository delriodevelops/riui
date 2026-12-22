import { decodeStation } from "./aha-mesh.js";
import { finishPass } from "./aha-finish.js";
import * as T from "./three.module.js";

async function unpack(name) {
  const response = await fetch("./aha-tour/" + name + ".bin.gz", { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error(response.statusText);
  return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

async function surfaceMap(file) {
  const map = await new T.TextureLoader().loadAsync("./aha-tour/" + file + "_1k.jpg");
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

export const stops = [-18, -12.5, -7.5, -2.5, 2.5, 7.5, 12.5, 17.5];
// The local Three build expects RGBA for byte textures. Disk assets omit alpha.
function rgba(bytes) {
  const pixels = new Uint8Array((bytes.length / 3) * 4);
  for (let i = 0, j = 0; i < bytes.length; i += 3, j += 4) {
    pixels[j] = bytes[i];
    pixels[j + 1] = bytes[i + 1];
    pixels[j + 2] = bytes[i + 2];
    pixels[j + 3] = 255;
  }
  return pixels;
}

async function lightMap(name) {
  const pixels = rgba(new Uint8Array(await unpack(name)));
  const map = new T.DataTexture(pixels, 512, 1024);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

async function glassProbe(index) {
  const pixels = rgba(new Uint8Array(await unpack("probe-" + index)));
  const probe = new T.DataTexture(pixels.subarray(0, 512 * 256 * 4), 512, 256);
  let offset = 0;
  for (let level = 0; level < 10; level++) {
    const width = 512 >> level,
      height = Math.max(1, 256 >> level);
    const end = offset + width * height * 4;
    probe.mipmaps.push({ width, height, data: pixels.subarray(offset, end) });
    offset = end;
  }
  probe.wrapS = T.RepeatWrapping;
  probe.minFilter = T.LinearMipmapLinearFilter;
  probe.magFilter = T.LinearFilter;
  probe.needsUpdate = true;
  return probe;
}

// Combine roughness with tangent-space normals so both materials use two samplers.
async function surfaceDetail(name) {
  const [normal, rough] = await Promise.all(
    ["nor_gl", "rough"].map((type) => surfaceMap(name + "_" + type)),
  );
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(normal.image, 0, 0);
  const bytes = ctx.getImageData(0, 0, 1024, 1024).data;
  ctx.drawImage(rough.image, 0, 0);
  const gloss = ctx.getImageData(0, 0, 1024, 1024).data;
  for (let i = 0; i < bytes.length; i += 4) bytes[i + 3] = gloss[i];
  const texture = new T.DataTexture(new Uint8Array(bytes.buffer), 1024, 1024);
  texture.wrapT = texture.wrapS = T.RepeatWrapping;
  texture.flipY = true;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export async function station(renderer, invalidate) {
  const [
    bytes,
    normals,
    woodDetail,
    metalDetail,
    volume,
    sweep,
    environment,
    daylight,
    fixtures,
    stone,
    bump,
    wet,
    oak,
    iron,
  ] = await Promise.all([
    unpack("station"),
    unpack("normals"),
    surfaceDetail("fine_grained_wood"),
    surfaceDetail("green_metal_rust"),
    unpack("visibility"),
    unpack("sweep"),
    glassProbe(4),
    lightMap("day"),
    lightMap("gas"),
    ...[
      "concrete_floor_02_diff",
      "concrete_floor_02_nor_gl",
      "concrete_floor_02_rough",
      "fine_grained_wood_col",
      "green_metal_rust_diff",
    ].map(surfaceMap),
  ]);
  // WebGL2 only guarantees a 256-texel depth on mobile devices.
  const gl = renderer.getContext();
  const stride = gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) >= 672 ? 1 : 3;
  const source = new Uint8Array(volume);
  const probes = stride === 1 ? source : new Uint8Array(source.length / stride);
  if (stride !== 1) {
    const slice = 112 * 56;
    for (let i = 0; i < probes.length; i++) {
      const j = i + Math.floor(i / slice) * 2 * slice;
      probes[i] = (source[j] + source[j + slice] + source[j + 2 * slice]) / 3;
    }
  }
  const radiance = new T.DataTexture(new Uint8Array(sweep), 1024, 96, T.RGBAFormat);
  radiance.wrapS = T.RepeatWrapping;
  radiance.generateMipmaps = true;
  radiance.minFilter = T.LinearMipmapLinearFilter;
  radiance.magFilter = T.LinearFilter;
  radiance.needsUpdate = true;
  const visibility = new T.Data3DTexture(probes, 112, 56, 672 / stride);
  visibility.format = T.RedFormat;
  visibility.minFilter = visibility.magFilter = T.LinearFilter;
  visibility.needsUpdate = true;
  const { count, vertices, indices } = decodeStation(new Uint8Array(bytes));
  const geometry = new T.BufferGeometry();
  const floats = new Float32Array(vertices.buffer);
  const colors = new Uint32Array(count);
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = floats[i * 4];
    positions[i * 3 + 1] = floats[i * 4 + 1];
    positions[i * 3 + 2] = floats[i * 4 + 2];
    colors[i] = vertices[i * 4 + 3];
  }
  if (normals.byteLength !== count * 3) throw new Error("Station normal count mismatch");
  geometry.setAttribute("normal", new T.BufferAttribute(new Int8Array(normals), 3, true));
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("surface", new T.BufferAttribute(new Uint8Array(colors.buffer), 4));
  geometry.setIndex(new T.BufferAttribute(indices, 1));

  // A separate depth pass excludes the wired glass. Reuse it until the sun moves.
  const shadowScene = new T.Scene();
  const depthPass = new T.ShaderMaterial({
    side: T.DoubleSide,
    colorWrite: false,
    vertexShader: `
      attribute vec4 surface;
      void main(){
        gl_Position = surface.w==1. ? vec4(2.,2.,2.,1.) : projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: "void main(){gl_FragColor=vec4(0.);}",
  });
  shadowScene.add(new T.Mesh(geometry, depthPass));
  const lightCamera = new T.OrthographicCamera(-23, 23, 14, -14, 0.1, 95);
  const shadow = new T.WebGLRenderTarget(2048, 2048, {
    depthTexture: new T.DepthTexture(2048, 2048, T.UnsignedIntType),
  });
  let shadowDirty = true;
  const noise = new T.DataTexture(stationNoise(), 256, 256, T.RedFormat);
  noise.wrapS = noise.wrapT = T.RepeatWrapping;
  noise.magFilter = T.LinearFilter;
  noise.minFilter = T.LinearMipmapLinearFilter;
  noise.generateMipmaps = noise.needsUpdate = true;
  const mirror = new T.WebGLRenderTarget(640, 360);
  const uniforms = {
    woodDetail: { value: woodDetail },
    metalDetail: { value: metalDetail },
    radiance: { value: radiance },
    daylight: { value: daylight },
    fixtures: { value: fixtures },
    centers: { value: new T.Vector2() },
    environment: { value: environment },
    nextEnvironment: { value: environment },
    blend: { value: 0 },
    sun: { value: new T.Vector3() },
    sunMatrix: { value: new T.Matrix4() },
    sunDepth: { value: shadow.depthTexture },
    day: { value: 0 },
    visibility: { value: visibility },
    stone: { value: stone },
    bump: { value: bump },
    wet: { value: wet },
    oak: { value: oak },
    iron: { value: iron },
    grain: { value: noise },
    reflection: { value: null },
    reflected: { value: false },
    size: { value: new T.Vector2() },
    lamps: { value: new Float32Array(9).fill(1) },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    side: T.DoubleSide,
    vertexShader: `
      attribute vec4 surface;
      varying vec3 p;
      varying vec4 s;
      varying vec3 smoothNormal;
      void main(){
        p = position;
        s = surface;
        smoothNormal=normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 p;
      varying vec4 s;
      varying vec3 smoothNormal;
      uniform sampler2D woodDetail,metalDetail;
      uniform sampler2D grain, reflection, stone, bump, wet, oak, iron;
      uniform highp sampler3D visibility;
      uniform sampler2D sunDepth, environment, nextEnvironment, radiance;
      // The footage is a perspective sweep, not a spherical panorama.
      vec4 filmed(vec3 ray,float lod){
        float elevation = asin(clamp(ray.y,-1.,1.));
        vec2 uv=vec2(.5+atan(ray.x,-ray.z)/6.283185,(elevation+.20)*2.);
        float coverage=smoothstep(.0,.13,min(uv.y,1.-uv.y));
        return vec4(textureLod(radiance,uv,lod).rgb,coverage);
      }
      uniform sampler2D daylight,fixtures;
      uniform vec2 centers;
      uniform float blend;
      vec3 sampleProbe(sampler2D env,float north,vec3 ray,float lod){
        // Parallax correction for the platform volume in rail-aligned coordinates.
        vec3 start=vec3(p.x+.0702*p.z,p.y,p.z);
        vec3 dir=vec3(ray.x+.0702*ray.z,ray.y,ray.z);
        vec3 bounds=mix(vec3(-2.2,0.,-21.),vec3(2.84,2.7,21.),step(vec3(0.),dir));
        vec3 hit=(bounds-start)/(dir+vec3(.000001));
        float distanceToWall=min(hit.x,min(hit.y,hit.z));
        if(distanceToWall>0.){
          vec3 fromCamera=p+distanceToWall*ray-vec3(1.36+.0702*north,1.05,-north);
          ray=normalize(mix(ray,normalize(fromCamera),.85));
        }
        vec2 st=vec2(.5+atan(ray.x,-ray.z)/6.283185,.5+asin(clamp(ray.y,-1.,1.))/3.141593);
        vec3 encoded=textureLod(env,st,lod).rgb;
        return encoded*encoded*8.;
      }
      vec3 environmentLight(vec3 ray,float lod){
        vec3 light=mix(sampleProbe(environment,centers.x,ray,lod),
                       sampleProbe(nextEnvironment,centers.y,ray,lod),blend);
        return sqrt(light/(1.+light));
      }
      uniform mat4 sunMatrix;
      uniform vec3 sun;
      uniform float day;
      float sunExposure(vec3 normal){
        vec3 q = (sunMatrix*vec4(p+normal*.021,1.)).xyz*.5+.5;
        if(any(greaterThan(abs(q-.5),vec3(.5)))) return 1.;
        float sum=0.;
        for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
          float depth=textureLod(sunDepth,q.xy+vec2(float(i),float(j))/2048.,0.).r;
          sum+=smoothstep(-.00018,.00018,depth-q.z+.00028);
        }
        return sum/9.;
      }
      uniform vec2 size;
      uniform bool reflected;
      uniform float lamps[9];
      float noiseAt(vec2 uv){return texture2D(grain,uv).r-.5;}
      void main(){
        int kind = int(s.w+.5);
        if(reflected && (p.y<.015 || kind==5)) discard;
        vec3 eye = cameraPosition-p;
        float d = length(eye);
        vec3 v = normalize(eye);
        vec3 n = normalize(cross(dFdx(p),dFdy(p)));
        if((kind!=5 || n.y<.99) && dot(smoothNormal,smoothNormal)>.1){
          n=normalize(smoothNormal);
          if(dot(n,v)<0.)n=-n;
        }
        vec2 uv = p.xz + p.y*vec2(.714,.96);
        float roughness = noiseAt(uv*.041)*.22 + noiseAt(uv*.21)*.21 + noiseAt(uv*1.6)*.28;
        // The visibility grid follows the skew of the station. Offset toward
        // the exposed side of each face to avoid sampling inside solid objects.
        float across = p.x+.0702*p.z;
        vec3 probe = vec3(across,p.y,p.z)+n*.048;
        vec3 grid = (probe+vec3(3.5,.25,21.))/vec3(7.,3.5,42.);
        float ao = texture(visibility,grid).r;
        ao = mix(.76,ao,1.-smoothstep(.46,.51,max(abs(grid.x-.5),abs(grid.z-.5))));
        float openSky = smoothstep(.16,.88,ao);
        vec2 floorUV = vec2(across,p.z)/2.3;
        float moisture = 0.;
        if(kind==5){
          vec2 ripple = texture2D(bump,floorUV).rg*2.-1.;
          moisture = clamp(1.48-texture2D(wet,floorUV).r*1.65+noiseAt(floorUV*.019)*.62,.08,.98);
          n = normalize(n+vec3(ripple.x,0.,ripple.y)*(.24-.19*moisture));
        }
        vec2 woodUV=vec2(p.z*.66,(p.y+across)*1.8);
        float micro=.31;
        if(kind==6 || kind==7 || kind==8){
          vec4 detail=kind==6?texture2D(woodDetail,woodUV):texture2D(metalDetail,uv*.86);
          vec3 axis=kind==6?vec3(0.,0.,1.):vec3(1.,.714,0.);
          vec3 tangent=cross(n,axis);
          if(dot(tangent,tangent)<.001)tangent=cross(n,vec3(0.,1.,0.));
          tangent=normalize(tangent);
          vec2 offset=(detail.xy*2.-1.)*(kind==6?.52:.30);
          n=normalize(n+tangent*offset.y+cross(tangent,n)*offset.x);
          micro=clamp(detail.a*(kind==6?.91:kind==8?.42:.72),.16,.85);
        }
        float light = (.48+.28*n.y+.14*max(0.,-n.x))*(.36+.82*openSky);
        float direct = sunExposure(n);
        vec3 ray = reflect(-v,n);
        float spec = pow(max(0.,dot(ray,sun)),100.);
        float skylight = smoothstep(.01,.6,ray.y);

        vec3 col = s.rgb/255.*vec3(.76,.87,1.05)*light*(1.+roughness);
        if(kind==5 || kind==9){
          vec2 masonry = kind==5 ? floorUV : vec2(p.z+across,p.y)*.87;
          float grit = texture2D(stone,masonry).g;
          col *= clamp(.32+grit*1.55,.45,1.52);
        }
        // The opposite platform has a single wall mesh instead of individual bricks.
        if(kind==9 && across < -5. && abs(n.x)>.8){
          vec2 brick=vec2(p.z/.164,p.y/.058);
          brick.x+=.5*mod(floor(brick.y),2.);
          vec2 edge=abs(fract(brick)-.5);
          vec2 aa=max(fwidth(brick),vec2(.001));
          vec2 joint=smoothstep(vec2(.478,.451)-aa,vec2(.478,.451)+aa,edge);
          col *= .95+noiseAt((floor(brick)+.5)/256.)*.42;
          col=mix(col,vec3(.21,.22,.23),max(joint.x,joint.y)*.52);
          col*=.54+.46*smoothstep(.0,.44,p.y);
        }
        if(kind==6){
          vec3 grainColor = texture2D(oak,woodUV).rgb;
          col *= .25+grainColor*vec3(3.,4.,5.);
        }
        if(kind==7) col *= .31+texture2D(iron,uv*.86).rgb*vec3(2.84,2.4,3.5);
        int idx = int(clamp(floor((.92-p.z)/5.06+.5)+4.,0.,8.));
        vec3 lamp = vec3(2.62,1.22,.92+5.06*float(idx-4));
        vec3 delta = lamp-vec3(across,p.y,-p.z);
        float falloff = lamps[idx]/(.18+dot(delta,delta)*3.);
        vec3 warm = vec3(1.,.58,.26);
        // Cycles diffuse receivers run south to north in four atlas strips.
        float strip=0.;
        float u=(across+1.7)/4.6;
        if(p.y>2.19){strip=3.;u=1.-u;}
        else if(across>1.92 && kind!=5){strip=1.;u=p.y/3.;}
        else if(across< -1.65 && kind!=5){strip=2.;u=1.-p.y*.5;}
        vec2 lightUV=vec2((strip+clamp(u,.005,.995))*.25,clamp(.5-p.z/42.,.001,.999));
        vec3 diffuse=texture2D(daylight,lightUV).rgb*1.414214;
        vec3 gas=texture2D(fixtures,lightUV).rgb*1.414214;
        float reference=strip==0.?.56:(strip==3.?.19:.39);
        float coverage=1.-smoothstep(20.,21.5,abs(p.z));
        coverage*=1.-smoothstep(3.,4.,abs(across));
        if(kind!=5 && strip==0.) coverage*=.28;
        col *= mix(vec3(1.),clamp(mix(vec3(dot(diffuse,vec3(.3,.55,.15))),diffuse,.63)/reference,.14,1.65),coverage*.85);
        col += gas*lamps[idx]*coverage*(s.rgb/255.+.06)*.81;
        col *= .62+.38*smoothstep(0.,.35,p.y+max(n.y,0.));
        col += warm*falloff*(.035+.16*max(dot(n,normalize(delta*vec3(1,1,-1))),0.));
        float fresnel = pow(1.-clamp(dot(n,v),0.,1.),3.);
        vec3 mist = mix(vec3(.565,.694,.78),vec3(.961,.922,.851),pow(max(0.,dot(-v,sun)),7.));
        col += vec3(.06,.085,.12)*skylight*(.36+fresnel)*(1.+roughness)+warm*spec*.36*direct;
        if(kind==7 || kind==8 || kind==6){
          vec3 gleam=environmentLight(ray,micro*6.);
          // GGX specular distribution with Schlick Fresnel and Smith masking.
          vec3 h=normalize(v+sun);
          float nh=max(dot(n,h),0.),nl=max(dot(n,sun),0.),nv=max(dot(n,v),.001);
          float a2=pow(micro,4.);
          float D=a2/(3.141593*pow(nh*nh*(a2-1.)+1.,2.));
          float k=pow(micro+1.,2.)*.125;
          float G=nl/(nl*(1.-k)+k)*nv/(nv*(1.-k)+k);
          vec3 F0=kind==8?s.rgb/255.:vec3(.04);
          vec3 F=F0+(1.-F0)*pow(1.-clamp(dot(h,v),0.,1.),5.);
          vec3 highlight=direct*D*F*G/(4.*nv);
          col+=sqrt(highlight/(1.+highlight))*vec3(.74,.67,.54);
          col += gleam*vec3(.85,.91,1.)*(kind==8?.56:(kind==6?.07:.21))*(.4+openSky*.6);
          vec4 captured=filmed(ray,kind==8?1.5:3.2);
          col += captured.rgb*captured.a*(.12+fresnel*.42)*(kind==6?.3:1.)*openSky;
          col += gleam*(.12+fresnel*.8)*skylight*openSky*(kind==8?1.7:.72);
          col += warm*falloff*pow(max(0.,dot(ray,normalize(delta*vec3(1,1,-1)))),24.);
        }
        if(kind==1) col=mix(vec3(.36,.44,.55),mist,.46)+roughness*.14;
        if(kind==2){
          float core=exp(-abs(p.y-1.21)*18.)*(1.-fresnel);
          vec3 shade=mix(vec3(1.07,.62,.29),vec3(1.58,1.37,1.04),core);
          col=across<0.?vec3(1.48,1.22,.84):mix(vec3(.11,.12,.14),shade*(1.+roughness*.28),lamps[idx]);
        }
        if(kind==3 || kind==1){
          float film=noiseAt(uv*.12)+.35*noiseAt(uv*vec2(.045,.6));
          vec3 reflectedGlass=environmentLight(normalize(ray+vec3(.006,.009,0.)*film),kind==3?1.1+film*.7:1.55);
          reflectedGlass*=.94+film*.14;
          vec4 captured=filmed(ray,1.4);
          reflectedGlass=mix(reflectedGlass,captured.rgb,.68*captured.a);
          if(kind==3) col=vec3(.018,.031,.048)+reflectedGlass*(.58+.42*fresnel);
          else col=mix(col,reflectedGlass,.12+.29*fresnel);
        }
        if(kind==5){
          vec2 st = gl_FragCoord.xy/size;
          vec2 offset = n.xz*.44+vec2(.004,.012)*roughness;
          vec3 shine = texture2D(reflection,st+offset).rgb;
          col = mix(col,shine,clamp((.15+fresnel*.72)*moisture,.025,.78));
          float streak = exp(-abs(ray.x-sun.x)*18.);
          col += vec3(1.,.79,.61)*streak*pow(max(0.,-ray.z),8.)*.89*moisture*mix(.37,1.,direct);
          col *= .24+.82*openSky;
        }
        vec3 solarColor=mix(vec3(1.,.61,.33),vec3(1.,.92,.76),day);
        col *= mix(vec3(.85,.86,.89),vec3(1.46,1.35,1.21),day);
        col += solarColor*direct*max(0.,dot(n,sun))*(s.rgb/255.+.12)*(.68+day*.48);
        mist=mix(mist,vec3(.71,.81,.9),day*.86);
        float density = (.018+.043*exp(-abs(p.y)*1.8))*(1.-day*.55);
        float haze = 1.-exp(-density*d-.0008*d*d);
        col += vec3(.015,.026,.043);
        haze = mix(haze,1.,smoothstep(14.,32.,d)*exp(-abs(p.y)*1.6));
        if(across < -1.65) haze+=.14*(1.-haze)*smoothstep(3.,9.,d);

        vec3 result=mix(col,mist,haze);
        // Preserve cool shadows without clipping highlights on the wet stone.
        result = max(vec3(0.),(result-.045)*1.09);
        gl_FragColor=vec4(result,1.);
      }`,
  });
  const scene = new T.Scene();
  const sky = new T.Mesh(
    new T.SphereGeometry(110, 32, 16),
    new T.ShaderMaterial({
      uniforms: { day: uniforms.day, sun: uniforms.sun },
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `
      varying vec3 direction;
      void main(){
        direction = position;
        gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
      }`,
      fragmentShader: `
      varying vec3 direction;
      uniform vec3 sun;
      uniform float day;
      void main(){
        vec3 v = normalize(direction);
        vec3 horizon = mix(vec3(.565,.694,.78),vec3(.961,.922,.851),pow(max(0.,-v.z),7.));
        vec3 sky=mix(horizon,vec3(.32,.43,.58),smoothstep(.0,.8,v.y));
        sky=mix(sky,mix(vec3(.78,.87,.96),vec3(.26,.51,.78),max(0.,v.y)),day);
        gl_FragColor=vec4(sky+vec3(1.,.87,.69)*pow(max(0.,dot(v,sun)),260.)*.62,1.);
      }`,
    }),
  );
  sky.renderOrder = -1;
  scene.add(sky);
  scene.add(new T.Mesh(geometry, material));
  // Soft billboards in world space keep steam behind the columns and roof.
  const cloud = new T.PlaneGeometry(1, 1);
  const steam = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { grain: { value: noise }, time: { value: 0 } },
    vertexShader: `
      uniform float time;
      varying vec2 st;
      varying float opacity;
      varying vec3 tint;
      void main(){
        float phase = fract(time*.21+position.z);
        bool vent = position.z>=1.;
        vec4 center = modelViewMatrix*vec4(-1.96-phase*.92,1.78+phase*2.7,-13.42+phase*.85,1.);
        if(vent){
          center=modelViewMatrix*vec4(-1.43+phase*.47,.12+phase*.72,-12.92+phase*3.1,1.);
        }
        center.xy += position.xy*(vent?.34+phase*1.38:.55+phase*2.6);
        gl_Position = projectionMatrix*center;
        st=uv;
        opacity=(vent?.19:.42)*sin(phase*3.14159);
        tint=vent?vec3(.85,.87,.91):vec3(.48,.52,.57);
      }`,
    fragmentShader: `
      uniform sampler2D grain;
      uniform float time;
      varying vec2 st;
      varying float opacity;
      varying vec3 tint;
      void main(){
        float density = texture2D(grain,st*.042+vec2(.01,-.018)*time).r;
        gl_FragColor=vec4(tint,opacity*density*(1.-smoothstep(.08,.5,length(st-.5))));
      }`,
  });
  const plume = new T.Group();
  for (let i = 0; i < 32; i++) {
    const puff = new T.Mesh(cloud.clone().translate(0, 0, i / 16), steam);
    puff.frustumCulled = false;
    plume.add(puff);
  }
  scene.add(plume);
  const renderFinished = finishPass(renderer);
  const reflectedCamera = new T.PerspectiveCamera();
  function setDay(day) {
    uniforms.day.value = day;
    uniforms.sun.value.set(-0.11 - 0.83 * day, 0.17 + day * 1.14, -1 + 0.94 * day).normalize();
    shadowDirty = true;
  }
  setDay(0);
  // Sample the nearest available views while the next stretch decodes.
  const captures = new Map([[4, environment]]);
  function updateGlass(y) {
    let hi = stops.findIndex((stop) => stop >= y);
    if (hi < 0) hi = stops.length - 1;
    for (let i = Math.max(0, hi - 1); i <= hi; i++) {
      if (captures.has(i)) continue;
      captures.set(i, null);
      glassProbe(i)
        .then((texture) => {
          captures.set(i, texture);
          invalidate();
        })
        .catch(() => {
          /* Keep the nearest available reflection. */
        });
    }
    let before, after;
    stops.forEach((stop, i) => {
      if (!captures.get(i)) return;
      if (stop <= y) before = i;
      if (stop >= y && after === undefined) after = i;
    });
    before ??= after;
    after ??= before;
    if (before === undefined) return;
    uniforms.centers.value.set(stops[before], stops[after]);
    uniforms.environment.value = captures.get(before);
    uniforms.nextEnvironment.value = captures.get(after);
    uniforms.blend.value = before === after ? 0 : T.MathUtils.smoothstep(y, stops[before], stops[after]);
  }
  function draw(renderer, camera, time = performance.now() / 1000) {
    updateGlass(-camera.position.z);
    if (shadowDirty) {
      lightCamera.position.copy(uniforms.sun.value).multiplyScalar(44);
      lightCamera.lookAt(0, 0, 0);
      renderer.setRenderTarget(shadow);
      renderer.render(shadowScene, lightCamera);
      uniforms.sunMatrix.value.multiplyMatrices(
        lightCamera.projectionMatrix,
        lightCamera.matrixWorldInverse,
      );
      shadowDirty = false;
    }
    steam.uniforms.time.value = time;
    renderer.getDrawingBufferSize(uniforms.size.value);
    reflectedCamera.copy(camera);
    reflectedCamera.position.y *= -1;
    reflectedCamera.rotation.x *= -1;
    reflectedCamera.scale.y = -1;
    uniforms.reflected.value = true;
    uniforms.reflection.value = null;
    plume.visible = false;
    renderer.setRenderTarget(mirror);
    renderer.render(scene, reflectedCamera);
    plume.visible = true;
    renderer.setRenderTarget(null);
    uniforms.reflected.value = false;
    uniforms.reflection.value = mirror.texture;
    renderFinished(scene, camera, uniforms.size.value);
  }
  return { draw, setDay, lamps: uniforms.lamps.value, scene, geometry, plume, sky,
    invalidateShadow() { shadowDirty = true; } };
}

function stationNoise() {
  let seed = 521;
  return Uint8Array.from({ length: 256 * 256 }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  });
}

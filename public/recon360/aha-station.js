import * as T from "./three.module.js";

// Shared indexed mesh, with the surface type packed into the colour's fourth byte.
export async function station() {
  const response = await fetch("./aha-tour/station.bin.gz", { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error(response.statusText);
  const bytes = await new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  const count = new Uint32Array(bytes, 0, 1)[0];
  const geometry = new T.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const colors = new Uint8Array(count * 4);
  const floats = new Float32Array(bytes, 4, count * 4);
  const raw = new Uint8Array(bytes, 4, count * 16);
  for (let i = 0; i < count; i++) {
    positions.set(floats.subarray(i * 4, i * 4 + 3), i * 3);
    colors.set(raw.subarray(i * 16 + 12, i * 16 + 16), i * 4);
  }
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("surface", new T.BufferAttribute(colors, 4));
  geometry.setIndex(new T.BufferAttribute(new Uint32Array(bytes, 4 + count * 16), 1));

  const noise = new T.DataTexture(cryptoNoise(), 256, 256, T.RedFormat);
  noise.wrapS = noise.wrapT = T.RepeatWrapping;
  noise.magFilter = T.LinearFilter;
  noise.minFilter = T.LinearMipmapLinearFilter;
  noise.generateMipmaps = noise.needsUpdate = true;
  const mirror = new T.WebGLRenderTarget(640, 360);
  const uniforms = {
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
      void main(){
        p = position;
        s = surface;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 p;
      varying vec4 s;
      uniform sampler2D grain, reflection;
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
        vec2 uv = p.xz + p.y*vec2(.714,.96);
        float roughness = noiseAt(uv*.041)*.22 + noiseAt(uv*.21)*.21 + noiseAt(uv*1.6)*.28;
        float light = .41+.30*n.y+.09*max(0.,-n.x);
        vec3 sun = normalize(vec3(-.052,.13,-1.));
        vec3 ray = reflect(-v,n);
        float spec = pow(max(0.,dot(ray,sun)),100.);
        float skylight = smoothstep(.01,.6,ray.y);

        vec3 col = s.rgb/255.*vec3(.76,.87,1.05)*light*(1.+roughness);
        float across = p.x+.0702*p.z;
        int idx = int(clamp(floor((.92-p.z)/5.06+.5)+4.,0.,8.));
        vec3 lamp = vec3(2.62,1.22,.92+5.06*float(idx-4));
        vec3 delta = lamp-vec3(across,p.y,-p.z);
        float falloff = lamps[idx]/(.18+dot(delta,delta)*3.);
        vec3 warm = vec3(1.,.58,.26);
        col *= .62+.38*smoothstep(0.,.35,p.y+max(n.y,0.));
        col += warm*falloff*(.07+.28*max(dot(n,normalize(delta*vec3(1,1,-1))),0.));
        float fresnel = pow(1.-clamp(dot(n,v),0.,1.),3.);
        vec3 mist = mix(vec3(.39,.49,.61),vec3(.96,.80,.69),pow(max(0.,dot(-v,sun)),7.));
        col += vec3(.06,.085,.12)*skylight*(.36+fresnel)*(1.+roughness)+warm*spec*.36;
        if(kind==1) col=mix(vec3(.36,.44,.55),mist,.46)+roughness*.14;
        if(kind==2) col=(across<0. || lamps[idx]>.5)?vec3(1.,.91,.73):vec3(.11,.12,.14);
        if(kind==3) col=vec3(.036,.065,.097)+fresnel*.14;
        if(kind==5){
          // Contact shadows in the platform's local coordinate frame.
          float post = length(vec2(across-.65,mod(-p.z-1.7+1.1675,2.335)-1.1675));
          float bench = abs(mod(-p.z+.18+2.529,5.058)-2.529);
          float occlusion = .88*exp(-post*5.)+.58*smoothstep(.72,1.52,bench)*exp(-abs(across-2.42)*3.);
          vec2 st = gl_FragCoord.xy/size;
          vec3 shine = texture2D(reflection,st+vec2(.006,.026)*roughness).rgb;
          col *= .42+.58*smoothstep(0.,1.4,2.85-across);
          col = mix(col,shine,clamp(.19+fresnel*.68+roughness*.6,.04,.86));
          col *= 1.-occlusion;
          float streak = exp(-abs(ray.x-sun.x+roughness*.14)*24.);
          col += vec3(1.,.79,.61)*streak*pow(max(0.,-ray.z),8.)*.67*(1.+roughness);

        }
        float density = .024+.036*exp(-abs(p.y)*1.8);
        float haze = 1.-exp(-density*d-.0008*d*d);
        col += vec3(.015,.026,.043);
        if(across < -1.65) haze+=.14*(1.-haze)*smoothstep(3.,9.,d);

        gl_FragColor=vec4(mix(col,mist,haze),1.);
      }`,
  });
  const scene = new T.Scene();
  const sky = new T.Mesh(
    new T.SphereGeometry(110, 32, 16),
    new T.ShaderMaterial({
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
      void main(){
        vec3 v = normalize(direction);
        vec3 horizon = mix(vec3(.39,.49,.61),vec3(.96,.80,.69),pow(max(0.,-v.z),7.));
        gl_FragColor=vec4(mix(horizon,vec3(.32,.43,.58),smoothstep(.0,.8,v.y)),1.);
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
      void main(){
        float phase = fract(time*.21+position.z);
        vec4 center = viewMatrix*vec4(-1.96-phase*.92,1.78+phase*2.7,-13.42+phase*.85,1.);
        center.xy += position.xy*(.55+phase*2.6);
        gl_Position = projectionMatrix*center;
        st=uv;
        opacity=.42*sin(phase*3.14159);
      }`,
    fragmentShader: `
      uniform sampler2D grain;
      uniform float time;
      varying vec2 st;
      varying float opacity;
      void main(){
        float density = texture2D(grain,st*.042+vec2(.01,-.018)*time).r;
        gl_FragColor=vec4(.48,.52,.57,opacity*density*(1.-smoothstep(.08,.5,length(st-.5))));
      }`,
  });
  const plume = new T.Group();
  for (let i = 0; i < 16; i++) {
    const puff = new T.Mesh(cloud.clone().translate(0, 0, i / 16), steam);
    puff.frustumCulled = false;
    plume.add(puff);
  }
  scene.add(plume);
  const reflectedCamera = new T.PerspectiveCamera();
  function draw(renderer, camera) {
    steam.uniforms.time.value = performance.now() / 1000;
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
    renderer.render(scene, camera);
  }
  return { draw, lamps: uniforms.lamps.value };
}

function cryptoNoise() {
  return crypto.getRandomValues(new Uint8Array(256 * 256));
}

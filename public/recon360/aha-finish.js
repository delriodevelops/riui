import * as T from "./three.module.js";

// Keep the scene depth for contact shadows. Only highlights need the blur pass.
export function finishPass(renderer) {
  const view = new T.WebGLRenderTarget(1, 1, {
    samples: Math.min(4, renderer.capabilities.maxSamples),
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  const highlights = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const uniforms = {
    picture: { value: view.texture },
    depthMap: { value: view.depthTexture },
    glow: { value: null },
    pixel: { value: new T.Vector2() },
    clip: { value: new T.Vector2() },
    focal: { value: 1 },
  };
  const vertexShader = `
    varying vec2 st;
    void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}
  `;
  const pass = (fragmentShader) =>
    new T.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
  const extract = pass(`
    varying vec2 st;
    uniform sampler2D picture;
    uniform vec2 pixel;
    void main(){
      vec3 sum=vec3(0.);
      for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
        vec3 c=texture2D(picture,st+vec2(float(i),float(j))*pixel*1.6).rgb;
        sum+=c*smoothstep(.72,1.,max(c.r,max(c.g,c.b)));
      }
      gl_FragColor=vec4(sum/9.,1.);
    }`);
  const finish = pass(`
    varying vec2 st;
    uniform sampler2D picture, glow, depthMap;
    uniform vec2 pixel,clip;
    uniform float focal;
    float distanceAt(vec2 uv){
      return clip.x*clip.y/(clip.y-texture2D(depthMap,uv).r*(clip.y-clip.x));
    }
    void main(){
      float z=distanceAt(st);
      float radius=clamp(.17*focal/z,2.,48.);
      float occlusion=0.;
      vec3 bloom=vec3(0.);
      vec2 dir=vec2(.707,.707);
      for(int i=0;i<8;i++){
        float f=(float(i)+.5)/8.;
        vec2 delta=pixel*dir;
        // Opposed samples cancel the slope of a flat receiver.
        float a=z-distanceAt(st+delta*radius*f);
        float b=z-distanceAt(st-delta*radius*f);
        float threshold=.004+.001*z;
        float contact=(a+b)*.5;
        if(abs(a)>.28)contact=b*.5;
        if(abs(b)>.28)contact=a*.5;
        occlusion+=smoothstep(threshold,.053+threshold,contact)*(1.-smoothstep(.10,.24,abs(contact)));
        bloom+=texture2D(glow,st+delta*(3.+17.*f)).rgb;
        dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
      }
      vec3 color=texture2D(picture,st).rgb;
      color*=1.-.065*occlusion*(1.-smoothstep(6.,19.,z));
      color+=bloom*.024*(1.-color);
      vec2 corner=st-.5;
      color*=1.-.24*dot(corner,corner);
      gl_FragColor=vec4(color,1.);
    }`);
  const screen = new T.Mesh(new T.PlaneGeometry(2, 2), extract);
  screen.frustumCulled = false;
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return (scene, camera, size) => {
    view.setSize(size.x, size.y);
    highlights.setSize(Math.ceil(size.x / 5), Math.ceil(size.y / 5));
    uniforms.pixel.value.set(1 / size.x, 1 / size.y);
    uniforms.clip.value.set(camera.near, camera.far);
    uniforms.focal.value = camera.projectionMatrix.elements[5] * size.y * 0.5;
    renderer.setRenderTarget(view);
    renderer.render(scene, camera);
    screen.material = extract;
    uniforms.glow.value = null;
    renderer.setRenderTarget(highlights);
    renderer.render(screen, ortho);
    screen.material = finish;
    uniforms.glow.value = highlights.texture;
    renderer.setRenderTarget(null);
    renderer.render(screen, ortho);
  };
}

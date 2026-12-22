const fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright-core");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const dir = process.argv[2];
const spec = JSON.parse(fs.readFileSync(path.join(dir,"scene.json"),"utf8"));
const root = path.resolve("public/recon360");
const cancelFile = path.join(dir, "cancel");
async function run(){
  let browser;
  for(const channel of ["chrome","msedge",undefined]){
    try { browser=await chromium.launch({channel,headless:true,args:["--enable-gpu","--ignore-gpu-blocklist","--enable-unsafe-swiftshader"]});break; }
    catch { /* Try the next installed browser. */ }
  }
  if(!browser)throw Error("Instala Chrome, Edge o Chromium para renderizar la escena 3D.");
  const pipes=[];
  try {
    const page=await browser.newPage();
    page.on("pageerror",e=>console.error(e.message));
    await page.route("**/*",route=>{
      const url=new URL(route.request().url()), name=url.pathname.slice(1);
      if(url.origin!=="https://riui.invalid")return route.abort();
      if(name==="")return route.fulfill({contentType:"text/html",body:"<canvas></canvas>"});
      if(name==="frame.jpg")return route.fulfill({path:path.join(dir,name)});
      if(!/^(aha-tour\/)?[a-zA-Z0-9._-]+\.(js|bin\.gz|jpg)$/.test(name))return route.abort();
      return route.fulfill({path:path.join(root,name)});
    });
    await page.goto("https://riui.invalid/");
    await page.evaluate(require("./stage.cjs"),spec);
    for(const kind of spec.kinds){
      const child=spawn("ffmpeg",["-y","-v","error","-f","image2pipe","-framerate",String(spec.fps),"-vcodec","mjpeg","-i","-","-c:v","libx264","-preset","veryfast","-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",path.join(dir,kind+".mp4")],{stdio:["pipe","ignore","inherit"],windowsHide:true});
      const done=once(child,"exit");
      child.stdin.on("error",()=>{});
      pipes.push({child,done});
    }
    for(let i=0;i<spec.frames;i++){
      // The app drops this file when the request is aborted, so a cancel closes
      // the browser and the encoders instead of leaving them running.
      if(fs.existsSync(cancelFile))throw Error("Render cancelado.");
      const images=await page.evaluate(t=>window.renderFrame(t),i/spec.fps);
      for(const [j,{child}] of pipes.entries()){
        if(child.stdin.destroyed)throw Error("FFmpeg interrumpió la exportación.");
        if(!child.stdin.write(Buffer.from(images[j],"base64")))await once(child.stdin,"drain");
      }
      process.stdout.write(`PROGRESS ${i+1} ${spec.frames}\n`);
    }
    for(const {child} of pipes)child.stdin.end();
    for(const {done} of pipes)if((await done)[0]!==0)throw Error("FFmpeg no pudo codificar el MP4.");
  } finally {
    for(const {child} of pipes)if(child.exitCode===null)child.kill();
    await browser.close();
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});

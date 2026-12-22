const fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process");
const { chromium } = require("playwright-core");
const out = path.resolve("data/anden-motion"),
  file = (n) => path.join(out, n);
const preview = process.argv.includes("--preview");
(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--enable-gpu", "--ignore-gpu-blocklist"],
  });
  try {
    const p = await browser.newPage();
    p.on("pageerror", console.error);
    await p.route("**/recon360/capture.html", (r) =>
      r.fulfill({ contentType: "text/html", body: "<canvas></canvas>" }),
    );
    await p.goto("http://localhost:3210/recon360/capture.html");
    await p.evaluate(async () => {
      const T = await import("./three.module.js"),
        { station } = await import("./aha-station.js");
      const renderer = new T.WebGLRenderer({
        canvas: document.querySelector("canvas"),
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
      renderer.setSize(1280, 720);
      const world = await station(renderer, () => {}),
        { scene, geometry, sky, plume } = world;
      const camera = new T.PerspectiveCamera(50, 16 / 9, 0.045, 150);
      camera.rotation.order = "YXZ";
      world.setDay(0.14);
      const pos = geometry.attributes.position,
        base = pos.array.slice();
      if (pos.count !== 778834) throw Error("Station mesh has changed");
      const scale = 1 / 1.65;
      function place([x, y, z]) {
        const depth = 7.65 + z * scale;
        return new T.Vector3(x * scale - 1.595 - depth * 0.0702, y * scale, depth);
      }
      const group = new T.Group();
      scene.add(group);
      group.position.copy(place([0, 0, 0]));
      group.scale.setScalar(scale);
      const lamp = new T.HemisphereLight(0xffeed9, 0xaabbd2, 2.8);
      scene.add(lamp);
      const sun = new T.DirectionalLight(0xffead1, 2.1);
      sun.position.set(-2, 4, -3);
      scene.add(sun);
      const geos = [new T.BoxGeometry(), new T.SphereGeometry(0.5, 32, 24)];
      const actors = [ [0.225,1.68,0xe3293b], [0.25,1.82,0x126bff] ].map(([radius,height,color])=>{
        const mesh=new T.Mesh(new T.CapsuleGeometry(radius,height-2*radius,12,32),new T.MeshStandardMaterial({color,roughness:.82,emissive:color,emissiveIntensity:.2}));
        mesh.userData.height=height;
        mesh.scale.setScalar(scale);
        scene.add(mesh);
        return mesh;
      });
      const pool = [[], []];
      const depth = new T.ShaderMaterial({
        side: T.DoubleSide,
        vertexShader:
          "varying float d;void main(){vec4 v=modelViewMatrix*vec4(position,1.);d=-v.z;gl_Position=projectionMatrix*v;}",
        fragmentShader:
          "varying float d;void main(){gl_FragColor=vec4(vec3(clamp(1.08/(1.+d*.297),.02,1.)),1.);}",
      });
      const shades = [];
      for (let i = 0; i < 3; i++) {
        const c = document.createElement("canvas");
        c.width = c.height = 128;
        const ctx = c.getContext("2d"),
          g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, "rgba(0,0,0,.8)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
        const shadow = new T.Mesh(
          new T.PlaneGeometry(1.4, 0.84),
          new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false }),
        );
        shadow.rotation.x = -Math.PI / 2;
        scene.add(shadow);
        shades.push(shadow);
      }
      // Align the original carriage doorway and cut its opening in both passes.
      const doorZ={value:0};
      const coachMaterial=scene.children.find(o=>o.geometry===geometry).material;
      const aperture = `if(abs(p.z-doorZ)<.235 && p.x+.0702*p.z < -2.05 && p.x+.0702*p.z > -2.65 && p.y>.165 && p.y<1.135)discard;`;
      depth.vertexShader='varying vec3 p;'+depth.vertexShader.replace('main(){','main(){p=position;');
      depth.fragmentShader='varying vec3 p;'+depth.fragmentShader;
      for(const mat of [coachMaterial,depth]){
        mat.uniforms.doorZ=doorZ;
        mat.fragmentShader='uniform float doorZ;\n'+mat.fragmentShader.replace(/void main\(\)\s*\{/,m=>m+aperture);
      }
      let last = -1;
      window.frame = ({ pose, rig }) => {
        const t = pose.atS,
          travel = (pose.doorM - 12 + .9) * scale;
        doorZ.value=7.65-pose.doorM*scale;
        if (last !== travel) {
          for (const [lo, hi] of [
            [503042, 756712],
            [771636, 778834],
          ]) {
            for (let i = lo * 3; i < hi * 3; i += 3) {
              pos.array[i] = base[i] + travel * 0.0702;
              pos.array[i + 2] = base[i + 2] - travel;
            }
          }
          pos.needsUpdate = true;
          world.invalidateShadow();
          last = travel;
        }
        plume.position.set(travel * 0.0702, 0, -travel);
        camera.position.copy(place(pose.positionM));
        camera.lookAt(place(pose.targetM));
        camera.fov = (360 / Math.PI) * Math.atan(10.125 / pose.focalLengthMm);
        camera.updateProjectionMatrix();
        [pose.elena, pose.tomas, [0.52, 0, 0]].forEach((a, i) => {
          if(i<2){
            actors[i].position.copy(place(a));
            actors[i].position.y+=actors[i].userData.height*scale/2;
          }
          shades[i].position.copy(place(a));
          shades[i].position.y = 0.008;
          shades[i].visible = a[1] < 0.14;
        });
        rig.forEach((batch, k) => {
          for (const obj of pool[k]) obj.visible = false;
          batch.forEach((r, i) => {
            let obj = pool[k][i];
            if (!obj) {
              obj = new T.Mesh(geos[k], new T.MeshStandardMaterial({ roughness: 0.72 }));
              obj.matrixAutoUpdate = false;
              group.add(obj);
              pool[k].push(obj);
            }
            obj.visible = true;
            obj.matrix.fromArray(r);
            obj.matrix.elements[12] -= 0.0702 * r[14];
            obj.matrixWorldNeedsUpdate = true;
            obj.material.color.setRGB(r[16], r[17], r[18], T.SRGBColorSpace);
            obj.material.emissive.copy(obj.material.color).multiplyScalar(0.22);
          });
        });
        world.draw(renderer, camera, t);
        const rgb = renderer.domElement.toDataURL("image/jpeg", 0.95).split(",")[1];
        scene.overrideMaterial = depth;
        sky.visible = plume.visible = false;
        shades.forEach((s) => (s.visible = false));
        renderer.setClearColor(0x000000);
        renderer.render(scene, camera);
        const z = renderer.domElement.toDataURL("image/jpeg", 0.95).split(",")[1];
        scene.overrideMaterial = null;
        sky.visible = plume.visible = true;
        return [rgb, z];
      };
    });
    const poses = JSON.parse(fs.readFileSync(file("aha-motion.json"))),
      rigs = fs.readFileSync(file("rig.jsonl"), "utf8").trim().split("\n");
    const pipes = preview
      ? []
      : ["rgb", "depth"].map((k) =>
          spawn(
            "ffmpeg",
            [
              "-loglevel",
              "error",
              "-y",
              "-f",
              "image2pipe",
              "-framerate",
              "24",
              "-vcodec",
              "mjpeg",
              "-i",
              "-",
              "-vcodec",
              "libx264",
              "-preset",
              "fast",
              "-crf",
              "16",
              "-pix_fmt",
              "yuv420p",
              "-movflags",
              "+faststart",
              file("capsules-" + k + ".mp4"),
            ],
            { stdio: ["pipe", "ignore", "inherit"] },
          ),
        );
    const done = pipes.map(
      (pipe) =>
        new Promise((resolve, reject) =>
          pipe.on("exit", (code) => (code ? reject(Error("ffmpeg " + code)) : resolve())),
        ),
    );
    for (const i of preview
      ? [0, 120, 240, 300, 384, 463, 520, 560, 584, 610, 650, 719]
      : Array.from({ length: 720 }, (_, i) => i)) {
      const frames = await p.evaluate((args) => window.frame(args), {
        pose: poses[i],
        rig: JSON.parse(rigs[i]),
      });
      frames.forEach((s, j) => {
        const b = Buffer.from(s, "base64");
        if (preview) fs.writeFileSync(file("sample" + j + "-" + String(i).padStart(3, "0") + ".jpg"), b);
        else pipes[j].stdin.write(b);
      });
      if (i % 120 === 0) console.log(i);
    }
    pipes.forEach((pipe) => pipe.stdin.end());
    await Promise.all(done);
  } finally {
    await browser.close();
  }
})();

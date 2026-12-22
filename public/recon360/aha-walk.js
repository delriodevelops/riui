import * as T from "./three.module.js";
import { station, stops } from "./aha-station.js";

const $ = (id) => document.getElementById(id);
const canvas = document.querySelector("canvas");
const message = $("message");
const action = $("action");
const clamp = T.MathUtils.clamp;
const camera = new T.PerspectiveCamera(72, 1, 0.045, 150);
camera.rotation.order = "YXZ";
const keys = new Set();
const pad = $("pad");
let stickX = 0,
  stickY = 0,
  seated = false,
  dirty = true,
  world,
  renderer,
  audio;
let x,
  y,
  yaw,
  pitch,
  nearby,
  last = 0,
  lastDraw = 0,
  pointerX,
  pointerY;
const benches = [];
for (let i = -11; i <= 11; i++) if (i % 3) benches.push(1.686 * i - 0.18);
const lampY = (i) => 0.92 + 5.06 * (i - 4);
// Bench back 0.57 and carriage roof 1.39 in scene units. Calibrate the
// imported miniature uniformly for eye height, stride and interaction reach.
const metresPerUnit = 1.65;
function reset(i) {
  x = i === undefined ? -0.45 : 1.48;
  y = stops[i] ?? 4.85;
  yaw = i === 6 ? 1.24 : -0.07;
  pitch = 0.035;
  seated = false;
  camera.fov = 56;
  dirty = true;
  canvas.focus();
}
function move(dx, dy) {
  y = clamp(y + dy, -20.3, 20.2);
  x = clamp(x + dx, -1.34, 2.34);
  // Slide along the benches, column bases and the hanging clock.
  for (const by of benches) if (Math.abs(y - by) < 0.86) x = Math.min(x, 1.98);
  const post = 1.7 + 2.335 * Math.round((y - 1.7) / 2.335);
  for (const [cx, cy, r] of [
    [0.65, post, 0.34],
    [-1.24, 4.17, 0.36],
  ]) {
    const d = Math.hypot(x - cx, y - cy);
    if (d < r && d > 0) {
      x = cx + ((x - cx) * r) / d;
      y = cy + ((y - cy) * r) / d;
    }
  }
  dirty = true;
}

function whistle() {
  audio ??= new AudioContext();
  audio.resume();
  const t = audio.currentTime;
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.055, t + 0.12);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.65);
  gain.connect(audio.destination);
  for (const hz of [311, 392, 466, 622]) {
    const tone = audio.createOscillator();
    tone.frequency.setValueAtTime(hz * 0.95, t);
    tone.frequency.linearRampToValueAtTime(hz, t + 0.13);
    tone.connect(gain);
    tone.start(t);
    tone.stop(t + 1.7);
  }
}

function proximity() {
  nearby = null;
  let best = 1.36;
  function offer(cx, cy, label, run) {
    const dx = cx - x,
      dy = cy - y;
    const distance = Math.hypot(dx, dy);
    if (distance < best && dy * Math.cos(yaw) - dx * Math.sin(yaw) > 0.25 * distance) {
      best = distance;
      nearby = { label, run };
    }
  }
  if (seated)
    nearby = {
      label: "Levantarse",
      run: () => {
        seated = false;
        x = 1.73;
      },
    };
  else {
    world.lamps.forEach((on, i) =>
      offer(2.62, lampY(i), on ? "Apagar farol" : "Encender farol", () => {
        world.lamps[i] = 1 - on;
      }),
    );
    if (!nearby)
      for (const by of benches)
        offer(2.38, by, "Sentarse", () => {
          seated = true;
          x = 2.32;
          y = by;
          yaw = 1.5;
          pitch = 0;
        });
    offer(-1.85, clamp(y, 9.5, 13.8), "Silbar con la locomotora", whistle);
  }
  action.hidden = !nearby;
  if (nearby) action.textContent = "E · " + nearby.label;
  const i = stops.reduce((a, b, j) => (Math.abs(b - y) < Math.abs(stops[a] - y) ? j : a), 0);
  $("tour").href = "aha-tour.html#" + i;
}

function interact() {
  nearby?.run();
  dirty = true;
  canvas.focus();
}
action.onclick = interact;
$("reset").onclick = () => reset();
window.onkeydown = (e) => {
  if (e.target === $("day") && e.code.startsWith("Arrow")) return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.code.startsWith("Arrow")) e.preventDefault();
  keys.add(e.code);
  if (!e.repeat && e.code === "KeyE") interact();
  if (e.code === "KeyR") reset();
};
window.onkeyup = (e) => keys.delete(e.code);
window.onblur = () => {
  keys.clear();
  release();
};
canvas.onpointerdown = (e) => {
  canvas.focus();
  pointerX = e.clientX;
  pointerY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (!canvas.hasPointerCapture(e.pointerId)) return;
  yaw -= (e.clientX - pointerX) * 0.0035;
  pitch = clamp(pitch - (e.clientY - pointerY) * 0.0035, -1.48, 1.48);
  pointerX = e.clientX;
  pointerY = e.clientY;
  dirty = true;
};
canvas.onwheel = (e) => {
  camera.fov = clamp(camera.fov + Math.sign(e.deltaY) * 4, 38, 92);
  dirty = true;
};
function release() {
  stickX = stickY = 0;
  pad.firstElementChild.style.transform = "";
}
pad.onpointerdown = (e) => {
  pad.setPointerCapture(e.pointerId);
  pad.onpointermove(e);
};
pad.onpointermove = (e) => {
  if (!pad.hasPointerCapture(e.pointerId)) return;
  const rect = pad.getBoundingClientRect();
  stickX = clamp((e.clientX - rect.left - 52) / 40, -1, 1);
  stickY = clamp((rect.top + 52 - e.clientY) / 40, -1, 1);
  pad.firstElementChild.style.transform = "translate(" + stickX * 30 + "px," + -stickY * 30 + "px)";
};
pad.onlostpointercapture = release;
function resize() {
  camera.aspect = innerWidth / innerHeight;
  renderer.setPixelRatio(
    Math.min(devicePixelRatio, 1.5, Math.sqrt(2304000 / (innerWidth * innerHeight))),
  );
  renderer.setSize(innerWidth, innerHeight, false);
  dirty = true;
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const held = (code) => Number(keys.has(code));
  const turn = held("ArrowLeft") - held("ArrowRight");
  if (turn) {
    yaw += turn * dt * 1.8;
    dirty = true;
  }
  const f = held("KeyW") - held("KeyS") + held("ArrowUp") - held("ArrowDown") + stickY;
  const r = held("KeyD") - held("KeyA") + stickX;
  if (!seated && (f || r)) {
    const speed =
      ((held("ShiftLeft") || held("ShiftRight") ? 4.9 : 2.65) * dt) /
      metresPerUnit /
      Math.max(1, Math.hypot(f, r));
    const a = yaw + 0.07;
    move((r * Math.cos(a) - f * Math.sin(a)) * speed, (f * Math.cos(a) + r * Math.sin(a)) * speed);
  }
  if (dirty || (y > 0 && now - lastDraw >= 40)) {
    lastDraw = now;
    camera.position.set(x + 0.0702 * y, (seated ? 1.15 : 1.64) / metresPerUnit, -y);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    camera.updateProjectionMatrix();
    world.draw(renderer, camera);
    if (dirty) proximity();
    dirty = false;
  }
  requestAnimationFrame(frame);
}

try {
  renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  world = await station(renderer, () => {
    dirty = true;
  });
  const day = $("day");
  day.oninput = () => {
    world.setDay(day.valueAsNumber / 100);
    dirty = true;
  };
  day.oninput();
  reset(location.hash ? clamp(parseInt(location.hash.slice(1)) || 0, 0, 7) : undefined);
  window.onresize = resize;
  resize();
  frame(performance.now());
  message.hidden = true;
} catch (error) {
  console.error(error);
  message.textContent = "No se pudo iniciar el paseo. Abre 360° Cycles o recarga la página.";
}

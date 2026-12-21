// Live progress reader for the AHA-3D Minimum Mode run in WSL.
// Usage: npm run aha:progress            (snapshot)
//        npm run aha:progress -- --watch (refresh every 5 s)
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const room = process.argv.find((a) => a.startsWith("--room="))?.slice(7) || "estacion";
const watch = process.argv.includes("--watch");
const tracePath = `~/aha-3d/runs/${room}/minimum/round0/trace.jsonl`;
const resultPath = `~/aha-3d/runs/${room}/minimum/minimum_result.json`;

async function wsl(command) {
  const { stdout } = await exec("wsl.exe", ["-d", "Ubuntu", "--", "bash", "-lc", command], { maxBuffer: 32 * 1024 * 1024, timeout: 20000 });
  return stdout;
}

async function snapshot() {
  const [raw, result] = await Promise.all([
    wsl(`cat ${tracePath} 2>/dev/null || true`),
    wsl(`cat ${resultPath} 2>/dev/null || true`),
  ]);
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const messages = [];
  const commands = [];
  const tools = [];
  let started = null;
  let completed = 0;
  for (const line of lines) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === "thread.started") started = Date.now();
    if (event.type === "item.completed") {
      completed += 1;
      const item = event.item || {};
      if (item.type === "agent_message" && item.text) messages.push(item.text.replace(/\s+/g, " ").trim());
      if (item.type === "command_execution") {
        const command = (item.command || "").replace(/\s+/g, " ").trim();
        commands.push({ command: command.slice(0, 150), failed: item.exit_code !== 0 && item.exit_code !== undefined });
      }
      if (item.type === "tool_call" && item.tool) tools.push(item.tool);
    }
  }
  console.log(`\n=== AHA-3D · ${room} · Minimum Mode ===`);
  if (result.trim()) {
    try {
      const parsed = JSON.parse(result);
      console.log(`TERMINADO · scene: ${parsed.scene || "(ver minimum_result.json)"}`);
    } catch { console.log("minimum_result.json presente"); }
  } else {
    console.log(`En curso · ${lines.length} eventos · ${completed} pasos completados · última traza: ${new Date().toLocaleTimeString("es-ES")}`);
  }
  const lastMessage = messages[messages.length - 1];
  if (lastMessage) console.log(`\nÚltimo mensaje del agente:\n  ${lastMessage.slice(0, 500)}`);
  console.log("\nÚltimos comandos:");
  for (const c of commands.slice(-4)) console.log(`  ${c.failed ? "✗" : "✓"} ${c.command}`);
  if (tools.length) console.log(`\nLlamadas a herramientas: ${tools.length} (últimas: ${tools.slice(-5).join(", ")})`);
  console.log(`\nVer traza completa: wsl -d Ubuntu -- tail -f ${tracePath}`);
}

if (watch) {
  await snapshot();
  setInterval(() => { snapshot().catch((e) => console.error(e.message)); }, 5000);
} else {
  await snapshot().catch((e) => { console.error("No se pudo leer el progreso:", e.message); process.exitCode = 1; });
}

import "./style.css";
import { OpenWorldEngine, type WorldHudState } from "./game/OpenWorldEngine";
import { worldAudio } from "./game/audio";

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

const app = document.getElementById("app")!;
app.innerHTML = `
  <div class="hud-root">
    <div id="canvas-host" class="canvas-host"></div>

    <div class="top-bar">
      <div class="glass-pill" style="border-radius:999px;padding:8px 14px;display:flex;align-items:center;gap:12px;">
        <div>
          <div style="font-size:12px;font-weight:800;letter-spacing:-0.01em;">Ibrahim Labs Open World</div>
          <div id="quest-line" style="font-size:11px;color:#93c5fd;">Quests: 0 / 6 · Drive to beacons</div>
        </div>
        <div id="speed-pill" style="font-size:15px;font-weight:800;font-variant-numeric:tabular-nums;color:#38bdf8;">0 km/h</div>
      </div>

      <div style="display:flex;gap:8px;">
        <button id="mute-btn" class="glass-pill btn-circle" aria-label="Toggle Sound" title="Toggle Sound">🔊</button>
        <button id="reset-btn" class="glass-pill btn-circle" aria-label="Reset Position" title="Reset Position">↺</button>
        <button id="pause-btn" class="glass-pill btn-circle" aria-label="Pause" title="Pause">⏸</button>
      </div>
    </div>

    <div class="glass-pill minimap-wrap">
      <canvas id="minimap" width="100" height="100" style="width:100%;height:100%;border-radius:14px;"></canvas>
    </div>

    <div id="toast-slot"></div>

    <div class="bottom-controls">
      <div id="joystick" class="glass-pill joystick-base" aria-label="Virtual Steering Joystick">
        <div id="joystick-knob" class="joystick-knob"></div>
      </div>

      <div class="glass-pill" style="padding:6px 12px;border-radius:999px;font-size:11px;color:rgba(255,255,255,0.8);" id="controls-hint">
        WASD / Arrows · Shift Boost · Space Brake
      </div>

      <div class="pedals">
        <button id="brake-btn" class="glass-pill pedal-btn">BRAKE</button>
        <button id="boost-btn" class="glass-pill pedal-btn" style="background:rgba(0,122,255,0.85);">BOOST</button>
      </div>
    </div>
  </div>
`;

const host = document.getElementById("canvas-host")!;
const questLine = document.getElementById("quest-line")!;
const speedPill = document.getElementById("speed-pill")!;
const minimapCanvas = document.getElementById("minimap") as HTMLCanvasElement;
const mctx = minimapCanvas.getContext("2d")!;
const toastSlot = document.getElementById("toast-slot")!;

function showBanner(msg: string) {
  const el = document.createElement("div");
  el.className = "toast-banner";
  el.textContent = msg;
  toastSlot.replaceChildren(el);
  setTimeout(() => {
    if (el.parentNode === toastSlot) toastSlot.removeChild(el);
  }, 2800);
}

const keys = new Set<string>();
const joyInput = { active: false, throttle: 0, steer: 0 };

function drawMinimap(hud: WorldHudState) {
  mctx.clearRect(0, 0, 100, 100);
  mctx.fillStyle = "rgba(15, 23, 42, 0.85)";
  mctx.fillRect(0, 0, 100, 100);

  // Roads
  mctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
  mctx.lineWidth = 4;
  mctx.beginPath();
  mctx.moveTo(50, 0);
  mctx.lineTo(50, 100);
  mctx.moveTo(0, 50);
  mctx.lineTo(100, 50);
  mctx.stroke();

  const scale = 100 / 300;
  for (const b of hud.beacons) {
    if (b.collected) continue;
    const bx = 50 + b.x * scale;
    const bz = 50 + b.z * scale;
    mctx.fillStyle = "#38bdf8";
    mctx.beginPath();
    mctx.arc(bx, bz, 3.2, 0, Math.PI * 2);
    mctx.fill();
  }

  const px = 50 + hud.x * scale;
  const pz = 50 + hud.z * scale;
  mctx.fillStyle = "#ffffff";
  mctx.beginPath();
  mctx.arc(px, pz, 4, 0, Math.PI * 2);
  mctx.fill();
}

const engine = new OpenWorldEngine(
  host,
  (hud) => {
    speedPill.textContent = `${hud.speedKmh} km/h`;
    questLine.textContent = `Quests: ${hud.questsDone} / ${hud.questsTotal} · ${hud.nearestQuest}`;
    drawMinimap(hud);
    worldAudio.updateSpeed(hud.speedKmh / 140, engine.paused);
  },
  (beacon, allDone) => {
    worldAudio.playBeaconChime(allDone);
    showBanner(
      allDone
        ? "All 6 Innovation Beacons Discovered!"
        : `Discovered ${beacon.name} (${beacon.landmark})`,
    );
  },
);

function syncInputs() {
  let throttle = joyInput.active ? joyInput.throttle : 0;
  let steer = joyInput.active ? joyInput.steer : 0;

  if (keys.has("KeyW") || keys.has("ArrowUp")) throttle = 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) throttle = -1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) steer = 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) steer = -1;

  engine.input.throttle = throttle;
  engine.input.steer = steer;
  engine.input.brake = keys.has("Space");
  engine.input.boost = keys.has("ShiftLeft") || keys.has("ShiftRight");
}

window.addEventListener("keydown", (e) => {
  worldAudio.unlock();
  keys.add(e.code);
  if (e.code === "KeyR") engine.resetPosition();
  syncInputs();
});
window.addEventListener("keyup", (e) => {
  keys.delete(e.code);
  syncInputs();
});

// Mobile Virtual Joystick
const joystick = document.getElementById("joystick")!;
const knob = document.getElementById("joystick-knob")!;

function updateJoystick(clientX: number, clientY: number) {
  const rect = joystick.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = 38;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) {
    dx = (dx / dist) * maxR;
    dy = (dy / dist) * maxR;
  }
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  joyInput.active = true;
  joyInput.steer = -dx / maxR;
  joyInput.throttle = -dy / maxR;
  syncInputs();
}

joystick.addEventListener("pointerdown", (e) => {
  worldAudio.unlock();
  joystick.setPointerCapture(e.pointerId);
  updateJoystick(e.clientX, e.clientY);
});
joystick.addEventListener("pointermove", (e) => {
  if (!joyInput.active) return;
  updateJoystick(e.clientX, e.clientY);
});
joystick.addEventListener("pointerup", () => {
  joyInput.active = false;
  joyInput.throttle = 0;
  joyInput.steer = 0;
  knob.style.transform = "translate(0px, 0px)";
  syncInputs();
});

const brakeBtn = document.getElementById("brake-btn")!;
brakeBtn.addEventListener("pointerdown", () => {
  keys.add("Space");
  syncInputs();
});
brakeBtn.addEventListener("pointerup", () => {
  keys.delete("Space");
  syncInputs();
});

const boostBtn = document.getElementById("boost-btn")!;
boostBtn.addEventListener("pointerdown", () => {
  worldAudio.unlock();
  keys.add("ShiftLeft");
  engine.input.throttle = Math.max(engine.input.throttle, 1);
  syncInputs();
});
boostBtn.addEventListener("pointerup", () => {
  keys.delete("ShiftLeft");
  syncInputs();
});

document.getElementById("mute-btn")!.addEventListener("click", (e) => {
  const muted = worldAudio.toggleMute();
  (e.currentTarget as HTMLButtonElement).textContent = muted ? "🔇" : "🔊";
});
document.getElementById("reset-btn")!.addEventListener("click", () => {
  engine.resetPosition();
  showBanner("Rover Reset to Campus Plaza");
});
document.getElementById("pause-btn")!.addEventListener("click", (e) => {
  engine.paused = !engine.paused;
  (e.currentTarget as HTMLButtonElement).textContent = engine.paused ? "▶" : "⏸";
});

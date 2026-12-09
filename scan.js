// 자비스 홀로데스크 — 2단계-가: 스캔 (찰칵 → 레이저 → 손은 빼고 물건만 오려 내기)
// 사진은 이 기기(브라우저) 안에서만 처리해요. 저장하지 않고, 밖으로 보내지도 않아요.
// (인터넷으로는 AI 모델 파일만 내려받아요.)

const MP_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
const SEG_MODEL = "https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite";
const SHOT = 640;                 // 찍은 사진의 한 변(픽셀)
const MIN_ANIM_MS = 2600;         // 레이저가 훑는 최소 시간

const FACE_MSG = "얼굴이 보여서 멈췄어요. 사진은 바로 지웠어요. 얼굴이 네모 밖에 오게 하고 다시 해 주세요.";

const STYLE = `
#btnOff { z-index: 2000; }
#btnScan { position: absolute; top: 16px; right: 118px; cursor: pointer; z-index: 2000; color: #bffcff;
  background: rgba(0, 30, 40, .55); border: 1px solid rgba(120, 250, 255, .6); padding: 8px 16px; font-family: inherit; }
#btnScan:hover { background: rgba(0, 220, 255, .3); }
.scan { position: absolute; inset: 0; z-index: 1000; pointer-events: none; color: #d9fdff; }
.scan[hidden] { display: none; }
.scan-flash { position: absolute; inset: 0; background: #eaffff; opacity: 0; }
.scan-flash.go { animation: scanFlash .45s ease-out; }
@keyframes scanFlash { from { opacity: .85; } to { opacity: 0; } }
.scan-box { position: absolute; left: 50%; top: 50%; width: min(56vmin, 520px); aspect-ratio: 1;
  transform: translate(-50%, -50%); border: 1px solid rgba(140, 252, 255, .45);
  box-shadow: 0 0 30px rgba(0, 240, 255, .22), inset 0 0 40px rgba(0, 240, 255, .08); }
.scan-box[hidden] { display: none; }
.scan-clip { position: absolute; inset: 0; overflow: hidden; }
.scan-still { position: absolute; inset: 0; width: 100%; height: 100%; display: none;
  filter: grayscale(1) sepia(1) hue-rotate(140deg) saturate(3) brightness(.85); }
.scan-laser { position: absolute; left: 0; right: 0; top: 0; height: 3px; opacity: 0;
  background: linear-gradient(90deg, transparent, #c9ffff, transparent);
  box-shadow: 0 0 18px 6px rgba(0, 240, 255, .7); }
.scan-box.sweeping .scan-laser { opacity: 1; animation: scanSweep 1.1s ease-in-out infinite alternate; }
@keyframes scanSweep { from { top: 0; } to { top: calc(100% - 3px); } }
.scan-count { position: absolute; inset: 0; display: grid; place-items: center; font-size: min(22vmin, 160px);
  font-weight: 200; color: #eaffff; text-shadow: 0 0 24px rgba(0, 240, 255, .9); }
.scan-label { position: absolute; left: 0; top: -24px; font-size: 12px; letter-spacing: 5px; color: #6fe3ee; }
.scan-pill { position: absolute; left: 50%; top: calc(50% + min(56vmin, 520px) / 2 + 22px); transform: translateX(-50%);
  max-width: 90vw; text-align: center; font-size: 16px; color: #bffcff; padding: 8px 16px;
  background: rgba(0, 20, 30, .6); border: 1px solid rgba(120, 250, 255, .3); }
.scan-pill[hidden] { display: none; }
.scan-panel { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); pointer-events: auto; width: min(86vw, 460px); }
.scan-panel[hidden] { display: none; }
.scan-panel .glass { text-align: center; }
.scan-view { display: block; margin: 8px auto 4px; max-width: min(60vmin, 420px); max-height: min(44vmin, 340px);
  filter: drop-shadow(0 0 8px #00f0ff) drop-shadow(0 0 2px #fff); }
.scan-info { margin: 8px 0 12px; font-size: 15px; color: #bffcff; line-height: 1.5; }
.scan-bar { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
.scan-btn { cursor: pointer; color: #bffcff; background: rgba(0, 220, 255, .10); font-family: inherit; font-size: 15px;
  border: 1px solid rgba(120, 250, 255, .6); padding: 8px 18px; }
.scan-btn:hover { background: rgba(0, 220, 255, .28); }
.scan-btn[disabled] { opacity: .45; cursor: default; }
`;

/* ------------------------------------------------------------------ */
/* AI 모델 (손 모양 지우기 + 물건 오려 내기 + 얼굴 확인)                 */
/* ------------------------------------------------------------------ */
async function loadMediaPipeModels() {
  const mp = await import(`${MP_URL}/vision_bundle.mjs`);
  const fileset = await mp.FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
  const seg = await mp.InteractiveSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: SEG_MODEL },
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
  let face = null;
  try {
    face = await mp.FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: FACE_MODEL },
      runningMode: "IMAGE",
      minDetectionConfidence: 0.5,
    });
  } catch (e) {
    console.warn("얼굴 확인 모델을 못 불러왔어요", e);
  }
  return {
    // 얼굴이 있으면 true, 없으면 false, 확인 못 했으면 null
    hasFace(canvas) {
      if (!face) return null;
      const r = face.detect(canvas);
      return !!(r && r.detections && r.detections.length);
    },
    // keypoint(0~1)가 가리키는 물건의 마스크를 돌려줘요
    segment(canvas, kp) {
      let out = null;
      const grab = (res) => {
        const m = res && res.confidenceMasks && res.confidenceMasks[0];
        if (m) out = { data: Float32Array.from(m.getAsFloat32Array()), w: m.width, h: m.height };
      };
      const ret = seg.segment(canvas, { keypoint: { x: kp.x, y: kp.y } }, grab);
      if (!out && ret) grab(ret);
      return out;
    },
  };
}

/* ------------------------------------------------------------------ */
/* 그림 처리 도우미                                                     */
/* ------------------------------------------------------------------ */
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const PALM = [0, 1, 5, 9, 13, 17];

// 손이 있는 자리를 1로 표시한 지도 (손가락은 조금 두껍게)
function buildHandMask(hands, map, size) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#000";
  g.fillRect(0, 0, size, size);
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const lm of hands) {
    const p = lm.map(map);
    const hs = Math.hypot(p[0].x - p[9].x, p[0].y - p[9].y) || 1;   // 손목 ~ 가운뎃손가락 뿌리
    g.lineWidth = hs * 0.42;
    g.beginPath();
    PALM.forEach((i, k) => (k ? g.lineTo(p[i].x, p[i].y) : g.moveTo(p[i].x, p[i].y)));
    g.closePath();
    g.fill();
    g.stroke();
    for (const f of FINGERS) {
      g.beginPath();
      f.forEach((i, k) => (k ? g.lineTo(p[i].x, p[i].y) : g.moveTo(p[i].x, p[i].y)));
      g.stroke();
    }
  }
  const d = g.getImageData(0, 0, size, size).data;
  const m = new Uint8Array(size * size);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4] > 128 ? 1 : 0;
  c.width = c.height = 0;
  return m;
}

// 가운데에서 가까운, 손이 아닌 곳을 물건을 가리키는 점으로 고른다
function pickKeypoint(handMask, size) {
  for (const r of [0, 0.06, 0.12, 0.18, 0.24, 0.3]) {
    const steps = r === 0 ? 1 : 12;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const x = 0.5 + r * Math.cos(a);
      const y = 0.5 + r * Math.sin(a);
      if (!handMask[((y * size) | 0) * size + ((x * size) | 0)]) return { x, y };
    }
  }
  return { x: 0.5, y: 0.5 };
}

// 가장 큰 덩어리(와 그 20% 이상 되는 덩어리)만 남기고 잔 얼룩을 지운다
function keepMainParts(mask, size) {
  const N = size * size;
  const label = new Int32Array(N);
  const stack = new Int32Array(N);
  const sizes = [0];
  let n = 0;
  for (let s = 0; s < N; s++) {
    if (!mask[s] || label[s]) continue;
    n++;
    let top = 0, area = 0;
    stack[top++] = s;
    label[s] = n;
    while (top) {
      const i = stack[--top];
      area++;
      const x = i % size;
      const y = (i - x) / size;
      let j;
      if (x > 0) { j = i - 1; if (mask[j] && !label[j]) { label[j] = n; stack[top++] = j; } }
      if (x < size - 1) { j = i + 1; if (mask[j] && !label[j]) { label[j] = n; stack[top++] = j; } }
      if (y > 0) { j = i - size; if (mask[j] && !label[j]) { label[j] = n; stack[top++] = j; } }
      if (y < size - 1) { j = i + size; if (mask[j] && !label[j]) { label[j] = n; stack[top++] = j; } }
    }
    sizes[n] = area;
  }
  let max = 0;
  for (let k = 1; k <= n; k++) max = Math.max(max, sizes[k]);
  const keep = new Uint8Array(n + 1);
  for (let k = 1; k <= n; k++) keep[k] = sizes[k] >= max * 0.2 ? 1 : 0;
  const out = new Uint8Array(N);
  let total = 0;
  for (let i = 0; i < N; i++) {
    if (label[i] && keep[label[i]]) { out[i] = 1; total++; }
  }
  return { out, total };
}

function shutterSound() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    const len = Math.floor(ac.sampleRate * 0.09);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const gain = ac.createGain();
    gain.gain.value = 0.5;
    src.connect(gain);
    gain.connect(ac.destination);
    src.start();
    setTimeout(() => ac.close().catch(() => {}), 500);
  } catch { /* 소리가 안 나도 괜찮아요 */ }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* 스캐너                                                               */
/* ------------------------------------------------------------------ */
export function createScanner({ cam, desk, deps = {}, countdownSec = 3 }) {
  if (!document.getElementById("scanStyle")) {
    const st = document.createElement("style");
    st.id = "scanStyle";
    st.textContent = STYLE;
    document.head.appendChild(st);
  }

  const root = document.createElement("div");
  root.className = "scan";
  root.hidden = true;
  root.innerHTML = `
    <div class="scan-flash"></div>
    <div class="scan-box">
      <div class="scan-clip"><canvas class="scan-still"></canvas><div class="scan-laser"></div></div>
      <i class="c c1"></i><i class="c c2"></i><i class="c c3"></i><i class="c c4"></i>
      <div class="scan-label">SCAN</div>
      <div class="scan-count"></div>
    </div>
    <div class="scan-pill" hidden></div>
    <div class="scan-panel" hidden>
      <div class="glass">
        <i class="c c1"></i><i class="c c2"></i><i class="c c3"></i><i class="c c4"></i>
        <h3 class="scan-title">SCAN RESULT</h3>
        <canvas class="scan-view"></canvas>
        <div class="scan-info"></div>
        <div class="scan-bar">
          <button class="scan-btn" data-act="again">다시 스캔</button>
          <button class="scan-btn" data-act="to3d" disabled>3D로 만들기 (다음 단계)</button>
          <button class="scan-btn" data-act="close">닫기</button>
        </div>
      </div>
    </div>`;
  desk.appendChild(root);

  const btn = document.createElement("button");
  btn.id = "btnScan";
  btn.textContent = "스캔";
  desk.appendChild(btn);

  const q = (s) => root.querySelector(s);
  const flash = q(".scan-flash"), box = q(".scan-box"), still = q(".scan-still");
  const count = q(".scan-count"), pill = q(".scan-pill"), panel = q(".scan-panel");
  const glass = panel.querySelector(".glass"), title = q(".scan-title");
  const view = q(".scan-view"), info = q(".scan-info");

  let state = "idle";            // idle | countdown | waitFrame | processing | done
  let runId = 0;
  let pendingShot = null;
  let lastCutout = null;         // 오려 낸 물건 그림 (이 기기 메모리에만 있어요)
  let modelsP = null;

  function getModels() {
    if (!modelsP) {
      modelsP = (deps.loadModels || loadMediaPipeModels)().catch((e) => { modelsP = null; throw e; });
    }
    return modelsP;
  }

  function say(text) {
    pill.hidden = !text;
    pill.textContent = text || "";
  }

  function clearCanvas(c) {
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    c.width = c.height = 0;
  }

  function showPanel({ heading, canvas, text, canGo3d }) {
    box.hidden = true;
    say("");
    title.textContent = heading;
    if (canvas) {
      view.width = canvas.width;
      view.height = canvas.height;
      view.getContext("2d").drawImage(canvas, 0, 0);
      view.style.display = "block";
    } else {
      view.style.display = "none";
    }
    info.textContent = text;
    q('[data-act="to3d"]').style.display = canGo3d ? "" : "none";
    panel.hidden = false;
    glass.classList.remove("fly");
    void glass.offsetWidth;
    glass.classList.add("fly");
  }

  // 지금 카메라 화면에서 스캔 네모 안쪽을 잘라 낸다 (거울 화면과 같은 방향)
  function capture() {
    const vw = cam.videoWidth, vh = cam.videoHeight;
    if (!vw || !vh) throw new Error("카메라 화면을 읽지 못했어요.");
    const dr = desk.getBoundingClientRect();
    const W = dr.width, H = dr.height;
    const sc = Math.max(W / vw, H / vh);
    const offX = (vw * sc - W) / 2, offY = (vh * sc - H) / 2;
    const br = box.getBoundingClientRect();
    const bl = br.left - dr.left, bt = br.top - dr.top, bs = br.width;
    const vx0 = (W - (bl + bs) + offX) / sc, vx1 = (W - bl + offX) / sc;
    const vy0 = (bt + offY) / sc, vy1 = (bt + bs + offY) / sc;
    const cw = vx1 - vx0, ch = vy1 - vy0;
    const c = document.createElement("canvas");
    c.width = c.height = SHOT;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.save();
    g.translate(SHOT, 0);
    g.scale(-1, 1);
    g.drawImage(cam, vx0, vy0, cw, ch, 0, 0, SHOT, SHOT);
    g.restore();
    const map = (p) => ({ x: ((vx1 - p.x * vw) / cw) * SHOT, y: ((p.y * vh - vy0) / ch) * SHOT });
    return { canvas: c, map };
  }

  async function cutOut(shot, hands) {
    const models = await getModels();
    const face = models.hasFace ? models.hasFace(shot.canvas) : null;   // true / false / null(확인 못 함)
    if (face === true) return { error: FACE_MSG };
    const faceChecked = face !== null;
    const size = SHOT;
    const handMask = buildHandMask(hands, shot.map, size);
    const kp = pickKeypoint(handMask, size);
    const seg = models.segment(shot.canvas, kp);
    if (!seg) return { error: "물건을 찾지 못했어요. 네모 가운데에 물건을 들고 다시 해 주세요." };

    const N = size * size;
    const bin = new Uint8Array(N);
    let on = 0;
    for (let y = 0; y < size; y++) {
      const sy = Math.min(seg.h - 1, ((y * seg.h) / size) | 0);
      for (let x = 0; x < size; x++) {
        const sx = Math.min(seg.w - 1, ((x * seg.w) / size) | 0);
        if (seg.data[sy * seg.w + sx] > 0.5) { bin[y * size + x] = 1; on++; }
      }
    }
    if (on > N * 0.75) {                       // 거의 전부가 켜졌으면 반대로 읽은 것
      for (let i = 0; i < N; i++) bin[i] = bin[i] ? 0 : 1;
    }
    for (let i = 0; i < N; i++) if (handMask[i]) bin[i] = 0;   // 손은 뺀다
    const { out, total } = keepMainParts(bin, size);
    if (total < N * 0.015) return { error: "물건이 잘 안 보여요. 물건을 네모 안에 크게 들고 다시 해 주세요." };

    const g = shot.canvas.getContext("2d", { willReadFrequently: true });
    const img = g.getImageData(0, 0, size, size);
    let x0 = size, y0 = size, x1 = -1, y1 = -1;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        if (out[i]) {
          img.data[i * 4 + 3] = 255;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        } else {
          img.data[i * 4 + 3] = 0;
        }
      }
    }
    const full = document.createElement("canvas");
    full.width = full.height = size;
    full.getContext("2d").putImageData(img, 0, 0);
    const m = 8;
    x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m);
    x1 = Math.min(size - 1, x1 + m); y1 = Math.min(size - 1, y1 + m);
    const cut = document.createElement("canvas");
    cut.width = x1 - x0 + 1;
    cut.height = y1 - y0 + 1;
    cut.getContext("2d").drawImage(full, x0, y0, cut.width, cut.height, 0, 0, cut.width, cut.height);
    full.width = full.height = 0;
    return { cutout: cut, faceChecked };
  }

  async function run(id) {
    getModels().catch(() => {});               // 카운트다운 동안 미리 준비
    state = "countdown";
    say("물건을 네모 안에 들고 계세요. 얼굴은 네모 밖으로!");
    for (let n = countdownSec; n >= 1; n--) {
      count.textContent = String(n);
      await sleep(1000);
      if (id !== runId) return;
    }
    count.textContent = "";
    state = "waitFrame";

    let taken;
    try {
      taken = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (pendingShot) { pendingShot = null; reject(new Error("카메라 화면을 읽지 못했어요. 다시 해 주세요.")); }
        }, 2000);
        pendingShot = (lms) => {
          clearTimeout(timer);
          try { resolve({ shot: capture(), lms }); } catch (e) { reject(e); }
        };
      });
    } catch (e) {
      if (id !== runId) return;
      state = "done";
      showPanel({ heading: "SCAN", text: e.message, canGo3d: false });
      return;
    }
    if (id !== runId) return;

    flash.classList.remove("go");
    void flash.offsetWidth;
    flash.classList.add("go");
    shutterSound();

    state = "processing";
    still.width = still.height = SHOT;
    still.getContext("2d").drawImage(taken.shot.canvas, 0, 0);
    still.style.display = "block";
    box.classList.add("sweeping");
    say("물건을 오려 내는 중… (처음에는 모델을 내려받아서 오래 걸려요)");

    const minAnim = sleep(MIN_ANIM_MS);
    let outcome;
    try {
      outcome = await cutOut(taken.shot, taken.lms);
    } catch (e) {
      console.error(e);
      outcome = { error: "AI 모델을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요." };
    }
    await minAnim;
    taken.shot.canvas.width = taken.shot.canvas.height = 0;   // 찍은 원본 사진은 바로 지운다
    if (id !== runId) return;

    box.classList.remove("sweeping");
    clearCanvas(still);
    still.style.display = "none";
    state = "done";
    if (outcome.error) {
      lastCutout = null;
      showPanel({ heading: "SCAN", text: outcome.error, canGo3d: false });
    } else {
      lastCutout = outcome.cutout;
      showPanel({
        heading: "SCAN RESULT",
        canvas: outcome.cutout,
        text: outcome.faceChecked
          ? "물건만 오려 냈어요. 이 그림은 아직 어디로도 보내지 않았어요."
          : "물건만 오려 냈어요. (얼굴 확인은 못 했어요) 이 그림은 아직 어디로도 보내지 않았어요.",
        canGo3d: true,
      });
    }
  }

  function start() {
    if (state === "countdown" || state === "waitFrame" || state === "processing") return false;
    if (!cam.videoWidth) return false;
    runId++;
    pendingShot = null;
    lastCutout = null;
    panel.hidden = true;
    box.hidden = false;
    box.classList.remove("sweeping");
    count.textContent = "";
    root.hidden = false;
    run(runId);
    return true;
  }

  function hide() {
    root.hidden = true;
    box.classList.remove("sweeping");
    count.textContent = "";
    panel.hidden = true;
    say("");
  }

  // 닫기: 화면만 닫는다 (오려 낸 물건 그림은 다음 단계를 위해 잠시 남겨 둔다)
  function close() {
    runId++;
    state = "idle";
    pendingShot = null;
    hide();
  }

  // 취소/끄기: 모든 것을 지운다
  function cancel() {
    close();
    lastCutout = null;
    clearCanvas(still);
    clearCanvas(view);
  }

  // 홀로데스크가 프레임마다 불러 줘요 (손 위치와 같은 화면에서 찍기 위해)
  function onFrame(lms) {
    if (pendingShot) {
      const f = pendingShot;
      pendingShot = null;
      f(lms || []);
    }
  }

  btn.addEventListener("click", start);
  panel.addEventListener("click", (e) => {
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === "again") { state = "idle"; start(); }
    else if (act === "close") close();
  });

  return { start, close, cancel, onFrame, getCutout: () => lastCutout, isBusy: () => state !== "idle" && state !== "done" };
}

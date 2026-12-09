// 자비스 홀로데스크 — 1단계: 웹캠 거울 화면 + 손 추적 + 홀로그램 칸
// 영상은 이 컴퓨터 안(브라우저)에서만 처리돼요. 녹화하지 않고, 밖으로 보내지 않아요.
import { CONFIG } from "./config.js";
import { createScanner } from "./scan.js";

const MP_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const $ = (id) => document.getElementById(id);
const home = $("home"), desk = $("desk"), cam = $("cam"), fx = $("fx");
const panelsEl = $("panels"), statusEl = $("status"), heardEl = $("heard");
const homeStatus = $("homeStatus"), micStatus = $("micStatus");
const ctx = fx.getContext("2d");
const scanner = createScanner({ cam, desk });   // 2단계: 스캔

let landmarker = null, loadingLm = null;
let stream = null, running = false, starting = false, rafId = 0, lastVideoTime = -1;
let W = window.innerWidth, H = window.innerHeight;
let clockTimer = 0, zCounter = 10;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/* ------------------------------------------------------------------ */
/* 손 추적 모델 불러오기 (모델 파일만 내려받아요. 영상은 나가지 않아요)  */
/* ------------------------------------------------------------------ */
async function loadLandmarker() {
  if (landmarker) return landmarker;
  if (!loadingLm) {
    loadingLm = (async () => {
      const mp = await import(`${MP_URL}/vision_bundle.mjs`);
      const fileset = await mp.FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
      const make = (delegate) => mp.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: "VIDEO",
        numHands: 2,
      });
      try { return await make("GPU"); } catch { return await make("CPU"); }
    })();
  }
  try {
    landmarker = await loadingLm;
  } catch (e) {
    loadingLm = null;
    throw e;
  }
  return landmarker;
}

/* ------------------------------------------------------------------ */
/* 홀로그램 칸 (시계 · 날씨 · 오늘 일정)                                */
/* ------------------------------------------------------------------ */
const PANELS = [
  { id: "clock",    title: "CLOCK",   fx: 0.20, fy: 0.28, s: 1 },
  { id: "weather",  title: "WEATHER", fx: 0.50, fy: 0.22, s: 1 },
  { id: "schedule", title: "TODAY",   fx: 0.80, fy: 0.28, s: 1 },
];
let panelsBuilt = false;

function buildPanels() {
  if (panelsBuilt) return;
  for (const p of PANELS) {
    const el = document.createElement("div");
    el.className = "panel";
    el.innerHTML =
      `<div class="glass"><i class="c c1"></i><i class="c c2"></i><i class="c c3"></i><i class="c c4"></i>` +
      `<h3>${p.title}</h3><div class="body"></div></div>`;
    panelsEl.appendChild(el);
    p.el = el;
    p.glass = el.firstChild;
    p.body = el.querySelector(".body");
    p.z = ++zCounter;
  }
  panelsBuilt = true;
}

function applyPanel(p) {
  p.el.style.left = p.fx * 100 + "%";
  p.el.style.top = p.fy * 100 + "%";
  p.el.style.zIndex = p.z;
  p.el.style.transform = `translate(-50%, -50%) scale(${p.s})`;
}

function showPanels() {
  buildPanels();
  PANELS.forEach((p, i) => {
    applyPanel(p);
    p.glass.classList.remove("fly");
    void p.glass.offsetWidth;                       // 애니메이션 다시 시작
    p.glass.style.setProperty("--d", `${0.3 + i * 0.45}s`);
    p.glass.classList.add("fly");
  });
  tickClock();
  clockTimer = setInterval(tickClock, 1000);
  loadWeather();
  loadSchedule();
}

function tickClock() {
  const p = PANELS[0];
  if (!p.body) return;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const t = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const d = now.toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "long" });
  p.body.innerHTML = `<div class="big mono">${t}</div><div class="sub">${d}</div>`;
}

function weatherText(code) {
  if (code === 0) return "맑음";
  if (code <= 2) return "구름 조금";
  if (code === 3) return "흐림";
  if (code === 45 || code === 48) return "안개";
  if (code >= 51 && code <= 57) return "이슬비";
  if (code >= 61 && code <= 67) return "비";
  if (code >= 71 && code <= 77) return "눈";
  if (code >= 80 && code <= 82) return "소나기";
  if (code === 85 || code === 86) return "눈 소나기";
  if (code >= 95) return "뇌우";
  return "날씨 정보";
}

async function loadWeather() {
  const p = PANELS[1];
  p.body.innerHTML = `<div class="sub">불러오는 중…</div>`;
  try {
    const { latitude, longitude, name } = CONFIG.weather;
    // 도시 좌표만 날씨 서비스(Open-Meteo)에 보내요. 카메라 영상은 보내지 않아요.
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code&timezone=auto`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status);
    const c = (await r.json()).current;
    p.body.innerHTML = `<div class="big">${Math.round(c.temperature_2m)}°C</div><div class="sub">${name} · ${weatherText(c.weather_code)}</div>`;
  } catch {
    p.body.innerHTML = `<div class="sub">날씨를 못 가져왔어요</div>`;
  }
}

async function loadSchedule() {
  const p = PANELS[2];
  p.body.innerHTML = `<div class="sub">불러오는 중…</div>`;
  try {
    const r = await fetch("schedule.json?t=" + Date.now());
    if (!r.ok) throw new Error(r.status);
    const today = new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD (이 컴퓨터 시간 기준)
    const list = ((await r.json()).events || []).filter((e) => e.date === today);
    const items = list.slice(0, 3).map((e) => `<li>${e.time || ""} ${e.title || ""}</li>`).join("");
    p.body.innerHTML = `<div class="big">${list.length}<span style="font-size:18px"> 개</span></div><div class="sub">오늘 일정</div><ul class="list">${items}</ul>`;
  } catch {
    p.body.innerHTML = `<div class="sub">일정 파일을 못 읽었어요</div>`;
  }
}

/* ------------------------------------------------------------------ */
/* 손 → 화면 좌표, 집기(핀치) 판정                                      */
/* ------------------------------------------------------------------ */
function toScreen(lm) {
  const vw = cam.videoWidth, vh = cam.videoHeight;
  const sc = Math.max(W / vw, H / vh);               // object-fit: cover 와 같은 계산
  const offX = (vw * sc - W) / 2, offY = (vh * sc - H) / 2;
  return { x: W - (lm.x * vw * sc - offX), y: lm.y * vh * sc - offY }; // 좌우 뒤집힘
}

function handInfo(lms) {
  const p = lms.map(toScreen);
  const size = dist(p[0], p[9]) || 1;                // 손목 ~ 가운뎃손가락 뿌리
  return {
    tip: p[8], thumb: p[4],
    pinchPt: { x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 },
    ratio: dist(p[4], p[8]) / size,
  };
}

const newSlot = () => ({ pinching: false, grab: null, pt: null, h: null });
const st = { Left: newSlot(), Right: newSlot() };
let two = null;

function releaseSlot(s) { s.pinching = false; s.grab = null; s.pt = null; s.h = null; }

function pickPanel(pt) {
  let best = null;
  for (const p of PANELS) {
    const r = p.el.getBoundingClientRect();
    const m = 24;
    if (pt.x > r.left - m && pt.x < r.right + m && pt.y > r.top - m && pt.y < r.bottom + m) {
      if (!best || p.z > best.z) best = p;
    }
  }
  if (!best) return null;
  best.z = ++zCounter;
  applyPanel(best);
  return { panel: best, dx: best.fx * W - pt.x, dy: best.fy * H - pt.y };
}

function updateMotion() {
  const L = st.Left, R = st.Right;
  const both = L.pinching && R.pinching && (L.grab || R.grab);
  if (both) {                                        // 두 손으로 잡고 벌리면 크게
    const panel = (L.grab || R.grab).panel;
    const d = dist(L.pt, R.pt);
    const mid = { x: (L.pt.x + R.pt.x) / 2, y: (L.pt.y + R.pt.y) / 2 };
    if (!two || two.panel !== panel) {
      two = { panel, d0: Math.max(d, 1), s0: panel.s, ox: panel.fx * W - mid.x, oy: panel.fy * H - mid.y };
    }
    panel.s = clamp(two.s0 * d / two.d0, 0.5, 3);
    panel.fx = clamp((mid.x + two.ox) / W, 0.02, 0.98);
    panel.fy = clamp((mid.y + two.oy) / H, 0.02, 0.98);
    applyPanel(panel);
    return;
  }
  if (two) {                                         // 한 손을 놓으면 남은 손으로 이어서 옮기기
    for (const s of [L, R]) {
      if (s.pinching && s.pt) s.grab = { panel: two.panel, dx: two.panel.fx * W - s.pt.x, dy: two.panel.fy * H - s.pt.y };
    }
    two = null;
  }
  for (const s of [L, R]) {                          // 한 손으로 잡고 옮기기
    if (s.pinching && s.grab) {
      const p = s.grab.panel;
      p.fx = clamp((s.pt.x + s.grab.dx) / W, 0.02, 0.98);
      p.fy = clamp((s.pt.y + s.grab.dy) / H, 0.02, 0.98);
      applyPanel(p);
    }
  }
}

/* ------------------------------------------------------------------ */
/* 그리기: 검지 끝 빛 고리                                              */
/* ------------------------------------------------------------------ */
function drawHand(h, s) {
  const t = performance.now();
  const { x, y } = h.tip;
  ctx.save();
  ctx.shadowColor = "#00f0ff";
  ctx.shadowBlur = 20;
  ctx.strokeStyle = "rgba(140, 252, 255, .95)";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, s.pinching ? 10 : 18, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.7;
  ctx.setLineDash([6, 10]);
  ctx.lineDashOffset = -t / 40;
  ctx.beginPath(); ctx.arc(x, y, s.pinching ? 20 : 32, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  if (s.pinching) {                                  // 붙였을 때: 두 손가락 잇는 선 + 중심점
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(h.thumb.x, h.thumb.y); ctx.lineTo(x, y); ctx.stroke();
    ctx.fillStyle = "#e8ffff";
    ctx.beginPath(); ctx.arc(h.pinchPt.x, h.pinchPt.y, 5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* 매 프레임 처리                                                       */
/* ------------------------------------------------------------------ */
function onResults(res) {
  const lms = res.landmarks || [];
  scanner.onFrame(lms);
  const hd = res.handedness || res.handednesses || [];
  const hands = lms.map((l, i) => {
    const h = handInfo(l);
    h.key = hd[i]?.[0]?.categoryName || "Left";
    return h;
  });
  if (hands.length === 2 && hands[0].key === hands[1].key) hands[1].key = hands[0].key === "Left" ? "Right" : "Left";

  ctx.clearRect(0, 0, W, H);
  const seen = {};
  for (const h of hands) {
    const s = st[h.key];
    seen[h.key] = true;
    s.h = h;
    s.pt = s.pt
      ? { x: s.pt.x + (h.pinchPt.x - s.pt.x) * 0.55, y: s.pt.y + (h.pinchPt.y - s.pt.y) * 0.55 }
      : { ...h.pinchPt };
    if (!s.pinching && h.ratio < CONFIG.pinchOn) {
      s.pinching = true;
      s.grab = pickPanel(s.pt);
    } else if (s.pinching && h.ratio > CONFIG.pinchOff) {
      s.pinching = false;
      s.grab = null;
    }
  }
  for (const k of ["Left", "Right"]) if (!seen[k]) releaseSlot(st[k]);

  for (const p of PANELS) {                          // 손가락이 닿은 칸 / 잡힌 칸 강조
    const r = p.el.getBoundingClientRect();
    const hover = hands.some((h) => h.tip.x > r.left && h.tip.x < r.right && h.tip.y > r.top && h.tip.y < r.bottom);
    const held = [st.Left, st.Right].some((s) => s.pinching && s.grab && s.grab.panel === p);
    p.el.classList.toggle("hover", hover && !held);
    p.el.classList.toggle("held", held);
  }

  updateMotion();
  for (const h of hands) drawHand(h, st[h.key]);

  const msg = hands.length ? `손 ${hands.length}개 인식 중` : "손을 카메라에 보여 주세요";
  if (statusEl.textContent !== msg) statusEl.textContent = msg;
}

function loop() {
  if (!running) return;
  rafId = requestAnimationFrame(loop);
  if (cam.readyState < 2 || cam.currentTime === lastVideoTime) return;
  lastVideoTime = cam.currentTime;
  try {
    onResults(landmarker.detectForVideo(cam, performance.now()));
  } catch (e) {
    console.error(e);
  }
}

function resize() {
  const dpr = window.devicePixelRatio || 1;
  W = window.innerWidth; H = window.innerHeight;
  fx.width = W * dpr; fx.height = H * dpr;
  fx.style.width = W + "px"; fx.style.height = H + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);

/* ------------------------------------------------------------------ */
/* 켜기 / 끄기  (카메라는 켜져 있는 동안에만 사용)                       */
/* ------------------------------------------------------------------ */
function stopCamera() {
  if (stream) stream.getTracks().forEach((t) => t.stop());   // 카메라 불이 꺼져요
  stream = null;
  cam.srcObject = null;
}

async function turnOn() {
  if (running || starting) return;
  starting = true;
  homeStatus.textContent = "손 추적 준비 중… (처음에는 몇 초 걸려요)";
  try {
    await loadLandmarker();                          // 카메라를 켜기 전에 모델부터 준비
    homeStatus.textContent = "카메라를 켜는 중…";
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
      audio: false,
    });
    cam.srcObject = stream;
    await cam.play();
    home.hidden = true;
    desk.hidden = false;
    resize();
    showPanels();
    running = true;
    lastVideoTime = -1;
    loop();
    document.documentElement.requestFullscreen?.().catch(() => {});  // 음성으로 켠 경우 브라우저가 막을 수 있어요
  } catch (e) {
    stopCamera();
    const name = e && e.name;
    if (name === "NotAllowedError") homeStatus.textContent = "카메라 사용을 허용해 주세요. (주소창 옆 카메라 아이콘)";
    else if (name === "NotFoundError") homeStatus.textContent = "카메라를 찾지 못했어요. 웹캠이 연결돼 있는지 확인해 주세요.";
    else homeStatus.textContent = "켜지 못했어요. 인터넷 연결(처음 한 번 필요)과 카메라를 확인해 주세요.";
    console.error(e);
  }
  starting = false;
}

function turnOff() {
  if (!running && !starting) return;
  running = false;
  cancelAnimationFrame(rafId);
  clearInterval(clockTimer);
  scanner.cancel();
  stopCamera();
  releaseSlot(st.Left); releaseSlot(st.Right); two = null;
  ctx.clearRect(0, 0, W, H);
  desk.hidden = true;
  home.hidden = false;
  homeStatus.textContent = "홀로데스크가 꺼졌어요. 카메라도 꺼졌어요.";
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

$("btnOn").addEventListener("click", turnOn);
$("btnOff").addEventListener("click", turnOff);
window.addEventListener("keydown", (e) => { if (e.key === "Escape") turnOff(); });
window.addEventListener("pagehide", stopCamera);

/* ------------------------------------------------------------------ */
/* 음성 명령: "자비스 켜줘 / 꺼줘"                                 */
/* (브라우저의 음성 인식을 써요. 마이크 소리만 쓰고, 카메라 영상과는 무관해요) */
/* ------------------------------------------------------------------ */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, wantListen = false;

function handleCommand(text) {
  const t = text.replace(/\s+/g, "");
  heardEl.textContent = "들은 말: " + text;
  micStatus.textContent = "들은 말: " + text;
  if (!/자비스|쟈비스|자비쓰/.test(t)) return;
  if (/스캔|스캐너/.test(t)) {                       // "자비스 스캔해" / "자비스 스캔 그만"
    if (!running) return;
    if (/그만|취소|닫|꺼|끄/.test(t)) scanner.close();
    else scanner.start();
    return;
  }
  if (/꺼|끄|닫|종료/.test(t)) turnOff();
  else if (/켜|열|시작|실행/.test(t)) turnOn();
}

function startVoice() {
  if (!SR) {
    micStatus.textContent = "이 브라우저는 음성 인식을 지원하지 않아요. Chrome 으로 열어 주세요. (버튼은 그대로 쓸 수 있어요)";
    return;
  }
  if (wantListen) return;
  wantListen = true;
  rec = new SR();
  rec.lang = "ko-KR";
  rec.continuous = true;
  rec.interimResults = false;
  rec.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) handleCommand(e.results[i][0].transcript);
    }
  };
  rec.onend = () => { if (wantListen) setTimeout(() => { try { rec.start(); } catch {} }, 300); };
  rec.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      wantListen = false;
      micStatus.textContent = "마이크 사용을 허용해 주세요. (주소창 옆 마이크 아이콘)";
    }
  };
  try { rec.start(); } catch {}
  micStatus.textContent = '듣는 중… "자비스 켜줘"라고 말해 보세요.';
}

$("btnMic").addEventListener("click", startVoice);
startVoice();   // 열자마자 시도 (브라우저가 마이크 허용을 물어봐요)

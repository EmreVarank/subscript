const examples = {
  A1: {
    line: "I missed the train.",
    translation: "Treni kaçırdım.",
    cues: [0, 255, 639, 824]
  },
  A2: {
    line: "I was late, so I missed the train.",
    translation: "Geç kaldım, bu yüzden treni kaçırdım.",
    cues: [0, 209, 418, 952, 1184, 1289, 1544, 1672]
  },
  B1: {
    line: "I missed the train because I left home too late.",
    translation: "Evden çok geç çıktığım için treni kaçırdım.",
    cues: [0, 232, 511, 662, 1068, 1347, 1451, 1718, 2009, 2252]
  },
  B2: {
    line: "By the time I arrived at the station, the train had already left.",
    translation: "İstasyona vardığımda tren çoktan kalkmıştı.",
    cues: [0, 232, 348, 604, 708, 1091, 1184, 1300, 1962, 2113, 2392, 2519, 2856]
  },
  C1: {
    line: "Had I left home a few minutes earlier, I would have caught the train.",
    translation: "Evden birkaç dakika daha erken çıksaydım trene yetişirdim.",
    cues: [0, 255, 360, 604, 859, 940, 1103, 1416, 2090, 2183, 2345, 2461, 2717, 2833]
  },
  C2: {
    line: "Much to my frustration, I missed the train by a whisker, having underestimated how long it would take to reach the station.",
    translation: "İstasyona varmanın ne kadar süreceğini hafife alıp treni kıl payı kaçırdım. Bu da canımı çok sıktı.",
    cues: [0, 337, 453, 604, 1405, 1544, 1811, 1939, 2264, 2450, 2531, 3193, 3518, 4400, 4574, 4760, 4841, 5016, 5259, 5399, 5654, 5770]
  }
};

const studio = document.querySelector(".listening-studio");
const buttons = studio.querySelectorAll(".level-selector button");
const line = document.getElementById("levelLine");
const play = document.getElementById("playSample");
const audio = document.getElementById("sampleAudio");
const progress = studio.querySelector(".scene-track div");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const ctx = studio.querySelector("canvas").getContext("2d");
const sheets = new Map();
let level = "A1";
let frame, previewStart, visible = false, playing = false;
let current = -1;

// Coordinates of the illustrated panels, excluding printed captions and gutters.
const panels = {
  A1: ["departure", 136, 428], A2: ["departure", 642, 390], B1: ["departure", 1112, 363],
  B2: ["platform", 10, 410], C1: ["platform", 537, 392], C2: ["platform", 1044, 365]
};
function sheet(name) {
  if (!sheets.has(name)) {
    const image = new Image();
    image.onload = () => {
      if (!playing && (panels[level][0] === name || ["A2","B1"].includes(level))) preview();
    };
    image.src = "/scenes/" + name + ".webp";
    sheets.set(name, image);
  }
  return sheets.get(name);
}
const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => (1 - Math.cos(Math.PI * clamp(x))) / 2;

function paint(id, t) {
  if (!visible) return;
  if (!reduced.matches && (id === "A2" || id === "B1") && run(id, t)) return;
  if (!reduced.matches && id === "C1" && t < .53) {
    paint("B2", 1 - t / .53);
    rewind(t);
    return;
  }
  const [name, top, height] = panels[id];
  const image = sheet(name);
  if (!image.naturalWidth) return;
  const scale = 490 / height;
  const width = 980 / scale;
  // Each shot has its own framing and action, in original illustration coordinates.
  const camera = {
    A1: [485, 530], A2: [460, 510], B1: [376, 510],
    B2: [425, 519], C1: [465, 533], C2: [397, 580]
  }[id];
  const center = camera[0] + (camera[1] - camera[0]) * ease(t);
  const x = Math.min(1013 - width, Math.max(11, center - width / 2));
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-x, -top);
  ctx.drawImage(image, 0, 0);
  if (!reduced.matches) action(id, image, t);
  ctx.restore();
}

function action(id, image, t) {
  ctx.lineCap = "round";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#fffae4";
  ctx.fillStyle = "#fff6db";
  if (id === "A1") {
    // The rear carriage recedes along the track towards the vanishing point.
    const outline = "M761 401 L838 327 Q867 292 921 308 Q941 314 940 346 L939 445 L847 450 L761 426Z";
    const factor = 1 + 1.15 * (1 - ease(t));
    const vx = 761, vy = 412;
    ctx.save();
    ctx.translate(vx, vy);
    ctx.scale(factor, factor);
    ctx.translate(-vx, -vy);
    ctx.clip(new Path2D(outline));
    ctx.drawImage(image, 0, 0);
    ctx.restore();
  }
  if (id === "B2") {
    // Breath condenses and dissipates as the empty platform comes into view.
    for (let i = 0; i < 4; i++) {
      const age = (t * 2 + i * .13) % 1;
      ctx.globalAlpha = .65 * (1 - age);
      ctx.beginPath();
      ctx.arc(384 + age * 112, 194 + 36 * Math.sin(age * 3 + i * .3), 3 + age * 14, 0, 7);
      ctx.fill();
    }
  }
  if (id === "C1") {
    // Fade from the clock into the imagined, earlier departure.
    ctx.fillStyle = "#fff6db";
    ctx.globalAlpha = 1 - ease((t - .53) / .09);
    ctx.fillRect(0, 537, 1024, 400);
  }
  if (id === "C2") {
    // Sliding doors close just as the narrator says "by a whisker".
    const gap = 148 * (1 - ease((t - .22) / .16));
    if (gap > 0) {
      const interior = ctx.createLinearGradient(802, 0, 802 + gap, 0);
      interior.addColorStop(0, "#251c12");
      interior.addColorStop(.8, "#67442a");
      interior.addColorStop(1, "#38271b");
      ctx.fillStyle = interior;
      ctx.fillRect(802, 1044, gap, 365);
      ctx.fillStyle = "#c89755";
      ctx.fillRect(802 + gap * .7, 1044, 4, 365);
      ctx.drawImage(image, 802, 1044, 212 - gap, 365, 802 + gap, 1044, 212 - gap, 365);
    }
  }
}

function run(id, t) {
  const route = sheet("route"), poses = sheet("run");
  if (!route.naturalWidth || !poses.naturalWidth) return false;
  const station = id === "A2";
  const h = route.naturalHeight / 2;
  ctx.drawImage(route, 0, (station ? 0 : h) + 2, route.naturalWidth, h - 4, 0, 0, 980, 490);
  const step = Math.floor(t * 32);
  const pose = t >= .91 ? 8 : step % 8;
  const size = station ? 350 : 314 - 68 * t;
  const x = (station ? 110 : 214) + 466 * t;
  const y = 462 - (station ? 0 : 22 * t);
  const cell = poses.naturalWidth / 3;
  ctx.fillStyle = "#4326134d";
  ctx.beginPath();
  ctx.ellipse(x, y, size * .32, 9, 0, 0, 7);
  ctx.fill();
  ctx.drawImage(poses, pose % 3 * cell, Math.floor(pose / 3) * cell,
    cell, cell, x - size / 2, y - size * .95, size, size);
  return true;
}

function rewind(t) {
  ctx.save();
  ctx.translate(490, 245);
  ctx.fillStyle = "#fff5dc";
  ctx.globalAlpha = ease((t - .44) / .09);
  ctx.fillRect(-490, -245, 980, 490);
  ctx.globalAlpha = Math.sin(Math.PI * t / .53);
  ctx.fillStyle = "#17211dd9";
  ctx.beginPath();
  ctx.arc(0, 0, 75, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#fff5dc";
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.rotate(-t * 24);
  ctx.stroke(new Path2D("M0 -42 V0 L24 12"));
  ctx.restore();
}

function preview() {
  if (!visible) return;
  cancelAnimationFrame(frame);
  previewStart = performance.now();
  function tick(now) {
    const t = reduced.matches ? 1 : clamp((now - previewStart) / 2700);
    paint(level, t);
    if (t < 1) frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
}

function sync() {
  if (!playing) return;
  const time = audio.currentTime;
  const t = audio.duration ? clamp(time / audio.duration) : 0;
  const index = examples[level].cues.findLastIndex(ms => ms <= time * 1000);
  if (index !== current) {
    line.children[current]?.classList.remove("current-word");
    line.children[index]?.classList.add("current-word");
    current = index;
  }
  progress.style.transform = "scaleX(" + t + ")";
  // Anchor the visual beats to the recorded words while keeping silent previews independent.
  const cues = examples[level].cues;
  let sceneTime = t;
  if (level === "C1") {
    // The imagined outcome begins at "I would have caught ...".
    const turn = cues[8] / 1000;
    sceneTime = time < turn ? .53 * time / turn : .53 + .47 * (time - turn) / (audio.duration - turn);
  } else if (level === "C2") {
    // The door slides shut from "missed" to "whisker".
    const start = cues[5] / 1000, end = cues[10] / 1000;
    if (time < start) sceneTime = .22 * time / start;
    else if (time < end) sceneTime = .22 + .16 * (time - start) / (end - start);
    else sceneTime = .38 + .62 * (time - end) / (audio.duration - end);
  }
  paint(level, reduced.matches ? 1 : clamp(sceneTime));
  frame = requestAnimationFrame(sync);
}

function stop() {
  playing = false;
  cancelAnimationFrame(frame);
  audio.pause();
  line.children[current]?.classList.remove("current-word");
  current = -1;
  studio.classList.remove("listening");
  play.querySelector("span").textContent = "Dinle";
  progress.style.transform = "scaleX(0)";
  paint(level, 1);
}

function select(id) {
  stop();
  level = id;
  buttons.forEach(button => button.setAttribute("aria-pressed", button.textContent === id));
  const sample = examples[id];
  line.replaceChildren();
  for (const word of sample.line.split(" ")) {
    const span = document.createElement("span");
    span.textContent = word;
    if (line.childElementCount) line.append(" ");
    line.append(span);
  }
  document.getElementById("levelTranslation").textContent = sample.translation;
  audio.src = "/scenes/" + id.toLowerCase() + ".mp3?v=2";
  preview();
}

buttons.forEach(button => button.addEventListener("click", () => select(button.textContent)));
play.addEventListener("click", async () => {
  if (playing) return stop();
  cancelAnimationFrame(frame);
  playing = true;
  studio.classList.add("listening");
  play.querySelector("span").textContent = "Durdur";
  audio.currentTime = 0;
  sync();
  try {
    await audio.play();
  } catch (error) {
    if (error.name === "AbortError") return;
    stop();
    play.querySelector("span").textContent = "Tekrar dene";
  }
});
audio.addEventListener("ended", stop);
document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
window.addEventListener("pagehide", stop);
select(level);
const observer = new IntersectionObserver(entries => {
  if (!entries[0].isIntersecting) return;
  observer.disconnect();
  visible = true;
  sheet("route");
  sheet("run");
  sheet("departure");
  sheet("platform");
  if (!playing) preview();
}, { rootMargin:"150px" });
observer.observe(studio);

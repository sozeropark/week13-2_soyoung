/* 녹는 한글 v2 — 데이터로 움직이는 한글 타입 그리드
   얼음 면적 → 남은 글자 수 · 기온 → 물결 높이 · 연도 → 글꼴(기후위기-한글 8단계) · 커서 → 열원 */
(() => {
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ================= 데이터 ================= */
  const C = window.CLIMATE;
  const OBS = new Map(C.ice);
  const Y0 = C.ice[0][0], LAST = C.ice[C.ice.length - 1][0], Y1 = 2050, ICE_END = 0.9;
  const vLast = OBS.get(LAST);
  const iceYear = (y) => (y <= LAST ? OBS.get(y) : vLast - (vLast - ICE_END) * Math.pow((y - LAST) / (Y1 - LAST), 1.3));
  const T = new Map(C.temp);
  const tLastY = C.temp[C.temp.length - 1][0];
  const t5 = C.temp.slice(-5);
  const tNow = t5.reduce((s, [, v]) => s + v, 0) / 5;
  const tAnchor = t5.reduce((s, [y]) => s + y, 0) / 5;
  const tempYear = (y) => (y <= tLastY ? T.get(y) : lerp(tNow, 2.0, clamp((y - tAnchor) / (Y1 - tAnchor))));
  // 소수 연도(재생 중)도 부드럽게
  const interp = (f, y) => { const a = Math.floor(y), b = Math.min(Y1, a + 1); return lerp(f(a), f(b), y - a); };
  const iceAt = (y) => interp(iceYear, clamp(y, Y0, Y1));
  const tempAt = (y) => interp(tempYear, clamp(y, Y0, Y1));
  const ICE0 = iceYear(Y0);
  const isObs = (y) => Math.round(y) <= LAST;
  const signed = (v, d = 2) => (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(v).toFixed(d);

  /* ================= 글꼴 ================= */
  const FY = [1979, 1990, 2000, 2010, 2019, 2030, 2040, 2050];
  const FAM = (i) => `"Climate Crisis KR ${FY[i]}", "Pretendard Variable", sans-serif`;
  // 연도 → 0..7 사이의 연속 위치
  const fontPos = (y) => {
    const v = clamp(y, FY[0], FY[7]);
    let i = 0;
    while (i < 6 && v > FY[i + 1]) i++;
    return i + (v - FY[i]) / (FY[i + 1] - FY[i]);
  };

  /* ================= 상태 ================= */
  const st = {
    text: "녹기전에지금", year: Y0, size: 64, waveMul: 1, rot: -8 * Math.PI / 180, bg: "light", ink: null, motion: "wave", ease: "back", extrude: "off", mt: 0,
    phase: 0, mx: -9999, my: -9999, heat: 0, heatOn: false,
  };
  const canvas = $("grid"), ctx = canvas.getContext("2d"), stage = $("stage");
  let W = 0, H = 0, DPR = 1, letters = [];

  // 위치마다 늘 같은 난수(문장·크기를 바꿔도 같은 글자가 같은 순서로 사라짐)
  const hash = (n) => { let x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  function build() {
    W = stage.clientWidth; H = stage.clientHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    const S = st.size;
    ctx.font = `${S}px ${FAM(0)}`;
    const adv = Math.max(S * 0.6, ctx.measureText("가").width) * 1.02;
    const lead = S * 1.14;
    const span = Math.hypot(W, H) * 1.08; // 회전해도 빈틈이 없게 여유를 둠
    const cols = Math.ceil(span / adv), rows = Math.ceil(span / lead);
    const chars = [...(st.text || "녹기전에")];
    letters = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const ch = chars[(c + r * 3) % chars.length];
        if (ch === " ") continue;
        const id = r * 997 + c;
        const bx = (c - (cols - 1) / 2) * adv, by = (r - (rows - 1) / 2) * lead;
        // 녹는 순서: 낮은 주파수 물결 합 + 약간의 거친 가장자리 → 얼음판이 덩어리째 갈라지듯
        const raw = Math.sin(bx * 0.0042 + 1.3) + Math.sin(by * 0.0057 + 2.1) + Math.sin((bx + by) * 0.0031 + 0.7) + Math.sin((bx - by) * 0.0023 + 4.2) + (hash(id) - 0.5) * 0.9;
        letters.push({ ch, bx, by, raw, u: 0, v: hash(id + 0.5) });
      }
    }
    // 순위로 바꿔 0~1 고르게 → '남은 글자 비율 = 남은 얼음 비율'이 정확히 맞도록
    const order = letters.map((L, i) => [L.raw, i]).sort((a, b) => a[0] - b[0]);
    order.forEach(([, i], k) => (letters[i].u = (k + 0.5) / order.length));
  }

  /* ================= 그리기 ================= */
  const buckets = Array.from({ length: 8 }, () => []);
  let lastBg = "rgb(242,246,248)";
  // 글자 색: 기본(배경에 맞춰 흰/검정) 또는 고른 색. 커서 열은 그 색에서 '녹은 색'으로 번진다
  const CYAN = [0, 174, 239];   // 인쇄 시안 C100 (#00AEEF)
  const hexRgb = (hx) => [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16));
  const inkOf = (h, light) => {
    const base = st.ink ? hexRgb(st.ink) : light ? [8, 9, 10] : [234, 244, 248];
    let hot = CYAN;   // 커서 열 = 시안(C100)
    if (st.ink && Math.hypot(...base.map((v, i) => v - hot[i])) < 90) hot = light ? [8, 9, 10] : [255, 255, 255];
    const k = Math.min(1, h * 1.8);   // 탁한 중간색을 짧게 지나 바로 시안으로
    return base.map((v, i) => lerp(v, hot[i], k));
  };
  // 배경은 연도와 상관없이 늘 같은 색
  const bgColor = () => (st.bg === "light" ? "rgb(242,246,248)" : "rgb(8,9,10)");
  // 물방울: 녹는 글자에서 떨어져 흘러내린다
  const drops = [];
  const MAX_DROPS = 700;
  const spawn = (x, y, S, s, n = 1) => {
    for (let i = 0; i < n && drops.length < MAX_DROPS; i++) {
      drops.push({ x: x + (Math.random() - 0.5) * S * 0.5 * s, y, vx: (Math.random() - 0.5) * 18, vy: 20 + Math.random() * 60, r: S * (0.035 + Math.random() * 0.04) * s, life: 1 });
    }
  };
  /* ---- 모션(텍스트 이모션): Space Type Generator BOOST의 텀블·줌·펀치 + 이징 + 입체 옆면을 참고 ---- */
  const c4 = (2 * Math.PI) / 3, cb = 1.70158 * 1.525;
  const bounceOut = (t) => {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  };
  const EASE = {
    sine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
    cubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    expo: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2),
    back: (t) => (t < 0.5 ? (Math.pow(2 * t, 2) * ((cb + 1) * 2 * t - cb)) / 2 : (Math.pow(2 * t - 2, 2) * ((cb + 1) * (t * 2 - 2) + cb) + 2) / 2),
    bounce: bounceOut,
    elastic: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1),
  };
  // 한 주기: 가기(0.38) → 멈춤 → 돌아오기(0.38) → 멈춤. 글자마다 시차(delay)를 둬서 물결처럼 번진다
  const cycleV = (delay) => {
    const E = EASE[st.ease] || EASE.sine;
    const t = ((st.mt - delay) % 1 + 1) % 1;
    if (t < 0.38) return E(t / 0.38);
    if (t < 0.5) return 1;
    if (t < 0.88) return 1 - E((t - 0.5) / 0.38);
    return 0;
  };
  const mixRgb = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
  const BG_RGB = () => (st.bg === "light" ? [242, 246, 248] : [8, 9, 10]);
  const ICE_SIDES = { dark: [[143, 216, 247], [61, 123, 255], [27, 42, 107], [234, 244, 248]], light: [[143, 216, 247], [61, 123, 255], [27, 42, 107], [185, 211, 222]] };
  // 입체 옆면 색: 단색 = 글자색을 배경 쪽으로 눌러 그림자처럼, 여러색 = 얼음 팔레트(또는 고른 색의 변주)를 층마다 번갈아
  const sideRgb = (k, light) => {
    const base = inkOf(0, light);
    if (st.extrude === "solid") return mixRgb(base, BG_RGB(), 0.45 + k * 0.05);
    const pal = st.ink ? [base, mixRgb(base, [143, 216, 247], 0.55), mixRgb(base, BG_RGB(), 0.4), mixRgb(base, [27, 42, 107], 0.5)] : ICE_SIDES[light ? "light" : "dark"];
    return pal[k % pal.length];
  };
  const EXT_LAYERS = 5;
  // 옆면 층은 글자를 매번 새로 그리지 않고 미리 그려 둔 조각(스프라이트)을 찍는다 → 빠름
  const sprites = new Map();
  let spriteKey = "";
  const sprite = (fi, ch, rgb) => {
    const S = st.size, k = `${fi}|${ch}|${rgb.map((v) => v | 0).join(",")}`;
    let c = sprites.get(k);
    if (c) return c;
    const sz = Math.ceil(S * 1.7 * DPR);
    c = document.createElement("canvas");
    c.width = c.height = sz;
    const g = c.getContext("2d");
    g.font = `${S * DPR}px ${FAM(fi)}`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = `rgb(${rgb.map((v) => v | 0).join(",")})`;
    g.fillText(ch, sz / 2, sz / 2);
    sprites.set(k, c);
    return c;
  };

  function draw(dt = 1 / 60) {
    const S = st.size, y = st.year;
    const temp = tempAt(y);
    const tw = clamp((temp - 0.2) / 1.8);                    // 기온 0.2℃→2.0℃ 를 0→1로
    const A = S * (0.15 + 1.5 * tw) * st.waveMul;            // 물결 높이 = 기온
    const iceR = iceAt(y) / ICE0;                            // 남은 얼음 비율 = 남은 글자 비율
    const fpos = fontPos(y);
    const kx = (Math.PI * 2) / (W * 0.55 + 200), ky = (Math.PI * 2) / (H * 0.9 + 200);
    const F = 1100, R2 = Math.pow(S * 3.2, 2);
    const cosR = Math.cos(st.rot), sinR = Math.sin(st.rot);
    const cx = W / 2, cy = H / 2;
    const light = st.bg === "light";

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    lastBg = bgColor();
    ctx.fillStyle = lastBg;
    ctx.fillRect(0, 0, W, H);
    buckets.forEach((b) => (b.length = 0));

    for (const L of letters) {
      // 얼음이 줄어든 만큼 글자가 사라진다 — 경계의 글자는 아래로 늘어지며 녹아 흘러내린다
      const keep = clamp((iceR - L.u) / 0.08);
      const wasKeep = L.k ?? keep;
      L.k = keep;
      if (keep <= 0) { if (wasKeep > 0 && L.sx !== undefined) spawn(L.sx, L.sy, S, 1, 5); continue; }
      const ang = L.bx * kx + L.by * ky + st.phase;
      const sn = Math.sin(ang), cs = Math.cos(ang);
      let z = A * sn;
      const px = L.bx + A * 0.25 * cs, py = L.by;
      const rx = px * cosR - py * sinR, ry = px * sinR + py * cosR;
      let s = F / (F - z);
      let x = cx + rx * s, yy = cy + ry * s;
      if (x < -S * 2 || x > W + S * 2 || yy < -S * 2 || yy > H + S * 2) continue;
      // 커서 = 열원: 가까울수록 떠오르고, 2050년 글꼴로 녹는다
      let h = 0;
      if (st.heat > 0.01) {
        const d2 = (x - st.mx) ** 2 + (yy - st.my) ** 2;
        h = Math.exp(-d2 / R2) * st.heat;
        if (h > 0.01) { z += h * S * 1.6; s = F / (F - z); x = cx + rx * s; yy = cy + ry * s; }
      }
      let tilt = 0.26 * Math.tanh(A * cs * kx) + st.rot;
      // 모션: 기온이 높을수록 동작이 커진다
      let flip = 1, ex = 0, ey = 0;
      const mk = 0.6 + 0.8 * tw;
      if (st.motion === "tumble") {
        const v = cycleV(((x / W) * 0.55 + (yy / H) * 0.45) * 0.5);
        const th = v * Math.PI;
        flip = Math.cos(th);                        // 카드처럼 앞뒤로 뒤집힌다
        ey = Math.sin(th) * S * 0.06 * s * mk;      // 뒤집힐 때 옆면(두께)이 드러난다
        tilt += Math.sin(th) * 0.12;
      } else if (st.motion === "zoom") {
        const v = cycleV((Math.hypot(x - cx, yy - cy) / Math.hypot(cx, cy)) * 0.5);
        const k = 1 + v * 0.4 * mk;
        x = cx + (x - cx) * k; yy = cy + (yy - cy) * k; s *= 1 + v * 1.1 * mk;
        ex = (cx - x) * 0.014 * v; ey = (cy - yy) * 0.014 * v;   // 소실점(가운데) 쪽으로 꼬리가 남는다
      } else if (st.motion === "punch") {
        const v = cycleV(((1 - x / W) * 0.4 + (yy / H) * 0.6) * 0.6);
        s *= 1 + v * 0.7 * mk;
        ex = S * 0.035 * s * v * mk; ey = S * 0.05 * s * v * mk;   // 앞으로 튀어나온 만큼 옆면이 길어진다
      } else {
        ex = cs * S * 0.012 * s; ey = S * (0.02 + 0.02 * (sn + 1) / 2) * s;   // 물결: 얼음판의 두께
      }
      // 사라지기 직전의 글자일수록 더 녹은 글꼴 → 얼음 가장자리가 먼저 녹는다
      const edge = clamp((L.u - iceR + 0.18) / 0.18);
      // 글자 축: 얼음 경계에 다가갈수록 1979 → 2050 글꼴 축을 끊김 없이 지나며 녹는다
      //   stage 0 = 아직 단단한 얼음, 1 = 사라지기 직전. 숨 쉬듯 미세하게 출렁인다
      const stage = clamp((L.u - iceR + 0.4) / 0.4);
      const fp = clamp(fpos + (L.v - 0.5) * 0.3 + stage * (7 - fpos) + Math.sin(st.phase * 1.7 + L.v * 6.3) * 0.35 * stage + h * 7, 0, 7);
      const f0 = Math.floor(fp), f1 = Math.min(7, f0 + 1), ff = fp - f0;
      // 녹는 정도: 사라지는 중(1-keep) + 가장자리의 처짐 + 커서 열
      const melt = 1 - keep;
      const sag = melt * 1.9 + edge * 0.12 + h * 0.35 + Math.max(0, sn) * edge * 0.08;
      const sy = (1 + sag) * flip, sxs = 1 - Math.min(0.45, melt * 0.4 + h * 0.08);
      yy += S * 0.5 * s * sag + melt * melt * S * 0.8 * s;   // 윗부분은 붙어 있고 아래로 늘어진다
      const alpha = clamp(0.4 + (s - 0.88) * 2.4, 0.3, 1) * Math.pow(keep, 0.7);
      const bottom = yy + S * 0.5 * s * Math.abs(sy);
      L.sx = x; L.sy = bottom;
      // 물방울: 녹는 중인 글자·얼음 가장자리·커서 근처에서 떨어진다 (더울수록 자주)
      const rate = (melt > 0 ? 2.2 * melt : 0) + edge * 0.05 * (0.4 + tw) + h * 0.9;
      if (!reduce && Math.random() < rate * dt) spawn(x, bottom - S * 0.1 * s, S, s);
      // 이웃한 두 글꼴을 비율대로 겹쳐 연속된 축처럼 보이게 한다
      const a0 = alpha * Math.min(1, 2 * (1 - ff)), a1 = alpha * Math.min(1, 2 * ff);
      if (a0 > 0.01) buckets[f0].push([L.ch, x, yy, s, tilt, a0, h, sxs, sy, ex, ey]);
      if (f1 !== f0 && a1 > 0.01) buckets[f1].push([L.ch, x, yy, s, tilt, a1, h, sxs, sy, ex, ey]);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let fi = 0; fi < 8; fi++) {
      const list = buckets[fi];
      if (!list.length) continue;
      ctx.font = `${S}px ${FAM(fi)}`;
      const ext = st.extrude !== "off";
      const sk = `${S}|${DPR}|${st.bg}|${st.ink}|${st.extrude}`;
      if (sk !== spriteKey || sprites.size > 1500) { sprites.clear(); spriteKey = sk; }
      for (const [ch, x, yy, s, tilt, alpha, h, sxs, sy, ex, ey] of list) {
        const c = Math.cos(tilt) * s * DPR, sn = Math.sin(tilt) * s * DPR;
        const m0 = c * sxs, m1 = sn * sxs, m2 = -sn * sy, m3 = c * sy;
        // 입체 옆면: 뒤에서부터 층을 쌓는다
        if (ext && (Math.abs(ex) + Math.abs(ey)) > 0.05) {
          ctx.globalAlpha = alpha;
          for (let k = EXT_LAYERS; k >= 1; k--) {
            const sp = sprite(fi, ch, sideRgb(k, light)), hs = sp.width / 2;
            ctx.setTransform(m0 / DPR, m1 / DPR, m2 / DPR, m3 / DPR, (x + ex * k) * DPR, (yy + ey * k) * DPR);
            ctx.drawImage(sp, -hs, -hs);
          }
          ctx.globalAlpha = 1;
        }
        const [r, g, b] = inkOf(h, light);
        ctx.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},${alpha.toFixed(3)})`;
        ctx.setTransform(m0, m1, m2, m3, x * DPR, yy * DPR);
        ctx.fillText(ch, 0, 0);
      }
    }

    // 물방울 이동·그리기: 중력으로 떨어지며 길게 늘어나고 옅어진다
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.vy += 900 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt * 0.55;
      if (d.y > H + 40 || d.life <= 0) drops.splice(i, 1);
    }
    if (drops.length) {
      const [r, g, b] = CYAN;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.fillStyle = `rgba(${r},${g},${b},0.85)`;
      ctx.beginPath();
      for (const d of drops) {
        const len = Math.min(S * 0.9, d.vy * 0.045) * Math.min(1, d.life * 1.5);
        const rr = d.r * Math.min(1, d.life * 1.4);
        if (rr < 0.3) continue;
        ctx.moveTo(d.x + rr, d.y - len / 2);
        ctx.ellipse(d.x, d.y - len / 2, rr, rr + len / 2, 0, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }

  /* ================= 화면 표시 ================= */
  function readout() {
    const y = Math.round(st.year);
    $("pYearOut").textContent = y;
    if (+$("pYear").value !== y) $("pYear").value = y;
  }

  /* ================= 애니메이션 루프 ================= */
  let visible = true, last = performance.now();
  let tween = null; // { from, to, t0, dur }
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (tween) {
      const k = clamp((now - tween.t0) / tween.dur);
      const e = tween.ease ? 1 - Math.pow(1 - k, 3) : k;
      st.year = lerp(tween.from, tween.to, e);
      readout();
      if (k >= 1) { tween = null; stopPlayUI(); }
    }
    const tw = clamp((tempAt(st.year) - 0.2) / 1.8);
    if (!reduce) st.phase += dt * (0.5 + 1.3 * tw);
    if (!reduce) st.mt += dt / (3 - 1.3 * tw);             // 모션 한 주기: 더울수록 빠르게         // 더울수록 빠르게
    st.heat = lerp(st.heat, st.heatOn ? 1 : 0, 0.12);
    if (visible) draw(dt);
    requestAnimationFrame(frame);
  }
  new IntersectionObserver((es) => es.forEach((e) => (visible = e.isIntersecting))).observe(stage);

  /* ================= 입력 ================= */
  const pointer = (e) => {
    const r = canvas.getBoundingClientRect();
    st.mx = e.clientX - r.left; st.my = e.clientY - r.top; st.heatOn = true;
  };
  canvas.addEventListener("pointermove", pointer);
  canvas.addEventListener("pointerdown", pointer);
  canvas.addEventListener("pointerleave", () => (st.heatOn = false));
  canvas.addEventListener("pointercancel", () => (st.heatOn = false));
  addEventListener("pointerup", (e) => { if (e.pointerType === "touch") st.heatOn = false; });

  const play = $("pPlay");
  const stopPlayUI = () => { play.classList.remove("on"); play.textContent = "▶"; };
  play.addEventListener("click", () => {
    if (tween && !tween.ease) { tween = null; stopPlayUI(); return; }
    const from = Math.round(st.year) >= Y1 ? Y0 : st.year;
    tween = { from, to: Y1, t0: performance.now(), dur: (Y1 - from) * 130, ease: false };
    play.classList.add("on"); play.textContent = "❚❚";
  });
  $("pYear").addEventListener("input", (e) => { tween = null; stopPlayUI(); st.year = +e.target.value; readout(); });
  $("pText").addEventListener("input", (e) => { st.text = e.target.value.trim() || "녹기전에"; build(); });
  $("pSize").addEventListener("input", (e) => { st.size = +e.target.value; $("pSizeOut").textContent = st.size; build(); });
  $("pWave").addEventListener("input", (e) => { st.waveMul = +e.target.value; $("pWaveOut").textContent = st.waveMul.toFixed(1); });
  document.querySelectorAll("[data-motion]").forEach((b) => b.addEventListener("click", () => {
    st.motion = b.dataset.motion;
    document.querySelectorAll("[data-motion]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    // 텀블·줌·펀치는 옆면이 있어야 맛이 난다 → 처음 고를 때 입체를 켠다
    if (st.motion !== "wave" && st.extrude === "off" && !extTouched) { st.extrude = "assorted"; $("pExt").value = "assorted"; }
  }));
  let extTouched = false;
  $("pEase").addEventListener("change", (e) => (st.ease = e.target.value));
  $("pExt").addEventListener("change", (e) => { st.extrude = e.target.value; extTouched = true; });
  const inkBtns = document.querySelectorAll("[data-ink]"), inkPick = $("pInkPick");
  const setInk = (v, btn) => {
    st.ink = v;
    inkBtns.forEach((x) => x.setAttribute("aria-checked", String(x === btn)));
    inkPick.parentElement.setAttribute("aria-checked", String(!btn));
  };
  inkBtns.forEach((b) => b.addEventListener("click", () => setInk(b.dataset.ink === "auto" ? null : b.dataset.ink, b)));
  inkPick.addEventListener("input", (e) => setInk(e.target.value, null));
  document.querySelectorAll("[data-bg]").forEach((b) => b.addEventListener("click", () => {
    st.bg = b.dataset.bg;
    document.querySelectorAll("[data-bg]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    stage.classList.toggle("light", st.bg === "light");
  }));
  const fileBase = () => `녹는한글_grid_${st.text}_${Math.round(st.year)}`;
  const download = (blob, name) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  };
  $("pSave").addEventListener("click", () => {
    canvas.toBlob((blob) => blob && download(blob, `${fileBase()}.png`), "image/png");
  });

  // SVG: 지금 화면의 글자들을 그대로 <text>로 옮기고, 쓰인 글꼴만 파일 안에 넣는다
  const fontData = {};
  const toB64 = (buf) => {
    const u = new Uint8Array(buf); let s = "";
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const svgBtn = $("pSvg");
  svgBtn.addEventListener("click", async () => {
    const snap = buckets.map((b) => b.slice());
    const dropSnap = drops.map((d) => ({ ...d }));
    const bg = lastBg, light = st.bg === "light", S = st.size;
    svgBtn.disabled = true; svgBtn.textContent = "만드는 중…";
    try {
      const used = snap.map((b, i) => (b.length ? i : -1)).filter((i) => i >= 0);
      await Promise.all(used.map(async (i) => {
        if (fontData[i]) return;
        const r = await fetch(`fonts/cckr/ClimateCrisisKR-${FY[i]}.woff2`);
        fontData[i] = toB64(await r.arrayBuffer());
      }));
      const css = used.map((i) => `@font-face{font-family:"Climate Crisis KR ${FY[i]}";src:url(data:font/woff2;base64,${fontData[i]}) format("woff2");}`).join("");
      const out = [];
      out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
      out.push(`<title>${esc(`녹는 한글 — ${st.text} · ${Math.round(st.year)}`)}</title>`);
      out.push(`<defs><style>${css}</style></defs>`);
      out.push(`<rect width="100%" height="100%" fill="${bg}"/>`);
      for (const i of used) {
        out.push(`<g font-family="'Climate Crisis KR ${FY[i]}'" font-size="${S}" text-anchor="middle" dominant-baseline="central">`);
        for (const [ch, x, yy, s, tilt, alpha, h, sxs, sy, ex, ey] of snap[i]) {
          const [r, g, b] = inkOf(h, light);
          const c = Math.cos(tilt) * s, sn = Math.sin(tilt) * s;
          const m = [c * sxs, sn * sxs, -sn * sy, c * sy];
          if (st.extrude !== "off" && (Math.abs(ex) + Math.abs(ey)) > 0.05) {
            for (let k = EXT_LAYERS; k >= 1; k--) {
              const sc = "#" + sideRgb(k, light).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
              out.push(`<text transform="matrix(${m.map((v) => v.toFixed(4)).join(" ")} ${(x + ex * k).toFixed(2)} ${(yy + ey * k).toFixed(2)})" fill="${sc}"${alpha < 0.999 ? ` fill-opacity="${alpha.toFixed(3)}"` : ""}>${esc(ch)}</text>`);
            }
          }
          const hex = "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
          out.push(`<text transform="matrix(${m.map((v) => v.toFixed(4)).join(" ")} ${x.toFixed(2)} ${yy.toFixed(2)})" fill="${hex}"${alpha < 0.999 ? ` fill-opacity="${alpha.toFixed(3)}"` : ""}>${esc(ch)}</text>`);
        }
        out.push(`</g>`);
      }
      if (dropSnap.length) {
        const [r, g, b] = CYAN;
        const hex = "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
        out.push(`<g fill="${hex}" fill-opacity="0.85">`);
        for (const d of dropSnap) {
          const len = Math.min(S * 0.9, d.vy * 0.045) * Math.min(1, d.life * 1.5);
          const rr = d.r * Math.min(1, d.life * 1.4);
          if (rr < 0.3) continue;
          out.push(`<ellipse cx="${d.x.toFixed(2)}" cy="${(d.y - len / 2).toFixed(2)}" rx="${rr.toFixed(2)}" ry="${(rr + len / 2).toFixed(2)}"/>`);
        }
        out.push(`</g>`);
      }
      out.push(`</svg>`);
      download(new Blob([out.join("\n")], { type: "image/svg+xml" }), `${fileBase()}.svg`);
    } catch (err) {
      console.error(err);
    } finally {
      svgBtn.disabled = false; svgBtn.textContent = "SVG 저장";
    }
  });
  $("pMin").addEventListener("click", (e) => {
    const c = $("panel").classList.toggle("collapsed");
    e.currentTarget.textContent = c ? "+" : "−";
    e.currentTarget.setAttribute("aria-expanded", String(!c));
  });
  let rt;
  addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(build, 150); });

  /* ================= 로고: 녹아서 뼈대만 ================= */
  (() => {
    const w = $("brandWord"), link = w.closest("a");
    let i = 0, timer = 0;
    const run = (dir) => {
      clearInterval(timer);
      if (dir < 0) w.classList.remove("bone");
      timer = setInterval(() => {
        const n = i + dir;
        if (n < 0 || n > 7) { clearInterval(timer); if (dir > 0) w.classList.add("bone"); return; }
        i = n; w.style.fontFamily = FAM(i);
      }, 75);
    };
    link.addEventListener("pointerenter", () => run(1));
    link.addEventListener("pointerleave", () => run(-1));
  })();

  /* ================= 연도 눈금 ================= */
  $("pNow").style.left = `calc(44px + (100% - 44px) * ${((LAST - Y0) / (Y1 - Y0)).toFixed(3)})`;
  $("pNow").textContent = LAST;
  const obsPct = ((LAST - Y0) / (Y1 - Y0)) * 100;
  $("pYear").style.setProperty("--track", `linear-gradient(90deg, var(--melt) 0 ${obsPct}%, var(--heat) ${obsPct}% 100%)`);
  if (innerWidth < 760) { st.size = 40; $("pSize").value = 40; $("pSizeOut").textContent = 40; $("panel").classList.add("collapsed"); $("pMin").textContent = "+"; }

  /* ================= 시작: 글꼴을 모두 불러온 뒤 ================= */
  Promise.all(FY.map((y) => document.fonts.load(`64px "Climate Crisis KR ${y}"`, "녹기전에지금가").catch(() => null))).then(() => {
    build();
    readout();
    // 첫 장면: 1979 → 지금(2026)으로 흘러가며 글자가 사라지고 물결이 커진다
    if (reduce) { st.year = LAST; readout(); }
    else tween = { from: Y0, to: LAST, t0: performance.now() + 600, dur: 4200, ease: true };
    requestAnimationFrame(frame);
  });
})();

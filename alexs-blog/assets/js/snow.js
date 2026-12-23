/* 下雪 + 滚雪球
 * 雪积在卡片顶上；按住积雪拖动就能滚出雪球，越滚越大，
 * 叠起来会变成雪人（会看鼠标、招手、打瞌睡，戳一下会蹦）；双击雪球把它敲碎。 */
(() => {
  'use strict';
  const SURFACES = '.post-entry, .toc, .post-content > blockquote:first-child, .paginav';   // 哪些元素顶上会积雪
  const BIN = 3, FLOOR = 2.5, CAP_MAX = 20, CAP_REST = 11, UNDER = 5, PAD = 6;
  const MAX_BALLS = 10, MAX_R = 46, OVER = 3;

  const load = (s, k) => { try { return JSON.parse(window[s].getItem(k)); } catch { return null; } };
  const save = (s, k, v) => { try { window[s].setItem(k, JSON.stringify(v)); } catch { /* 隐私模式 */ } };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const root = document.documentElement;
  const reading = !!document.querySelector('.post-content');   // 文章页雪下得小一点
  const SCENE = 'snow:' + location.pathname;
  const stored = load('localStorage', 'snow-on');
  let on = stored === null ? !matchMedia('(prefers-reduced-motion: reduce)').matches : !!stored;

  let sky, ctx, layer, W = 0, H = 0, dpr = 1, raf = 0, last = 0, clock = 0;
  let flakes = [], bits = [], balls = [], caps = [];
  let drag = null, poke = null, eatClick = false, lastTap = { t: 0, ball: null };

  const dark = () => root.dataset.theme === 'dark';
  const colors = () => dark()
    ? { snow: '#eef3fb', grain: '#9db4da', edge: 'rgba(200,215,240,.35)', flake: '#b9cbea' }
    : { snow: '#fdfeff', grain: '#c3d2ee', edge: 'rgba(150,172,212,.5)', flake: '#a9c0e4' };

  /* ---------- 颗粒阴影：density(u, v) 返回 0~1 的疏密 ---------- */
  function grain(w, h, color, density) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
    const g = c.getContext('2d'), img = g.createImageData(c.width, c.height), d = img.data;
    const [r, gg, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
    for (let y = 0, i = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, i += 4) {
      const k = density(x / c.width, y / c.height);
      d[i] = r; d[i + 1] = gg; d[i + 2] = b;
      d[i + 3] = Math.random() < k ? 110 + 110 * k : 70 * k;
    }
    g.putImageData(img, 0, 0);
    return c;
  }
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  let ballGrain = null, ballGrainColor = '';
  function ballShade(color) {
    if (ballGrainColor !== color) {
      ballGrainColor = color;
      ballGrain = grain(150, 150, color, (u, v) => {
        const x = u * 2 - 1, y = v * 2 - 1;  // 光从左上来，阴影是右下的月牙
        return .85 * smooth(.72, 1.42, Math.hypot(x + .42, y + .4));
      });
    }
    return ballGrain;
  }

  /* ---------- 卡片顶上的积雪（文档坐标，跟着页面一起滚动） ---------- */
  function freshCap(n) {
    const p = rand(0, 6.3), q = rand(0, 6.3);
    return Array.from({ length: n }, (_, i) =>
      CAP_REST + 3 * Math.sin(i * BIN / 95 + p) + 1.6 * Math.sin(i * BIN / 37 + q));
  }
  function layout() {
    if (!on) return;
    layer.style.height = document.body.offsetHeight + 'px';
    const els = [...document.querySelectorAll(SURFACES)].slice(0, 14);
    caps = caps.filter(c => els.includes(c.el) || (c.cv.remove(), false));
    for (const el of els) {
      const box = el.getBoundingClientRect();
      let c = caps.find(o => o.el === el);
      if (!c) {
        c = { el, cv: document.createElement('canvas'), w: 0, h: [], x: 0, y: 0, seed: rand(0, 6.3) };
        layer.prepend(c.cv);
        caps.push(c);
      }
      const x = box.left + scrollX - OVER, y = box.top + scrollY, w = box.width && getComputedStyle(el).position !== 'sticky' ? box.width + OVER * 2 : 0;
      if (c.w && w) for (const b of balls) if (b.cap === c) {
        b.x = x + (b.x - c.x) * w / c.w; b.y += y - c.y;
      }
      const resized = Math.abs(c.w - w) > .5;
      c.x = x; c.y = y; c.w = w;
      c.cv.style.display = w ? '' : 'none';
      if (!w) continue;
      if (resized || c.dpr !== dpr) {
        const old = c.h, n = Math.ceil(w / BIN) + 1, hh = CAP_MAX + UNDER + PAD * 2;
        c.h = old.length ? Array.from({ length: n }, (_, i) => old[Math.floor(i * old.length / n)]) : freshCap(n);
        c.dpr = dpr; c.theme = null;
        c.cv.width = w * dpr; c.cv.height = hh * dpr;
        c.cv.style.width = w + 'px'; c.cv.style.height = hh + 'px';
      }
      c.cv.style.transform = `translate(${x}px,${y - CAP_MAX - PAD}px)`;
      c.dirty = true;
    }
  }
  const endFade = (c, x) => Math.sqrt(clamp(Math.min(x, c.w - x) / 16, 0, 1));   // 两端收圆
  const topAt = (c, x) => c.y - (c.h[clamp(Math.round((x - c.x) / BIN), 0, c.h.length - 1)] || 0) * endFade(c, x - c.x);
  const over = (c, x) => c.w && x > c.x && x < c.x + c.w;

  function heap(c, x, amount, spread) {
    const k = Math.round((x - c.x) / BIN);
    for (let i = k - spread; i <= k + spread; i++)
      if (i >= 0 && i < c.h.length) c.h[i] = Math.min(CAP_MAX, c.h[i] + amount * (1 - Math.abs(i - k) / (spread + 1)));
    c.dirty = true;
  }
  function relaxCap(c) {                     // 太陡的雪会慢慢塌下来
    for (let i = 1; i < c.h.length; i++) {
      const d = c.h[i] - c.h[i - 1], over = Math.abs(d) - 1.1;
      if (over > .02) { const m = over * .25 * Math.sign(d); c.h[i] -= m; c.h[i - 1] += m; c.dirty = true; }
    }
  }
  function drawCap(c, col) {
    if (c.theme !== col.grain) {
      c.theme = col.grain;
      c.tex = grain(c.w, CAP_MAX + UNDER + PAD * 2, col.grain, (u, v) => {
        const x = u * c.w;                   // 一段一段的阴影，右端最重
        const patch = .5 + .5 * Math.sin(x / 88 + c.seed) * Math.sin(x / 41 + c.seed * 2);
        return clamp(.5 * smooth(.45, .95, patch) * smooth(.25, .75, v) + .1 * v
          + .6 * smooth(c.w - 42, c.w - 6, x + v * 14), 0, .85);
      });
    }
    const g = c.cv.getContext('2d'), base = CAP_MAX + PAD, n = c.h.length;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, c.w, base + UNDER + PAD);
    g.beginPath();
    const pts = [];
    for (let i = 0; i < n; i++) {
      const x = clamp(i * BIN, 1, c.w - 1);
      pts.push([x, base - c.h[i] * endFade(c, x)]);
    }
    for (let i = n - 1; i >= 0; i--) {       // 雪的下沿微微起伏，压住卡片边框
      const x = clamp(i * BIN, 1, c.w - 1);
      pts.push([x, base + (2.4 + 1.6 * Math.sin(x / 53 + c.seed)) * endFade(c, x)]);
    }
    g.moveTo(...pts[0]);
    for (let i = 1; i < pts.length - 1; i++) // 用曲线连起来，边缘才柔和
      g.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    g.closePath();
    g.fillStyle = col.snow; g.fill();
    g.globalCompositeOperation = 'source-atop';
    g.drawImage(c.tex, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = col.edge; g.lineWidth = .8; g.stroke();
    c.dirty = false;
  }

  /* ---------- 雪花 ---------- */
  const newFlake = anywhere => ({
    x: rand(-20, W + 20), y: anywhere ? rand(-H * .2, H) : rand(-40, -5),
    r: rand(1.1, 2.3), v: rand(24, 58), p: rand(0, 6.3), a: rand(0, 3.1), s: rand(-.8, .8), o: rand(.7, 1),
  });
  const flakeCount = () => Math.round(clamp(W * H / 14000, 26, 100) * (reading ? .55 : 1));

  function stepFlakes(dt) {
    const want = flakeCount();
    while (flakes.length < want) flakes.push(newFlake(false));
    flakes.length = want;
    const wind = Math.sin(clock * .13) * 12;
    flakes.forEach((f, i) => {
      const was = f.y + scrollY;
      f.y += f.v * dt;
      f.x += (wind + Math.sin(clock + f.p) * 12) * dt;
      f.a += f.s * dt;
      const x = f.x + scrollX, y = f.y + scrollY;
      const c = caps.find(c => over(c, x) && y >= topAt(c, x) && was < topAt(c, x) + 5);
      if (c) heap(c, x, f.r * .8, 5);
      if (c || f.y > H + 8) flakes[i] = newFlake(false);
    });
  }
  function drawFlakes(col) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = col.flake;
    for (const f of flakes) {                // 不规则的小碎粒：两个椭圆叠在一起
      ctx.globalAlpha = f.o * (.35 + .65 * smooth(0, H * .15, f.y));
      const c = Math.cos(f.a), s = Math.sin(f.a);
      ctx.beginPath();
      ctx.ellipse(f.x, f.y, f.r * 1.3, f.r * .8, f.a, 0, 6.2832);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(f.x + c * f.r * .6 - s * f.r * .5, f.y + s * f.r * .6 + c * f.r * .5, f.r * .75, f.r * .6, f.a + 1, 0, 6.2832);
      ctx.fill();
    }
    for (const p of bits) {
      ctx.globalAlpha = Math.min(1, p.t * 3);
      ctx.beginPath(); ctx.arc(p.x - scrollX, p.y - scrollY, p.r, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function burst(x, y, n, speed) {
    for (let i = 0; i < n && bits.length < 140; i++) {
      const a = rand(-Math.PI, 0);
      bits.push({ x, y, vx: Math.cos(a) * rand(.2, 1) * speed, vy: Math.sin(a) * rand(.3, 1) * speed, r: rand(.8, 2.4), t: rand(.4, .9) });
    }
  }

  /* ---------- 雪球 ---------- */
  function makeBall(x, y, r) {
    const cv = document.createElement('canvas');
    layer.append(cv);
    return { x, y, r, cv, a: 0, vx: 0, vy: 0, on: null, off: 0, ov: 0, cap: null, still: false, sq: 0, sv: 0, m: null,
      lumps: Array.from({ length: 6 }, () => [rand(0, 6.28), rand(.15, .7), rand(.05, .11)]) };
  }
  const childOf = b => balls.find(o => o.on === b);
  const baseOf = b => { while (b.on) b = b.on; return b; };
  const drop = b => { b.on = null; b.still = false; };
  const letGo = b => { const c = childOf(b); if (c) { drop(c); letGo(c); } };
  function remove(b) { letGo(b); b.cv.remove(); balls.splice(balls.indexOf(b), 1); }

  // 雪球正下方的那块积雪；球心还在雪面以上才算
  function support(b, fromY) {
    let best = null, y = Infinity;
    for (const c of caps) {
      if (!over(c, b.x)) continue;
      const f = topAt(c, b.x) - b.r * .92;
      if (fromY <= f + b.r * .8 + 6 && f < y) { best = c; y = f; }
    }
    return { cap: best, y };
  }
  function crumble(b) {
    const s = support(b, b.y);
    burst(b.x, b.y, 14 + b.r * .6, 110 + b.r * 2);
    if (s.cap) heap(s.cap, b.x, Math.min(9, b.r * .3), Math.ceil(b.r * 1.6 / BIN));
    remove(b);
  }
  function gather(b, c, dx) {                // 滚过的地方雪被粘走，雪球变大
    const half = Math.max(2, Math.round(b.r * .5 / BIN)), k = Math.round((b.x - c.x) / BIN);
    let area = 0;
    for (let i = k - half; i <= k + half; i++) {
      if (i < 0 || i >= c.h.length) continue;
      const take = Math.max(0, c.h[i] - FLOOR) * Math.min(.45, Math.abs(dx) * .03);
      c.h[i] -= take; area += take * BIN;
    }
    if (area > .01) c.dirty = true;
    b.r = Math.min(MAX_R, Math.sqrt(b.r * b.r + area * .95 / Math.PI));
  }

  function stepBalls(dt) {
    if (drag) {
      const b = drag.ball, ox = b.x, oy = b.y;
      const tx = clamp(drag.x + scrollX + drag.dx, b.r, W - b.r), ty = drag.y + scrollY + drag.dy;
      const steps = clamp(Math.ceil(Math.abs(tx - ox) / 8), 1, 30);
      for (let i = 1; i <= steps; i++) {
        const px = b.x;
        b.x = ox + (tx - ox) * i / steps;
        const s = support(b, b.y);
        const y = oy + (ty - oy) * i / steps;
        b.cap = null;
        if (s.cap && y > s.y - 2) {
          b.cap = s.cap;
          if (!childOf(b)) {                 // 顶着雪人的底座是推着走，不滚
            b.a += (b.x - px) / b.r;
            gather(b, s.cap, b.x - px);
          }
          b.y = topAt(s.cap, b.x) - b.r * .92;
        } else b.y = y;
      }
      const dx = b.x - ox;
      if (b.cap && Math.abs(dx) > 4 && Math.random() < .35) burst(b.x - Math.sign(dx) * b.r * .6, b.y + b.r * .7, 1, 50);
      b.vx = b.vx * .7 + dx / dt * .3;
      b.vy = b.vy * .7 + (b.y - oy) / dt * .3;
    }
    for (const b of [...balls]) {
      if (drag && drag.ball === b) continue;
      if (b.on) {                            // 叠在别的雪球上
        const o = b.on, d = (o.r + b.r) * .86, ox = b.x;
        // 像装了弹簧：底座一动，上面就晃
        b.ov += (-b.off * 190 - b.ov * 9) * dt;
        b.off = clamp(b.off + b.ov * dt - (o.x - (b.ox ?? o.x)) * .35, -o.r * .5, o.r * .5);
        b.ox = o.x;
        b.a -= Math.atan2(Math.sin(b.a), Math.cos(b.a)) * Math.min(1, dt * 7);
        b.x = o.x + b.off;
        b.vx = (b.x - ox) / dt;
        const rest = o.y + o.r * .3 * o.sq - Math.sqrt(Math.max(1, d * d - b.off * b.off));
        b.y += (rest - b.y) * Math.min(1, dt * 34);
        continue;
      }
      const from = b.y;
      b.vy += 1600 * dt;
      b.vx *= Math.exp(-dt * (b.still ? 5 : .4));
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * .4; }
      if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * .4; }

      for (const o of balls) {
        if (o === b || baseOf(o) === b || (drag && drag.ball === o)) continue;
        const dx = b.x - o.x, dy = b.y - o.y, sum = (b.r + o.r) * .92;
        if (dx * dx + dy * dy > sum * sum) continue;
        if (!b.still && dy < -sum * .4 && b.vy > 0 && Math.abs(dx) < o.r * .75 &&
            b.r < o.r * 1.35 && !childOf(o) && !childOf(b)) {
          b.on = o; b.off = dx; b.ov = 0; b.ox = o.x; b.vx = b.vy = 0; b.cap = null; b.sv = 5; o.sv = 4;
          burst(b.x, b.y + b.r * .8, 6, 80);
          break;
        }
        const push = (dx >= 0 ? 1 : -1) * Math.min(6, sum - Math.hypot(dx, dy));
        b.x += push * .5; b.a += push * .5 / b.r; b.vx += push * 4;
        if (!o.on) { o.x -= push * .3; o.a -= push * .3 / o.r; }
      }
      if (b.on) continue;
      const s = support(b, Math.min(from, b.y));
      if (s.cap && b.y >= s.y) {
        if (b.vy > 320) burst(b.x, b.y + b.r * .8, clamp(b.vy / 90, 4, 14), 100);
        if (b.vy > 140) for (let c = b; c; c = childOf(c)) c.sv = Math.min(7, b.vy / 75);   // 落地压扁一下
        b.y = s.y; b.vy = 0; b.still = true; b.cap = s.cap;
        b.a += b.vx * dt / b.r;
      } else if (!s.cap || b.y < s.y - 4) { b.still = false; b.cap = null; }
      // 从卡片边上掉出屏幕就没了
      if (b.y - b.r > Math.max(scrollY + H, 0) + 60 && !s.cap) remove(b);
    }
  }

  /* ---------- 雪人的小动作 ---------- */
  const ptr = { x: 0, y: 0, t: -6 };         // 最近一次鼠标/手指的位置（文档坐标）
  const newMood = () => ({ blink: rand(1, 4), wave: rand(.8, 2), waving: 0, hop: rand(9, 18), lx: 0, ly: 0, joy: 0, tilt: 0, tail: 0 });
  function hop(b) { const o = baseOf(b); if (o.still && !(drag && drag.ball === o)) { o.vy = -330; o.still = false; o.y -= 5; } }
  function live(b, dt) {
    b.sv += (-b.sq * 260 - b.sv * 13) * dt;  // 压扁回弹
    b.sq = clamp(b.sq + b.sv * dt, -.25, .3);
    if (!b.on || childOf(b)) { if (!b.on) b.m = null; return; }
    const m = b.m || (b.m = newMood()), base = baseOf(b), held = drag && drag.ball === base;
    const idle = clock - ptr.t;
    m.asleep = idle > 45 && !held && !m.joy;
    m.held = held && !base.cap;
    let tx = 0, ty = 0;                      // 看鼠标；没有鼠标就看附近的雪花
    if (idle < 5) { tx = ptr.x - b.x; ty = ptr.y - b.y; }
    else {
      let best = 220;
      for (const f of flakes) {
        const dx = f.x + scrollX - b.x, dy = f.y + scrollY - b.y, d = Math.hypot(dx, dy);
        if (dy < 10 && d < best) { best = d; tx = dx; ty = dy; }
      }
    }
    const d = Math.hypot(tx, ty) || 1, near = Math.min(1, d / 40), k = Math.min(1, dt * 6);
    m.lx += (tx / d * near - m.lx) * k; m.ly += (ty / d * near - m.ly) * k;
    m.tilt += (clamp(-b.off / b.r * .9 + m.lx * .1 + Math.sin(clock * 1.3) * .035, -.45, .45) - m.tilt) * Math.min(1, dt * 9);
    m.tail += (clamp(-b.vx / 260, -1, 1) - m.tail) * Math.min(1, dt * 7);
    if ((m.blink -= dt) < -.13) m.blink = Math.random() < .2 ? .12 : rand(1.6, 5);
    m.joy = Math.max(0, m.joy - dt);
    m.waving = Math.max(0, m.waving - dt);
    if (m.asleep) return;
    if (idle < 1 && Math.hypot(ptr.x - b.x, ptr.y - b.y) < 130 && !m.greeted) { m.greeted = true; m.waving = 1.8; }
    if (idle > 8) m.greeted = false;
    if ((m.wave -= dt) < 0) { m.waving = 1.6; m.wave = rand(7, 14); }
    if ((m.hop -= dt) < 0) { if (!held) hop(b); m.hop = rand(12, 26); }
  }

  function drawBall(b, col) {
    const child = childOf(b), head = !!b.on && !child;
    const body = !!child && !childOf(child);     // 头下面那一节：胳膊和扣子
    const m = head ? b.m : body ? child.m : null;
    const r = b.r, s = Math.ceil(r * (m ? 2.5 : 1.3) + 4);
    const key = m ? NaN : [r.toFixed(1), b.a.toFixed(2), b.sq.toFixed(2), col.grain, dpr].join();
    if (key !== b.key) {
      b.key = key; b.s = s;
      const px = Math.ceil(s * 2 * dpr);
      if (b.cv.width !== px) { b.cv.width = b.cv.height = px; b.cv.style.width = b.cv.style.height = s * 2 + 'px'; }
      const g = b.cv.getContext('2d');
      const dot = (x, y, q) => { g.beginPath(); g.arc(x, y, q, 0, 6.2832); g.fill(); };
      const breath = m ? Math.sin(clock * (m.asleep ? 1.2 : 2.1) + (head ? .7 : 0)) * .016 : 0;
      const sy = 1 - b.sq * .6 + breath, sx = 1 + b.sq * .5 - breath;
      g.setTransform(dpr, 0, 0, dpr, s * dpr, s * dpr);
      g.clearRect(-s, -s, s * 2, s * 2);
      g.translate(0, r); g.scale(sx, sy); g.translate(0, -r);
      if (body && m) drawArms(g, r, m);
      if (head && m) { g.translate(0, r * .7); g.rotate(m.tilt); g.translate(0, -r * .7); }
      g.save();
      g.beginPath();                         // 轮廓略微不圆，像手滚出来的
      for (let i = 0; i <= 48; i++) {
        const t = i / 48 * 6.2832, q = r * (1 + .012 * Math.sin(3 * (t - b.a)) + .008 * Math.sin(5 * (t - b.a) + 1));
        g.lineTo(Math.cos(t) * q, Math.sin(t) * q);
      }
      g.closePath();
      g.fillStyle = col.snow; g.fill();
      g.strokeStyle = col.edge; g.lineWidth = .8; g.stroke();
      g.clip();
      g.fillStyle = col.grain; g.globalAlpha = .22;   // 表面的小坑，滚动时能看出在转
      for (const [a, d, q] of b.lumps) {
        g.beginPath();
        g.ellipse(Math.cos(a + b.a) * d * r, Math.sin(a + b.a) * d * r, q * r, q * r * .55, a + b.a + 1.57, 0, 6.2832);
        g.fill();
      }
      g.globalAlpha = 1;
      g.drawImage(ballShade(col.grain), -r * 1.03, -r * 1.03, r * 2.06, r * 2.06);
      g.restore();
      g.fillStyle = '#2f3440';
      if (body) for (const k of [-.1, .3]) dot(m ? m.lx * r * .06 : 0, r * k, Math.max(1.2, r * .075));
      if (head && m) { drawFace(g, r, m, dot); drawScarf(g, r, m); }
    }
    b.cv.style.transform = `translate(${b.x - b.s}px,${b.y - b.s}px)`;
  }

  function drawArms(g, r, m) {
    g.strokeStyle = dark() ? '#b08c67' : '#7f5b3c';
    g.lineCap = g.lineJoin = 'round';
    for (const d of [-1, 1]) {
      let a = .5 + Math.sin(clock * 1.7 + d) * .06;            // 抬起的角度
      if (m.held) a = 1.15 + Math.sin(clock * 22 + d) * .16;   // 被拎起来：举手乱晃
      else if (m.joy) a = 1.2 + Math.sin(clock * 14) * .15;
      else if (m.asleep) a = -.45;
      else if (d > 0 && m.waving) a = 1.0 + Math.sin(clock * 11) * .38;
      const x = d * r * .84, y = -r * .22, l = r * .95;
      const ex = x + d * Math.cos(a * .6) * l * .5, ey = y - Math.sin(a * .6) * l * .5;
      const hx = ex + d * Math.cos(a) * l * .55, hy = ey - Math.sin(a) * l * .55;
      g.lineWidth = Math.max(1.5, r * .08);
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(ex, ey, hx, hy); g.stroke();
      g.lineWidth = Math.max(1.2, r * .06);
      for (const k of [-.6, .05, .7]) {
        g.beginPath(); g.moveTo(hx, hy);
        g.lineTo(hx + d * Math.cos(a + k) * r * .26, hy - Math.sin(a + k) * r * .26); g.stroke();
      }
    }
  }
  function drawFace(g, r, m, dot) {
    const fx = m.lx * r * .16, fy = m.ly * r * .12 - r * .04;  // 整张脸跟着视线转
    const shut = m.asleep || m.blink < 0, happy = m.joy > 0;
    g.lineCap = 'round';
    for (const d of [-1, 1]) {
      const x = fx + d * r * .34, y = fy - r * .2;
      if (happy || shut) {
        g.strokeStyle = '#2f3440'; g.lineWidth = Math.max(1.3, r * .08);
        g.beginPath();
        if (happy) g.arc(x, y + r * .06, r * .12, Math.PI * 1.1, Math.PI * 1.9);
        else g.arc(x, y - r * .05, r * .12, Math.PI * .15, Math.PI * .85);
        g.stroke();
      } else {
        const q = r * (m.held ? .15 : .12);
        g.fillStyle = '#2f3440';
        g.beginPath(); g.ellipse(x, y, q, q * 1.18, 0, 0, 6.2832); g.fill();
        g.fillStyle = '#fff'; dot(x + m.lx * q * .3 + q * .28, y + m.ly * q * .3 - q * .4, q * .36);
      }
    }
    g.fillStyle = 'rgba(242,140,130,.38)';   // 冻红的脸蛋
    for (const d of [-1, 1]) { g.beginPath(); g.ellipse(fx + d * r * .56, fy + r * .12, r * .15, r * .09, 0, 0, 6.2832); g.fill(); }
    const my = fy + r * .36;
    if (m.held) { g.fillStyle = '#5a2f36'; g.beginPath(); g.ellipse(fx, my + r * .06, r * .1, r * .14, 0, 0, 6.2832); g.fill(); }
    else if (happy) {
      g.fillStyle = '#5a2f36'; g.beginPath(); g.arc(fx, my - r * .06, r * .2, 0, Math.PI); g.closePath(); g.fill();
    } else {
      g.strokeStyle = '#2f3440'; g.lineWidth = Math.max(1.2, r * .06);
      g.beginPath(); g.arc(fx, my - r * .16, r * (m.asleep ? .12 : .22), Math.PI * .22, Math.PI * .78); g.stroke();
    }
    const nx = fx * 1.3, ny = fy + r * .08, side = clamp(m.lx * 1.6, -1, 1) || .1;   // 胡萝卜鼻子指向看的方向
    const tx = nx + side * r * .5, ty = ny + r * (.1 + m.ly * .12), a = Math.atan2(ty - ny, tx - nx) + Math.PI / 2, w = r * .12;
    g.fillStyle = '#ee7d2b';
    g.beginPath(); g.moveTo(nx + Math.cos(a) * w, ny + Math.sin(a) * w);
    g.lineTo(tx, ty); g.lineTo(nx - Math.cos(a) * w, ny - Math.sin(a) * w);
    g.arc(nx, ny, w, a + Math.PI, a, side < 0); g.closePath(); g.fill();
  }
  function drawScarf(g, r, m) {              // 围巾尾巴会被风和速度带起来
    const y = r * .78, flap = m.tail * 1.1 + Math.sin(clock * 2.4) * .1 + .18;
    g.strokeStyle = '#d8433b'; g.lineCap = 'round';
    g.lineWidth = r * .3;
    g.beginPath(); g.moveTo(-r * .62, y - r * .06); g.quadraticCurveTo(0, y + r * .3, r * .62, y - r * .06); g.stroke();
    const x0 = r * .34, y0 = y + r * .1, l = r * .72;
    const x1 = x0 + Math.sin(flap) * l * .5, y1 = y0 + Math.cos(flap) * l * .5;
    const f2 = flap + m.tail * .5 + Math.sin(clock * 3.1 + 1) * .14;
    const x2 = x1 + Math.sin(f2) * l * .5, y2 = y1 + Math.cos(f2) * l * .5;
    g.lineWidth = r * .25; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x1, y1, x2, y2); g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = r * .07;   // 白条纹
    const px = Math.cos(f2) * r * .125, py = -Math.sin(f2) * r * .125, qx = x1 + (x2 - x1) * .55, qy = y1 + (y2 - y1) * .55;
    g.beginPath(); g.moveTo(qx - px, qy - py); g.lineTo(qx + px, qy + py); g.stroke();
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = clamp((t - last) / 1000, .001, .033);
    last = t; clock += dt;
    stepFlakes(dt);
    stepBalls(dt);
    for (const b of balls) live(b, dt);
    for (const c of caps) {
      if (!c.w) continue;
      // 被滚走的地方会慢慢重新积起来
      if ((c.t = (c.t || 0) + dt) > .25) {
        for (let i = 0; i < c.h.length; i++) if (c.h[i] < CAP_REST - 2) { c.h[i] += c.t * .3; c.dirty = true; }
        c.t = 0;
      }
      relaxCap(c);
    }
    for (const p of bits) { p.vy += 500 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.t -= dt; }
    bits = bits.filter(p => p.t > 0);

    const col = colors();
    drawFlakes(col);
    for (const c of caps) {
      const near = c.y > scrollY - 60 && c.y < scrollY + H + 60;
      if (c.w && near && (c.dirty || c.theme !== col.grain)) drawCap(c, col);
    }
    for (const b of balls) drawBall(b, col);
  }

  /* ---------- 鼠标 / 触屏 ---------- */
  const ballAt = (x, y) => [...balls].reverse().find(b => Math.hypot(b.x - x, b.y - y) < Math.max(b.r, 14));
  const capAt = (x, y, slack) => caps.find(c => over(c, x) && y > topAt(c, x) - slack && y < c.y + 5);

  function down(e) {
    eatClick = false;
    if (!on || drag || poke || e.button || !e.isPrimary || e.clientX >= W) return;
    const x = e.clientX + scrollX, y = e.clientY + scrollY, now = performance.now();
    let b = ballAt(x, y);
    if (b && b.on === null && !childOf(b) && lastTap.ball === b && now - lastTap.t < 350) {
      crumble(b); lastTap.ball = null; eatClick = true; e.preventDefault(); return;
    }
    if (!b) {
      const c = capAt(x, y, e.pointerType === 'touch' ? 10 : 4);
      if (!c) return;
      if (balls.length >= MAX_BALLS) crumble(balls.find(o => !o.on && !childOf(o)) || balls[0]);
      b = makeBall(x, topAt(c, x) - 7, 8);
      b.cap = c;
      balls.push(b);
    }
    lastTap = { t: now, ball: b };
    eatClick = true;
    e.preventDefault();
    if (b.on || childOf(b)) {
      poke = { ball: b, id: e.pointerId, x: e.clientX, y: e.clientY };
      root.classList.add('snow-grabbing');
    } else grab(b, { id: e.pointerId, x: e.clientX, y: e.clientY }, x, y);
  }
  function grab(b, at, x, y) {
    drop(b);                                 // 拎底座会带着整个雪人走，拎头才会拆开
    for (let c = b; c; c = childOf(c)) layer.append(c.cv);
    b.vx = b.vy = 0;
    ptr.x = x; ptr.y = y; ptr.t = clock;
    drag = { ball: b, id: at.id, x: at.x, y: at.y, dx: b.x - x, dy: b.y - y };
    root.classList.add('snow-grabbing');
  }
  function move(e) {
    if (!on) return;
    ptr.x = e.clientX + scrollX; ptr.y = e.clientY + scrollY; ptr.t = clock;
    if (poke && e.pointerId === poke.id) {   // 真的拖动了才算拎起来，否则只是戳一下
      if (Math.hypot(e.clientX - poke.x, e.clientY - poke.y) < 5) return;
      const p = poke; poke = null; grab(p.ball, p, p.x + scrollX, p.y + scrollY);
    }
    if (drag) { if (e.pointerId === drag.id) { drag.x = e.clientX; drag.y = e.clientY; } return; }
    if (e.pointerType !== 'mouse') return;
    const x = e.clientX + scrollX, y = e.clientY + scrollY;
    root.classList.toggle('snow-grab', !!(ballAt(x, y) || capAt(x, y, 4)));
  }
  function up(e) {
    if (poke && e.pointerId === poke.id) {   // 戳雪人：开心地蹦一下
      let h = poke.ball; while (childOf(h)) h = childOf(h);
      if (e.type === 'pointerup') { if (h.m) { h.m.joy = 1.3; h.m.hop = rand(12, 26); } hop(h); }
      poke = null;
      root.classList.remove('snow-grabbing');
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const b = drag.ball;
    b.vx = clamp(b.vx, -700, 700); b.vy = clamp(b.vy, -800, 800);
    if (b.cap) b.vx *= .4;
    drag = null;
    root.classList.remove('snow-grabbing');
  }
  addEventListener('pointerdown', down, true);
  addEventListener('pointermove', move, { passive: true });
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  addEventListener('mousedown', e => { if (drag || poke) e.preventDefault(); }, true); // 不要选中文字
  addEventListener('dragstart', e => { if (drag || poke) e.preventDefault(); }, true);
  addEventListener('touchstart', e => { if ((drag || poke) && e.cancelable) e.preventDefault(); }, { passive: false, capture: true });
  addEventListener('click', e => {           // 滚雪球时别误点进文章
    if (eatClick && e.detail) { e.preventDefault(); e.stopPropagation(); }
    eatClick = false;
  }, true);

  /* ---------- 开关、尺寸、刷新后保留 ---------- */
  function resize() {
    if (!on) return;
    const w = root.clientWidth, h = innerHeight, d = Math.min(devicePixelRatio || 1, 2);
    if (w !== W || h !== H || d !== dpr) {
      W = w; H = h; dpr = d;
      sky.width = W * dpr; sky.height = H * dpr;
      sky.style.width = W + 'px'; sky.style.height = H + 'px';
    }
    layout();
  }
  function persist() {
    if (!on || !W) return;
    save('sessionStorage', SCENE, {
      caps: caps.map(c => c.h.map(h => Math.round(h * 10) / 10)),
      balls: balls.map(b => {
        let base = b; while (base.on) base = base.on;
        const i = caps.indexOf(base.cap), c = caps[i];
        return c && c.w ? { i, x: (b.x - c.x) / c.w, y: b.y - c.y, r: b.r, on: balls.indexOf(b.on) } : null;
      }),
    });
  }
  function restore() {
    const s = load('sessionStorage', SCENE);
    if (!s || !Array.isArray(s.caps) || !Array.isArray(s.balls)) {
      const c = caps[0];
      if (c && c.w && document.querySelector('.hero')) {     // 首页第一次打开，先站一个雪人
        const x = c.x + c.w * .8, body = makeBall(x, topAt(c, x) - 29 * .92, 29);
        const head = makeBall(x, body.y - 43, 21);
        body.cap = c; body.still = true; head.on = body;
        balls = [body, head];
      }
      return;
    }
    caps.forEach((c, i) => { const o = s.caps[i]; if (o && o.length) c.h = c.h.map((_, k) => o[Math.floor(k * o.length / c.h.length)]); });
    const made = s.balls.map(b => {
      const c = b && caps[b.i];
      if (!c || !c.w) return null;
      const n = makeBall(c.x + b.x * c.w, c.y + b.y, b.r);
      n.cap = c;
      return n;
    });
    s.balls.forEach((b, i) => { if (made[i]) made[i].on = made[b.on] || null; });
    balls = made.filter(Boolean);
  }
  function start() {
    const first = !sky;
    if (first) {
      sky = document.createElement('canvas');
      sky.className = 'snow-sky';
      ctx = sky.getContext('2d');
      layer = document.createElement('div');
      layer.className = 'snow-layer';
      for (const el of [sky, layer]) el.setAttribute('aria-hidden', 'true');
      document.body.append(layer, sky);
    }
    sky.style.display = layer.style.display = '';
    resize();
    if (first) { restore(); new ResizeObserver(resize).observe(document.body); }
    if (!flakes.length) flakes = Array.from({ length: flakeCount() }, () => newFlake(true));
    cancelAnimationFrame(raf);
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    cancelAnimationFrame(raf);
    drag = poke = null;
    root.classList.remove('snow-grab', 'snow-grabbing');
    if (sky) sky.style.display = layer.style.display = 'none';
  }
  addEventListener('resize', resize);
  addEventListener('load', resize);
  addEventListener('pagehide', persist);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'theme-toggle snow-toggle';
  btn.title = '下雪开关';
  btn.setAttribute('aria-label', '下雪');
  btn.setAttribute('aria-pressed', on);
  btn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M3.300 7l17.400 10M20.700 7L3.300 17M9 4l3 3 3-3M9 20l3-3 3 3"/></svg>';
  btn.addEventListener('click', () => {
    on = !on;
    btn.setAttribute('aria-pressed', on);
    save('localStorage', 'snow-on', on);
    on ? start() : stop();
  });
  document.querySelector('.logo-switches')?.append(btn);
  if (on) start();
})();

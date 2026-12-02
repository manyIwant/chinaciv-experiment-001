// PROTOTYPE A — Interactive Topographic Network Canvas & Direct-Manipulation Controller
// Zero V7 code. Drag directly from City A to City B to lay Power / Freight / Commute corridors,
// watch real-time animated flow packets, spot crimson overloaded bottlenecks, and rebalance Hainan's network!
import {
  LINK_TYPES, CITY_ROLES, createNetworkSim, addLink, upgradeLink, removeLink, setCityRole,
  stepNetworkMonth, summaryOfNetwork, linkCost, haversineKm, terrainFactor,
} from "./sim.js";

const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");
const inspectorEl = document.getElementById("inspector");
const alertsEl = document.getElementById("alerts");
const kpisEl = document.getElementById("kpis");
const clockYrEl = document.getElementById("clock-yr");
const toastEl = document.getElementById("toast");

let data = null;
let sim = null;
let tool = "power"; // power | freight | commute | inspect
let layerFilter = "all"; // all | power | freight | commute
let speed = 1; // 0, 1, 3, 8 months per ~1.8s
let selected = null; // { kind: "city", idx } | { kind: "link", id }
let drag = null; // { fromIdx, x, y, hoverIdx }
let hoverCity = -1;
let hoverLink = -1;
let pulseTarget = null; // { kind, idx/id, until }
let accumMs = 0;
let lastTs = performance.now();
let animPhase = 0;
let terrainCanvas = null;

// Screen projection fitting Hainan Island cleanly with generous breathing room
const proj = { x0: 0, y0: 0, scale: 1, minLon: 108.45, maxLon: 111.25, minLat: 18.02, maxLat: 20.28 };
function updateProjection() {
  const W = innerWidth, H = innerHeight;
  const padX = Math.max(48, W * 0.08);
  const padTop = 92, padBot = 86;
  const lonSpan = (proj.maxLon - proj.minLon) * Math.cos(19.15 * Math.PI / 180);
  const latSpan = proj.maxLat - proj.minLat;
  proj.scale = Math.min((W - padX * 2) / lonSpan, (H - padTop - padBot) / latSpan);
  const drawW = lonSpan * proj.scale;
  const drawH = latSpan * proj.scale;
  proj.x0 = (W - drawW) / 2;
  proj.y0 = padTop + (H - padTop - padBot - drawH) / 2;
  buildTerrainBackdrop();
}

function toScreen(lon, lat) {
  const x = proj.x0 + (lon - proj.minLon) * Math.cos(19.15 * Math.PI / 180) * proj.scale;
  const y = proj.y0 + (proj.maxLat - lat) * proj.scale;
  return [x, y];
}

let toastTimer = 0;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}

/** Pre-render smooth topographic Hainan relief + elevation shading + natural rivers (NO HEXES!). */
function buildTerrainBackdrop() {
  if (!data) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = innerWidth, H = innerHeight;
  terrainCanvas = document.createElement("canvas");
  terrainCanvas.width = Math.round(W * dpr);
  terrainCanvas.height = Math.round(H * dpr);
  const g = terrainCanvas.getContext("2d");
  g.scale(dpr, dpr);

  // Deep ocean bathymetry gradient
  const bg = g.createRadialGradient(W * 0.5, H * 0.48, 40, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
  bg.addColorStop(0, "#102736");
  bg.addColorStop(0.55, "#0c1b28");
  bg.addColorStop(1, "#08111a");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Subtle lat/lon cartographic graticule
  g.strokeStyle = "rgba(128, 174, 200, 0.06)";
  g.lineWidth = 1;
  for (let lon = 108.5; lon <= 111.5; lon += 0.5) {
    const [x] = toScreen(lon, 19);
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke();
  }
  for (let lat = 18.0; lat <= 20.5; lat += 0.5) {
    const [, y] = toScreen(109.5, lat);
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
  }

  // Smooth coastline path
  const traceCoast = () => {
    g.beginPath();
    data.coastline.forEach(([lon, lat], i) => {
      const [x, y] = toScreen(lon, lat);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    g.closePath();
  };

  // Shallow coastal shelf glow
  g.save();
  traceCoast();
  g.strokeStyle = "rgba(68, 184, 196, 0.16)";
  g.lineWidth = 22;
  g.lineJoin = "round";
  g.stroke();
  g.strokeStyle = "rgba(92, 212, 214, 0.22)";
  g.lineWidth = 7;
  g.stroke();
  g.restore();

  // Clip interior topographic relief & land cover from real 72x60 terrain cells
  g.save();
  traceCoast();
  g.clip();
  g.fillStyle = "#19302a";
  g.fillRect(0, 0, W, H);

  const { w: gw, h: gh, cells } = data.grid;
  const { minLon, maxLon, minLat, maxLat } = data.bbox;
  const cw = ((maxLon - minLon) / gw) * Math.cos(19.15 * Math.PI / 180) * proj.scale + 1.4;
  const ch = ((maxLat - minLat) / gh) * proj.scale + 1.4;
  for (let gy = 0; gy < gh; gy++) {
    const lat = maxLat - ((gy + 0.5) / gh) * (maxLat - minLat);
    for (let gx = 0; gx < gw; gx++) {
      const cell = cells[gy * gw + gx];
      if (!cell) continue;
      const [elev, crop, forest] = cell;
      const lon = minLon + ((gx + 0.5) / gw) * (maxLon - minLon);
      const [sx, sy] = toScreen(lon, lat);
      // Hypsometric relief: warm lowland plains → deep emerald rainforest → sunlit highland ridge
      const eNorm = Math.min(1, elev / 1400);
      const r = Math.round(28 + (1 - forest / 100) * 18 + eNorm * 46);
      const gr = Math.round(56 + (forest / 100) * 28 + eNorm * 28);
      const b = Math.round(44 + eNorm * 14);
      g.fillStyle = `rgb(${r},${gr},${b})`;
      g.fillRect(sx - cw / 2, sy - ch / 2, cw, ch);
      if (elev > 520) {
        g.fillStyle = `rgba(210, 232, 206, ${Math.min(0.22, (elev - 520) / 3800)})`;
        g.fillRect(sx - cw / 2, sy - ch / 2, cw, ch);
      }
    }
  }

  // Natural rivers
  g.strokeStyle = "rgba(86, 184, 236, 0.34)";
  g.lineWidth = 1.8;
  g.lineCap = "round";
  for (const rv of data.rivers) {
    g.beginPath();
    rv.pts.forEach(([lon, lat], i) => {
      const [x, y] = toScreen(lon, lat);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    g.stroke();
  }

  // Wuzhishan highland label watermark
  const [wx, wy] = toScreen(109.64, 18.88);
  g.fillStyle = "rgba(220, 238, 224, 0.24)";
  g.font = "600 11px -apple-system, 'PingFang SC', sans-serif";
  g.textAlign = "center";
  g.fillText("▲ 五指山生态屏障（穿越造价 ×2.1）", wx, wy);
  g.restore();

  // Crisp island shoreline stroke
  traceCoast();
  g.strokeStyle = "rgba(156, 224, 218, 0.52)";
  g.lineWidth = 1.5;
  g.stroke();
}

function hitCity(mx, my) {
  for (let i = 0; i < sim.cities.length; i++) {
    const c = sim.cities[i];
    const [x, y] = toScreen(c.lon, c.lat);
    const r = Math.max(15, 8 + Math.sqrt(c.pop) * 1.15);
    if (Math.hypot(mx - x, my - y) <= r + 4) return i;
  }
  return -1;
}

function linkOffsetPx(type) {
  return type === "power" ? -5 : type === "freight" ? 0 : 5;
}

function hitLink(mx, my) {
  let best = -1, bestD = 12;
  for (const l of sim.links) {
    if (layerFilter !== "all" && l.type !== layerFilter) continue;
    const [ax, ay] = toScreen(sim.cities[l.a].lon, sim.cities[l.a].lat);
    const [bx, by] = toScreen(sim.cities[l.b].lon, sim.cities[l.b].lat);
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    const off = linkOffsetPx(l.type);
    const nx = (-dy / len) * off, ny = (dx / len) * off;
    const x1 = ax + nx, y1 = ay + ny, x2 = bx + nx, y2 = by + ny;
    const t = Math.max(0, Math.min(1, ((mx - x1) * (x2 - x1) + (my - y1) * (y2 - y1)) / (len * len)));
    const d = Math.hypot(mx - (x1 + t * (x2 - x1)), my - (y1 + t * (y2 - y1)));
    if (d < bestD) { bestD = d; best = l.id; }
  }
  return best;
}

function draw() {
  if (!sim || !terrainCanvas) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = innerWidth, H = innerHeight;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.drawImage(terrainCanvas, 0, 0, W, H);

  const now = performance.now();

  // 1. Draw network corridors & animated physical flow packets!
  for (const l of sim.links) {
    const dim = layerFilter !== "all" && l.type !== layerFilter;
    const ca = sim.cities[l.a], cb = sim.cities[l.b];
    const [ax, ay] = toScreen(ca.lon, ca.lat);
    const [bx, by] = toScreen(cb.lon, cb.lat);
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    const off = linkOffsetPx(l.type);
    const nx = (-dy / len) * off, ny = (dx / len) * off;
    const x1 = ax + nx, y1 = ay + ny, x2 = bx + nx, y2 = by + ny;

    const spec = LINK_TYPES[l.type];
    const isSel = selected?.kind === "link" && selected.id === l.id;
    const isHov = hoverLink === l.id;
    const isPulsed = pulseTarget?.kind === "link" && pulseTarget.id === l.id && now < pulseTarget.until;

    ctx.save();
    ctx.globalAlpha = dim ? 0.14 : 1;
    const baseW = 2 + l.tier * 1.6;
    // Congestion red halo when load >= 90%
    if (l.congested || isPulsed) {
      const glow = 0.35 + 0.3 * Math.sin(animPhase * 6);
      ctx.strokeStyle = `rgba(240, 88, 76, ${glow.toFixed(2)})`;
      ctx.lineWidth = baseW + 9;
      ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    // Corridor base track
    ctx.strokeStyle = isSel || isHov ? "#ffffff" : l.congested ? "#f06558" : spec.color;
    ctx.lineWidth = baseW;
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

    // Animated physical flow packets moving in the ACTUAL flow direction (`l.dir`), speed & count proportional to flow!
    if (!dim && l.flow > 0.5) {
      const count = Math.max(2, Math.min(10, Math.round(len / 36)));
      const spd = l.congested ? 0.22 : (0.48 + l.loadRatio * 0.55); // Congested traffic visibly slows down & jams!
      for (let k = 0; k < count; k++) {
        let u = ((animPhase * spd + k / count) % 1 + 1) % 1;
        if (l.dir < 0) u = 1 - u;
        const px = x1 + (x2 - x1) * u, py = y1 + (y2 - y1) * u;
        ctx.fillStyle = l.congested ? "#ffd8d2" : "#ffffff";
        ctx.beginPath();
        ctx.arc(px, py, 2.2 + l.tier * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 2. Elastic corridor preview while dragging from a city!
  if (drag) {
    const ca = sim.cities[drag.fromIdx];
    const [ax, ay] = toScreen(ca.lon, ca.lat);
    const target = drag.hoverIdx >= 0 && drag.hoverIdx !== drag.fromIdx ? sim.cities[drag.hoverIdx] : null;
    const [bx, by] = target ? toScreen(target.lon, target.lat) : [drag.x, drag.y];
    const spec = LINK_TYPES[tool] || LINK_TYPES.power;

    ctx.save();
    ctx.strokeStyle = spec.color;
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.setLineDash([]);

    if (target) {
      const cost = linkCost(tool, ca, target, 1, data);
      const km = Math.round(haversineKm(ca, target));
      const tf = terrainFactor(ca, target, data);
      const lbl = `${ca.name} → ${target.name} · ${km}km${tf > 1.25 ? ` (山地×${tf})` : ""} · 造价 ${cost}`;
      const mx = (ax + bx) / 2, my = (ay + by) / 2 - 14;
      ctx.font = "600 12px -apple-system, 'PingFang SC', sans-serif";
      const tw = ctx.measureText(lbl).width + 16;
      ctx.fillStyle = "rgba(11, 19, 28, 0.94)";
      ctx.beginPath(); ctx.roundRect(mx - tw / 2, my - 12, tw, 24, 7); ctx.fill();
      ctx.strokeStyle = sim.budget >= cost ? spec.color : "#f06558";
      ctx.lineWidth = 1.3; ctx.stroke();
      ctx.fillStyle = sim.budget >= cost ? "#f6f2e8" : "#ffaea6";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(lbl, mx, my);
    }
    ctx.restore();
  }

  // 3. Draw 18 Real Hainan City Nodes (sized by live population, outer ring = supply health!)
  for (let i = 0; i < sim.cities.length; i++) {
    const c = sim.cities[i];
    const [x, y] = toScreen(c.lon, c.lat);
    const r = Math.max(8, 5.5 + Math.sqrt(c.pop) * 0.95);
    const roleCol = CITY_ROLES[c.role].color;
    const isSel = selected?.kind === "city" && selected.idx === i;
    const isHov = hoverCity === i || drag?.hoverIdx === i;
    const isPulsed = pulseTarget?.kind === "city" && pulseTarget.idx === i && now < pulseTarget.until;

    // Power/food shortage warning pulse halo!
    if (c.starved || isPulsed) {
      const p = 0.25 + 0.35 * Math.sin(animPhase * 5.5 + i);
      ctx.fillStyle = `rgba(240, 101, 88, ${p.toFixed(2)})`;
      ctx.beginPath(); ctx.arc(x, y, r + 9, 0, Math.PI * 2); ctx.fill();
    } else if (c.powerNet > 120) {
      // Surpluses gently radiate golden energy aura so player spots power sources immediately!
      ctx.fillStyle = "rgba(242, 193, 78, 0.16)";
      ctx.beginPath(); ctx.arc(x, y, r + 7, 0, Math.PI * 2); ctx.fill();
    }

    // Core disc
    ctx.fillStyle = "#101b27";
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

    // Inner role dot
    ctx.fillStyle = roleCol;
    ctx.beginPath(); ctx.arc(x, y, Math.max(3.5, r * 0.48), 0, Math.PI * 2); ctx.fill();

    // Dual-arc outer ring: left arc = Power fulfillment (gold), right arc = Freight/Food fulfillment (emerald)
    ctx.lineWidth = isSel || isHov ? 3.2 : 2.3;
    ctx.strokeStyle = c.powerFulfill < 0.82 ? "#f06558" : "#f2c14e";
    ctx.beginPath();
    ctx.arc(x, y, r + 1.5, Math.PI * 0.5, Math.PI * 0.5 + Math.PI * c.powerFulfill);
    ctx.stroke();

    ctx.strokeStyle = c.foodFulfill < 0.82 ? "#f06558" : "#52c98c";
    ctx.beginPath();
    ctx.arc(x, y, r + 1.5, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * c.foodFulfill);
    ctx.stroke();

    if (isSel || isHov) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(x, y, r + 5.5, 0, Math.PI * 2); ctx.stroke();
    }

    // Crisp minimalist city label (hidden in zen mode? No, keep city names subtle, hide numbers in zen mode!)
    const zen = document.body.classList.contains("zen");
    ctx.font = `${c.pop > 80 ? "700 12.5px" : "600 11px"} -apple-system, 'PingFang SC', sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "rgba(8, 14, 20, 0.82)";
    ctx.fillText(c.name, x + 1, y + r + 5);
    ctx.fillStyle = c.starved ? "#ffb4aa" : "#eef4f8";
    ctx.fillText(c.name, x, y + r + 4);
    if (!zen && (c.pop > 48 || isSel || isHov || c.starved || c.powerNet > 200)) {
      const sub = c.powerFulfill < 0.85
        ? `⚡${Math.round(c.powerFulfill * 100)}%`
        : c.powerNet > 200
          ? `+${Math.round(c.powerNet)}MW`
          : `${Math.round(c.pop)}万`;
      ctx.font = "600 10px -apple-system, system-ui, sans-serif";
      ctx.fillStyle = c.powerFulfill < 0.85 ? "#ff9e92" : c.powerNet > 200 ? "#f2c14e" : "#8ea5b8";
      ctx.fillText(sub, x, y + r + 18);
    }
  }

  ctx.restore();
}

function renderHud() {
  const s = summaryOfNetwork(sim);
  clockYrEl.textContent = `${sim.year}.${String(sim.month + 1).padStart(2, "0")}`;
  const net = sim.incomePerMonth - sim.upkeepPerMonth;
  kpisEl.innerHTML = `
    <span>资金 <b>${Math.round(sim.budget)}</b> <small style="color:${net >= 0 ? "#52c98c" : "#f06558"}">${net >= 0 ? "+" : ""}${net.toFixed(1)}/月</small></span>
    <span>供电满足 <b class="${s.avgPower < 0.9 ? "bad" : "ok"}">${Math.round(s.avgPower * 100)}%</b></span>
    <span>货运满足 <b class="${s.avgFood < 0.9 ? "bad" : "ok"}">${Math.round(s.avgFood * 100)}%</b></span>
    <span>全岛产出 <b>${s.totalGdp}</b></span>
    <span>知识扩散 <b>${s.avgKnow}</b></span>
  `;

  alertsEl.innerHTML = sim.alerts.map((a, idx) =>
    `<button class="alert" data-alert="${idx}">${a.kind === "congestion" ? "🔴" : "⚡"} ${a.text}</button>`
  ).join("");

  renderInspector();
}

function renderInspector() {
  if (!selected) { inspectorEl.hidden = true; return; }
  inspectorEl.hidden = false;
  if (selected.kind === "city") {
    const c = sim.cities[selected.idx];
    const r = CITY_ROLES[c.role];
    const links = sim.links.filter((l) => l.a === c.idx || l.b === c.idx);
    inspectorEl.innerHTML = `
      <div class="ins-hd">
        <h3>${c.name} <small style="font-size:12px;color:${r.color};font-family:var(--sans)">${r.name}</small></h3>
        <button class="xbtn" data-close-ins>×</button>
      </div>
      <div class="kv"><span>模拟人口（2026 基准 ${c.real.popWan}万）</span><b>${c.pop.toFixed(1)} 万 (${c.migrationDelta >= 0 ? "+" : ""}${c.migrationDelta.toFixed(2)}/月)</b></div>
      <div class="kv"><span>电力供需</span><b style="color:${c.powerFulfill < 0.85 ? "#f06558" : "#f2c14e"}">${c.powerSupplied} / ${c.powerDemand} MW (${Math.round(c.powerFulfill * 100)}%)</b></div>
      <div class="bar"><i style="width:${Math.round(c.powerFulfill * 100)}%;background:#f2c14e"></i></div>
      <div class="kv"><span>粮食与货运满足</span><b style="color:${c.foodFulfill < 0.85 ? "#f06558" : "#52c98c"}">${Math.round(c.foodFulfill * 100)}% · 物价 ×${c.priceIndex}</b></div>
      <div class="bar"><i style="width:${Math.round(c.foodFulfill * 100)}%;background:#52c98c"></i></div>
      <div class="kv"><span>跨城通勤（净疏解/输出）</span><b>流入 ${c.commuteIn.toFixed(1)}万 / 流出 ${c.commuteOut.toFixed(1)}万</b></div>
      <div class="kv"><span>住房充裕度 / 知识水平</span><b>${Math.round(c.housingRatio * 100)}% / ${c.knowledge.toFixed(1)}</b></div>
      <div class="kv"><span>本地原始装机（WRI GPPD）</span><b>${c.real.energyMw} MW · 接入走廊 ${links.length} 条</b></div>
      <div style="margin-top:9px;color:var(--dim);font-size:11.5px">调整城市区域分工（消耗 18 资金，立即改变全网供需流向）：</div>
      <div class="roles">
        ${Object.entries(CITY_ROLES).map(([id, meta]) =>
          `<button class="rbtn${c.role === id ? " on" : ""}" style="--rc:${meta.color}" data-role="${id}">${meta.name}</button>`
        ).join("")}
      </div>
    `;
  } else if (selected.kind === "link") {
    const l = sim.links.find((x) => x.id === selected.id);
    if (!l) { selected = null; inspectorEl.hidden = true; return; }
    const spec = LINK_TYPES[l.type];
    const ca = sim.cities[l.a], cb = sim.cities[l.b];
    const upCost = l.tier < 3 ? linkCost(l.type, ca, cb, l.tier + 1, data) : 0;
    const fromCity = l.dir >= 0 ? ca.name : cb.name;
    const toCity = l.dir >= 0 ? cb.name : ca.name;
    inspectorEl.innerHTML = `
      <div class="ins-hd">
        <h3>${ca.name} — ${cb.name}</h3>
        <button class="xbtn" data-close-ins>×</button>
      </div>
      <div class="kv"><span>走廊类型与等级</span><b style="color:${spec.color}">${spec.name} · Tier ${l.tier}</b></div>
      <div class="kv"><span>实际流向与流量</span><b>${fromCity} → ${toCity}（${l.flow} / ${l.cap} ${spec.unit}）</b></div>
      <div class="bar"><i style="width:${Math.min(100, Math.round(l.loadRatio * 100))}%;background:${l.congested ? "#f06558" : spec.color}"></i></div>
      <div class="kv"><span>负载状态</span><b style="color:${l.congested ? "#f06558" : "#52c98c"}">${Math.round(l.loadRatio * 100)}% ${l.congested ? "⚠ 已过载拥堵！" : "畅通"}</b></div>
      <div class="kv"><span>地理距离 / 地形系数</span><b>${l.km} km / ×${l.terrainFactor}</b></div>
      ${l.tier < 3 ? `<button class="abtn pri" data-upgrade-link="${l.id}" ${sim.budget < upCost ? "disabled" : ""}>扩容升级至 Tier ${l.tier + 1}（容量 ${spec.caps[l.tier]} ${spec.unit} · 费 ${upCost}）</button>` : `<p style="color:var(--dim);margin:8px 0 0">已达最高运力等级（Tier 3）</p>`}
      <button class="abtn del" data-remove-link="${l.id}">拆除走廊（回收 35% 造价）</button>
    `;
  }
}

// Pointer direct manipulation: Drag City A -> City B to lay corridor, or Click City / Link to inspect!
canvas.addEventListener("pointerdown", (e) => {
  if (!sim) return;
  const ci = hitCity(e.clientX, e.clientY);
  if (ci >= 0) {
    if (tool !== "inspect") {
      drag = { fromIdx: ci, x: e.clientX, y: e.clientY, hoverIdx: -1, startX: e.clientX, startY: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    } else {
      selected = { kind: "city", idx: ci };
      renderInspector();
    }
    return;
  }
  const li = hitLink(e.clientX, e.clientY);
  if (li >= 0) {
    selected = { kind: "link", id: li };
    renderInspector();
  } else {
    selected = null;
    renderInspector();
  }
});

canvas.addEventListener("pointermove", (e) => {
  if (!sim) return;
  if (drag) {
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.hoverIdx = hitCity(e.clientX, e.clientY);
    return;
  }
  hoverCity = hitCity(e.clientX, e.clientY);
  hoverLink = hoverCity < 0 ? hitLink(e.clientX, e.clientY) : -1;
  canvas.style.cursor = hoverCity >= 0 ? (tool === "inspect" ? "pointer" : "crosshair") : hoverLink >= 0 ? "pointer" : "default";
});

canvas.addEventListener("pointerup", (e) => {
  if (!drag) return;
  const distMoved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
  const targetIdx = hitCity(e.clientX, e.clientY);
  const fromIdx = drag.fromIdx;
  drag = null;
  if (distMoved < 10 || targetIdx < 0 || targetIdx === fromIdx) {
    // Short click on city opens its inspector!
    selected = { kind: "city", idx: fromIdx };
    renderInspector();
    return;
  }
  const r = addLink(sim, fromIdx, targetIdx, tool);
  if (!r.ok) showToast(r.error);
  else {
    showToast(`已联通 ${sim.cities[fromIdx].name} — ${sim.cities[targetIdx].name}（${LINK_TYPES[tool].short} Tier ${r.link.tier}）`);
    selected = { kind: "link", id: r.link.id };
    renderHud();
  }
});

// UI Controls
document.getElementById("tool-bar").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tool]");
  if (!b) return;
  tool = b.dataset.tool;
  document.querySelectorAll("#tool-bar .tbtn").forEach((x) => x.classList.toggle("on", x === b));
});

document.getElementById("layer-bar").addEventListener("click", (e) => {
  const b = e.target.closest("[data-layer]");
  if (!b) return;
  layerFilter = b.dataset.layer;
  document.querySelectorAll("#layer-bar .fbtn").forEach((x) => x.classList.toggle("on", x === b));
});

document.getElementById("speed-bar").addEventListener("click", (e) => {
  const b = e.target.closest("[data-spd]");
  if (!b) return;
  speed = +b.dataset.spd;
  document.querySelectorAll("#speed-bar .sbtn").forEach((x) => x.classList.toggle("on", x === b));
});

document.getElementById("btn-zen").onclick = (e) => {
  const on = document.body.classList.toggle("zen");
  e.target.classList.toggle("on", on);
};

document.getElementById("btn-reset").onclick = () => {
  sim = createNetworkSim(data);
  selected = null;
  renderHud();
  showToast("已重置至 2026 真实海南初始网络");
};

alertsEl.addEventListener("click", (e) => {
  const b = e.target.closest("[data-alert]");
  if (!b) return;
  const a = sim.alerts[+b.dataset.alert];
  if (!a) return;
  if (a.city != null) {
    selected = { kind: "city", idx: a.city };
    pulseTarget = { kind: "city", idx: a.city, until: performance.now() + 2600 };
  } else if (a.link != null) {
    selected = { kind: "link", id: a.link };
    pulseTarget = { kind: "link", id: a.link, until: performance.now() + 2600 };
  }
  renderInspector();
});

inspectorEl.addEventListener("click", (e) => {
  if (e.target.closest("[data-close-ins]")) { selected = null; renderInspector(); return; }
  const rb = e.target.closest("[data-role]");
  if (rb && selected?.kind === "city") {
    const r = setCityRole(sim, selected.idx, rb.dataset.role);
    if (!r.ok) showToast(r.error);
    else { showToast(`${sim.cities[selected.idx].name} 已切换为「${CITY_ROLES[rb.dataset.role].name}」`); renderHud(); }
    return;
  }
  const ub = e.target.closest("[data-upgrade-link]");
  if (ub) {
    const r = upgradeLink(sim, +ub.dataset.upgradeLink);
    if (!r.ok) showToast(r.error);
    else { showToast(`走廊已扩容至 Tier ${r.link.tier}`); renderHud(); }
    return;
  }
  const db = e.target.closest("[data-remove-link]");
  if (db) {
    removeLink(sim, +db.dataset.removeLink);
    selected = null;
    showToast("已拆除走廊");
    renderHud();
  }
});

function loop(ts) {
  const dt = Math.min(100, ts - lastTs);
  lastTs = ts;
  animPhase += dt * 0.0012;
  if (sim && speed > 0 && sim.year < 2060) {
    accumMs += dt * speed;
    const stepMs = 1500;
    let stepped = false;
    while (accumMs >= stepMs) {
      accumMs -= stepMs;
      stepNetworkMonth(sim);
      stepped = true;
    }
    if (stepped) renderHud();
  }
  draw();
  requestAnimationFrame(loop);
}

window.addEventListener("resize", updateProjection);

// Boot
(async () => {
  data = await fetch("../data/hainan_2026.json").then((r) => r.json());
  sim = createNetworkSim(data);
  window.__expA = { get sim() { return sim; }, addLink, upgradeLink, removeLink, setCityRole, stepNetworkMonth, summaryOfNetwork };
  updateProjection();
  renderHud();
  requestAnimationFrame(loop);
})();

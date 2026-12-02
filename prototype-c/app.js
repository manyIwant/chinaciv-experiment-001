import {
  LEVERS,
  VALUE_LENSES,
  EMERGENT_TECHS,
  createMultiverse,
  forkAndStep,
  runMonteCarloEnsemble,
  compareNodes,
} from "./sim.js";

const canvas = document.getElementById("tree-canvas");
const ctx = canvas.getContext("2d");
const drawerBody = document.getElementById("drawer-body");

let hainanData = null;
let mv = null;
let activeTab = "inspect"; // "inspect" | "compare"
let draftPolicy = null;

// Infinite canvas camera (world -> screen)
const cam = { x: 180, y: 0, zoom: 1.0 };
let isPanning = false;
let panStart = { x: 0, y: 0, camX: 0, camY: 0 };
let hoverNodeId = null;

// Normalized Hainan coastline polygon for rendering live miniature island medallions inside every tree node!
let normCoast = [];
const REGION_POS = {
  north: { x: 0.14, y: -0.34, color: "#57c8f5" },
  south: { x: -0.06, y: 0.36, color: "#f5b95b" },
  west: { x: -0.30, y: -0.04, color: "#b694ff" },
  east: { x: 0.30, y: 0.04, color: "#f07b67" },
  central: { x: 0.0, y: 0.02, color: "#48d597" },
};

async function init() {
  const res = await fetch("../data/hainan_2026.json");
  hainanData = await res.json();
  buildMiniCoastline();

  mv = createMultiverse(hainanData);
  selectNode("n0");
  resize();
  fitTreeToView();
  bindEvents();

  window.__expC = {
    getMultiverse: () => mv,
    selectNode,
    fork: (parentId, opts) => {
      const leaf = forkAndStep(mv, parentId, opts);
      selectNode(leaf.id);
      fitTreeToView();
      return leaf;
    },
    runEnsemble: (parentId, policy) => {
      const r = runMonteCarloEnsemble(mv, parentId, policy, 2);
      fitTreeToView();
      renderDrawer();
      return r;
    },
    compare: (idA, idB) => {
      mv.compareIds = [idA, idB];
      setTab("compare");
      return compareNodes(mv, idA, idB);
    },
    runPresetRetraining: () => runRetrainingExperiment(),
    runPresetSpatial: () => runSpatialExperiment(),
  };

  requestAnimationFrame(drawLoop);
}

function buildMiniCoastline() {
  const { minLon, maxLon, minLat, maxLat } = hainanData.bbox;
  const cx = (minLon + maxLon) * 0.5;
  const cy = (minLat + maxLat) * 0.5;
  const sx = maxLon - minLon;
  const sy = maxLat - minLat;
  normCoast = hainanData.coastline.map(([lon, lat]) => [
    ((lon - cx) / sx) * 0.92,
    -((lat - cy) / sy) * 0.92,
  ]);
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function worldToScreen(wx, wy) {
  const usableW = window.innerWidth - 374;
  return [
    usableW * 0.5 + (wx - cam.x) * cam.zoom,
    window.innerHeight * 0.5 + (wy - cam.y) * cam.zoom,
  ];
}

function screenToWorld(sx, sy) {
  const usableW = window.innerWidth - 374;
  return [
    (sx - usableW * 0.5) / cam.zoom + cam.x,
    (sy - window.innerHeight * 0.5) / cam.zoom + cam.y,
  ];
}

function fitTreeToView() {
  const nodes = Object.values(mv.nodes);
  if (!nodes.length) return;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }
  const usableW = Math.max(400, window.innerWidth - 420);
  const usableH = Math.max(360, window.innerHeight - 170);
  const spanX = Math.max(420, maxX - minX + 240);
  const spanY = Math.max(280, maxY - minY + 210);
  cam.zoom = Math.max(0.45, Math.min(1.18, Math.min(usableW / spanX, usableH / spanY)));
  cam.x = (minX + maxX) * 0.5;
  cam.y = (minY + maxY) * 0.5;
}

function selectNode(id) {
  if (!mv.nodes[id]) return;
  mv.selectedId = id;
  draftPolicy = { ...mv.nodes[id].state.policy };
  renderDrawer();
}

function setTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".dtab").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  renderDrawer();
}

// One-click Counterfactual Experiment 1: SAME 2026 node + SAME seed + High Automation (82%), ONLY Retraining differs (25% vs 75%)
function runRetrainingExperiment() {
  const seed = 77701;
  const leafLow = forkAndStep(mv, "n0", {
    policy: { automation: 82, retraining: 25 },
    steps: 3,
    seed,
    branchLabel: "高自动化+低转岗(25%)",
  });
  const leafHigh = forkAndStep(mv, "n0", {
    policy: { automation: 82, retraining: 75 },
    steps: 3,
    seed,
    branchLabel: "高自动化+高转岗(75%)",
  });
  mv.compareIds = [leafLow.id, leafHigh.id];
  selectNode(leafHigh.id);
  setTab("compare");
  fitTreeToView();
}

// One-click Counterfactual Experiment 2: SAME 2026 node + SAME seed, ONLY Spatial Policy differs (18% vs 82%)
function runSpatialExperiment() {
  const seed = 88809;
  const leafMono = forkAndStep(mv, "n0", {
    policy: { spatial: 18, energy: 66 },
    steps: 3,
    seed,
    branchLabel: "海口单核集聚(18%)",
  });
  const leafPoly = forkAndStep(mv, "n0", {
    policy: { spatial: 82, energy: 66 },
    steps: 3,
    seed,
    branchLabel: "环岛多中心均衡(82%)",
  });
  mv.compareIds = [leafMono.id, leafPoly.id];
  selectNode(leafPoly.id);
  setTab("compare");
  fitTreeToView();
}

function hitTestNode(sx, sy) {
  const [wx, wy] = screenToWorld(sx, sy);
  let best = null, bestD = Infinity;
  for (const id of mv.order) {
    const n = mv.nodes[id];
    const r = n.isEnsemble ? 22 : 42;
    const d = Math.hypot(wx - n.x, wy - n.y);
    if (d <= r && d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

function bindEvents() {
  window.addEventListener("resize", resize);

  canvas.addEventListener("pointerdown", (e) => {
    const hit = hitTestNode(e.clientX, e.clientY);
    if (hit) {
      if (e.shiftKey) {
        // Shift-click builds instant counterfactual causal bridge!
        const first = mv.selectedId && mv.selectedId !== hit ? mv.selectedId : mv.compareIds[0];
        if (first && first !== hit) {
          mv.compareIds = [first, hit];
          setTab("compare");
        } else {
          mv.compareIds = [hit, null];
          selectNode(hit);
        }
      } else {
        selectNode(hit);
        if (activeTab === "compare" && mv.compareIds[0] && mv.compareIds[0] !== hit) {
          mv.compareIds[1] = hit;
          renderDrawer();
        }
      }
      return;
    }
    isPanning = true;
    canvas.classList.add("dragging");
    panStart = { x: e.clientX, y: e.clientY, camX: cam.x, camY: cam.y };
  });

  canvas.addEventListener("pointermove", (e) => {
    if (isPanning) {
      cam.x = panStart.camX - (e.clientX - panStart.x) / cam.zoom;
      cam.y = panStart.camY - (e.clientY - panStart.y) / cam.zoom;
      return;
    }
    const hit = hitTestNode(e.clientX, e.clientY);
    hoverNodeId = hit;
    canvas.style.cursor = hit ? "pointer" : "grab";
  });

  window.addEventListener("pointerup", () => {
    isPanning = false;
    canvas.classList.remove("dragging");
  });

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.9 : 1.11;
    cam.zoom = Math.max(0.35, Math.min(2.0, cam.zoom * factor));
  }, { passive: false });

  document.querySelectorAll(".dtab").forEach((b) => {
    b.addEventListener("click", () => setTab(b.dataset.tab));
  });

  document.getElementById("btn-exp-retrain").addEventListener("click", runRetrainingExperiment);
  document.getElementById("btn-exp-spatial").addEventListener("click", runSpatialExperiment);
  document.getElementById("btn-fit").addEventListener("click", fitTreeToView);
  document.getElementById("btn-reset").addEventListener("click", () => {
    mv = createMultiverse(hainanData);
    selectNode("n0");
    setTab("inspect");
    fitTreeToView();
  });
}

function getLeverColor(leverId) {
  const lv = LEVERS.find((l) => l.id === leverId);
  return lv ? lv.color : "#7a92b8";
}

function drawLoop(now) {
  requestAnimationFrame(drawLoop);
  const w = window.innerWidth;
  const h = window.innerHeight;
  ctx.clearRect(0, 0, w, h);

  // Subtle cosmic chrono-grid background
  const grad = ctx.createRadialGradient(w * 0.35, h * 0.5, 40, w * 0.35, h * 0.5, Math.max(w, h) * 0.8);
  grad.addColorStop(0, "#121a2d");
  grad.addColorStop(1, "#070a11");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Vertical Epoch Year Guidelines (2026, 2031, 2036, 2041, 2046, 2051...)
  const X_STEP = 235;
  ctx.save();
  for (let depth = 0; depth <= 8; depth++) {
    const [sx] = worldToScreen(depth * X_STEP, 0);
    if (sx < -60 || sx > w - 350) continue;
    ctx.strokeStyle = "rgba(164, 190, 232, 0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx, 68);
    ctx.lineTo(sx, h - 56);
    ctx.stroke();

    ctx.fillStyle = "rgba(180, 202, 235, 0.42)";
    ctx.font = "700 11px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`${2026 + depth * 5}`, sx, 84);
  }
  ctx.restore();

  // 1. Draw Branch Splines (Solid for counterfactual forks, dashed translucent for 5-seed Monte Carlo ribbons)
  for (const id of mv.order) {
    const node = mv.nodes[id];
    if (!node.parentId) continue;
    const parent = mv.nodes[node.parentId];
    const [x0, y0] = worldToScreen(parent.x, parent.y);
    const [x1, y1] = worldToScreen(node.x, node.y);
    const mx = (x0 + x1) * 0.5;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.bezierCurveTo(mx, y0, mx, y1, x1, y1);
    if (node.isEnsemble) {
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = "rgba(182, 148, 255, 0.45)";
      ctx.lineWidth = 1.6;
    } else {
      ctx.strokeStyle = node.changedLever ? getLeverColor(node.changedLever) : "rgba(148, 176, 214, 0.42)";
      ctx.lineWidth = node.id === mv.selectedId ? 3.2 : 2.2;
    }
    ctx.stroke();

    // Compact intervention label midway along newly forked edges (never overlaps node medallions)
    if (!node.isEnsemble && node.interventionDesc && node.interventionDesc !== "延续当前路径" && cam.zoom >= 0.72) {
      ctx.font = "600 9.5px -apple-system, sans-serif";
      const rawTxt = node.interventionDesc.replace(/自动化推进/g, "自动").replace(/终身转岗教育/g, "转岗").replace(/零碳能源转型/g, "能源").replace(/深海与航天前沿/g, "海洋").replace(/空间格局/g, "空间");
      const txt = rawTxt.length > 20 ? rawTxt.slice(0, 19) + "…" : rawTxt;
      const tw = ctx.measureText(txt).width + 12;
      const lx = mx;
      const ly = (y0 + y1) * 0.5 - 12;
      ctx.fillStyle = "rgba(11, 16, 28, 0.9)";
      ctx.strokeStyle = "rgba(255,255,255,0.16)";
      ctx.lineWidth = 1;
      roundRect(ctx, lx - tw * 0.5, ly - 9, tw, 17, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#dce8fa";
      ctx.textAlign = "center";
      ctx.fillText(txt, lx, ly + 3);
    }
    ctx.restore();
  }

  // 2. Draw Luminous Counterfactual Causal Comparison Bridge between Compare Node A & Node B!
  if (mv.compareIds[0] && mv.compareIds[1] && mv.nodes[mv.compareIds[0]] && mv.nodes[mv.compareIds[1]]) {
    const a = mv.nodes[mv.compareIds[0]];
    const b = mv.nodes[mv.compareIds[1]];
    const [ax, ay] = worldToScreen(a.x, a.y);
    const [bx, by] = worldToScreen(b.x, b.y);
    const cx = Math.max(ax, bx) + 64 * cam.zoom;
    const cy = (ay + by) * 0.5;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(cx, cy, bx, by);
    ctx.strokeStyle = "rgba(245, 185, 91, 0.92)";
    ctx.lineWidth = 2.6;
    ctx.setLineDash([7, 5]);
    ctx.lineDashOffset = -(now * 0.03);
    ctx.stroke();

    // Crisp pill badge on the bridge midpoint
    const lx = (ax + 2 * cx + bx) * 0.25 + 6;
    const ly = (ay + 2 * cy + by) * 0.25;
    ctx.setLineDash([]);
    ctx.fillStyle = "#f5b95b";
    roundRect(ctx, lx - 36, ly - 10, 72, 20, 10);
    ctx.fill();
    ctx.fillStyle = "#10141f";
    ctx.font = "800 10px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("因果对比桥", lx, ly + 3.5);
    ctx.restore();
  }

  // 3. Draw Multiverse Nodes as Live Miniature Hainan Spatial Medallions
  for (const id of mv.order) {
    const node = mv.nodes[id];
    const [sx, sy] = worldToScreen(node.x, node.y);
    if (sx < -80 || sx > w - 330 || sy < -80 || sy > h + 80) continue;

    const isSelected = id === mv.selectedId;
    const isHover = id === hoverNodeId;
    const cmpIdx = mv.compareIds.indexOf(id);
    const baseR = (node.isEnsemble ? 18 : 34) * cam.zoom;

    ctx.save();

    // Crisis pulse halo if social crisis risk is high!
    if (node.state.metrics.crisisRisk >= 48) {
      const pulse = 1 + Math.sin(now * 0.005) * 0.08;
      ctx.beginPath();
      ctx.arc(sx, sy, (baseR + 10) * pulse, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(240, 123, 103, 0.16)";
      ctx.fill();
    }

    // Medallion base disc
    ctx.beginPath();
    ctx.arc(sx, sy, baseR, 0, Math.PI * 2);
    ctx.fillStyle = node.isEnsemble ? "rgba(25, 22, 44, 0.88)" : "rgba(13, 21, 36, 0.95)";
    ctx.fill();

    // 4-Quadrant Competing Value Lens Ring around every non-ensemble node!
    if (!node.isEnsemble) {
      const vals = [
        [node.values.frontier, VALUE_LENSES[0].color],
        [node.values.equity, VALUE_LENSES[1].color],
        [node.values.biosphere, VALUE_LENSES[2].color],
        [node.values.balance, VALUE_LENSES[3].color],
      ];
      const arcR = baseR + 3.5 * cam.zoom;
      for (let q = 0; q < 4; q++) {
        const a0 = -Math.PI * 0.5 + q * (Math.PI * 0.5) + 0.08;
        const maxSpan = Math.PI * 0.5 - 0.16;
        const span = maxSpan * Math.max(0.12, vals[q][0] / 100);
        ctx.beginPath();
        ctx.arc(sx, sy, arcR, a0, a0 + span);
        ctx.strokeStyle = vals[q][1];
        ctx.lineWidth = 3 * cam.zoom;
        ctx.lineCap = "round";
        ctx.stroke();
      }
    }

    // Selection / Compare border
    if (isSelected || cmpIdx >= 0 || isHover) {
      ctx.beginPath();
      ctx.arc(sx, sy, baseR + (isSelected ? 7.5 : 6) * cam.zoom, 0, Math.PI * 2);
      ctx.strokeStyle = cmpIdx >= 0 ? "#f5b95b" : isSelected ? "#ffffff" : "rgba(255,255,255,0.45)";
      ctx.lineWidth = isSelected || cmpIdx >= 0 ? 2.2 : 1.2;
      ctx.stroke();
    }

    // Miniature Live Hainan Island Silhouette inside the medallion!
    if (normCoast.length > 0) {
      const mScale = baseR * 1.48;
      ctx.beginPath();
      for (let k = 0; k < normCoast.length; k++) {
        const px = sx + normCoast[k][0] * mScale;
        const py = sy + normCoast[k][1] * mScale;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      // Island fill tint reflects rainforest health!
      const f = (node.state.metrics.forestPct - 35) / 50;
      ctx.fillStyle = `rgba(${Math.round(40 + (1 - f) * 70)}, ${Math.round(92 + f * 78)}, ${Math.round(74 + f * 30)}, 0.78)`;
      ctx.fill();

      // 5 Subregion population glow dots directly on the miniature Hainan!
      if (!node.isEnsemble && cam.zoom >= 0.55) {
        for (const [rk, pos] of Object.entries(REGION_POS)) {
          const reg = node.state.regions[rk];
          const dotR = Math.max(1.8, (reg.popShare / 46) * 5.2) * cam.zoom;
          ctx.beginPath();
          ctx.arc(sx + pos.x * mScale, sy + pos.y * mScale, dotR, 0, Math.PI * 2);
          ctx.fillStyle = pos.color;
          ctx.fill();
        }
      }
    }

    // Node caption below medallion
    if (cam.zoom >= 0.55) {
      ctx.textAlign = "center";
      ctx.font = node.isEnsemble ? "600 9.5px -apple-system, sans-serif" : "700 11px -apple-system, sans-serif";
      ctx.fillStyle = isSelected ? "#f5b95b" : "#e7effb";
      const caption = node.isEnsemble
        ? `${node.state.year} · GDP ${Math.round(node.state.metrics.gdpIdx)}`
        : `${node.state.year} · ${node.branchLabel}`;
      ctx.fillText(caption, sx, sy + baseR + 18 * cam.zoom);

      if (!node.isEnsemble) {
        ctx.font = "500 9.5px -apple-system, sans-serif";
        ctx.fillStyle = "#8fa3bf";
        const emergentCount = node.state.emergent.length;
        ctx.fillText(
          `GDP ${Math.round(node.state.metrics.gdpIdx)} · 凝聚 ${Math.round(node.state.metrics.cohesion)} · 涌现 ${emergentCount}`,
          sx,
          sy + baseR + 31 * cam.zoom
        );
      }
    }

    // A / B compare badge
    if (cmpIdx >= 0) {
      const badge = cmpIdx === 0 ? "A" : "B";
      ctx.beginPath();
      ctx.arc(sx + baseR * 0.82, sy - baseR * 0.82, 10, 0, Math.PI * 2);
      ctx.fillStyle = "#f5b95b";
      ctx.fill();
      ctx.fillStyle = "#10141e";
      ctx.font = "800 11px -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(badge, sx + baseR * 0.82, sy - baseR * 0.82 + 4);
    }

    ctx.restore();
  }
}

function roundRect(c, x, y, w, h, r) {
  const cr = Math.min(r, w * 0.5, h * 0.5);
  c.beginPath();
  c.moveTo(x + cr, y);
  c.arcTo(x + w, y, x + w, y + h, cr);
  c.arcTo(x + w, y + h, x, y + h, cr);
  c.arcTo(x, y + h, x, y, cr);
  c.arcTo(x, y, x + w, y, cr);
  c.closePath();
}

function renderDrawer() {
  if (activeTab === "compare") {
    renderCompareDrawer();
    return;
  }
  const node = mv.nodes[mv.selectedId];
  if (!node) return;
  const s = node.state;
  const m = s.metrics;

  const leverHtml = LEVERS.map((lv) => {
    const baseVal = Math.round(s.policy[lv.id]);
    const curVal = Math.round(draftPolicy[lv.id]);
    const changed = curVal !== baseVal;
    return `
      <div class="lever-row">
        <div class="lever-head">
          <span class="lever-name">${lv.name}</span>
          <span class="lever-val ${changed ? "changed" : ""}">${changed ? `${baseVal}% → ${curVal}%` : `${curVal}%`}</span>
        </div>
        <input type="range" min="0" max="100" step="1" value="${curVal}" data-lever="${lv.id}" />
        <div class="lever-poles"><span>${lv.low}</span><span>${lv.high}</span></div>
      </div>
    `;
  }).join("");

  const valHtml = VALUE_LENSES.map((vl) => {
    const score = node.values[vl.id];
    return `
      <div class="val-bar-row" title="${vl.desc}">
        <span class="val-label">${vl.name}</span>
        <div class="val-track"><div class="val-fill" style="width:${score}%;background:${vl.color}"></div></div>
        <span class="val-num" style="color:${vl.color}">${Math.round(score)}</span>
      </div>
    `;
  }).join("");

  const cohortHtml = Object.values(s.cohorts).map((ch) => `
    <div class="cohort-card">
      <div class="cn"><span>${ch.name}</span><span>${ch.share}%</span></div>
      <div class="cs"><span>失业 ${ch.unemp.toFixed(1)}%</span><span>满意 ${Math.round(ch.sat)}</span></div>
    </div>
  `).join("");

  const techHtml = s.emergent.length
    ? s.emergent.map((id) => {
        const t = EMERGENT_TECHS.find((x) => x.id === id);
        return `<span class="tech-tag ${t.valence}" title="${t.effectDesc}">${t.name}</span>`;
      }).join("")
    : `<span style="font-size:11px;color:var(--muted)">尚未跨过涌现阈值（无手动科技按钮，需通过结构条件重组）</span>`;

  const logHtml = s.causalLog.slice(-4).reverse().map((line) => `<li>${line}</li>`).join("");

  drawerBody.innerHTML = `
    <div class="node-banner">
      <div class="node-banner-top">
        <div>
          <span class="node-year">${s.year}</span>
          <span class="node-label" style="margin-left:6px">${node.branchLabel}</span>
        </div>
        <button class="compare-pin" id="btn-pin-cmp">设为对比基准</button>
      </div>
      <div class="node-sub">
        人口 ${m.popWan}万 · GDP ${m.gdpIdx} · 失业 ${m.unemployment}% · 基尼 ${m.gini} · 危机风险 ${Math.round(m.crisisRisk)}
      </div>
    </div>

    <div>
      <div class="sec-title"><span>单变量反事实干预</span><span style="color:var(--gold)">同种子对比最清晰</span></div>
      ${leverHtml}
      <div class="action-row">
        <button class="btn-fork" id="btn-do-fork">从此分叉 (+10年)</button>
        <button class="btn-mc" id="btn-do-mc">5种子不确定扇面</button>
      </div>
    </div>

    <div>
      <div class="sec-title"><span>四种竞争性文明价值尺度</span><span>无单一胜利分</span></div>
      ${valHtml}
    </div>

    <div>
      <div class="sec-title"><span>四类社会阶层生态</span><span>凝聚度 ${Math.round(m.cohesion)}</span></div>
      <div class="cohort-grid">${cohortHtml}</div>
    </div>

    <div>
      <div class="sec-title"><span>自发涌现范式 (${s.emergent.length})</span><span>无固定科技树</span></div>
      <div class="tech-wrap">${techHtml}</div>
    </div>

    <div>
      <div class="sec-title"><span>关键因果链记录</span></div>
      <ul class="causal-list">${logHtml}</ul>
    </div>

    <div class="disclaimer">
      科学诚实声明：2026年数据基于海南真实统计基线；2031年后的所有分叉与5种子概率扇面均为虚构文明推演模型，非现实预测。
    </div>
  `;

  drawerBody.querySelectorAll('input[type="range"]').forEach((inp) => {
    inp.addEventListener("input", () => {
      draftPolicy[inp.dataset.lever] = Number(inp.value);
      renderDrawer();
    });
  });

  document.getElementById("btn-do-fork").addEventListener("click", () => {
    const leaf = forkAndStep(mv, node.id, { policy: { ...draftPolicy }, steps: 2 });
    selectNode(leaf.id);
    fitTreeToView();
  });

  document.getElementById("btn-do-mc").addEventListener("click", () => {
    runMonteCarloEnsemble(mv, node.id, { ...draftPolicy }, 2);
    fitTreeToView();
    renderDrawer();
  });

  document.getElementById("btn-pin-cmp").addEventListener("click", () => {
    if (!mv.compareIds[0] || mv.compareIds[1]) {
      mv.compareIds = [node.id, null];
    } else if (mv.compareIds[0] !== node.id) {
      mv.compareIds[1] = node.id;
      setTab("compare");
      return;
    }
    renderDrawer();
  });
}

function renderCompareDrawer() {
  const [idA, idB] = mv.compareIds;
  if (!idA || !idB || !mv.nodes[idA] || !mv.nodes[idB]) {
    drawerBody.innerHTML = `
      <div class="node-banner">
        <div class="node-label">尚未建立完整因果对比桥</div>
        <div class="node-sub" style="margin-top:6px;line-height:1.6">
          请在左侧演化树中 <b>Shift + 点击</b> 任意两个不同分支的节点，或点击上方「实验1 / 实验2」一键生成同种子单变量反事实对比！
        </div>
      </div>
    `;
    return;
  }

  const cmp = compareNodes(mv, idA, idB);
  const rowsHtml = cmp.metricDiffs.map((row) => {
    const good = row.better === "high" ? row.delta > 0 : row.delta < 0;
    const cls = Math.abs(row.delta) < 0.01 ? "" : good ? "pos-delta" : "neg-delta";
    const sign = row.delta > 0 ? "+" : "";
    return `
      <tr>
        <td>${row.name}</td>
        <td>${row.a}${row.unit}</td>
        <td>${row.b}${row.unit}</td>
        <td class="${cls}">${sign}${row.delta}${row.unit}</td>
      </tr>
    `;
  }).join("");

  const lensCmpHtml = VALUE_LENSES.map((vl) => {
    const va = Math.round(cmp.valuesA[vl.id]);
    const vb = Math.round(cmp.valuesB[vl.id]);
    const diff = vb - va;
    return `
      <div style="margin-bottom:8px;font-size:11px">
        <div style="display:flex;justify-content:space-between;margin-bottom:3px">
          <span>${vl.name}</span>
          <span><b>A:${va}</b> vs <b style="color:${vl.color}">B:${vb}</b> (${diff >= 0 ? "+" : ""}${diff})</span>
        </div>
        <div class="val-track" style="height:5px;margin-bottom:2px"><div class="val-fill" style="width:${va}%;background:rgba(255,255,255,0.35)"></div></div>
        <div class="val-track" style="height:6px"><div class="val-fill" style="width:${vb}%;background:${vl.color}"></div></div>
      </div>
    `;
  }).join("");

  const chainHtml = cmp.chain.map((step) => `<li>${step}</li>`).join("");

  const techDiffHtml = `
    <div style="font-size:11px;margin-bottom:4px;color:var(--muted)">仅 A 分支涌现：</div>
    <div class="tech-wrap" style="margin-bottom:8px">
      ${cmp.onlyA.length ? cmp.onlyA.map((t) => `<span class="tech-tag ${t.valence}">${t.name}</span>`).join("") : `<span style="font-size:11px;color:var(--muted)">无</span>`}
    </div>
    <div style="font-size:11px;margin-bottom:4px;color:var(--muted)">仅 B 分支涌现：</div>
    <div class="tech-wrap">
      ${cmp.onlyB.length ? cmp.onlyB.map((t) => `<span class="tech-tag ${t.valence}">${t.name}</span>`).join("") : `<span style="font-size:11px;color:var(--muted)">无</span>`}
    </div>
  `;

  drawerBody.innerHTML = `
    <div class="node-banner">
      <div class="node-label" style="color:var(--gold)">反事实因果对比桥</div>
      <div class="node-sub" style="margin-top:4px">
        <b>A</b>: ${cmp.nodeA.state.year} ${cmp.nodeA.branchLabel}<br/>
        <b>B</b>: ${cmp.nodeB.state.year} ${cmp.nodeB.branchLabel}
      </div>
    </div>

    <div>
      <div class="sec-title"><span>逐步因果传导链</span></div>
      <ul class="causal-list">${chainHtml}</ul>
    </div>

    <div>
      <div class="sec-title"><span>核心社会与空间指标对照</span></div>
      <table class="cmp-table">
        <thead><tr><th>指标</th><th>A</th><th>B</th><th>差值</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>

    <div>
      <div class="sec-title"><span>四种价值尺度权衡 (A 灰 vs B 彩)</span></div>
      ${lensCmpHtml}
    </div>

    <div>
      <div class="sec-title"><span>涌现范式分叉</span></div>
      ${techDiffHtml}
    </div>
  `;
}

init().catch((err) => {
  console.error("Prototype C init failed:", err);
  drawerBody.innerHTML = `<div class="node-banner">加载失败：${err.message}</div>`;
});

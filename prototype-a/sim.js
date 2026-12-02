// PROTOTYPE A — CIVILIZATION AS A NETWORK (Pure Deterministic Network-Flow & Migration Simulation Engine)
// Zero DOM dependencies. Runs identically in Browser and Node counterfactual verification tests.
//
// Real mechanisms simulated every monthly tick (dt = 1/12 year):
//   1. Capacity-constrained Electricity Grid flow (MW) with ohmic distance loss & hard MW edge limits.
//      Starved cities suffer proportional factory/service brownouts!
//   2. Capacity-constrained Freight Rail flow (Food + Manufactured Goods) with hard tonnage limits.
//      Saturated corridors cause local shortages, food inflation, and industrial stalls!
//   3. Commuter & Fiber Network: computes shortest-path commute times between all city pairs.
//      Workers in greener/cheaper neighbors physically commute to high-job hubs (relieving housing strain),
//      while Knowledge diffuses organically along connected corridors (replacing any static tech tree!).
//   4. Endogenous Population Migration: citizens relocate along connected corridors toward higher utility
//      (effective wages, power/food fulfillment, housing slack, and ecological quality).

export const LINK_TYPES = {
  power: {
    id: "power", name: "高压输电网", short: "电网", color: "#f2c14e",
    caps: [450, 980, 1950], // MW per tier
    buildCostPerKm: 0.42,
    upgradeMult: [1, 1.35, 1.9],
    upkeepPerKm: 0.008,
    unit: "MW",
  },
  freight: {
    id: "freight", name: "区域货运铁路", short: "货运", color: "#52c98c",
    caps: [280, 620, 1250], // tons/month index
    buildCostPerKm: 0.62,
    upgradeMult: [1, 1.45, 2.05],
    upkeepPerKm: 0.012,
    unit: "kt",
  },
  commute: {
    id: "commute", name: "城际快轨与光网", short: "通勤", color: "#56b8f5",
    caps: [45, 110, 240], // 万人次通勤 + 知识带宽
    buildCostPerKm: 0.78,
    upgradeMult: [1, 1.5, 2.2],
    upkeepPerKm: 0.014,
    unit: "万",
  },
};

export const CITY_ROLES = {
  balanced: { name: "综合均衡", color: "#a8b8c8", powerMod: 1.0, foodMod: 1.0, goodsMod: 1.0, sciMod: 1.0, housingMod: 1.0, ecoMod: 1.0 },
  power_hub: { name: "清洁能源基地", color: "#f2c14e", powerMod: 1.55, foodMod: 0.85, goodsMod: 0.9, sciMod: 0.9, housingMod: 0.95, ecoMod: 0.94 },
  agro_belt: { name: "现代农产腹地", color: "#7bd46c", powerMod: 0.9, foodMod: 1.55, goodsMod: 0.75, sciMod: 0.85, housingMod: 1.05, ecoMod: 1.08 },
  industry: { name: "先进制造枢纽", color: "#e88a4a", powerMod: 0.85, foodMod: 0.75, goodsMod: 1.65, sciMod: 1.05, housingMod: 0.92, ecoMod: 0.86 },
  science_hub: { name: "科教智算中心", color: "#56b8f5", powerMod: 0.75, foodMod: 0.7, goodsMod: 1.25, sciMod: 1.75, housingMod: 0.92, ecoMod: 0.98 },
  eco_town: { name: "生态宜居社区", color: "#4ac2a2", powerMod: 0.9, foodMod: 1.05, goodsMod: 0.72, sciMod: 0.95, housingMod: 1.32, ecoMod: 1.18 },
};

const RAD = Math.PI / 180;
export function haversineKm(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(s));
}

/** Mountain crossing multiplier: crossing Wuzhishan / Qiongzhong interior highlands costs up to 2.2× more! */
export function terrainFactor(a, b, data) {
  const midLon = (a.lon + b.lon) / 2;
  const midLat = (a.lat + b.lat) / 2;
  const dPeak = Math.hypot(midLon - 109.68, midLat - 18.92);
  const elevAvg = ((a.real?.elevM || 40) + (b.real?.elevM || 40)) / 2;
  const mountain = dPeak < 0.42 ? 1 + (0.42 - dPeak) * 2.6 : 1;
  return +(Math.min(2.3, mountain + Math.max(0, elevAvg - 180) / 500)).toFixed(2);
}

export function linkCost(type, a, b, tier = 1, data = null) {
  const spec = LINK_TYPES[type];
  const km = Math.max(18, haversineKm(a, b));
  const tf = terrainFactor(a, b, data);
  return Math.round(km * spec.buildCostPerKm * tf * spec.upgradeMult[tier - 1]);
}

function defaultRole(c) {
  if (c.id === "460100") return "science_hub"; // 海口
  if (c.id === "460400" || c.id === "469007" || c.id === "469026") return "power_hub"; // 儋州/东方/昌江
  if (c.id === "469005") return "science_hub"; // 文昌
  if (c.id === "469001" || c.id === "469030" || c.id === "469025" || c.id === "469029") return "eco_town"; // 五指山/琼中/白沙/保亭
  if (c.real.foodIndex >= 900) return "agro_belt";
  return "balanced";
}

export function createNetworkSim(data, { startEmpty = false } = {}) {
  const cities = data.cities.map((c) => {
    const role = defaultRole(c);
    // Base power from real WRI GPPD MW (converted into usable steady grid capacity, minimum tiny backup generator)
    const basePower = Math.max(12, Math.round(c.real.energyMw * 0.58 + (c.real.builtupKm2 > 40 ? 45 : 15)));
    const baseFood = Math.max(18, Math.round(c.real.foodIndex * 0.24));
    const baseGoods = Math.max(14, Math.round(c.real.popWan * 1.15 + (c.id === "460400" ? 85 : c.id === "460100" ? 110 : 0)));
    const housingCap = c.real.popWan * (c.id === "460100" ? 0.88 : c.id === "460200" ? 0.94 : 1.14);
    const eco = Math.min(96, Math.max(42, Math.round(48 + c.real.forestShare * 48 - c.real.builtShare * 35)));
    return {
      idx: c.idx, id: c.id, name: c.name, lon: c.lon, lat: c.lat, real: c.real,
      role,
      pop: c.real.popWan, // 万人 (mutable simulation state)
      housingCap,
      basePower, baseFood, baseGoods,
      eco,
      knowledge: 10 + c.real.scienceCount * 14 + (c.id === "469005" ? 16 : 0),
      // Live computed flow metrics (updated every tick)
      powerGen: basePower, powerDemand: 0, powerNet: 0, powerSupplied: 0, powerFulfill: 1,
      foodGen: baseFood, foodDemand: 0, foodSupplied: 0, foodFulfill: 1,
      goodsGen: baseGoods, goodsDemand: 0, goodsSupplied: 0, goodsFulfill: 1,
      commuteOut: 0, commuteIn: 0,
      effectiveJobs: 0, housingRatio: 1, gdp: 0, utility: 50, priceIndex: 1,
      migrationDelta: 0,
      starved: false,
    };
  });

  const sim = {
    year: 2026,
    month: 0, // 0..11
    tick: 0,
    budget: 340, // 亿元基础设施投资基金
    incomePerMonth: 0,
    upkeepPerMonth: 0,
    cities,
    links: [], // { id, a, b, type, tier, km, terrainFactor, cap, flow, loadRatio, dir, congested }
    nextLinkId: 1,
    alerts: [],
    history: [], // yearly snapshots for verification & sparklines
    data,
  };

  // Start with a minimal realistic 2026 backbone (ONLY local western power to Chengmai, NOT yet reaching Haikou's full demand!)
  // So the player IMMEDIATELY sees Haikou starving for power & food and feels the thrill of building the network!
  if (!startEmpty) {
    const byName = (n) => cities.find((c) => c.name === n)?.idx;
    const addInit = (n1, n2, type, tier = 1) => {
      const a = byName(n1), b = byName(n2);
      if (a != null && b != null) addLink(sim, a, b, type, { free: true, tier });
    };
    addInit("澄迈", "海口", "power", 1); // Only 450 MW into Haikou — immediately hits near capacity!
    addInit("儋州", "澄迈", "freight", 1);
    addInit("文昌", "海口", "freight", 1);
    addInit("海口", "琼海", "commute", 1);
  }

  evaluateFlows(sim);
  recordHistory(sim);
  return sim;
}

export function findLink(sim, a, b, type) {
  return sim.links.find((l) => l.type === type && ((l.a === a && l.b === b) || (l.a === b && l.b === a)));
}

export function addLink(sim, a, b, type, { free = false, tier = 1 } = {}) {
  if (a === b || !LINK_TYPES[type]) return { ok: false, error: "无效连接" };
  const existing = findLink(sim, a, b, type);
  if (existing) return upgradeLink(sim, existing.id);
  const ca = sim.cities[a], cb = sim.cities[b];
  if (!ca || !cb) return { ok: false, error: "城市不存在" };
  const cost = free ? 0 : linkCost(type, ca, cb, tier, sim.data);
  if (sim.budget < cost) return { ok: false, error: `基建资金不足（需 ${cost}，当前 ${Math.round(sim.budget)}）` };
  sim.budget -= cost;
  const km = Math.max(18, Math.round(haversineKm(ca, cb)));
  const tf = terrainFactor(ca, cb, sim.data);
  const link = {
    id: sim.nextLinkId++, a, b, type, tier, km, terrainFactor: tf,
    cap: LINK_TYPES[type].caps[tier - 1],
    flow: 0, loadRatio: 0, dir: 1, congested: false,
  };
  sim.links.push(link);
  evaluateFlows(sim);
  return { ok: true, link, cost };
}

export function upgradeLink(sim, linkId) {
  const link = sim.links.find((l) => l.id === linkId);
  if (!link) return { ok: false, error: "线路不存在" };
  if (link.tier >= 3) return { ok: false, error: "该走廊已达最高等级（Tier 3）" };
  const nextTier = link.tier + 1;
  const cost = linkCost(link.type, sim.cities[link.a], sim.cities[link.b], nextTier, sim.data);
  if (sim.budget < cost) return { ok: false, error: `升级资金不足（需 ${cost}）` };
  sim.budget -= cost;
  link.tier = nextTier;
  link.cap = LINK_TYPES[link.type].caps[nextTier - 1];
  evaluateFlows(sim);
  return { ok: true, link, cost };
}

export function removeLink(sim, linkId) {
  const idx = sim.links.findIndex((l) => l.id === linkId);
  if (idx < 0) return { ok: false, error: "线路不存在" };
  const [removed] = sim.links.splice(idx, 1);
  sim.budget += Math.round(linkCost(removed.type, sim.cities[removed.a], sim.cities[removed.b], removed.tier, sim.data) * 0.35);
  evaluateFlows(sim);
  return { ok: true };
}

export function setCityRole(sim, cityIdx, roleId) {
  const c = sim.cities[cityIdx];
  if (!c || !CITY_ROLES[roleId]) return { ok: false, error: "无效定位" };
  if (c.role === roleId) return { ok: true };
  if (sim.budget < 18) return { ok: false, error: "调整产业定位需 18 资金" };
  sim.budget -= 18;
  c.role = roleId;
  evaluateFlows(sim);
  return { ok: true };
}

/**
 * Capacity-constrained multi-commodity shortest-path flow solver!
 * Routes surplus from producer nodes to deficit nodes over active links of `type`, respecting hard edge capacity `cap`
 * and distance transmission loss `lossPer100Km`. Updates each edge's `flow`, `dir`, `loadRatio`, and `congested`.
 */
function solveCommodityFlow(sim, type, supplyArr, demandArr, lossPer100Km) {
  const n = sim.cities.length;
  const links = sim.links.filter((l) => l.type === type);
  // Residual capacity on undirected link: we track signed flow f in [-cap, +cap] where + is a->b, - is b->a
  const edgeFlow = new Map();
  for (const l of links) edgeFlow.set(l.id, 0);

  const surplus = supplyArr.map((s, i) => Math.max(0, s - demandArr[i]));
  const deficit = demandArr.map((d, i) => Math.max(0, d - supplyArr[i]));
  const delivered = supplyArr.map((s, i) => Math.min(s, demandArr[i]));

  // Build adjacency list
  const adj = Array.from({ length: n }, () => []);
  for (const l of links) {
    adj[l.a].push({ to: l.b, link: l, sign: 1 });
    adj[l.b].push({ to: l.a, link: l, sign: -1 });
  }

  // Greedily push flow from largest deficits along shortest available-capacity paths (Edmonds-Karp / min-cost style)
  const deficitOrder = Array.from({ length: n }, (_, i) => i).sort((a, b) => deficit[b] - deficit[a]);
  for (const dst of deficitOrder) {
    let guard = 0;
    while (deficit[dst] > 0.5 && guard++ < 12) {
      // Dijkstra backwards from dst to find nearest node with surplus > 0.5 using residual edges
      const dist = new Float64Array(n).fill(Infinity);
      const prev = new Array(n).fill(null);
      const visited = new Uint8Array(n);
      dist[dst] = 0;
      let bestSrc = -1;

      for (let iter = 0; iter < n; iter++) {
        let u = -1, bestD = Infinity;
        for (let i = 0; i < n; i++) if (!visited[i] && dist[i] < bestD) { bestD = dist[i]; u = i; }
        if (u < 0) break;
        visited[u] = 1;
        if (u !== dst && surplus[u] > 0.5) { bestSrc = u; break; }
        for (const e of adj[u]) {
          // Flow goes e.to -> u, which means along link in direction -e.sign
          const curF = edgeFlow.get(e.link.id);
          const flowDir = -e.sign; // +1 means a->b, -1 means b->a
          const avail = flowDir > 0 ? e.link.cap - curF : e.link.cap + curF;
          if (avail <= 0.5) continue;
          const nd = dist[u] + e.link.km;
          if (nd < dist[e.to]) {
            dist[e.to] = nd;
            prev[e.to] = { next: u, link: e.link, flowDir };
          }
        }
      }
      if (bestSrc < 0) break;

      // Walk path bestSrc -> ... -> dst to compute bottleneck capacity & total km loss
      let pathKm = 0;
      let bottleneck = surplus[bestSrc];
      const hops = [];
      let cur = bestSrc;
      while (cur !== dst) {
        const step = prev[cur];
        const curF = edgeFlow.get(step.link.id);
        const avail = step.flowDir > 0 ? step.link.cap - curF : step.link.cap + curF;
        bottleneck = Math.min(bottleneck, avail);
        pathKm += step.link.km;
        hops.push(step);
        cur = step.next;
      }
      const lossFactor = Math.max(0.55, 1 - (pathKm / 100) * lossPer100Km);
      const send = Math.min(bottleneck, deficit[dst] / lossFactor);
      if (send <= 0.2) break;

      surplus[bestSrc] -= send;
      const arrived = send * lossFactor;
      delivered[dst] += arrived;
      deficit[dst] = Math.max(0, deficit[dst] - arrived);
      for (const h of hops) {
        edgeFlow.set(h.link.id, edgeFlow.get(h.link.id) + h.flowDir * send);
      }
    }
  }

  for (const l of links) {
    const f = edgeFlow.get(l.id) || 0;
    l.flow = +Math.abs(f).toFixed(1);
    l.dir = f >= 0 ? 1 : -1;
    l.loadRatio = +(Math.abs(f) / Math.max(1, l.cap)).toFixed(3);
    l.congested = l.loadRatio >= 0.9;
  }

  return delivered;
}

/** Recompute all network flows, commuting, knowledge diffusion, city output & alerts cleanly from current state. */
export function evaluateFlows(sim) {
  const cities = sim.cities;
  const n = cities.length;

  // 1. Raw production & demand per city (depends on real baseline + role + knowledge + population!)
  const pSup = new Array(n), pDem = new Array(n);
  const fSup = new Array(n), fDem = new Array(n);
  for (let i = 0; i < n; i++) {
    const c = cities[i];
    const r = CITY_ROLES[c.role];
    const kMult = 1 + Math.min(0.85, (c.knowledge - 10) * 0.008);
    // Power generation & demand (Haikou starts heavily power-deficit because real GPPD energy_mw = 0!)
    c.powerGen = +(c.basePower * r.powerMod * (1 + (c.knowledge - 10) * 0.003)).toFixed(1);
    c.powerDemand = +(c.pop * (c.role === "science_hub" ? 2.45 : c.role === "industry" ? 2.25 : 1.35) + (c.id === "460100" ? 140 : 0)).toFixed(1);
    pSup[i] = c.powerGen;
    pDem[i] = c.powerDemand;

    // Food + essential agricultural output vs population consumption
    c.foodGen = +(c.baseFood * r.foodMod * kMult).toFixed(1);
    c.foodDemand = +(c.pop * 1.42).toFixed(1);
    fSup[i] = c.foodGen;
    fDem[i] = c.foodDemand;
  }

  // 2. Solve physical Power Grid flow (MW, 3.5% loss per 100 km)
  const pDel = solveCommodityFlow(sim, "power", pSup, pDem, 0.035);
  for (let i = 0; i < n; i++) {
    const c = cities[i];
    c.powerSupplied = +pDel[i].toFixed(1);
    c.powerFulfill = +(Math.min(1, pDel[i] / Math.max(1, c.powerDemand))).toFixed(3);
    c.powerNet = +(c.powerGen - c.powerDemand).toFixed(1);
  }

  // 3. Solve physical Freight Rail flow (Food + Goods combined freight demand, 1.5% logistics friction per 100 km)
  const gSup = new Array(n), gDem = new Array(n);
  for (let i = 0; i < n; i++) {
    const c = cities[i];
    const r = CITY_ROLES[c.role];
    const kMult = 1 + Math.min(0.85, (c.knowledge - 10) * 0.009);
    // Industrial output is DIRECTLY throttled by power fulfillment (brownouts stall factories!)
    const powerEff = 0.28 + 0.72 * c.powerFulfill;
    c.goodsGen = +(c.baseGoods * r.goodsMod * kMult * powerEff).toFixed(1);
    c.goodsDemand = +(c.pop * 1.25).toFixed(1);
    gSup[i] = fSup[i] + c.goodsGen * 0.65;
    gDem[i] = fDem[i] + c.goodsDemand * 0.65;
  }
  const frDel = solveCommodityFlow(sim, "freight", gSup, gDem, 0.015);
  for (let i = 0; i < n; i++) {
    const c = cities[i];
    const totalDem = Math.max(1, gDem[i]);
    const ratio = Math.min(1, frDel[i] / totalDem);
    c.foodSupplied = +(c.foodDemand * ratio).toFixed(1);
    c.foodFulfill = +ratio.toFixed(3);
    c.goodsFulfill = +ratio.toFixed(3);
    c.priceIndex = +(1 + (1 - ratio) * 0.9 + (1 - c.powerFulfill) * 0.5).toFixed(2);
  }

  // 4. Solve Commuter & Knowledge Links: workers commute from housing-surplus cities to job-rich crowded hubs!
  for (const c of cities) { c.commuteOut = 0; c.commuteIn = 0; }
  const comLinks = sim.links.filter((l) => l.type === "commute");
  for (const l of comLinks) {
    const ca = cities[l.a], cb = cities[l.b];
    // Commute direction: from city with better housing slack to city with tighter housing / higher jobs!
    const pressureA = ca.pop / Math.max(1, ca.housingCap);
    const pressureB = cb.pop / Math.max(1, cb.housingCap);
    const diff = pressureB - pressureA; // >0 means workers live in A and commute to B
    const rawCommute = Math.min(l.cap, Math.abs(diff) * Math.min(ca.pop, cb.pop) * 0.55 + Math.min(ca.pop, cb.pop) * 0.06);
    l.flow = +rawCommute.toFixed(1);
    l.dir = diff >= 0 ? 1 : -1;
    l.loadRatio = +(rawCommute / Math.max(1, l.cap)).toFixed(3);
    l.congested = l.loadRatio >= 0.9;
    if (diff >= 0) { ca.commuteOut += rawCommute; cb.commuteIn += rawCommute; }
    else { cb.commuteOut += rawCommute; ca.commuteIn += rawCommute; }
  }

  // 5. Compute city effective housing, GDP, utility, and alerts
  let totalGdp = 0;
  const alerts = [];
  for (const c of cities) {
    const r = CITY_ROLES[c.role];
    const effectiveHousing = c.housingCap * r.housingMod + c.commuteIn * 0.85;
    c.housingRatio = +(effectiveHousing / Math.max(1, c.pop)).toFixed(3);
    const supplyHealth = 0.52 * c.powerFulfill + 0.48 * c.foodFulfill;
    const kMult = 1 + Math.min(1.2, (c.knowledge - 10) * 0.011);
    c.gdp = +(c.pop * 0.62 * supplyHealth * kMult * (0.75 + 0.25 * Math.min(1.2, c.housingRatio))).toFixed(1);
    c.utility = +(
      32 * c.powerFulfill +
      30 * c.foodFulfill +
      20 * Math.min(1.1, c.housingRatio) +
      14 * (c.eco / 100) +
      Math.min(12, c.knowledge * 0.12)
    ).toFixed(1);
    c.starved = c.powerFulfill < 0.82 || c.foodFulfill < 0.82;
    totalGdp += c.gdp;
    if (c.powerFulfill < 0.82) alerts.push({ kind: "power", city: c.idx, text: `${c.name} 供电不足（${Math.round(c.powerFulfill * 100)}%）：需扩建高压输电走廊` });
    else if (c.foodFulfill < 0.82) alerts.push({ kind: "freight", city: c.idx, text: `${c.name} 物资/粮食短缺（${Math.round(c.foodFulfill * 100)}%）：需连接货运铁路` });
  }
  for (const l of sim.links) {
    if (l.congested) {
      alerts.push({ kind: "congestion", link: l.id, text: `${sim.cities[l.a].name}—${sim.cities[l.b].name} ${LINK_TYPES[l.type].short}走廊过载（${Math.round(l.loadRatio * 100)}%），点击线路扩容！` });
    }
  }
  sim.alerts = alerts.slice(0, 6);
  sim.upkeepPerMonth = +sim.links.reduce((s, l) => s + l.km * LINK_TYPES[l.type].upkeepPerKm * l.tier, 0).toFixed(2);
  sim.incomePerMonth = +(totalGdp * 0.022).toFixed(2);
  sim.totalGdp = +totalGdp.toFixed(1);
}

/** Advance simulation by 1 month (dt = 1/12 year): budget, knowledge diffusion, housing growth, and network migration! */
export function stepNetworkMonth(sim) {
  sim.tick += 1;
  sim.month += 1;
  if (sim.month >= 12) { sim.month = 0; sim.year += 1; }

  evaluateFlows(sim);
  sim.budget = Math.max(-60, +(sim.budget + sim.incomePerMonth - sim.upkeepPerMonth).toFixed(2));

  // 1. Knowledge generation & organic diffusion along Commuter/Fiber links (NO static tech tree!)
  const dKnow = new Float64Array(sim.cities.length);
  for (let i = 0; i < sim.cities.length; i++) {
    const c = sim.cities[i];
    const r = CITY_ROLES[c.role];
    dKnow[i] += (0.08 + c.real.scienceCount * 0.14) * r.sciMod * c.powerFulfill;
  }
  for (const l of sim.links) {
    if (l.type !== "commute") continue;
    const ca = sim.cities[l.a], cb = sim.cities[l.b];
    const diff = (ca.knowledge - cb.knowledge) * (0.035 * l.tier);
    dKnow[l.a] -= diff * 0.2;
    dKnow[l.b] += diff;
    dKnow[l.a] += Math.max(0, -diff);
  }
  for (let i = 0; i < sim.cities.length; i++) {
    sim.cities[i].knowledge = Math.min(130, +(sim.cities[i].knowledge + dKnow[i]).toFixed(2));
  }

  // 2. Endogenous population migration along connected corridors (commute & freight links carry migrants!)
  const dPop = new Float64Array(sim.cities.length);
  for (const l of sim.links) {
    if (l.type === "power") continue;
    const ca = sim.cities[l.a], cb = sim.cities[l.b];
    const utilDiff = cb.utility - ca.utility;
    if (Math.abs(utilDiff) < 1.2) continue;
    const speed = l.type === "commute" ? 0.0028 * l.tier : 0.0011 * l.tier;
    const move = Math.sign(utilDiff) * Math.min(1.4, Math.abs(utilDiff) * speed * Math.min(ca.pop, cb.pop) * 0.08);
    dPop[l.a] -= move;
    dPop[l.b] += move;
  }

  // 3. Natural demographic & housing capacity adaptation
  for (let i = 0; i < sim.cities.length; i++) {
    const c = sim.cities[i];
    const r = CITY_ROLES[c.role];
    const natural = c.pop * (c.utility >= 65 ? 0.0014 : c.utility >= 50 ? 0.0004 : -0.0016);
    c.migrationDelta = +dPop[i].toFixed(3);
    c.pop = Math.max(4, +(c.pop + natural + dPop[i]).toFixed(3));
    // Housing expands slowly where GDP & fulfillment are healthy
    if (c.powerFulfill > 0.85 && c.foodFulfill > 0.85) {
      c.housingCap = +(c.housingCap + (c.pop - c.housingCap) * 0.015 + 0.06 * r.housingMod).toFixed(3);
    }
    // Eco adjusts gently based on role
    const targetEco = Math.min(98, Math.max(30, (48 + c.real.forestShare * 48 - c.real.builtShare * 35) * r.ecoMod));
    c.eco = +(c.eco + (targetEco - c.eco) * 0.02).toFixed(2);
  }

  evaluateFlows(sim);
  if (sim.month === 0) recordHistory(sim);
}

export function summaryOfNetwork(sim) {
  const totalPop = sim.cities.reduce((s, c) => s + c.pop, 0);
  const avgPower = sim.cities.reduce((s, c) => s + c.powerFulfill * c.pop, 0) / Math.max(1, totalPop);
  const avgFood = sim.cities.reduce((s, c) => s + c.foodFulfill * c.pop, 0) / Math.max(1, totalPop);
  const avgUtil = sim.cities.reduce((s, c) => s + c.utility * c.pop, 0) / Math.max(1, totalPop);
  const avgKnow = sim.cities.reduce((s, c) => s + c.knowledge * c.pop, 0) / Math.max(1, totalPop);
  const hk = sim.cities.find((c) => c.id === "460100");
  return {
    year: sim.year,
    totalPop: +totalPop.toFixed(1),
    totalGdp: sim.totalGdp,
    avgPower: +avgPower.toFixed(3),
    avgFood: +avgFood.toFixed(3),
    avgUtil: +avgUtil.toFixed(1),
    avgKnow: +avgKnow.toFixed(1),
    haikouPop: +(hk?.pop || 0).toFixed(1),
    haikouPower: +(hk?.powerFulfill || 0).toFixed(3),
    haikouHousing: +(hk?.housingRatio || 0).toFixed(3),
    congestedCount: sim.links.filter((l) => l.congested).length,
    linkCount: sim.links.length,
  };
}

function recordHistory(sim) {
  sim.history.push(summaryOfNetwork(sim));
}

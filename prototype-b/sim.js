// CHINACIV · Experiment 001 — Prototype B: Civilization as a Living World
// Pure deterministic 72x60 cellular urban-growth, Dijkstra accessibility,
// Alonso-Muth-Mills bid-rent, urban lifecycle, and Terra-Nil ecological recovery engine.
// The player NEVER places individual buildings — only zones, transit rails, civic anchors, and heritage pins.

export const BRUSHES = {
  rail: { id: "rail", name: "轨道走廊", short: "铺设高速轨道，重塑可达性与地租", cost: 4.5, radius: 0 },
  res: { id: "res", name: "居住划区", short: "允许住宅自发萌芽与垂直加密", cost: 1.0, radius: 2 },
  innov: { id: "innov", name: "科创产业区", short: "吸引企业与岗位，抬升周边地租", cost: 2.2, radius: 1 },
  eco: { id: "eco", name: "雨林保育区", short: "禁建并主动恢复热带雨林冠层与宜居度", cost: 1.4, radius: 2 },
  anchor: { id: "anchor", name: "公共锚点", short: "大学/医院/清洁枢纽，强力辐射岗位与可达性", cost: 26, radius: 0 },
  heritage: { id: "heritage", name: "文脉保护", short: "锁定低密历史街区，抵御高地租拆建", cost: 3.0, radius: 1 },
  clear: { id: "clear", name: "撤销划区", short: "解除划区或拆除轨道，归还自然演化", cost: 0.4, radius: 1 },
};

const ZONE_NONE = 0;
const ZONE_RES = 1;
const ZONE_INNOV = 2;
const ZONE_ECO = 3;

export const ZONE_CODES = {
  none: ZONE_NONE,
  res: ZONE_RES,
  innov: ZONE_INNOV,
  eco: ZONE_ECO,
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Fast binary min-heap for exact 72x60 multi-source Dijkstra accessibility
class MinHeap {
  constructor() {
    this.k = [];
    this.v = [];
  }
  get size() {
    return this.k.length;
  }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v;
    const topV = v[0];
    const lastK = k.pop();
    const lastV = v.pop();
    if (k.length > 0) {
      let i = 0;
      const n = k.length;
      while (true) {
        let l = (i << 1) + 1;
        let r = l + 1;
        let sm = i;
        if (l < n && k[l] < lastK) sm = l;
        if (r < n && k[r] < (sm === i ? lastK : k[sm])) sm = r;
        if (sm === i) break;
        k[i] = k[sm];
        v[i] = v[sm];
        i = sm;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return topV;
  }
}

export function lonLatToGrid(lon, lat, bbox, w, h) {
  const gx = clamp(Math.floor(((lon - bbox.minLon) / (bbox.maxLon - bbox.minLon)) * w), 0, w - 1);
  const gy = clamp(Math.floor(((bbox.maxLat - lat) / (bbox.maxLat - bbox.minLat)) * h), 0, h - 1);
  return [gx, gy];
}

export function gridToLonLat(gx, gy, bbox, w, h) {
  const lon = bbox.minLon + ((gx + 0.5) / w) * (bbox.maxLon - bbox.minLon);
  const lat = bbox.maxLat - ((gy + 0.5) / h) * (bbox.maxLat - bbox.minLat);
  return [lon, lat];
}

export function createLivingWorld(hainanData) {
  const { w, h, cells } = hainanData.grid;
  const N = w * h;

  const land = new Uint8Array(N);
  const elev = new Float32Array(N);      // 0..1867m
  const slope = new Float32Array(N);     // 0..1 normalized steepness
  const coast = new Uint8Array(N);       // 1 if adjacent to ocean
  const forest = new Float32Array(N);    // 0..1 canopy density
  const crop = new Float32Array(N);      // 0..1 farmland
  const urban = new Float32Array(N);     // 0..1 continuous built intensity
  const age = new Float32Array(N);       // years since built/renewed
  const era = new Uint8Array(N);         // 0=2026 town, 1=modern mid-rise, 2=eco-tech tower, 3=arcology
  const zone = new Uint8Array(N);        // 0=none, 1=res, 2=innov, 3=eco
  const rail = new Uint8Array(N);        // 0/1 transit rail spine
  const anchor = new Uint8Array(N);      // 0/1 civic university/medical/clean hub
  const heritage = new Uint8Array(N);    // 0/1 preserved low-rise quarter

  const access = new Float32Array(N);    // 0..1 Dijkstra accessibility
  const rent = new Float32Array(N);      // 0..1 Alonso-Muth-Mills bid-rent
  const pop = new Float32Array(N);       // population in 万 (10k)
  const jobs = new Float32Array(N);      // jobs in 万 (10k)
  const heat = new Float32Array(N);      // 0..1 urban heat / ecological stress
  const region = new Uint8Array(N);      // 0=North(Haikou), 1=South(Sanya), 2=West, 3=East, 4=Central

  let landCount = 0;
  for (let i = 0; i < N; i++) {
    const c = cells[i];
    if (!c) continue;
    land[i] = 1;
    landCount++;
    elev[i] = c[0];
    crop[i] = c[1] / 100;
    forest[i] = c[2] / 100;
    urban[i] = (c[3] / 100) * 0.62;
    if (urban[i] > 0.08) {
      age[i] = 10 + (i % 18);
      era[i] = urban[i] > 0.35 ? 1 : 0;
    }
  }

  // Compute slope, coastal mask, and 5 geographic regions
  for (let gy = 0; gy < h; gy++) {
    for (let gx = 0; gx < w; gx++) {
      const i = gy * w + gx;
      if (!land[i]) continue;
      let maxDiff = 0;
      let touchesSea = 0;
      const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
      for (const [dx, dy] of dirs) {
        const nx = gx + dx, ny = gy + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h || !land[ny * w + nx]) {
          touchesSea = 1;
        } else {
          const d = Math.abs(elev[i] - elev[ny * w + nx]);
          if (d > maxDiff) maxDiff = d;
        }
      }
      coast[i] = touchesSea;
      slope[i] = clamp(maxDiff / 420, 0, 1);

      const [lon, lat] = gridToLonLat(gx, gy, hainanData.bbox, w, h);
      if (elev[i] > 380 && lon > 109.15 && lon < 110.1 && lat > 18.6 && lat < 19.35) {
        region[i] = 4; // Central Rainforest Highlands
      } else if (lat >= 19.65 && lon >= 109.85) {
        region[i] = 0; // North (Haikou-Wenchang-Chengmai)
      } else if (lat <= 18.62) {
        region[i] = 1; // South (Sanya-Lingshui-Ledong south)
      } else if (lon < 109.55) {
        region[i] = 2; // West (Danzhou-Dongfang-Changjiang)
      } else {
        region[i] = 3; // East (Qionghai-Wanning)
      }
    }
  }

  // Anchor real 18 Hainan cities onto the grid (2026 baseline)
  const cities = hainanData.cities.map((c) => {
    const [gx, gy] = lonLatToGrid(c.lon, c.lat, hainanData.bbox, w, h);
    // Ensure snapped to nearest land cell if city point lies on shoreline pixel
    let bestGx = gx, bestGy = gy, bestD = 999;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = gx + dx, ny = gy + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && land[ny * w + nx]) {
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            bestGx = nx;
            bestGy = ny;
          }
        }
      }
    }
    return {
      idx: c.idx,
      name: c.name,
      lon: c.lon,
      lat: c.lat,
      gx: bestGx,
      gy: bestGy,
      cellIdx: bestGy * w + bestGx,
      realPopWan: c.real.popWan,
      realSci: c.real.scienceCount,
      realHeritage: c.real.heritageCount,
    };
  });

  // Seed 2026 real urban cores, baseline population, jobs, initial civic anchors & heritage
  let totalSeedPop = 0;
  for (const c of cities) {
    const r = Math.max(2, Math.round(1.5 + Math.sqrt(c.realPopWan / 25)));
    let wSum = 0;
    const weights = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = c.gx + dx, ny = c.gy + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const idx = ny * w + nx;
        if (!land[idx]) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > r * r + 1) continue;
        const wt = Math.exp(-d2 / (r * 1.15)) * (1 - slope[idx] * 0.65);
        weights.push([idx, wt]);
        wSum += wt;
      }
    }
    for (const [idx, wt] of weights) {
      const share = wt / Math.max(0.001, wSum);
      const addPop = c.realPopWan * share;
      pop[idx] += addPop;
      jobs[idx] += addPop * (c.idx === 0 ? 0.58 : c.idx === 2 ? 0.52 : 0.44);
      const uBoost = clamp(Math.sqrt(addPop / 16) * 0.85, 0, 0.78);
      if (uBoost > urban[idx]) urban[idx] = uBoost;
      if (urban[idx] > 0.22 && zone[idx] === ZONE_NONE) {
        zone[idx] = urban[idx] > 0.48 && (c.idx === 0 || c.idx === 2) ? ZONE_INNOV : ZONE_RES;
      }
      if (urban[idx] > 0.35) {
        forest[idx] = Math.max(0.06, forest[idx] * (1 - urban[idx] * 0.75));
      }
    }
    totalSeedPop += c.realPopWan;

    // Real 2026 university/civic hubs in Haikou & Sanya
    if (c.idx === 0 || c.idx === 2) {
      anchor[c.cellIdx] = 1;
      era[c.cellIdx] = 1;
    }
    // Preserve one historic quarter in Haikou Qilou & Wuzhishan Li heritage
    if (c.idx === 0 && c.gy + 1 < h && land[(c.gy + 1) * w + c.gx]) {
      heritage[(c.gy + 1) * w + c.gx] = 1;
    }
  }

  // Real 2026 baseline: short coastal rail stub near Haikou-Chengmai and Sanya coast, NOT full island ring yet
  // (Gives player a huge meaningful spatial decision: reinforce Haikou vs build full polycentric ring!)
  const seedRailLine = (x0, y0, x1, y1) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let s = 0; s <= steps; s++) {
      const gx = Math.round(x0 + ((x1 - x0) * s) / Math.max(1, steps));
      const gy = Math.round(y0 + ((y1 - y0) * s) / Math.max(1, steps));
      const idx = gy * w + gx;
      if (land[idx]) rail[idx] = 1;
    }
  };
  // Initial 2026 eastern short segment Haikou -> Wenchang only
  seedRailLine(cities[0].gx, cities[0].gy, cities[4].gx, cities[4].gy);

  // Baseline central Wuzhishan core natural park (small 2026 core — player can expand or encroach!)
  for (let i = 0; i < N; i++) {
    if (land[i] && elev[i] > 1050) {
      zone[i] = ZONE_ECO;
    }
  }

  const sim = {
    w,
    h,
    N,
    landCount,
    bbox: hainanData.bbox,
    year: 2026,
    quarter: 1,
    tick: 0,
    budget: 240, // Spatial planning fiscal capacity (public infrastructure fund)
    totalPopWan: totalSeedPop,
    cities,
    land,
    elev,
    slope,
    coast,
    forest,
    crop,
    urban,
    age,
    era,
    zone,
    rail,
    anchor,
    heritage,
    access,
    rent,
    pop,
    jobs,
    heat,
    region,
    events: [
      { year: 2026, text: "2026实景基线：全岛1008万人口高度集聚海口北岸，中部五指山雨林阻隔南北。你无法直接放置建筑，只能通过划区、轨道与保育引导城市自行生长。" }
    ],
    history: [],
    dirtyField: true,
    version: 0, // increments whenever terrain/buildings visually change
  };

  recomputeSpatialFields(sim);
  recordHistory(sim);
  return sim;
}

// True multi-source Dijkstra travel-time accessibility + Alonso-Muth-Mills bid-rent
export function recomputeSpatialFields(sim) {
  const { w, h, N, land, slope, rail, anchor, zone, forest, coast, urban, jobs, access, rent, heat } = sim;

  const dist = new Float32Array(N);
  dist.fill(1e9);
  const heap = new MinHeap();

  // Seed Dijkstra from all active job/civic/rail hubs weighted by real economic gravity
  for (let i = 0; i < N; i++) {
    if (!land[i]) continue;
    const isMajorHub = anchor[i] === 1 || jobs[i] > 3.2 || (zone[i] === ZONE_INNOV && urban[i] > 0.25);
    if (isMajorHub) {
      // Larger hubs start with lower travel impedance (stronger pull)
      const hubStrength = anchor[i] ? 0.0 : clamp(1.6 - Math.log1p(jobs[i]) * 0.45, 0.15, 1.5);
      dist[i] = hubStrength;
      heap.push(hubStrength, i);
    }
  }

  // Fallback if player cleared everything
  if (heap.size === 0) {
    const hk = sim.cities[0].cellIdx;
    dist[hk] = 0;
    heap.push(0, hk);
  }

  const dirs = [
    [-1, 0, 1.0],
    [1, 0, 1.0],
    [0, -1, 1.0],
    [0, 1, 1.0],
    [-1, -1, 1.414],
    [1, -1, 1.414],
    [-1, 1, 1.414],
    [1, 1, 1.414],
  ];

  while (heap.size > 0) {
    const u = heap.pop();
    const du = dist[u];
    if (du > 28) continue;
    const ux = u % w;
    const uy = (u / w) | 0;
    const uRail = rail[u];

    for (let d = 0; d < 8; d++) {
      const nx = ux + dirs[d][0];
      const ny = uy + dirs[d][1];
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const v = ny * w + nx;
      if (!land[v]) continue;

      // Movement impedance: Rail slashes travel time by ~5x! Mountains slow non-rail steeply.
      const vRail = rail[v];
      let stepCost;
      if (uRail && vRail) {
        stepCost = (0.16 + slope[v] * 0.35) * dirs[d][2];
      } else if (uRail || vRail) {
        stepCost = (0.52 + slope[v] * 0.85) * dirs[d][2];
      } else {
        stepCost = (1.05 + slope[v] * 2.9 + (zone[v] === ZONE_ECO ? 0.45 : 0)) * dirs[d][2];
      }
      const nd = du + stepCost;
      if (nd < dist[v]) {
        dist[v] = nd;
        heap.push(nd, v);
      }
    }
  }

  // Convert travel distance to 0..1 accessibility, compute local amenity & Alonso-Muth-Mills bid-rent
  for (let gy = 0; gy < h; gy++) {
    for (let gx = 0; gx < w; gx++) {
      const i = gy * w + gx;
      if (!land[i]) {
        access[i] = 0;
        rent[i] = 0;
        heat[i] = 0;
        continue;
      }
      const a = Math.exp(-dist[i] / 7.8);
      access[i] = a;

      // Compute 5x5 neighborhood forest amenity, urban agglomeration, and innov spillover
      let nForest = 0, nUrban = 0, nInnov = 0, nCnt = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= w) continue;
          const ni = ny * w + nx;
          if (!land[ni]) continue;
          nForest += forest[ni];
          nUrban += urban[ni];
          if (zone[ni] === ZONE_INNOV || anchor[ni]) nInnov += 1;
          nCnt++;
        }
      }
      const avgF = nForest / Math.max(1, nCnt);
      const avgU = nUrban / Math.max(1, nCnt);
      const innovPull = clamp(nInnov / 8, 0, 1);

      // Urban heat island vs rainforest cooling
      const hVal = clamp(urban[i] * 0.72 + avgU * 0.42 - avgF * 0.55 - (coast[i] ? 0.12 : 0), 0, 1);
      heat[i] = hVal;

      // Alonso-Muth-Mills Bid-Rent:
      // Driven by Dijkstra accessibility + nearby jobs/agglomeration + coastal/rainforest amenity - slope - heat
      const amenity = avgF * 0.22 + (coast[i] ? 0.14 : 0) - hVal * 0.18;
      const zoneBonus = zone[i] === ZONE_INNOV ? 0.14 : zone[i] === ZONE_RES ? 0.08 : 0;
      const slopePenalty = slope[i] * 0.42;
      const rawRent = a * 0.58 + avgU * 0.24 + innovPull * 0.22 + amenity + zoneBonus - slopePenalty;
      rent[i] = zone[i] === ZONE_ECO ? clamp(rawRent * 0.25, 0, 0.35) : clamp(rawRent, 0, 1);
    }
  }

  sim.dirtyField = false;
}

// Paint a spatial brush directly onto the 72x60 terrain
export function paintBrush(sim, gx, gy, brushId, radiusOverride = null) {
  const b = BRUSHES[brushId];
  if (!b) return { changed: 0, spent: 0 };
  const r = radiusOverride !== null ? radiusOverride : b.radius;
  const { w, h, land, slope, zone, rail, anchor, heritage } = sim;

  let changed = 0;
  let spent = 0;

  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (r > 0 && dx * dx + dy * dy > r * r + 0.5) continue;
      const nx = gx + dx, ny = gy + dy;
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const i = ny * w + nx;
      if (!land[i]) continue;

      // Mountain slope multiplies real construction cost (spatial opportunity cost!)
      const terrainMult = brushId === "rail" ? 1 + slope[i] * 2.6 : 1 + slope[i] * 0.8;
      const cellCost = b.cost * terrainMult;

      if (brushId === "rail") {
        if (rail[i] === 1) continue;
        if (sim.budget < cellCost) continue;
        rail[i] = 1;
        if (zone[i] === ZONE_ECO) zone[i] = ZONE_NONE; // rail cuts through eco reserve
        sim.budget -= cellCost;
        spent += cellCost;
        changed++;
      } else if (brushId === "anchor") {
        if (anchor[i] === 1) continue;
        if (sim.budget < cellCost) continue;
        anchor[i] = 1;
        zone[i] = ZONE_INNOV;
        sim.urban[i] = Math.max(sim.urban[i], 0.38);
        sim.jobs[i] += 6.5;
        sim.budget -= cellCost;
        spent += cellCost;
        changed++;
      } else if (brushId === "res") {
        if (zone[i] === ZONE_RES) continue;
        if (sim.budget < cellCost) continue;
        zone[i] = ZONE_RES;
        sim.budget -= cellCost;
        spent += cellCost;
        changed++;
      } else if (brushId === "innov") {
        if (zone[i] === ZONE_INNOV) continue;
        if (sim.budget < cellCost) continue;
        zone[i] = ZONE_INNOV;
        sim.budget -= cellCost;
        spent += cellCost;
        changed++;
      } else if (brushId === "eco") {
        if (zone[i] === ZONE_ECO) continue;
        if (sim.budget < cellCost) continue;
        zone[i] = ZONE_ECO;
        // Reclaiming lightly built land for eco reserve
        if (sim.urban[i] < 0.25) sim.urban[i] *= 0.4;
        sim.budget -= cellCost;
        spent += cellCost;
        changed++;
      } else if (brushId === "heritage") {
        if (heritage[i] === 1) continue;
        if (sim.budget < cellCost) continue;
        heritage[i] = 1;
        sim.budget -= cellCost;
        spent += cellCost;
        changed++;
      } else if (brushId === "clear") {
        if (zone[i] === ZONE_NONE && rail[i] === 0 && heritage[i] === 0) continue;
        zone[i] = ZONE_NONE;
        rail[i] = 0;
        heritage[i] = 0;
        sim.budget = Math.max(0, sim.budget - cellCost);
        spent += cellCost;
        changed++;
      }
    }
  }

  if (changed > 0) {
    sim.dirtyField = true;
    sim.version++;
  }
  return { changed, spent };
}

// Helper for drawing a clean continuous rail line between two grid points (for drag strokes & tests)
export function paintLine(sim, x0, y0, x1, y1, brushId = "rail") {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  let totalChanged = 0, totalSpent = 0;
  for (let s = 0; s <= steps; s++) {
    const gx = Math.round(x0 + ((x1 - x0) * s) / Math.max(1, steps));
    const gy = Math.round(y0 + ((y1 - y0) * s) / Math.max(1, steps));
    const r = paintBrush(sim, gx, gy, brushId, brushId === "rail" ? 0 : null);
    totalChanged += r.changed;
    totalSpent += r.spent;
  }
  if (totalChanged > 0) recomputeSpatialFields(sim);
  return { changed: totalChanged, spent: totalSpent };
}

// Advance the living island by 1 quarter (3 months): autonomous urban sprouting,
// vertical densification, lifecycle aging/renewal, Terra-Nil rainforest regrowth, and population migration!
export function stepLivingQuarter(sim) {
  sim.tick++;
  sim.quarter++;
  if (sim.quarter > 4) {
    sim.quarter = 1;
    sim.year++;
  }

  if (sim.dirtyField || sim.tick % 2 === 1) {
    recomputeSpatialFields(sim);
  }

  const { w, h, N, land, slope, forest, crop, urban, age, era, zone, rail, anchor, heritage, access, rent, pop, jobs, heat } = sim;

  let newSprouts = 0;
  let renewals = 0;
  let ecoRestored = 0;
  let totalJobs = 0;
  let totalAttraction = 0;
  const attraction = new Float32Array(N);

  // 1. Autonomous Spatial Dynamics on every land tile
  for (let i = 0; i < N; i++) {
    if (!land[i]) continue;

    const z = zone[i];
    const r = rent[i];
    const a = access[i];
    const sl = slope[i];

    // --- ECOLOGICAL RECOVERY (Terra Nil dynamics) ---
    if (z === ZONE_ECO) {
      // Active rainforest restoration: trees grow rapidly, light sprawl recedes
      const growth = (0.068 + (1 - sl) * 0.022) * (1 - forest[i]);
      if (forest[i] < 0.98 && forest[i] + growth >= 0.72 && forest[i] < 0.72) ecoRestored++;
      forest[i] = clamp(forest[i] + growth, 0, 0.99);
      crop[i] = Math.max(0, crop[i] - 0.022);
      if (urban[i] > 0.02 && !heritage[i]) {
        urban[i] = Math.max(0, urban[i] - 0.032);
      }
      jobs[i] = Math.max(0.05, jobs[i] * 0.93 + forest[i] * 0.04); // modest eco-stewardship jobs
    } else {
      // Unprotected lowland development pressure gradually fragments forest unless zoned eco
      if (urban[i] > 0.05 || rail[i] || z === ZONE_RES || z === ZONE_INNOV) {
        forest[i] = Math.max(0.04, forest[i] - (0.008 + urban[i] * 0.014));
      } else if (urban[i] < 0.04 && sl > 0.35) {
        forest[i] = clamp(forest[i] + 0.003, 0, 0.95);
      }
    }

    // --- AUTONOMOUS URBAN SPROUTING & DENSIFICATION ---
    // Buildings NEVER require player clicks: they emerge where bid-rent & accessibility exceed threshold!
    if (z !== ZONE_ECO && sl < 0.62) {
      const sproutThresh = rail[i] ? 0.16 : z === ZONE_RES ? 0.24 : z === ZONE_INNOV ? 0.22 : 0.42;
      const cap = heritage[i]
        ? Math.min(0.42, Math.max(urban[i], 0.30)) // Heritage pins cap height/density!
        : z === ZONE_INNOV
          ? 0.98
          : z === ZONE_RES
            ? 0.92
            : rail[i]
              ? 0.64
              : 0.48; // Unzoned organic sprawl caps at low/mid-rise

      // Target density from Alonso-Muth-Mills bid-rent + rail station transit-oriented boost
      const todBoost = rail[i] ? 0.28 : 0;
      const anchorBoost = anchor[i] ? 0.32 : 0;
      const effectiveR = r + (rail[i] ? 0.14 : 0);
      const targetUrban = effectiveR > sproutThresh
        ? clamp(((effectiveR - sproutThresh) / (1 - sproutThresh)) * 0.90 + todBoost + anchorBoost, 0, cap)
        : urban[i] * 0.996;

      const prevU = urban[i];
      if (targetUrban > urban[i]) {
        const rate = (z === ZONE_RES || z === ZONE_INNOV || rail[i] ? 0.085 : 0.032) * (1 - sl * 0.65);
        urban[i] = clamp(urban[i] + (targetUrban - urban[i]) * rate, 0, cap);
        if (prevU < 0.12 && urban[i] >= 0.12) newSprouts++;
        // Urbanization consumes forest & cropland (real spatial opportunity cost!)
        const deltaU = urban[i] - prevU;
        if (deltaU > 0) {
          forest[i] = Math.max(0.03, forest[i] - deltaU * 0.92);
          crop[i] = Math.max(0, crop[i] - deltaU * 0.65);
        }
      } else if (targetUrban < urban[i] - 0.08 && !heritage[i] && !anchor[i]) {
        // Gentle urban shrinkage only where accessibility & rent collapse sharply
        urban[i] = Math.max(0, urban[i] - 0.003);
      }
    }

    // --- BUILDING LIFECYCLE: AGING, DECAY & ERA RENEWAL ---
    if (urban[i] > 0.08) {
      age[i] += 0.25;
      // High rent + innovation access triggers architectural renewal into newer civilizational eras!
      if (!heritage[i] && age[i] > 18 && r > 0.54 && urban[i] > 0.42 && era[i] < 3) {
        const nextEra = r > 0.78 && a > 0.75 && sim.year >= 2036 ? 3 : r > 0.64 && sim.year >= 2031 ? 2 : 1;
        if (nextEra > era[i]) {
          era[i] = nextEra;
          age[i] = 0;
          renewals++;
        }
      }
    } else {
      age[i] = 0;
      era[i] = 0;
    }

    // --- ENDOGENOUS JOBS & HOUSING ATTRACTION ---
    if (z !== ZONE_ECO) {
      const innovMult = z === ZONE_INNOV ? 2.45 : z === ZONE_RES ? 0.55 : 0.8;
      const eraMult = 1 + era[i] * 0.35;
      const targetJobs = urban[i] * (4.8 * innovMult * eraMult * (0.45 + a * 0.95)) + (anchor[i] ? 8.5 : 0);
      jobs[i] = jobs[i] * 0.86 + targetJobs * 0.14;
    }
    totalJobs += jobs[i];

    // Residential attractiveness: housing capacity (urban) * access * livability (low heat, forest amenity)
    const housingCap = z === ZONE_ECO
      ? 0.04
      : urban[i] * (z === ZONE_RES ? 1.55 : z === ZONE_INNOV ? 0.82 : 0.95) * (1 + era[i] * 0.28);
    const livability = clamp(1.05 - heat[i] * 0.45 + forest[i] * 0.22 + (heritage[i] ? 0.18 : 0), 0.35, 1.5);
    const attr = (housingCap * (0.35 + a * 0.95) * livability) + 0.002;
    attraction[i] = attr;
    totalAttraction += attr;
  }

  // 2. Island-wide Population Growth & Spatial Migration (Conserved + endogenous talent inflow)
  const avgForest = computeAvgForest(sim);
  const jobPull = clamp((totalJobs / Math.max(1, sim.totalPopWan * 0.48)) - 1, -0.25, 0.45);
  const ecoBonus = (avgForest - 0.52) * 0.008;
  // Quarterly net population change: grows if jobs & ecology are strong, stagnates if island overheats
  const growthRate = clamp(0.0022 + jobPull * 0.0075 + ecoBonus, -0.004, 0.011);
  sim.totalPopWan = clamp(sim.totalPopWan * (1 + growthRate), 650, 2200);

  // Smoothly migrate residents toward spatial attraction (people follow rail, jobs, housing, and clean air)
  const migSpeed = 0.085;
  let popSum = 0;
  for (let i = 0; i < N; i++) {
    if (!land[i]) continue;
    const targetPop = (attraction[i] / Math.max(0.001, totalAttraction)) * sim.totalPopWan;
    pop[i] = pop[i] * (1 - migSpeed) + targetPop * migSpeed;
    popSum += pop[i];
  }
  sim.totalPopWan = popSum;

  // 3. Public Planning Budget Income (from economic output minus rail/eco upkeep)
  let railCount = 0;
  for (let i = 0; i < N; i++) if (rail[i]) railCount++;
  const fiscalIncome = totalJobs * 0.036 + 8.5 - railCount * 0.045;
  sim.budget = clamp(sim.budget + fiscalIncome, 0, 999);

  // 4. Narrative spatial events (only when real morphological milestones occur!)
  if (newSprouts >= 8 && sim.tick % 4 === 0) {
    pushEvent(sim, `${sim.year}年Q${sim.quarter}：高可达地段自发涌现 ${newSprouts} 处新街区，城市沿交通骨架生长。`);
  }
  if (renewals >= 4) {
    pushEvent(sim, `${sim.year}年Q${sim.quarter}：${renewals} 处老旧城区在高地租推动下完成高密生态垂直更新。`);
  }
  if (ecoRestored >= 12) {
    pushEvent(sim, `${sim.year}年Q${sim.quarter}：保育区热带雨林冠层贯通（+${ecoRestored} 格密林），岛屿热岛效应缓解。`);
  }

  sim.version++;
  if (sim.quarter === 1) recordHistory(sim);
  return summaryOfLivingWorld(sim);
}

function pushEvent(sim, text) {
  sim.events.unshift({ year: sim.year, text });
  if (sim.events.length > 14) sim.events.length = 14;
}

function computeAvgForest(sim) {
  let s = 0;
  for (let i = 0; i < sim.N; i++) if (sim.land[i]) s += sim.forest[i];
  return s / Math.max(1, sim.landCount);
}

function recordHistory(sim) {
  const s = summaryOfLivingWorld(sim);
  sim.history.push({
    year: sim.year,
    pop: s.totalPopWan,
    haikouShare: s.haikouPopShare,
    forest: s.avgForestPct,
    poly: s.polycentricIndex,
    urbanCells: s.urbanCells,
  });
  if (sim.history.length > 80) sim.history.shift();
}

export function summaryOfLivingWorld(sim) {
  const { N, land, forest, urban, era, zone, rail, anchor, heritage, access, rent, pop, jobs, region, heat } = sim;

  let totalPop = 0, totalJobs = 0, sumForest = 0, sumAccess = 0, sumRent = 0, sumHeat = 0;
  let urbanCells = 0, highRiseCells = 0, ecoCells = 0, railCells = 0, anchorCells = 0, heritageCells = 0;
  let eraMax = 0;
  const regPop = [0, 0, 0, 0, 0];
  const regUrban = [0, 0, 0, 0, 0];

  for (let i = 0; i < N; i++) {
    if (!land[i]) continue;
    totalPop += pop[i];
    totalJobs += jobs[i];
    sumForest += forest[i];
    sumAccess += access[i];
    sumRent += rent[i];
    sumHeat += heat[i];
    if (urban[i] >= 0.12) {
      urbanCells++;
      regUrban[region[i]]++;
    }
    if (urban[i] >= 0.55) highRiseCells++;
    if (zone[i] === ZONE_ECO) ecoCells++;
    if (rail[i]) railCells++;
    if (anchor[i]) anchorCells++;
    if (heritage[i]) heritageCells++;
    if (era[i] > eraMax) eraMax = era[i];
    regPop[region[i]] += pop[i];
  }

  // Haikou metropolitan catchment (cells within radius 6 of Haikou)
  const hk = sim.cities[0];
  let haikouMetroPop = 0;
  for (let gy = Math.max(0, hk.gy - 6); gy <= Math.min(sim.h - 1, hk.gy + 6); gy++) {
    for (let gx = Math.max(0, hk.gx - 6); gx <= Math.min(sim.w - 1, hk.gx + 6); gx++) {
      if ((gx - hk.gx) ** 2 + (gy - hk.gy) ** 2 <= 36) {
        haikouMetroPop += pop[gy * sim.w + gx];
      }
    }
  }

  // Polycentricity index: 1 - normalized Herfindahl concentration across the 5 island regions (0..100)
  let hhi = 0;
  for (let r = 0; r < 5; r++) {
    const sh = regPop[r] / Math.max(1, totalPop);
    hhi += sh * sh;
  }
  const polycentricIndex = clamp(((1 - hhi) / 0.8) * 100, 0, 100);

  return {
    year: sim.year,
    quarter: sim.quarter,
    tick: sim.tick,
    budget: +sim.budget.toFixed(1),
    totalPopWan: +totalPop.toFixed(1),
    totalJobsWan: +totalJobs.toFixed(1),
    haikouPopShare: +((haikouMetroPop / Math.max(1, totalPop)) * 100).toFixed(1),
    northPopShare: +((regPop[0] / Math.max(1, totalPop)) * 100).toFixed(1),
    southPopShare: +((regPop[1] / Math.max(1, totalPop)) * 100).toFixed(1),
    westPopShare: +((regPop[2] / Math.max(1, totalPop)) * 100).toFixed(1),
    eastPopShare: +((regPop[3] / Math.max(1, totalPop)) * 100).toFixed(1),
    polycentricIndex: +polycentricIndex.toFixed(1),
    urbanCells,
    highRiseCells,
    ecoCells,
    railCells,
    anchorCells,
    heritageCells,
    avgForestPct: +((sumForest / Math.max(1, sim.landCount)) * 100).toFixed(1),
    avgAccessPct: +((sumAccess / Math.max(1, sim.landCount)) * 100).toFixed(1),
    avgRentPct: +((sumRent / Math.max(1, sim.landCount)) * 100).toFixed(1),
    avgHeatPct: +((sumHeat / Math.max(1, sim.landCount)) * 100).toFixed(1),
    eraMax,
    regUrban,
  };
}

export function inspectCell(sim, gx, gy) {
  if (gx < 0 || gx >= sim.w || gy < 0 || gy >= sim.h) return null;
  const i = gy * sim.w + gx;
  if (!sim.land[i]) return null;
  const zoneNames = ["自然演化", "居住划区", "科创产业区", "雨林保育区"];
  const eraNames = ["2026低密城镇", "现代中高层", "生态科创塔楼", "立体森城群落"];
  const regionNames = ["琼北都会圈", "琼南三亚湾", "琼西临港带", "琼东海岸带", "五指山腹地"];

  let diagnosis = "等待可达性或地租达到萌芽阈值";
  if (sim.zone[i] === ZONE_ECO) {
    diagnosis = "保育区禁建：热带雨林冠层持续恢复并降低周边热岛";
  } else if (sim.heritage[i]) {
    diagnosis = "文脉保护锁定：抵御拆建，地租外溢至相邻街区";
  } else if (sim.slope[i] >= 0.62) {
    diagnosis = "坡度过陡：山地地形阻挡城市扩张";
  } else if (sim.rent[i] > 0.56) {
    diagnosis = "高地租核心：建筑自发向垂直与高世代形态更新";
  } else if (sim.rent[i] > 0.30 && (sim.zone[i] === ZONE_RES || sim.zone[i] === ZONE_INNOV)) {
    diagnosis = "划区生效：街区正沿可达性梯度自发萌芽生长";
  } else if (sim.rail[i]) {
    diagnosis = "轨道沿线：通勤时间大幅缩短，正拉高周边地租";
  }

  return {
    gx,
    gy,
    elevM: Math.round(sim.elev[i]),
    slopePct: Math.round(sim.slope[i] * 100),
    forestPct: Math.round(sim.forest[i] * 100),
    urbanPct: Math.round(sim.urban[i] * 100),
    accessPct: Math.round(sim.access[i] * 100),
    rentPct: Math.round(sim.rent[i] * 100),
    heatPct: Math.round(sim.heat[i] * 100),
    popWan: +sim.pop[i].toFixed(2),
    jobsWan: +sim.jobs[i].toFixed(2),
    zoneName: zoneNames[sim.zone[i]],
    eraName: eraNames[sim.era[i]],
    regionName: regionNames[sim.region[i]],
    rail: !!sim.rail[i],
    anchor: !!sim.anchor[i],
    heritage: !!sim.heritage[i],
    diagnosis,
  };
}

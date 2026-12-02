// CHINACIV · Experiment 001 — Prototype C: Civilization as Possibilities
// Pure deterministic branching multiverse simulation engine with:
// - 4 Victoria-3-style social cohorts (wage, employment, satisfaction, structural transition)
// - 5 real Hainan geographic subregions (spatial morphology anchored in 2026 baseline)
// - 5 continuous civilizational policy levers (single-variable counterfactual testing)
// - 10 threshold-driven Emergent Technology Recombinations (ZERO fixed tech tree!)
// - Seeded stochastic climate/trade shocks & 5-seed Monte Carlo ensembles
// - Step-by-step causal chain diffing & 4 competing civilizational value lenses (no single score)

export const LEVERS = [
  { id: "spatial", name: "空间格局", low: "海口单核集聚", high: "环岛多中心均衡", color: "#57c8f5" },
  { id: "automation", name: "自动化推进", low: "缓步稳就业", high: "全速AI自动化", color: "#f5b95b" },
  { id: "retraining", name: "终身转岗教育", low: "市场自由淘汰", high: "全民再技能化", color: "#b694ff" },
  { id: "energy", name: "零碳能源转型", low: "延续火电低成本", high: "风核微网零碳", color: "#48d597" },
  { id: "ocean", name: "深海与航天前沿", low: "陆域稳健内敛", high: "文昌深空+南海蓝碳", color: "#f07b67" },
];

export const VALUE_LENSES = [
  { id: "frontier", name: "效率与前沿", desc: "GDP、生产率、科研与前沿突破", color: "#f5b95b" },
  { id: "equity", name: "公平与凝聚", desc: "低基尼系数、高就业安全与社会满意", color: "#b694ff" },
  { id: "biosphere", name: "生态与韧性", desc: "热带雨林覆盖、零碳排放与抗台风韧性", color: "#48d597" },
  { id: "balance", name: "空间均衡与文脉", desc: "区域多中心平衡、不空心化与地方记忆", color: "#57c8f5" },
];

// 10 Emergent Paradigms — NEVER unlocked by clicking a tech tree node;
// they spontaneously recombine only when real structural conditions align!
export const EMERGENT_TECHS = [
  {
    id: "human_ai_symbiosis",
    name: "人机共生协作网络",
    valence: "positive",
    hint: "高自动化 + 高终身转岗 + 社会公平稳定",
    check: (s) => s.policy.automation >= 65 && s.policy.retraining >= 65 && s.metrics.unemployment <= 7.5 && s.metrics.gini <= 0.38,
    effectDesc: "知识与制造生产率协同跃升，自动缓解结构性失业。",
  },
  {
    id: "algo_oligarchy",
    name: "算法寡头与技能断层",
    valence: "warning",
    hint: "高自动化 + 低转岗投入引发结构性撕裂",
    check: (s) => s.policy.automation >= 68 && s.policy.retraining <= 35 && s.metrics.unemployment >= 10.5,
    effectDesc: "负面涌现：财富向极少数数字精英集中，蓝领与服务群体持续失语。",
  },
  {
    id: "deep_sea_hydrogen",
    name: "南海浮式绿氢牧场",
    valence: "positive",
    hint: "零碳能源 + 海洋前沿 + 知识积累突破阈值",
    check: (s) => s.policy.energy >= 68 && s.policy.ocean >= 62 && s.metrics.knowledge >= 52,
    effectDesc: "海上风电直接制氢并耦合深海碳汇，彻底扭转海口缺电困局。",
  },
  {
    id: "biophilic_polycity",
    name: "热带立体森城体系",
    valence: "positive",
    hint: "多中心空间 + 零碳能源 + 雨林覆盖率保持高位",
    check: (s) => s.policy.spatial >= 65 && s.policy.energy >= 60 && s.metrics.forestPct >= 66,
    effectDesc: "全岛形成低热岛、高可达的环岛生态城镇带，吸引全球创新人口。",
  },
  {
    id: "haikou_megapole",
    name: "琼州海峡超级单核",
    valence: "mixed",
    hint: "强单核集聚 + 经济增速高于外围",
    check: (s) => s.policy.spatial <= 30 && s.regions.north.popShare >= 47,
    effectDesc: "双刃涌现：海口金融科研极化爆发，但琼西与中部出现明显空心化。",
  },
  {
    id: "wenchang_orbital_port",
    name: "文昌商业轨道母港",
    valence: "positive",
    hint: "海洋航天前沿投入 + 高知识密度 + 财政充足",
    check: (s) => s.policy.ocean >= 72 && s.metrics.knowledge >= 58 && s.metrics.gdpIdx >= 132,
    effectDesc: "商业航天与深空数据链反哺精密制造与全岛科研声望。",
  },
  {
    id: "typhoon_sponge_grid",
    name: "台风自愈韧性微网",
    valence: "positive",
    hint: "高能源转型 + 高雨林韧性 + 经历气候冲击后的自组织演进",
    check: (s) => s.policy.energy >= 62 && s.metrics.forestPct >= 62 && s.metrics.resilience >= 70,
    effectDesc: "超强台风冲击损失减半，分布式储能保障极端天气下城市运转。",
  },
  {
    id: "artisan_civic_commons",
    name: "慢城匠艺与在地共同体",
    valence: "positive",
    hint: "低自动化冲击 + 多中心空间 + 高转岗社区支持",
    check: (s) => s.policy.automation <= 42 && s.policy.spatial >= 58 && s.metrics.cohesion >= 72,
    effectDesc: "手艺、生态农林与地方文脉转化为高韧性低冲突的幸福岛屿社会。",
  },
  {
    id: "carbon_lock_in",
    name: "高碳锁死与气候罚金",
    valence: "warning",
    hint: "长期低能源转型导致碳排放居高与台风损失扩大",
    check: (s) => s.policy.energy <= 28 && s.year >= 2036 && s.metrics.carbonIntensity >= 76,
    effectDesc: "负面涌现：国际碳关税压制外贸，极端热浪与台风侵蚀滨海资产。",
  },
  {
    id: "island_civic_ai",
    name: "分布式公民算力自治",
    valence: "positive",
    hint: "人机共生 + 立体森城或轨道母港二次重组",
    check: (s) => s.emergent.includes("human_ai_symbiosis") && (s.emergent.includes("biophilic_polycity") || s.emergent.includes("wenchang_orbital_port")) && s.metrics.cohesion >= 68,
    effectDesc: "高阶涌现：算力、绿能与公共治理深度融合，进入低冲突高创造文明态。",
  },
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Deterministic seeded PRNG (Mulberry32) so single-variable counterfactuals share exact shocks!
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Derive real 2026 baseline state directly from hainan_2026.json
function buildRootState(hainanData) {
  let totalPop = 0;
  let northPop = 0, southPop = 0, westPop = 0, eastPop = 0, centralPop = 0;
  let weightedForest = 0;
  for (const c of hainanData.cities) {
    const p = c.real.popWan;
    totalPop += p;
    weightedForest += c.real.forestShare * p;
    if ([0, 4, 5, 11].includes(c.idx)) northPop += p;         // 海口 文昌 澄迈 定安
    else if ([2, 10, 7].includes(c.idx)) southPop += p;      // 三亚 陵水 乐东
    else if ([1, 8, 9, 13].includes(c.idx)) westPop += p;    // 儋州 东方 临高 昌江
    else if ([3, 6].includes(c.idx)) eastPop += p;           // 万宁 琼海
    else centralPop += p;                                    // 屯昌 琼中 白沙 保亭 五指山
  }

  const baseForest = clamp((weightedForest / Math.max(1, totalPop)) * 100 + 8, 52, 68);

  return {
    year: 2026,
    step: 0,
    seed: 202601,
    policy: {
      spatial: 42,
      automation: 45,
      retraining: 42,
      energy: 46,
      ocean: 48,
    },
    // 4 Victoria-3-style social cohorts (shares sum to 100%)
    cohorts: {
      agro: { name: "农林渔民", share: 25, wage: 44, unemp: 4.5, sat: 62 },
      craft: { name: "制造与蓝领", share: 28, wage: 56, unemp: 5.2, sat: 60 },
      service: { name: "文旅与服务", share: 33, wage: 58, unemp: 5.8, sat: 64 },
      knowledge: { name: "科研与数字", share: 14, wage: 86, unemp: 3.1, sat: 72 },
    },
    // 5 real Hainan geographic subregions
    regions: {
      north: { name: "琼北海口核", popShare: +((northPop / totalPop) * 100).toFixed(1), vitality: 74 },
      south: { name: "琼南三亚湾", popShare: +((southPop / totalPop) * 100).toFixed(1), vitality: 68 },
      west: { name: "琼西临港带", popShare: +((westPop / totalPop) * 100).toFixed(1), vitality: 58 },
      east: { name: "琼东海岸带", popShare: +((eastPop / totalPop) * 100).toFixed(1), vitality: 55 },
      central: { name: "五指山腹地", popShare: +((centralPop / totalPop) * 100).toFixed(1), vitality: 48 },
    },
    metrics: {
      popWan: +totalPop.toFixed(1),
      gdpIdx: 100.0,
      unemployment: 5.1,
      gini: 0.37,
      cohesion: 66.0,
      forestPct: +baseForest.toFixed(1),
      carbonIntensity: 68.0,
      knowledge: 36.0,
      resilience: 54.0,
      crisisRisk: 14.0,
    },
    emergent: [],
    shocks: [],
    causalLog: ["2026实景起点：基于海南18市县人口、林地与能源基线，尚未出现分叉。"],
  };
}

export function evaluateValues(state) {
  const m = state.metrics;
  const r = state.regions;

  // 1. Frontier & Prosperity
  const posTechs = state.emergent.filter((id) => EMERGENT_TECHS.find((t) => t.id === id)?.valence === "positive").length;
  const frontier = clamp(
    (m.gdpIdx - 80) * 0.62 + m.knowledge * 0.45 + posTechs * 7.5 - (m.crisisRisk > 55 ? 12 : 0),
    0, 100
  );

  // 2. Cohesion & Equity
  const equity = clamp(
    m.cohesion * 0.55 + (0.55 - m.gini) * 185 - m.unemployment * 1.9 - m.crisisRisk * 0.32,
    0, 100
  );

  // 3. Biosphere & Resilience
  const biosphere = clamp(
    (m.forestPct - 35) * 1.25 + (100 - m.carbonIntensity) * 0.48 + m.resilience * 0.35,
    0, 100
  );

  // 4. Spatial Balance & Heritage (low regional HHI + healthy non-core regions)
  const shares = [r.north.popShare, r.south.popShare, r.west.popShare, r.east.popShare, r.central.popShare].map((x) => x / 100);
  const hhi = shares.reduce((a, s) => a + s * s, 0);
  const spreadScore = clamp(((1 - hhi - 0.55) / 0.25) * 100, 0, 100);
  const nonCoreVitality = (r.west.vitality + r.east.vitality + r.central.vitality) / 3;
  const balance = clamp(spreadScore * 0.52 + nonCoreVitality * 0.48 - Math.max(0, r.north.popShare - 39) * 2.1, 0, 100);

  return {
    frontier: +frontier.toFixed(1),
    equity: +equity.toFixed(1),
    biosphere: +biosphere.toFixed(1),
    balance: +balance.toFixed(1),
  };
}

// Advance one 5-year civilizational epoch deterministically from parentState using policy & seed
export function simulateStep(parentState, policyOverride = null, seedOverride = null) {
  const s = structuredClone(parentState);
  if (policyOverride) {
    for (const k of Object.keys(s.policy)) {
      if (policyOverride[k] !== undefined) s.policy[k] = clamp(policyOverride[k], 0, 100);
    }
  }
  const stepSeed = seedOverride !== null ? seedOverride : s.seed;
  s.seed = stepSeed;
  s.step += 1;
  s.year += 5;

  const p = s.policy;
  const m = s.metrics;
  const c = s.cohorts;
  const r = s.regions;
  const rng = mulberry32(stepSeed + s.step * 7919);

  // Normalized levers 0..1
  const sp = p.spatial / 100;
  const au = p.automation / 100;
  const rt = p.retraining / 100;
  const en = p.energy / 100;
  const oc = p.ocean / 100;

  const stepCauses = [];

  // 1. Seeded Stochastic Climate & External Shocks (identical across same-seed counterfactuals!)
  const climateRoll = rng();
  const tradeRoll = rng();
  let typhoonHit = 0;
  if (climateRoll < 0.34 + (m.carbonIntensity / 100) * 0.12) {
    typhoonHit = 0.6 + rng() * 0.8;
    const mitigated = s.emergent.includes("typhoon_sponge_grid") ? 0.48 : 1.0;
    const damage = typhoonHit * (1.25 - m.resilience / 140) * mitigated;
    m.gdpIdx = Math.max(70, m.gdpIdx - damage * 3.8);
    s.shocks.push({ year: s.year, type: "typhoon", text: `超强台风过境（冲击${(damage * 10).toFixed(0)}分）` });
    stepCauses.push(`气候冲击：超强台风考验全岛韧性（当前韧性 ${Math.round(m.resilience)}）。`);
  }
  const globalDemand = (tradeRoll - 0.46) * 0.12;

  // 2. Victoria-3-style Social Cohort Transitions, Displacement & Wages
  // High automation displaces craft & service jobs UNLESS retraining absorbs them into knowledge!
  const displacementPressure = Math.max(0, au - 0.35) * 18.5;
  const absorbedByRetraining = displacementPressure * (0.18 + rt * 0.88);
  const netDisplacement = Math.max(0, displacementPressure - absorbedByRetraining);

  // Cohort share shifts
  const agroOut = clamp(0.9 + (1 - sp) * 1.1 + au * 1.2, 0.2, 3.2);
  const craftShift = clamp(displacementPressure * 0.22 - (1 - au) * 0.5, -1.5, 4.5);
  const knowIn = clamp(1.2 + rt * 4.2 + oc * 1.6 + au * 1.5, 0.5, 6.8);

  c.agro.share = clamp(c.agro.share - agroOut, 6, 30);
  c.craft.share = clamp(c.craft.share - craftShift, 10, 32);
  c.knowledge.share = clamp(c.knowledge.share + knowIn, 12, 48);
  c.service.share = clamp(100 - c.agro.share - c.craft.share - c.knowledge.share, 18, 45);
  // Normalize exactly to 100
  const shSum = c.agro.share + c.craft.share + c.service.share + c.knowledge.share;
  for (const k of Object.keys(c)) c[k].share = +((c[k].share / shSum) * 100).toFixed(1);

  // Cohort unemployment & wages
  const symbiosisBonus = s.emergent.includes("human_ai_symbiosis") ? 2.4 : 0;
  c.craft.unemp = clamp(c.craft.unemp + netDisplacement * 1.15 - rt * 2.4 - symbiosisBonus * 0.4, 2.0, 28.0);
  c.service.unemp = clamp(c.service.unemp + netDisplacement * 0.82 - rt * 1.9 + (1 - sp) * 0.6, 2.2, 24.0);
  c.agro.unemp = clamp(c.agro.unemp + (1 - sp) * 1.1 - en * 0.8, 2.0, 18.0);
  c.knowledge.unemp = clamp(c.knowledge.unemp + Math.max(0, rt - au - 0.35) * 2.2 - oc * 1.1, 1.5, 12.0);

  const avgUnemp =
    (c.agro.share * c.agro.unemp +
      c.craft.share * c.craft.unemp +
      c.service.share * c.service.unemp +
      c.knowledge.share * c.knowledge.unemp) / 100;
  m.unemployment = +avgUnemp.toFixed(1);

  // Wages & Gini inequality
  c.knowledge.wage = clamp(c.knowledge.wage + au * 8.5 + oc * 4.2 + (s.emergent.includes("wenchang_orbital_port") ? 4 : 0), 65, 160);
  c.craft.wage = clamp(c.craft.wage + rt * 5.2 - netDisplacement * 1.4 + en * 2.0, 32, 110);
  c.service.wage = clamp(c.service.wage + sp * 3.4 + rt * 3.2 - netDisplacement * 0.9, 34, 108);
  c.agro.wage = clamp(c.agro.wage + sp * 4.5 + en * 3.0 - (1 - sp) * 1.5, 30, 96);

  const wageRatio = c.knowledge.wage / Math.max(25, (c.agro.wage + c.craft.wage + c.service.wage) / 3);
  const targetGini = clamp(0.24 + (wageRatio - 1.1) * 0.15 + netDisplacement * 0.011 - rt * 0.065 - sp * 0.028, 0.24, 0.56);
  m.gini = +(m.gini * 0.45 + targetGini * 0.55).toFixed(3);

  // Cohort satisfaction & island social cohesion
  for (const k of Object.keys(c)) {
    const ch = c[k];
    ch.sat = clamp(54 + (ch.wage - 55) * 0.42 - ch.unemp * 2.4 + (k === "agro" ? sp * 10 : 0) - (m.gini - 0.34) * 55, 15, 96);
  }
  const weightedSat =
    (c.agro.share * c.agro.sat +
      c.craft.share * c.craft.sat +
      c.service.share * c.service.sat +
      c.knowledge.share * c.knowledge.sat) / 100;

  m.cohesion = +clamp(m.cohesion * 0.35 + weightedSat * 0.65 - (s.emergent.includes("algo_oligarchy") ? 6 : 0), 15, 96).toFixed(1);
  m.crisisRisk = +clamp(
    (m.unemployment - 5.5) * 4.8 + (m.gini - 0.36) * 175 + (55 - m.cohesion) * 0.75,
    4, 96
  ).toFixed(1);

  if (netDisplacement > 4.2) {
    stepCauses.push(`自动化推进(${p.automation}%)大幅超过转岗教育(${p.retraining}%)，引发结构性失业抬升至 ${m.unemployment}%。`);
  } else if (au >= 0.65 && rt >= 0.65) {
    stepCauses.push(`高自动化(${p.automation}%)与全民转岗(${p.retraining}%)协同生效，科研数字人口扩至 ${c.knowledge.share}%。`);
  }

  // 3. Spatial Morphology across the 5 Real Hainan Subregions
  // Low spatial lever -> Haikou single-core suction; High spatial lever -> polycentric ring growth!
  const pullNorth = (0.52 - sp) * 5.2;
  r.north.popShare = clamp(r.north.popShare + pullNorth, 28, 56);
  r.west.popShare = clamp(r.west.popShare + (sp - 0.45) * 2.4 + en * 0.9, 10, 26);
  r.south.popShare = clamp(r.south.popShare + (sp - 0.40) * 1.8 + oc * 1.1, 13, 28);
  r.east.popShare = clamp(r.east.popShare + (sp - 0.45) * 1.4 + oc * 0.7, 7, 19);
  r.central.popShare = clamp(100 - r.north.popShare - r.west.popShare - r.south.popShare - r.east.popShare, 5, 16);
  // Normalize to 100
  const rSum = r.north.popShare + r.south.popShare + r.west.popShare + r.east.popShare + r.central.popShare;
  for (const rk of Object.keys(r)) r[rk].popShare = +((r[rk].popShare / rSum) * 100).toFixed(1);

  r.north.vitality = clamp(r.north.vitality + (1 - sp) * 5 + au * 4 - m.crisisRisk * 0.14, 30, 98);
  r.south.vitality = clamp(r.south.vitality + oc * 5.5 + sp * 3.5 + en * 2.5 - typhoonHit * 4, 28, 96);
  r.west.vitality = clamp(r.west.vitality + sp * 5.8 + en * 5.2 - (1 - sp) * 4.5, 22, 95);
  r.east.vitality = clamp(r.east.vitality + oc * 6.0 + sp * 3.8 - (1 - sp) * 3.2, 22, 94);
  r.central.vitality = clamp(r.central.vitality + sp * 4.2 + en * 4.8 - (1 - en) * 2.5, 20, 92);

  if (r.north.popShare >= 47) {
    stepCauses.push(`单核集聚格局将全岛 ${r.north.popShare}% 人口吸入琼北，琼西与中部腹地出现空心化压力。`);
  } else if (sp >= 0.68) {
    stepCauses.push(`多中心格局发力，琼西能源临港与琼南湾区活力同步跃升。`);
  }

  // 4. Ecology, Energy Transition & Resilience
  const carbonDelta = (0.45 - en) * 16.5 - (s.emergent.includes("deep_sea_hydrogen") ? 8 : 0) + (au * 2.8);
  m.carbonIntensity = +clamp(m.carbonIntensity + carbonDelta, 6, 98).toFixed(1);

  const forestDelta = (en - 0.42) * 3.8 + (sp - 0.45) * 2.2 - (1 - en) * 2.0 + (oc > 0.7 ? 0.6 : 0);
  m.forestPct = +clamp(m.forestPct + forestDelta, 38, 84).toFixed(1);

  m.resilience = +clamp(
    42 + (m.forestPct - 45) * 0.85 + en * 24 + sp * 12 - m.crisisRisk * 0.18,
    20, 96
  ).toFixed(1);

  // 5. Knowledge Accumulation, GDP & Total Population
  const knowDelta = 3.2 + rt * 5.5 + oc * 4.8 + au * 3.6 - (m.crisisRisk > 50 ? 3.5 : 0);
  m.knowledge = +clamp(m.knowledge + knowDelta, 20, 100).toFixed(1);

  // Fiscal/real GDP growth reflects productivity + frontier + cohesion - social crisis drag - carbon lock-in
  const prodGrowth = 0.08 + au * 0.14 + oc * 0.08 + en * 0.04 + (1 - sp) * 0.035 + globalDemand;
  const crisisDrag = Math.max(0, m.crisisRisk - 32) * 0.0038;
  const retrainingCost = rt * 0.032; // real trade-off: heavy retraining has short-term fiscal cost!
  const carbonDrag = s.emergent.includes("carbon_lock_in") ? 0.045 : 0;
  const techLift = s.emergent.filter((id) => EMERGENT_TECHS.find((t) => t.id === id)?.valence === "positive").length * 0.025;

  const netGrowth = clamp(prodGrowth + techLift - crisisDrag - retrainingCost - carbonDrag, -0.10, 0.28);
  m.gdpIdx = +(m.gdpIdx * (1 + netGrowth)).toFixed(1);

  // Population grows if livable & dynamic, shrinks if high crisis or low opportunity
  const popGrowth = clamp(0.018 + (m.cohesion - 58) * 0.0012 + (m.gdpIdx - 100) * 0.0005 - m.crisisRisk * 0.0009, -0.04, 0.065);
  m.popWan = +clamp(m.popWan * (1 + popGrowth), 760, 1650).toFixed(1);

  // 6. Emergent Technology Recombination Check (ZERO fixed tech tree!)
  const newlyEmerged = [];
  for (const tech of EMERGENT_TECHS) {
    if (s.emergent.includes(tech.id)) continue;
    if (tech.check(s)) {
      s.emergent.push(tech.id);
      newlyEmerged.push(tech);
      stepCauses.push(
        `${tech.valence === "warning" ? "负面涌现" : "范式涌现"}「${tech.name}」：${tech.hint}。`
      );
    }
  }

  if (stepCauses.length === 0) {
    stepCauses.push(`${s.year}年平稳演进：GDP指数 ${m.gdpIdx}，社会凝聚 ${m.cohesion}，雨林覆盖 ${m.forestPct}%。`);
  }
  s.causalLog = [...parentState.causalLog.slice(-5), ...stepCauses];
  return { state: s, newlyEmerged, stepCauses };
}

// Manage the branching Multiverse Tree Graph
export function createMultiverse(hainanData) {
  const rootState = buildRootState(hainanData);
  const root = {
    id: "n0",
    parentId: null,
    branchLabel: "2026 现实起点",
    interventionDesc: "海南真实基线",
    changedLever: null,
    isEnsemble: false,
    ensembleGroup: null,
    state: rootState,
    values: evaluateValues(rootState),
    childrenIds: [],
    // Visual coordinates laid out automatically
    x: 0,
    y: 0,
  };

  const mv = {
    hainanData,
    nodes: { n0: root },
    order: ["n0"],
    nextId: 1,
    selectedId: "n0",
    compareIds: [null, null],
  };

  // Pre-seed two illuminating initial baseline steps (2026 -> 2031 -> 2036) on the "惯性演进" trunk
  // so the player enters an immediately legible living timeline ready to branch!
  const n1 = forkAndStep(mv, "n0", { branchLabel: "惯性延续", steps: 1, seed: 202601 });
  forkAndStep(mv, n1.id, { branchLabel: "惯性延续", steps: 1, seed: 202601 });
  layoutTree(mv);
  return mv;
}

export function forkAndStep(mv, parentId, options = {}) {
  const parent = mv.nodes[parentId];
  if (!parent) throw new Error(`Unknown node ${parentId}`);

  const steps = options.steps || 1;
  const policyOverride = options.policy || null;
  const seed = options.seed !== undefined ? options.seed : parent.state.seed;
  const isEnsemble = !!options.isEnsemble;
  const ensembleGroup = options.ensembleGroup || null;

  // Detect which single (or multi) lever changed relative to parent
  const diffs = [];
  if (policyOverride) {
    for (const lv of LEVERS) {
      if (policyOverride[lv.id] !== undefined && Math.round(policyOverride[lv.id]) !== Math.round(parent.state.policy[lv.id])) {
        diffs.push({
          id: lv.id,
          name: lv.name,
          from: Math.round(parent.state.policy[lv.id]),
          to: Math.round(policyOverride[lv.id]),
        });
      }
    }
  }

  let currParent = parent;
  let lastNode = parent;
  for (let k = 0; k < steps; k++) {
    const { state } = simulateStep(currParent.state, k === 0 ? policyOverride : null, seed);
    const id = `n${mv.nextId++}`;
    const label = options.branchLabel || (diffs.length === 1
      ? `${diffs[0].name} ${diffs[0].to > diffs[0].from ? "↑" : "↓"}${diffs[0].to}%`
      : diffs.length > 1
        ? `复合转型 (${diffs.length}项)`
        : currParent.branchLabel);

    const interventionDesc = k === 0 && diffs.length > 0
      ? diffs.map((d) => `${d.name} ${d.from}%→${d.to}%`).join(" · ")
      : isEnsemble
        ? `随机种子 #${seed % 100}`
        : "延续当前路径";

    const node = {
      id,
      parentId: currParent.id,
      branchLabel: label,
      interventionDesc,
      changedLever: k === 0 && diffs.length === 1 ? diffs[0].id : null,
      isEnsemble,
      ensembleGroup,
      state,
      values: evaluateValues(state),
      childrenIds: [],
      x: 0,
      y: 0,
    };
    mv.nodes[id] = node;
    mv.order.push(id);
    currParent.childrenIds.push(id);
    currParent = node;
    lastNode = node;
  }

  layoutTree(mv);
  return lastNode;
}

// Run a 5-seed Monte Carlo uncertainty ensemble from any node (2 epochs = +10 years each)
export function runMonteCarloEnsemble(mv, parentId, policyOverride = null, horizonSteps = 2) {
  const parent = mv.nodes[parentId];
  if (!parent) return [];
  const groupId = `ens_${mv.nextId}`;
  const seeds = [10101, 20203, 30307, 40423, 50543];
  const leaves = [];

  for (let i = 0; i < seeds.length; i++) {
    const leaf = forkAndStep(mv, parentId, {
      policy: policyOverride,
      steps: horizonSteps,
      seed: seeds[i],
      isEnsemble: true,
      ensembleGroup: groupId,
      branchLabel: `概率束 #${i + 1}`,
    });
    leaves.push(leaf);
  }
  layoutTree(mv);

  const gdps = leaves.map((n) => n.state.metrics.gdpIdx).sort((a, b) => a - b);
  const cohs = leaves.map((n) => n.state.metrics.cohesion).sort((a, b) => a - b);
  const crises = leaves.map((n) => n.state.metrics.crisisRisk).sort((a, b) => a - b);
  return {
    groupId,
    leaves,
    spread: {
      gdpMin: gdps[0],
      gdpMed: gdps[2],
      gdpMax: gdps[4],
      cohesionMin: cohs[0],
      cohesionMax: cohs[4],
      crisisMin: crises[0],
      crisisMax: crises[4],
    },
  };
}

// Clean horizontal tree layout: X = timeline year, Y = non-overlapping vertical subtree lanes
export function layoutTree(mv) {
  const X_STEP = 235;
  const Y_UNIT = 152;
  const Y_ENSEMBLE = 58;

  const leafCount = (id) => {
    const node = mv.nodes[id];
    if (!node.childrenIds.length) return node.isEnsemble ? 0.42 : 1;
    let sum = 0;
    for (const cid of node.childrenIds) sum += leafCount(cid);
    return sum;
  };

  let cursorY = 0;
  const place = (id, depth) => {
    const node = mv.nodes[id];
    node.x = depth * X_STEP;
    if (!node.childrenIds.length) {
      const h = node.isEnsemble ? Y_ENSEMBLE : Y_UNIT;
      node.y = cursorY + h * 0.5;
      cursorY += h;
      return node.y;
    }
    const childYs = node.childrenIds.map((cid) => place(cid, depth + 1));
    node.y = (childYs[0] + childYs[childYs.length - 1]) * 0.5;
    return node.y;
  };

  place("n0", 0);
  // Center vertically around root = 0
  const rootY = mv.nodes.n0.y;
  for (const id of mv.order) {
    mv.nodes[id].y -= rootY;
  }
}

// Compare ANY two nodes in the multiverse and synthesize a clear counterfactual causal diff!
export function compareNodes(mv, idA, idB) {
  const a = mv.nodes[idA];
  const b = mv.nodes[idB];
  if (!a || !b) return null;

  const sa = a.state, sb = b.state;
  const ma = sa.metrics, mb = sb.metrics;

  const leverDiffs = LEVERS.map((lv) => ({
    id: lv.id,
    name: lv.name,
    a: Math.round(sa.policy[lv.id]),
    b: Math.round(sb.policy[lv.id]),
    delta: Math.round(sb.policy[lv.id] - sa.policy[lv.id]),
  })).filter((d) => d.delta !== 0);

  const metricDiffs = [
    { key: "gdpIdx", name: "经济产出指数", a: ma.gdpIdx, b: mb.gdpIdx, unit: "", better: "high" },
    { key: "unemployment", name: "结构性失业率", a: ma.unemployment, b: mb.unemployment, unit: "%", better: "low" },
    { key: "gini", name: "基尼系数", a: ma.gini, b: mb.gini, unit: "", better: "low" },
    { key: "cohesion", name: "社会凝聚度", a: ma.cohesion, b: mb.cohesion, unit: "", better: "high" },
    { key: "crisisRisk", name: "撕裂危机风险", a: ma.crisisRisk, b: mb.crisisRisk, unit: "", better: "low" },
    { key: "forestPct", name: "雨林覆盖率", a: ma.forestPct, b: mb.forestPct, unit: "%", better: "high" },
    { key: "northPopShare", name: "琼北集聚占比", a: sa.regions.north.popShare, b: sb.regions.north.popShare, unit: "%", better: "low" },
  ].map((row) => ({ ...row, delta: +(row.b - row.a).toFixed(2) }));

  const onlyA = sa.emergent.filter((t) => !sb.emergent.includes(t)).map((id) => EMERGENT_TECHS.find((t) => t.id === id));
  const onlyB = sb.emergent.filter((t) => !sa.emergent.includes(t)).map((id) => EMERGENT_TECHS.find((t) => t.id === id));

  // Build explicit step-by-step causal chain narrative
  const chain = [];
  if (leverDiffs.length > 0) {
    chain.push(`干预变量：${leverDiffs.map((d) => `${d.name} ${d.a}% → ${d.b}% (${d.delta > 0 ? "+" : ""}${d.delta}%)`).join("；")}`);
  } else {
    chain.push(`同政策不同随机演化（种子 #${sa.seed % 100} vs #${sb.seed % 100}）`);
  }
  if (Math.abs(mb.unemployment - ma.unemployment) >= 1.2) {
    chain.push(`就业传导：失业率变化 ${mb.unemployment > ma.unemployment ? "+" : ""}${(mb.unemployment - ma.unemployment).toFixed(1)}%，直接改变蓝领/服务阶层满意度`);
  }
  if (Math.abs(mb.gini - ma.gini) >= 0.025) {
    chain.push(`分配传导：基尼系数由 ${ma.gini} 变为 ${mb.gini}，撕裂风险差值 ${(mb.crisisRisk - ma.crisisRisk).toFixed(1)}`);
  }
  if (Math.abs(sb.regions.north.popShare - sa.regions.north.popShare) >= 2.0) {
    chain.push(`空间形态：琼北海口占比 ${sa.regions.north.popShare}% → ${sb.regions.north.popShare}%，岛屿从${sb.regions.north.popShare < sa.regions.north.popShare ? "单核转向多中心" : "均衡转向极化"}`);
  }
  if (onlyB.length > 0 || onlyA.length > 0) {
    const namesB = onlyB.map((t) => `「${t.name}」`).join("、") || "无新增";
    const namesA = onlyA.map((t) => `「${t.name}」`).join("、") || "无独有";
    chain.push(`涌现分叉：B分支独有 ${namesB}；A分支独有 ${namesA}`);
  }

  return {
    nodeA: a,
    nodeB: b,
    leverDiffs,
    metricDiffs,
    valuesA: a.values,
    valuesB: b.values,
    onlyA,
    onlyB,
    chain,
  };
}

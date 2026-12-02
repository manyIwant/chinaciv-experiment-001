import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  createNetworkSim,
  addLink,
  linkCost,
  stepNetworkMonth,
  summaryOfNetwork,
} from "../prototype-a/sim.js";

import {
  createLivingWorld,
  paintBrush,
  paintLine,
  recomputeSpatialFields,
  stepLivingQuarter,
  summaryOfLivingWorld,
} from "../prototype-b/sim.js";

import {
  createMultiverse,
  forkAndStep,
  runMonteCarloEnsemble,
  compareNodes,
} from "../prototype-c/sim.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const hainanData = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "data", "hainan_2026.json"), "utf8")
);

test("Prototype A Counterfactual: Cross-city power/freight/commute network vs isolated cities", () => {
  const simIso = createNetworkSim(hainanData, { startEmpty: true });
  const simNet = createNetworkSim(hainanData, { startEmpty: true });

  // Give both identical starting budget; build cross-city network ONLY in simNet
  simIso.budget = 600;
  simNet.budget = 600;

  // Connect western real power surplus (Dongfang 8, Changjiang 13, Chengmai 5) -> Haikou (0)
  // Plus Wenchang (4) food -> Haikou (0), Haikou <-> Danzhou (1) <-> Sanya (2) commute & freight
  addLink(simNet, 8, 13, "power", { tier: 2 });
  addLink(simNet, 13, 1, "power", { tier: 2 });
  addLink(simNet, 1, 5, "power", { tier: 2 });
  addLink(simNet, 5, 0, "power", { tier: 2 });
  addLink(simNet, 4, 0, "freight", { tier: 2 });
  addLink(simNet, 8, 2, "freight", { tier: 1 });
  addLink(simNet, 0, 1, "commute", { tier: 2 });
  addLink(simNet, 1, 2, "commute", { tier: 2 });
  addLink(simNet, 0, 4, "commute", { tier: 1 });

  for (let m = 0; m < 36; m++) {
    stepNetworkMonth(simIso);
    stepNetworkMonth(simNet);
  }

  const sIso = summaryOfNetwork(simIso);
  const sNet = summaryOfNetwork(simNet);
  const hkIso = simIso.cities[0];
  const hkNet = simNet.cities[0];

  // Verify Wuzhishan mountain crossing cost penalty vs coastal flat corridor of similar length
  const costFlat = linkCost("power", hainanData.cities[0], hainanData.cities[4], 1, hainanData); // Haikou-Wenchang
  const costMtn = linkCost("power", hainanData.cities[14], hainanData.cities[17], 1, hainanData); // Qiongzhong-Wuzhishan

  console.log("\n[EXP-A COUNTERFACTUAL RESULTS (36 months)]");
  console.log(`  Isolated : Haikou PowerFulfill=${(hkIso.powerFulfill * 100).toFixed(1)}%, Island GDP=${sIso.totalGdp}, AvgKnow=${sIso.avgKnow}, Links=${sIso.linkCount}`);
  console.log(`  Connected: Haikou PowerFulfill=${(hkNet.powerFulfill * 100).toFixed(1)}%, Island GDP=${sNet.totalGdp}, AvgKnow=${sNet.avgKnow}, Links=${sNet.linkCount}`);
  console.log(`  Mountain cost check: Haikou-Wenchang(flat)=${costFlat.toFixed(1)} vs Qiongzhong-Wuzhishan(mtn)=${costMtn.toFixed(1)}`);

  assert.ok(hkNet.powerFulfill > hkIso.powerFulfill + 0.25, "Connected grid must rescue Haikou 0MW local power deficit");
  assert.ok(sNet.totalGdp > sIso.totalGdp * 1.08, "Connected network must yield measurably higher island GDP");
  assert.ok(sNet.avgKnow > sIso.avgKnow + 1.5, "Commuter/fiber corridors must organically diffuse knowledge");
  assert.ok(costMtn > costFlat * 1.1, "Wuzhishan mountain crossing must impose real terrain construction cost");
});

test("Prototype B Counterfactual: Same 2026 Hainan under 3 spatial strategies (NO manual building placement)", () => {
  const simCore = createLivingWorld(hainanData);
  const simRing = createLivingWorld(hainanData);
  const simEco = createLivingWorld(hainanData);

  // Give identical spatial planning budget to all 3 regimes
  simCore.budget = 500;
  simRing.budget = 500;
  simEco.budget = 500;

  const c = simCore.cities;

  // Strategy B1: Concentrate zoning & civic anchors tightly in Haikou North Core
  paintBrush(simCore, c[0].gx, c[0].gy + 1, "innov", 3);
  paintBrush(simCore, c[0].gx - 1, c[0].gy + 2, "res", 4);
  paintBrush(simCore, c[0].gx + 2, c[0].gy + 1, "res", 4);
  paintBrush(simCore, c[0].gx - 2, c[0].gy + 1, "anchor");
  recomputeSpatialFields(simCore);

  // Strategy B2: Polycentric Coastal High-Speed Rail Ring + West/South Anchors & Zones
  paintLine(simRing, c[0].gx, c[0].gy, c[4].gx, c[4].gy, "rail");
  paintLine(simRing, c[4].gx, c[4].gy, c[6].gx, c[6].gy, "rail");
  paintLine(simRing, c[6].gx, c[6].gy, c[3].gx, c[3].gy, "rail");
  paintLine(simRing, c[3].gx, c[3].gy, c[2].gx, c[2].gy, "rail");
  paintLine(simRing, c[2].gx, c[2].gy, c[8].gx, c[8].gy, "rail");
  paintLine(simRing, c[8].gx, c[8].gy, c[1].gx, c[1].gy, "rail");
  paintLine(simRing, c[1].gx, c[1].gy, c[0].gx, c[0].gy, "rail");
  paintBrush(simRing, c[1].gx, c[1].gy, "anchor");
  paintBrush(simRing, c[8].gx, c[8].gy, "anchor");
  paintBrush(simRing, c[2].gx + 1, c[2].gy, "innov", 2);
  paintBrush(simRing, c[1].gx, c[1].gy + 1, "res", 3);
  paintBrush(simRing, c[8].gx + 1, c[8].gy, "res", 3);
  recomputeSpatialFields(simRing);

  // Strategy B3: Broad Terra-Nil Rainforest Reserves across central highlands & watersheds
  for (const idx of [14, 15, 16, 17, 11, 12]) {
    paintBrush(simEco, c[idx].gx, c[idx].gy, "eco", 6);
  }
  recomputeSpatialFields(simEco);

  const initialUrbanCells = summaryOfLivingWorld(simRing).urbanCells;

  for (let q = 0; q < 32; q++) {
    stepLivingQuarter(simCore);
    stepLivingQuarter(simRing);
    stepLivingQuarter(simEco);
  }

  const sCore = summaryOfLivingWorld(simCore);
  const sRing = summaryOfLivingWorld(simRing);
  const sEco = summaryOfLivingWorld(simEco);

  console.log("\n[EXP-B COUNTERFACTUAL RESULTS (32 quarters / 8 years)]");
  console.log(`  B1 Haikou Core : HaikouShare=${sCore.haikouPopShare}%, Poly=${sCore.polycentricIndex}, Access=${sCore.avgAccessPct}%, Forest=${sCore.avgForestPct}%, UrbanCells=${sCore.urbanCells}`);
  console.log(`  B2 Rail Ring   : HaikouShare=${sRing.haikouPopShare}%, Poly=${sRing.polycentricIndex}, Access=${sRing.avgAccessPct}%, Forest=${sRing.avgForestPct}%, UrbanCells=${sRing.urbanCells} (start=${initialUrbanCells})`);
  console.log(`  B3 Eco Reserve : HaikouShare=${sEco.haikouPopShare}%, Poly=${sEco.polycentricIndex}, Access=${sEco.avgAccessPct}%, Forest=${sEco.avgForestPct}%, Heat=${sEco.avgHeatPct}%`);

  assert.ok(sRing.avgAccessPct > sCore.avgAccessPct + 5, "Rail ring must measurably lift Dijkstra accessibility across Hainan");
  assert.ok(sRing.haikouPopShare < sCore.haikouPopShare - 2.5, "Rail ring must disperse population away from Haikou core compared to B1");
  assert.ok(sRing.polycentricIndex > sCore.polycentricIndex + 2, "Rail ring must produce higher polycentricity");
  assert.ok(sEco.avgForestPct > sCore.avgForestPct + 2.5, "Eco reserves must measurably regenerate tropical forest canopy");
  assert.ok(sRing.urbanCells > initialUrbanCells, "Buildings must autonomously sprout along high-rent rail corridors");
});

test("Prototype C Counterfactual: Single-variable intervention under identical seed + 5-seed Monte Carlo spread", () => {
  const mv = createMultiverse(hainanData);

  // C1: Exact same 2026 node + exact same seed (77701) + automation=82%, ONLY retraining differs (25% vs 75%)
  const lowRetrain = forkAndStep(mv, "n0", {
    policy: { automation: 82, retraining: 25 },
    steps: 3,
    seed: 77701,
    branchLabel: "低转岗(25%)",
  });
  const highRetrain = forkAndStep(mv, "n0", {
    policy: { automation: 82, retraining: 75 },
    steps: 3,
    seed: 77701,
    branchLabel: "高转岗(75%)",
  });
  const cmpRetrain = compareNodes(mv, lowRetrain.id, highRetrain.id);

  // C2: Exact same 2026 node + exact same seed (88809), ONLY spatial policy differs (18% vs 82%)
  const mono = forkAndStep(mv, "n0", {
    policy: { spatial: 18, energy: 66 },
    steps: 3,
    seed: 88809,
    branchLabel: "单核集聚(18%)",
  });
  const poly = forkAndStep(mv, "n0", {
    policy: { spatial: 82, energy: 66 },
    steps: 3,
    seed: 88809,
    branchLabel: "多中心(82%)",
  });
  const cmpSpatial = compareNodes(mv, mono.id, poly.id);

  // C3: 5-seed Monte Carlo uncertainty ensemble
  const ens = runMonteCarloEnsemble(mv, "n0", { automation: 70, energy: 70 }, 3);

  console.log("\n[EXP-C COUNTERFACTUAL RESULTS (+15 years -> 2041)]");
  console.log(`  C1 Low Retrain (25%): Unemp=${lowRetrain.state.metrics.unemployment}%, Gini=${lowRetrain.state.metrics.gini}, Crisis=${lowRetrain.state.metrics.crisisRisk}, Emergent=[${lowRetrain.state.emergent.join(",")}]`);
  console.log(`  C1 High Retrain(75%): Unemp=${highRetrain.state.metrics.unemployment}%, Gini=${highRetrain.state.metrics.gini}, Crisis=${highRetrain.state.metrics.crisisRisk}, Emergent=[${highRetrain.state.emergent.join(",")}]`);
  console.log(`  C2 Monocentric (18%): NorthShare=${mono.state.regions.north.popShare}%, BalanceLens=${mono.values.balance}, Emergent=[${mono.state.emergent.join(",")}]`);
  console.log(`  C2 Polycentric (82%): NorthShare=${poly.state.regions.north.popShare}%, BalanceLens=${poly.values.balance}, Emergent=[${poly.state.emergent.join(",")}]`);
  console.log(`  C3 5-Seed Monte Carlo Spread: GDP [${ens.spread.gdpMin} .. ${ens.spread.gdpMed} .. ${ens.spread.gdpMax}]`);

  assert.equal(cmpRetrain.leverDiffs.length, 1, "C1 must isolate exactly ONE changed policy lever");
  assert.ok(lowRetrain.state.metrics.unemployment > highRetrain.state.metrics.unemployment + 4, "Low retraining under high automation must spike unemployment");
  assert.ok(lowRetrain.state.metrics.crisisRisk > highRetrain.state.metrics.crisisRisk + 15, "Low retraining must sharply increase social crisis risk");
  assert.ok(highRetrain.state.emergent.includes("human_ai_symbiosis"), "High automation + high retraining must spontaneously emerge human_ai_symbiosis");
  assert.ok(lowRetrain.state.emergent.includes("algo_oligarchy"), "High automation + low retraining must trigger negative emergence algo_oligarchy");

  assert.equal(cmpSpatial.leverDiffs.length, 1, "C2 must isolate exactly ONE changed spatial lever");
  assert.ok(mono.state.regions.north.popShare > poly.state.regions.north.popShare + 8, "Monocentric policy must concentrate population in North Core");
  assert.ok(poly.values.balance > mono.values.balance + 12, "Polycentric policy must score higher on Spatial Balance lens");

  assert.ok(ens.spread.gdpMax > ens.spread.gdpMin, "5-seed Monte Carlo ensemble must produce real stochastic spread");
});

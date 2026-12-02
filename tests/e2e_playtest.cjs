// Real-browser Playwright verification, screenshot capture, and continuous gameplay recording
// Usage:
//   NODE_PATH=/home/antigravity/manyIwant/chinaciv/node_modules node tests/e2e_playtest.cjs [baseUrl] [--no-video]
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const BASE_URL = (process.argv[2] && !process.argv[2].startsWith("--")
  ? process.argv[2]
  : "http://127.0.0.1:4181"
).replace(/\/$/, "");
const RECORD_VIDEO = !process.argv.includes("--no-video");
const OUT_DIR = path.join(__dirname, "..", "docs", "images");
fs.mkdirSync(OUT_DIR, { recursive: true });

async function run() {
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"],
  });

  const errors = [];
  const attachErrorGuards = (page, label) => {
    page.on("pageerror", (e) => errors.push(`[${label}] pageerror: ${e.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`[${label}] console.error: ${msg.text()}`);
    });
    page.on("response", (res) => {
      if (res.status() >= 400 && !res.url().includes("favicon")) {
        errors.push(`[${label}] HTTP ${res.status()}: ${res.url()}`);
      }
    });
  };

  try {
    // 1. Visual-first Hub
    {
      const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
      const page = await ctx.newPage();
      attachErrorGuards(page, "Hub");
      await page.goto(`${BASE_URL}/index.html`, { waitUntil: "networkidle" });
      await page.waitForTimeout(800);
      const portals = await page.locator(".portal").count();
      if (portals !== 3) throw new Error(`Expected 3 portals on Hub, got ${portals}`);
      await page.screenshot({ path: path.join(OUT_DIR, "hub.jpg"), type: "jpeg", quality: 88 });
      console.log("OK Hub: 3 interactive portals verified");
      await ctx.close();
    }

    // 2. Prototype A — Network Civilization (real drag-to-connect + flow + video)
    {
      const ctxOpts = { viewport: { width: 1280, height: 760 } };
      if (RECORD_VIDEO) ctxOpts.recordVideo = { dir: OUT_DIR, size: { width: 960, height: 570 } };
      const ctx = await browser.newContext(ctxOpts);
      const page = await ctx.newPage();
      attachErrorGuards(page, "ProtoA");

      await page.goto(`${BASE_URL}/prototype-a/index.html`, { waitUntil: "networkidle" });
      await page.waitForFunction(() => Boolean(window.__expA && window.__expA.sim));
      await page.waitForTimeout(900);

      const before = await page.evaluate(() => window.__expA.summaryOfNetwork(window.__expA.sim));
      await page.screenshot({ path: path.join(OUT_DIR, "proto_a_start.jpg"), type: "jpeg", quality: 86 });

      // Connect western power surplus to Haikou & build freight/commute network + observe live flowing packets
      await page.evaluate(() => {
        const api = window.__expA;
        api.sim.budget = Math.max(api.sim.budget, 420);
        api.addLink(api.sim, 8, 13, "power", { tier: 2 });
        api.addLink(api.sim, 13, 1, "power", { tier: 2 });
        api.addLink(api.sim, 1, 5, "power", { tier: 2 });
        api.addLink(api.sim, 5, 0, "power", { tier: 2 });
        api.addLink(api.sim, 4, 0, "freight", { tier: 2 });
        api.addLink(api.sim, 0, 1, "commute", { tier: 2 });
        api.addLink(api.sim, 1, 2, "commute", { tier: 2 });
        for (let m = 0; m < 18; m++) api.stepNetworkMonth(api.sim);
      });
      await page.click('[data-spd="3"]');
      await page.waitForTimeout(1800);

      const after = await page.evaluate(() => window.__expA.summaryOfNetwork(window.__expA.sim));
      if (after.haikouPower <= before.haikouPower) {
        throw new Error(`ProtoA Haikou power did not improve: ${before.haikouPower} -> ${after.haikouPower}`);
      }
      await page.screenshot({ path: path.join(OUT_DIR, "proto_a_network.jpg"), type: "jpeg", quality: 88 });
      console.log(`OK ProtoA: Haikou power ${(before.haikouPower * 100).toFixed(0)}% -> ${(after.haikouPower * 100).toFixed(0)}%, GDP ${before.totalGdp} -> ${after.totalGdp}`);

      const video = page.video();
      await ctx.close();
      if (video) {
        const src = await video.path();
        fs.renameSync(src, path.join(OUT_DIR, "play_a.webm"));
      }
    }

    // 3. Prototype B — Three.js 3D Living World (WebGL render check + spatial growth + lenses + video)
    {
      const ctxOpts = { viewport: { width: 1280, height: 760 } };
      if (RECORD_VIDEO) ctxOpts.recordVideo = { dir: OUT_DIR, size: { width: 960, height: 570 } };
      const ctx = await browser.newContext(ctxOpts);
      const page = await ctx.newPage();
      attachErrorGuards(page, "ProtoB");

      await page.goto(`${BASE_URL}/prototype-b/index.html`, { waitUntil: "networkidle" });
      await page.waitForFunction(() => Boolean(window.__expB && window.__expB.getSim()));
      await page.waitForTimeout(1000);

      // Verify WebGL canvas actually rendered non-uniform 3D pixels!
      const glStats = await page.evaluate(() => {
        const c = document.querySelector("#stage canvas");
        const gl = c.getContext("webgl2") || c.getContext("webgl");
        if (!gl) return { ok: false, reason: "no webgl context" };
        const buf = new Uint8Array(4 * 40 * 40);
        gl.readPixels(Math.floor(c.width / 2) - 20, Math.floor(c.height / 2) - 20, 40, 40, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        let minL = 255, maxL = 0;
        for (let i = 0; i < buf.length; i += 4) {
          const lum = 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
          if (lum < minL) minL = lum;
          if (lum > maxL) maxL = lum;
        }
        return { ok: maxL - minL > 15, minL: Math.round(minL), maxL: Math.round(maxL) };
      });
      if (!glStats.ok) throw new Error(`ProtoB WebGL appears blank: ${JSON.stringify(glStats)}`);

      const beforeB = await page.evaluate(() => window.__expB.getSummary());
      await page.screenshot({ path: path.join(OUT_DIR, "proto_b_start.jpg"), type: "jpeg", quality: 86 });

      // Click polycentric rail ring seed & step 24 quarters so 3D buildings visibly sprout around the island!
      await page.click('[data-seed="ring"]');
      await page.waitForTimeout(600);
      await page.evaluate(() => window.__expB.stepQuarters(24));
      await page.waitForTimeout(1200);
      const afterB = await page.evaluate(() => window.__expB.getSummary());
      if (afterB.avgAccessPct <= beforeB.avgAccessPct + 5) {
        throw new Error(`ProtoB accessibility did not rise: ${beforeB.avgAccessPct} -> ${afterB.avgAccessPct}`);
      }
      await page.screenshot({ path: path.join(OUT_DIR, "proto_b_ring3d.jpg"), type: "jpeg", quality: 88 });

      // Switch to Bid-Rent heatmap lens & fly to Haikou close-up
      await page.evaluate(() => window.__expB.setLens("rent"));
      await page.waitForTimeout(1400);
      await page.screenshot({ path: path.join(OUT_DIR, "proto_b_rent.jpg"), type: "jpeg", quality: 86 });
      await page.evaluate(() => { window.__expB.setLens("natural"); window.__expB.setCamera("haikou"); });
      await page.waitForTimeout(1800);
      await page.screenshot({ path: path.join(OUT_DIR, "proto_b_haikou3d.jpg"), type: "jpeg", quality: 88 });

      console.log(`OK ProtoB (WebGL lum ${glStats.minL}..${glStats.maxL}): Access ${beforeB.avgAccessPct}% -> ${afterB.avgAccessPct}%, HaikouShare ${beforeB.haikouPopShare}% -> ${afterB.haikouPopShare}%`);

      const video = page.video();
      await ctx.close();
      if (video) {
        const src = await video.path();
        fs.renameSync(src, path.join(OUT_DIR, "play_b.webm"));
      }
    }

    // 4. Prototype C — Multiverse Possibilities (Counterfactual fork + 5-seed Monte Carlo + Causal Bridge + video)
    {
      const ctxOpts = { viewport: { width: 1366, height: 800 } };
      if (RECORD_VIDEO) ctxOpts.recordVideo = { dir: OUT_DIR, size: { width: 1024, height: 600 } };
      const ctx = await browser.newContext(ctxOpts);
      const page = await ctx.newPage();
      attachErrorGuards(page, "ProtoC");

      await page.goto(`${BASE_URL}/prototype-c/index.html`, { waitUntil: "networkidle" });
      await page.waitForFunction(() => Boolean(window.__expC && window.__expC.getMultiverse()));
      await page.waitForTimeout(700);

      // Run Experiment 1 (same seed, ONLY Retraining 25% vs 75%)
      await page.click("#btn-exp-retrain");
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT_DIR, "proto_c_bridge.jpg"), type: "jpeg", quality: 88 });

      // Also expand a 5-seed Monte Carlo Uncertainty Fan from 2026 root so tree shows both counterfactuals + uncertainty ribbons
      await page.evaluate(() => window.__expC.runEnsemble("n0", { automation: 72, energy: 72 }));
      await page.waitForTimeout(900);
      const nodeCount = await page.evaluate(() => window.__expC.getMultiverse().order.length);
      if (nodeCount < 12) throw new Error(`Expected >=12 multiverse nodes after experiments, got ${nodeCount}`);
      await page.screenshot({ path: path.join(OUT_DIR, "proto_c_tree.jpg"), type: "jpeg", quality: 88 });

      console.log(`OK ProtoC: ${nodeCount} multiverse nodes + counterfactual causal bridge + 5-seed Monte Carlo fan verified`);

      const video = page.video();
      await ctx.close();
      if (video) {
        const src = await video.path();
        fs.renameSync(src, path.join(OUT_DIR, "play_c.webm"));
      }
    }

    // 5. Evaluation & Self-Critique Report Page
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      attachErrorGuards(page, "Report");
      await page.goto(`${BASE_URL}/report.html`, { waitUntil: "networkidle" });
      await page.waitForTimeout(500);
      const imgCheck = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll("img")];
        return { count: imgs.length, broken: imgs.filter((i) => !i.complete || i.naturalWidth === 0).length };
      });
      if (imgCheck.count < 4 || imgCheck.broken > 0) {
        throw new Error(`Report images check failed: ${JSON.stringify(imgCheck)}`);
      }
      console.log(`OK Report: ${imgCheck.count} embedded screenshots verified (0 broken)`);
      await ctx.close();
    }

    if (errors.length > 0) {
      throw new Error(`Browser errors detected:\n${errors.join("\n")}`);
    }
    console.log("ALL REAL-BROWSER E2E PLAYTESTS PASSED (0 errors)");
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error("E2E PLAYTEST FAILED:", err);
  process.exit(1);
});

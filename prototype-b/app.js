import * as THREE from "three";
import { OrbitControls } from "../vendor/OrbitControls.js";
import {
  BRUSHES,
  ZONE_CODES,
  createLivingWorld,
  paintBrush,
  paintLine,
  recomputeSpatialFields,
  stepLivingQuarter,
  summaryOfLivingWorld,
  inspectCell,
} from "./sim.js";

const stageEl = document.getElementById("stage");
const labelsLayer = document.getElementById("labels-layer");
const tileTip = document.getElementById("tile-tip");

// State
let hainanData = null;
let sim = null;
let activeBrush = "rail";
let activeLens = "natural";
let simSpeed = 1; // 0=pause, 1, 3, 6
let isPainting = false;
let lastPaintCell = null;
let hoverCell = null;
let lastRenderedVersion = -1;
let lastRenderedLens = "";
let simAccum = 0;

// Three.js objects
let renderer, scene, camera, controls, sunLight;
let terrainGeo, terrainMesh, oceanMesh, cursorRing;
let buildingsMesh, treesMesh, railMesh, trainMesh, anchorMesh, heritageMesh;
let railCellsList = [];
let trains = [];
let cameraTargetAnim = null;

// Deterministic per-cell hash for natural-looking procedural building/tree placement
function hash01(seed) {
  let x = (seed * 374761393 + 668265263) ^ (seed * 1274126177);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

function gridToWorldX(gx, w) {
  return gx - (w - 1) * 0.5;
}
function gridToWorldZ(gy, h) {
  return gy - (h - 1) * 0.5;
}
function elevToWorldY(elevM, isLand) {
  if (!isLand) return -0.55;
  return 0.24 + Math.pow(Math.max(0, elevM) / 1867, 0.80) * 7.6;
}

const BRUSH_COLORS = {
  rail: 0xf5b95b,
  res: 0xf4a261,
  innov: 0x57c8f5,
  eco: 0x48d597,
  anchor: 0xb694ff,
  heritage: 0xf07b67,
  clear: 0x9ec0cf,
  orbit: 0xffffff,
};

const CAM_PRESETS = {
  island: { pos: [0, 44, 48], target: [0, 0.5, 2] },
  haikou: { pos: [14, 15, -4], target: [11, 0.8, -22] },
  wuzhishan: { pos: [16, 17, 24], target: [-4, 4.5, 5] },
  sanya: { pos: [-14, 15, 36], target: [-4, 1.0, 20] },
};

async function init() {
  const res = await fetch("../data/hainan_2026.json");
  hainanData = await res.json();
  sim = createLivingWorld(hainanData);

  setupThree();
  buildWorldMeshes();
  buildCityLabels();
  bindUI();
  bindPointer();

  syncVisualWorld(true);
  updateHUD();

  // Expose clean inspection API for automated verification
  window.__expB = {
    getSim: () => sim,
    getSummary: () => summaryOfLivingWorld(sim),
    stepQuarters: (n) => {
      for (let i = 0; i < n; i++) stepLivingQuarter(sim);
      syncVisualWorld(true);
      updateHUD();
      return summaryOfLivingWorld(sim);
    },
    applySeed: (name) => applyDemoSeed(name),
    setLens: (lens) => setLens(lens),
    setCamera: (preset) => flyCamera(preset),
    setBrush: (b) => selectBrush(b),
    paintAt: (gx, gy, brush) => {
      const r = paintBrush(sim, gx, gy, brush || activeBrush);
      if (r.changed > 0) {
        recomputeSpatialFields(sim);
        syncVisualWorld(true);
        updateHUD();
      }
      return r;
    },
  };

  requestAnimationFrame(animate);
}

function setupThree() {
  renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  stageEl.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b2538);
  scene.fog = new THREE.FogExp2(0x0b2538, 0.0052);

  camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.5, 280);
  camera.position.set(...CAM_PRESETS.island.pos);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.45;
  controls.minPolarAngle = 0.18;
  controls.minDistance = 12;
  controls.maxDistance = 105;
  controls.target.set(...CAM_PRESETS.island.target);
  updateOrbitBindings();

  // Warm tropical daylight + cool oceanic sky fill
  const hemi = new THREE.HemisphereLight(0xbbe9ff, 0x163547, 0.92);
  scene.add(hemi);

  sunLight = new THREE.DirectionalLight(0xfff1d6, 1.85);
  sunLight.position.set(36, 54, 28);
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0x4fc4f7, 0.48);
  rimLight.position.set(-40, 22, -32);
  scene.add(rimLight);

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

function updateOrbitBindings() {
  if (!controls) return;
  if (activeBrush === "orbit") {
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
  } else {
    // Left-click paints directly on 3D island; right-drag smoothly orbits!
    controls.mouseButtons = {
      LEFT: null,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.ROTATE,
    };
  }
}

function buildWorldMeshes() {
  const { w, h, land, elev } = sim;

  // 1. Ocean plane
  const oceanGeo = new THREE.PlaneGeometry(260, 260, 24, 24);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({
    color: 0x0f4c6b,
    roughness: 0.24,
    metalness: 0.18,
    transparent: true,
    opacity: 0.94,
  });
  oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = 0.0;
  scene.add(oceanMesh);

  // 2. Real 72x60 heightmapped Hainan Island terrain mesh
  terrainGeo = new THREE.PlaneGeometry(w - 1, h - 1, w - 1, h - 1);
  terrainGeo.rotateX(-Math.PI / 2);
  const pos = terrainGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < w * h; i++) {
    const isLand = land[i] === 1;
    const y = elevToWorldY(elev[i], isLand);
    pos.setY(i, y);
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.04,
    flatShading: false,
  });
  terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  scene.add(terrainMesh);

  // 3. InstancedMesh: Procedural 3D Buildings (max 5000)
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  bldgGeo.translate(0, 0.5, 0);
  const bldgMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.34,
    metalness: 0.22,
  });
  buildingsMesh = new THREE.InstancedMesh(bldgGeo, bldgMat, 5200);
  buildingsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  buildingsMesh.count = 0;
  scene.add(buildingsMesh);

  // 4. InstancedMesh: Tropical Rainforest Canopy Trees (max 4500)
  const treeGeo = new THREE.ConeGeometry(0.36, 0.92, 6);
  treeGeo.translate(0, 0.44, 0);
  const treeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  });
  treesMesh = new THREE.InstancedMesh(treeGeo, treeMat, 4600);
  treesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  treesMesh.count = 0;
  scene.add(treesMesh);

  // 5. InstancedMesh: Elevated Transit Rail Deck Segments
  const railGeo = new THREE.BoxGeometry(0.76, 0.14, 0.76);
  railGeo.translate(0, 0.12, 0);
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xf7c56b,
    emissive: 0x7c4f0a,
    emissiveIntensity: 0.65,
    roughness: 0.3,
    metalness: 0.5,
  });
  railMesh = new THREE.InstancedMesh(railGeo, railMat, 1400);
  railMesh.count = 0;
  scene.add(railMesh);

  // 6. InstancedMesh: Animated Commuter Trains gliding on rail corridors
  const trainGeo = new THREE.BoxGeometry(0.38, 0.22, 0.38);
  const trainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x67e8ff,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  trainMesh = new THREE.InstancedMesh(trainGeo, trainMat, 48);
  trainMesh.count = 0;
  scene.add(trainMesh);

  // 7. InstancedMesh: Public Civic Anchors (luminous spires)
  const ancGeo = new THREE.OctahedronGeometry(0.45, 0);
  const ancMat = new THREE.MeshStandardMaterial({
    color: 0xd3baff,
    emissive: 0x7b4dff,
    emissiveIntensity: 0.95,
    roughness: 0.22,
    metalness: 0.3,
  });
  anchorMesh = new THREE.InstancedMesh(ancGeo, ancMat, 90);
  anchorMesh.count = 0;
  scene.add(anchorMesh);

  // 8. InstancedMesh: Heritage Preservation Courtyard Frames
  const herGeo = new THREE.TorusGeometry(0.42, 0.08, 6, 16);
  herGeo.rotateX(Math.PI / 2);
  const herMat = new THREE.MeshStandardMaterial({
    color: 0xff9f7a,
    emissive: 0xb83f1d,
    emissiveIntensity: 0.7,
    roughness: 0.35,
  });
  heritageMesh = new THREE.InstancedMesh(herGeo, herMat, 240);
  heritageMesh.count = 0;
  scene.add(heritageMesh);

  // 9. Live 3D Brush Ring Cursor
  const ringGeo = new THREE.RingGeometry(0.75, 1.0, 32);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: BRUSH_COLORS[activeBrush],
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
    depthTest: false,
  });
  cursorRing = new THREE.Mesh(ringGeo, ringMat);
  cursorRing.visible = false;
  scene.add(cursorRing);
}

// Compute terrain vertex color based on active spatial lens
const tmpColor = new THREE.Color();
function updateTerrainColors() {
  const { w, h, land, elev, coast, forest, crop, urban, zone, access, rent } = sim;
  const colAttr = terrainGeo.attributes.color;

  for (let i = 0; i < w * h; i++) {
    if (!land[i]) {
      // Submerged shallow coastal shelf
      colAttr.setXYZ(i, 0.05, 0.24, 0.35);
      continue;
    }

    if (activeLens === "natural") {
      const f = forest[i];
      const u = urban[i];
      const e = elev[i] / 1867;
      // Base sunlit tropical green-sand-mountain palette
      let r = 0.22 + crop[i] * 0.16 - f * 0.12 + e * 0.10;
      let g = 0.44 + f * 0.20 - u * 0.14 + e * 0.05;
      let b = 0.22 + e * 0.08 + u * 0.06;

      if (coast[i] && u < 0.25) {
        // Warm sandy beach tint
        r = r * 0.65 + 0.72 * 0.35;
        g = g * 0.65 + 0.68 * 0.35;
        b = b * 0.65 + 0.48 * 0.35;
      }
      if (u > 0.08) {
        // Urban paved warm stone-slate base
        const t = Math.min(1, u * 1.15);
        r = r * (1 - t) + 0.46 * t;
        g = g * (1 - t) + 0.49 * t;
        b = b * (1 - t) + 0.53 * t;
      }
      // Subtle translucent zoning tint on the ground so player sees planning intent cleanly
      if (zone[i] === ZONE_CODES.eco) {
        r = r * 0.55 + 0.09 * 0.45;
        g = g * 0.55 + 0.64 * 0.45;
        b = b * 0.55 + 0.40 * 0.45;
      } else if (zone[i] === ZONE_CODES.innov && u < 0.45) {
        r = r * 0.7 + 0.18 * 0.3;
        g = g * 0.7 + 0.66 * 0.3;
        b = b * 0.7 + 0.85 * 0.3;
      } else if (zone[i] === ZONE_CODES.res && u < 0.35) {
        r = r * 0.75 + 0.82 * 0.25;
        g = g * 0.75 + 0.58 * 0.25;
        b = b * 0.75 + 0.32 * 0.25;
      }
      colAttr.setXYZ(i, r, g, b);
    } else if (activeLens === "rent") {
      // Bid-rent heatmap: deep indigo -> cyan -> amber -> glowing coral-gold
      const v = rent[i];
      tmpColor.setHSL(0.66 - v * 0.62, 0.78, 0.24 + v * 0.42);
      colAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
    } else if (activeLens === "access") {
      // Dijkstra accessibility lens: dark slate -> bright electric cyan-gold along rail
      const v = access[i];
      tmpColor.setHSL(0.56 - v * 0.42, 0.76, 0.16 + v * 0.48);
      colAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
    } else if (activeLens === "eco") {
      // Rainforest canopy & cooling lens: arid brown -> vivid emerald-jade
      const v = forest[i];
      tmpColor.setHSL(0.11 + v * 0.31, 0.62, 0.20 + v * 0.36);
      colAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
    }
  }
  colAttr.needsUpdate = true;
}

const dummy = new THREE.Object3D();
const instColor = new THREE.Color();

function syncVisualWorld(force = false) {
  if (!force && sim.version === lastRenderedVersion && activeLens === lastRenderedLens) return;
  lastRenderedVersion = sim.version;
  lastRenderedLens = activeLens;

  updateTerrainColors();
  if (treesMesh) {
    treesMesh.visible = activeLens === "natural" || activeLens === "eco";
  }

  const { w, h, land, elev, forest, urban, era, zone, rail, anchor, heritage } = sim;

  let bCount = 0;
  let tCount = 0;
  let rCount = 0;
  let aCount = 0;
  let hCount = 0;
  const newRailCells = [];

  for (let gy = 0; gy < h; gy++) {
    for (let gx = 0; gx < w; gx++) {
      const i = gy * w + gx;
      if (!land[i]) continue;
      const wx = gridToWorldX(gx, w);
      const wz = gridToWorldZ(gy, h);
      const wy = elevToWorldY(elev[i], true);

      // --- 1. Procedural 3D Buildings (grow organically from urban[i]!) ---
      const u = urban[i];
      if (u >= 0.08 && bCount < 5190) {
        const subCount = u > 0.55 ? 3 : u > 0.24 ? 2 : 1;
        for (let k = 0; k < subCount; k++) {
          if (bCount >= 5200) break;
          const h1 = hash01(i * 13 + k * 7 + 1);
          const h2 = hash01(i * 17 + k * 11 + 3);
          const h3 = hash01(i * 29 + k * 5 + 9);

          const ox = (h1 - 0.5) * 0.56;
          const oz = (h2 - 0.5) * 0.56;
          const footprint = 0.24 + (1 - u * 0.25) * 0.18 * (0.7 + h3 * 0.5);
          // Heritage stays warm low-rise; high rent + high era shoots skyward!
          const heightScale = heritage[i]
            ? 0.26 + u * 0.48
            : 0.22 + Math.pow(u, 1.38) * (2.6 + era[i] * 0.85) * (0.68 + h3 * 0.65);

          dummy.position.set(wx + ox, wy - 0.04, wz + oz);
          dummy.rotation.set(0, h1 * Math.PI * 0.5, 0);
          dummy.scale.set(footprint, heightScale, footprint * (0.75 + h2 * 0.45));
          dummy.updateMatrix();
          buildingsMesh.setMatrixAt(bCount, dummy.matrix);

          // Architectural color evolves with Heritage / Zone / Civilizational Era!
          if (heritage[i]) {
            instColor.setHSL(0.05 + h3 * 0.03, 0.56, 0.58); // warm terracotta Qilou heritage
          } else if (era[i] === 3) {
            instColor.setHSL(0.45 + h3 * 0.08, 0.65, 0.68); // biophilic emerald-jade arcology
          } else if (era[i] === 2 || zone[i] === ZONE_CODES.innov) {
            instColor.setHSL(0.54 + h3 * 0.05, 0.58, 0.64 + u * 0.14); // glass-cyan tech tower
          } else if (era[i] === 1) {
            instColor.setHSL(0.58, 0.22, 0.78 - h3 * 0.14); // modern sunlit concrete-glass
          } else {
            instColor.setHSL(0.10, 0.26, 0.82 - h3 * 0.14); // 2026 warm coastal town ivory
          }
          buildingsMesh.setColorAt(bCount, instColor);
          bCount++;
        }
      }

      // --- 2. Tropical Rainforest Canopy Trees ---
      const f = forest[i];
      if (f > 0.24 && u < 0.65 && tCount < 4595) {
        const treeReps = (zone[i] === ZONE_CODES.eco && f > 0.62) ? 2 : 1;
        for (let k = 0; k < treeReps; k++) {
          if (tCount >= 4600) break;
          const h1 = hash01(i * 23 + k * 19 + 4);
          const h2 = hash01(i * 31 + k * 3 + 7);
          // Thin slightly on non-eco lowland to keep visual crispness
          if (zone[i] !== ZONE_CODES.eco && f < 0.52 && h1 > 0.55) continue;

          const s = 0.55 + f * 0.95 + (zone[i] === ZONE_CODES.eco ? 0.25 : 0);
          dummy.position.set(wx + (h1 - 0.5) * 0.65, wy - 0.03, wz + (h2 - 0.5) * 0.65);
          dummy.rotation.set(0, h1 * Math.PI * 2, 0);
          dummy.scale.set(s * 0.85, s * (0.85 + h2 * 0.5), s * 0.85);
          dummy.updateMatrix();
          treesMesh.setMatrixAt(tCount, dummy.matrix);

          if (zone[i] === ZONE_CODES.eco) {
            instColor.setHSL(0.39 + h2 * 0.06, 0.66, 0.30 + f * 0.16); // vivid restored emerald rainforest
          } else {
            instColor.setHSL(0.34 + h2 * 0.05, 0.46, 0.22 + f * 0.13);
          }
          treesMesh.setColorAt(tCount, instColor);
          tCount++;
        }
      }

      // --- 3. Transit Rail Spine ---
      if (rail[i] && rCount < 1400) {
        dummy.position.set(wx, wy + 0.06, wz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        railMesh.setMatrixAt(rCount, dummy.matrix);
        rCount++;
        newRailCells.push({ i, gx, gy, wx, wy: wy + 0.24, wz });
      }

      // --- 4. Public Civic Anchors ---
      if (anchor[i] && aCount < 90) {
        dummy.position.set(wx, wy + 2.1, wz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1.9, 1);
        dummy.updateMatrix();
        anchorMesh.setMatrixAt(aCount, dummy.matrix);
        aCount++;
      }

      // --- 5. Heritage Preservation Rings ---
      if (heritage[i] && hCount < 240) {
        dummy.position.set(wx, wy + 0.14, wz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1.1, 1, 1.1);
        dummy.updateMatrix();
        heritageMesh.setMatrixAt(hCount, dummy.matrix);
        hCount++;
      }
    }
  }

  buildingsMesh.count = bCount;
  buildingsMesh.instanceMatrix.needsUpdate = true;
  if (buildingsMesh.instanceColor) buildingsMesh.instanceColor.needsUpdate = true;

  treesMesh.count = tCount;
  treesMesh.instanceMatrix.needsUpdate = true;
  if (treesMesh.instanceColor) treesMesh.instanceColor.needsUpdate = true;

  railMesh.count = rCount;
  railMesh.instanceMatrix.needsUpdate = true;

  anchorMesh.count = aCount;
  anchorMesh.instanceMatrix.needsUpdate = true;

  heritageMesh.count = hCount;
  heritageMesh.instanceMatrix.needsUpdate = true;

  rebuildTrains(newRailCells);
}

function rebuildTrains(newRailCells) {
  railCellsList = newRailCells;
  const count = Math.min(44, Math.floor(railCellsList.length / 2));
  trains = [];
  const cellSet = new Map();
  for (const rc of railCellsList) cellSet.set(rc.i, rc);

  for (let t = 0; t < count; t++) {
    const start = railCellsList[(t * 7) % railCellsList.length];
    trains.push({
      curr: start,
      next: pickRailNeighbor(start, null, cellSet),
      prev: null,
      progress: (t * 0.27) % 1,
      speed: 1.4 + (t % 3) * 0.35,
    });
  }
  trainMesh.count = trains.length;
  trains._cellSet = cellSet;
}

function pickRailNeighbor(curr, prev, cellSet) {
  const { w } = sim;
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  const candidates = [];
  for (const [dx, dy] of dirs) {
    const nx = curr.gx + dx, ny = curr.gy + dy;
    const n = cellSet.get(ny * w + nx);
    if (n) candidates.push(n);
  }
  if (candidates.length === 0) return curr;
  const nonPrev = prev ? candidates.filter((c) => c.i !== prev.i) : candidates;
  const pool = nonPrev.length > 0 ? nonPrev : candidates;
  return pool[Math.floor(Math.random() * pool.length)];
}

function updateTrains(dt) {
  if (!trains.length) return;
  const cellSet = trains._cellSet;
  for (let i = 0; i < trains.length; i++) {
    const tr = trains[i];
    tr.progress += dt * tr.speed;
    if (tr.progress >= 1) {
      tr.progress -= 1;
      tr.prev = tr.curr;
      tr.curr = tr.next;
      tr.next = pickRailNeighbor(tr.curr, tr.prev, cellSet);
    }
    const p = tr.progress;
    const x = tr.curr.wx + (tr.next.wx - tr.curr.wx) * p;
    const y = tr.curr.wy + (tr.next.wy - tr.curr.wy) * p + 0.1;
    const z = tr.curr.wz + (tr.next.wz - tr.curr.wz) * p;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, Math.atan2(tr.next.wx - tr.curr.wx, tr.next.wz - tr.curr.wz), 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    trainMesh.setMatrixAt(i, dummy.matrix);
  }
  trainMesh.instanceMatrix.needsUpdate = true;
}

// Projected 3D->2D floating labels for major real Hainan cities
const MAJOR_CITY_INDICES = [0, 1, 2, 3, 4, 6, 8, 17]; // 海口 儋州 三亚 万宁 文昌 琼海 东方 五指山
const labelNodes = [];
function buildCityLabels() {
  labelsLayer.innerHTML = "";
  labelNodes.length = 0;
  for (const idx of MAJOR_CITY_INDICES) {
    const c = sim.cities[idx];
    if (!c) continue;
    const el = document.createElement("div");
    el.className = "city-tag";
    el.innerHTML = `${c.name}<span class="sub"></span>`;
    labelsLayer.appendChild(el);
    labelNodes.push({ city: c, el, subEl: el.querySelector(".sub") });
  }
}

const projVec = new THREE.Vector3();
function updateCityLabels() {
  const { w, h, elev, pop } = sim;
  const vw = window.innerWidth, vh = window.innerHeight;
  for (const item of labelNodes) {
    const { city, el, subEl } = item;
    const wx = gridToWorldX(city.gx, w);
    const wz = gridToWorldZ(city.gy, h);
    const wy = elevToWorldY(elev[city.cellIdx], true) + 2.3;

    projVec.set(wx, wy, wz).project(camera);
    if (projVec.z > 1) {
      el.style.opacity = "0";
      continue;
    }
    const sx = (projVec.x * 0.5 + 0.5) * vw;
    const sy = (-projVec.y * 0.5 + 0.5) * vh;
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    el.style.opacity = "0.92";

    // Local catchment population (radius 3)
    let localPop = 0;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const nx = city.gx + dx, ny = city.gy + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          localPop += pop[ny * w + nx];
        }
      }
    }
    subEl.textContent = `${Math.round(localPop)}万`;
  }
}

// Raycasted 3D direct terrain interaction
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function raycastTerrain(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObject(terrainMesh, false);
  if (!hits.length) return null;
  const pt = hits[0].point;
  const gx = Math.round(pt.x + (sim.w - 1) * 0.5);
  const gy = Math.round(pt.z + (sim.h - 1) * 0.5);
  if (gx < 0 || gx >= sim.w || gy < 0 || gy >= sim.h) return null;
  const idx = gy * sim.w + gx;
  if (!sim.land[idx]) return null;
  return { gx, gy, idx, pt };
}

function bindPointer() {
  const dom = renderer.domElement;

  dom.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || activeBrush === "orbit") return;
    const hit = raycastTerrain(e.clientX, e.clientY);
    if (!hit) return;
    isPainting = true;
    lastPaintCell = hit;
    const res = paintBrush(sim, hit.gx, hit.gy, activeBrush);
    if (res.changed > 0) {
      recomputeSpatialFields(sim);
      syncVisualWorld(true);
      updateHUD();
    }
  });

  dom.addEventListener("pointermove", (e) => {
    const hit = raycastTerrain(e.clientX, e.clientY);
    hoverCell = hit;

    if (hit) {
      // Update glowing 3D brush cursor ring
      const wy = elevToWorldY(sim.elev[hit.idx], true) + 0.18;
      cursorRing.position.set(gridToWorldX(hit.gx, sim.w), wy, gridToWorldZ(hit.gy, sim.h));
      const b = BRUSHES[activeBrush];
      const rad = activeBrush === "orbit" ? 0.65 : (b ? b.radius + 0.65 : 0.8);
      cursorRing.scale.set(rad, rad, rad);
      cursorRing.material.color.setHex(BRUSH_COLORS[activeBrush] || 0xffffff);
      cursorRing.visible = !document.body.classList.contains("zen");

      updateHoverTooltip(hit, e.clientX, e.clientY);

      if (isPainting && activeBrush !== "orbit") {
        if (!lastPaintCell || lastPaintCell.gx !== hit.gx || lastPaintCell.gy !== hit.gy) {
          let changed = 0;
          if (activeBrush === "rail" && lastPaintCell) {
            changed = paintLine(sim, lastPaintCell.gx, lastPaintCell.gy, hit.gx, hit.gy, "rail").changed;
          } else {
            changed = paintBrush(sim, hit.gx, hit.gy, activeBrush).changed;
          }
          lastPaintCell = hit;
          if (changed > 0) {
            recomputeSpatialFields(sim);
            syncVisualWorld(true);
            updateHUD();
          }
        }
      }
    } else {
      cursorRing.visible = false;
      tileTip.classList.remove("show");
    }
  });

  window.addEventListener("pointerup", () => {
    isPainting = false;
    lastPaintCell = null;
  });

  dom.addEventListener("pointerleave", () => {
    cursorRing.visible = false;
    tileTip.classList.remove("show");
  });

  // Prevent context menu on right-drag orbit
  dom.addEventListener("contextmenu", (e) => e.preventDefault());
}

function updateHoverTooltip(hit, cx, cy) {
  if (document.body.classList.contains("zen")) {
    tileTip.classList.remove("show");
    return;
  }
  const info = inspectCell(sim, hit.gx, hit.gy);
  if (!info) {
    tileTip.classList.remove("show");
    return;
  }
  document.getElementById("tip-region").textContent = info.regionName + (info.rail ? " · 轨道" : "") + (info.anchor ? " · 锚点" : "");
  document.getElementById("tip-elev").textContent = `海拔 ${info.elevM}m · 坡度 ${info.slopePct}%`;
  document.getElementById("tip-zone").textContent = info.heritage ? `${info.zoneName}(文脉)` : info.zoneName;
  document.getElementById("tip-era").textContent = info.urbanPct >= 8 ? info.eraName : "未建设";
  document.getElementById("tip-access").textContent = `${info.accessPct}%`;
  document.getElementById("tip-rent").textContent = `${info.rentPct}%`;
  document.getElementById("tip-urban").textContent = `${info.urbanPct}%`;
  document.getElementById("tip-forest").textContent = `${info.forestPct}%`;
  document.getElementById("tip-diag").textContent = info.diagnosis;

  const left = Math.min(window.innerWidth - 266, cx + 18);
  const top = Math.min(window.innerHeight - 185, cy + 16);
  tileTip.style.left = `${left}px`;
  tileTip.style.top = `${top}px`;
  tileTip.classList.add("show");
}

function selectBrush(brushId) {
  activeBrush = brushId;
  document.querySelectorAll(".brush-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.brush === brushId);
  });
  const descEl = document.getElementById("brush-desc");
  if (brushId === "orbit") {
    descEl.textContent = "自由漫游模式：左键旋转、滚轮缩放、右键平移，细看3D城市自发生长。";
  } else {
    const b = BRUSHES[brushId];
    descEl.textContent = `${b.short}。左键直接在3D地形涂画，右键随时旋转视角。`;
  }
  updateOrbitBindings();
}

function setLens(lens) {
  activeLens = lens;
  document.querySelectorAll("#lens-group .dock-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.lens === lens);
  });
  syncVisualWorld(true);
}

function flyCamera(presetName) {
  const p = CAM_PRESETS[presetName];
  if (!p) return;
  document.querySelectorAll(".cam-pills .pill-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.cam === presetName);
  });
  cameraTargetAnim = {
    startPos: camera.position.clone(),
    endPos: new THREE.Vector3(...p.pos),
    startTarget: controls.target.clone(),
    endTarget: new THREE.Vector3(...p.target),
    t: 0,
  };
}

// One-click spatial strategy demonstrations so anyone can compare spatial morphologies live
function applyDemoSeed(seed) {
  if (seed === "reset") {
    sim = createLivingWorld(hainanData);
    syncVisualWorld(true);
    updateHUD();
    return;
  }
  const c = sim.cities;
  sim.budget = Math.max(sim.budget, 420);
  if (seed === "ring") {
    // Full polycentric coastal high-speed ring + West/South innovation zones + Danzhou & Sanya anchors
    paintLine(sim, c[0].gx, c[0].gy, c[4].gx, c[4].gy, "rail"); // Haikou -> Wenchang
    paintLine(sim, c[4].gx, c[4].gy, c[6].gx, c[6].gy, "rail"); // Wenchang -> Qionghai
    paintLine(sim, c[6].gx, c[6].gy, c[3].gx, c[3].gy, "rail"); // Qionghai -> Wanning
    paintLine(sim, c[3].gx, c[3].gy, c[2].gx, c[2].gy, "rail"); // Wanning -> Sanya
    paintLine(sim, c[2].gx, c[2].gy, c[8].gx, c[8].gy, "rail"); // Sanya -> Dongfang
    paintLine(sim, c[8].gx, c[8].gy, c[1].gx, c[1].gy, "rail"); // Dongfang -> Danzhou
    paintLine(sim, c[1].gx, c[1].gy, c[0].gx, c[0].gy, "rail"); // Danzhou -> Haikou
    paintBrush(sim, c[1].gx, c[1].gy, "anchor");
    paintBrush(sim, c[8].gx, c[8].gy, "anchor");
    paintBrush(sim, c[2].gx + 1, c[2].gy, "innov", 2);
    paintBrush(sim, c[1].gx, c[1].gy + 1, "res", 3);
    paintBrush(sim, c[8].gx + 1, c[8].gy, "res", 3);
    sim.events.unshift({ year: sim.year, text: "已铺设环岛高速轨网并在儋州、东方增设公共锚点：观察人口与建筑如何从海口向多中心扩散！" });
  } else if (seed === "eco") {
    // Vast Terra-Nil central & watershed rainforest reserve around Wuzhishan / Qiongzhong / Baisha / Baoting
    for (const idx of [14, 15, 16, 17]) {
      paintBrush(sim, c[idx].gx, c[idx].gy, "eco", 6);
    }
    paintBrush(sim, c[0].gx, c[0].gy + 2, "heritage", 2);
    sim.events.unshift({ year: sim.year, text: "已划定中部超大热带雨林保育区：禁建令生效，观察雨林冠层再生与岛屿热岛冷却。" });
  }
  recomputeSpatialFields(sim);
  syncVisualWorld(true);
  updateHUD();
}

function bindUI() {
  document.querySelectorAll(".brush-btn").forEach((btn) => {
    btn.addEventListener("click", () => selectBrush(btn.dataset.brush));
  });

  document.querySelectorAll("#lens-group .dock-btn").forEach((btn) => {
    btn.addEventListener("click", () => setLens(btn.dataset.lens));
  });

  document.querySelectorAll("#speed-group .dock-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      simSpeed = Number(btn.dataset.speed);
      document.querySelectorAll("#speed-group .dock-btn").forEach((b) => {
        b.classList.toggle("active", Number(b.dataset.speed) === simSpeed);
      });
    });
  });

  document.querySelectorAll(".cam-pills .pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => flyCamera(btn.dataset.cam));
  });

  document.querySelectorAll(".mini-chip").forEach((btn) => {
    btn.addEventListener("click", () => applyDemoSeed(btn.dataset.seed));
  });

  const toggleZen = (on) => {
    document.body.classList.toggle("zen", on);
    if (on) {
      cursorRing.visible = false;
      tileTip.classList.remove("show");
    }
  };
  document.getElementById("btn-zen").addEventListener("click", () => toggleZen(true));
  document.getElementById("zen-exit").addEventListener("click", () => toggleZen(false));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") toggleZen(false);
    if (e.key === " ") {
      e.preventDefault();
      simSpeed = simSpeed === 0 ? 1 : 0;
      document.querySelectorAll("#speed-group .dock-btn").forEach((b) => {
        b.classList.toggle("active", Number(b.dataset.speed) === simSpeed);
      });
    }
  });
}

function updateHUD() {
  const s = summaryOfLivingWorld(sim);
  document.getElementById("m-year").textContent = `${s.year} Q${s.quarter}`;
  document.getElementById("m-pop").textContent = `${Math.round(s.totalPopWan)}万`;
  document.getElementById("m-haikou").textContent = `${s.haikouPopShare}%`;
  document.getElementById("m-poly").textContent = `${Math.round(s.polycentricIndex)}`;
  document.getElementById("m-forest").textContent = `${s.avgForestPct}%`;
  document.getElementById("m-budget").textContent = `${Math.round(s.budget)}`;
  if (sim.events.length > 0) {
    document.getElementById("feed-text").textContent = sim.events[0].text;
  }
}

let prevTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - prevTime) / 1000);
  prevTime = now;

  // Continuous living simulation stepping
  if (sim && simSpeed > 0) {
    const stepInterval = simSpeed === 1 ? 1.4 : simSpeed === 3 ? 0.45 : 0.16;
    simAccum += dt;
    if (simAccum >= stepInterval) {
      simAccum = 0;
      stepLivingQuarter(sim);
      syncVisualWorld(false);
      updateHUD();
    }
  }

  // Smooth camera bookmark lerp
  if (cameraTargetAnim) {
    cameraTargetAnim.t = Math.min(1, cameraTargetAnim.t + dt * 2.1);
    const e = 1 - Math.pow(1 - cameraTargetAnim.t, 3);
    camera.position.lerpVectors(cameraTargetAnim.startPos, cameraTargetAnim.endPos, e);
    controls.target.lerpVectors(cameraTargetAnim.startTarget, cameraTargetAnim.endTarget, e);
    if (cameraTargetAnim.t >= 1) cameraTargetAnim = null;
  }

  // Subtle living motion: trains gliding on rails + anchor crystals rotating gently
  updateTrains(dt);
  if (oceanMesh) {
    oceanMesh.position.y = Math.sin(now * 0.0012) * 0.03;
  }

  controls.update();
  renderer.render(scene, camera);
  updateCityLabels();
}

init().catch((err) => {
  console.error("Prototype B init failed:", err);
  document.getElementById("feed-text").textContent = `加载失败: ${err.message}`;
});

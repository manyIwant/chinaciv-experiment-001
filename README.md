# CHINACIV · EXPERIMENT 001 — CIVILIZATION FROM FIRST PRINCIPLES
## 文明原型：从第一性原理重新设计游戏

> 独立公开游戏设计实验仓库（不修改、不覆盖 CHINACIV V7）。

- **在线试玩大厅（GitHub Pages）**：https://manyiwant.github.io/chinaciv-experiment-001/
- **原型 A · 网络文明（实时容量约束网络流）**：https://manyiwant.github.io/chinaciv-experiment-001/prototype-a/
- **原型 B · 活世界文明（Three.js 3D 自发都市演化）**：https://manyiwant.github.io/chinaciv-experiment-001/prototype-b/
- **原型 C · 可能性文明（反事实多元时间树与涌现）**：https://manyiwant.github.io/chinaciv-experiment-001/prototype-c/
- **设计评估与诚实自批报告**：https://manyiwant.github.io/chinaciv-experiment-001/report.html （Markdown 原文见 [`docs/EXPERIMENT_001_REPORT.md`](./docs/EXPERIMENT_001_REPORT.md)）

## 本地运行与测试

本仓库采用**零构建原生浏览器 ES Modules**（内含 MIT 授权的 `three@0.170.0`），无需打包即可直接静态部署：

```bash
# 1. 运行反事实机制验证测试（验证 A / B / C 底层机制真实分叉）
node --test tests/verify_counterfactuals.mjs

# 2. 本地静态预览
python3 -m http.server 4181

# 3. 真实浏览器 Playwright E2E 验证与录屏
node tests/e2e_playtest.cjs http://127.0.0.1:4181
```

## 开源与数据致谢

- 2026 海南真实地理基线提取自 CHINACIV（WorldPop 2020、WRI Global Power Plant Database、CLCD、SRTM / HydroSHEDS、Wikidata）。所有 2026 年之后的模拟均为虚构游戏实验模型，非现实预测。
- Three.js (`vendor/three.module.min.js`, `vendor/OrbitControls.js`) — MIT License.

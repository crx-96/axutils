// 覆盖率 ratchet 门禁：coverage-summary.json 的任一指标低于基线即退出非零（只升不降）。
// 基线文件 scripts/baselines/coverage-baseline.json 为 provisional，正式值待 CI 首采后更新。
// 用法：node ./scripts/check-coverage.mjs [--summary <coverage/coverage-summary.json>]
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const summaryPath = (() => {
  const index = process.argv.indexOf("--summary");
  if (index > 0 && index + 1 < process.argv.length) return resolve(process.argv[index + 1]);
  return join(packageRoot, "coverage", "coverage-summary.json");
})();
const baselinePath = join(packageRoot, "scripts", "baselines", "coverage-baseline.json");

const readJson = (path, label) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    console.error(`无法读取${label}：${path}`);
    console.error(String(error));
    process.exit(2);
  }
};

const baseline = readJson(baselinePath, "覆盖率基线");
const summary = readJson(summaryPath, "覆盖率报告");
const totals = summary.total;
if (totals === undefined) {
  console.error("coverage-summary.json 缺少 total 聚合，请先运行 pnpm test:coverage。");
  process.exit(2);
}

const violations = [];
for (const [metric, floor] of Object.entries(baseline.metrics)) {
  const actual = totals[metric]?.pct;
  if (typeof actual !== "number") {
    violations.push(`${metric} 在覆盖率报告中缺失`);
    continue;
  }
  if (actual < floor) {
    violations.push(`${metric}: ${actual}% 低于基线 ${floor}%`);
  }
}

if (baseline.provisional === true) {
  console.log("（当前为 provisional 基线；正式 ratchet 基线待 CI 首采后更新。）");
}
if (violations.length > 0) {
  console.error("覆盖率防退化门禁未通过：");
  for (const violation of violations) console.error(`  - ${violation}`);
  process.exit(1);
}
for (const metric of Object.keys(baseline.metrics)) {
  console.log(`  ${metric.padEnd(12)} ${totals[metric].pct}% >= ${baseline.metrics[metric]}%`);
}
console.log("覆盖率防退化门禁通过。");

// 统一口径的包体积基线：按入口可达集合测量 dist 产物（构建已 minify + external peer）加 gzip，
// 覆盖根入口、核心子路径、UMD 与 dist 总量；纯基础入口的依赖边界断言扫描其全部可达实现 chunk。
// 预算文件 scripts/baselines/size-budget.json 存在时校验 gzip 上限（只降不升）；
// 文件损坏或缺少 budgets 对象时退出 2，防止门禁静默失效；文件不存在时只打印基线不校验。
// 用法：node ./scripts/check-size.mjs [--json <out.json>]
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(packageRoot, "dist");
const manifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));

/** 递归统计目录字节数。 */
const directorySize = (path) => {
  let total = 0;
  for (const name of readdirSync(path)) {
    const entry = join(path, name);
    total += statSync(entry).isDirectory() ? directorySize(entry) : statSync(entry).size;
  }
  return total;
};

/** 沿相对导入递归收集入口可达的 dist 文件集合：顶层常是一行重导出 stub，实现位于哈希 chunk。 */
const collectReachable = (entryRelative) => {
  const reachable = new Set();
  const queue = [entryRelative.replaceAll("\\", "/")];
  while (queue.length > 0) {
    const current = queue.shift();
    if (reachable.has(current)) continue;
    reachable.add(current);
    const content = readFileSync(join(distDir, current), "utf8");
    // 覆盖静态与动态相对导入：from "./x.js"、import("../y.js")、export * from "./z.js"。
    for (const match of content.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'](\.\.?\/[^"']+)["']/gu)) {
      const resolved = relative(distDir, resolve(distDir, dirname(current), match[1]));
      queue.push(resolved.replaceAll("\\", "/"));
    }
  }
  return reachable;
};

/** 可达集合逐文件 gzip9 求和；stub 文件体积极小，真实体积来自其可达 chunk。 */
const measureEntry = (entryRelative) => {
  const files = collectReachable(entryRelative);
  let raw = 0;
  let gzip = 0;
  for (const file of files) {
    const content = readFileSync(join(distDir, file));
    raw += content.length;
    gzip += gzipSync(content, { level: 9 }).length;
  }
  return { files: [...files], gzip, raw };
};

// 纯基础入口不得引入对应领域的实现标记；扫描对象是其全部可达 chunk 而非顶层 stub。
const purityTargets = [
  "./check/type",
  "./check/reg",
  "./color/rgb",
  "./object/object",
  "./object/url",
];
const forbiddenMarkers = {
  axios: /AxiosHeaders|axiosInstance/u,
  "date-fns": /date-fns|formatZonedDate/u,
  node: /node:crypto|node:fs|node:path/u,
  "spark-md5": /spark-md5|SparkMD5/u,
  storage: /StorageUtils|getPhysicalKeys/u,
};

const results = {};
const reachableByEntry = new Map();
const measureAndRecord = (subpath) => {
  const entryRelative = manifest.exports[subpath].import.default.slice("./dist/".length);
  const measurement = measureEntry(entryRelative);
  reachableByEntry.set(subpath, measurement.files);
  results[subpath] = { gzip: measurement.gzip, raw: measurement.raw };
};

// 根入口单独测量，作为消费方最常用的体积参考点。
measureAndRecord(".");
for (const subpath of [
  "./check/reg",
  "./check/type",
  "./color/rgb",
  "./object/object",
  "./object/json",
  "./object/url",
  "./crypto/convert",
  "./crypto/md5",
  "./date",
  "./axios/http",
  "./rxjs/http",
  "./node",
]) {
  measureAndRecord(subpath);
}
// UMD 是自包含 bundle，无相对导入，直接单文件测量。
results["./umd"] = (() => {
  const content = readFileSync(join(distDir, manifest.unpkg.slice("./dist/".length)));
  return { gzip: gzipSync(content, { level: 9 }).length, raw: content.length };
})();
results["dist-total"] = { gzip: null, raw: directorySize(distDir) };

const violations = [];
for (const subpath of purityTargets) {
  const combined = reachableByEntry
    .get(subpath)
    .map((file) => readFileSync(join(distDir, file), "utf8"))
    .join("\n");
  for (const [domain, pattern] of Object.entries(forbiddenMarkers)) {
    if (pattern.test(combined)) violations.push(`${subpath} 引入了 ${domain} 实现标记`);
  }
}
if (violations.length > 0) {
  console.error("纯基础入口依赖边界被破坏：");
  for (const violation of violations) console.error(`  - ${violation}`);
  process.exit(1);
}

const pad = (value) => String(value).padStart(10);
console.log("check-size 基线（可达集合合计，raw / gzip9，字节）：");
for (const [name, size] of Object.entries(results)) {
  console.log(
    `  ${name.padEnd(20)} ${pad(size.raw)} ${size.gzip === null ? "(目录)" : pad(size.gzip)}`,
  );
}
const jsonIndex = process.argv.indexOf("--json");
if (jsonIndex > 0 && jsonIndex + 1 < process.argv.length) {
  writeFileSync(process.argv[jsonIndex + 1], JSON.stringify(results, null, 2), "utf8");
  console.log(`基线已写入 ${process.argv[jsonIndex + 1]}`);
}

// 体积预算门禁：预算文件存在但损坏或缺少 budgets 对象时报错退出 2，杜绝门禁静默失效。
const budgetPath = join(packageRoot, "scripts", "baselines", "size-budget.json");
let budgets;
if (existsSync(budgetPath)) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(budgetPath, "utf8"));
  } catch (error) {
    console.error(`体积预算文件无法解析：${budgetPath}`);
    console.error(String(error));
    process.exit(2);
  }
  if (
    typeof parsed?.budgets !== "object" ||
    parsed.budgets === null ||
    Array.isArray(parsed.budgets)
  ) {
    console.error(`体积预算文件缺少 budgets 对象：${budgetPath}`);
    process.exit(2);
  }
  budgets = parsed.budgets;
} else {
  console.log("（未找到 size-budget.json，体积预算门禁未启用。）");
}
if (budgets !== undefined) {
  const budgetViolations = [];
  for (const [entry, limit] of Object.entries(budgets)) {
    const actual = results[entry]?.gzip;
    if (typeof actual !== "number") {
      budgetViolations.push(`${entry} 未出现在测量结果中`);
      continue;
    }
    if (actual > limit) {
      budgetViolations.push(`${entry}: gzip ${actual}B 超出预算 ${limit}B`);
    }
  }
  if (budgetViolations.length > 0) {
    console.error("体积预算门禁未通过（上限只降不升）：");
    for (const violation of budgetViolations) console.error(`  - ${violation}`);
    process.exit(1);
  }
  console.log(`体积预算门禁通过（${Object.keys(budgets).length} 项预算，见 ${budgetPath}）。`);
}

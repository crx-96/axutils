// 按需手工性能基准（不纳入 CI 硬门禁）：覆盖 deepClone/deepCloneFast、jsonStringify、
// bytesToHex/decodeHex、mixRgbColor 与 date 冷导入。所有场景依赖已构建的 dist 产物。
// 用法：node ./scripts/bench.mjs [过滤器子串 ...]
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";

const dist = (sub) => new URL(`../dist/${sub}`, import.meta.url).href;

const rounds = 11;
const median = (samples) => [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)];
const bench = (name, fn) => {
  fn();
  const samples = [];
  for (let i = 0; i < rounds; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  return `${name}: median=${median(samples).toFixed(3)}ms min=${Math.min(...samples).toFixed(3)}ms`;
};

const filters = process.argv.slice(2);
const selected = (name) => filters.length === 0 || filters.some((filter) => name.includes(filter));

const { deepClone, deepCloneFast } = await import(dist("object/object.js"));
const { jsonStringify, jsonParse } = await import(dist("object/json.js"));
const { decodeHex, bytesToHex } = await import(dist("crypto/convert.js"));
const { mixRgbColor } = await import(dist("color/rgb.js"));

const batch = () => Array.from({ length: 1000 }, (_, i) => ({ a: i, b: `s-${i}` }));
const warmBatch = batch();
const nested = Array.from({ length: 500 }, (_, i) => ({
  id: i,
  meta: { id: i * 2, items: [{ id: i + 1 }] },
}));
const flatText = JSON.stringify(batch());
const hex64k = "0123456789abcdef".repeat((64 * 1024) / 16);
const bytes64k = new Uint8Array(64 * 1024).map((_, i) => i & 0xff);

if (selected("clone")) {
  console.log(
    bench("deepClone-cold-1000", () => {
      for (const item of batch()) deepClone(item);
    }),
  );
  console.log(
    bench("deepCloneFast-cold-1000", () => {
      for (const item of batch()) deepCloneFast(item);
    }),
  );
  console.log(
    bench("deepCloneFast-warm-1000", () => {
      for (const item of warmBatch) deepCloneFast(item);
    }),
  );
}
if (selected("json")) {
  console.log(
    bench("jsonStringify-nested-500-sort", () => jsonStringify(nested, { sortKeys: true })),
  );
  console.log(
    bench("jsonParse-nested-500-sort", () => jsonParse(JSON.stringify(nested), { sortKeys: true })),
  );
  console.log(bench("jsonParse-flat-1000-roundtrip", () => jsonParse(flatText)));
}
if (selected("crypto")) {
  console.log(bench("decodeHex-64KB", () => decodeHex(hex64k)));
  console.log(bench("bytesToHex-64KB", () => bytesToHex(bytes64k)));
}
if (selected("rgb")) {
  console.log(
    bench("mixRgbColor-100k", () => {
      for (let i = 0; i < 100000; i++) mixRgbColor("#FF0000", "#00FF00", i / 100000);
    }),
  );
}
if (selected("date-cold")) {
  // date 冷导入：每轮新进程冷加载 dist/date 入口，测量含 date peer 的完整链路。
  const runner = `const t0 = performance.now(); await import(${JSON.stringify(dist("date/index.js"))}); console.log((performance.now() - t0).toFixed(2));`;
  const samples = [];
  for (let i = 0; i < 9; i++) {
    const res = spawnSync(process.execPath, ["--input-type=module", "-e", runner], {
      encoding: "utf8",
    });
    if (res.status === 0) samples.push(Number(res.stdout.trim()));
  }
  if (samples.length > 0) {
    console.log(
      `date-cold-import: median=${median(samples).toFixed(2)}ms min=${Math.min(...samples).toFixed(2)}ms`,
    );
  }
}

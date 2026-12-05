import { readFileSync } from "node:fs";
import verify from "./smoke/assertions.cjs";

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const entries = await Promise.all(
  Object.keys(manifest.exports).map(async (key) => {
    const name = key === "." ? manifest.name : manifest.name + key.slice(1);
    return [name, await import(name)];
  }),
);
const modules = Object.fromEntries(entries);
verify(modules);
console.log("ESM 全入口与行为契约通过。");

import { spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../packages/", import.meta.url));
const runtime = process.env.AXUTILS_TEST_NODE || process.execPath;

/** 使用目标 Node 运行时异步执行指定包的产物冒烟脚本并收集输出。 */
function runScript(directory, script) {
  return new Promise((resolve, reject) => {
    const child = spawn(runtime, [join(directory, "scripts", script)], {
      cwd: directory,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", reject);
    child.once("close", (status) => {
      resolve({ status: status ?? 1, stderr, stdout });
    });
  });
}

const tasks = [];
for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const directory = join(root, entry.name);
  const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  if (manifest.private) continue;
  const scripts = ["smoke-esm.mjs", "smoke-cjs.cjs"];
  if (manifest.unpkg) scripts.push("smoke-umd.cjs");
  for (const script of scripts) {
    tasks.push({ directory, script });
  }
}

const results = await Promise.all(
  tasks.map(({ directory, script }) => runScript(directory, script)),
);
let exitCode = 0;
for (const { status, stderr, stdout } of results) {
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  if (status !== 0 && exitCode === 0) exitCode = status;
}
if (exitCode !== 0) process.exit(exitCode);

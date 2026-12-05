import { spawn } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const scripts = ["smoke-esm.mjs", "smoke-cjs.cjs", "smoke-umd.cjs"];

/** 异步执行单个产物冒烟脚本并收集其标准输出与错误输出。 */
function runSmoke(script) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(packageRoot, "scripts", script)], {
      cwd: packageRoot,
      env: process.env,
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
      resolve({ script, status: status ?? 1, stderr, stdout });
    });
  });
}

// 三个产物冒烟脚本完全只读且互不依赖，并发运行后按固定顺序回放输出。
const results = await Promise.all(scripts.map(runSmoke));
let failed = false;
for (const { status, stderr, stdout } of results) {
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  if (status !== 0) failed = true;
}
if (failed) process.exit(1);

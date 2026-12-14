import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire, isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";
import { startBrowserServer } from "./serve-browser.mjs";

const require = createRequire(import.meta.url);
const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const tsc = join(dirname(require.resolve("typescript/package.json")), "bin", "tsc");

/** 异步执行浏览器消费测试的 TypeScript 类型检查。 */
function runTypecheck() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsc, "-p", "test-browser/tsconfig.json", "--noEmit"], {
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
    child.once("close", (code) => {
      if (code !== 0) {
        reject(new Error(`浏览器测试类型检查失败：\n${stdout}${stderr}`));
        return;
      }
      resolve();
    });
  });
}

/** 打包浏览器消费页；包源码不能绕过 exports 进入本次浏览器验证。 */
async function buildConsumerBundle(temporaryRoot) {
  await build({
    build: {
      emptyOutDir: true,
      lib: {
        entry: join(packageRoot, "test-browser/entry.ts"),
        fileName: () => "consumer.js",
        formats: ["es"],
      },
      minify: false,
      outDir: join(temporaryRoot, "bundle"),
      target: "es2020",
    },
    configFile: false,
    logLevel: "warn",
    plugins: [
      {
        generateBundle(_options, bundle) {
          for (const file of Object.values(bundle)) {
            if (file.type === "chunk" && (file.imports.length || file.dynamicImports.length)) {
              throw new Error(`浏览器测试消费产物仍有未打包依赖：${file.fileName}`);
            }
          }
        },
        name: "reject-browser-node-imports",
        resolveId(source) {
          if (isBuiltin(source)) {
            throw new Error(`浏览器消费引入了 Node 内置模块：${source}`);
          }
        },
      },
    ],
    root: packageRoot,
  });
}

/** 通过 Playwright CLI 执行浏览器测试，返回退出码。 */
async function runPlaywrightTests(temporaryRoot, serverUrl, args) {
  const cliPath = fileURLToPath(import.meta.resolve("@playwright/test/cli"));
  const child = spawn(
    process.execPath,
    [cliPath, "test", "--config", join(packageRoot, "playwright.config.ts"), ...args],
    {
      cwd: packageRoot,
      env: {
        ...process.env,
        AXUTILS_BROWSER_OUTPUT_DIR: join(temporaryRoot, "results"),
        AXUTILS_BROWSER_URL: serverUrl,
      },
      stdio: "inherit",
      windowsHide: true,
    },
  );
  const interrupt = () => child.kill("SIGTERM");
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    return await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => resolve(code ?? 1));
    });
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}

/**
 * 浏览器消费验证主流程。
 *
 * 并行的类型检查与打包全部结束后才抛出首个失败原因，保证 finally 清理时
 * 不再存在仍在向临时目录写入的任务；deps 仅供故障注入测试覆盖默认实现。
 */
export async function runBrowserTest(deps = {}) {
  const {
    typecheck = runTypecheck,
    buildBundle = buildConsumerBundle,
    startServer = startBrowserServer,
    runTests = runPlaywrightTests,
    keepArtifacts = process.env.AXUTILS_KEEP_BROWSER_ARTIFACTS === "1",
    removeDir = rm,
    makeTempRoot = () => mkdtemp(join(tmpdir(), "axutils-browser-")),
  } = deps;
  const temporaryRoot = await makeTempRoot();
  let server;
  try {
    // 并行完成浏览器消费类型检查与消费页打包；等待全部结束后才抛出首个失败并清理。
    const settled = await Promise.allSettled([typecheck(), buildBundle(temporaryRoot)]);
    const failed = settled.find((item) => item.status === "rejected");
    if (failed) throw failed.reason;
    server = await startServer(
      join(temporaryRoot, "bundle/consumer.js"),
      join(packageRoot, "dist/index.umd.cjs"),
    );
    return await runTests(temporaryRoot, server.url, process.argv.slice(2));
  } finally {
    try {
      await server?.close();
    } finally {
      if (keepArtifacts) {
        console.log(`保留浏览器测试产物：${temporaryRoot}；调试完成后请删除该目录。`);
      } else {
        await removeDir(temporaryRoot, { force: true, recursive: true });
      }
    }
  }
}

if (
  import.meta.main ??
  (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
) {
  process.exitCode = await runBrowserTest();
}

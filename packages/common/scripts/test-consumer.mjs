import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { cp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBrowserConsumer } from "./consumer/browser-bundle.mjs";
import { consumerTypes } from "./consumer/types.mjs";

const require = createRequire(import.meta.url);
const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const manifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
const peers = JSON.parse(readFileSync(new URL("./consumer/peers.json", import.meta.url), "utf8"));
assert.deepEqual(Object.keys(peers).sort(), Object.keys(manifest.exports).sort());
assert.deepEqual(
  [...new Set(Object.values(peers).flat())].sort(),
  Object.keys(manifest.peerDependencies).sort(),
);
const temporary = mkdtempSync(join(tmpdir(), "axutils-consumer-"));
const expectedParent = resolve(tmpdir());
assert.equal(dirname(temporary), expectedParent);
assert.ok(temporary.startsWith(join(expectedParent, "axutils-consumer-")));
const tsc = join(dirname(require.resolve("typescript/package.json")), "bin", "tsc");
const runtime = process.env.AXUTILS_TEST_NODE || process.execPath;
const rxjsContextExample = readFileSync(
  new URL("../../../docs/examples/common/rxjs-context.ts", import.meta.url),
  "utf8",
);
const mixedRuntimeSource = new URL("./consumer/mixed-runtime.mjs", import.meta.url);
const node18TypesDir = dirname(require.resolve("node18-types/package.json"));
const linkType = process.platform === "win32" ? "junction" : "dir";
// 控制并发子进程总数，兼顾多核吞吐与低核 CI 环境的稳定性。
const concurrency = Math.min(Math.max(availableParallelism(), 4), 12);
// runtime-only 跳过开发态类型检查与浏览器打包，专供 CI 的目标 Node 18 车道复用已验证产物。
const runtimeOnly = process.argv.includes("--runtime-only");
// 全量模式把 tarball 解包目录与根入口浏览器 bundle 输出到该目录；runtime-only 优先复用，缺失时回退本地构建。
const cacheDir = process.env.AXUTILS_CONSUMER_CACHE_DIR || "";

/** 创建受控并发调度器，限制同时运行的子进程或构建任务数。 */
function createLimiter(limit) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= limit || queue.length === 0) return;
    active++;
    const { fn, reject, resolve: done } = queue.shift();
    Promise.resolve()
      .then(fn)
      .then(done, reject)
      .finally(() => {
        active--;
        next();
      });
  };
  return (fn) =>
    new Promise((done, reject) => {
      queue.push({ fn, reject, resolve: done });
      next();
    });
}

/** 异步执行外部子进程并在失败时附带完整标准输出与错误输出。 */
function runAsync(command, args, cwd, env = process.env) {
  return new Promise((done, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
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
      if (status !== 0) {
        reject(new Error(`${command} ${args.join(" ")}\n${stdout}\n${stderr}`));
        return;
      }
      done(stdout);
    });
  });
}

const limit = createLimiter(concurrency);
const runLimited = (command, args, cwd, env) => limit(() => runAsync(command, args, cwd, env));

/** 准备单组 fixture：挂载最小 peer、写入运行时脚本、声明与 tsconfig；不启动任何检查子进程。 */
async function prepareGroup({ dependencies, index, packed, subpaths }) {
  const fixture = join(temporary, `consumer-${index}`);
  const modules = join(fixture, "node_modules");
  await mkdir(join(modules, "@axutils"), { recursive: true });
  await Promise.all([
    cp(packed, join(modules, "@axutils", "common"), { recursive: true }),
    writeFile(join(fixture, "package.json"), '{"private":true,"type":"module"}\n'),
    cp(mixedRuntimeSource, join(fixture, "mixed.mjs")),
    ...dependencies.map(async (peer) => {
      // 只挂载这一组允许的 peer；其传递依赖由已锁定的安装树提供，不访问网络。
      const target = realpathSync(join(packageRoot, "node_modules", peer));
      const link = join(modules, peer);
      await mkdir(dirname(link), { recursive: true });
      await symlink(target, link, linkType);
    }),
  ]);

  const names = subpaths.map((key) => (key === "." ? manifest.name : manifest.name + key.slice(1)));
  const load = `const names = ${JSON.stringify(names)};\n`;
  const typeFiles = ["types.mts", "types.cts"];
  const browserTypes = [];
  const fileWrites = [
    writeFile(
      join(fixture, "runtime.mjs"),
      load +
        "for (const name of names) { const api = await import(name); if (!Object.keys(api).length) throw new Error(name); }\n",
    ),
    writeFile(
      join(fixture, "runtime.cjs"),
      load +
        "for (const name of names) { const api = require(name); if (!Object.keys(api).length) throw new Error(name); }\n",
    ),
  ];

  for (const format of ["mts", "cts"]) {
    fileWrites.push(
      writeFile(join(fixture, `types.${format}`), consumerTypes(manifest, subpaths, format)),
    );
    // 与文档共用原始示例，在真实 tarball 的 ESM/CJS 声明下检查直接消费，无源码别名。
    if (subpaths.includes("./rxjs/http")) {
      const example = `rxjs-context-example.${format}`;
      fileWrites.push(writeFile(join(fixture, example), rxjsContextExample));
      typeFiles.push(example);
    }
  }
  if (dependencies.includes("axios")) {
    // 两种 Axios 声明继续接受真实的浏览器 Fetch API，不能把宿主类型一律替换成 never。
    for (const format of ["mts", "cts"]) {
      const filename = `web-fetch.${format}`;
      fileWrites.push(
        writeFile(
          join(fixture, filename),
          [
            'type Env = NonNullable<import("axios").AxiosRequestConfig["env"]>;',
            "const env: Env = { Request, fetch };",
            'const buildRequest = (init: RequestInit): Request => new env.Request!(new Request("/"), init);',
            "const buildResponse = (body: Blob | FormData, init: ResponseInit): Response => new env.Response!(body, init);",
            "void [buildRequest, buildResponse];",
          ].join("\n"),
        ),
      );
      browserTypes.push(filename);
    }
  }
  fileWrites.push(
    writeFile(
      join(fixture, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          lib: ["ES2020", "DOM"],
          module: "NodeNext",
          moduleResolution: "NodeNext",
          noEmit: true,
          skipLibCheck: false,
          strict: true,
          target: "ES2020",
          types: [],
        },
        files: [...typeFiles, ...browserTypes],
      }),
    ),
  );
  await Promise.all(fileWrites);

  // NODE_PATH 不能给 CJS 偷渡 peer；ESM 本身不使用 NODE_PATH。
  const env = { ...process.env, NODE_PATH: "" };
  return { dependencies, env, fixture, index, subpaths, typeFiles };
}

/** 在就绪 fixture 上启动全部检查；runtime-only 跳过开发态类型检查，浏览器分块可复用已构建产物。 */
async function runGroupChecks({
  dependencies,
  subpaths,
  fixture,
  env,
  typeFiles,
  runtimeOnly,
  cachedBundle,
}) {
  const names = subpaths.map((key) => (key === "." ? manifest.name : manifest.name + key.slice(1)));
  // 较慢的混合加载与 ESM 入口先入队，降低并发尾延迟。
  const checks = [
    runLimited(runtime, ["mixed.mjs", "esm", ...names], fixture, env),
    runLimited(runtime, ["mixed.mjs", "cjs", ...names], fixture, env),
    runLimited(runtime, [join(fixture, "runtime.mjs")], fixture, env),
    runLimited(runtime, [join(fixture, "runtime.cjs")], fixture, env),
  ];
  if (!runtimeOnly) {
    // 保持默认类型检查先于挂载 @types/node，避免影响 DOM 声明检查隔离性。
    checks.push(
      (async () => {
        await runLimited(
          process.execPath,
          [tsc, "-p", join(fixture, "tsconfig.json")],
          fixture,
          env,
        );
        if (!dependencies.includes("axios")) return;
        // 用真正的 Node 18 声明替代开发机的 Node 26 类型，严格禁止 DOM 混入。
        const typeRoot = join(fixture, "node_modules", "@types");
        await mkdir(typeRoot);
        await Promise.all([
          symlink(node18TypesDir, join(typeRoot, "node"), linkType),
          writeFile(
            join(fixture, "node-only.ts"),
            "// @ts-expect-error Node 18 未声明浏览器文档\nvoid document;\n// @ts-expect-error Node 18 未声明浏览器窗口\nvoid window;\n",
          ),
          writeFile(
            join(fixture, "node18.json"),
            JSON.stringify({
              compilerOptions: {
                lib: ["ES2020"],
                types: ["node"],
              },
              extends: "./tsconfig.json",
              files: [...typeFiles, "node-only.ts"],
            }),
          ),
        ]);
        await runLimited(process.execPath, [tsc, "-p", join(fixture, "node18.json")], fixture, env);
      })(),
    );
  }

  if (subpaths.includes(".")) {
    checks.push(
      (async () => {
        if (cachedBundle) {
          // runtime-only 复用开发车道构建的浏览器 bundle，跳过 vite build 仅验证目标 Node 下的分块执行。
          await cp(cachedBundle, join(fixture, "bundle"), { recursive: true });
        } else {
          await limit(() => buildBrowserConsumer(fixture));
        }
        await runLimited(
          runtime,
          [
            "--input-type=module",
            "-e",
            'import {color,lazy} from "./bundle/main.mjs"; if (color !== "#808080" || !await lazy()) throw Error("浏览器 ESM 分块消费失败");',
          ],
          fixture,
          env,
        );
      })(),
    );
  }

  const settled = await Promise.allSettled(checks);
  const failed = settled.find((item) => item.status === "rejected");
  if (failed) throw failed.reason;
  return `打包消费通过：${subpaths.join("、")}；peer：${dependencies.join(", ") || "无"}`;
}

try {
  // 临时目录位于 workspace 外，防止缺失 peer 被祖先 node_modules 偶然补齐。
  const cachePackage = cacheDir ? join(cacheDir, "package") : "";
  // 仅 runtime-only 复用开发车道输出的解包产物；全量模式必须重新打包验证当前产物，
  // 缓存缺失时回退本地打包，保证单独执行仍然可用。
  const packed =
    runtimeOnly && cacheDir && existsSync(join(cachePackage, "package.json"))
      ? cachePackage
      : await (async () => {
          // 打包步骤需要 pnpm 提供自身路径；runtime-only 命中缓存时不执行本分支。
          const executable = process.env.npm_execpath;
          if (!executable) throw new Error("请通过 pnpm test:consumer 执行打包消费验证");
          if (runtimeOnly) console.log("runtime-only：缓存缺失，回退本地打包与构建");
          const archive = join(temporary, "common.tgz");
          const useNode = /\.[cm]?js$/u.test(executable);
          await runAsync(
            useNode ? process.execPath : executable,
            [...(useNode ? [executable] : []), "pack", "--out", archive],
            packageRoot,
            { ...process.env, npm_config_cache: join(temporary, "npm-cache") },
          );
          // 使用相对路径，避免 GNU tar 将 Windows 盘符解析为远程主机。
          await runAsync("tar", ["-xf", "common.tgz"], temporary);
          return join(temporary, "package");
        })();
  const [noticesRaw, umd, sourcemapRaw, licenseText] = await Promise.all([
    readFile(join(packed, "dist/THIRD-PARTY-LICENSES.json"), "utf8"),
    readFile(join(packed, manifest.unpkg), "utf8"),
    readFile(join(packed, `${manifest.unpkg}.map`), "utf8"),
    readFile(join(packed, "dist/LICENSE"), "utf8"),
  ]);
  const notices = JSON.parse(noticesRaw);
  const sources = JSON.parse(sourcemapRaw).sources;
  // sourcemap 独立于许可生成器，也能查出 tslib 这样的传递依赖被漏收。
  const bundled = sources.flatMap((path) => {
    const parts = path.split("/node_modules/");
    return parts.length === 1 ? [] : [parts.at(-1).match(/^(?:@[^/]+\/)?[^/]+/u)[0]];
  });
  assert.ok(bundled.length);
  assert.deepEqual([...new Set(bundled)].sort(), notices.map(({ name }) => name).sort());
  assert.ok(umd.includes(licenseText.trim()));
  for (const { name, version, text } of notices) {
    assert.ok(
      text.trim() &&
        umd.includes(`${name}@${version}`) &&
        umd.includes(text.replaceAll("*/", "* /")),
      name,
    );
  }
  const groups = new Map();
  for (const [subpath, dependencies] of Object.entries(peers)) {
    const key = dependencies.join(",");
    if (!groups.has(key)) groups.set(key, { dependencies, subpaths: [] });
    groups.get(key).subpaths.push(subpath);
  }
  const groupList = [...groups.values()].map((group, index) => ({ ...group, index }));
  // 按预估运行时重量优先调度（LPT），让最慢的 date-fns/rxjs 组尽早占用并发槽。
  const weight = ({ dependencies }) =>
    (dependencies.includes("date-fns") ? 100 : 0) +
    (dependencies.includes("rxjs") ? 50 : 0) +
    (dependencies.includes("axios") ? 20 : 0) +
    dependencies.length;
  const scheduled = [...groupList].sort((a, b) => weight(b) - weight(a));
  const outputByIndex = new Array(groupList.length);
  const timings = groupList.map((group) => ({
    checksMs: 0,
    label: group.subpaths.join("/"),
    prepareMs: 0,
  }));
  // 仅 runtime-only 复用浏览器 bundle；全量模式必须重新构建以执行构建期断言。
  const cachedBundle =
    runtimeOnly && cacheDir && existsSync(join(cacheDir, "bundle", "main.mjs"))
      ? join(cacheDir, "bundle")
      : "";
  if (runtimeOnly && !cachedBundle)
    console.log("runtime-only：浏览器 bundle 缓存缺失，回退本地构建");
  let rootFixture = "";
  // 并行准备 fixture，就绪即提交检查（保持原调度的 IO 并行收益）。
  // 实测记录：串行 prepare 流水线（严格权重入队）反而恶化约 54%（中位 4584ms→7077ms），
  // 依 T22 验收标准回退；权重排序仅保留为计时报告的对照信息。
  const launched = scheduled.map(async (group) => {
    const preparedAt = performance.now();
    const context = await prepareGroup({ ...group, packed });
    timings[group.index].prepareMs = Math.round(performance.now() - preparedAt);
    const checksAt = performance.now();
    const cachedBundleForGroup = group.subpaths.includes(".") ? cachedBundle : "";
    const line = await runGroupChecks({
      ...context,
      cachedBundle: cachedBundleForGroup,
      runtimeOnly,
    });
    timings[group.index].checksMs = Math.round(performance.now() - checksAt);
    outputByIndex[group.index] = line;
    // 记录根入口组的 fixture，供全量模式输出浏览器 bundle 缓存。
    if (group.subpaths.includes(".")) rootFixture = context.fixture;
  });
  // 等待所有并发组子进程退出后再释放临时目录，避免 Windows 下句柄占用导致清理失败。
  const results = await Promise.allSettled(launched);
  for (const line of outputByIndex) {
    if (line) console.log(line);
  }
  for (const timing of timings) {
    console.log(
      `调度耗时 ${timing.label}: prepare=${timing.prepareMs}ms checks=${timing.checksMs}ms`,
    );
  }
  const failed = results.find((item) => item.status === "rejected");
  if (failed) throw failed.reason;
  // 全部检查通过后才输出缓存：失败的运行不得污染供 CI 复用的产物。
  if (cacheDir && !runtimeOnly) {
    if (existsSync(packed)) {
      await rm(cachePackage, { force: true, recursive: true });
      await cp(packed, cachePackage, { recursive: true });
    }
    if (rootFixture && existsSync(join(rootFixture, "bundle"))) {
      // 全量模式输出根入口浏览器 bundle，供 runtime-only 车道复用分块执行。
      await rm(join(cacheDir, "bundle"), { force: true, recursive: true });
      await cp(join(rootFixture, "bundle"), join(cacheDir, "bundle"), { recursive: true });
    }
  }
} finally {
  rmSync(temporary, { force: true, maxRetries: 3, recursive: true });
}

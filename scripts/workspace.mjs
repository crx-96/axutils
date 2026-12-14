import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const required = ["build", "typecheck", "test", "test:dist", "test:consumer", "publint"];

/** 识别 exports 的嵌套 browser 条件，包括子路径和条件数组中的分支。 */
function hasBrowserExport(target) {
  if (target === null || typeof target !== "object") return false;
  return Object.hasOwn(target, "browser") || Object.values(target).some(hasBrowserExport);
}

/** 仅调度可发布包；缺少脚本直接失败，避免新包未被验证却显示全仓通过。 */
function packages() {
  return readdirSync(join(root, "packages"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const directory = join(root, "packages", entry.name);
      const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
      return { directory, manifest };
    })
    .filter(({ manifest }) => !manifest.private)
    .map(({ directory, manifest }) => {
      if (!/^@axutils\/[a-z0-9-]+$/u.test(manifest.name)) throw new Error("无效的发布包名");
      // CDN、browser 字段和浏览器测试目录均独立于脚本；删除脚本不会让包退出验证。
      const browser =
        manifest.unpkg ||
        manifest.jsdelivr ||
        manifest.browser ||
        hasBrowserExport(manifest.exports) ||
        existsSync(join(directory, "test-browser"));
      for (const name of browser ? [...required, "test:browser"] : required) {
        if (!manifest.scripts?.[name]?.trim()) throw new Error(`${manifest.name} 缺少 ${name}`);
      }
      return manifest;
    });
}

/** 解析 pnpm 调用方式；独立运行（如 node --test）时回退 PATH 中的 pnpm。 */
function pnpmCommand(args) {
  const executable = process.env.npm_execpath;
  if (!executable) {
    return { args, command: "pnpm", useShell: process.platform === "win32" };
  }
  const useNode = /\.[cm]?js$/u.test(executable);
  return useNode
    ? { args: [executable, ...args], command: process.execPath, useShell: false }
    : { args, command: executable, useShell: false };
}

function run(args) {
  const { command, args: finalArgs, useShell } = pnpmCommand(args);
  const result = spawnSync(command, finalArgs, { cwd: root, shell: useShell, stdio: "inherit" });
  if (result.error) {
    if (!process.env.npm_execpath) {
      throw new Error("请通过 pnpm run 调用 workspace 检查，或安装 pnpm 后独立运行");
    }
    throw result.error;
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** 异步执行一条 pnpm 任务并缓冲输出，供并发阶段完成后按提交顺序有序打印。 */
function runTask(label, args) {
  const { command, args: finalArgs, useShell } = pnpmCommand(args);
  return new Promise((done) => {
    const child = spawn(command, finalArgs, {
      cwd: root,
      env: process.env,
      shell: useShell,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.once("error", (error) => done({ label, output: `${error}\n${output}`, status: 1 }));
    child.once("close", (status) => done({ label, output, status: status ?? 1 }));
  });
}

/** 有界并发执行任务列表；结果按提交顺序返回，任一失败不提前取消其余任务。 */
async function runBounded(tasks, limit) {
  const results = new Array(tasks.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (next < tasks.length) {
      const current = next++;
      results[current] = await runTask(tasks[current].label, tasks[current].args);
    }
  });
  await Promise.all(workers);
  return results;
}

const manifests = packages();
if (manifests.length === 0) throw new Error("workspace 中没有可发布包");
const phaseArgs = (phase, targets = manifests) => [
  "-r",
  ...targets.flatMap((manifest) => ["--filter", manifest.name]),
  "run",
  phase,
];
function runPhase(phase, targets = manifests) {
  if (targets.length === 0) return;
  // 由 pnpm 按包依赖拓扑排序；文件夹的字母顺序不能决定多包构建次序。
  run(phaseArgs(phase, targets));
}

/**
 * opt-in 的快速检查：Stage 1 源码级检查与构建有界并发，Stage 2 在 build 完成后并发执行
 * 只读 dist 的检查（红线 §6.6：typecheck/test 不与 build 同起跑），打包类检查串行防缓存争用。
 * 任务输出缓冲到完成时按提交顺序打印，失败等并发批次收尾后干净退出。
 */
async function runCheckFast() {
  const report = (result) => {
    console.log(`\n[check:fast] ${result.label} 退出码 ${result.status}`);
    if (result.output.trim()) process.stdout.write(result.output);
    return result.status === 0;
  };
  const fail = (stage) => {
    throw new Error(`check:fast ${stage} 存在失败任务`);
  };

  // Stage 1：lint 与 test:tooling 只读源码，build 按包拓扑生成产物，三者互不依赖。
  const stage1 = [
    { args: ["run", "lint"], label: "lint" },
    { args: ["run", "test:tooling"], label: "test:tooling" },
    { args: phaseArgs("build"), label: "build" },
  ];
  const results1 = await runBounded(stage1, stage1.length);
  if (!results1.map(report).every(Boolean)) fail("Stage 1");

  // Stage 2：产物就绪后并发执行只读 dist 的检查；browser 仅对声明该脚本的包。
  const browserTargets = manifests.filter((manifest) => manifest.scripts["test:browser"]);
  const stage2 = [
    { args: phaseArgs("typecheck"), label: "typecheck" },
    { args: phaseArgs("test"), label: "test" },
    { args: phaseArgs("test:dist"), label: "test:dist" },
    ...(browserTargets.length > 0
      ? [{ args: phaseArgs("test:browser", browserTargets), label: "test:browser" }]
      : []),
  ];
  const results2 = await runBounded(stage2, stage2.length);
  if (!results2.map(report).every(Boolean)) fail("Stage 2");

  // Stage 3：publint 与 test:consumer 均会执行打包，串行避免缓存目录争用。
  for (const task of [
    { args: phaseArgs("test:consumer"), label: "test:consumer" },
    { args: phaseArgs("publint"), label: "publint" },
  ]) {
    const result = await runTask(task.label, task.args);
    if (!report(result)) fail("Stage 3");
  }
}

const action = process.argv[2];
if (action === "check:fast") {
  try {
    await runCheckFast();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (action === "check") {
  run(["run", "lint"]);
  run(["run", "test:tooling"]);
  // 先完成上游构建产物与声明生成，再执行各包类型检查与单元测试，避免干净工作树下跨包引用失配。
  for (const phase of ["build", "typecheck", "test", "test:dist", "test:consumer", "publint"]) {
    runPhase(phase);
  }
  runPhase(
    "test:browser",
    manifests.filter((manifest) => manifest.scripts["test:browser"]),
  );
} else {
  if (!["test:dist", "test:consumer", "publint", "test:browser"].includes(action)) {
    throw new Error(`未知检查阶段：${action}`);
  }
  runPhase(
    action,
    action === "test:browser"
      ? manifests.filter((manifest) => manifest.scripts[action])
      : manifests,
  );
}

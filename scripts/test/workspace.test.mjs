import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

/** 异步调用临时工作区中的 workspace 调度脚本，避免同步阻塞同进程并发测试。 */
function runWorkspace(directory, phase) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(directory, "scripts/workspace.mjs"), phase], {
      cwd: directory,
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
      resolve({ status, stderr, stdout });
    });
  });
}

describe("workspace 调度", { concurrency: true }, () => {
  test("workspace 按依赖顺序验证多包，并拒绝缺少检查脚本的发布包", async () => {
    const directory = mkdtempSync(join(tmpdir(), "axutils-workspace-"));
    try {
      mkdirSync(join(directory, "scripts"));
      copyFileSync(
        new URL("../workspace.mjs", import.meta.url),
        join(directory, "scripts/workspace.mjs"),
      );
      writeFileSync(join(directory, "package.json"), '{"private":true}');
      writeFileSync(join(directory, "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\n');
      writeFileSync(
        join(directory, "record.cjs"),
        'require("node:fs").appendFileSync("../../order.txt", process.argv[2] + "\\n");',
      );
      const manifests = [];
      for (const name of ["a-consumer", "b-dependency"]) {
        const path = join(directory, "packages", name);
        mkdirSync(path, { recursive: true });
        const scripts = Object.fromEntries(
          ["build", "typecheck", "test", "test:dist", "test:consumer", "publint"].map((phase) => [
            phase,
            `node ../../record.cjs ${name}`,
          ]),
        );
        const manifest = {
          name: `@axutils/${name}`,
          scripts,
          version: "1.0.0",
          ...(name === "a-consumer"
            ? { dependencies: { "@axutils/b-dependency": "workspace:*" } }
            : {}),
        };
        manifests.push({ manifest, path });
        writeFileSync(join(path, "package.json"), JSON.stringify(manifest));
      }
      const run = (phase = "test:dist") => runWorkspace(directory, phase);
      const result = await run();
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
      assert.equal(
        readFileSync(join(directory, "order.txt"), "utf8"),
        "b-dependency\na-consumer\n",
      );
      const { path, manifest } = manifests[1];
      for (const field of ["unpkg", "browser", "jsdelivr"]) {
        manifest[field] = "./dist/browser.js";
        writeFileSync(join(path, "package.json"), JSON.stringify(manifest));
        const missingBrowser = await run("test:browser");
        assert.notEqual(missingBrowser.status, 0);
        assert.match(missingBrowser.stderr, /缺少 test:browser/u);
        delete manifest[field];
      }
      manifest.exports = { ".": { import: { browser: "./browser.mjs" } } };
      writeFileSync(join(path, "package.json"), JSON.stringify(manifest));
      assert.match((await run("test:browser")).stderr, /缺少 test:browser/u);
      delete manifest.exports;
      mkdirSync(join(path, "test-browser"));
      writeFileSync(join(path, "package.json"), JSON.stringify(manifest));
      assert.match((await run("check")).stderr, /缺少 test:browser/u);
      manifest.scripts["test:browser"] = manifest.scripts.test;
      writeFileSync(join(path, "package.json"), JSON.stringify(manifest));
      assert.equal((await run("test:browser")).status, 0);
      assert.equal(
        readFileSync(join(directory, "order.txt"), "utf8"),
        "b-dependency\na-consumer\nb-dependency\n",
      );
      delete manifest.scripts["test:consumer"];
      writeFileSync(join(path, "package.json"), JSON.stringify(manifest));
      const missing = await run();
      assert.notEqual(missing.status, 0);
      assert.match(missing.stderr, /缺少 test:consumer/u);
    } finally {
      rmSync(directory, { force: true, maxRetries: 3, recursive: true });
    }
  });

  test("workspace check 先执行 build，再执行 typecheck、test 与后续产物检查", async () => {
    const directory = mkdtempSync(join(tmpdir(), "axutils-workspace-check-"));
    try {
      mkdirSync(join(directory, "scripts"));
      copyFileSync(
        new URL("../workspace.mjs", import.meta.url),
        join(directory, "scripts/workspace.mjs"),
      );
      writeFileSync(
        join(directory, "package.json"),
        JSON.stringify({
          private: true,
          scripts: {
            lint: "node record.cjs root:lint",
            "test:tooling": "node record.cjs root:test:tooling",
          },
        }),
      );
      writeFileSync(join(directory, "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\n');
      writeFileSync(
        join(directory, "record.cjs"),
        'const fs = require("node:fs"); const path = require("node:path"); fs.appendFileSync(path.join(__dirname, "order.txt"), process.argv[2] + "\\n");',
      );
      for (const name of ["a-consumer", "b-dependency"]) {
        const pkgPath = join(directory, "packages", name);
        mkdirSync(pkgPath, { recursive: true });
        const phases = ["build", "typecheck", "test", "test:dist", "test:consumer", "publint"];
        if (name === "b-dependency") phases.push("test:browser");
        const scripts = Object.fromEntries(
          phases.map((phase) => [phase, `node ../../record.cjs ${phase}:${name}`]),
        );
        const manifest = {
          name: `@axutils/${name}`,
          scripts,
          version: "1.0.0",
          ...(name === "a-consumer"
            ? { dependencies: { "@axutils/b-dependency": "workspace:*" } }
            : {}),
        };
        writeFileSync(join(pkgPath, "package.json"), JSON.stringify(manifest));
      }
      const result = await runWorkspace(directory, "check");
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
      const order = readFileSync(join(directory, "order.txt"), "utf8").trim().split("\n");
      assert.deepEqual(order, [
        "root:lint",
        "root:test:tooling",
        "build:b-dependency",
        "build:a-consumer",
        "typecheck:b-dependency",
        "typecheck:a-consumer",
        "test:b-dependency",
        "test:a-consumer",
        "test:dist:b-dependency",
        "test:dist:a-consumer",
        "test:consumer:b-dependency",
        "test:consumer:a-consumer",
        "publint:b-dependency",
        "publint:a-consumer",
        "test:browser:b-dependency",
      ]);
    } finally {
      rmSync(directory, { force: true, maxRetries: 3, recursive: true });
    }
  });

  test("check:fast 按 Stage 拓扑并发：typecheck/test 不与 build 同起跑，打包检查串行", async () => {
    const directory = mkdtempSync(join(tmpdir(), "axutils-workspace-fast-"));
    try {
      mkdirSync(join(directory, "scripts"));
      copyFileSync(
        new URL("../workspace.mjs", import.meta.url),
        join(directory, "scripts/workspace.mjs"),
      );
      writeFileSync(
        join(directory, "package.json"),
        JSON.stringify({
          private: true,
          scripts: {
            lint: "node record.cjs lint --barrier test:tooling",
            "test:tooling": "node record.cjs test:tooling --barrier lint",
          },
        }),
      );
      writeFileSync(join(directory, "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\n');
      // start 立即落盘、end 延迟落盘，形成可断言重叠的执行窗口。
      writeFileSync(
        join(directory, "record.cjs"),
        [
          'const fs = require("node:fs");',
          'const path = require("node:path");',
          "const tag = process.argv[2];",
          'const barrierIndex = process.argv.indexOf("--barrier");',
          'const waitFors = barrierIndex >= 0 ? process.argv[barrierIndex + 1].split(",") : [];',
          "const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);",
          'fs.appendFileSync(path.join(__dirname, "order.txt"), "start|" + tag + "|" + Date.now() + "\\n");',
          'fs.writeFileSync(path.join(__dirname, tag.replace(/:/g, "-") + ".started"), "");',
          "for (const other of waitFors) {",
          '  const otherStarted = path.join(__dirname, other.replace(/:/g, "-") + ".started");',
          "  const deadline = Date.now() + 5000;",
          "  while (!fs.existsSync(otherStarted) && Date.now() < deadline) sleep(20);",
          "}",
          'fs.appendFileSync(path.join(__dirname, "order.txt"), "end|" + tag + "|" + Date.now() + "\\n");',
        ].join("\n"),
      );
      for (const name of ["a-consumer", "b-dependency"]) {
        const pkgPath = join(directory, "packages", name);
        mkdirSync(pkgPath, { recursive: true });
        const phases = ["build", "typecheck", "test", "test:dist", "test:consumer", "publint"];
        if (name === "b-dependency") phases.push("test:browser");
        const scripts = Object.fromEntries(
          phases.map((phase) => [phase, `node ../../record.cjs ${phase}:${name}`]),
        );
        const manifest = {
          name: `@axutils/${name}`,
          scripts,
          version: "1.0.0",
          ...(name === "a-consumer"
            ? { dependencies: { "@axutils/b-dependency": "workspace:*" } }
            : {}),
        };
        writeFileSync(join(pkgPath, "package.json"), JSON.stringify(manifest));
      }
      const result = await runWorkspace(directory, "check:fast");
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

      const events = readFileSync(join(directory, "order.txt"), "utf8")
        .trim()
        .split("\n")
        .map((line) => {
          const [kind, tag, ts] = line.split("|");
          return { kind, tag, ts: Number(ts) };
        });
      const startOf = (tag) => events.find((e) => e.kind === "start" && e.tag === tag).ts;
      const endOf = (tag) => events.find((e) => e.kind === "end" && e.tag === tag).ts;
      const stage1End = Math.max(
        endOf("lint"),
        endOf("test:tooling"),
        ...events.filter((e) => e.kind === "end" && e.tag.startsWith("build:")).map((e) => e.ts),
      );
      // Stage 2 的 test: 前缀排除 Stage 1 的 test:tooling 与 Stage 3 的 test:consumer。
      const stage2Starts = events
        .filter((e) => e.kind === "start")
        .filter(
          (e) =>
            /^(typecheck|test:dist|test:browser):/.test(e.tag) ||
            (/^test:/.test(e.tag) &&
              !e.tag.startsWith("test:consumer") &&
              !e.tag.startsWith("test:tooling")),
        )
        .map((e) => e.ts);
      const stage2End = Math.max(
        ...events
          .filter((e) => e.kind === "end")
          .filter(
            (e) =>
              /^(typecheck|test:dist|test:browser):/.test(e.tag) ||
              (/^test:/.test(e.tag) &&
                !e.tag.startsWith("test:consumer") &&
                !e.tag.startsWith("test:tooling")),
          )
          .map((e) => e.ts),
      );

      // 红线 §6.6：Stage 2（typecheck/test）全部在 Stage 1（含 build）结束后才起跑。
      assert.ok(
        stage1End <= Math.min(...stage2Starts),
        `Stage 2 不得早于 Stage 1 结束：stage1End=${stage1End} stage2 min start=${Math.min(...stage2Starts)}`,
      );
      // 包依赖拓扑：依赖包先构建。
      assert.ok(startOf("build:b-dependency") < startOf("build:a-consumer"));
      // Stage 1 真并发：test:tooling 与 lint 执行窗口重叠。
      assert.ok(startOf("test:tooling") < endOf("lint") && startOf("lint") < endOf("test:tooling"));
      // Stage 3 打包类检查串行：test:consumer 全部结束后 publint 才起跑。
      const publintStart = Math.min(
        ...events
          .filter((e) => e.kind === "start" && e.tag.startsWith("publint:"))
          .map((e) => e.ts),
      );
      assert.ok(
        Math.max(endOf("test:consumer:b-dependency"), endOf("test:consumer:a-consumer")) <=
          publintStart,
      );
      // Stage 2 收尾后 Stage 3 才开始。
      assert.ok(stage2End <= startOf("test:consumer:b-dependency"));
    } finally {
      rmSync(directory, { force: true, maxRetries: 3, recursive: true });
    }
  });
});

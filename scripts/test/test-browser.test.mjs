import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { runBrowserTest } from "../../packages/common/scripts/test-browser.mjs";

describe("test-browser 并行验证编排", () => {
  /** 构造可编排事件顺序的最小依赖集合，避免触发真实类型检查、打包与浏览器。 */
  function makeDeps(overrides = {}) {
    const events = [];
    const removed = [];
    return {
      deps: {
        buildBundle: async () => {
          events.push("build-done");
        },
        keepArtifacts: false,
        makeTempRoot: async () => "/fake/browser-root",
        removeDir: async (dir) => {
          removed.push(dir);
          events.push("cleanup");
        },
        runTests: async () => {
          events.push("tests-done");
          return 0;
        },
        startServer: async () => ({
          close: async () => {
            events.push("server-close");
          },
          url: "http://127.0.0.1:0",
        }),
        typecheck: async () => {
          events.push("typecheck-done");
        },
        ...overrides,
      },
      events,
      removed,
    };
  }

  test("类型检查先败时等待打包完成后再清理，并抛出类型检查错误", async () => {
    const typecheckError = new Error("typecheck failed");
    const { events, deps } = makeDeps({
      buildBundle: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        events.push("build-done");
      },
      typecheck: () => Promise.reject(typecheckError),
    });
    await assert.rejects(runBrowserTest(deps), (error) => error === typecheckError);
    assert.ok(events.includes("build-done"), "早败时打包任务仍应被等待完成");
    assert.deepEqual(events, ["build-done", "cleanup"]);
  });

  test("打包先败时同样等待类型检查结束后清理，并抛出打包错误", async () => {
    const buildError = new Error("build failed");
    const { events, deps } = makeDeps({
      // buildBundle 立即失败、类型检查延迟完成；旧 Promise.all 会在类型检查结束前清理。
      buildBundle: () => Promise.reject(buildError),
      typecheck: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        events.push("typecheck-done");
      },
    });
    await assert.rejects(runBrowserTest(deps), (error) => error === buildError);
    assert.deepEqual(events, ["typecheck-done", "cleanup"]);
  });

  test("两个任务都失败时抛出首个失败原因（类型检查）", async () => {
    const typecheckError = new Error("first failure");
    const { deps } = makeDeps({
      buildBundle: () => Promise.reject(new Error("second failure")),
      typecheck: () => Promise.reject(typecheckError),
    });
    await assert.rejects(runBrowserTest(deps), (error) => error === typecheckError);
  });

  test("早败时不启动浏览器服务器，清理后服务器与测试都不执行", async () => {
    const { events, deps } = makeDeps({
      typecheck: () => Promise.reject(new Error("typecheck failed")),
    });
    await assert.rejects(runBrowserTest(deps), /typecheck failed/u);
    assert.deepEqual(events, ["build-done", "cleanup"]);
  });

  test("keepArtifacts=true 保留诊断目录不清理", async () => {
    const { removed, deps } = makeDeps({ keepArtifacts: true });
    const result = await runBrowserTest(deps);
    assert.equal(result, 0);
    assert.deepEqual(removed, []);
  });

  test("默认从 AXUTILS_KEEP_BROWSER_ARTIFACTS 读取保留开关", async () => {
    const original = process.env.AXUTILS_KEEP_BROWSER_ARTIFACTS;
    process.env.AXUTILS_KEEP_BROWSER_ARTIFACTS = "1";
    try {
      // 不注入 keepArtifacts，走默认 env 读取路径。
      const scoped = makeDeps({});
      delete scoped.deps.keepArtifacts;
      const result = await runBrowserTest(scoped.deps);
      assert.equal(result, 0);
      assert.deepEqual(scoped.removed, []);
    } finally {
      if (original === undefined) {
        delete process.env.AXUTILS_KEEP_BROWSER_ARTIFACTS;
      } else {
        process.env.AXUTILS_KEEP_BROWSER_ARTIFACTS = original;
      }
    }
  });

  test("成功路径返回测试退出码并清理临时目录", async () => {
    const { events, removed, deps } = makeDeps({
      runTests: async () => {
        events.push("tests-done");
        return 3;
      },
    });
    const result = await runBrowserTest(deps);
    assert.equal(result, 3);
    assert.deepEqual(events, [
      "typecheck-done",
      "build-done",
      "tests-done",
      "server-close",
      "cleanup",
    ]);
    assert.deepEqual(removed, ["/fake/browser-root"]);
  });
});

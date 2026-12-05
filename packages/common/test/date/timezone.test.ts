import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "vite";
import { afterAll, beforeAll, describe, it } from "vitest";

const execute = promisify(execFile);
const probeSource = fileURLToPath(new URL("./helpers/timezone.probe.ts", import.meta.url));
const packageRoot = fileURLToPath(new URL("../../", import.meta.url));

describe("date/宿主时区回归", () => {
  let probeDir = "";
  let probeBundle = "";

  // 一次性编译源码探针供各时区子进程复用，避免每个时区重复冷启动 Vitest 且不依赖 dist。
  beforeAll(async () => {
    probeDir = mkdtempSync(join(tmpdir(), "axutils-tz-probe-"));
    probeBundle = join(probeDir, "timezone-probe.mjs");
    await build({
      build: {
        emptyOutDir: true,
        lib: {
          entry: probeSource,
          fileName: () => "timezone-probe.mjs",
          formats: ["es"],
        },
        minify: false,
        outDir: probeDir,
        rolldownOptions: {
          external: (source) => isBuiltin(source),
        },
        target: "node18",
      },
      configFile: false,
      logLevel: "silent",
      root: packageRoot,
    });
  }, 30_000);

  afterAll(() => {
    if (probeDir) rmSync(probeDir, { force: true, maxRetries: 3, recursive: true });
  });

  // TZ 必须在独立 Node 进程启动前设置；修改当前 Vitest worker 的环境不能保证更新宿主 Date。
  it.concurrent.each(["UTC", "America/New_York", "Asia/Shanghai", "Pacific/Apia"])(
    "在 %s 宿主中运行源码契约",
    async (timezone) => {
      try {
        await execute(process.execPath, [probeBundle], {
          cwd: packageRoot,
          env: { ...process.env, TZ: timezone },
          timeout: 25_000,
          windowsHide: true,
        });
      } catch (error) {
        if (error instanceof Error && "stdout" in error && "stderr" in error) {
          throw new Error(
            `${timezone} 子进程失败：${error.message}\n${error.stdout}\n${error.stderr}`,
          );
        }
        throw error;
      }
    },
    30_000,
  );
});

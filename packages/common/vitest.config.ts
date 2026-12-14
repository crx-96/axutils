import { defineConfig } from "vitest/config";

/** 解析 worker 数覆盖值：正整数生效，其余输入（含未设置）返回 undefined 交回默认推导。 */
function resolveMaxWorkers(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : undefined;
}

const maxWorkers = resolveMaxWorkers(process.env.AXUTILS_TEST_MAX_WORKERS);

export default defineConfig({
  test: {
    coverage: {
      exclude: ["src/**/types.ts", "src/types/**", "src/umd.ts"],
      // 未被测试导入的生产文件也计入分母；UMD 入口由 smoke-umd 与浏览器测试单独验收。
      include: ["src/**/*.ts"],
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
    },
    environment: "node",
    include: ["test/**/*.test.ts"],
    // 测试均无模块级 mock 且各自恢复全局状态，复用 worker 避免重复导入重型依赖。
    isolate: false,
    // 默认沿用 Vitest 自行推导的 worker 数；AXUTILS_TEST_MAX_WORKERS 仅供性能评估与
    // 低核环境显式覆盖（如 2），未设置或非法值时不产出该字段，日常 test 行为不变。
    ...(maxWorkers === undefined ? {} : { maxWorkers }),
    restoreMocks: true,
    unstubGlobals: true,
  },
});

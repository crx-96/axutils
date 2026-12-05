import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: { provider: "v8", reporter: ["text", "html"] },
    environment: "node",
    include: ["test/**/*.test.ts"],
    // 测试均无模块级 mock 且各自恢复全局状态，复用 worker 避免重复导入重型依赖。
    isolate: false,
    restoreMocks: true,
    unstubGlobals: true,
  },
});

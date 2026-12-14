import { describe, expect, it } from "vitest";
import { PromiseHttpClient } from "../../../src/axios/http.js";
import { InFlightRegistry } from "../../../src/internal/http/request-identity.js";
import { createAxiosInstance, response } from "../../helpers/http/adapter.js";
import { expectRequestError } from "../../helpers/http/assertions.js";
import { deferred } from "../../helpers/http/deferred.js";

describe("axios/http 并发去重", () => {
  it("相同请求并发只执行一次，复用成功值和错误实例，完成后重新请求", async () => {
    const successGate = deferred();
    const success = createAxiosInstance((config) =>
      successGate.promise.then(() => response(config)),
    );
    const client = new PromiseHttpClient({ axiosInstance: success.instance });
    const first = client.get("/dedupe");
    const second = client.get("/dedupe");
    await success.started;
    successGate.resolve();
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(success.context.calls).toBe(1);
    expect(firstResult).toBe(secondResult);
    await client.get("/dedupe");
    expect(success.context.calls).toBe(2);

    const failureGate = deferred();
    const failure = createAxiosInstance(() =>
      failureGate.promise.then(() => {
        throw new Error("down");
      }),
    );
    const failureClient = new PromiseHttpClient({ axiosInstance: failure.instance });
    const firstFailure = failureClient.get("/same-error", { retryCount: 1 });
    const secondFailure = failureClient.get("/same-error", { retryCount: 1 });
    const errors = Promise.all([
      expectRequestError(firstFailure),
      expectRequestError(secondFailure),
    ]);
    await failure.started;
    failureGate.resolve();
    const [firstError, secondError] = await errors;
    expect(failure.context.calls).toBe(1);
    expect(firstError).toBe(secondError);
  });

  it("请求维度、字段顺序和非稳定数据符合去重边界", async () => {
    const { context, instance } = createAxiosInstance((config) => response(config));
    const client = new PromiseHttpClient({ axiosInstance: instance });

    await Promise.all([
      // biome-ignore assist/source/useSortedKeys: 故意保留非排序输入，验证键顺序处理且不弱化回归覆盖。
      client.post("/stable", { b: 2, a: 1 }, { params: { z: 3, a: 1 } }),
      client.post("/stable", { a: 1, b: 2 }, { params: { a: 1, z: 3 } }),
    ]);
    expect(context.calls).toBe(1);

    await Promise.all([
      client.post("/unstable", new Map([["a", 1]])),
      client.post("/unstable", new Map([["a", 1]])),
    ]);
    expect(context.calls).toBe(3);

    await Promise.all([
      client.post("/explicit/a", new Map([["a", 1]]), { dedupeKey: "same" }),
      client.post("/explicit/a", new Map([["a", 1]]), { dedupeKey: "same" }),
    ]);
    expect(context.calls).toBe(4);

    await Promise.all([
      client.post("/explicit/a", new Map([["a", 1]]), { dedupeKey: "same" }),
      client.post("/explicit/b", new Map([["a", 1]]), { dedupeKey: "same" }),
    ]);
    expect(context.calls).toBe(6);
  });

  it("不同鉴权头的同 URL 请求并行不误合并", async () => {
    const { context, instance } = createAxiosInstance((config) => response(config));
    const client = new PromiseHttpClient({ axiosInstance: instance });

    await Promise.all([
      client.get("/auth", { headers: { Authorization: "Bearer a" } }),
      client.get("/auth", { headers: { Authorization: "Bearer b" } }),
    ]);
    expect(context.calls).toBe(2);
  });

  it("含鉴权头的大请求 settle 后槽位释放，重复发起执行新传输", async () => {
    const { context, instance } = createAxiosInstance((config) => response(config));
    const client = new PromiseHttpClient({ axiosInstance: instance });
    const body = { auth: "Bearer secret-token", payload: "x".repeat(1024 * 1024) };

    await client.post("/big", body);
    expect(context.calls).toBe(1);
    await client.post("/big", body);
    expect(context.calls).toBe(2);
  });

  it("取消的请求不占用去重槽位，后续请求独立执行", async () => {
    const { context, instance } = createAxiosInstance((config) => response(config));
    const client = new PromiseHttpClient({ axiosInstance: instance });

    const controller = new AbortController();
    const cancelled = client.get("/cancelled", { signal: controller.signal });
    controller.abort();
    await expectRequestError(cancelled);

    await client.get("/cancelled");
    expect(context.calls).toBe(1);
  });

  it("InFlightRegistry 哈希碰撞时桶内全等比对防止误共享", () => {
    const registry = new InFlightRegistry<string>();
    // 一对预先计算好的 FNV-1a 32 位碰撞身份串（哈希值同为 1363072135），
    // 固定样本消除运行时搜索的不确定性；桶内全等比对兜底正确性由本用例锁定。
    const first = "auto:20e8-tvyveo";
    const second = "auto:35uo-apnja8";

    registry.set(first, "first-value");
    registry.set(second, "second-value");
    expect(registry.find(first)).toBe("first-value");
    expect(registry.find(second)).toBe("second-value");

    // settle 释放只删自己的槽位，另一个身份仍然可命中。
    registry.release(first, "first-value");
    expect(registry.find(first)).toBeUndefined();
    expect(registry.find(second)).toBe("second-value");
  });
});

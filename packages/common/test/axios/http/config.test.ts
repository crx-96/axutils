import { describe, expect, it } from "vitest";
import {
  PromiseHttpClient,
  type PromiseHttpClientConfig,
  type PromiseHttpClientOptions,
} from "../../../src/axios/http.js";
import { createAxiosInstance, response } from "../../helpers/http/adapter.js";
import { expectRequestError } from "../../helpers/http/assertions.js";
import { deferred } from "../../helpers/http/deferred.js";

describe("axios/http 配置", () => {
  it("异步配置在首次请求时执行、成功缓存，并发请求共享一次初始化", async () => {
    let factoryCalls = 0;
    const config = deferred<Partial<PromiseHttpClientConfig>>();
    const { context, instance } = createAxiosInstance((config) => response(config));
    const client = PromiseHttpClient.create(
      () => {
        factoryCalls += 1;
        return config.promise;
      },
      { axiosInstance: instance },
    );

    const first = client.get("/first");
    const second = client.get("/second");
    expect(factoryCalls).toBe(1);
    expect(context.calls).toBe(0);

    config.resolve({ baseUrl: "https://api.example.test" });
    await Promise.all([first, second]);
    await client.get("/third");

    expect(factoryCalls).toBe(1);
    expect(context.configs.map((config) => config.url)).toEqual([
      "https://api.example.test/first",
      "https://api.example.test/second",
      "https://api.example.test/third",
    ]);
  });

  it("异步配置工厂返回显式 undefined 字段时保留同步构造选项", async () => {
    const { context, instance } = createAxiosInstance((config) => response(config));
    const client = PromiseHttpClient.create(
      () =>
        Promise.resolve({
          baseUrl: undefined,
          dedupe: undefined,
          retryable: undefined,
          retryCount: undefined,
          retryDelay: undefined,
          retryNonIdempotent: undefined,
          timeout: undefined,
        } as unknown as Partial<PromiseHttpClientConfig>),
      {
        axiosInstance: instance,
        baseUrl: "https://sync.example.test",
        dedupe: false,
        retryable: false,
        retryCount: 2,
        retryDelay: 15,
        retryNonIdempotent: true,
        timeout: 3200,
      },
    );

    await Promise.all([client.get("/items"), client.get("/items")]);
    expect(context.calls).toBe(2);
    expect(context.configs[0]?.url).toBe("https://sync.example.test/items");
    expect(context.configs[0]?.timeout).toBe(3200);
  });

  it("工厂同步 abort 时，监听器重入与后续请求共享第一次初始化", async () => {
    const controller = new AbortController();
    const gate = deferred<Partial<PromiseHttpClientConfig>>();
    const { context, instance } = createAxiosInstance((config) => response(config));
    let calls = 0;
    const client = PromiseHttpClient.create(
      () => {
        calls++;
        controller.abort();
        return gate.promise;
      },
      { axiosInstance: instance },
    );
    let replacement: Promise<unknown> | undefined;
    controller.signal.addEventListener("abort", () => {
      replacement = client.get("/replacement");
    });

    const canceled = expectRequestError(client.get("/first", { signal: controller.signal }));
    expect(controller.signal.aborted).toBe(true);
    expect(replacement).toBeDefined();
    expect((await canceled).error.kind).toBe("cancel");
    gate.resolve({ baseUrl: "/configured" });
    await replacement;
    await client.get("/later");
    expect(calls).toBe(1);
    expect(context.configs.map((config) => config.url)).toEqual([
      "/configured/replacement",
      "/configured/later",
    ]);
  });

  it("异步配置失败不缓存，并按同步 retryCount 重试", async () => {
    let factoryCalls = 0;
    const { instance } = createAxiosInstance((config) => response(config));
    const client = PromiseHttpClient.create(
      () => {
        factoryCalls += 1;
        return Promise.reject(new Error("配置暂不可用"));
      },
      { axiosInstance: instance, retryCount: 2 },
    );

    const firstError = await expectRequestError(client.get("/first"));
    expect(firstError.error.kind).toBe("config");
    expect(factoryCalls).toBe(2);

    await expectRequestError(client.get("/second"));
    expect(factoryCalls).toBe(4);
  });

  it("校验配置、请求参数和 axiosInstance，并保留原始 cause", async () => {
    expect(() => new PromiseHttpClient({ retryCount: 0 })).toThrow("retryCount");
    expect(() => new PromiseHttpClient({ axiosInstance: null as never })).toThrow("axiosInstance");
    expect(() => PromiseHttpClient.create("bad" as never)).toThrow("HttpConfigFactory");

    const { instance } = createAxiosInstance((config) => response(config));
    const client = new PromiseHttpClient({ axiosInstance: instance });
    expect(() => client.get("/invalid", null as never)).toThrow("HttpRequestOptions");
    expect(() => client.request({ method: "TRACE" as never, url: "/invalid" })).toThrow("method");
    expect(() => client.get("/invalid", { signal: null as never })).toThrow("signal");

    const cause = new Error("plain failure");
    const failing = createAxiosInstance(() => Promise.reject(cause));
    const error = await expectRequestError(
      new PromiseHttpClient({ axiosInstance: failing.instance }).get("/cause", {
        retryCount: 1,
      }),
    );
    expect(error.cause).toBe(cause);
    expect(error.code).toBe(0);
    expect(error.data).toBeNull();
    expect(error.success).toBe(false);
  });

  it("只接受具备完整监听接口的 AbortSignal 兼容对象", () => {
    const context = { calls: 0 };
    const { instance } = createAxiosInstance((config) => {
      context.calls += 1;
      return response(config);
    });
    const client = new PromiseHttpClient({ axiosInstance: instance });

    expect(() => client.get("/incomplete-signal", { signal: { aborted: false } as never })).toThrow(
      "signal",
    );
    expect(() =>
      client.get("/invalid-add", {
        signal: {
          aborted: false,
          addEventListener: null,
          removeEventListener: () => undefined,
        } as never,
      }),
    ).toThrow("signal");
    expect(() =>
      client.get("/invalid-remove", {
        signal: {
          aborted: false,
          addEventListener: () => undefined,
          removeEventListener: null,
        } as never,
      }),
    ).toThrow("signal");
    expect(context.calls).toBe(0);
  });

  it("在客户端配置、异步配置和请求级覆盖中限制重试参数上限", async () => {
    const maxTimerDelay = 2_147_483_647;
    const maxRetryCount = 100;
    expect(() => new PromiseHttpClient({ retryCount: maxRetryCount + 1 })).toThrow("retryCount");
    expect(() => new PromiseHttpClient({ retryCount: Number.MAX_SAFE_INTEGER + 1 })).toThrow(
      "retryCount",
    );
    expect(() => new PromiseHttpClient({ retryDelay: maxTimerDelay + 1 })).toThrow("retryDelay");
    expect(() => new PromiseHttpClient({ timeout: maxTimerDelay + 1 })).toThrow("timeout");

    const { context, instance } = createAxiosInstance((config) => response(config));
    const asyncConfigClient = PromiseHttpClient.create(
      () => ({ retryCount: maxRetryCount, retryDelay: maxTimerDelay, timeout: maxTimerDelay }),
      { axiosInstance: instance },
    );
    await asyncConfigClient.get("/max-config");
    expect(context.calls).toBe(1);

    const client = new PromiseHttpClient({ axiosInstance: instance });
    await client.get("/max-request", {
      retryCount: maxRetryCount,
      retryDelay: maxTimerDelay,
      timeout: maxTimerDelay,
    });
    expect(context.calls).toBe(2);
    expect(() => client.get("/too-many", { retryCount: maxRetryCount + 1 })).toThrow("retryCount");
    expect(() => client.get("/too-long-delay", { retryDelay: maxTimerDelay + 1 })).toThrow(
      "retryDelay",
    );
    expect(() => client.get("/too-long-timeout", { timeout: maxTimerDelay + 1 })).toThrow(
      "timeout",
    );
  });

  it("构造选项的 axiosInstance 变值 getter 只读取一次并保存首次实例", () => {
    const instances: { request: () => undefined }[] = [];
    let reads = 0;
    const options = {
      get axiosInstance() {
        reads += 1;
        const instance = { request: () => undefined };
        instances.push(instance);
        return instance;
      },
    };
    const client = new PromiseHttpClient(options as unknown as PromiseHttpClientOptions);
    expect(reads).toBe(1);
    expect((client as unknown as { axiosInstance: unknown }).axiosInstance).toBe(instances[0]);
  });

  it("axiosInstance 校验通过后 getter 再次访问抛错不影响构造", () => {
    let reads = 0;
    const options = {
      get axiosInstance() {
        reads += 1;
        if (reads > 1) throw new TypeError("axiosInstance 不应被再次访问");
        return { request: () => undefined };
      },
    };
    expect(
      () => new PromiseHttpClient(options as unknown as PromiseHttpClientOptions),
    ).not.toThrow();
    expect(reads).toBe(1);
  });

  it("axiosInstance 首字段非法时不访问后续回调字段", () => {
    let transformHeadersReads = 0;
    const options = {
      get axiosInstance() {
        return null;
      },
      get transformHeaders() {
        transformHeadersReads += 1;
        return () => undefined;
      },
    };
    expect(() => new PromiseHttpClient(options as unknown as PromiseHttpClientOptions)).toThrow(
      "axiosInstance",
    );
    expect(transformHeadersReads).toBe(0);
  });

  it("回调字段变值 getter 只读取一次并保存首次值", () => {
    const headersFns: unknown[] = [];
    const options = {
      get transformHeaders() {
        const fn = () => undefined;
        headersFns.push(fn);
        return fn;
      },
    };
    const client = new PromiseHttpClient(options as unknown as PromiseHttpClientOptions);
    expect(headersFns).toHaveLength(1);
    expect((client as unknown as { transformHeaders: unknown }).transformHeaders).toBe(
      headersFns[0],
    );
  });

  it("前序回调非法时不访问后续回调字段", () => {
    let transformResponseReads = 0;
    const options = {
      get transformHeaders(): unknown {
        return null;
      },
      get transformResponse() {
        transformResponseReads += 1;
        return () => undefined;
      },
    };
    expect(() => new PromiseHttpClient(options as unknown as PromiseHttpClientOptions)).toThrow(
      "transformHeaders",
    );
    expect(transformResponseReads).toBe(0);
  });

  it("同步选项的 baseUrl 变值 getter 在配置提取中只读取一次", () => {
    let reads = 0;
    const options = {
      get baseUrl() {
        reads += 1;
        return reads === 1 ? "https://first.example.test" : "https://second.example.test";
      },
    };
    const client = new PromiseHttpClient(options as unknown as PromiseHttpClientOptions);
    expect(reads).toBe(1);
    expect((client as unknown as { baseConfig: PromiseHttpClientConfig }).baseConfig.baseUrl).toBe(
      "https://first.example.test",
    );
  });

  it("异步配置工厂返回的变值 getter 字段只读取一次", async () => {
    const { context, instance } = createAxiosInstance((config) => response(config));
    let reads = 0;
    const client = PromiseHttpClient.create(
      () =>
        Promise.resolve({
          get baseUrl() {
            reads += 1;
            return reads === 1
              ? "https://factory-first.example.test"
              : "https://factory-second.example.test";
          },
        } as unknown as Partial<PromiseHttpClientConfig>),
      { axiosInstance: instance },
    );
    await client.get("/factory-getter");
    expect(reads).toBe(1);
    expect(context.configs[0]?.url).toBe("https://factory-first.example.test/factory-getter");
  });
});

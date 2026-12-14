import { Observable, Subject, firstValueFrom, forkJoin, from, of, retry, throwError } from "rxjs";
import { describe, expect, it } from "vitest";
import { type HttpClientConfig, RxHttpClient } from "../../../src/rxjs/http.js";
import { createAxiosInstance, response } from "../../helpers/http/adapter.js";
import { requestError } from "../../helpers/http/assertions.js";
import { deferred } from "../../helpers/http/deferred.js";

describe("rxjs/http 配置", () => {
  it("配置工厂在订阅前不执行，首次成功后缓存配置", async () => {
    let factoryCalls = 0;
    const { context, instance } = createAxiosInstance((config) =>
      Promise.resolve(response(config)),
    );
    const client = RxHttpClient.create(
      () => {
        factoryCalls += 1;
        return of<Partial<HttpClientConfig>>({
          baseUrl: "https://config.example.test",
          retryCount: 1,
        });
      },
      { axiosInstance: instance },
    );

    const first = client.get("/first");
    expect(factoryCalls).toBe(0);
    await firstValueFrom(first);
    await firstValueFrom(client.get("/second"));

    expect(factoryCalls).toBe(1);
    expect(context.configs[0]?.url).toBe("https://config.example.test/first");
    expect(context.configs[1]?.url).toBe("https://config.example.test/second");
  });

  it("异步配置工厂返回显式 undefined 字段时保留同步构造选项", async () => {
    const { context, instance } = createAxiosInstance((config) => response(config));
    const client = RxHttpClient.create(
      () =>
        of({
          baseUrl: undefined,
          cancelOnNoSubscribers: undefined,
          dedupe: undefined,
          retryable: undefined,
          retryCount: undefined,
          retryDelay: undefined,
          retryNonIdempotent: undefined,
          timeout: undefined,
        } as unknown as Partial<HttpClientConfig>),
      {
        axiosInstance: instance,
        baseUrl: "https://sync.example.test",
        cancelOnNoSubscribers: true,
        dedupe: false,
        retryable: false,
        retryCount: 2,
        retryDelay: 15,
        retryNonIdempotent: true,
        timeout: 3200,
      },
    );

    await firstValueFrom(forkJoin([client.get("/items"), client.get("/items")]));
    expect(context.calls).toBe(2);
    expect(context.configs[0]?.url).toBe("https://sync.example.test/items");
    expect(context.configs[0]?.timeout).toBe(3200);
  });

  it("并发首请求只触发一次配置工厂", async () => {
    let factoryCalls = 0;
    const config = deferred<Partial<HttpClientConfig>>();
    const { instance } = createAxiosInstance((config) => Promise.resolve(response(config)));
    const client = RxHttpClient.create(
      () => {
        factoryCalls += 1;
        // 两个订阅者都进入初始化后，测试显式提交配置。
        return from(config.promise);
      },
      { axiosInstance: instance },
    );

    const requests = firstValueFrom(forkJoin([client.get("/one"), client.get("/two")]));
    expect(factoryCalls).toBe(1);
    config.resolve({ retryCount: 1 });
    await requests;

    expect(factoryCalls).toBe(1);
  });

  it("配置 teardown 时同步重订阅，稍后的请求仍共享替代初始化", async () => {
    let calls = 0;
    let replacement: Promise<unknown> | undefined;
    const gate = new Subject<Partial<HttpClientConfig>>();
    const { context, instance } = createAxiosInstance((config) => response(config));
    const client = RxHttpClient.create(
      () => {
        if (++calls > 1) return gate;
        return new Observable<Partial<HttpClientConfig>>(() => () => {
          replacement = firstValueFrom(client.get("/replacement"));
        });
      },
      { axiosInstance: instance },
    );

    client.get("/first").subscribe().unsubscribe();
    const joined = firstValueFrom(client.get("/joined"));
    gate.next({ baseUrl: "/configured" });
    await Promise.all([replacement, joined]);
    expect(replacement).toBeDefined();
    expect(calls).toBe(2);
    expect(context.configs.map((config) => config.url)).toEqual([
      "/configured/replacement",
      "/configured/joined",
    ]);
  });

  it("配置失败后同步重订阅，后来的请求仍共享新的初始化", async () => {
    let calls = 0;
    const failed = new Subject<Partial<HttpClientConfig>>();
    const gate = deferred<Partial<HttpClientConfig>>();
    const { instance } = createAxiosInstance((config) => response(config));
    const client = RxHttpClient.create(() => (++calls === 1 ? failed : from(gate.promise)), {
      axiosInstance: instance,
      retryCount: 1,
    });
    const first = firstValueFrom(client.get("/first").pipe(retry(1)));
    failed.error(new Error("first config"));
    const second = firstValueFrom(client.get("/second"));
    gate.resolve({});
    await Promise.all([first, second]);
    expect(calls).toBe(2);
  });

  it("配置失败最多总尝试三次，失败后下一次请求可以重新初始化", async () => {
    let factoryCalls = 0;
    const { instance } = createAxiosInstance((config) => Promise.resolve(response(config)));
    const client = RxHttpClient.create(
      () => {
        factoryCalls += 1;
        if (factoryCalls <= 3) {
          return throwError(() => new Error("配置暂不可用"));
        }
        return of<Partial<HttpClientConfig>>({ retryCount: 1 });
      },
      { axiosInstance: instance },
    );

    const firstError = await requestError(client.get("/first"));
    expect(firstError.error.kind).toBe("config");
    expect(factoryCalls).toBe(3);

    await firstValueFrom(client.get("/second"));
    expect(factoryCalls).toBe(4);
  });

  it("配置或请求选项为 null 时不会静默回退到默认值", async () => {
    expect(() => new RxHttpClient({ retryCount: null as never })).toThrow(TypeError);
    expect(() => new RxHttpClient({ retryable: null as never })).toThrow(TypeError);

    const { instance } = createAxiosInstance((config) => Promise.resolve(response(config)));
    const client = new RxHttpClient({ axiosInstance: instance });
    expect(() => client.get("/invalid-null", { retryCount: null as never })).toThrow("retryCount");
    expect(() => client.get("/invalid-null", { retryNonIdempotent: null as never })).toThrow(
      "retryNonIdempotent",
    );
  });

  it("拒绝整个 null 请求选项、null axiosInstance 和 null signal", () => {
    expect(() => new RxHttpClient({ axiosInstance: null as never })).toThrow("axiosInstance");

    const { instance } = createAxiosInstance((config) => Promise.resolve(response(config)));
    const client = new RxHttpClient({ axiosInstance: instance });

    expect(() => client.get("/invalid-options", null as never)).toThrow("HttpRequestOptions");
    expect(() => client.post("/invalid-options", {}, null as never)).toThrow("HttpRequestOptions");
    expect(() => client.get("/invalid-signal", { signal: null as never })).toThrow("signal");
  });

  it("保留 RxJS 数值上限与简化 signal 的既有兼容范围", async () => {
    const { context, instance } = createAxiosInstance((config) => response(config));
    const client = new RxHttpClient({
      axiosInstance: instance,
      retryCount: 101,
      retryDelay: 2_147_483_648,
      timeout: 2_147_483_648,
    });
    await firstValueFrom(client.get("/legacy-limits", { signal: { aborted: false } }));
    expect(context.calls).toBe(1);
    expect(context.configs[0]?.timeout).toBe(2_147_483_648);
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
    const client = new RxHttpClient(options as never);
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
    expect(() => new RxHttpClient(options as never)).not.toThrow();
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
    expect(() => new RxHttpClient(options as never)).toThrow("axiosInstance");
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
    const client = new RxHttpClient(options as never);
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
    expect(() => new RxHttpClient(options as never)).toThrow("transformHeaders");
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
    const client = new RxHttpClient(options as never);
    expect(reads).toBe(1);
    expect((client as unknown as { baseConfig: HttpClientConfig }).baseConfig.baseUrl).toBe(
      "https://first.example.test",
    );
  });

  it("异步配置工厂返回的变值 getter 字段只读取一次", async () => {
    const { context, instance } = createAxiosInstance((config) =>
      Promise.resolve(response(config)),
    );
    let reads = 0;
    const client = RxHttpClient.create(
      () =>
        of({
          get baseUrl() {
            reads += 1;
            return reads === 1
              ? "https://factory-first.example.test"
              : "https://factory-second.example.test";
          },
        } as unknown as Partial<HttpClientConfig>),
      { axiosInstance: instance },
    );
    await firstValueFrom(client.get("/factory-getter"));
    expect(reads).toBe(1);
    expect(context.configs[0]?.url).toBe("https://factory-first.example.test/factory-getter");
  });
});

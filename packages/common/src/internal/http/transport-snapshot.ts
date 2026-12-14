import { type AxiosRequestConfig, mergeConfig } from "axios";
import { isStableJsonValue } from "./stable-json.js";

/** 只读数据属性。探测不执行访问器，失败时由 Axios 独立完成真实请求。 */
function dataProperty<T extends object, K extends keyof T>(
  object: T | undefined,
  name: K,
): T[K] | undefined;
function dataProperty(object: object | undefined, name: string): unknown;
function dataProperty(object: object | undefined, name: PropertyKey): unknown {
  const property = object && Object.getOwnPropertyDescriptor(object, name);
  if (!property?.enumerable) return undefined;
  if (!("value" in property)) throw new TypeError("Axios 默认配置包含访问器");
  return property.value;
}

/** 函数型 adapter、transform 和环境构造器按引用比较，不运行用户代码。 */
const functionIds = new WeakMap<object, number>();
/** 分配给新函数的进程内身份，弱键允许释放不再使用的实例配置。 */
let nextFunctionId = 0;

/** 将 Axios 默认配置编码为可比较的数据，保留 undefined、数组顺序和函数引用。 */
function describeDefault(value: unknown, ancestors = new Set<object>()): unknown {
  if (value === undefined) return ["undefined"];
  if (typeof value === "function") {
    if (!functionIds.has(value)) functionIds.set(value, ++nextFunctionId);
    return ["function", functionIds.get(value)];
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "object" || ancestors.has(value))
    throw new TypeError("无法比较 Axios 默认配置");

  // Axios 内建的 env、transitional 和转换器列表均为普通数据；带内部状态的代理、流等不能快照。
  const array = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value);
  if (
    !(array ? prototype === Array.prototype : prototype === null || prototype === Object.prototype)
  ) {
    throw new TypeError("无法比较 Axios 默认配置对象");
  }
  ancestors.add(value);
  const fields = enumerableKeys(value).map((key) => [
    key,
    describeDefault(dataProperty(value, key), ancestors),
  ]);
  ancestors.delete(value);
  return array ? ["array", value.length, fields] : ["record", fields];
}

/** Axios 合并可枚举自有键，出现符号选项时保守关闭复用。 */
function enumerableKeys(object: object): string[] {
  if (
    Object.getOwnPropertySymbols(object).some((key) =>
      Object.prototype.propertyIsEnumerable.call(object, key),
    )
  ) {
    throw new TypeError("不支持比较符号配置键");
  }
  return Object.keys(object);
}

/** 在发送前锁定的传输选项，以及重试前确认 Axios 再次合并仍安全的判定。 */
export interface TransportSnapshot {
  /** 首次调用和重试交给原 Axios 实例的参数，缺省值保持缺省。 */
  config: Pick<
    AxiosRequestConfig,
    "allowAbsoluteUrls" | "baseURL" | "params" | "responseType" | "timeout"
  >;
  /** 调度下一次尝试前检查可变默认配置，失败时传播前次传输错误。 */
  canReplay: (defaults: Omit<AxiosRequestConfig, "headers"> | undefined) => boolean;
  /** 仅在生成共享身份时调用；按需序列化默认项并锁定首次结果，避免不共享请求的无谓开销。 */
  describeDefaults: () => string | undefined;
}

/** 快照已知的覆盖项；其余选项只作比较，始终由原 Axios 实例合并并执行拦截器。 */
export function snapshotTransport(
  defaults: Omit<AxiosRequestConfig, "headers"> | undefined,
  params: unknown,
  timeout: number | undefined,
  /** 客户端可能发起重试时为 true：此时锁定默认项快照作为重放比较基准。 */
  mayRetry: boolean,
): TransportSnapshot {
  const config: TransportSnapshot["config"] = {};
  if (params !== undefined) config.params = params;
  if (timeout !== undefined) config.timeout = timeout;
  /** 对访问器、非普通对象和自定义查询序列化器，仅保留真实的第一次调度。 */
  const independent: TransportSnapshot = {
    canReplay: () => false,
    config,
    describeDefaults: () => undefined,
  };
  try {
    const baseURL = dataProperty(defaults, "baseURL");
    const responseType = dataProperty(defaults, "responseType");
    const effectiveTimeout = timeout ?? dataProperty(defaults, "timeout");
    config.allowAbsoluteUrls = dataProperty(defaults, "allowAbsoluteUrls") ?? true;
    if (baseURL !== undefined) config.baseURL = baseURL;
    if (responseType !== undefined) config.responseType = responseType;
    if (effectiveTimeout !== undefined) config.timeout = effectiveTimeout;

    // 已有默认参数时用 Axios 自己的合并规则快照有效查询。复杂输入只让真实调度读取一次。
    if (dataProperty(defaults, "paramsSerializer") !== undefined) return independent;
    const defaultParams: unknown = dataProperty(defaults, "params");
    if (defaultParams !== undefined) {
      if (!isStableJsonValue(defaultParams) || !isStableJsonValue(params)) return independent;
      config.params = mergeConfig({ params: defaultParams }, { params }).params;
    }
    const paramsSignature =
      defaultParams === undefined ? undefined : JSON.stringify(describeDefault(config.params));

    // 记录未被固定值覆盖的默认项，包括当时缺省的 baseURL/responseType，以识别之后新增的字段。
    const pinned = new Set(["headers", "params", ...Object.keys(config)]);
    const residual = (current: AxiosRequestConfig | undefined) =>
      JSON.stringify(
        enumerableKeys(current ?? {})
          .filter((key) => !pinned.has(key))
          .map((key) => [key, describeDefault(dataProperty(current, key))]),
      );
    // 重放基准必须在可重试时立刻锁定；不重试的请求保持未计算状态，identity 需要时再生成。
    let initial: string | undefined;
    let initialComputed = false;
    const computeInitial = () => {
      if (!initialComputed) {
        initial = residual(defaults);
        initialComputed = true;
      }
      return initial;
    };
    if (mayRetry) computeInitial();
    const identity = () => {
      // 与既有语义一致：默认参数与请求参数深合并时无法生成可共享身份。
      if (defaultParams !== undefined) return undefined;
      try {
        return JSON.stringify([
          computeInitial(),
          config.allowAbsoluteUrls,
          config.baseURL,
          config.responseType,
          config.timeout,
        ]);
      } catch {
        return undefined;
      }
    };
    return {
      canReplay: mayRetry
        ? (current) => {
            try {
              if (residual(current) !== initial) return false;
              const live: unknown = dataProperty(current, "params");
              if (paramsSignature === undefined) return live === undefined;
              // 新增嵌套查询字段可能被深合并进快照；只有实际合并结果完整一致才允许再次调度。
              if (!isStableJsonValue(live) || !isStableJsonValue(config.params)) return false;
              const merged = mergeConfig({ params: live }, { params: config.params }).params;
              return JSON.stringify(describeDefault(merged)) === paramsSignature;
            } catch {
              return false;
            }
          }
        : () => false,
      config,
      describeDefaults: identity,
    };
  } catch {
    return independent;
  }
}

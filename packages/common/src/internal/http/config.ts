import { assertObject } from "./primitives.js";

/** 数值归一化策略：两客户端的重试上限与安全整数要求显式参数化，保留既有契约差异。 */
export interface NumericValidationPolicy {
  /** 正整数重试次数上限；undefined 表示不设上限（RxJS 宽上限契约）。 */
  maxRetryCount?: number;
  /** 非负延迟上限（毫秒）；undefined 表示不设上限。 */
  maxDelay?: number;
  /** 正整数是否要求安全整数（Promise 客户端历史契约）。 */
  requireSafeInteger?: boolean;
}

/** 归一化正整数重试次数；字段缺省回退默认值，非法类型与超限分别抛 TypeError/RangeError。 */
export function normalizePositiveInteger(
  value: unknown,
  fallback: number,
  name: string,
  policy: NumericValidationPolicy,
): number {
  const result = value === undefined ? fallback : value;
  const valid =
    typeof result === "number" &&
    result >= 1 &&
    (policy.requireSafeInteger ? Number.isSafeInteger(result) : Number.isInteger(result));
  if (!valid) {
    throw new TypeError(`${name} 必须是大于等于 1 的整数`);
  }
  if (policy.maxRetryCount !== undefined && result > policy.maxRetryCount) {
    throw new RangeError(`${name} 不能超过 ${policy.maxRetryCount}`);
  }
  return result;
}

/** 归一化非负有限数字；字段缺省回退默认值，超过毫秒上限时抛 RangeError。 */
export function normalizeNonNegativeNumber(
  value: unknown,
  fallback: number,
  name: string,
  policy: NumericValidationPolicy,
): number {
  const result = value === undefined ? fallback : value;
  if (typeof result !== "number" || !Number.isFinite(result) || result < 0) {
    throw new TypeError(`${name} 必须是大于等于 0 的有限数字`);
  }
  if (policy.maxDelay !== undefined && result > policy.maxDelay) {
    throw new RangeError(`${name} 不能超过 ${policy.maxDelay} 毫秒`);
  }
  return result;
}

/** 归一化可选超时；字段缺省保持缺省。 */
export function normalizeOptionalTimeout(
  value: unknown,
  name: string,
  policy: NumericValidationPolicy,
): number | undefined {
  if (value === undefined) return undefined;
  return normalizeNonNegativeNumber(value, 0, name, policy);
}

/** 请求级选项必须是对象；undefined 视为空选项。 */
export function normalizeRequestOptions(
  options: object | undefined,
  label: string,
): object | undefined {
  if (options === undefined) return undefined;
  assertObject(options, label);
  return options;
}

/** 校验 AbortSignal 兼容形状；requireListeners 表示还要具备完整的监听接口。 */
export function validateSignalShape(signal: unknown, requireListeners: boolean): void {
  if (signal === undefined) return;
  const candidate = signal as {
    aborted?: unknown;
    addEventListener?: unknown;
    removeEventListener?: unknown;
  };
  const validShape =
    typeof signal === "object" &&
    signal !== null &&
    typeof candidate.aborted === "boolean" &&
    (!requireListeners ||
      (typeof candidate.addEventListener === "function" &&
        typeof candidate.removeEventListener === "function"));
  if (!validShape) {
    throw new TypeError("signal 必须是 AbortSignal");
  }
}

/** 按给定键序把同步选项单次读取到副本，避免选项代理的变值 getter 造成判断与赋值不一致。 */
export function pickDefinedFields<T extends object, K extends keyof T>(
  options: T,
  keys: readonly K[],
): Partial<T> {
  const config: Partial<T> = {};
  for (const key of keys) {
    const value = options[key];
    if (value !== undefined) config[key] = value;
  }
  return config;
}

/** 两客户端共有的配置字段形状。 */
export interface CommonClientFields {
  baseUrl: string;
  dedupe: boolean;
  retryable: boolean;
  retryNonIdempotent: boolean;
}

/** 归一化两客户端共有的配置字段；每个字段仅读取一次，保持原首错顺序。 */
export function normalizeCommonFields(
  config: Partial<CommonClientFields>,
  defaults: CommonClientFields,
): CommonClientFields {
  const baseUrlField = config.baseUrl;
  const baseUrl = baseUrlField === undefined ? defaults.baseUrl : baseUrlField;
  if (typeof baseUrl !== "string") throw new TypeError("baseUrl 必须是字符串");

  const dedupeField = config.dedupe;
  const dedupe = dedupeField === undefined ? defaults.dedupe : dedupeField;
  if (typeof dedupe !== "boolean") throw new TypeError("dedupe 必须是布尔值");

  const retryableField = config.retryable;
  const retryable = retryableField === undefined ? defaults.retryable : retryableField;
  if (typeof retryable !== "boolean") throw new TypeError("retryable 必须是布尔值");

  const retryNonIdempotentField = config.retryNonIdempotent;
  const retryNonIdempotent =
    retryNonIdempotentField === undefined ? defaults.retryNonIdempotent : retryNonIdempotentField;
  if (typeof retryNonIdempotent !== "boolean") {
    throw new TypeError("retryNonIdempotent 必须是布尔值");
  }
  return { baseUrl, dedupe, retryable, retryNonIdempotent };
}

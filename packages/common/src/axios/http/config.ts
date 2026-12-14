import {
  normalizeCommonFields,
  normalizeNonNegativeNumber as normalizeNonNegativeNumberWithPolicy,
  normalizeOptionalTimeout as normalizeOptionalTimeoutWithPolicy,
  normalizePositiveInteger as normalizePositiveIntegerWithPolicy,
  pickDefinedFields,
  validateSignalShape,
} from "../../internal/http/config.js";
import { HTTP_METHODS, assertObject, resolveUrl } from "../../internal/http/primitives.js";
import type {
  PromiseHttpClientConfig,
  PromiseHttpClientOptions,
  PromiseHttpMethod,
  PromiseHttpRequestConfig,
  PromiseHttpRequestOptions,
  ResolvedRequest,
} from "./types.js";

const DEFAULT_CONFIG: PromiseHttpClientConfig = {
  baseUrl: "",
  dedupe: true,
  retryable: true,
  retryCount: 3,
  retryDelay: 0,
  retryNonIdempotent: false,
};

/** Promise 客户端保留既有重试上限与安全整数、完整监听接口的严格校验差异。 */
const POLICY = { maxDelay: 2_147_483_647, maxRetryCount: 100, requireSafeInteger: true };

/** 仅提取同步配置，避免把 Axios 实例意外合并进异步配置对象。 */
export const getConfigOptions = (
  options: PromiseHttpClientOptions,
): Partial<PromiseHttpClientConfig> =>
  pickDefinedFields(options, [
    "baseUrl",
    "retryCount",
    "retryDelay",
    "timeout",
    "dedupe",
    "retryable",
    "retryNonIdempotent",
  ] as const);

export const normalizeRequestOptions = (
  options: PromiseHttpRequestOptions | undefined,
): PromiseHttpRequestOptions => {
  if (options === undefined) return {};
  assertObject(options, "PromiseHttpRequestOptions 必须是对象");
  return options;
};

export const validateSignal = (signal: unknown): void => {
  validateSignalShape(signal, true);
};

export const normalizePositiveInteger = (value: unknown, fallback: number, name: string): number =>
  normalizePositiveIntegerWithPolicy(value, fallback, name, POLICY);

export const normalizeNonNegativeNumber = (
  value: unknown,
  fallback: number,
  name: string,
): number => normalizeNonNegativeNumberWithPolicy(value, fallback, name, POLICY);

export const normalizeOptionalTimeout = (value: unknown, name: string): number | undefined =>
  normalizeOptionalTimeoutWithPolicy(value, name, POLICY);

export const normalizeConfig = (
  config: Partial<PromiseHttpClientConfig>,
): PromiseHttpClientConfig => {
  const common = normalizeCommonFields(config, DEFAULT_CONFIG);
  const result: PromiseHttpClientConfig = {
    ...common,
    retryCount: normalizePositiveInteger(
      config.retryCount,
      DEFAULT_CONFIG.retryCount,
      "retryCount",
    ),
    retryDelay: normalizeNonNegativeNumber(
      config.retryDelay,
      DEFAULT_CONFIG.retryDelay,
      "retryDelay",
    ),
  };
  const timeout = normalizeOptionalTimeout(config.timeout, "timeout");
  if (timeout !== undefined) result.timeout = timeout;
  return result;
};

export const normalizeMethod = (method: string): PromiseHttpMethod => {
  const normalized = method.toUpperCase() as PromiseHttpMethod;
  if (!HTTP_METHODS.has(normalized)) throw new TypeError(`不支持的 HTTP method：${method}`);
  return normalized;
};

/** 请求级覆盖项在网络执行前合并已校验的客户端配置与请求快照。 */
export function resolveRequest<D>(
  clientConfig: PromiseHttpClientConfig,
  input: PromiseHttpRequestConfig<D>,
): ResolvedRequest<D> {
  const timeout = input.timeout ?? clientConfig.timeout;
  const result: ResolvedRequest<D> = {
    dedupe: input.dedupe ?? clientConfig.dedupe,
    method: input.method,
    retryable: input.retryable ?? clientConfig.retryable,
    retryCount: input.retryCount ?? clientConfig.retryCount,
    retryDelay: input.retryDelay ?? clientConfig.retryDelay,
    retryNonIdempotent: input.retryNonIdempotent ?? clientConfig.retryNonIdempotent,
    url: resolveUrl(clientConfig.baseUrl, input.url),
  };
  if (input.data !== undefined) result.data = input.data;
  if (input.params !== undefined) result.params = input.params;
  if (input.headers !== undefined) result.headers = input.headers;
  if (timeout !== undefined) result.timeout = timeout;
  if (input.dedupeKey !== undefined) result.dedupeKey = input.dedupeKey;
  if (input.signal !== undefined) result.signal = input.signal;
  return result;
}

/** 保持入口处同步校验的顺序，避免把输入错误推迟到配置或网络阶段。 */
export function validateRequestInput(input: PromiseHttpRequestConfig): void {
  if (input.retryCount !== undefined) normalizePositiveInteger(input.retryCount, 1, "retryCount");
  if (input.retryDelay !== undefined) normalizeNonNegativeNumber(input.retryDelay, 0, "retryDelay");
  normalizeOptionalTimeout(input.timeout, "timeout");
  if (input.retryable !== undefined && typeof input.retryable !== "boolean") {
    throw new TypeError("retryable 必须是布尔值");
  }
  if (input.retryNonIdempotent !== undefined && typeof input.retryNonIdempotent !== "boolean") {
    throw new TypeError("retryNonIdempotent 必须是布尔值");
  }
  if (input.dedupe !== undefined && typeof input.dedupe !== "boolean") {
    throw new TypeError("dedupe 必须是布尔值");
  }
  if (input.dedupeKey !== undefined && typeof input.dedupeKey !== "string") {
    throw new TypeError("dedupeKey 必须是字符串");
  }
  validateSignal(input.signal);
}

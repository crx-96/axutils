import { jsonStringify } from "../../object/json.js";
import { isStableJsonValue } from "./stable-json.js";

/** Axios 请求中需要单独判定可共享性的字段，其余传输策略由客户端传入。 */
export interface RequestIdentityInput {
  /** 是否允许合并本次请求。 */
  dedupe: boolean;
  /** 使用方为特殊请求体或参数指定的身份。 */
  dedupeKey?: string;
  /** 独立取消的调用不能与其他调用共享传输。 */
  signal?: unknown;
  /** 已展开分组并合并默认值的最终头快照。 */
  headers: object;
  /** 交给 Axios 序列化的查询参数。 */
  params?: unknown;
  /** 交给 Axios 转换的请求体。 */
  data?: unknown;
}

/** 按客户端策略、解析时的传输选项与最终头生成完整的去重规范串。 */
export function serializeRequestIdentity(
  request: RequestIdentityInput,
  describeTransportDefaults: (() => string | undefined) | undefined,
  policy: object,
): string | undefined {
  // 早退分支不触碰传输描述，避免不可共享请求执行 residual 序列化。
  if (!request.dedupe || request.signal !== undefined || describeTransportDefaults === undefined) {
    return undefined;
  }
  try {
    const transportDefaults = describeTransportDefaults();
    if (transportDefaults === undefined) return undefined;
    // 显式 key 由调用方代表请求体及非稳定查询参数，但不能覆盖 URL、鉴权头或传输策略。
    const explicit = request.dedupeKey !== undefined;
    if (!explicit && !isStableJsonValue(request.data)) return undefined;
    const stableParams = isStableJsonValue(request.params);
    if (!stableParams && !explicit) return undefined;
    const headers = Object.fromEntries(
      Object.entries(request.headers).map(([name, value]) => [name.toLowerCase(), value]),
    );
    const identity = {
      headers,
      params: stableParams ? request.params : undefined,
      policy,
      transportDefaults,
      ...(explicit ? { dedupeKey: request.dedupeKey } : { data: request.data }),
    };
    // 返回完整规范串：调用方用 InFlightRegistry 做哈希分桶与桶内全等比对，防止短哈希碰撞误合并。
    const serialized = jsonStringify(identity, { onCycle: "throw", sortKeys: true }) as string;
    return `${explicit ? "explicit" : "auto"}:${serialized}`;
  } catch {
    // 例如代理拒绝描述符检查时，仍让 Axios 通过正常请求通道处理输入。
    return undefined;
  }
}

/** 哈希分桶内的进行中请求槽位；value 由客户端泛型指定并参与同一次 settle 清理比对。 */
interface InFlightSlot<T> {
  identity: string;
  value: T;
}

/**
 * in-flight 去重注册表。
 *
 * 桶键是身份串的 FNV-1a 哈希，仅用于缩小比较范围；命中桶后必须做完整规范串全等比对，
 * 因此哈希碰撞不会造成不同请求误共享。桶表通过真私有字段保存，完整规范串（含鉴权头与
 * 请求体）不会出现在实例可枚举字段或日志中。
 */
export class InFlightRegistry<T> {
  #buckets = new Map<string, InFlightSlot<T>[]>();

  /** 返回与身份串完全一致的进行中请求；不存在时返回 undefined。 */
  find(identity: string): T | undefined {
    const bucket = this.#buckets.get(hashIdentity(identity));
    if (bucket === undefined) return undefined;
    const slot = bucket.find((candidate) => candidate.identity === identity);
    return slot?.value;
  }

  /** 登记一个进行中请求。 */
  set(identity: string, value: T): void {
    const key = hashIdentity(identity);
    const bucket = this.#buckets.get(key);
    if (bucket === undefined) {
      this.#buckets.set(key, [{ identity, value }]);
      return;
    }
    bucket.push({ identity, value });
  }

  /** settle（成功/失败/取消）后删除槽位；仅当值仍是登记实例时删除，避免覆盖错删。 */
  release(identity: string, value: T): void {
    const key = hashIdentity(identity);
    const bucket = this.#buckets.get(key);
    if (bucket === undefined) return;
    const index = bucket.findIndex(
      (candidate) => candidate.identity === identity && candidate.value === value,
    );
    if (index >= 0) {
      bucket.splice(index, 1);
      if (bucket.length === 0) this.#buckets.delete(key);
    }
  }
}

/** FNV-1a 32 位轻量哈希：只用于分桶选择，正确性由桶内全等比对保证。 */
function hashIdentity(identity: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < identity.length; index++) {
    hash ^= identity.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

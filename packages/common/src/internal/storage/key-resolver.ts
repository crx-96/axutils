/** 缓存 key 处理函数形状；两端的公开类型各自 re-export，保持导出面不变。 */
export type InternalStorageKeyHandler = (key: string) => string;

/** 有状态 key 处理函数的实例级解析器：缓存与处理函数绑定同一生命周期。 */
export interface KeyResolver {
  cache: Map<string, string>;
  handler: InternalStorageKeyHandler;
}

/**
 * 未配置处理函数时直接拼接；配置后在实例生命周期内复用首次处理结果。
 * key 处理函数收到的是 `prefix + key`，保持有状态处理函数的映射稳定。
 */
export function resolveStorageKey(
  resolver: KeyResolver | undefined,
  prefix: string,
  key: string,
): string {
  if (resolver === undefined) {
    return prefix + key;
  }
  const cached = resolver.cache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const storageKey = resolver.handler(prefix + key);
  resolver.cache.set(key, storageKey);
  return storageKey;
}

/** 过期时间允许非正值表示永久保存，但拒绝非有限数字。 */
export const normalizeExpired = (expired: number | undefined): number => {
  // 未设置过期值时采用永久缓存；显式输入必须能参与可靠的时间计算。
  if (expired === undefined) return 0;
  if (!Number.isFinite(expired)) throw new TypeError("expired 必须是有限数字");
  return expired;
};

/** 将秒数换算为安全整数毫秒，避免超大过期值丢失精度。 */
export const toExpiresAt = (expired: number | undefined): number => {
  const normalized = normalizeExpired(expired);
  // 非正数保留永久缓存语义，不读取当前时间。
  if (normalized <= 0) return 0;
  // 向上取整避免亚毫秒正 TTL 落回当前毫秒而立即过期；若结果恰好为 0 则顺延为 1，避免碰撞永不过期哨兵值 0。
  const computed = Math.ceil(Date.now() + normalized * 1000);
  const expiresAt = computed === 0 ? 1 : computed;
  if (!Number.isSafeInteger(expiresAt)) {
    throw new RangeError("expired 计算结果超出安全时间范围");
  }
  return expiresAt;
};

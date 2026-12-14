/** 可枚举自有属性的字符串键或 Symbol 键。 */
type ClonePropertyKey = string | symbol;
/** 单次复制的源对象到副本映射，用于还原循环与共享关系。 */
type CloneCache = WeakMap<object, unknown>;

// 内建槽不会随属性或原型修改而改变；弱缓存只记录已排除的槽，不缓存值、原型或复制结果。
const withoutBuiltinSlots = new WeakSet<object>();

/**
 * 取得对象的可枚举自有属性。
 *
 * 使用 `Reflect.ownKeys` 同时覆盖字符串键和 Symbol 键，再用
 * `propertyIsEnumerable` 排除继承属性和非枚举属性；属性描述符本身不复制，访问器会在
 * 读取时求值并以普通可写数据属性写入副本。
 */
const getEnumerableKeys = (value: object): ClonePropertyKey[] =>
  Reflect.ownKeys(value).filter((key) =>
    Object.prototype.propertyIsEnumerable.call(value, key),
  ) as ClonePropertyKey[];

/**
 * 将源对象的可枚举属性复制到已经创建并登记到缓存的目标对象。
 *
 * 目标对象必须先进入 `CloneCache`，这样属性图中的自循环或共享引用才能回指同一个副本。
 * 使用 `defineProperty` 写入数据属性，避免名为 `__proto__` 的业务键触发原型访问器。
 */
const copyEnumerableProperties = (source: object, target: object, cache: CloneCache): void => {
  for (const key of getEnumerableKeys(source)) {
    const propertyValue = Reflect.get(source, key);
    Object.defineProperty(target, key, {
      configurable: true,
      enumerable: true,
      value: cloneValue(propertyValue, cache),
      writable: true,
    });
  }
};

/**
 * 通过当前 Realm 的内建方法验证对象内部槽，而不是使用 `instanceof`。
 * `instanceof` 无法识别来自 iframe、Worker 或 Node `vm` 的对象；内部槽校验仍能跨 Realm
 * 工作，同时会把伪装成内建对象的普通对象排除在外。
 */
const isDateValue = (value: object): value is Date => {
  try {
    Reflect.apply(Date.prototype.getTime, value, []);
    return true;
  } catch {
    return false;
  }
};

const regexpSourceGetter = Object.getOwnPropertyDescriptor(RegExp.prototype, "source")
  ?.get as () => string;

const isRegExpValue = (value: object): value is RegExp => {
  // ECMA-262 规定 RegExp.prototype 读取 source 返回 "(?:)" 而非抛错，需显式排除。
  if (value === RegExp.prototype) {
    return false;
  }

  try {
    Reflect.apply(regexpSourceGetter, value, []);
    return true;
  } catch {
    return false;
  }
};

const isMapValue = (value: object): value is Map<unknown, unknown> => {
  try {
    Reflect.apply(Map.prototype.has, value, [value]);
    return true;
  } catch {
    return false;
  }
};

const isSetValue = (value: object): value is Set<unknown> => {
  try {
    Reflect.apply(Set.prototype.has, value, [value]);
    return true;
  } catch {
    return false;
  }
};

/** 匹配跨 Realm 原生 `Object` 构造器源码，避免依赖易被修改的 `name` 或标签。 */
const nativeObjectConstructorPattern =
  /^\s*function\s+Object\s*\(\s*\)\s*\{\s*\[native code\]\s*\}\s*$/u;

/**
 * 识别其他 Realm 的内建 `Object.prototype`。
 *
 * `class extends null` 与 `Object.create(Object.create(null))` 的原型链同样以 `null` 终止，
 * 不能仅凭 `parent === null` 判定为跨 Realm 普通对象；这里通过只读描述符与原生构造器源码
 * 特征区分真正的跨 Realm `Object.prototype`，且不触发属性 getter。
 */
const isForeignObjectPrototype = (prototype: object): boolean => {
  const ctor: unknown = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  if (typeof ctor !== "function") {
    return false;
  }
  if (Object.getOwnPropertyDescriptor(ctor, "prototype")?.value !== prototype) {
    return false;
  }
  try {
    return nativeObjectConstructorPattern.test(Function.prototype.toString.call(ctor));
  } catch {
    return false;
  }
};

/**
 * 按原型链确定复制策略：普通根原型允许复制字面量，其他原型需要内部槽确认，
 * 具备派生构造器的实例则原样保留。分类只检查原型及描述符，不读取源对象的标签。
 */
const classifyPrototype = (prototype: object | null): "plain" | "checkSlots" | "preserve" => {
  if (prototype === null || prototype === Object.prototype) return "plain";
  let current = prototype;
  let parent: object | null = Object.getPrototypeOf(current);
  if (parent === null) {
    return isForeignObjectPrototype(prototype) ? "plain" : "checkSlots";
  }

  let visited: Set<object> | undefined;
  while (parent !== Object.prototype) {
    const ancestor: object | null = Object.getPrototypeOf(parent);
    if (ancestor === null) break; // 已到其他 Realm 的内建直接原型层。

    // 跳过普通中间原型；构造器与原型互指的派生层可能持有私有状态。
    const ctor: unknown = Object.getOwnPropertyDescriptor(current, "constructor")?.value;
    if (
      typeof ctor === "function" &&
      Object.getOwnPropertyDescriptor(ctor, "prototype")?.value === current
    ) {
      return "preserve";
    }
    // Proxy 可以报告循环的原型链，此时保守地保留原引用。
    visited ??= new Set<object>();
    if (visited.has(current)) return "preserve";
    visited.add(current);
    current = parent;
    parent = ancestor;
  }
  return "checkSlots";
};

/**
 * 递归复制支持的对象类型。
 *
 * 这是一个面向常用数据结构的轻量实现，不试图模拟完整的 structured clone 规范：函数、
 * class 实例、WeakMap/WeakSet、Promise、TypedArray 等未声明支持的对象保持原引用，避免
 * 生成缺少内部槽或私有状态的伪副本。
 */
const cloneValue = (value: unknown, cache: CloneCache): unknown => {
  if (typeof value !== "object" || value === null) {
    // 函数也会从这里返回原引用；函数属性不属于本工具的复制范围。
    return value;
  }

  // 缓存只保存已创建的对象副本，因此 undefined 可直接表示尚未登记。
  const cached = cache.get(value);
  if (cached !== undefined) {
    return cached;
  }

  const prototype: object | null = Object.getPrototypeOf(value);
  // 每次检查当前原型，保留可识别的子类实例及其私有状态。
  const kind = classifyPrototype(prototype);
  if (kind === "preserve") return value;

  if (Array.isArray(value)) {
    const clone: unknown[] = new Array(value.length);
    cache.set(value, clone);
    copyEnumerableProperties(value, clone, cache);
    return clone;
  }

  if (!withoutBuiltinSlots.has(value)) {
    // 内建方法直接探测内部槽。即使首次分类，也无需通过源对象读取标签。
    if (isDateValue(value)) {
      const clone = new Date(Reflect.apply(Date.prototype.getTime, value, []));
      cache.set(value, clone);
      copyEnumerableProperties(value, clone, cache);
      return clone;
    }
    if (isRegExpValue(value)) {
      const clone = new RegExp(value.source, value.flags);
      clone.lastIndex = value.lastIndex;
      cache.set(value, clone);
      copyEnumerableProperties(value, clone, cache);
      return clone;
    }
    // 原型被替换的 Map/Set 与普通对象具有相同标签，首次仍需按内部槽区分。
    if (isMapValue(value)) {
      const clone = new Map<unknown, unknown>();
      cache.set(value, clone);
      for (const [key, item] of value) {
        clone.set(cloneValue(key, cache), cloneValue(item, cache));
      }
      copyEnumerableProperties(value, clone, cache);
      return clone;
    }
    if (isSetValue(value)) {
      const clone = new Set<unknown>();
      cache.set(value, clone);
      for (const item of value) {
        clone.add(cloneValue(item, cache));
      }
      copyEnumerableProperties(value, clone, cache);
      return clone;
    }
    withoutBuiltinSlots.add(value);
  }

  // 缺少所支持的内部槽时，只有普通对象可按属性复制。
  if (kind !== "plain") return value;
  // 跨 Realm 字面量归入当前 Realm，显式空原型继续保留。
  const clone = Object.create(prototype === null ? null : Object.prototype) as object;
  cache.set(value, clone);
  copyEnumerableProperties(value, clone, cache);
  return clone;
};

/**
 * 快路径按直接原型复制常规数据对象。
 *
 * 只覆盖原型未被替换的密集数组、普通对象与四个内建类型；判断不匹配或内建探测失败时
 * 回退 {@link cloneValue} 的完整语义，并清掉半成品缓存保证共享引用不被污染。
 */
const fastCloneValue = (value: unknown, cache: CloneCache): unknown => {
  if (typeof value !== "object" || value === null) return value;

  const cached = cache.get(value);
  if (cached !== undefined) return cached;

  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) return cloneValue(value, cache);
    // 仅纯密集数组走下标循环：键必须恰好是 0..length-1 的升序索引且无 Symbol 键，
    // 防止 length 被手动调整时把附加属性误判为元素、稀疏空洞被静默密集化。
    const keys = Object.keys(value);
    if (keys.length !== value.length || Object.getOwnPropertySymbols(value).length !== 0) {
      return cloneValue(value, cache);
    }
    for (let index = 0; index < keys.length; index++) {
      if (index !== Number(keys[index])) return cloneValue(value, cache);
    }
    const clone: unknown[] = new Array(value.length);
    cache.set(value, clone);
    for (let index = 0; index < clone.length; index++) {
      clone[index] = fastCloneValue(value[index], cache);
    }
    return clone;
  }

  const prototype: object | null = Object.getPrototypeOf(value);
  if (
    prototype !== Object.prototype &&
    prototype !== null &&
    prototype !== Date.prototype &&
    prototype !== RegExp.prototype &&
    prototype !== Map.prototype &&
    prototype !== Set.prototype
  ) {
    return cloneValue(value, cache);
  }
  if (prototype === Date.prototype) {
    // 探测点最小化：仅内部槽读取失败时回退，枚举 getter 异常原样传播，cache 不登记残缺副本。
    let time: number;
    try {
      time = Reflect.apply(Date.prototype.getTime, value, []);
    } catch {
      return cloneValue(value, cache);
    }
    const clone = new Date(time);
    cache.set(value, clone);
    copyEnumerableProperties(value, clone, cache);
    return clone;
  }
  if (prototype === RegExp.prototype) {
    let sourceText: string;
    let flagsText: string;
    try {
      // 直判原型后按 RegExp 契约读取；原型被指向 RegExp.prototype 的伪装对象在 getter 抛错时回退。
      const source = value as RegExp;
      sourceText = source.source;
      flagsText = source.flags;
    } catch {
      return cloneValue(value, cache);
    }
    const clone = new RegExp(sourceText, flagsText);
    clone.lastIndex = (value as RegExp).lastIndex;
    cache.set(value, clone);
    copyEnumerableProperties(value, clone, cache);
    return clone;
  }
  if (prototype === Map.prototype || prototype === Set.prototype) {
    let entries: IterableIterator<unknown>;
    try {
      // 仅迭代器获取可回退；迭代与属性复制中的 getter 异常原样传播，与 deepClone 一致。
      entries =
        prototype === Map.prototype
          ? (value as Map<unknown, unknown>).entries()
          : (value as Set<unknown>).values();
    } catch {
      return cloneValue(value, cache);
    }
    const clone: Map<unknown, unknown> | Set<unknown> =
      prototype === Map.prototype ? new Map() : new Set();
    cache.set(value, clone);
    for (const item of entries) {
      if (clone instanceof Map) {
        const [key, entry] = item as [unknown, unknown];
        clone.set(fastCloneValue(key, cache), fastCloneValue(entry, cache));
      } else {
        clone.add(fastCloneValue(item, cache));
      }
    }
    copyEnumerableProperties(value, clone, cache);
    return clone;
  }

  // 普通对象：按拍板 C 仅面向未篡改原型，不做内部槽探测；
  // 原型被改回 Object.prototype/null 的内建实例按普通对象复制（与 deepClone 的语义差异见公开文档）。
  const clone = prototype === null ? (Object.create(null) as object) : {};
  cache.set(value, clone);
  for (const key of Reflect.ownKeys(value)) {
    if (!Object.prototype.propertyIsEnumerable.call(value, key)) continue;
    const propertyValue = Reflect.get(value, key);
    if (typeof key === "string" && key !== "__proto__") {
      (clone as Record<string, unknown>)[key] = fastCloneValue(propertyValue, cache);
      continue;
    }
    Object.defineProperty(clone, key, {
      configurable: true,
      enumerable: true,
      value: fastCloneValue(propertyValue, cache),
      writable: true,
    });
  }
  return clone;
};

/**
 * 深拷贝常用对象结构。
 *
 * 支持原始值、数组、普通对象、Date、RegExp、Map、Set、循环引用和共享引用；只复制可枚举
 * 自有字符串/Symbol 属性。未声明支持的对象类型及函数会原样返回，调用方不应把该方法
 * 当作完整的 structured clone 实现。
 *
 * @param value 待复制的值
 * @returns 与输入具有相同结构、但支持类型已解除嵌套引用的副本
 */
export const deepClone = <T>(value: T): T => cloneValue(value, new WeakMap<object, unknown>()) as T;

/**
 * 通过直接原型判断对常规数据对象执行深拷贝快路径，范围外的输入自动按
 * {@link deepClone} 的严格语义处理。
 *
 * 与 `deepClone` 的语义边界（有意为之，均在此显式声明）：
 * - 仅按直接原型判型：普通对象原型必须是 `Object.prototype` 或 `null`。原型被篡改回
 *   `Object.prototype` 的 `Date`/`RegExp`/`Map`/`Set` 实例会按普通对象复制（内部槽数据
 *   丢失），而 `deepClone` 会按内部槽识别并克隆为对应类型；需要一致语义时使用 `deepClone`。
 * - 稀疏数组、含非下标可枚举属性或 Symbol 键的数组、`length` 被手动调整的数组不属于
 *   快路径，回退 `deepClone` 后保留空洞与附加属性。
 * - 支持类型：密集数组、普通对象、`Date`、`RegExp`、`Map`、`Set` 及原始值；跨 Realm
 *   字面量回退 `deepClone`。共享引用与循环引用通过同一 WeakMap 还原。
 * - 普通对象原型限定为 `Object.prototype` 或 `null`，除 `__proto__` 访问器外不存在
 *   继承 setter，因此除 `__proto__` 键外以普通赋值写入不会触发访问器；`__proto__` 与
 *   Symbol 键仍使用 `defineProperty` 保持键的枚举语义。
 * - 属性 getter 与 `deepClone` 相同在读取时求值并写入数据属性，异常原样传播；
 *   `RegExp` 的 `source`/`flags` 基于同一次探测读取（`deepClone` 历史行为读取两次）。
 *
 * @param value 待复制的值
 * @returns 与输入具有相同结构的副本；快路径不适用的输入返回 `deepClone` 语义的结果
 */
export const deepCloneFast = <T>(value: T): T =>
  fastCloneValue(value, new WeakMap<object, unknown>()) as T;

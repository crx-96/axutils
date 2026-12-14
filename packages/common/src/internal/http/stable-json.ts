/** 只接受普通 JSON 数据属性，不预读 getter 或执行自定义 toJSON。 */
export function isStableJsonValue(value: unknown, ancestors = new WeakSet<object>()): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || ancestors.has(value)) return false;

  // JSON 查找 toJSON 时也会访问继承或不可枚举的属性；普通同名数据字段没有转换语义。
  if ("toJSON" in value) {
    const hook = Object.getOwnPropertyDescriptor(value, "toJSON");
    if (!hook || !("value" in hook) || typeof hook.value === "function") return false;
  }

  // 普通数组仅 length 不可枚举；隐藏 getter、自定义符号和稀疏位置无法完整反映在 JSON 身份中。
  const array = Array.isArray(value);
  const keys = Object.keys(value);
  if (Reflect.ownKeys(value).length !== keys.length + (array ? 1 : 0)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (array) {
    // 各 Realm 的 Array.prototype 自身都是数组，直接上级是该 Realm 的 Object.prototype。
    if (!Array.isArray(prototype) || keys.length !== value.length) return false;
    const objectPrototype = Object.getPrototypeOf(prototype);
    if (objectPrototype === null || Object.getPrototypeOf(objectPrototype) !== null) return false;
  } else if (prototype !== Object.prototype && prototype !== null) return false;

  ancestors.add(value);
  try {
    // Axios 负责实际读取访问器。身份探测只检查描述符，避免改变传输时看到的值。
    return keys.every((key, index) => {
      if (array && key !== String(index)) return false;
      const property = Object.getOwnPropertyDescriptor(value, key);
      return (
        property !== undefined &&
        "value" in property &&
        isStableJsonValue(property.value, ancestors)
      );
    });
  } finally {
    ancestors.delete(value);
  }
}

import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  deepCloneFast as deepCloneFastFromEntry,
  deepClone as deepCloneFromEntry,
} from "../../src/index";
import { deepClone, deepCloneFast } from "../../src/object/object";

describe("object/object", () => {
  it("从主入口导出同一个方法", () => {
    expect(deepCloneFromEntry).toBe(deepClone);
  });

  it("复制嵌套对象、数组、空洞和可枚举 Symbol 属性", () => {
    const symbolKey = Symbol("metadata");
    const source = {
      list: [] as Array<{ value: number }>,
      nested: { value: 1 },
      [symbolKey]: { enabled: true },
    };
    source.list.length = 2;
    source.list[1] = { value: 2 };
    Object.defineProperty(source, "hidden", {
      enumerable: false,
      value: "not copied",
    });

    const clone = deepClone(source);

    expect(clone).not.toBe(source);
    expect(clone.nested).not.toBe(source.nested);
    expect(clone.list).not.toBe(source.list);
    expect(0 in clone.list).toBe(false);
    expect(clone.list[1]).toEqual({ value: 2 });
    expect(clone[symbolKey]).not.toBe(source[symbolKey]);
    expect(Reflect.has(clone, "hidden")).toBe(false);

    clone.nested.value = 2;
    expect(source.nested.value).toBe(1);
  });

  it("复制 Date、RegExp、Map 和 Set 的内部值", () => {
    const date = new Date("2024-01-02T03:04:05.000Z");
    const regexp = /hello/giu;
    regexp.lastIndex = 2;
    const mapKey = { id: 1 };
    const mapValue = { name: "value" };
    const setValue = { id: 2 };
    const source = {
      date,
      map: new Map([[mapKey, mapValue]]),
      regexp,
      set: new Set([setValue]),
    };

    const clone = deepClone(source);
    const clonedMapEntry = [...clone.map.entries()][0];
    const clonedSetValue = [...clone.set][0];

    expect(clone.date).not.toBe(date);
    expect(clone.date.getTime()).toBe(date.getTime());
    expect(clone.regexp).not.toBe(regexp);
    expect(clone.regexp.source).toBe(regexp.source);
    expect(clone.regexp.flags).toBe(regexp.flags);
    expect(clone.regexp.lastIndex).toBe(regexp.lastIndex);
    expect(clonedMapEntry?.[0]).not.toBe(mapKey);
    expect(clonedMapEntry?.[1]).not.toBe(mapValue);
    expect(clonedSetValue).not.toBe(setValue);
    expect(clonedMapEntry).toEqual([{ id: 1 }, { name: "value" }]);
    expect(clonedSetValue).toEqual({ id: 2 });
  });

  it("复制来自其他 Realm 的普通对象和内建对象", () => {
    const context = createContext({});
    const source = runInContext(
      "({ plain: { value: 1 }, date: new Date(0), regexp: /x/g, map: new Map([[{ id: 1 }, { value: 2 }]]), set: new Set([{ id: 3 }]) })",
      context,
    ) as {
      plain: { value: number };
      date: Date;
      regexp: RegExp;
      map: Map<{ id: number }, { value: number }>;
      set: Set<{ id: number }>;
    };

    const clone = deepClone(source);

    expect(clone).not.toBe(source);
    expect(clone.plain).not.toBe(source.plain);
    expect(clone.date).not.toBe(source.date);
    expect(clone.regexp).not.toBe(source.regexp);
    expect(clone.map).not.toBe(source.map);
    expect(clone.set).not.toBe(source.set);
    expect(clone.plain).toEqual({ value: 1 });
    expect(clone.date.getTime()).toBe(0);
    expect(clone.regexp.source).toBe("x");

    const sourceMapEntry = [...source.map.entries()][0];
    const cloneMapEntry = [...clone.map.entries()][0];
    expect(cloneMapEntry?.[0]).not.toBe(sourceMapEntry?.[0]);
    expect(cloneMapEntry?.[1]).not.toBe(sourceMapEntry?.[1]);

    const sourceSetValue = [...source.set][0];
    const cloneSetValue = [...clone.set][0];
    expect(cloneSetValue).not.toBe(sourceSetValue);
  });

  it("保持循环引用和共享引用关系", () => {
    const shared = { value: 1 };
    const source: Record<string, unknown> = {
      first: shared,
      second: shared,
    };
    source.self = source;

    const clone = deepClone(source);

    expect(clone).not.toBe(source);
    expect(clone.first).toBe(clone.second);
    expect(clone.self).toBe(clone);
    expect(clone.first).not.toBe(shared);
  });

  it("保留 null 原型并安全复制 __proto__ 数据属性", () => {
    const source = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(source, "__proto__", {
      configurable: true,
      enumerable: true,
      value: { safe: true },
      writable: true,
    });

    const clone = deepClone(source);

    expect(Object.getPrototypeOf(clone)).toBeNull();
    expect(Object.getOwnPropertyDescriptor(clone, "__proto__")?.value).toEqual({ safe: true });
    const clonedProtoValue = Object.getOwnPropertyDescriptor(clone, "__proto__")?.value as object;
    expect(Object.getPrototypeOf(clonedProtoValue)).toBe(Object.prototype);
  });

  it("原样保留原始值、函数、class 实例和未支持的 TypedArray", () => {
    class Example {
      value = 1;
    }

    const fn = () => "same";
    const instance = new Example();
    const typedArray = new Uint8Array([1, 2, 3]);

    expect(deepClone(null)).toBeNull();
    expect(deepClone("value")).toBe("value");
    expect(deepClone(fn)).toBe(fn);
    expect(deepClone(instance)).toBe(instance);
    expect(deepClone(typedArray)).toBe(typedArray);
  });

  it("保留内建子类及私有状态，包括来自其他 Realm 的子类", () => {
    class Lines extends Array<number> {
      #tax = 2;
      total() {
        return this.reduce((sum, line) => sum + line, this.#tax);
      }
    }
    const lines = new Lines(4, 8);
    const instances = [
      lines,
      new (class extends Map {})(),
      new (class extends Date {})(),
      new (class extends RegExp {})("x"),
      new (class extends Set {})(),
      runInContext("new (class extends Array {})()", createContext({})),
    ];
    for (const instance of instances) expect(deepClone(instance)).toBe(instance);
    expect(deepClone({ lines }).lines.total()).toBe(14);
  });

  it("插入普通原型仍独立复制数组、元素及其他支持的内建值", () => {
    const item = { id: 1 };
    const source = {
      array: [item],
      date: new Date(1234),
      map: new Map([[item, item]]),
      regexp: /test/gi,
      set: new Set([item]),
    };
    source.regexp.lastIndex = 2;
    for (const value of Object.values(source)) {
      Object.setPrototypeOf(value, Object.create(Object.getPrototypeOf(value)));
    }

    const clone = deepClone(source);
    expect(clone.array).not.toBe(source.array);
    expect(clone.array[0]).not.toBe(item);
    expect(clone.array).toEqual([{ id: 1 }]);
    expect(clone.date).not.toBe(source.date);
    expect(clone.date.getTime()).toBe(1234);
    expect(clone.regexp).not.toBe(source.regexp);
    expect(clone.regexp).toEqual(/test/gi);
    expect(clone.regexp.lastIndex).toBe(2);
    expect(clone.map).not.toBe(source.map);
    expect(clone.set).not.toBe(source.set);
    const [key] = clone.map.keys();
    expect(key).toBe(clone.array[0]);
    expect([...clone.map.values()][0]).toBe(key);
    expect([...clone.set][0]).toBe(key);
  });

  it("私有字段子类上插入普通原型仍保留原实例", () => {
    class Items extends Array {
      #id = 1;
      id() {
        return this.#id;
      }
    }
    const source = new Items();
    Object.setPrototypeOf(source, Object.create(Items.prototype));
    const clone = deepClone(source);
    expect(clone).toBe(source);
    expect(clone.id()).toBe(1);
  });

  it("普通 Proxy 首次与再次复制具有相同的反射顺序", () => {
    const events: string[] = [];
    const target = { first: 1, second: 2 };
    const source = new Proxy(target, {
      get(obj, key, receiver) {
        events.push(`get ${String(key)}`);
        return Reflect.get(obj, key, receiver);
      },
      getOwnPropertyDescriptor(obj, key) {
        events.push(`descriptor ${String(key)}`);
        return Reflect.getOwnPropertyDescriptor(obj, key);
      },
      getPrototypeOf(obj) {
        events.push("prototype");
        return Reflect.getPrototypeOf(obj);
      },
      has(obj, key) {
        events.push(`has ${String(key)}`);
        return Reflect.has(obj, key);
      },
      ownKeys(obj) {
        events.push("keys");
        return Reflect.ownKeys(obj);
      },
    });
    for (let i = 0; i < 2; i++) {
      events.length = 0;
      const clone = deepClone(source);
      expect(events).toEqual([
        "prototype",
        "keys",
        "descriptor first",
        "descriptor second",
        "get first",
        "get second",
      ]);
      expect(clone).toEqual(target);
      expect(Object.is(clone, source)).toBe(false);
    }
  });

  it("分类时跳过本地和其他 Realm 普通对象的标签 getter", () => {
    const foreign: object = runInContext("({ id: 1 })", createContext({}));
    for (const source of [{ id: 1 }, foreign]) {
      Object.defineProperty(source, Symbol.toStringTag, {
        get() {
          throw new Error("分类不能读取标签");
        },
      });
      const clone = deepClone(source);
      expect(clone).toEqual({ id: 1 });
      expect(Object.getPrototypeOf(clone)).toBe(Object.prototype);
    }
  });

  it("重复复制时重新读取属性、共享关系和当前原型", () => {
    const row = { count: 1 };
    const first = deepClone(row);
    row.count = 2;
    Object.setPrototypeOf(row, null);
    const second = deepClone([row, row]);
    expect(first.count).toBe(1);
    expect(second[0]?.count).toBe(2);
    expect(Object.getPrototypeOf(second[0])).toBeNull();
    expect(second[0]).toBe(second[1]);
    expect(second[0]).not.toBe(row);
  });

  it("先冻结可枚举键，再按键顺序求值 getter", () => {
    const reads: string[] = [];
    const source: Record<string, unknown> = {};
    Object.defineProperty(source, "first", {
      enumerable: true,
      get: () => {
        reads.push("first");
        source.added = "late";
        Object.defineProperty(source, "second", { enumerable: false });
        return { value: 1 };
      },
    });
    Object.defineProperty(source, "second", {
      configurable: true,
      enumerable: true,
      get: () => {
        reads.push("second");
        return { value: 2 };
      },
    });

    const clone = deepClone(source);

    expect(reads).toEqual(["first", "second"]);
    expect(Object.keys(clone)).toEqual(["first", "second"]);
    expect(clone).toEqual({ first: { value: 1 }, second: { value: 2 } });
    expect(Object.getOwnPropertyDescriptor(clone, "first")).toEqual({
      configurable: true,
      enumerable: true,
      value: { value: 1 },
      writable: true,
    });
  });

  it.each(["Date", "RegExp", "Map", "Set"])("伪造 %s 标签的普通对象仍按普通对象复制", (tag) => {
    const source = { [Symbol.toStringTag]: tag, nested: { value: 1 } };
    const clone = deepClone(source);

    expect(clone).not.toBe(source);
    expect(clone.nested).not.toBe(source.nested);
    expect(clone.nested).toEqual({ value: 1 });
    expect(clone[Symbol.toStringTag]).toBe(tag);
    expect(Object.getPrototypeOf(clone)).toBe(Object.prototype);
  });

  it("修改 Date 原型后仍根据内部槽复制时间值", () => {
    const source = new Date(1234);
    Object.setPrototypeOf(source, Object.prototype);

    const clone = deepClone(source);

    expect(clone).not.toBe(source);
    expect(clone).toBeInstanceOf(Date);
    expect(clone.getTime()).toBe(1234);
  });

  it.each([
    { create: () => new Map([["key", "value"]]), name: "Map" },
    { create: () => new Set(["value"]), name: "Set" },
  ])("移除 $name 的可迭代原型后保持抛错语义", ({ create }) => {
    const source = create();
    Object.setPrototypeOf(source, Object.prototype);
    expect(() => deepClone(source)).toThrow(TypeError);
  });

  it("修改 RegExp 原型后仍复制原有可访问字段的结果", () => {
    const source = /original/gi;
    source.lastIndex = 3;
    Object.setPrototypeOf(source, Object.prototype);

    const clone = deepClone(source);

    // 原实现读取 source/flags 属性；移除原型后它们缺失，构造结果是空正则。
    expect(clone).toBeInstanceOf(RegExp);
    expect(clone.source).toBe("(?:)");
    expect(clone.flags).toBe("");
    expect(clone.lastIndex).toBe(3);
  });

  it("数组快路径保留空洞、Symbol、__proto__ 数据属性和循环共享引用", () => {
    const metadata = Symbol("metadata");
    const source: unknown[] = new Array(4);
    const shared = { value: 1 };
    source[1] = shared;
    source[2] = source;
    source[3] = shared;
    Object.defineProperty(source, metadata, { enumerable: true, value: shared });
    Object.defineProperty(source, "__proto__", { enumerable: true, value: shared });

    const clone = deepClone(source);

    expect(Array.isArray(clone)).toBe(true);
    expect(clone).toHaveLength(4);
    expect(0 in clone).toBe(false);
    expect(clone[1]).not.toBe(shared);
    expect(clone[1]).toBe(clone[3]);
    expect(clone[2]).toBe(clone);
    expect(Reflect.get(clone, metadata)).toBe(clone[1]);
    expect(Object.getOwnPropertyDescriptor(clone, "__proto__")?.value).toBe(clone[1]);
    expect(Object.getPrototypeOf(clone)).toBe(Array.prototype);
  });

  it("原样保留 class extends null 实例与继承空原型的自定义对象", () => {
    class NullClass extends null {
      constructor() {
        // biome-ignore lint/correctness/noConstructorReturn: extends null 的类需显式返回继承新原型链的对象
        return Object.create(new.target.prototype);
      }

      greet() {
        return "hi";
      }
    }

    const instance = new NullClass();
    const clonedInstance = deepClone(instance);
    expect(clonedInstance).toBe(instance);
    expect(clonedInstance).toBeInstanceOf(NullClass);
    expect(clonedInstance.greet()).toBe("hi");

    const base = Object.create(null) as { greet: () => string };
    base.greet = () => "hi";
    const child = Object.create(base) as { greet: () => string };
    const clonedChild = deepClone(child);
    expect(clonedChild).toBe(child);
    expect(Object.getPrototypeOf(clonedChild)).toBe(base);
    expect(clonedChild.greet()).toBe("hi");

    const dateWithNullProto = new Date(5678);
    Object.setPrototypeOf(dateWithNullProto, Object.create(null));
    const clonedDate = deepClone(dateWithNullProto);
    expect(Object.is(clonedDate, dateWithNullProto)).toBe(false);
    expect(clonedDate).toBeInstanceOf(Date);
    expect(clonedDate.getTime()).toBe(5678);
  });

  it("不把 RegExp.prototype 误克隆为 RegExp 实例", () => {
    const cloned = deepClone(RegExp.prototype);
    expect(cloned).not.toBe(RegExp.prototype);
    expect(cloned instanceof RegExp).toBe(false);
    expect(Object.getPrototypeOf(cloned)).toBe(Object.prototype);
    expect(Reflect.has(cloned, "lastIndex")).toBe(false);
  });
});

describe("object/object · deepCloneFast", () => {
  it("常规嵌套数据克隆与 deepClone 结果一致且解除引用", () => {
    const source = {
      date: new Date(1234),
      list: [1, { nested: "a" }, true],
      map: new Map([["k", { deep: 2 }]]),
      regex: /pattern/gi,
      set: new Set([{ item: 3 }]),
      value: 1,
    };
    const clone = deepCloneFast(source);

    expect(clone).toEqual(deepClone(source));
    expect(clone).not.toBe(source);
    expect(clone.list).not.toBe(source.list);
    expect(clone.list[1]).not.toBe(source.list[1]);
    expect(clone.date).toBeInstanceOf(Date);
    expect(clone.map.get("k")).not.toBe(source.map.get("k"));
    expect([...clone.set][0]).not.toBe([...source.set][0]);
    expect(clone.regex.flags).toBe("gi");
  });

  it("保留循环引用与共享引用还原", () => {
    const source: Record<string, unknown> = { name: "root" };
    const shared = { id: 1 };
    source.self = source;
    source.sharedA = shared;
    source.sharedB = shared;

    const clone = deepCloneFast(source);

    expect(clone.self).toBe(clone);
    expect(clone.sharedA).toBe(clone.sharedB);
    expect(clone.sharedA).not.toBe(shared);
  });

  it("稀疏数组与含附加属性的数组回退后保留空洞语义", () => {
    const source: unknown[] = new Array(3);
    source[2] = "tail";

    const clone = deepCloneFast(source);

    expect(clone).toEqual(deepClone(source));
    expect(clone.length).toBe(3);
    expect(0 in clone).toBe(false);
    expect(clone[2]).toBe("tail");
  });

  it("__proto__ 数据键不触发原型访问器，Symbol 键保持可枚举", () => {
    const metadata = Symbol("metadata");
    const source: Record<PropertyKey, unknown> = { normal: 1 };
    Object.defineProperty(source, "__proto__", {
      configurable: true,
      enumerable: true,
      value: { injected: true },
      writable: true,
    });
    Object.defineProperty(source, metadata, { enumerable: true, value: { meta: 2 } });

    const clone = deepCloneFast(source);

    expect(Object.getPrototypeOf(clone)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(clone, "__proto__")?.value).toEqual({ injected: true });
    expect(clone[metadata]).toEqual({ meta: 2 });
    expect(clone.normal).toBe(1);
  });

  it.each([
    [
      "class 实例",
      () => {
        class Box {
          value = 1;
        }
        return new Box() as object;
      },
    ],
    ["跨 Realm 字面量", () => runInContext("({ a: 1 })", createContext({})) as object],
    ["含附加属性的数组", () => Object.assign([1, 2, 3] as unknown[], { extra: "x" })],
    [
      "length 被手动调大的数组",
      () => {
        const array = Object.assign([1, 2, 3] as unknown[], { extra: "x" });
        Object.defineProperty(array, "length", { value: 4 });
        return array;
      },
    ],
  ])("%s 回退 deepClone 严格语义", (_name, create) => {
    const source = create();
    const clone = deepCloneFast(source);
    expect(clone).toEqual(deepClone(source));
  });

  it("原型被改回 Object.prototype 的 Date 按普通对象复制（边界语义与 deepClone 不同）", () => {
    const date = new Date(5678);
    Object.setPrototypeOf(date, Object.prototype);

    const clone = deepCloneFast(date);

    // deepClone 会按内部槽克隆为 Date；fast 按直接原型判型只复制可枚举属性。
    expect(clone).not.toEqual(deepClone(date));
    expect(clone).toEqual({});
    expect(clone).not.toBeInstanceOf(Date);
  });

  it("原型被替换为 Date.prototype 的伪装对象回退完整分类", () => {
    const disguised = Object.setPrototypeOf({ value: 1 }, Date.prototype);

    const clone = deepCloneFast(disguised);

    expect(clone).toBe(disguised);
    expect(deepClone(disguised)).toBe(disguised);
  });

  it("Date 分支的枚举 getter 异常原样传播且不缓存残缺副本", () => {
    const date = new Date(1234);
    Object.defineProperty(date, "boom", {
      configurable: true,
      enumerable: true,
      get() {
        throw new RangeError("枚举 getter 失败");
      },
    });

    expect(() => deepCloneFast(date)).toThrow(RangeError);
    expect(() => deepClone(date)).toThrow(RangeError);
  });

  it("入口根 . 重新导出 deepCloneFast", () => {
    const source = { a: [1] };
    const clone = deepCloneFastFromEntry(source);
    expect(clone).toEqual({ a: [1] });
    expect(clone.a).not.toBe(source.a);
  });
});

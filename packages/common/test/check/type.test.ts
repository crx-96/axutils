import { describe, expect, expectTypeOf, it } from "vitest";

import {
  isArrowSource,
  isClassSource,
  isNativeFunctionSource,
} from "../../src/check/internal/function-source";
import {
  isArray as isArrayFromType,
  isArrowFunction as isArrowFunctionFromType,
  isAsyncArrowFunction as isAsyncArrowFunctionFromType,
  isAsyncFunction as isAsyncFunctionFromType,
  isBoolean as isBooleanFromType,
  isDate as isDateFromType,
  isFunction as isFunctionFromType,
  isNil as isNilFromType,
  isNormalFunction as isNormalFunctionFromType,
  isNumber as isNumberFromType,
  isObject as isObjectFromType,
  isPlainObject as isPlainObjectFromType,
  isString as isStringFromType,
} from "../../src/check/type";
import {
  isArray,
  isArrowFunction,
  isAsyncArrowFunction,
  isAsyncFunction,
  isBoolean,
  isDate,
  isFunction,
  isNil,
  isNormalFunction,
  isNumber,
  isObject,
  isPlainObject,
  isString,
} from "../../src/index";

describe("type", () => {
  it("判断数字", () => {
    expect(isNumber(1)).toBe(true);
    expect(isNumber(NaN)).toBe(false);
    expect(isNumber("1")).toBe(false);
    // 边界值
    expect(isNumber(Infinity)).toBe(true);
    expect(isNumber(-0)).toBe(true);
    expect(isNumber(undefined)).toBe(false);
    expect(isNumber(null)).toBe(false);
  });

  it("判断字符串", () => {
    expect(isString("axutils")).toBe(true);
    expect(isString(1)).toBe(false);
    // 空串为合法字符串
    expect(isString("")).toBe(true);
    // 包装对象不是字符串原始值
    expect(isString(new String("x"))).toBe(false);
  });

  it("判断布尔值", () => {
    expect(isBoolean(true)).toBe(true);
    expect(isBoolean(false)).toBe(true);
    expect(isBoolean("true")).toBe(false);
    // 包装对象不是布尔原始值
    expect(isBoolean(new Boolean(true))).toBe(false);
  });

  it("判断数组", () => {
    expect(isArray([])).toBe(true);
    expect(isArray([1, 2])).toBe(true);
    expect(isArray({ length: 0 })).toBe(false);
  });

  it("判断对象", () => {
    expect(isObject({})).toBe(true);
    expect(isObject({ a: 1 })).toBe(true);
    expect(isObject(null)).toBe(false);
    expect(isObject([])).toBe(false);
    expect(isObject("x")).toBe(false);
    // 包装对象、Object.create(null) 也会通过（非 null 非数组的 object）
    expect(isObject(new String("x"))).toBe(true);
    expect(isObject(Object.create(null))).toBe(true);
  });

  it("判断 null 或 undefined", () => {
    expect(isNil(null)).toBe(true);
    expect(isNil(undefined)).toBe(true);
    // 0、空串、false 等“假值”不视为 nil
    expect(isNil(0)).toBe(false);
    expect(isNil("")).toBe(false);
    expect(isNil(false)).toBe(false);
    expect(isNil(NaN)).toBe(false);
    expect(isNil({})).toBe(false);
  });

  it("判断函数", () => {
    expect(isFunction(() => {})).toBe(true);
    // class 声明的 typeof 结果也是 "function"
    const candidate: unknown = class {};
    expect(isFunction(candidate)).toBe(true);
    if (isFunction(candidate)) {
      expectTypeOf(candidate).not.toMatchTypeOf<() => unknown>();
    }
    // async 函数
    expect(isFunction(async () => {})).toBe(true);
    // 生成器函数
    expect(isFunction(function* () {})).toBe(true);
    // 非函数
    expect(isFunction({})).toBe(false);
    expect(isFunction(null)).toBe(false);
    expect(isFunction("() => {}")).toBe(false);
  });

  it("判断异步函数", () => {
    // async 箭头函数和 async 声明函数都视为 async 函数
    expect(isAsyncFunction(async () => {})).toBe(true);
    // biome-ignore lint/complexity/useArrowFunction: 刻意使用 async function 声明语法覆盖该写法
    expect(isAsyncFunction(async function () {})).toBe(true);
    // 普通函数、生成器函数、class 都不是 async 函数
    expect(isAsyncFunction(() => {})).toBe(false);
    expect(isAsyncFunction(function* () {})).toBe(false);
    expect(isAsyncFunction(class {})).toBe(false);
    // 异步生成器函数返回 AsyncGenerator 而非 Promise，不视为 async 函数
    expect(isAsyncFunction(async function* () {})).toBe(false);
    // Promise 对象本身不是 async 函数
    expect(isAsyncFunction(Promise.resolve())).toBe(false);
    // bound 后的 async 函数仍能被正确识别（原型链继承 AsyncFunction.prototype 的 Symbol.toStringTag）
    expect(isAsyncFunction((async () => {}).bind(null))).toBe(true);
    // 函数自身伪造的 Symbol.toStringTag 不能被误判为 async 函数
    const fakeAsync = () => 1;
    Object.defineProperty(fakeAsync, Symbol.toStringTag, { value: "AsyncFunction" });
    expect(isAsyncFunction(fakeAsync)).toBe(false);
    // 非函数
    expect(isAsyncFunction({})).toBe(false);
    expect(isAsyncFunction(null)).toBe(false);
    expect(isAsyncFunction("async () => {}")).toBe(false);
  });

  it("判断普通函数", () => {
    // function 声明与表达式都视为普通函数
    // biome-ignore lint/complexity/useArrowFunction: 刻意使用 function 声明语法覆盖该写法
    expect(isNormalFunction(function () {})).toBe(true);
    // 具名函数表达式同样视为普通函数
    expect(isNormalFunction(function named() {})).toBe(true);
    // 对象方法简写源码形如 f() {}，既非 class 也非箭头，视为普通函数
    expect(isNormalFunction({ f() {} }.f)).toBe(true);
    // 箭头函数、async 函数、生成器函数、class 均不是普通函数
    expect(isNormalFunction(() => {})).toBe(false);
    expect(isNormalFunction(async () => {})).toBe(false);
    // biome-ignore lint/complexity/useArrowFunction: 刻意使用 async function 声明语法
    expect(isNormalFunction(async function () {})).toBe(false);
    expect(isNormalFunction(function* () {})).toBe(false);
    expect(isNormalFunction(async function* () {})).toBe(false);
    expect(isNormalFunction(class {})).toBe(false);
    // bound 包装后 toString 返回 [native code]，源码特征丢失，无法识别
    // biome-ignore lint/complexity/useArrowFunction: 刻意使用 function 声明语法以测试 bound 后的行为
    expect(isNormalFunction(function () {}.bind(null))).toBe(false);
    // native 函数同样无法识别
    expect(isNormalFunction(parseInt)).toBe(false);
    // 非函数
    expect(isNormalFunction({})).toBe(false);
    expect(isNormalFunction(null)).toBe(false);
    expect(isNormalFunction("function () {}")).toBe(false);
  });

  it("判断箭头函数", () => {
    // 同步箭头与 async 箭头都视为箭头函数
    expect(isArrowFunction(() => {})).toBe(true);
    expect(isArrowFunction(async () => {})).toBe(true);
    // 带参数、带默认值、解构参数的箭头函数
    expect(isArrowFunction((a: number) => a)).toBe(true);
    expect(isArrowFunction((a = 1) => a)).toBe(true);
    expect(isArrowFunction((a = (() => 1)()) => a)).toBe(true);
    // 默认值中的括号位于字面量内，不能提前结束参数列表扫描
    expect(isArrowFunction((value = ")") => value)).toBe(true);
    expect(isArrowFunction((value = `)`) => value)).toBe(true);
    expect(isArrowFunction((value = /\)/u) => value)).toBe(true);
    expect(
      isArrowFunction(
        (
          // biome-ignore lint/complexity/useArrowFunction: 覆盖 return 后紧跟正则字面量的源码扫描位置
          value = (function () {
            return /\)/u;
          })(),
        ) => value,
      ),
    ).toBe(true);
    expect(isArrowFunction(({ a }: { a: number }) => a)).toBe(true);
    expect(isArrowFunction(({ a = Math.max(1, 2) }: { a?: number }) => a)).toBe(true);
    // 普通函数、生成器函数、class 均不是箭头函数
    // biome-ignore lint/complexity/useArrowFunction: 刻意使用 function 声明语法
    expect(isArrowFunction(function () {})).toBe(false);
    expect(isArrowFunction(function* () {})).toBe(false);
    expect(isArrowFunction(class {})).toBe(false);
    // biome-ignore lint/complexity/useArrowFunction: 刻意使用 async function 声明语法
    expect(isArrowFunction(async function () {})).toBe(false);
    // bound 包装后 toString 返回 [native code]，不匹配箭头语法
    expect(isArrowFunction((() => {}).bind(null))).toBe(false);
    // native 函数
    expect(isArrowFunction(parseInt)).toBe(false);
    // 非函数
    expect(isArrowFunction({})).toBe(false);
    expect(isArrowFunction(null)).toBe(false);
    expect(isArrowFunction("() => {}")).toBe(false);
  });

  it("判断异步箭头函数", () => {
    // async 箭头函数
    expect(isAsyncArrowFunction(async () => {})).toBe(true);
    expect(isAsyncArrowFunction(async (a: number) => a)).toBe(true);
    expect(isAsyncArrowFunction(async (value = ")") => value)).toBe(true);
    // async function 声明不是 async 箭头
    // biome-ignore lint/complexity/useArrowFunction: 刻意使用 async function 声明语法
    expect(isAsyncArrowFunction(async function () {})).toBe(false);
    // 同步箭头、普通函数、生成器函数、class 均不是 async 箭头
    expect(isAsyncArrowFunction(() => {})).toBe(false);
    // biome-ignore lint/complexity/useArrowFunction: 刻意使用 function 声明语法
    expect(isAsyncArrowFunction(function () {})).toBe(false);
    expect(isAsyncArrowFunction(function* () {})).toBe(false);
    expect(isAsyncArrowFunction(async function* () {})).toBe(false);
    expect(isAsyncArrowFunction(class {})).toBe(false);
    // bound 包装后 toString 返回 [native code]，无法识别
    expect(isAsyncArrowFunction((async () => {}).bind(null))).toBe(false);
    // 同一伪造标签也不能令同步箭头函数通过 async 箭头守卫
    const fakeAsyncArrow = () => 1;
    Object.defineProperty(fakeAsyncArrow, Symbol.toStringTag, { value: "AsyncFunction" });
    expect(isAsyncArrowFunction(fakeAsyncArrow)).toBe(false);
    // 非函数
    expect(isAsyncArrowFunction({})).toBe(false);
    expect(isAsyncArrowFunction(null)).toBe(false);
    expect(isAsyncArrowFunction("async () => {}")).toBe(false);
  });

  it.each([
    "async => async",
    "async /* parameter */ => async",
    "(matcher = /* default */ /[)]/) => matcher",
    "(matcher = // default\r/[)]/) => matcher",
    "(o, price = o.return /* annual */ / 12) => price",
    "(o, price = o?. /* member */ typeof / 12) => price",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: 保留待识别源码中的模板插值。
    "(o, price = `${o. /* member */ return / 12}`) => price",
    "(matcher = (() => { return /* pattern */ /[)]/; })()) => matcher",
    "值 => 值",
    "𐐀 => 𐐀",
    "_值 => _值",
    "$值 => $值",
    "a\u200cb => a\u200cb",
    "a\u200db => a\u200db",
    "\\u503c => \\u503c",
    "\\u{10400} => \\u{10400}",
    "\\u{00000061} => \\u{00000061}",
    "async值 => async值",
    "async𐐀 => async𐐀",
    "(x = 1 + /[)]/.source.length) => x",
    "(x = 1 - /[)]/.source.length) => x",
    "(x = +/[)]/.test(')')) => x",
    "(x = 1 / /[)]/.source.length) => x",
    "(x = 1, y = x++ / 2) => y",
    "(x = 1, y = x-- / 2) => y",
    "(x = 'source' in /[)]/) => x",
    "(x = {} instanceof /[)]/.constructor) => x",
    "(x = (() => { for (const c of /[)]/.source) return c; })()) => x",
    "(x = (() => { if (false) ; else /[)]/.test(')'); })()) => x",
    "(x = (() => { do /[)]/.test(')'); while (false); })()) => x",
    "(x = new /[)]/.constructor('a')) => x",
    "(await, x = await / 2) => x",
    "(yield, x = yield / 2) => x",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: 保留待识别源码中的模板插值。
    "(await, x = `${await / 2}`) => x",
    "(await, a = (await / 2), b = await / 3) => a + b",
    "(yield, a = (yield / 2), b = yield / 3) => a + b",
    "(of, x = of / 2) => x",
    "(of, x = of / 2\n) => x",
    "(x = async () => await /[)]/.test(')')) => x",
    "(x = async () => { if (true) return await /[)]/.test(')'); }) => x",
    "(x = async function () { return await /[)]/.test(')'); }) => x",
    "(x = function* () { yield /[)]/.test(')'); }) => x",
    "(x = { *m() { yield /[)]/.test(')'); } }) => x",
    "(x = { async m() { await /[)]/.test(')'); } }) => x",
    "(await, x = async () => { return () => await / 2; }) => x",
    "(await, x = async () => ({ m() { return await / 2; } })) => x",
  ])("识别原始同步箭头源码 %s", (source) => {
    const candidate: unknown = new Function(`return (${source});`)();

    expect(isArrowFunction(candidate)).toBe(true);
    expect(isNormalFunction(candidate)).toBe(false);
    expect(isAsyncFunction(candidate)).toBe(false);
    expect(isAsyncArrowFunction(candidate)).toBe(false);
  });

  it.each([
    "async 值 => 值",
    "async 𐐀 => 𐐀",
    "async \\u503c => \\u503c",
    "async (x = 1 + /[)]/.source.length) => x",
    "async (x = 1 / /[)]/.source.length) => x",
  ])("识别原始 Unicode 异步箭头源码 %s", (source) => {
    const candidate: unknown = new Function(`return (${source});`)();

    expect(isArrowFunction(candidate)).toBe(true);
    expect(isAsyncArrowFunction(candidate)).toBe(true);
    expect(isNormalFunction(candidate)).toBe(false);
  });

  it("普通方法名和函数体文本不会被当成 class 或 native 占位源码", () => {
    const methods = {
      class() {},
      classic() {},
      class值() {},
    };
    const withNativeText = function nativeText() {
      return "[native code]";
    };

    for (const candidate of [...Object.values(methods), withNativeText]) {
      expect(isNormalFunction(candidate)).toBe(true);
      expect(isArrowFunction(candidate)).toBe(false);
    }
  });

  it("判断有效日期", () => {
    expect(isDate(new Date())).toBe(true);
    expect(isDate(new Date("2024-01-01"))).toBe(true);
    // Invalid Date 虽为 Date 实例但时间戳为 NaN
    expect(isDate(new Date("invalid"))).toBe(false);
    expect(isDate(Object.assign(new Date(NaN), { getTime: () => 0 }))).toBe(false);
    expect(isDate(Object.create(Date.prototype))).toBe(false);
    expect(isDate(new Proxy(new Date(), {}))).toBe(false);
    // 日期字符串和时间戳不是 Date 实例
    expect(isDate("2024-01-01")).toBe(false);
    expect(isDate(Date.now())).toBe(false);
    expect(isDate(null)).toBe(false);
  });

  it("判断字面量对象", () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject({ a: 1 })).toBe(true);
    // Object.create(null) 原型为 null，视为字面量对象
    expect(isPlainObject(Object.create(null))).toBe(true);
    // 数组、null、原始值
    expect(isPlainObject([])).toBe(false);
    expect(isPlainObject(null)).toBe(false);
    expect(isPlainObject("x")).toBe(false);
    // 包装对象、内置对象、class 实例均不通过
    expect(isPlainObject(new String("x"))).toBe(false);
    expect(isPlainObject(new Date())).toBe(false);
    expect(isPlainObject(new Map())).toBe(false);
    expect(isPlainObject(/x/)).toBe(false);
    // 自定义 class 实例
    expect(isPlainObject(new (class {})())).toBe(false);
  });

  it("主入口导出与子模块导出保持一致", () => {
    expect(isNumber).toBe(isNumberFromType);
    expect(isString).toBe(isStringFromType);
    expect(isBoolean).toBe(isBooleanFromType);
    expect(isArray).toBe(isArrayFromType);
    expect(isObject).toBe(isObjectFromType);
    expect(isNil).toBe(isNilFromType);
    expect(isFunction).toBe(isFunctionFromType);
    expect(isAsyncFunction).toBe(isAsyncFunctionFromType);
    expect(isNormalFunction).toBe(isNormalFunctionFromType);
    expect(isArrowFunction).toBe(isArrowFunctionFromType);
    expect(isAsyncArrowFunction).toBe(isAsyncArrowFunctionFromType);
    expect(isDate).toBe(isDateFromType);
    expect(isPlainObject).toBe(isPlainObjectFromType);
  });

  describe("函数源码识别边界语料", () => {
    // new Function 保留源码文本（Function.prototype.toString 反映构造时的原始写法），
    // 用于构造无法用字面量书写的极端语法语料；收尾括号前换行，避免行注释语料吞掉包裹的右括号。
    const buildFromSource = (source: string): unknown => new Function(`return (${source}\n);`)();

    it("注释边界：块注释含伪箭头、引号与花括号", () => {
      const blockComment = buildFromSource('/* => "*/ x /* } */ => x');
      expect(isArrowFunction(blockComment)).toBe(true);
      expect(isNormalFunction(blockComment)).toBe(false);

      const commented = buildFromSource("(/* => */ a, /* { */ b) => a + b");
      expect(isArrowFunction(commented)).toBe(true);

      const lineComment = buildFromSource("(x) => x // => ( {");
      expect(isArrowFunction(lineComment)).toBe(true);

      const normalCommented = buildFromSource("function /* => */ named /* ( */ (x) { return x }");
      expect(isNormalFunction(normalCommented)).toBe(true);
      expect(isArrowFunction(normalCommented)).toBe(false);
    });

    it("Unicode 空白分隔走快路径回退仍正确识别", () => {
      // NBSP 与全角空格是 /\s/ 覆盖的高位空白，ASCII 快路径跳过后由正则分支处理。
      const nbsp = buildFromSource("(x\u00a0)=>\u00a0x");
      expect(isArrowFunction(nbsp)).toBe(true);
      const ideographic = buildFromSource("(x\u3000)=>\u3000x");
      expect(isArrowFunction(ideographic)).toBe(true);
    });

    it("Unicode 标识符参数名", () => {
      // 中文标识符属于 ID_Start；ASCII 快路径对高位码元回退完整逻辑。
      // 注意 V8 对任何构造路径（eval、new Function 参数与返回体）都会把 \uXXXX 转义规范化为
      // 字符本身；转义标识符分支只能以原始字符串直接测试内部识别器，见"截断输入语料"。
      const cjk = buildFromSource("(中文) => 中文");
      expect(isArrowFunction(cjk)).toBe(true);
      expect(isAsyncArrowFunction(cjk)).toBe(false);

      const dollar = buildFromSource("(_$_) => _$_");
      expect(isArrowFunction(dollar)).toBe(true);

      // 补充平面字符作为参数名（数学粗体 A，ID_Start）。
      const supplementary = buildFromSource("(𝐀) => 𝐀");
      expect(isArrowFunction(supplementary)).toBe(true);
    });

    it("参数默认值中的字符串与正则字面量", () => {
      // 字符串含引号转义、括号与箭头字符，不应终止词法扫描。
      const quoted = buildFromSource(String.raw`(x = "it\'s => (") => x`);
      expect(isArrowFunction(quoted)).toBe(true);

      // 正则字符类中的斜杠与右括号；正则后接修饰符。
      const regexpClass = buildFromSource("(x = /[\\\\/)]/gi.source) => x");
      expect(isArrowFunction(regexpClass)).toBe(true);

      // 除法与正则歧义位置：默认值以关键字 return 前缀的正则开始。
      const regexpAfterKeyword = buildFromSource("(x = void 0, y = /=>/.test(x) ? 1 : 0) => y");
      expect(isArrowFunction(regexpAfterKeyword)).toBe(true);
    });

    it("async 箭头与普通函数的注释组合", () => {
      const asyncCommented = buildFromSource("async /* => */ (a) => a");
      // 同步箭头与 async 箭头都视为箭头函数（与既有契约一致），isAsyncArrowFunction 才区分 async。
      expect(isArrowFunction(asyncCommented)).toBe(true);
      expect(isAsyncArrowFunction(asyncCommented)).toBe(true);

      const asyncNormal = buildFromSource("async /* => */ function named(x) { return x }");
      expect(isAsyncFunction(asyncNormal)).toBe(true);
      expect(isNormalFunction(asyncNormal)).toBe(false);
    });

    it("多参数与解构语料的组合边界", () => {
      const destructured = buildFromSource("({ a = 1 }, [b] = []) /* => */ => a + b");
      expect(isArrowFunction(destructured)).toBe(true);

      const rest = buildFromSource("(a, ...rest) => rest.length");
      expect(isArrowFunction(rest)).toBe(true);
    });
  });

  describe("函数源码识别截断输入语料", () => {
    // 直接以原始字符串测试内部识别器（不经函数构造路径），可保留 \u 转义原文覆盖转义分支；
    // 截断与非法输入必须安全返回既定结果，不抛错、不死循环。
    it("isArrowSource 对截断输入安全返回 false", () => {
      const truncated = [
        "",
        "(",
        "(x",
        "(x =",
        "(x = 'unterminated",
        "(x = /re",
        "(x = `template",
        "/* 未闭合",
        "async",
        "async x",
        "function",
        "class",
      ];

      for (const source of truncated) {
        expect(isArrowSource(source)).toBe(false);
      }
    });

    it("isArrowSource 对截断的 \\u 转义标识符安全返回 false", () => {
      const truncatedEscapes = [
        "\\",
        "\\u",
        "\\u00",
        "\\u00g0",
        "\\u{",
        "\\u{10FFFF",
        "\\u{110000}",
      ];

      for (const source of truncatedEscapes) {
        expect(isArrowSource(source)).toBe(false);
      }
    });

    it("isArrowSource 识别原始字符串中的转义标识符", () => {
      // 原始字符串不经引擎构造，\uXXXX 与 \u{...} 转义原样保留，覆盖 readIdentifierEnd 的转义分支。
      expect(isArrowSource("\\u0061 => \\u0061")).toBe(true);
      expect(isArrowSource("\\u{61} => x")).toBe(true);
      expect(isArrowSource("a\\u0062 => a")).toBe(true);
      expect(isArrowSource("async \\u0061 => \\u0061")).toBe(true);
    });

    it("isArrowSource 对缺函数体的箭头前缀仍按源码前缀识别", () => {
      // 识别器只检测箭头语法前缀，不要求函数体完整；截断到 => 的文本同样命中。
      expect(isArrowSource("x =>")).toBe(true);
      expect(isArrowSource("(x, y) =>")).toBe(true);
    });

    it("isClassSource 对截断输入返回精确结果", () => {
      // 只识别声明头部：class 关键字后未紧跟参数括号即视为声明，即使类体截断。
      expect(isClassSource("")).toBe(false);
      expect(isClassSource("classi")).toBe(false);
      expect(isClassSource("class (")).toBe(false);
      expect(isClassSource("class")).toBe(true);
      expect(isClassSource("class /* 未闭合")).toBe(true);
    });

    it("isNativeFunctionSource 对截断占位源码安全返回 false", () => {
      const truncated = [
        "",
        "function",
        "function f(x) {",
        "function f() { [native",
        "function f() { [native code]",
        "/* */ function f() { [native code] }",
      ];

      for (const source of truncated) {
        expect(isNativeFunctionSource(source)).toBe(false);
      }
      expect(isNativeFunctionSource("function f() { [native code] }")).toBe(true);
      // 占位正则字面匹配 [native code]，括号内空格不被容忍。
      expect(isNativeFunctionSource("function f() { [ native code ] }")).toBe(false);
    });
  });
});

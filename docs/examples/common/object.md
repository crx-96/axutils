# `@axutils/common` 对象工具

本文档对应 `packages/common/src/object`，包含对象复制、JSON、缓存、计时与间隔控制、树路径和 query 工具。公共导入路径如下：

- `@axutils/common`：`deepClone`、`deepCloneFast`、`StorageUtils`、`createActionGate`、`debounce`、`throttle`、`findTreePath`、`objectToQuery`、`queryToObject`。
- `@axutils/common/object/object`：`deepClone`、`deepCloneFast`。
- `@axutils/common/object/json`：JSON 方法和 `JsonCircularReferenceError`。
- `@axutils/common/object/storage`：通用 `StorageUtils`。
- `@axutils/common/object/timing`：`createActionGate`、`debounce`、`throttle`。
- `@axutils/common/object/tree`：`findTreePath`。
- `@axutils/common/object/url`：query 方法。

按领域查找：

- [函数与并发](#间隔控制防抖与节流objecttiming)（`object/timing`：动作闸门、防抖、节流）
- [对象与树](#深拷贝deepclone)（`object/object`：`deepClone`、`deepCloneFast`；`object/tree`：`findTreePath`）
- [JSON 与 URL](#jsonobjectjson)（`object/json`、`object/url`）

基础对象工具不需要额外运行时依赖：

```bash
pnpm add @axutils/common
```

JSON 子路径与其它对象工具一样零运行时依赖。

缓存的 key 处理函数对同一完整 key 的转换结果在实例生命周期内保持稳定，remove/clear 后再次使用也沿用该结果；未提供处理器时使用 prefix + key 作为转换结果。长驻实例配合无界动态 key 需注意映射的内存留存；不同业务 key 映射到同一物理键时会互相覆盖记录。clear 只移除记录标记与命名空间匹配的条目，保留其它业务数据；内存降级后端一次取得全部键，避免随数据量产生重复全量复制。

通用 StorageUtils 使用 JSON 保存与读取值，Node StorageUtils 保存原引用，详见 [Node 缓存](https://github.com/crx-96/axutils/blob/main/docs/examples/common/node/object.md)。deepClone 的支持范围与可枚举键快照语义保持不变，数组路径优化不扩大到未支持类型。

`deepCloneFast` 是可选的快速克隆入口：对原型未被替换的密集数组、普通对象与 Date/RegExp/Map/Set 走原型直判快路径，其他输入（class 实例、跨 Realm 字面量、稀疏数组或含附加属性的数组等）自动按 `deepClone` 的严格语义处理。共享引用与循环引用通过同一 WeakMap 还原。

## 公开导出与所有合法使用方式

`@axutils/common` 根入口只聚合不需要第三方运行时依赖的对象工具。JSON 配置化工具保持在精确的 `object/json` 子路径中，同样零运行时依赖；根入口不会加载 Axios、RxJS、日期、通用加密或 Node 专用模块。以下表格覆盖 `package.json#exports` 中与对象工具有关的每个入口。

| `package.json#exports` 入口      | 运行时 API                                                                                                                                 | 命名类型                                                                                                 | 所需 peer |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | --------- |
| `@axutils/common` (`.`)          | `deepClone`、`deepCloneFast`、`StorageUtils`、`createActionGate`、`debounce`、`throttle`、`findTreePath`、`objectToQuery`、`queryToObject` | `StorageType`、`StorageKeyHandler`、`StorageOptions`、`DebouncedFunction`、`ThrottledFunction`           | 无        |
| `@axutils/common/object/object`  | `deepClone`、`deepCloneFast`                                                                                                               | 无                                                                                                       | 无        |
| `@axutils/common/object/json`    | `jsonStringify`、`jsonParse`、`jsonStringifySafe`、`jsonParseSafe`、`JsonCircularReferenceError`                                           | `JsonStringifyOptions`、`JsonParseOptions`                                                               | 无        |
| `@axutils/common/object/storage` | `StorageUtils`                                                                                                                             | `StorageType`、`StorageKeyHandler`、`StorageOptions`                                                     | 无        |
| `@axutils/common/object/timing`  | `createActionGate`、`debounce`、`throttle`                                                                                                 | `DebouncedFunction`、`ThrottledFunction`                                                                 | 无        |
| `@axutils/common/object/tree`    | `findTreePath`                                                                                                                             | 无                                                                                                       | 无        |
| `@axutils/common/object/url`     | `objectToQuery`、`queryToObject`                                                                                                           | `QueryScalar`、`QueryValue`、`QueryRecord`、`SortQueryKeysOption`、`ObjectToQueryOptions`、`QueryObject` | 无        |

ESM 的合法导入方式如下；表中没有列出的目录入口（例如 `@axutils/common/object`）没有被 `package.json#exports` 声明：

```ts
import {
  createActionGate,
  findTreePath,
  deepClone,
  StorageUtils,
  debounce,
  throttle,
  objectToQuery,
  queryToObject,
} from "@axutils/common";
import { deepClone as deepCloneFromObject } from "@axutils/common/object/object";
import {
  JsonCircularReferenceError,
  jsonParse,
  jsonParseSafe,
  jsonStringify,
  jsonStringifySafe,
} from "@axutils/common/object/json";
import { StorageUtils as StorageUtilsFromObject } from "@axutils/common/object/storage";
import {
  createActionGate as createActionGateFromTiming,
  debounce as debounceFromTiming,
  throttle as throttleFromTiming,
} from "@axutils/common/object/timing";
import { findTreePath as findTreePathFromTree } from "@axutils/common/object/tree";
import {
  objectToQuery as objectToQueryFromUrl,
  queryToObject as queryToObjectFromUrl,
} from "@axutils/common/object/url";
```

对应的 CJS `require` 方式如下：

```js
const {
  createActionGate,
  findTreePath,
  deepClone,
  StorageUtils,
  debounce,
  throttle,
  objectToQuery,
  queryToObject,
} = require("@axutils/common");
const { deepClone: deepCloneFromObject } = require("@axutils/common/object/object");
const {
  JsonCircularReferenceError,
  jsonParse,
  jsonParseSafe,
  jsonStringify,
  jsonStringifySafe,
} = require("@axutils/common/object/json");
const { StorageUtils: StorageUtilsFromObject } = require("@axutils/common/object/storage");
const {
  createActionGate: createActionGateFromTiming,
  debounce: debounceFromTiming,
  throttle: throttleFromTiming,
} = require("@axutils/common/object/timing");
const { findTreePath: findTreePathFromTree } = require("@axutils/common/object/tree");
const {
  objectToQuery: objectToQueryFromUrl,
  queryToObject: queryToObjectFromUrl,
} = require("@axutils/common/object/url");
```

公开类型只能从下表列出的入口导入。JSON 配置类型和 URL query 类型不会从根入口导出；`StorageUtils` 与计时器类型则同时从根入口和各自精确子路径导出：

```ts
import type {
  DebouncedFunction,
  StorageKeyHandler,
  StorageOptions,
  StorageType,
  ThrottledFunction,
} from "@axutils/common";
import type { JsonParseOptions, JsonStringifyOptions } from "@axutils/common/object/json";
import type {
  ObjectToQueryOptions,
  QueryObject,
  QueryRecord,
  QueryScalar,
  QueryValue,
  SortQueryKeysOption,
} from "@axutils/common/object/url";
import type {
  StorageKeyHandler as StorageKeyHandlerFromStorage,
  StorageOptions as StorageOptionsFromStorage,
  StorageType as StorageTypeFromStorage,
} from "@axutils/common/object/storage";
import type {
  DebouncedFunction as DebouncedFunctionFromTiming,
  ThrottledFunction as ThrottledFunctionFromTiming,
} from "@axutils/common/object/timing";
```

UMD 聚合包含上述浏览器侧对象工具，浏览器通过全局名访问运行时 API：

```js
const copy = AxutilsCommon.deepClone({ value: 1 });
const text = AxutilsCommon.jsonStringify({ b: 2, a: 1 }, { sortKeys: true });
const storage = new AxutilsCommon.StorageUtils();
const later = AxutilsCommon.debounce(() => console.log(text), 10);
console.log(copy, storage, AxutilsCommon.objectToQuery({ page: 1 }));
later();
```

## 深拷贝：`deepClone`

### `deepClone(value)`

递归复制原始值、数组、普通对象、`Date`、`RegExp`、`Map`、`Set`、循环引用和共享引用。只复制可枚举自有字符串/Symbol 属性；函数、自定义 class 实例（包括 `Array`、`Map` 等内建类型的子类）、TypedArray、`WeakMap`、`WeakSet`、`Promise` 等未声明支持的对象原样返回。属性描述符和非枚举属性不会复制。

返回值类型为输入类型 `T`，支持类型会解除嵌套引用；`Object.create(null)` 会保留 null 原型。

```ts
import { deepClone } from "@axutils/common";

const source = { user: { id: 1 }, tags: new Set(["common"]) };
const copy = deepClone(source);
copy.user.id = 2;
console.log(source.user.id); // 1
console.log(copy.tags instanceof Set); // true

const cyclic: { self?: unknown } = {};
cyclic.self = cyclic;
const cyclicCopy = deepClone(cyclic);
console.log(cyclicCopy.self === cyclicCopy); // true
```

### `deepCloneFast(value)`

`deepCloneFast` 的可选快路径版本，签名与返回类型相同。对原型未被替换的密集数组、普通对象（`Object.prototype` 或 `null` 原型）与 `Date`/`RegExp`/`Map`/`Set` 走原型直判与下标循环；class 实例、跨 Realm 字面量、稀疏数组、含附加属性或 Symbol 键的数组等范围外输入自动按 `deepClone` 的严格语义处理，因此总是返回可用的副本。共享引用与循环引用还原、`__proto__` 数据键、Symbol 键和 getter 求值语义与 `deepClone` 一致。

与 `deepClone` 的语义边界：`deepCloneFast` 仅按直接原型判型，原型被篡改回 `Object.prototype` 的 `Date`/`RegExp`/`Map`/`Set` 实例会按普通对象复制（内部槽数据丢失），而 `deepClone` 会按内部槽识别并克隆为对应类型——需要一致语义时使用 `deepClone`。普通对象原型限定为 `Object.prototype` 或 `null`，除 `__proto__` 访问器外不存在继承 setter，因此除 `__proto__` 键外以普通赋值写入不会触发访问器；`__proto__` 与 Symbol 键仍使用 `defineProperty` 保持键的枚举语义。

```ts
import { deepCloneFast } from "@axutils/common";

const source = { user: { id: 1 }, list: [1, 2, 3] };
const copy = deepCloneFast(source);
copy.list.push(4);
console.log(source.list.length); // 3
```

## 间隔控制、防抖与节流：`object/timing`

### `createActionGate(interval, now?)`

创建独立的同步守卫，返回 `(disabled?: boolean) => boolean`。`interval` 必须显式传入，单位为毫秒，接受非负有限数字和小数；`0` 允许同一时刻连续放行，且没有定时器的 32 位延迟上限。创建时非数字、`NaN` 或无穷抛 `TypeError`，负数抛 `RangeError`。

首次未禁用的尝试返回 `true`；距上次成功不足 `interval` 时返回 `false`，恰好达到间隔即可再次放行。`disabled` 默认为 `false`，传 `true` 时直接拒绝，不读取时钟；非布尔值同步抛 `TypeError`。被拒绝的尝试都不更新上次成功时间。守卫只判断是否放行，调用方根据结果执行操作，不会保存回调、创建定时器或安排 trailing 补执行；现有 `throttle` 仍然保留 leading + trailing 行为。

`now` 是可选的 `() => number` 毫秒时钟，默认在 `performance.now` 可调用时使用它；`performance` 缺失、为 `null`，或没有可调用的 `now` 时使用 `Date.now()`。非函数时钟在创建时抛 `TypeError`，非有限时钟结果在调用时抛 `TypeError`，时钟自身的异常原样传播，均不改变成功时间。时钟应保持单调；时间倒退时仍以原成功时间计算，直到间隔重新满足。各实例的状态独立。

```ts
import { createActionGate } from "@axutils/common/object/timing";

let time = 0;
const canAct = createActionGate(500, () => time);
console.log(canAct()); // true
time = 499;
console.log(canAct()); // false，不延长间隔
time = 500;
console.log(canAct(true)); // false，禁用不更新时间
console.log(canAct()); // true

// 应用实际调用时可省略时钟；守卫应创建一次，由同一组操作入口复用。
const canSubmit = createActionGate(500);
if (canSubmit(false)) console.log("执行本次操作");
```

### `debounce(fn, wait)`

创建 trailing 防抖函数：连续调用时只保留最后一次，停止调用 `wait` 毫秒后执行。返回包装函数的 `this` 和参数会传给 `fn`，但包装函数本身不返回回调结果。`wait` 必须是 `0` 到 `2_147_483_647` 之间的有限数字；非法类型抛 `TypeError`，负数或超过定时器上限抛 `RangeError`。实现不提供 leading、flush 或 maxWait 配置。

```ts
import { debounce } from "@axutils/common/object/timing";

const save = debounce((value: string) => {
  console.log("保存", value);
}, 100);
save("draft-1");
save("draft-2"); // 100ms 后只输出 draft-2
```

### `debounced.cancel()`

取消当前尚未执行的 trailing 调用；取消后不会再触发回调。

```ts
import { debounce } from "@axutils/common/object/timing";

const send = debounce((value: string) => console.log(value), 100);
send("待发送");
send.cancel();
```

### `throttle(fn, wait)`

创建 leading + trailing 节流函数：第一次调用立即执行，周期内调用只保留最后一次并在周期结束时补执行。`wait` 使用与 `debounce` 相同的边界校验。同步立即执行的调用返回 `fn` 的结果；被排到 trailing 阶段的调用返回 `undefined`。

```ts
import { throttle } from "@axutils/common/object/timing";

const handleScroll = throttle((top: number) => top, 100);
console.log(handleScroll(10)); // 10，立即执行
console.log(handleScroll(20)); // undefined，等待 trailing 调度
```

### `throttled.cancel()`

清除待执行的 trailing 调用并重置节流状态；下一次调用会重新立即执行。

```ts
import { throttle } from "@axutils/common/object/timing";

const refresh = throttle(() => console.log("refresh"), 100);
refresh();
refresh.cancel();
refresh(); // 重新作为一个周期的 leading 调用
```

`DebouncedFunction<T>` 和 `ThrottledFunction<T>` 是公开类型导出，只描述包装函数参数、`this`、返回值和 `cancel()`；它们不对应额外的运行时对象。

## 树节点路径：`object/tree`

### `findTreePath<T>(nodes, matches, getChildren): T[]`

从只读或可变根数组 `nodes` 开始，按数组原顺序先检查节点再深入子树，返回从根到第一个满足 `matches(node)` 的节点路径，包含目标节点。匹配后立即返回，不访问其子节点或后续分支；不是按最短路径查找。`getChildren(node)` 返回同类型的只读或可变子数组，`null`、`undefined` 或空数组表示叶节点。

结果是新数组，其中节点保持原引用；不会修改、排序或复制输入节点。空树或未找到返回 `[]`。使用显式栈遍历深树，辅助空间随树深度增长；输入应为有限无环树，回调不得在遍历期间修改输入。库不检测环，不规定节点类型、目标键或匹配规则。

根集合非数组、回调非函数，以及实际访问到的子集合既非数组也非 `null`/`undefined` 时，同步抛 `TypeError`；回调自身异常原样传播。

```ts
import { findTreePath } from "@axutils/common/object/tree";

/** 示例树节点；子节点可以缺失，表示叶节点。 */
interface Item {
  /** 调用方自己的标识。 */
  readonly id: string;
  /** 原顺序的子节点；缺失时为叶节点。 */
  readonly children?: readonly Item[];
}

const nodes: readonly Item[] = [
  { id: "root", children: [{ id: "branch", children: [{ id: "leaf" }] }] },
];
const path = findTreePath(
  nodes,
  (node) => node.id === "leaf",
  (node) => node.children,
);
console.log(path.map((node) => node.id)); // ["root", "branch", "leaf"]
console.log(
  findTreePath(
    nodes,
    (node) => node.id === "missing",
    (node) => node.children,
  ),
); // []

// 只查找可展开节点：此规则由调用方的匹配条件表达。
const expanded = findTreePath(
  nodes,
  (node) => node.id === "branch" && !!node.children?.length,
  (node) => node.children,
);
console.log(expanded.map((node) => node.id)); // ["root", "branch"]
```

应用替换时，将 `findNavigationTrail` 中原有的路由判断原样放入 `matches`，访问器使用 `node => node.children`，最后以 `.map(node => node.key)` 转为键路径。`findExpandedNavigationTrail` 则使用 `node.key === key && !!node.children?.length` 作为条件，再映射键。路由规范化、菜单结构和展开规则继续归应用所有。`useActionGate()` 可替换为 `createActionGate(500)`，原来显式传入间隔的调用保持该值；每个使用方保留原守卫的生命周期。

## URL query：`object/url`

### `objectToQuery(value, options?)`

将对象转换为不带前导 `?` 的 query 字符串。单值和数组元素通过 `URLSearchParams.append` 写入，因此数组会展开成重复 key 并保持元素顺序。默认过滤顶层及数组中的 `null`/`undefined`；保留时会按 `String(item)` 转换。`sortKeys` 只排序 key，不改变同一 key 的数组顺序。

参数：

- `value`：键为字符串、值为 `string | number | boolean | null | undefined` 或只读数组的对象。
- `options.filterNullish`：默认 `true`。
- `options.sortKeys`：不传/`false` 保持插入顺序；`true`/`"asc"` 按 Unicode 代码点升序；`"desc"` 降序；也可以传 `Array.sort` 风格比较函数。

```ts
import { objectToQuery } from "@axutils/common/object/url";

console.log(
  objectToQuery({ page: 1, tag: ["typescript", "utils"], empty: null }, { sortKeys: "asc" }),
); // empty=... 会被过滤，输出 page=1&tag=typescript&tag=utils（具体 key 顺序取决于排序）

console.log(objectToQuery({ value: null }, { filterNullish: false })); // value=null
```

### `queryToObject(value)`

解析裸 query、带 query 的相对/绝对路径或 HTTP(S) URL，返回 `Record<string, string | string[]>`。hash 及其后的片段会忽略；重复 key 按出现顺序提升为数组；没有 query 的路径返回空对象。相对路径与裸 query 在没有前导斜杠时存在歧义：问号前含 `=` 或 `&` 时优先按裸 query 处理，裸 query 的 key 若含未编码问号可加前导 `?`，例如 `??id=1` 的键为 `?id`。没有问号、等号和 `&` 时，含 `/` 的输入按路径解释；裸标志键中的斜线可写成 `%2F`。

```ts
import { queryToObject } from "@axutils/common/object/url";

const result = queryToObject("https://example.com/users?tag=a&tag=b#details");
console.log(result); // { tag: ["a", "b"] }
console.log(queryToObject("/users")); // {}
console.log(queryToObject("?q=a%20b")); // { q: "a b" }
```

`QueryScalar`、`QueryValue`、`QueryRecord`、`SortQueryKeysOption`、`ObjectToQueryOptions` 和 `QueryObject` 是公开类型导出，集中用于约束上述两个函数的输入输出。

## JSON：`object/json`

### `jsonStringify(value, options?)`

将值序列化为 JSON。无配置或仅传默认配置时走原生 `JSON.stringify`；配置化路径支持：

- `sortKeys`：`true`/`"asc"` 升序、`"desc"` 降序或自定义比较函数，只影响对象 key。内建方向按字符串的 UTF-16 码元比较；与 `objectToQuery` 按 Unicode 代码点比较不同，含代理对的 key（如 emoji 与替换字符）在两种入口下排序相反，各自保持既有行为。
- `filterNullish`：过滤对象字段中的 `null` 和 `undefined`，不删除数组元素，根值也不过滤。
- `space`：数字缩进空格数或字符串缩进。
- `onCycle`：默认/显式 `"throw"` 检测循环引用后抛 `JsonCircularReferenceError`；`"skip"` 将循环字段替换为 `null`。

无配置或仅设置 `space` 时沿用原生行为。根值为 `undefined`、Symbol 或没有可用 `toJSON` 的函数时返回 `undefined`。`BigInt` 默认抛原生 `TypeError`。配置化路径把 `BigInt`（含包装对象）写为完整的十进制 JSON 数字，例如 `9007199254740993n` 输出 `9007199254740993`。用 `JSON.parse` 读回超出安全整数范围的数字时可能丢失精度。

配置化路径按最终键序读取字段，包括 `"10"`、`"2"` 等索引键。每次遇到带 `toJSON` 的对象或函数时，读取一次转换钩子，以原值为 `this` 调用，传入所在对象的键或字符串数组下标，根键为 `""`。转换得到的 `Number`、`String`、`Boolean` 包装对象也按原生规则输出标量，例如 `Object(false)` 输出 `false`。

循环检测在 `toJSON` 转换后进行。转换消除的自引用可以正常输出，转换返回当前祖先时由 `onCycle` 决定抛错或写入 `null`。`"skip"` 产生的占位即使开启 `filterNullish` 也会保留。共享对象在每次出现时独立访问。用户 getter、`toJSON` 或比较器的异常原样传播。

```ts
import { jsonStringify } from "@axutils/common/object/json";

const text = jsonStringify(
  { z: 1, user: { name: "Ada", unused: null }, a: 2 },
  { sortKeys: true, filterNullish: true, space: 2 },
);
console.log(text);
```

### `jsonParse<T = unknown>(text, options?)`

解析 JSON 文本，非法文本抛 `SyntaxError`。配置化路径可以递归排序结果对象的键，或删除值为 `null` 的对象字段。排序会创建普通对象。枚举它的键时，数组索引键（`"0"` 到 `"4294967294"` 的规范十进制写法）总是优先按数值升序出现，其余字符串键才体现指定顺序。例如降序解析 `{"a":1,"10":2,"2":3,"b":4}` 后，`Object.keys` 返回 `["2", "10", "b", "a"]`。

类型参数 `T` 只声明预期结果类型，不会校验或转换实际数据结构。合法 JSON 即使与 `T` 不符也会正常返回，调用方需在业务边界确认字段、类型和必填项；不确定结构时可先使用默认的 `unknown`。

```ts
import { jsonParse } from "@axutils/common/object/json";

const value = jsonParse<{ a: number; nested: { b: number } }>('{"nested":{"b":2},"a":1}', {
  sortKeys: "asc",
});
console.log(value.a, value.nested.b); // 1 2
```

### `jsonStringifySafe(value, options?)`

行为与 `jsonStringify` 相同，但吞掉所有异常并返回 `null`。根值本身不可序列化时仍可能返回 `undefined`，因此返回类型是 `string | null | undefined`。适合日志、缓存等不需要区分错误原因的场景。

```ts
import { jsonStringifySafe } from "@axutils/common/object/json";

const cyclic: { self?: unknown } = {};
cyclic.self = cyclic;
console.log(jsonStringifySafe(cyclic, { onCycle: "throw" })); // null
console.log(jsonStringifySafe(undefined)); // undefined
```

### `jsonParseSafe<T = unknown>(text, options?)`

行为与 `jsonParse` 相同，但任何异常都返回 `null`。合法文本 `"null"` 的解析结果也为 `null`，调用方不能只凭返回值区分解析失败和原文就是 `null`。

本方法同样不按 `T` 做运行时结构校验；例如 `jsonParseSafe<{ ok: boolean }>("123")` 会返回数字 `123`，不会因类型不匹配而返回 `null`。`Safe` 只表示捕获解析和后处理异常，业务结构仍需由调用方校验。

```ts
import { jsonParseSafe } from "@axutils/common/object/json";

console.log(jsonParseSafe<{ ok: boolean }>("{bad json}")); // null
console.log(jsonParseSafe<null>("null")); // null，同样表示合法 JSON null
```

### `JsonCircularReferenceError`

循环引用错误类继承 `Error`，可通过 `instanceof` 区分。`path` 属性目前始终为空字符串，仅为接口兼容，不应依赖它取得实际路径。构造函数参数是可选语义上的路径文本，通常由库内部传空字符串。

```ts
import { JsonCircularReferenceError, jsonStringify } from "@axutils/common/object/json";

const cyclic: { self?: unknown } = {};
cyclic.self = cyclic;
try {
  jsonStringify(cyclic, { onCycle: "throw" });
} catch (error) {
  if (error instanceof JsonCircularReferenceError) {
    console.log(error.name, error.path); // JsonCircularReferenceError ""
  }
}
```

`JsonStringifyOptions`、`JsonParseOptions` 是公开配置接口；排序配置的类型允许 `boolean | "asc" | "desc" | ((a, b) => number)`。这些类型可从 `@axutils/common/object/json` 导入，包主入口不再重复导出 JSON API。

## 通用缓存：`object/storage`

### `new StorageUtils<Key = string>(options?)`

创建通用缓存实例。浏览器优先使用 `localStorage`，`type: "session"` 使用 `sessionStorage`；Node 或 Web Storage 不可用时，实例创建时降级到对应类型的进程内 `Map`。配额已满但已有持久数据可读时，实例继续使用 Web Storage，写入遇到配额错误会抛错，`setSafe` 返回 `false`。缓存值走 JSON 编解码，因此不支持循环引用、`BigInt`、`undefined`、函数和 Symbol。`expired` 单位为秒，小于等于 `0` 表示不过期；非有限值抛 `TypeError`。

`prefix` 用于命名空间；`key` 回调收到已经拼接前缀的 key，返回值与 `prefix` 共同确定新记录的位置。相同转换结果在不同前缀下互相隔离，同一前缀内仍可用于键名归一化。旧格式仅在记录标记和前缀匹配时读取或删除。新记录写入成功即生效，清理旧记录失败时 `setSafe` 仍返回 `true`，后续写入或删除会再次尝试清理。`type` 只能是 `"local"` 或 `"session"`。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

const storage = new StorageUtils({
  prefix: "app:",
  expired: 300,
  type: "local",
  key: (key) => key.toLowerCase(),
});
storage.set("User", { id: 1 });
console.log(storage.get<{ id: number }>("User"));
```

创建时可用字符串联合类型限定业务 key。`getPhysicalKeys` 与读写、删除方法（含对应的 `Safe` 方法）都会提供补全并检查传入的 key。省略 `Key` 时仍接受任意字符串；方法上的值类型泛型 `T` 保持独立。泛型只提供静态约束，不会校验运行时数据，也不改变 `prefix` 与 `key` 回调的处理方式。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

type CacheKey = "token" | "user";
const storage = new StorageUtils<CacheKey>({ prefix: "app:" });
storage.set("user", { id: 1 });
const user = storage.get<{ id: number }>("user");
storage.setSafe("token", "abc");
const token = storage.getSafe<string>("token");
storage.remove("user");
storage.removeSafe("token");
console.log(user?.id, token);
// storage.get("missing"); // 类型错误：key 必须是 "token" 或 "user"
```

### `storage.getPhysicalKeys(key)`

返回只读元组 `readonly [current: string, legacy: string]`。`current` 是 `set` 实际写入的 v2 键，`legacy` 是 `get` 回退读取、`set` 和 `remove` 按归属清理旧记录时使用的键。查询只计算键名，不读取、写入或删除存储记录。配置了 `key` 回调时，同一实例对每个业务键复用首次成功转换的结果。回调抛出的异常会同步传给调用方。

实例使用 `localStorage` 后端时，可用 `localStorage.getItem(current)` 检查原始持久化记录。监听共享同一 `localStorage` 的其他页面变更时，可用两个物理键匹配 `storage` 事件，再用业务键读取有效值。各页面须使用相同的 `prefix`；如自定义了 `key` 回调，同一业务键在各页面也须得到相同的转换结果。原生 `localStorage.clear()` 触发的事件中 `key` 为 `null`，需要一并处理。参见 [MDN 的 storage 事件说明](https://developer.mozilla.org/en-US/docs/Web/API/Window/storage_event)。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

const storage = new StorageUtils({ prefix: "app:" });
const [current, legacy] = storage.getPhysicalKeys("user");
window.addEventListener("storage", (event) => {
  if (event.storageArea !== localStorage) return;
  if (event.key === current || event.key === legacy || event.key === null) {
    console.log(storage.get("user"));
  }
});
```

### `storage.set<T>(key, value, expired?)`

写入缓存。单次 `expired` 覆盖构造配置；小于等于 `0` 永不过期。值中出现非有限数字（`NaN`、`Infinity`、`-Infinity`）、`undefined`、函数或 Symbol（包括嵌套字段/数组项）会抛 `TypeError`；循环引用、`BigInt` 等 JSON 不可表示值也会抛错；过期绝对时间超出安全整数范围抛 `RangeError`。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

const storage = new StorageUtils({ prefix: "demo:" });
storage.set("token", { value: "abc" }, 60);
```

### `storage.get<T>(key)`

读取并 JSON 解码缓存；不存在、命名空间不匹配、过期或数据损坏时返回 `null`。过期条目会在读取时删除。类型参数只用于调用方声明预期结构，不会运行时校验。

损坏记录包括缺失业务值或元数据字段，以及到期时间不是安全整数毫秒时间戳的情况。损坏记录视为未命中，不返回 `undefined`，也不在读取时删除原始字符串。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

const storage = new StorageUtils();
storage.set("user", { id: 1 });
const user = storage.get<{ id: number }>("user");
console.log(user?.id); // 1
```

### `storage.remove(key)`

删除一个缓存条目；条目不存在时也不会抛异常。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

const storage = new StorageUtils();
storage.set("temporary", true);
storage.remove("temporary");
console.log(storage.get("temporary")); // null
```

### `storage.clear()`

只清理当前实例 `prefix` 命名空间下的条目，不调用底层 `Storage.clear()`，因此不会删除其他业务数据。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

const app = new StorageUtils({ prefix: "app:" });
const other = new StorageUtils({ prefix: "other:" });
app.set("a", 1);
other.set("b", 2);
app.clear();
console.log(app.get("a")); // null
console.log(other.get("b")); // 2
```

### `storage.getSafe<T>(key)`

安全读取版本。捕获 `get` 的任何异常并返回 `null`；成功时返回缓存值或未命中的 `null`。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

const storage = new StorageUtils();
const value = storage.getSafe<{ ok: boolean }>("possibly-invalid");
console.log(value); // null（未命中或读取失败）
```

### `storage.setSafe<T>(key, value, expired?)`

安全写入版本。成功返回 `true`；序列化、过期值校验或底层存储失败返回 `false`，不会抛异常。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

const storage = new StorageUtils();
const ok = storage.setSafe("valid", { id: 1 });
const rejected = storage.setSafe("invalid", { value: undefined });
console.log(ok, rejected); // true false
```

### `storage.removeSafe(key)`

安全删除版本。成功返回 `true`，底层删除失败返回 `false`。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

const storage = new StorageUtils();
console.log(storage.removeSafe("temporary")); // true
```

### `storage.clearSafe()`

安全清空版本。成功返回 `true`，底层清理失败返回 `false`。

```ts
import { StorageUtils } from "@axutils/common/object/storage";

const storage = new StorageUtils({ prefix: "app:" });
console.log(storage.clearSafe()); // true
```

`StorageType`、`StorageKeyHandler`、`StorageOptions` 是公开类型导出。通用 `StorageUtils` 的完整类型可从 `@axutils/common` 或 `@axutils/common/object/storage` 导入；Node 专用缓存见 [Node.js 缓存文档](https://github.com/crx-96/axutils/blob/main/docs/examples/common/node/object.md)。

# @axutils/common

`@axutils/common` 是 `axutils` monorepo 的公共工具包，提供类型与格式校验、对象处理、HTTP、日期时间、摘要转换等常用能力。

## 兼容性

- 包消费运行时：`Node.js >= 18.0.0`
- Node 同一进程的 `import` 和 `require` 共享存储和错误类。日期入口按调用方的模块格式加载 `date-fns`，保留通过 `setDefaultOptions` 设置的语言和周规则。浏览器打包使用原生 ESM，支持按需导入、动态导入和 tree shaking。
- Promise 和 RxJS HTTP 入口提供 ESM/CJS 声明，可在使用 `@types/node@18` 的纯 Node 工程中启用严格声明检查，支持传入 Axios 的原始实例。在 Node ESM 中需要复用应用配置的 Axios defaults 或拦截器时，通过 `axiosInstance` 传入该实例。
- 浏览器 UMD 单文件附带本包和内置依赖的许可正文，发布包另提供 `dist/THIRD-PARTY-LICENSES.json`。
- Node 专属实现使用显式 `/node` 子路径；根入口不要求安装第三方运行时依赖

## 安装

```bash
pnpm add @axutils/common
```

部分功能使用可选 peer 依赖。请在对应的详细文档中查看所需依赖、安装命令、导入方式和完整方法示例。

## 详细文档

按领域查找；`./object/*` 的历史子路径名在括号内标注对应入口，链接直达文档对应段落。

| 领域                | 能力                                                                           | 文档                                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| 类型守卫与环境      | 类型判断、格式校验、平台判断                                                   | [check.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/check.md#类型判断checktype)                |
| 函数与并发          | 防抖、节流、动作闸门（`object/timing`）                                        | [object.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/object.md#间隔控制防抖与节流objecttiming) |
| 对象与树            | `deepClone`、`deepCloneFast`、`findTreePath`（`object/object`、`object/tree`） | [object.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/object.md#深拷贝deepclone)                |
| JSON 与 URL         | 配置化序列化与解析、query 互转（`object/json`、`object/url`）                  | [object.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/object.md#jsonobjectjson)                 |
| 缓存（通用）        | `StorageUtils` JSON 存储与过期（`object/storage`）                             | [object.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/object.md#通用缓存objectstorage)          |
| 缓存（Node 进程内） | 原引用存储，不跨进程持久化                                                     | [node/object.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/node/object.md)                      |
| 颜色                | RGB 混色                                                                       | [color.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/color.md)                                  |
| 加密与编码          | 浏览器与通用环境的摘要、Hex/Base64                                             | [crypto.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/crypto.md)                                |
| 加密与编码（Node）  | 原生 `node:crypto` 后端                                                        | [node/crypto.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/node/crypto.md)                      |
| 日期与时间          | 日历、时长与时区                                                               | [date.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/date.md)                                    |
| HTTP（Promise）     | Axios 客户端、取消与去重                                                       | [axios.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/axios.md)                                  |
| HTTP（RxJS）        | Observable 客户端与订阅生命周期                                                | [rxjs.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/rxjs.md)                                    |
| UMD 浏览器接入      | 全局名 `AxutilsCommon`                                                         | [umd.md](https://github.com/crx-96/axutils/blob/main/docs/examples/common/umd.md)                                      |

## 仓库

- [项目主页](https://github.com/crx-96/axutils)
- [问题反馈](https://github.com/crx-96/axutils/issues)

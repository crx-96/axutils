# axutils

`axutils` 是一个以 `@axutils/*` 命名空间组织的 TypeScript 工具库 monorepo，当前先提供首个子包 `@axutils/common`。

## 已有子包

- [@axutils/common](./packages/common/README.md)

## 功能领域导航

`@axutils/common` 按领域组织的完整导航见 [common 包 README](./packages/common/README.md#详细文档)；常用直达：

- 类型守卫与环境（类型判断、格式校验、平台判断）：[check.md](./docs/examples/common/check.md)
- 对象与树、JSON 与 URL、缓存、函数与并发：[object.md](./docs/examples/common/object.md)
- 日期与时间：[date.md](./docs/examples/common/date.md)
- HTTP（Promise / RxJS）：[axios.md](./docs/examples/common/axios.md)、[rxjs.md](./docs/examples/common/rxjs.md)

## 文档

- [开发与验证](./docs/development.md)
- [编码与审查规范](./docs/coding-standards.md)
- [架构与兼容契约](./docs/architecture.md)
- [工具与环境排查](./docs/troubleshooting.md)
- [发布流程](./docs/releasing.md)

根目录安装、检查、测试、构建与发布命令统一维护在 [开发总览](./docs/development.md) 中。

## 仓库信息

- 仓库地址：<https://github.com/crx-96/axutils>
- 问题反馈：<https://github.com/crx-96/axutils/issues>

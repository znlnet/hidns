# HiDNS 服务商与开发参考

[返回中文首页](README.md) · [SQLite 部署与首次安装](README.md#install) · [本分支改动](README.md#changes)

## 记录模型说明

- DNS 记录仍保留通用 `line` 字段以兼容历史逻辑。
- 对于 Cloudflare，请使用请求/响应中的服务商专用字段：
  - `cloudflare.proxied`: 代理开关（`true` = 代理，`false` = 仅 DNS）
  - `cloudflare.proxiable`: 当前记录类型是否支持代理
- Cloudflare 创建/更新的优先级：
  - 如果提供 `cloudflare.proxied`，则优先使用
  - 否则回退到 `line`（`'1'` = 代理，`'0'` = 仅 DNS）

## 添加新的 DNS 服务商

提供商是类驱动适配器，按目录落地、在 `registry.ts` 声明，**不存在** `DnsHelper.ts` 里的 switch / `DNS_PROVIDERS` 映射表。完整规范见 [`root.ai.md`](root.ai.md) §DNS提供商适配器，要点：

1. **实现适配器**：`server/src/lib/dns/providers/<name>/` 下建 `adapter.ts`（实现 `DnsAdapter`，继承 `providers/common.ts` 的 `BaseAdapter`）、`auth.ts`、`index.ts`。
2. **HTTP 必须走代理通道**：`requestJson` / `requestXml`（`providers/http.ts`）或 `fetchWithFallback`。**禁止原生 `fetch`**，代理环境下会挂死。
3. **注册定义**：在 `providers/registry.ts` 的 `PROVIDERS` 中补齐名称、能力位、`ProviderConfigField[]`、`lineSource` + `defaultLine`、`capabilities.redirect`；适配器类在 `providers/index.ts` 具名导出，装配由 `registry.ts` 的 `adapterFactory` 负责。
4. **守约**：`RecordId` 必须是上游真实 ID（或 `null`，不得用 `'success'`/`0` 兜底）；`getRecordLines()` 失败必须抛错；能力位必须在执行点校验（§DNS接口定义 2.1–2.3）。
5. **契约测试**：`server/src/lib/dns/__tests__/adapter-contract.test.ts`、`line-normalizer.test.ts` 必须通过（校验 `DEFAULT_LINE` 与 registry 的 `defaultLine` 一致）。
6. **前端不用改**：账户表单由 `ProviderConfigField[]` 生成，客户端没有硬编码的提供商列表。

适配器需要实现 `DnsAdapter` 接口：

```typescript
interface DnsAdapter {
  check(): Promise<boolean>;
  getDomainList(...): Promise<PageResult<DomainInfo>>;
  getDomainRecords(...): Promise<PageResult<DnsRecord>>;
  addDomainRecord(...): Promise<string | null>;
  updateDomainRecord(...): Promise<boolean>;
  deleteDomainRecord(...): Promise<boolean>;
  setDomainRecordStatus(...): Promise<boolean>;
  // ...
}
```

## 服务商标识

账户创建和更新时使用服务商注册表中的内部类型。完整列表、字段、权限及别名以[当前注册表](server/src/lib/dns/providers/registry.ts)和 [API 文档](docs/api.md) 为准。

## 技术栈

**后端:**
- Node.js ≥ 24.22.1 + TypeScript
- Express.js
- SQLite（Node.js 内置 `node:sqlite`，需 Node 24）、MySQL (mysql2)、PostgreSQL (pg)
- JWT 认证
- Swagger/OpenAPI 文档
- node-cron / node-schedule: 定时任务调度
- nodemailer: 邮件发送
- @simplewebauthn/server: WebAuthn 支持
- otplib: TOTP 生成校验
- HTTP 客户端：原生 `fetch` + `server/src/lib/proxy-http.ts`（无 axios）

**前端:**
- React 19 + TypeScript
- Vite 8
- TailwindCSS v3.4
- React Router 7
- @tanstack/react-query 5
- lucide-react（唯一图标集，不引入 UI 组件库）
- react-hook-form: 表单管理
- zod: 数据验证
- date-fns: 日期处理
- clsx / tailwind-merge: CSS 类名合并

## 许可证

GPL-3.0，详见 [LICENSE](LICENSE)。

## 语言策略

界面**只有简体中文**。i18next 相关依赖与 `client/src/i18n/**`、`client/src/pages/**` 已在 2026-10 前端重构中全部删除——没有语言切换器、没有 `resources` 映射、没有待翻译的键。

- 文案位置：`client/src/copy/zh-CN.ts` 与各 `client/src/features/<domain>/` 模块内部。
- 新增语言目前不是受支持的贡献路径；重新引入 i18n 框架属于架构变更，`root.ai.md` §客户端架构 明确禁止。

## 提交 PR

新增提供商、接口或表结构前，先读 [`root.ai.md`](root.ai.md)：它是唯一的工程规范。提交信息按 §提交信息格式 写（首行 `type(scope): 描述`，正文 `详细描述：` 分段）。


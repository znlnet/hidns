# HiDNS 安全加固与自用发行版设计

## 目标

在 `znlnet/hidns` 中建立可持续维护的自用版本：保留上游所有 DNS Provider 和现有功能，先修复已确认的安全问题，降低供应链和容器部署风险，并为后续简体中文优先与功能优化保留上游同步能力。

## 使用场景

单用户/自用部署，通过 Docker Compose 管理阿里云、腾讯云 DNSPod、Cloudflare 及其他 DNS 服务商账号。DNS 凭据属于高价值秘密，不能暴露给非授权用户、浏览器或第三方服务。

## 目标范围（第一阶段）

- 修复 PR 检查工作流中 PR 标题/正文及分支名被内联到 Shell 的脚本注入风险。
- 修复账号详情 API 对 provider hidden config 字段的回传问题。
- 将 SEA 自动更新改为显式 opt-in，默认关闭；安装系统服务时也默认关闭。
- 将自动更新仓库指向 `znlnet/hidns`，避免 Fork 版本默认追踪上游发行版。
- Docker 构建使用冻结 lockfile 和明确的 Node 24.22.1 基础镜像版本。
- Docker Compose 默认仅绑定 loopback，强制配置 JWT_SECRET，使用本仓库源码构建镜像，并收紧容器权限。
- 为每项修复增加回归测试或 CI 验证，并记录审计发现与未解决风险。

## 非目标（第一阶段）

- 不移除或替换任何 DNS Provider。
- 不重写 DNS 统一接口、数据库层或认证系统。
- 不在没有迁移方案与密钥轮换策略的情况下直接改变数据库中 DNS 凭据的存储格式。
- 不把未经审计的上游 Docker 镜像作为生产部署来源。
- 不直接修改 `main`；所有改动在独立分支进行，完成测试后通过 Pull Request 审阅。

## 设计决策

### Git 与发布

- 上游：`HiPM-Tech/HiDNS`。
- 自有仓库：`znlnet/hidns`。
- 开发分支：`security/hardening-2026-12`。
- `main` 保持不变，先通过分支和 CI 验证。

### PR 工作流输入安全

- 不将 PR 标题、正文、分支名直接插入 run 脚本。
- 原始事件字段通过 step/job 环境变量传递。
- 多行正文使用 base64 在 job output 中传输，避免 delimiter 注入。
- 在消费端从环境变量解码，并使用 printf 输出。
- git fetch 使用环境变量传递 base ref。

### 隐藏凭据字段

- 账号列表与详情 API 使用同一隐藏字段过滤逻辑。
- 无论管理员是否开启“显示 DNS 凭据”，声明为 hidden 的服务端会话字段都不返回。
- 增加管理员开启明文查看时的详情 API 回归测试。

### 自动更新

- SEA 自动更新默认关闭，只有显式传入 `-u on` 才启用。
- 安装系统服务时不再隐式添加 `-u on`。
- Fork 的更新检查目标改为 `znlnet/hidns`。
- 由于目前自动更新下载链路没有签名/摘要校验，显式开启前仍应只使用受控发布流程；本阶段不宣称该更新器已具备供应链完整性验证。

### Docker

- Builder 与 runtime 使用 `node:24.22.1-alpine`。
- pnpm 安装使用 `--frozen-lockfile`。
- 镜像内应用以非 root 的 `node` 用户运行，持久化数据目录归 node 用户所有。
- Compose 从当前仓库构建镜像，不拉取上游 `latest`。
- 端口只发布到 `127.0.0.1:3001`，供本机 Nginx/Nginx Proxy Manager 反向代理。
- 强制从部署目录 `.env` 提供至少 32 字符的 JWT_SECRET。
- 使用 `no-new-privileges`、drop capabilities、只读根文件系统和临时目录 tmpfs；数据卷保持可写。
- 部署文档说明 bind mount 的 data 目录权限和 HTTPS 反向代理要求。

## 安全审计观察与已知限制

- 已检查仓库文件树、Dockerfile、Compose、PR 工作流、账号路由、认证中间件、JWT、API Token、Provider 注册表、部分 Provider auth 模块及自动更新模块。
- 已确认账号详情 GET 路由未像列表路由一样调用 `stripHiddenConfig`；管理员开启明文查看时可能回传 provider 声明的隐藏会话字段。
- 已确认 PR 检查工作流把 PR 标题/正文和 base ref 插入 Shell 命令上下文，需修复。
- 自动更新器会从 GitHub Releases 获取资产并替换 SEA 可执行文件，但没有校验发布签名或 SHA256；本阶段通过默认关闭降低暴露，不把它描述为已完成完整性验证。
- DNS Provider 凭据目前以 JSON config 形式写入数据库；列表/详情 API 有掩码处理，但静态仓库审计尚未确认数据库静态加密。改变存储格式会涉及跨 SQLite/MySQL/PostgreSQL 的迁移、密钥备份和旧数据回滚，列为下一阶段专项设计。
- 静态代码审计不能证明不存在所有后门；还需依赖完整测试、依赖审计、运行时出口观察和发布产物复核。

## 验收标准

- 新增账号详情隐藏字段测试通过。
- PR 检查工作流不再将不可信 PR 文本内联进 Shell。
- SEA 自动更新在默认参数下关闭，显式 `-u on` 才打开。
- Dockerfile 能以冻结依赖构建，镜像以非 root 用户运行。
- Compose 校验通过；端口绑定 loopback，JWT_SECRET 缺失时启动失败。
- server lint、typecheck、unit tests、node tests、client lint/build/test 及 Docker build 由 CI 验证。
- 安全审计报告明确列出已修复项、未修复项和不能证明的事项。

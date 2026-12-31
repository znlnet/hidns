# HiDNS 安全审计与加固记录

- 仓库：`znlnet/hidns`
- 上游：`HiPM-Tech/HiDNS`
- 审计基线：`main` commit `1774844a78599e003f7f10af944e733187d3e257`
- 加固分支：`security/hardening-2026-12`
- 审计方式：GitHub API 只读源码检查、关键模块人工静态审阅；尚未在隔离环境执行完整构建、依赖安装、动态流量观察或渗透测试。

## 执行摘要

本次检查**没有发现足以认定为恶意后门的代码证据**。但这不等于证明整个项目不存在后门：当前审计没有对所有 Provider 文件、所有 1,730 个仓库条目、全部依赖源码及运行时网络流量完成穷尽检查。

已确认并在本分支修复/缓解的项目：

1. PR 检查工作流将外部 PR 标题、正文和 base ref 插入 Shell 脚本，存在脚本注入风险。
2. 账号详情 API 在管理员开启凭据明文显示时，没有剔除 Provider 声明为 hidden 的会话字段，可能泄露会话 Cookie。
3. SEA 自动更新默认开启，且下载发布资产后没有校验签名或摘要。
4. Docker Compose 将端口绑定所有宿主机网卡，且没有强制设置 JWT_SECRET。
5. Docker 构建使用浮动 Node 镜像标签和非冻结依赖安装。
6. pnpm workspace 允许 `@scarf/scarf` 安装脚本执行；该包用于可选安装期分析统计。

## 已确认问题

### H-01：PR 元数据 Shell 注入

- 严重程度：高
- 位置：`.github/workflows/pr-checks.yml`
- 证据：PR title/body 曾直接插入 `run:` 脚本变量；base_ref 也直接拼进 git 命令。攻击者可通过提交恶意 PR 元数据影响 CI shell 解释。
- 修复：将 title/body base64 编码后作为 job output 传递，在消费步骤通过环境变量解码；base_ref、title、body、author、branch 均经环境变量传入脚本；PR 正文多行内容不再使用可碰撞的输出 delimiter。
- 状态：已在分支修复，等待 GitHub Actions 验证。

### H-02：Provider hidden 会话字段在账号详情接口泄露

- 严重程度：高
- 位置：`server/src/routes/accounts.ts` 的 `GET /:id`
- 证据：账号列表接口使用 `stripHiddenConfig`，详情接口原先直接序列化全部 config。对于声明 `hidden: true` 的字段（例如服务端维护的 session cookie），管理员开启普通 DNS 凭据显示时可能被返回。
- 修复：详情接口现在先通过 `parseConfigRecord` 解析，再通过 `stripHiddenConfig` 剔除 Provider hidden 字段，最后才应用普通凭据显示策略；增加回归测试覆盖管理员显示凭据时 hidden sessionCookie 仍不可见。
- 状态：代码与测试已提交到分支，等待测试执行。

### H-03：SEA 自动更新无完整性校验

- 严重程度：高（仅影响 SEA 自动更新路径）
- 位置：`server/src/service/autoUpdater.ts`、`server/src/app.ts`
- 证据：更新器从 GitHub Releases 获取资产并下载后替换当前可执行文件；没有校验发布签名或 SHA256。更新源最初固定为上游项目。
- 修复/缓解：自动更新改为显式 opt-in；默认不启用，安装系统服务时也默认写入 `-u off`；更新检查目标改为 `znlnet/hidns`。
- 未解决：显式启用更新时仍没有签名/摘要验证。因此在该功能完成供应链校验前，不建议启用 `-u on`。
- 状态：默认风险已降低；完整性验证仍未完成。

### H-04：Docker Compose 生产默认值暴露面过大

- 严重程度：高
- 位置：`docker-compose.yml`
- 证据：原端口映射为 `3001:3001`，会监听所有宿主机接口；没有显式要求 JWT_SECRET。
- 修复：端口仅绑定 `127.0.0.1:3001`；强制通过 Compose interpolation 提供 JWT_SECRET；默认 COOKIE_SECURE=true、TRUST_PROXY=1；从当前源码构建镜像；增加只读根文件系统、tmpfs、drop capabilities、no-new-privileges 和 init。
- 状态：配置已更新，等待 Docker Compose 校验和实际容器启动测试。
- 运维注意：需要 HTTPS 反向代理；如果数据目录由 root 创建，应先将其 owner 调整为容器 node 用户（默认 UID/GID 1000）。

### M-01：Docker 构建依赖与基础镜像不固定

- 严重程度：中
- 位置：`Dockerfile`
- 证据：原先使用 `node:24-alpine` 浮动标签及 `pnpm install --no-frozen-lockfile`。
- 修复：基础镜像改为 `node:24.22.1-alpine`，依赖安装改为 `pnpm install --frozen-lockfile`，最终运行阶段切换为非 root 的 node 用户。
- 状态：代码已更新，等待镜像构建验证。

### M-02：可选安装期分析脚本

- 严重程度：低（遥测/隐私，不是后门证据）
- 位置：`pnpm-workspace.yaml`、`Dockerfile`
- 证据：`swagger-ui-dist` 依赖 `@scarf/scarf`，原 workspace 显式允许其构建/安装脚本。
- 修复：将 `@scarf/scarf` 的 allowBuilds 设为 false，并在 Docker 构建与运行阶段设置 `SCARF_ANALYTICS=false`。
- 状态：代码已更新，等待冻结 lockfile 构建验证。

## 未解决的重要风险

### R-01：DNS Provider 凭据数据库静态存储

账号创建/更新路径将 Provider config 序列化为 JSON 保存到数据库。当前检查到 API 响应存在掩码机制，但这不等于数据库静态加密。

风险：如果 SQLite 文件、数据库备份或主机磁盘泄露，攻击者可能取得 DNS API 凭据。

建议单独实施凭据加密迁移：
- 使用独立的 `HIDNS_ENCRYPTION_KEY`，不得复用 JWT_SECRET。
- 使用 AES-256-GCM，并为每条记录生成唯一随机 nonce 与认证标签。
- 明确版本化密文格式，支持旧明文逐条迁移、失败回滚和密钥轮换。
- 密钥只通过部署 Secret 注入，不写入数据库、日志或仓库。
- 在 SQLite/MySQL/PostgreSQL 三种后端分别测试迁移与恢复。
- 先提供备份/恢复工具与只读演练，再默认启用加密。

本次没有贸然改变数据库凭据格式，以免未完成跨数据库迁移和恢复测试就导致用户 DNS 凭据不可读。

### R-02：自动更新发布资产签名验证

目前已通过默认关闭降低风险，但显式启用更新器仍应先验证可信发布者签名或可信 SHA256 清单。仅从同一个 GitHub Release API 同时下载二进制和摘要文件，不足以抵御发布账号或仓库供应链被攻陷。

### R-03：全量 Provider 网络行为审查未完成

已检查 Provider 注册表、统一网络请求 helper、Cloudflare、阿里云、DNSPod 的代表性认证/适配代码，以及部分其他服务模块。尚未逐个完整审阅全部 Provider 的所有 API 路径、重定向行为、依赖和日志内容；不能据此保证每个 Provider 都没有异常数据流。

### R-04：运行时网络出口未观察

未在隔离容器内启动应用并观察 DNS/HTTP/TLS 出口，因此不能对所有运行时外连作最终判断。产品本身需要访问各 DNS 服务商 API、用户配置的代理、邮件/Telegram/Webhook 通知、WHOIS/RDAP 数据源等；这些属于预期外连，但生产部署应按实际启用功能限制出口。

## 当前结论

- 后门结论：在已检查范围内未发现可直接认定为恶意后门的证据；不是全量、动态或形式化证明。
- 已修复：PR workflow shell injection、账号详情 hidden 字段泄露、Docker 默认暴露与依赖构建配置。
- 已缓解：SEA 自动更新默认关闭。
- 待后续专项：DNS 凭据静态加密、自动更新签名验证、全量 Provider 网络出口审查。
- 验证状态：GitHub Actions 与 Docker 构建结果尚待运行；在 CI 全绿前不应把此分支作为生产发布版本。

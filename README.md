<div align="center">
  <img src="client/public/logo.svg" width="72" alt="HiDNS">
  <h1>HiDNS · DNS 聚合管理平台</h1>
  <p>用一个中文控制台管理多个服务商的域名、解析记录和团队权限。</p>
  <p><strong>单容器部署</strong> · <strong>默认 SQLite</strong> · <strong>Linux AMD64</strong> · <a href="LICENSE">GPL-3.0</a></p>
  <p><a href="#install">快速部署</a> · <a href="#setup">首次登录</a> · <a href="#changes">本分支改动</a> · <a href="#backup">备份与回滚</a> · <a href="#faq">排查问题</a></p>
</div>

这是 [HiPM-Tech/HiDNS](https://github.com/HiPM-Tech/HiDNS) 的自托管分支。前端、API 和 SQLite 在同一容器内运行。新安装只需一个可写目录，不需要部署 MySQL、PostgreSQL 或 Redis。已有外部数据库的实例请保留原配置，升级不会自动把数据迁到 SQLite。

| 你想做什么 | 在哪里操作 |
| --- | --- |
| 同时管理 Cloudflare、DNSPod、阿里云、Dynadot 等账户 | 在「DNS 账户」新增账户，在「域名」查看对应记录。支持范围见[服务商注册表](server/src/lib/dns/providers/registry.ts) |
| 管理 A、AAAA、CNAME、MX、TXT 等记录 | 进入「域名」选择目标域名。线路、代理开关和记录类型取决于服务商 |
| 跟踪可用性和过期情况 | 打开「服务监控」「NS 监控」或「域名续期」 |
| 让同事或脚本只操作指定域名 | 用「团队」共享资源，在「API 令牌」限制范围和有效期，管理员可查「审计日志」 |
| 保护管理入口 | 在「安全」配置二次验证或通行密钥。对接统一登录可参考[认证说明](docs/architecture/authentication.md) |

<a id="install"></a>
## 快速部署

本次镜像为 `znle/hidns:sha-74b563e46d6b`，对应[源码 74b563e](https://github.com/znlnet/hidns/tree/74b563e46d6b75c846631f56af6396396668c563)。[查看 Docker Hub 标签](https://hub.docker.com/r/znle/hidns/tags)。

下面以 **Linux x86-64、Docker Engine 和 Compose v2** 为例。请先准备 Bash、curl、OpenSSL 和有权使用 Docker 的账号。以下命令在一台新主机上执行。升级已有实例请直接看[备份与回滚](#backup)。

### 1. 下载部署文件

[镜像版 Compose](docker-compose.hub.yml) 只拉取指定镜像。源码目录中的 [docker-compose.yml](docker-compose.yml) 使用本机构建的 `hidns:local`，两者选一种即可。

```bash
docker compose version &&
mkdir -m 700 "$HOME/hidns" &&
cd "$HOME/hidns" &&
curl -fsSL https://raw.githubusercontent.com/znlnet/hidns/20c85a5e55dc2bece4eb1304344114409b3dce6f/docker-compose.hub.yml -o compose.yaml
```

以下命令均在 `$HOME/hidns` 下运行。若目录已存在，先核实内容，避免覆盖已有配置。使用私有镜像时先执行 `docker login`，使用有读取权限的账号。服务器部署不需要 GitHub Actions 使用的发布令牌。

### 2. 准备密钥和数据目录

```bash
cd "$HOME/hidns"
umask 077
( set -eC
  secret=$(openssl rand -hex 32)
  printf 'JWT_SECRET=%s\n' "$secret" > .env
)
sudo install -d -m 700 -o 1000 -g 1000 data
```

`set -C` 会阻止覆盖现有的 `.env`。上述目录权限适用于普通 Linux Docker，容器进程以 UID 1000 运行。使用 rootless Docker 或用户映射时，以实际映射后的 UID 为准。

### 3. 选择访问方式并启动

**正式使用**时保留默认设置，通过同机 HTTPS 反向代理访问，参考[反向代理](#proxy)。默认只监听宿主机 `127.0.0.1:3001`，其他机器无法直接打开这个端口。

**先在本机试用**时，可以在首次启动前向新建的 `.env` 追加下面两行。它们只适用于本机直连或 SSH 隧道。切换到 HTTPS 时删除这两行并重建容器。

```bash
printf 'COOKIE_SECURE=false\nTRUST_PROXY=false\n' >> .env
```

启动服务并查看状态。

```bash
docker compose config --quiet
docker compose pull
docker compose up -d --wait --wait-timeout 120
docker compose ps
curl -fsS http://127.0.0.1:3001/api/init/status
```

如果 Docker 跑在另一台 Linux 服务器上，在**自己的电脑**执行下方命令并保持连接。将 `user@server` 换成 SSH 账号和主机地址。

```bash
ssh -N -L 13001:127.0.0.1:3001 user@server
```

<a id="setup"></a>
## 首次登录

| 访问方式 | 安装向导 |
| --- | --- |
| 同机浏览器 | <http://127.0.0.1:3001/setup> |
| 上面的 SSH 隧道 | <http://127.0.0.1:13001/setup> |
| 已配置 HTTPS | 在实际域名后加 `/setup` |

> 首次安装没有默认管理员。请限制入口，确保只有你可以访问安装向导，建好账号后再开放给团队。

1. **数据库**。保留预选的 SQLite 和 `/app/data/hidns.db`，点击「测试连接」，看到「连接可用」后点「下一步」。若提示已有数据，先核实挂载目录，不要点「重置并初始化」。
2. **管理员**。填写用户名、邮箱和两次密码。用户名为 3–20 位字母、数字或下划线。请使用独立的强密码，点击「创建并完成」。
3. **验证登录**。点击「前往登录」，使用刚创建的账号进入仪表盘。在「安全」配置二次验证，妥善保管恢复码。
4. **接入域名**。选择「DNS 账户 → 新增账户」，按表单填入服务商凭据。先用限定到测试域名的最小权限令牌，核对「域名」列表和现有记录，再修改线上解析。

安装后可重启一次核对持久化。

```bash
docker compose restart hidns
docker compose up -d --wait --wait-timeout 120
curl -fsS http://127.0.0.1:3001/api/init/status
```

返回值的 `data.initialized`、`data.hasUsers`、`data.dbReachable` 应全部为 `true`。安装前 `initialized=false` 是正常状态。容器显示 `healthy` 仅表示状态接口返回 HTTP 200，仍要检查这三个字段。

<a id="changes"></a>
## 本分支改了什么

相对上游基线 [1774844](https://github.com/znlnet/hidns/commit/1774844a78599e003f7f10af944e733187d3e257)，保留简体中文界面和现有 DNS 适配器。详细差异见 [PR #1](https://github.com/znlnet/hidns/pull/1/files) 和[审计记录](SECURITY_AUDIT.md)。

| 范围 | 改动 | 对现有部署的影响 |
| --- | --- | --- |
| Docker 部署 | 区分镜像版和本地版 Compose。容器以非 root 用户运行，根文件系统只读，移除额外能力，临时文件写入内存盘 | 确认 UID 1000 可以读写数据目录。默认端口只绑定回环地址 |
| SQLite | 沿用向导默认的 SQLite，增加默认路径检查、跨进程持久化和重连测试 | 空目录即可安装。保留整个 `data` 目录及隐藏文件，避免重建后丢失配置 |
| 账户与令牌 | 服务商隐藏字段不再返回。API 令牌和团队只读成员查看的是掩码。创建和编辑令牌时统一校验域名权限，改名保留原有效期 | 复查旧令牌的域名范围，历史空白名单可能代表全部域名 |
| 代理与会话 | 按可信代理跳数处理客户端地址、协议和主机。Compose 要求显式提供 JWT 密钥 | 直连和反代配置不同。保留原密钥，变更密钥会使旧会话失效 |
| 构建与发布 | 冻结依赖，排除本地密钥、数据库和构建缓存。新增 `build.sh --test`，发布流程先测试、再推送并比对摘要 | 镜像按源码提交号标记。不会随普通分支提交覆盖 `latest` |
| 独立可执行版 | 默认关闭自动更新。主动开启后校验版本、平台、文件长度和 SHA-256 | Docker 部署仍通过拉取镜像更新。摘要校验不提供独立发布者签名 |

**数据保护范围**　API 掩码只控制显示。数据库中的 DNS 服务商凭据尚未单独加密，请限制数据库、备份和主机的访问权限。不要把 `.env`、`data`、真实令牌或未脱敏日志上传到仓库。

<a id="proxy"></a>
## 反向代理与配置

| 配置 | 镜像版默认值 | 用途 |
| --- | --- | --- |
| `HIDNS_IMAGE` | `znle/hidns:sha-74b563e46d6b` | 指定完整镜像名和标签，也可固定到摘要 |
| `JWT_SECRET` | 必填 | 至少 32 个字符。与 Docker Hub 令牌、DNS 密钥分别管理 |
| `COOKIE_SECURE` | `true` | 通过 HTTPS 发送会话 Cookie |
| `TRUST_PROXY` | `1` | 信任最近一跳。无反代时设为 `false`，多级代理按实际拓扑配置 |
| `./data` | 挂载到 `/app/data` | 保存数据库、安装标记和向导写出的配置 |
| `127.0.0.1:3001` | 转发至容器 `3001` | 页面与 API 共用同一端口 |

部署目录的 `.env` 用于 Compose 变量替换，只有 Compose 声明的变量才会传入服务。向导的数据库配置写入 `data/.env`。容器显式传入的环境变量优先于这个文件。避免在旧实例上强制指定另一条数据库路径。

### 同机 Nginx 示例

下面的 `location` 放在已配好证书的 HTTPS 站点内。入口应覆盖客户端传来的转发头，并支持 WebSocket。安装阶段只允许管理员访问。

```nginx
location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 300s;
}
```

如果反向代理也在容器里，容器内的 `127.0.0.1` 指向代理自身。可以让两个服务加入同一专用 Docker 网络，用 `http://hidns:3001` 作为上游，并移除不需要的宿主机端口映射。同一个 Compose 项目通常已具备默认网络。

<a id="backup"></a>
## 备份与回滚

以下操作针对默认 SQLite 部署。外部数据库应另行备份。备份文件含应用密钥和服务商凭据，请加密后离机保存。

### 升级前停机备份

```bash
cd "$HOME/hidns"
(
  set -eu
  umask 077
  archive="$HOME/hidns-$(date +%Y%m%d-%H%M%S).tar.gz"
  docker compose stop hidns
  trap 'docker compose start hidns' EXIT
  sudo tar -czf - .env compose.yaml data > "$archive"
  tar -tzf "$archive" >/dev/null
  printf '备份完成 %s\n' "$archive"
)
```

除 `hidns.db` 外，备份还要保留 SQLite 可能存在的 WAL 文件、隐藏配置和初始化标记。正式升级前在隔离环境试恢复一次。

### 升级

先记下当前镜像和部署配置。将 `.env` 的 `HIDNS_IMAGE` 设置为已发布的新标签，首次修改时新增一行。保留原有 `JWT_SECRET`。拉取成功后再重建。

```bash
docker compose images
docker compose pull && docker compose up -d --wait --wait-timeout 120
curl -fsS http://127.0.0.1:3001/api/init/status
```

登录后抽查域名列表和账户权限。若需要回退且没发生数据库变更，可恢复旧镜像标签再执行上述命令。发生数据库迁移时，应恢复与旧镜像配套的备份。

### 从备份恢复

先停用原容器并保留原目录。恢复到一个新目录，避免把两套 SQLite 文件混在一起。把示例路径替换为实际备份文件。恢复后请核对镜像版本，确认无误再重新开放访问。

```bash
(
  set -eu
  backup="$HOME/hidns-YYYYMMDD-HHMMSS.tar.gz"
  tar -tzf "$backup" >/dev/null
  cd "$HOME/hidns"
  docker compose down
  mkdir -m 700 "$HOME/hidns-restored"
  cd "$HOME/hidns-restored"
  sudo tar -xzf "$backup"
  docker compose config --quiet
  docker compose up -d --wait --wait-timeout 120
  curl -fsS http://127.0.0.1:3001/api/init/status
)
```

## 从源码构建

需要 Git、Bash、OpenSSL 和 Docker。以下命令取出与本次镜像标签相同的源码。若需要本分支后续修改，请检出对应提交。

```bash
git clone https://github.com/znlnet/hidns.git hidns-src
cd hidns-src
git checkout --detach 74b563e46d6b75c846631f56af6396396668c563
bash build.sh --test
```

| 命令 | 结果 |
| --- | --- |
| `bash build.sh` | 按本机架构构建 `hidns:local` |
| `bash build.sh --test` | 构建并在断网、无宿主机端口映射的临时容器内验证首页、SQLite、管理员和重启持久化，结束后清理临时卷 |
| `bash build.sh --up` | 自测通过后，用本地版 Compose 启动或更新服务。首次运行可自动生成密钥 |
| `bash build.sh --test --pull --no-cache` | 更新基础镜像并禁用构建缓存后自测 |

同一主机上不要同时运行镜像版和源码版的默认配置，两者都使用容器名 `hidns` 和端口 3001。构建脚本不会推送镜像。

### 开发与验证

使用 Node.js 24.22.1 或更高的兼容版本，pnpm 10.34.3。在源码根目录执行。

```bash
pnpm install --frozen-lockfile
pnpm gate
pnpm dev
```

`pnpm gate` 检查文档路径、版本、代码规范、类型、构建和单元测试。它不包含 Docker 启动或全部浏览器测试。开发服务器分别监听 5173 和 3001。服务启动后在 `/api/docs` 查看 Swagger UI，具体字段、错误码和权限见 [API 文档](docs/api.md)。

<a id="faq"></a>
## 排查问题

| 现象 | 先检查什么 |
| --- | --- |
| 拉取时报 `pull access denied` 或 `manifest unknown` | 核对 Docker Hub 仓库、账号读取权限和标签。这个版本需指定完整的 `sha-74b563e46d6b` 标签 |
| 提示找不到匹配的架构 | 本次发布面向 `linux/amd64`。其他架构可先在目标设备上从源码执行 `bash build.sh --test` |
| 局域网访问服务器 IP 超时 | 默认只绑定回环地址。使用 SSH 隧道或配置受限的 HTTPS 代理 |
| 登录后反复返回登录页 | 确认 HTTPS、Cookie 与反代跳数匹配，检查重建时是否换了 JWT 密钥 |
| SQLite 报只读或无法打开文件 | 检查宿主机 `data` 及其内容的所有权、可写性和剩余空间。不要把根文件系统改成全局可写 |
| 重启后又看到向导 | 暂停初始化，核对 Compose 工作目录、挂载源、数据库文件及 `data/.env`。不要重置现有数据库 |
| 容器健康但无法使用 | 查看 `data.dbReachable` 和最近日志。数据库不可用时先恢复连接，再排查登录 |

```bash
docker compose ps
docker compose logs --tail=100 hidns
docker inspect hidns --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{println}}{{end}}'
docker compose exec -T hidns sh -c 'id && ls -ld /app/data && test -w /app/data'
```

## 参考资料

- [服务商接入与记录字段](README_zh.md) · [开发规范](root.ai.md) · [架构说明](docs/architecture/overview.md)
- [安全审计与已知限制](SECURITY_AUDIT.md) · [本分支 CI](https://github.com/znlnet/hidns/actions) · [上游项目](https://github.com/HiPM-Tech/HiDNS)
- 本项目遵循 [GPL-3.0](LICENSE)。感谢上游作者及贡献者。

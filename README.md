<div align="center">
  <img src="client/public/logo.svg" width="72" alt="HiDNS">
  <h1>HiDNS · DNS 聚合管理平台</h1>
  <p>用一个中文控制台管理多个服务商的域名、解析记录和团队权限。</p>
  <p><strong>单容器部署</strong> · <strong>默认 SQLite</strong> · <strong>Linux AMD64</strong> · <a href="LICENSE">GPL-3.0</a></p>
  <p><a href="#install">快速部署</a> · <a href="#compose">Compose 配置</a> · <a href="#setup">首次登录</a> · <a href="#changes">镜像改动</a> · <a href="#backup">备份与回滚</a> · <a href="#faq">排查问题</a></p>
</div>

<a id="install"></a>
## 快速部署

在 Linux AMD64 主机上任选一种方式。默认使用简体中文界面和 **SQLite**，Docker 自动创建数据卷，安装向导自动生成密钥。无需手写 `.env`、创建数据目录或另装数据库。

### 方式一 · Docker 一行启动

```bash
docker run -d --name hidns --restart unless-stopped --init -p 127.0.0.1:3001:3001 -v hidns-data:/app/data znle/hidns:sha-74b563e46d6b
```

<a id="compose"></a>
### 方式二 · Docker Compose 部署

在空目录中新建 `compose.yaml`，复制以下完整配置并保存。也可以直接使用仓库里的 [compose.yaml](https://github.com/znlnet/hidns/blob/c47c7acde97dd244fc8feb09e587ac382c5ddbac/deploy/compose.yaml)。

```yaml
services:
  hidns:
    image: znle/hidns:sha-74b563e46d6b
    container_name: hidns
    restart: unless-stopped
    init: true
    ports:
      - "127.0.0.1:3001:3001"
    volumes:
      - hidns-data:/app/data
    read_only: true
    tmpfs:
      - /tmp:size=64m,mode=1777
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]

volumes:
  hidns-data:
    name: hidns-data
```

在 `compose.yaml` 所在目录启动服务。

```bash
docker compose up -d
```

Docker 会自动创建 `hidns-data` 数据卷，保存数据库、管理员账号和密钥。

请使用上面的配置启动 `znle/hidns`。仓库根目录的 `docker-compose.yml` 使用不同的镜像和挂载方式。

<a id="setup"></a>
## 首次登录

**本机打开 [安装向导](http://127.0.0.1:3001/setup)**。保留 SQLite 默认值，点击「测试连接」→「下一步」，填写管理员用户名、邮箱和密码，点击「创建并完成」。以后使用 [登录页](http://127.0.0.1:3001/login)。

默认只允许本机访问，防止别人抢先创建管理员。

<details>
<summary>部署在另一台 Linux 服务器上，怎么打开？</summary>

在自己的电脑建立 SSH 隧道，保持连接并打开 [远程安装向导](http://127.0.0.1:13001/setup)。将 `user@server` 替换为你的 SSH 登录地址。

```bash
ssh -N -L 13001:127.0.0.1:3001 user@server
```

</details>

首次初始化时，应用将密钥写入数据卷中的 `.env`。本版本第一次重启后可能需要重新登录。已有管理员和域名数据仍保留。登录后可在「安全」开启二次验证，然后到「DNS 账户 → 新增账户」接入服务商。

> **已有实例请保留原挂载。** 两种快速部署都使用 `hidns-data` 卷。如果以前用的是 `./data` 和自定义密钥，请按[原部署方式](https://github.com/znlnet/hidns/blob/c47c7acde97dd244fc8feb09e587ac382c5ddbac/docs/deploy-advanced.md)升级，切勿对空卷重新初始化。

## 常用操作

| 操作 | Docker | Docker Compose |
| --- | --- | --- |
| 查看运行状态 | `docker ps -f name=hidns` | `docker compose ps` |
| 查看日志 | `docker logs --tail 100 hidns` | `docker compose logs --tail 100 hidns` |
| 停止 | `docker stop hidns` | `docker compose stop` |
| 再次启动 | `docker start hidns` | `docker compose start` |
| 重启 | `docker restart hidns` | `docker compose restart` |

初始化后访问 [状态接口](http://127.0.0.1:3001/api/init/status)，`data.initialized`、`data.hasUsers` 和 `data.dbReachable` 应全部为 `true`。需要反向代理或把数据存放在指定目录时，请看[进阶部署](https://github.com/znlnet/hidns/blob/c47c7acde97dd244fc8feb09e587ac382c5ddbac/docs/deploy-advanced.md)。

## 功能概览

这是 [HiPM-Tech/HiDNS](https://github.com/HiPM-Tech/HiDNS) 的自托管分支。[当前镜像](https://hub.docker.com/r/znle/hidns/tags)对应[源码 74b563e](https://github.com/znlnet/hidns/tree/74b563e46d6b75c846631f56af6396396668c563)。

| 你想做什么 | 在哪里操作 |
| --- | --- |
| 同时管理 Cloudflare、DNSPod、阿里云、Dynadot 等账户 | 在「DNS 账户」新增账户，在「域名」查看对应记录。支持范围见[服务商注册表](server/src/lib/dns/providers/registry.ts) |
| 管理 A、AAAA、CNAME、MX、TXT 等记录 | 进入「域名」选择目标域名。线路、代理开关和记录类型取决于服务商 |
| 跟踪可用性和过期情况 | 打开「服务监控」「NS 监控」或「域名续期」 |
| 让同事或脚本只操作指定域名 | 用「团队」共享资源，在「API 令牌」限制范围和有效期，管理员可查「审计日志」 |
| 保护管理入口 | 在「安全」配置二次验证或通行密钥。对接统一登录可参考[认证说明](docs/architecture/authentication.md) |

<a id="changes"></a>
## 自托管镜像与部署方案改了什么

下表介绍本页所用的 [Docker 镜像](https://hub.docker.com/r/znle/hidns/tags) 和配套部署方案。镜像基于 [74b563e](https://github.com/znlnet/hidns/tree/74b563e46d6b75c846631f56af6396396668c563) 构建。相对上游基线 [1774844](https://github.com/znlnet/hidns/commit/1774844a78599e003f7f10af944e733187d3e257)，保留简体中文界面和现有 DNS 适配器。详细差异见 [PR #1](https://github.com/znlnet/hidns/pull/1/files) 和[审计记录](https://github.com/znlnet/hidns/blob/c47c7acde97dd244fc8feb09e587ac382c5ddbac/SECURITY_AUDIT.md)。

| 范围 | 改动 | 对现有部署的影响 |
| --- | --- | --- |
| Docker 部署 | 新增 Docker 一行启动和免配置 Compose。镜像以非 root 用户运行，Compose 还启用只读根目录和临时内存盘 | Docker 自动创建命名卷。原有绑定目录仍需允许 UID 1000 读写 |
| SQLite | 沿用向导默认的 SQLite，增加默认路径检查、跨进程持久化和重连测试 | 保留整个数据卷及隐藏文件。已有外部数据库的实例不会自动迁移 |
| 账户与令牌 | 服务商隐藏字段不再返回。API 令牌和团队只读成员查看的是掩码。创建和编辑令牌时统一校验域名权限，改名保留原有效期 | 复查旧令牌的域名范围，历史空白名单可能代表全部域名 |
| 代理与会话 | 按可信代理跳数处理客户端地址、协议和主机。快速版自动生成密钥，进阶版可自行指定 | 直连和反代配置不同。保留原密钥，变更密钥会使旧会话失效 |
| 构建与发布 | 冻结依赖，排除本地密钥、数据库和构建缓存。新增 `build.sh --test`，发布流程先测试、再推送并比对摘要 | 镜像按源码提交号标记。不会随普通分支提交覆盖 `latest` |
| 独立可执行版 | 默认关闭自动更新。主动开启后校验版本、平台、文件长度和 SHA-256 | Docker 部署仍通过拉取镜像更新。摘要校验不提供独立发布者签名 |

**数据保护范围**　API 掩码只控制显示。数据库中的 DNS 服务商凭据尚未单独加密，请限制数据库、备份和主机的访问权限。不要把 `.env`、`data`、真实令牌或未脱敏日志上传到仓库。

<a id="backup"></a>
## 备份与回滚

快速版将 SQLite、安装标记和密钥保存在 `hidns-data` 卷中，容器内路径是 `/app/data`。删除容器后可以使用同一个卷恢复数据。请勿执行 `docker compose down -v` 或删除该卷。

**升级前备份**。下面的命令适用于正在运行的快速版。它会短暂停机，复制完整数据目录（含隐藏文件）后自动重新启动。备份包含服务商凭据，请加密保管。

```bash
(
  set -eu
  umask 077
  backup="$HOME/hidns-$(date +%Y%m%d-%H%M%S)"
  mkdir "$backup"
  docker stop hidns
  trap 'docker start hidns' EXIT
  docker cp hidns:/app/data/. "$backup/"
  test -s "$backup/hidns.db"
  test -s "$backup/.env"
  printf '已备份到 %s\n' "$backup"
)
```

**更换镜像**。记下当前标签，先拉取新标签。Compose 用户修改 `image` 后执行 `docker compose up -d`。Docker 用户先停止并移除旧容器，再使用原命令和新标签启动，保留 `-v hidns-data:/app/data`。

**回滚**。若数据库结构未变，可换回旧镜像标签。若已迁移数据库，请先停机，使用与旧版本匹配的备份恢复到新卷并核对数据，保留现有卷直到确认恢复成功。使用宿主机目录的实例请参考[进阶版备份与恢复](https://github.com/znlnet/hidns/blob/c47c7acde97dd244fc8feb09e587ac382c5ddbac/docs/deploy-advanced.md#backup)。

## 从源码构建

需要 Git、Bash、OpenSSL 和 Docker。以下命令取出与本次镜像标签相同的源码。请在切换到该提交后运行构建脚本。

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

`pnpm gate` 检查文档路径、版本、代码规范、类型、构建和单元测试。它不包含 Docker 启动或全部浏览器测试。开发服务器分别监听 5173 和 3001。服务启动后在 `/api/docs` 查看 Swagger UI，具体字段、错误码和权限见 [API 文档](https://github.com/znlnet/hidns/blob/c47c7acde97dd244fc8feb09e587ac382c5ddbac/docs/api.md)。

<a id="faq"></a>
## 排查问题

| 现象 | 先检查什么 |
| --- | --- |
| 拉取时报 `pull access denied` 或 `manifest unknown` | 核对 Docker Hub 仓库、账号读取权限和标签。这个版本需指定完整的 `sha-74b563e46d6b` 标签 |
| 提示找不到匹配的架构 | 本次发布面向 `linux/amd64`。其他架构可先在目标设备上从源码执行 `bash build.sh --test` |
| 局域网访问服务器 IP 超时 | 默认只绑定回环地址。使用 SSH 隧道或配置受限的 HTTPS 代理 |
| 登录后反复返回登录页 | 确认 HTTPS、Cookie 与反代跳数匹配，检查重建时是否换了 JWT 密钥 |
| SQLite 报只读或无法打开文件 | 检查数据卷的可写性和剩余空间。不要把根文件系统改成全局可写 |
| 重启后又看到向导 | 暂停初始化，核对 Compose 工作目录、挂载源、数据库文件及 `data/.env`。不要重置现有数据库 |
| 容器健康但无法使用 | 查看 `data.dbReachable` 和最近日志。数据库不可用时先恢复连接，再排查登录 |

```bash
docker ps -a -f name=hidns
docker logs --tail=100 hidns
docker inspect hidns --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{println}}{{end}}'
docker exec hidns sh -c 'id && ls -ld /app/data && test -w /app/data'
```

## 参考资料

- [服务商接入与记录字段](https://github.com/znlnet/hidns/blob/c47c7acde97dd244fc8feb09e587ac382c5ddbac/README_zh.md) · [开发规范](root.ai.md) · [架构说明](docs/architecture/overview.md)
- [安全审计与已知限制](https://github.com/znlnet/hidns/blob/c47c7acde97dd244fc8feb09e587ac382c5ddbac/SECURITY_AUDIT.md) · [仓库 CI](https://github.com/znlnet/hidns/actions) · [上游项目](https://github.com/HiPM-Tech/HiDNS)
- 本项目遵循 [GPL-3.0](LICENSE)。感谢上游作者及贡献者。

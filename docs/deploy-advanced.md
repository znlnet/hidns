# 进阶部署 · 绑定宿主机目录与 HTTPS 反向代理

[返回一行部署](../README.md#install) · [首次登录](../README.md#setup) · [反向代理](#proxy) · [备份与回滚](#backup)

以下步骤仅适用于使用 `./data` 和显式 JWT 密钥的部署。如果已经用快速版创建了 `hidns-data` 卷，请保留原有挂载。切换到空的 `./data` 会看到全新的安装向导。

本次镜像为 `znle/hidns:sha-74b563e46d6b`，对应[源码 74b563e](https://github.com/znlnet/hidns/tree/74b563e46d6b75c846631f56af6396396668c563)。[查看 Docker Hub 标签](https://hub.docker.com/r/znle/hidns/tags)。

下面以 **Linux x86-64、Docker Engine 和 Compose v2** 为例。请先准备 Bash、curl、OpenSSL 和有权使用 Docker 的账号。以下命令在一台新主机上执行。升级已有实例请直接看[备份与回滚](#backup)。

### 1. 下载部署文件

[镜像版 Compose](../docker-compose.hub.yml) 只拉取指定镜像。源码目录中的 [docker-compose.yml](../docker-compose.yml) 使用本机构建的 `hidns:local`，两者选一种即可。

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

启动后按[首次登录说明](../README.md#setup)初始化。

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

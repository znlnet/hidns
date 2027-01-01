#!/usr/bin/env bash
# HiDNS 本机构建。不会推送镜像，也不会自动合并代码。
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

usage() {
  cat <<'HELP'
用法：bash build.sh [--test | --up] [--no-cache] [--pull]
  默认         仅为本机架构构建 hidns:local，不启动服务
  --test       在隔离的临时容器内测试首页、SQLite 和重启，结束后清理
  --up         测试通过后用 Docker Compose 启动或更新正式服务
  --no-cache   禁用 Docker 构建缓存
  --pull       构建时重新检查基础镜像
  -h, --help   显示用法
HELP
}

fail() { printf '错误：%s\n' "$*" >&2; exit 1; }

mode=build
image=hidns:local
flags=(--tag "$image")
for arg in "$@"; do
  case "$arg" in
    --test|--up)
      [[ $mode == build ]] || fail '请只选择 --test 或 --up。'
      mode=${arg#--} ;;
    --no-cache|--pull) flags+=("$arg") ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; fail "未知参数 $arg" ;;
  esac
done

[[ -f Dockerfile && -f package.json ]] || fail '请将 build.sh 放在 HiDNS 源码根目录。'
command -v docker >/dev/null || fail '请先安装 Docker。'
docker info >/dev/null || fail '无法连接 Docker 引擎，请检查服务和当前用户权限。'
if [[ $mode != build ]]; then
  command -v openssl >/dev/null || fail '自测需要 openssl 生成临时密钥。'
fi
if [[ $mode == up ]]; then
  docker compose version >/dev/null || fail '启动服务需要 Docker Compose v2。'
fi

version=$(awk -F '"' '/^[[:space:]]*"version":/{print $4; exit}' package.json)
sha=$(git rev-parse --short=12 HEAD 2>/dev/null || printf 'unknown')
printf '正在构建 %s（版本 %s，提交 %s）\n' "$image" "$version" "$sha"
docker build "${flags[@]}" \
  --build-arg "APP_VERSION=$version" --build-arg "GIT_SHA=$sha" \
  --build-arg "BUILD_TIME=$(date -u +%Y-%m-%dT%H:%M:%SZ)" .
docker image inspect "$image" --format '构建成功  {{.Os}}/{{.Architecture}}  {{.Id}}'
if [[ $mode == build ]]; then exit 0; fi

# 使用匿名卷，不映射端口，不访问外网，不读取部署目录的 .env。
container=''
cleanup() {
  local rc=$?
  if [[ -n $container ]]; then
    if ((rc != 0)); then docker logs --tail 40 "$container" >&2 || true; fi
    docker rm -fv "$container" >/dev/null || printf '请手动清理测试容器 %s\n' "$container" >&2
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
test_secret=$(openssl rand -hex 32)
container=$(JWT_SECRET="$test_secret" docker run -d --init --network none \
  --read-only --tmpfs /tmp:size=64m,mode=1777 --cap-drop ALL \
  --security-opt no-new-privileges:true --volume /app/data \
  -e JWT_SECRET -e COOKIE_SECURE=true -e TRUST_PROXY=1 "$image")
unset test_secret

probe() {
  # 在容器内运行，宿主机无需 Node.js、curl 或 jq。
  docker exec -i "$container" node --input-type=module - "$1" <<'NODE'
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const base = 'http://127.0.0.1:3001';
const restarted = process.argv[2] === 'restart';
assert.equal(process.getuid(), 1000);
async function api(path, body) {
  const res = await fetch(base + '/api/init/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000)
  });
  assert.ok(res.ok, path + ' HTTP ' + res.status);
  const result = await res.json();
  assert.equal(result.code, 0, result.msg);
  return result.data;
}

const deadline = Date.now() + 90000;
let status;
for (;;) {
  try { status = await api('status'); break; }
  catch (err) {
    if (Date.now() >= deadline) throw err;
    await sleep(1000);
  }
}
const page = await fetch(base, { signal: AbortSignal.timeout(10000) });
assert.ok(page.ok);
assert.match(await page.text(), /<html/i);
if (!restarted) {
  assert.equal(status.initialized, false);
  assert.ok((await api('database', { type: 'sqlite', sqlite: {path: './data/hidns.db'} })).success);
  assert.ok((await api('admin', {
    username: 'smoketest', email: 'smoke@example.com', password: randomBytes(24).toString('hex')
  })).success);
} else {
  assert.ok(status.dbReachable && status.initialized && status.hasUsers, '重启后未找到初始化数据');
}
assert.ok(statSync('./data/hidns.db').size > 0);
NODE
}

printf '正在检查临时容器及 SQLite 初始化…\n'
probe first
docker restart "$container" >/dev/null
probe restart
cleanup
container=''
trap - EXIT INT TERM
printf '自测通过，首页、SQLite 初始化、重启及数据保留均正常。\n'
if [[ $mode == test ]]; then exit 0; fi

# 正式部署前先检查密钥和挂载目录，避免因配置错误替换正在运行的服务。
if [[ ! -e .env && ! -L .env && -z ${JWT_SECRET:-} ]]; then
  [[ ! -e data/.env ]] || fail '发现旧配置 data/.env，请先在根目录 .env 中配置原 JWT_SECRET。'
  secret=$(openssl rand -hex 32)
  (umask 077; set -C; printf 'JWT_SECRET=%s\n' "$secret" > .env)
  unset secret
  printf '已生成 .env，请妥善备份。\n'
fi
compose=(docker compose -f docker-compose.yml)
"${compose[@]}" config --quiet
if [[ ! -e data ]]; then
  mkdir -m 700 data
  if [[ $EUID == 0 ]]; then chown 1000:1000 data; fi
fi
"${compose[@]}" run --rm --no-deps -T --pull never --entrypoint node hidns -e '
  const fs = require("node:fs");
  if ((process.env.JWT_SECRET || "").length < 32) throw Error("JWT_SECRET 至少需要 32 个字符");
  for (const path of ["/app/data", "/app/data/hidns.db", "/app/data/.env"]) {
    if (path === "/app/data" || fs.existsSync(path)) fs.accessSync(path, fs.constants.R_OK | fs.constants.W_OK);
  }
' || fail '部署检查失败，请检查 .env 和 data 目录是否可由容器用户 UID 1000 读写。'
"${compose[@]}" up -d --no-build --pull never --wait --wait-timeout 120 hidns
"${compose[@]}" ps hidns
printf '服务已就绪。健康检查地址 http://127.0.0.1:3001/api/init/status，正式登录请使用 HTTPS 反向代理。\n'

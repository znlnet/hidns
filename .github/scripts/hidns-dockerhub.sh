#!/usr/bin/env bash
# 正式版只使用 vX.Y.Z。只允许最高版本移动 latest，重跑时保留已有版本。
set -euo pipefail

repo=znle/hidns
registry="https://registry-1.docker.io/v2/$repo"
stable='^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
tag="v$(jq -er '.version' package.json)"
mode=${1:?expected plan, publish or verify}

# Docker Hub 的匿名读取和写入凭据分开。只在最终推送时登录。
token=${DOCKERHUB_TOKEN:-}
unset DOCKERHUB_TOKEN
if ! [[ $tag =~ $stable ]]; then
  echo "Skipping non-stable version" >&2
  echo "action=skip"
  exit 0
fi

curl_opts=(--silent --show-error --retry 4 --retry-delay 3 --max-time 45)
auth=$(curl "${curl_opts[@]}" --fail "https://auth.docker.io/token?service=registry.docker.io&scope=repository:$repo:pull" | jq -er '.token')
headers=(-H "Authorization: Bearer $auth")
accept='application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json'
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

# 只把明确的 MANIFEST_UNKNOWN 视为尚未发布。网络故障或授权失败时中止。
digest() {
  local code
  code=$(curl "${curl_opts[@]}" "${headers[@]}" -H "Accept: $accept" \
    -o "$tmp/manifest" -w '%{http_code}' "$registry/manifests/$1") || return 1
  case $code in
    200) printf 'sha256:%s\n' "$(sha256sum "$tmp/manifest" | cut -d' ' -f1)" ;;
    404) jq -e 'any(.errors[]; .code == "MANIFEST_UNKNOWN")' "$tmp/manifest" >/dev/null || return 1
         echo missing ;;
    *) echo "Cannot check $repo:$1 (HTTP $code)" >&2; return 1 ;;
  esac
}

wait_for_digest() {
  local delay value
  for delay in 0 3 8 15 30; do
    sleep "$delay"
    value=$(digest "$1") || continue
    if [[ $value == "$2" ]]; then
      echo "Verified $repo:$1 $value"
      return 0
    fi
  done
  echo "Digest mismatch for $repo:$1" >&2
  return 1
}

fixed=$(digest "$tag")
if [[ $mode == verify ]]; then
  [[ $fixed != missing ]]
  wait_for_digest "$tag" "$fixed"
  wait_for_digest latest "$fixed"
  exit 0
fi

# 不依赖标签的更新时间。即使较旧的 CI 最后完成，也不能回退 latest。
curl "${curl_opts[@]}" --fail "${headers[@]}" -D "$tmp/headers" "$registry/tags/list?n=10000" -o "$tmp/tags"
if grep -qi '^link:' "$tmp/headers"; then
  echo 'Incomplete tag list, refusing to promote' >&2
  exit 1
fi
highest=$(jq -er --arg re "$stable" --arg tag "$tag" \
  '[.tags[] | select(test($re))] + [$tag] | .[]' "$tmp/tags" | sort -V | tail -1)
if [[ $fixed == missing ]] && jq -e --arg tag "$tag" '.tags | index($tag) != null' "$tmp/tags" >/dev/null; then
  echo 'Conflicting version metadata, refusing to overwrite' >&2
  exit 1
fi
current=$(digest latest)
if [[ $highest != "$tag" ]]; then
  action=skip
elif [[ $fixed == missing ]]; then
  action=build
elif [[ $fixed == "$current" ]]; then
  action=skip
else
  # 上一次在上传版本标签后中断，只补发已存在的镜像。
  action=promote
fi
echo "$tag: $fixed, latest: $current, highest: $highest, action: $action" >&2
if [[ $mode == plan ]]; then
  echo "action=$action"
  exit 0
fi
[[ $mode == publish ]]
if [[ $action == skip ]]; then exit 0; fi

export DOCKER_CONFIG="$tmp/docker"
mkdir "$DOCKER_CONFIG"
printf '%s' "${token:?Missing DOCKERHUB_TOKEN}" | docker login docker.io -u znle --password-stdin
unset token
if [[ $action == build ]]; then
  docker tag hidns:local "$repo:$tag"
  docker push "$repo:$tag" | tee "$tmp/push"
  fixed=$(awk '{for(i=1;i<NF;i++) if($i=="digest:") print $(i+1)}' "$tmp/push" | tail -1)
  [[ $fixed =~ ^sha256:[a-f0-9]{64}$ ]]
  wait_for_digest "$tag" "$fixed"
fi
docker buildx imagetools create --prefer-index=false --tag "$repo:latest" "$repo@$fixed"
wait_for_digest latest "$fixed"

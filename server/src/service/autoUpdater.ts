import { createHash } from 'node:crypto';
import { createWriteStream, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

// esbuild 内联版本号。SEA 运行目录通常没有 package.json，不能以 0.0.0 作为更新基线。
const currentVersion: string = require('../../package.json').version;
const repository = 'znlnet/hidns';
const api = 'https://api.github.com/repos/' + repository + '/releases/latest';
const headers = { 'User-Agent': 'HiDNS-AutoUpdater/' + currentVersion };
const stable = /^\d+\.\d+\.\d+$/;
const sha256 = /^sha256:[0-9a-f]{64}$/;
const maxBytes = 512 * 1024 * 1024;

interface Asset { name: string; browser_download_url: string; digest?: string; size: number }
interface Release { tag_name: string; assets: Asset[]; draft?: boolean; prerelease?: boolean }
interface Update { version: string; digest: string; size: number }

function assetName(version: string): string {
  const platforms: Record<string, string> = { win32: 'win', darwin: 'macos', linux: 'linux' };
  const platform = platforms[process.platform];
  if (!platform || !['x64', 'arm64'].includes(process.arch)) throw new Error('Unsupported platform');
  return 'HiDNS-' + version + '-' + platform + '-' + process.arch + (platform === 'win' ? '.exe' : '');
}

function urlFor(version: string): string {
  return 'https://github.com/' + repository + '/releases/download/v' + version + '/' + assetName(version);
}

function validate(update: Update): void {
  if (!stable.test(currentVersion) || !stable.test(update.version) ||
      currentVersion.localeCompare(update.version, 'en', { numeric: true }) >= 0) {
    throw new Error('Expected a newer stable version');
  }
  if (!sha256.test(update.digest)) throw new Error('Missing or invalid SHA-256 digest');
  if (!Number.isSafeInteger(update.size) || update.size <= 0 || update.size > maxBytes) throw new Error('Invalid asset size');
}

export async function checkForUpdate(): Promise<Update | undefined> {
  const res = await fetch(api, { headers, signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (!res.ok) throw new Error('Release API returned ' + res.status);
  const release = await res.json() as Release;
  if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) return;
  const version = release.tag_name.slice(1);
  if (currentVersion.localeCompare(version, 'en', { numeric: true }) >= 0) return;
  const asset = release.assets.find(a => a.name === assetName(version));
  if (!asset || asset.browser_download_url !== urlFor(version)) throw new Error('Missing or unexpected release asset');
  const update = { version, size: asset.size, digest: asset.digest ?? '' };
  validate(update);
  return update;
}

// 在可执行文件所在文件系统暂存，校验成功后才允许替换。只接受 GitHub 的资产重定向。
export async function stageUpdate(update: Update, directory: string): Promise<string> {
  validate(update);
  const signal = AbortSignal.timeout(180_000);
  const options = { headers, signal, redirect: 'manual' as const };
  let response = await fetch(urlFor(update.version), options);
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel();
    const target = new URL(response.headers.get('location') ?? '');
    if (target.origin !== 'https://release-assets.githubusercontent.com' || target.username || target.password) {
      throw new Error('Untrusted download redirect');
    }
    response = await fetch(target, options);
  }
  if (response.status !== 200 || !response.body) throw new Error('Download failed: ' + response.status);
  const tmp = mkdtempSync(join(directory, '.hidns-update-'));
  const file = join(tmp, assetName(update.version));
  try {
    const hash = createHash('sha256');
    let size = 0;
    const reader = response.body.getReader();
    // 读取首块就失败时，pipeline 可能先于异步打开文件的操作拒绝。
    // 等写入流真正关闭后再清理目录，避免迟到的文件创建导致 ENOTEMPTY。
    const output = createWriteStream(file, { flags: 'wx', mode: 0o700 });
    const closed = new Promise<void>((resolve) => output.once('close', resolve));
    await pipeline(async function* () {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > update.size) throw new Error('Asset exceeds declared size');
          hash.update(value);
          yield value;
        }
      } finally {
        await reader.cancel();
      }
    }, output, { signal }).finally(() => closed);
    if (size !== update.size || 'sha256:' + hash.digest('hex') !== update.digest) {
      throw new Error('Release size or SHA-256 mismatch');
    }
    return file;
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    throw error;
  }
}

// 使用固定的脚本和独立参数，路径与启动参数不拼入命令文本。
export async function installUpdate(update: Update): Promise<void> {
  const args = process.argv.slice(2);
  const binary = process.execPath;
  const windows = process.platform === 'win32';
  if (windows && args.some(arg => !/^[\w.-]+$/.test(arg))) throw new Error('Unsupported Windows restart argument');
  const file = await stageUpdate(update, dirname(binary));
  try {
    const child = windows
      ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
        "$ErrorActionPreference = 'Stop'",
        'Start-Sleep -Seconds 3',
        '[IO.File]::Replace($env:HIDNS_FILE, $env:HIDNS_BIN, $null)',
        'Remove-Item -LiteralPath (Split-Path -Parent $env:HIDNS_FILE)',
        'Start-Process -FilePath $env:HIDNS_BIN -ArgumentList $env:HIDNS_ARGS',
      ].join('; ')], {
        detached: true, stdio: 'ignore',
        env: { ...process.env, HIDNS_FILE: file, HIDNS_BIN: binary, HIDNS_ARGS: args.join(' ') },
      })
      : spawn('/bin/sh', ['-c', 'set -e; sleep 3; mv -f "$1" "$2"; rmdir "$3"; bin=$2; shift 3; exec "$bin" "$@"',
        'hidns-update', file, binary, dirname(file), ...args], { detached: true, stdio: 'ignore' });
    await once(child, 'spawn');
    child.unref();
  } catch (error) {
    rmSync(dirname(file), { recursive: true, force: true });
    throw error;
  }
}

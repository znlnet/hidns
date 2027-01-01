import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateEnabled } from '../../config/update';
import { checkForUpdate, stageUpdate } from '../autoUpdater';

const request = vi.fn();
const body = 'fixture';
const digest = 'sha256:' + createHash('sha256').update(body).digest('hex');
const update = { version: '99.0.0', digest, size: body.length };
const suffix = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'macos' : 'linux';
const name = 'HiDNS-99.0.0-' + suffix + '-' + process.arch + (suffix === 'win' ? '.exe' : '');
const url = 'https://github.com/znlnet/hidns/releases/download/v99.0.0/' + name;
const asset = { name, digest, size: body.length, browser_download_url: url };
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hidns-test-'));
  vi.stubGlobal('fetch', request.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

it('只在显式 -u on 时启用', () => {
  expect(updateEnabled([])).toBe(false);
  expect(updateEnabled(['-u', 'off'])).toBe(false);
  expect(updateEnabled(['-u', 'yes'])).toBe(false);
  expect(updateEnabled(['-p', '3001', '-u', 'on'])).toBe(true);
});
it('接受当前平台版本，校验重定向后下载的文件', async () => {
  request.mockResolvedValueOnce(Response.json({ tag_name: 'v99.0.0', assets: [asset] }))
    .mockResolvedValueOnce(Response.redirect('https://release-assets.githubusercontent.com/test'))
    .mockResolvedValueOnce(new Response(body));
  expect(await checkForUpdate()).toEqual(update);
  const file = await stageUpdate(update, dir);
  expect(readFileSync(file, 'utf8')).toBe(body);
  expect(request.mock.calls[1][0]).toBe(url);
});
it.each([{ digest: null }, { digest: 'sha256:bad' }, { browser_download_url: 'https://example.com/bin' }, { size: 0 }])('拒绝无效的发布元数据 %o', async change => {
  request.mockResolvedValueOnce(Response.json({ tag_name: 'v99.0.0', assets: [{ ...asset, ...change }] }));
  await expect(checkForUpdate()).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});
it.each(['v0.0.1', 'v99.0.0-beta', 'invalid'])('忽略旧版本或非正式版本 %s', async tag_name => {
  request.mockResolvedValueOnce(Response.json({ tag_name, assets: [] }));
  expect(await checkForUpdate()).toBeUndefined();
});
it.each(['changed', 'short', 'too-long'])('清理校验不通过的下载 %s', async data => {
  request.mockResolvedValueOnce(new Response(data));
  const reason = data === 'too-long' ? 'Asset exceeds declared size' : 'Release size or SHA-256 mismatch';
  await expect(stageUpdate(update, dir)).rejects.toThrow(reason);
  expect(readdirSync(dir)).toEqual([]);
});
it('拒绝重定向至其他站点', async () => {
  request.mockResolvedValueOnce(Response.redirect('https://example.com/asset'));
  await expect(stageUpdate(update, dir)).rejects.toThrow(/redirect/);
  expect(request).toHaveBeenCalledTimes(1);
});

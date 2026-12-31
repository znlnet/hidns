import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import express from 'express';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import router from './tokens';

const write = vi.hoisted(() => vi.fn());
vi.mock('../db/bal/business-adapter', () => ({
  TokenOperations: { updateByUser: write },
  TeamOperations: { getTeamIdsByUserId: async () => [7] },
  DomainOperations: { getAccessibleDomains: async () => [{ id: 5 }] },
}));
vi.mock('../middleware/auth', () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    Object.assign(req, { user: { userId: 42, role: 1 } });
    next();
  },
  noTokenAuth: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));
vi.mock('../service/audit', () => ({ logAuditOperation: vi.fn() }));
vi.mock('../service/websocket', () => ({ wsService: { sendToClient: vi.fn() } }));

const server = createServer(express().use(express.json()).use(router));
beforeAll(() => new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)));
afterAll(() => { server.close(); });
beforeEach(() => { write.mockReset(); });
function update(data: unknown) {
  return fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/8', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
}

it.each([[], null, '5', [0], [true], [5, 'invalid']].map(value => ({ value })))('拒绝空或非法域名范围 $value', async ({ value }) => {
  expect((await update({ allowed_domains: value })).status).toBe(400);
  expect(write).not.toHaveBeenCalled();
});
it('不能加入无访问权限的域名', async () => {
  expect((await update({ allowed_domains: [5, 6] })).status).toBe(403);
  expect(write).not.toHaveBeenCalled();
});
it('改名不清除有效期和域名白名单', async () => {
  expect((await update({ name: 'new' })).status).toBe(200);
  expect(write).toHaveBeenCalledWith(8, 42, { name: 'new', allowed_domains: undefined, allowed_services: undefined, start_time: undefined, end_time: undefined });
});
it('保存数字 ID，显式清空有效期仍然生效', async () => {
  expect((await update({ allowed_domains: ['5'], start_time: '', end_time: null })).status).toBe(200);
  expect(write).toHaveBeenCalledWith(8, 42, expect.objectContaining({ allowed_domains: '[5]', start_time: null, end_time: null }));
});

import express from 'express';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { getClientIP, parseTrustProxy, requestHost } from './clientIP';

it.each([
  ['1', '192.0.2.2', 'https'],
  ['2', '192.0.2.1', 'https'],
  ['0', '127.0.0.1', 'http'],
  ['false', '127.0.0.1', 'http'],
  ['192.0.2.0/24', '127.0.0.1', 'http'],
])('按 TRUST_PROXY=%s 解析代理链', async (setting, ip, protocol) => {
  const app = express().set('trust proxy', parseTrustProxy(setting));
  app.get('/', (req, res) => { res.json({ ip: getClientIP(req), protocol: req.protocol, host: requestHost(req) }); });
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port, {
      headers: { 'x-forwarded-for': '192.0.2.1, 192.0.2.2', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'dns.example.net:8443' },
    });
    const host = protocol === 'https' ? 'dns.example.net:8443' : '127.0.0.1:' + (server.address() as AddressInfo).port;
    expect(await res.json()).toEqual({ ip, protocol, host });
  } finally { server.close(); }
});

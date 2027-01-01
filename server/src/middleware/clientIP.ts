import { Request, Response, NextFunction } from 'express';

export function parseTrustProxy(value: string): boolean | number | string[] {
  const setting = value.trim();
  if (/^true$/i.test(setting)) return true;
  if (!setting || /^false$/i.test(setting)) return false;
  if (/^\d+$/.test(setting)) return Number(setting);
  return setting.split(',').map(item => item.trim()).filter(Boolean);
}

// Express 校验代理链后再读取客户端地址。原始 WebSocket 请求没有 req.ip，只使用直连地址。
export function getClientIP(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

// 与 Express 的 req.protocol 使用相同的信任判断，同时保留 Host 的端口。
export function requestHost(req: Request): string {
  const trust = req.app?.get('trust proxy fn');
  const remote = req.socket?.remoteAddress;
  if (remote && trust?.(remote, 0)) {
    const host = req.get('x-forwarded-host')?.split(',')[0].trim();
    if (host) return host;
  }
  return req.get('host') || 'localhost';
}

/**
 * Express 中间件：为每个请求附加真实客户端 IP
 */
export function clientIPMiddleware(req: Request, res: Response, next: NextFunction): void {
  const clientIP = getClientIP(req);

  // 将真实 IP 附加到 request 对象上
  // 注意：不修改 req.ip，因为它是 Express 的只读属性
  (req as any).clientIP = clientIP;

  next();
}

/**
 * 获取请求的客户端 IP（便捷函数）
 */
export function getRequestIP(req: Request): string {
  return (req as any).clientIP || getClientIP(req);
}

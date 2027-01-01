const { chromium, expect } = require('@playwright/test');
const { randomBytes } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const baseURL = 'http://127.0.0.1:3001';
const fs = require('node:fs');
const restored = process.argv[2] === 'restored';
const tempPassword = process.env.RUNNER_TEMP + '/smoke-password';
const password = restored ? fs.readFileSync(tempPassword, 'utf8') : randomBytes(22).toString('hex');
if (!restored) fs.writeFileSync(tempPassword, password, { mode: 0o600, flag: 'wx' });
else fs.unlinkSync(tempPassword);
const username = 'smokeadmin';
(async () => {
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    const page = await browser.newPage({baseURL});
    const request = page.request;
    const button = name => page.getByRole('button', {name, exact:true});
    if (!restored) {
      expect((await request.get('/api/auth/me')).status()).toBe(503);
      await page.goto('/setup');
      await expect(page.locator('#db-path')).toHaveValue('/app/data/hidns.db');
      await button('测试连接').click();
      await button('下一步').click();
      for (const [key,value] of Object.entries({username,email:'smoke@example.com',password,confirm:password})) {
        await page.locator('#admin-'+key).fill(value);
      }
      await button('创建并完成').click();
      await expect(page.getByRole('link',{name:'前往登录'})).toBeVisible({timeout:15000});
      console.log('SQLite setup and administrator creation passed');
    }
    await expect.poll(async () => {
      try {return (await (await request.get('/api/init/status',{timeout:3000})).json()).data;}
      catch {return null;}
    },{timeout:90000}).toMatchObject({initialized:true,hasUsers:true,dbReachable:true});
    expect((await request.post('/api/init/admin',{data:{}})).status()).toBe(403);
    for (const headers of [{}, {Authorization:'Bearer invalid_token'}]) {
      const denied = await request.get('/api/auth/me', {headers});
      expect(denied.status()).toBe(401);
      expect(await denied.json()).toMatchObject({code:401, data:null});
    }
    await page.goto('/login');
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('登录').click();
    const nav = page.getByRole('navigation',{name:'主导航'});
    await expect(nav).toBeVisible({timeout:20000});
    await expect(nav.getByRole('link',{name:'DNS 账户', exact:true})).toHaveAttribute('href','/dash/accounts');
    await nav.getByRole('link',{name:'域名', exact:true}).click();
    await expect(page).toHaveURL(/\/dash\/domains$/);
    const me = await request.get('/api/auth/me');
    expect(me.status()).toBe(200);
    expect((await me.json()).data.username).toBe(username);
    if (restored) {
      execFileSync('docker', ['restart', 'hidns'], {stdio:'inherit'});
      await expect.poll(async () => {
        try { return (await (await request.get('/api/auth/me', {timeout:3000})).json()).data.username; }
        catch {return null;}
      }, {timeout:60000}).toBe(username);
    }
    console.log(restored ? 'Volume recovery and login after recreation passed; session survived restart' : 'Fresh login and domain navigation passed');
  } finally {
    await browser.close();
  }
})().catch(err=>{console.error(String(err).replaceAll(password,'[redacted]')); process.exitCode=1;});

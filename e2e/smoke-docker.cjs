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
      await page.goto('/');
      await expect(page.locator('#admin-username')).toBeVisible({timeout:15000});
      await expect(page.locator('#admin-password')).toBeVisible();
      await expect(page.locator('#db-path')).toHaveCount(0);
      await expect(page.locator('#username')).toHaveCount(0);
      await page.screenshot({path:'/tmp/first.png'});
      await page.goto('/login');
      await expect(page.locator('#admin-username')).toBeVisible();
      await page.goto('/setup');
      await button('高级设置').click();
      await expect(page.locator('#db-path')).toHaveValue('/app/data/hidns.db');
      await expect(button('下一步')).toBeDisabled();
      await button('返回创建管理员').click();
      await page.goto('/');
      await page.setViewportSize({width:375,height:812});
      await expect(page.locator('#admin-username')).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
      for (const [key,value] of Object.entries({username,email:'smoke@example.com',password,confirm:password})) {
        await page.locator('#admin-'+key).fill(value);
      }
      await button('创建管理员账号').click();
      await expect(page.locator('#username')).toBeVisible({timeout:15000});
      await page.screenshot({path:'/tmp/mobile.png'});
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
    await page.setViewportSize({width:1366,height:840});
    await page.goto('/');
    await expect(page.locator('#username')).toBeVisible();
    await expect(page.locator('#admin-username')).toHaveCount(0);
    await page.screenshot({path:'/tmp/login.png'});
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('登录').click();
    const nav = page.getByRole('navigation',{name:'主导航'});
    await expect(nav).toBeVisible({timeout:20000});
    await expect(page.getByRole('heading',{name:'运行概览'})).toBeVisible();
    await expect(page.getByText(/交流群|实时快照/)).toHaveCount(0);
    await page.goto('/');
    await expect(page).toHaveURL(/\/dash$/);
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

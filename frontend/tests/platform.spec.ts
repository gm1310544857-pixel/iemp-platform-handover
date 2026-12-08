import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.getByLabel('账号', { exact: true }).fill('e2e');
  await page.getByLabel('密码', { exact: true }).fill('BrowserTest-421!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
}

test('包装工作区绕过旧入口缓存并默认显示左侧导航', async ({ page }) => {
  await page.route(url => url.pathname === '/assets/packaging/index.html' && !url.search,
    route => route.fulfill({ contentType: 'text/html', body: '<title>旧版包装工作区</title>' }));
  await page.goto('/?module=packaging#balance/1');
  await signIn(page);

  const iframe = page.getByTitle('包装方案设计', { exact: true });
  await expect(iframe).toHaveAttribute('src', /^\/assets\/packaging\/index\.html\?v=[a-f0-9]+$/);
  const navigation = iframe.contentFrame().getByRole('navigation', { name: '包装模块' });
  await expect(navigation).toHaveCSS('position', 'fixed');
  await expect(navigation.getByRole('button', { name: '工作台', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(navigation.getByRole('button', { name: '方案管理' })).toBeVisible();
  await expect(iframe.contentFrame().getByRole('heading', { name: '包装工作台' })).toBeVisible();
  await navigation.getByRole('button', { name: '料架包装' }).click();
  await expect(navigation.getByRole('button', { name: '料架包装' })).toHaveAttribute('aria-current', 'page');
});

test('平台内切换两个工作区并保留操作状态', async ({ page }) => {
  await page.goto('/#catalog');
  await expect(page).toHaveTitle('工业化工程管理平台');
  await signIn(page);
  await expect(page.getByText('Industrial Engineering Management Platform (IEMP)', { exact: true })).toBeVisible();
  const navigation = page.getByRole('navigation', { name: '平台导航' });
  await expect(navigation.getByRole('link', { name: '标准工时与产线优化' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: '标准工时库' })).toBeVisible();

  await navigation.getByRole('link', { name: '包装方案设计' }).click();
  const packaging = page.frameLocator('iframe[title="包装方案设计"]');
  await packaging.getByRole('navigation', {name:'包装模块'}).getByRole('button', {name:'壳体纸箱包装', exact:true}).click();
  await packaging.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }).click();
  await packaging.getByLabel('装载模式').selectOption('specified');
  await packaging.getByLabel('指定件数').fill('5');
  await packaging.getByRole('button', { name: '生成包装方案' }).click();
  const result = packaging.getByRole('region', { name: '壳体纸箱包装最终展示' });
  await expect(result).toBeVisible();
  await expect(page).toHaveTitle('工业化工程管理平台');

  await navigation.getByRole('link', { name: '标准工时与产线优化' }).click();
  await expect(page).toHaveURL(/\/#catalog$/);
  await expect(page.getByRole('heading', { name: '标准工时库' })).toBeVisible();

  await page.goBack();
  await expect(navigation.getByRole('link', { name: '包装方案设计' })).toHaveAttribute('aria-current', 'page');
  await expect(result).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: '标准工时库' })).toBeVisible();
});

import { expect, test } from '@playwright/test';

test('管理员可按模块分配权限、查看全部密码，普通用户个人数据严格隔离且受模块权限控制', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '登录系统', exact: true })).toBeVisible();

  // 管理员登录
  await page.getByLabel('账号', { exact: true }).fill('e2e');
  await page.getByLabel('密码', { exact: true }).fill('BrowserTest-421!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('navigation', { name: '选择工作模块' })).toBeVisible();

  // 进入账号管理后台
  await page.getByRole('button', { name: '账号管理', exact: true }).click();
  const manager = page.getByRole('region', { name: '账号与用户管理', exact: true });
  await expect(manager).toBeVisible();

  // 新增仅授权「包装方案设计」的普通用户 emp01（取消勾选标准工时）
  await manager.getByLabel('登录账号', { exact: true }).fill('emp01');
  await manager.getByLabel('初始密码（至少 6 位）', { exact: true }).fill('pass1234');
  await manager.locator('.user-create-form').getByLabel('标准工时与产线优化', { exact: true }).uncheck();
  await manager.getByRole('button', { name: '新增用户', exact: true }).click();

  const row = manager.locator('tbody tr').filter({ hasText: 'emp01' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('普通用户');
  await expect(row).toContainText('包装方案设计');
  await expect(row).not.toContainText('标准工时与产线优化');

  // 管理员点击「显示全部密码」可看到所有用户的明文密码
  await manager.getByRole('button', { name: '显示全部密码', exact: true }).click();
  await expect(row).toContainText('pass1234');

  // 退出管理员登录
  await page.getByRole('button', { name: '退出登录', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: '登录系统', exact: true })).toBeVisible();

  // 普通用户 emp01 登录：首页只显示「包装方案设计」，无「账号管理」按钮，且手动访问标准工时被拦截
  await page.getByLabel('账号', { exact: true }).fill('emp01');
  await page.getByLabel('密码', { exact: true }).fill('pass1234');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  const homeNav = page.getByRole('navigation', { name: '选择工作模块' });
  await expect(homeNav.getByRole('link')).toHaveCount(1);
  await expect(homeNav.getByRole('link', { name: /包装方案设计/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '账号管理', exact: true })).toHaveCount(0);

  // 普通用户进入包装方案设计，可看到「保存方案」按钮并成功保存个人方案
  await homeNav.getByRole('link', { name: /包装方案设计/ }).click();
  const packaging = page.frameLocator('iframe[title="包装方案设计"]');
  await packaging.getByRole('navigation', { name: '包装模块' }).getByRole('button', { name: '壳体纸箱包装', exact: true }).click();
  const planToolbar = packaging.getByRole('region', { name: '方案操作', exact: true });
  await expect(planToolbar.getByRole('button', { name: '保存方案', exact: true })).toBeVisible();
  await planToolbar.getByRole('button', { name: '保存方案', exact: true }).click();
  const saveDialog = packaging.getByRole('dialog');
  await saveDialog.getByLabel(/方案名称/).fill('普通用户测试方案');
  await saveDialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(planToolbar).toContainText('方案已保存');

  await page.goto('/#projects');
  await expect(page.getByRole('heading', { name: '当前账号无权访问该模块', exact: true })).toBeVisible();

  // 退出并切回管理员，清理测试账号
  await page.getByRole('button', { name: '退出登录', exact: true }).first().click();
  await page.getByLabel('账号', { exact: true }).fill('e2e');
  await page.getByLabel('密码', { exact: true }).fill('BrowserTest-421!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: '账号管理', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await manager.locator('tbody tr').filter({ hasText: 'emp01' }).getByRole('button', { name: '删除', exact: true }).click();
  await expect(manager.locator('tbody tr').filter({ hasText: 'emp01' })).toHaveCount(0);
});

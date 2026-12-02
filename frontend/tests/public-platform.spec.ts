import { expect, test } from '@playwright/test';

test('平台首页可进入四个工作模块并返回', async ({ page }) => {
  await page.goto('/');
  const modules = page.getByRole('navigation', {name:'选择工作模块'});
  await expect(modules.getByRole('link')).toHaveCount(4);

  await modules.getByRole('link', {name:'标准工时与产线优化'}).click();
  await expect(page.getByRole('heading', {name:'工作台', exact:true})).toBeVisible();
  const home = page.getByRole('link', {name:'平台首页', exact:true});
  await expect(home.getByText('平台首页', {exact:true})).toBeVisible();
  await expect(home.locator('svg')).toBeVisible();
  await home.press('Enter');

  await modules.getByRole('link', {name:'包装方案设计'}).click();
  await expect(page.frameLocator('iframe[title="包装方案设计"]').getByRole('heading', {level:1})).toBeVisible();
  await page.goBack();
  await expect(modules).toBeVisible();

  for (const name of ['工业化培训', '报价']) {
    await modules.getByRole('link', {name, exact:true}).click();
    await expect(page.getByRole('heading', {name, exact:true})).toBeVisible();
    await page.getByRole('link', {name:'平台首页', exact:true}).click();
  }

  await page.setViewportSize({width:390, height:844});
  await page.getByRole('button', {name:'Switch to English'}).click();
  const englishModules = page.getByRole('navigation', {name:'Choose a workspace'});
  await expect(englishModules.getByRole('link', {name:'Quotation'})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('首页使用说明覆盖四个模块，支持章节链接、放大截图和中英文切换', async ({ page }) => {
  await page.goto('/?module=home#route/1');
  await page.getByRole('link', {name:'使用说明', exact:true}).click();
  await expect(page.getByRole('heading', {name:'使用说明', exact:true})).toBeVisible();
  const contents = page.getByRole('navigation', {name:'说明目录'});
  for (const title of ['标准工时与产线优化', '包装方案设计', '工业化培训', '报价']) {
    await expect(contents.getByRole('link', {name:title, exact:true})).toBeVisible();
  }

  await contents.getByRole('link', {name:'工业化培训', exact:true}).click();
  await expect(page).toHaveURL(/module=guide&topic=training-status#route\/1$/);
  await expect(page.getByRole('heading', {name:'进入工业化培训', exact:true})).toBeFocused();
  await expect(page.getByRole('article')).toContainText('待配置');
  const screenshot = page.getByRole('article').getByRole('img');
  await expect.poll(() => screenshot.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.getByRole('button', {name:/放大截图/}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await contents.getByRole('link', {name:'报价', exact:true}).click();
  await expect(page).toHaveURL(/topic=quotation-status/);
  await page.reload();
  await expect(page.getByRole('article')).toContainText('报价');
  await page.goBack();
  await expect(page).toHaveURL(/topic=training-status/);

  await page.setViewportSize({width:390, height:844});
  await page.getByRole('button', {name:'Switch to English'}).click();
  await expect(page.getByRole('heading', {name:'User guide', exact:true})).toBeVisible();
  await expect(page.getByRole('article')).toContainText('Pending setup');
  await page.getByRole('navigation', {name:'Guide contents'}).getByRole('link', {name:'Standard Time & Line Balancing', exact:true}).click();
  const topics = page.getByRole('combobox', {name:'Choose a topic'});
  await topics.focus();
  await topics.press('End');
  await expect(page.getByRole('heading', {name:'System settings and account access', exact:true})).toBeVisible();
  await expect(topics).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('navigation', {name:'Platform navigation'}).getByRole('link', {name:'Standard Time & Line Balancing', exact:true}).click();
  await expect(page).toHaveURL(/\/#route\/1$/);
  await expect(page.getByRole('heading', {name:'Process Routing', exact:true})).toBeVisible();
});

test('默认工作区直接打开，读取和编辑均无需登录', async ({ page }) => {
  await page.goto('/#projects');
  await expect(page.getByRole('heading', {name:'项目管理', exact:true})).toBeVisible();
  await expect(page.getByRole('button', {name:'登录', exact:true})).toHaveCount(0);
  await expect(page.getByRole('button', {name:'退出登录', exact:true})).toHaveCount(0);
  await expect(page.getByLabel('账号', {exact:true})).toHaveCount(0);
  expect((await page.context().cookies()).find(cookie => cookie.name === 'fuel_time_session')).toBeUndefined();
  const created = await page.request.post('/api/categories', {headers:{'X-Standard-Time':'1'},
    data:{code:'OPEN-UI', name:'无登录编辑验收'}});
  expect(created.status()).toBe(201);
  await page.getByRole('link', {name:'系统设置', exact:true}).click();
  await expect(page.getByText('无需登录', {exact:true})).toBeVisible();
  await expect(page.getByRole('button', {name:'退出登录', exact:true})).toHaveCount(0);
});

test('四个模块可独立进入、刷新并支持浏览器前后退', async ({ page }) => {
  await page.goto('/#route/1');
  await expect(page.getByRole('heading', {name:'工艺路线配置', exact:true})).toBeVisible();
  const navigation = page.getByRole('navigation', {name:'平台导航'});
  await expect(navigation.getByRole('link')).toHaveCount(4);
  await navigation.getByRole('link', {name:'工业化培训', exact:true}).click();
  await expect(page).toHaveURL(/module=training/);
  await expect(page.getByRole('heading', {name:'工业化培训', exact:true})).toBeVisible();
  await expect(page.getByText('待配置', {exact:true})).toBeVisible();
  await navigation.getByRole('link', {name:'报价', exact:true}).click();
  await expect(page).toHaveURL(/module=quotation/);
  await expect(page.getByRole('heading', {name:'报价', exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', {name:'报价', exact:true})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', {name:'工业化培训', exact:true})).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', {name:'报价', exact:true})).toBeVisible();
  await navigation.getByRole('link', {name:'标准工时与产线优化', exact:true}).click();
  await expect(page.getByRole('heading', {name:'工艺路线配置', exact:true})).toBeVisible();
  await expect(page).toHaveURL(/\/#route\/1$/);
  await navigation.getByRole('link', {name:'包装方案设计', exact:true}).click();
  await expect(page.locator('iframe[title="包装方案设计"]')).toBeVisible();
});

test('手机视口可以访问四个模块且页面不会横向溢出', async ({ page }) => {
  await page.setViewportSize({width:390, height:844});
  await page.goto('/?module=training');
  await expect(page.getByRole('heading', {name:'工业化培训', exact:true})).toBeVisible();
  const navigation = page.getByRole('navigation', {name:'平台导航'});
  const quotation = navigation.getByRole('link', {name:'报价', exact:true});
  await quotation.scrollIntoViewIfNeeded();
  await quotation.click();
  await expect(page.getByRole('heading', {name:'报价', exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:test.info().outputPath('quotation-mobile.png')});
  const home = page.getByRole('link', {name:'平台首页', exact:true});
  await expect(home.getByText('平台首页', {exact:true})).toBeInViewport();
  await home.click();
  await expect(page.getByRole('navigation', {name:'选择工作模块'})).toBeVisible();
});

test('项目可确认删除，当前项目自动切换，归档项目也可删除', async ({ page }) => {
  await page.goto('/#projects');
  await expect(page.getByRole('heading', {name:'项目管理', exact:true})).toBeVisible();
  const cloned = await page.request.post('/api/projects/1/clone', {headers:{'X-Standard-Time':'1'},
    data:{code:'DELETE-UI', name:'项目删除验收'}});
  expect(cloned.status()).toBe(201);
  const project = await cloned.json();
  await page.reload();
  await page.getByRole('combobox', {name:'切换当前项目', exact:true}).selectOption(String(project.id));
  const row = page.getByRole('row').filter({has:page.getByRole('button', {name:'项目删除验收', exact:true})});
  await row.getByRole('button', {name:'删除项目', exact:true}).click({timeout:3000});
  const dialog = page.getByRole('dialog', {name:'删除项目', exact:true});
  await expect(dialog).toContainText('项目删除验收');
  await expect(dialog).toContainText('无法恢复');
  await dialog.getByRole('button', {name:'取消', exact:true}).click();
  await expect(row).toBeVisible();
  await row.getByRole('button', {name:'删除项目', exact:true}).click();
  await dialog.getByRole('button', {name:'确认删除', exact:true}).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('combobox', {name:'切换当前项目', exact:true})).toHaveValue('1');
  expect((await page.request.get('/api/projects/' + project.id)).status()).toBe(404);
  await page.reload();
  await expect(row).toHaveCount(0);
  await page.getByRole('link', {name:'工艺配置', exact:true}).click();
  await expect(page.getByRole('heading', {name:'工艺配置', exact:true})).toBeVisible();
  await expect(page.getByText('项目不存在', {exact:true})).toHaveCount(0);

  const made = await page.request.post('/api/projects/1/clone', {headers:{'X-Standard-Time':'1'},
    data:{code:'DELETE-ARCHIVED-UI', name:'归档删除验收'}});
  const archived = await made.json();
  expect((await page.request.put('/api/projects/' + archived.id + '/archive', {headers:{'X-Standard-Time':'1'},
    data:{revision:archived.revision, archived:true}})).status()).toBe(200);
  await page.goto('/#projects');
  await page.reload();
  await page.getByRole('button', {name:'已归档', exact:true}).click();
  const archivedRow = page.getByRole('row').filter({has:page.getByRole('button', {name:'归档删除验收', exact:true})});
  await archivedRow.getByRole('button', {name:'删除项目', exact:true}).click();
  await dialog.getByRole('button', {name:'确认删除', exact:true}).click();
  await expect(archivedRow).toHaveCount(0);
  expect((await page.request.get('/api/projects/1')).status()).toBe(200);
});

test('项目列表可搜索、直接编辑基本信息并查看历史', async ({ page }) => {
  await page.goto('/#projects');
  await expect(page.getByRole('heading', {name:'项目管理', exact:true})).toBeVisible();
  const made = await page.request.post('/api/projects/1/clone', {headers:{'X-Standard-Time':'1'},
    data:{code:'SEARCH-EDIT-UI', name:'搜索编辑验收'}});
  expect(made.status()).toBe(201);
  const original = await made.json();
  await page.reload();
  const search = page.getByRole('searchbox', {name:'搜索项目', exact:true});
  await search.fill(' search-edit-ui ');
  const row = page.getByRole('row').filter({has:page.getByRole('button', {name:'搜索编辑验收', exact:true})});
  await expect(row).toBeVisible({timeout:3000});
  await expect(page.getByRole('row').filter({has:page.getByRole('button', {name:'GLY K011 PHEV', exact:true})})).toHaveCount(0);
  await search.fill('不匹配的项目编号');
  await expect(page.getByText('没有找到匹配的项目。', {exact:true})).toBeVisible();
  await page.getByRole('button', {name:'清空搜索', exact:true}).click();
  await row.getByRole('button', {name:'编辑项目', exact:true}).click();
  const editor = page.getByRole('dialog', {name:'编辑项目', exact:true});
  await expect(editor.getByLabel('项目名称', {exact:true})).toHaveValue('搜索编辑验收');
  await editor.getByLabel('项目名称', {exact:true}).fill('列表更新后的项目');
  await editor.getByLabel('目标 CT（秒 / 件）', {exact:true}).fill('60.125');
  await editor.getByLabel('产品型号 / 描述', {exact:true}).fill('新型号');
  await editor.getByLabel('项目备注', {exact:true}).fill('列表中直接修改');
  await editor.getByRole('button', {name:'保存修改', exact:true}).click();
  await expect(editor).toHaveCount(0);
  const updated = page.getByRole('row').filter({has:page.getByRole('button', {name:'列表更新后的项目', exact:true})});
  await expect(updated).toContainText('60.125');
  await updated.getByRole('button', {name:'保存记录', exact:true}).click();
  await expect(page.getByRole('dialog', {name:'项目保存记录', exact:true})).toContainText('V2');
  await page.getByRole('dialog').getByRole('button', {name:'关闭', exact:true}).click();
  const saved = await (await page.request.get('/api/projects/' + original.id)).json();
  expect(saved.assignments).toEqual(original.assignments);
  expect(saved.result.ct).toEqual(original.result.ct);
  await page.reload();
  await search.fill('列表更新后的项目');
  await expect(updated).toBeVisible();
});

test('整个标准工时工作区可切换英文，刷新保留语言和页面', async ({ page }) => {
  await page.goto('/#projects');
  await expect(page.getByRole('heading', {name:'项目管理', exact:true})).toBeVisible();
  await page.locator('.platform-header').getByRole('button', {name:'Switch to English', exact:true}).click();
  await expect(page.getByRole('heading', {name:'Project Management', exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', {name:'Project Management', exact:true})).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const pages = [
    ['home','Dashboard'], ['catalog','Standard Time Library'], ['categories','Operation Categories'],
    ['config/1','Process Configuration'], ['route/1','Process Routing'], ['analysis/1','Cycle Time Analysis'],
    ['balance/1','Line Balancing'], ['transfer','Import / Export'], ['settings','Settings'],
  ];
  const leftovers: Record<string, string[]> = {};
  for (const [route, title] of pages) {
    await page.goto('/#' + route);
    await expect(page.getByRole('heading', {name:title, exact:true})).toBeVisible();
    await expect(page.getByRole('complementary', {name:'Main navigation'})).toBeVisible();
    leftovers[route] = await page.locator('.content').evaluate(root => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const found = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const parent = node.parentElement;
        if (!parent || parent.closest('[translate="no"], script, style, textarea') || !parent.getClientRects().length) continue;
        if (/\p{Script=Han}/u.test(node.textContent ?? '')) found.push(node.textContent?.trim() ?? '');
      }
      return [...new Set(found)];
    });
  }
  expect(leftovers).toEqual(Object.fromEntries(pages.map(([route]) => [route, []])));
  await page.getByRole('button', {name:'Switch to Chinese', exact:true}).click();
  await expect(page.getByRole('heading', {name:'系统设置', exact:true})).toBeVisible();
});

test('语言切换保留弹窗输入，英文操作保存原始项目数据', async ({ page }) => {
  await page.goto('/#projects');
  await expect(page.getByRole('heading', {name:'项目管理', exact:true})).toBeVisible();
  await page.locator('.platform-header').getByRole('button', {name:'Switch to English', exact:true}).click();
  await page.locator('.page-heading').getByRole('button', {name:'New project', exact:true}).click();
  let dialog = page.getByRole('dialog', {name:'New project', exact:true});
  await dialog.getByLabel('Project code', {exact:true}).fill('BILINGUAL-UI');
  await dialog.getByLabel('Project name', {exact:true}).fill('项目中英文验收');
  await dialog.getByLabel('Target CT (s / unit)', {exact:true}).fill('80.125');
  await dialog.getByRole('button', {name:'Switch to Chinese', exact:true}).click();
  dialog = page.getByRole('dialog', {name:'新建项目', exact:true});
  await expect(dialog.getByLabel('项目名称', {exact:true})).toHaveValue('项目中英文验收');
  await expect(dialog.getByLabel('目标 CT（秒 / 件）', {exact:true})).toHaveValue('80.125');
  await dialog.getByRole('button', {name:'Switch to English', exact:true}).click();
  dialog = page.getByRole('dialog', {name:'New project', exact:true});
  await dialog.getByRole('button', {name:'Create project', exact:true}).click();
  await expect(page.getByRole('heading', {name:'Process Configuration', exact:true})).toBeVisible();
  await page.getByRole('link', {name:'Project Management', exact:true}).click();
  const row = page.getByRole('row').filter({has:page.getByRole('button', {name:'项目中英文验收', exact:true})});
  await expect(row).toBeVisible();
  await row.getByRole('button', {name:'Edit project', exact:true}).click();
  const editor = page.getByRole('dialog', {name:'Edit project', exact:true});
  await editor.getByLabel('Project notes', {exact:true}).fill('保留原始中文备注');
  await editor.getByLabel('Project code', {exact:true}).fill('GLY-K011-PHEV');
  await editor.getByRole('button', {name:'Save changes', exact:true}).click();
  await expect(editor.getByRole('alert')).toContainText('The code already exists');
  await editor.getByLabel('Project code', {exact:true}).fill('BILINGUAL-UI');
  await editor.getByRole('button', {name:'Save changes', exact:true}).click();
  await expect(editor).toHaveCount(0);
  page.once('dialog', async confirmation => {
    expect(confirmation.message()).toContain('Archive');
    expect(confirmation.message()).toContain('项目中英文验收');
    await confirmation.accept();
  });
  await row.getByRole('button', {name:'Archive project', exact:true}).click();
  await page.getByRole('button', {name:'Archived', exact:true}).click();
  await expect(row).toBeVisible();
  const projects = await (await page.request.get('/api/projects')).json();
  const saved = projects.find((project: {code:string}) => project.code === 'BILINGUAL-UI');
  expect(saved.name).toBe('项目中英文验收');
  expect(saved.remark).toBe('保留原始中文备注');
  expect(saved.target_ct).toBe('80.125');
  await page.screenshot({path:test.info().outputPath('project-management-english.png')});
  await page.setViewportSize({width:390, height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:test.info().outputPath('project-management-english-mobile.png')});
});

test('全平台共用语言切换，包装模块同步且保留输入和计算结果', async ({ page }) => {
  await page.goto('/?module=packaging');
  const packaging = page.locator('iframe.packaging-frame').contentFrame();
  await expect(packaging.getByRole('heading', {name:'燃油箱通用包装方案设计系统', exact:true})).toBeVisible();
  await expect(packaging.getByRole('button', {name:'Switch to English', exact:true})).toHaveCount(0);
  const toggle = page.locator('.platform-header').getByRole('button', {name:'Switch to English', exact:true});
  await expect(toggle).toBeVisible();
  await packaging.getByRole('navigation', {name:'包装模块'}).getByRole('button', {name:'壳体纸箱包装', exact:true}).click();
  await packaging.getByRole('button', {name:'载入 MIA 壳体参考尺寸'}).click();
  const length = await packaging.getByLabel('产品长度', {exact:true}).inputValue();
  await packaging.getByRole('button', {name:'生成包装方案', exact:true}).click();
  await expect(packaging.getByRole('region', {name:'壳体纸箱包装最终展示', exact:true})).toBeVisible();
  await toggle.click();
  await expect(packaging.getByRole('heading', {name:'Fuel Tank Packaging Design System', exact:true})).toBeVisible();
  await expect(packaging.getByLabel('Product length', {exact:true})).toHaveValue(length);
  await expect(packaging.locator('.final-presentation')).toBeVisible();
  await expect(packaging.getByRole('button', {name:'Switch to Chinese', exact:true})).toHaveCount(0);
  const navigation = page.getByRole('navigation', {name:'Platform navigation'});
  await navigation.getByRole('link', {name:'Industrialization Training', exact:true}).click();
  await expect(page.getByRole('heading', {name:'Industrialization Training', exact:true})).toBeVisible();
  await navigation.getByRole('link', {name:'Quotation', exact:true}).click();
  await expect(page.getByRole('heading', {name:'Quotation', exact:true})).toBeVisible();
  await navigation.getByRole('link', {name:'Standard Time & Line Balancing', exact:true}).click();
  await expect(page.getByRole('heading', {name:'Dashboard', exact:true})).toBeVisible();
  await navigation.getByRole('link', {name:'Packaging Design', exact:true}).click();
  await expect(packaging.getByLabel('Product length', {exact:true})).toHaveValue(length);
  await expect(packaging.locator('.final-presentation')).toBeVisible();
  await page.reload();
  await expect(packaging.getByRole('heading', {name:'Fuel Tank Packaging Design System', exact:true})).toBeVisible();
  await page.locator('.platform-header').getByRole('button', {name:'Switch to Chinese', exact:true}).click();
  await expect(packaging.getByRole('heading', {name:'燃油箱通用包装方案设计系统', exact:true})).toBeVisible();
  await expect(packaging.getByRole('button', {name:'Switch to English', exact:true})).toHaveCount(0);
});

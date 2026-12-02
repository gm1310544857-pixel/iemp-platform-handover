import { expect, test, type Page } from '@playwright/test';

async function openSample(page: Page) {
  await page.goto('/#config/1');
  await page.getByLabel('账号', { exact: true }).fill('e2e');
  await page.getByLabel('密码', { exact: true }).fill('BrowserTest-421!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '工艺配置' })).toBeVisible();
}

test('工艺配置按当前工序显示库中最新名称', async ({ page }) => {
  await openSample(page);
  const headers = {'X-Standard-Time': '1'};
  const categories = await (await page.request.get('/api/categories')).json();
  const categoryId = categories.find((item: {code: string}) => item.code === 'PUMP').id;
  const input = {category_id:categoryId, code:'CFG-LABEL-A', name:'Original catalog label', name_zh:'',
    seconds:'5', remark:'', active:true, reason:''};
  const first = await page.request.post('/api/operations', {headers, data:input});
  const second = await page.request.post('/api/operations', {headers, data:{...input, code:'CFG-LABEL-B', name:'Selected catalog label'}});
  expect(first.status()).toBe(201);
  expect(second.status()).toBe(201);
  const firstOperation = await first.json();
  const secondOperation = await second.json();
  const project = await page.request.post('/api/projects', {headers, data:{code:'CFG-LABEL-PROJECT', name:'工序名称验收',
    target_ct:'90', stations:['ST1'], resources:[{code:'OP1', resource_type:'OPERATOR'}],
    assignments:[{station:'ST1', resource:'OP1', operation_id:firstOperation.id}],
  }});
  expect(project.status()).toBe(201);
  const savedProject = await project.json();
  const path = '/api/projects/' + savedProject.id;
  await page.goto('/#config/' + savedProject.id);
  const nameCell = page.locator('.config-table .op-name');
  await expect(nameCell).toHaveText(input.name);
  const updated = await page.request.put('/api/operations/' + firstOperation.id, {headers, data:{...input,
    name:'Renamed catalog label', seconds:'8', reason:'UI verification', version:firstOperation.version,
  }});
  expect(updated.ok()).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(nameCell).toHaveText('Renamed catalog label');
  await page.getByLabel('搜索配置工序').fill('Renamed catalog');
  await expect(nameCell).toHaveText('Renamed catalog label');
  expect((await (await page.request.get(path)).json()).assignments).toEqual(savedProject.assignments);
  await page.getByLabel('搜索配置工序').clear();
  await page.getByLabel('工序编号', {exact:true}).selectOption(String(secondOperation.id));
  await expect(nameCell).toHaveText('Selected catalog label');
});

test('从工艺配置保存方案并导入另一个项目', async ({ page }) => {
  await openSample(page);
  const source = await (await page.request.get('/api/projects/1')).json();
  const created = await page.request.post('/api/projects', {
    headers: {'X-Standard-Time': '1'},
    data: {code:'IMPORT-CONFIG', name:'方案导入验收', target_ct:'85'},
  });
  expect(created.status()).toBe(201);
  const target = await created.json();
  const targetPath = '/api/projects/' + target.id;
  const route = await (await page.request.get(targetPath + '/route')).json();
  const draft = await page.request.post(targetPath + '/route/drafts', {headers: {'X-Standard-Time': '1'}, data: {
    revision: target.revision, definition: {...route.builtin_preset.definition, configuration_only:true},
  }});
  expect(draft.status()).toBe(201);
  const published = await page.request.post(targetPath + '/route/drafts/' + (await draft.json()).id + '/apply', {
    headers: {'X-Standard-Time': '1'}, data: {revision:target.revision, confirmed:true},
  });
  expect(published.ok()).toBe(true);
  await page.reload();
  await page.getByRole('button', { name:'保存为方案', exact:true }).click();
  const save = page.getByRole('dialog', {name:'保存为方案', exact:true});
  await save.getByLabel('方案名称').fill('GLY 试产配置');
  const planned = page.waitForResponse(response => response.url().endsWith('/api/configuration-plans')
    && response.request().method() === 'POST');
  await save.getByRole('button', {name:'保存方案', exact:true}).click();
  const plan = await (await planned).json();
  await expect(save).toBeHidden();

  await page.getByRole('combobox', {name:'切换当前项目'}).selectOption(String(target.id));
  await expect(page).toHaveURL(new RegExp('#config/' + target.id + '$'));
  await page.getByRole('button', {name:'导入方案', exact:true}).click();
  const importing = page.getByRole('dialog', {name:'导入工艺配置方案', exact:true});
  await importing.getByLabel('选择工艺配置方案').selectOption(String(plan.id));
  await expect(importing).toContainText('方案导入验收');
  await expect(importing).toContainText(source.assignments.length + ' 条工序');
  await importing.getByRole('button', {name:'确认导入', exact:true}).click();
  await expect(importing).toBeHidden();
  await expect(page.locator('#project-config').getByText('已保存', {exact:true})).toBeVisible();
  await expect(page.locator('.config-table tbody tr')).toHaveCount(source.assignments.length);
  const saved = await (await page.request.get(targetPath)).json();
  expect(saved.revision).toBe(3);
  expect(saved.target_ct).toBe('85');
  expect(saved.assignments.map((row: {operation_id: number}) => row.operation_id))
    .toEqual(source.assignments.map((row: {operation_id: number}) => row.operation_id));
  expect((await (await page.request.get(targetPath + '/versions/2')).json()).configuration.assignments).toEqual([]);
  expect((await (await page.request.get(targetPath + '/route')).json()).active_edges.length).toBeGreaterThan(0);
  expect(await (await page.request.get('/api/projects/1')).json()).toEqual(source);
});

test('跨类别批量添加、待分配、批量分配和撤销', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: '添加工序', exact: true }).click();
  const picker = page.getByRole('dialog');
  await picker.getByLabel('搜索工序').fill('PUMP-LD');
  await picker.getByRole('checkbox', { name: '选择 PUMP-LD' }).check();
  await picker.getByLabel('数量 PUMP-LD').fill('2');
  await picker.getByLabel('搜索工序').fill('SWEDGE-LD');
  await picker.getByRole('checkbox', { name: '选择 SWEDGE-LD' }).check();
  await picker.getByLabel('目标工位').selectOption('ST4');
  await picker.getByRole('button', { name: '预览添加' }).click();
  await page.screenshot({ path: test.info().outputPath('batch-picker.png') });
  await picker.getByRole('button', { name: '确认添加' }).click();
  await expect(picker).toBeHidden();
  const rows = page.locator('.config-table tbody tr');
  await expect(rows).toHaveCount(22);
  await expect(rows.last().getByText('资源待分配', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '保存项目' })).toBeDisabled();

  await page.getByLabel('筛选工位').selectOption({ label: 'ST4' });
  await page.getByLabel('搜索配置工序').fill('PUMP-LD');
  await expect(rows).toHaveCount(2);
  await page.getByRole('checkbox', { name: '全选当前筛选结果' }).check();
  await page.getByLabel('批量资源').selectOption('OP4');
  await page.getByRole('button', { name: '应用资源' }).click();
  await expect(rows.first().getByLabel('分配资源')).toHaveValue('OP4');
  await expect(rows.last().getByLabel('分配资源')).toHaveValue('OP4');
  await page.getByLabel('搜索配置工序').fill('SWEDGE-LD');
  await rows.first().getByLabel('分配资源').selectOption('OP4');
  const ct = page.locator('.metric').filter({ hasText: '整线 CT' });
  await expect(ct).toContainText('84.5');
  await page.getByRole('region', { name: '工序编辑区' }).focus();
  await page.keyboard.press('Control+z');
  await expect(rows.first().getByText('资源待分配', { exact: true })).toBeVisible();
  await rows.first().getByLabel('分配资源').selectOption('OP4');
  await expect(ct).toContainText('84.5');
  await page.getByLabel('搜索配置工序').fill('PUMP-LD');
  await page.getByLabel('批量工位').selectOption('ST2');
  await page.getByRole('button', { name: '应用工位' }).click();
  await expect(rows).toHaveCount(0);
  await page.getByLabel('筛选工位').selectOption({ label: 'ST2' });
  await expect(rows).toHaveCount(2);
  await page.getByLabel('批量资源').selectOption('M1');
  await page.getByRole('button', { name: '应用资源' }).click();
  await expect(ct).toContainText('74.5');
  await page.getByRole('button', { name: '批量复制' }).click();
  await expect(rows).toHaveCount(4);
  await page.getByRole('button', { name: '批量上移' }).click();
  await expect(rows.nth(1)).toHaveAttribute('data-assignment-key', '23');
  await page.getByRole('region', { name: '工序编辑区' }).focus();
  page.once('dialog', dialog => dialog.accept());
  await page.keyboard.press('Delete');
  await expect(rows).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(rows).toHaveCount(4);
});

test('Excel 粘贴逐行预览，工位分组可折叠和拖放', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: '粘贴导入' }).click();
  const paste = page.getByRole('dialog', { name: '从 Excel 粘贴工序' });
  const input = paste.getByRole('textbox', { name: 'Excel 粘贴内容' });
  const header = '工序编号\t工位编号\t执行资源编号\t工序顺序\t工时（秒）\n';
  await input.fill(header + 'PUMP-LD\tST4\tOP4\t2\t999\nUNKNOWN\tBAD\tMISSING\t1\t2');
  await expect(paste.getByText(/工序.*不存在/).first()).toBeVisible();
  await expect(paste.getByText(/工位.*不存在/).first()).toBeVisible();
  await expect(paste.getByRole('button', { name: '确认加入配置' })).toBeDisabled();
  await input.fill(header + 'PUMP-LD\tST4\tOP4\t2\t999\nHLT-LD\tST4\tOP4\t1\t999');
  await paste.getByRole('button', { name: '确认加入配置' }).click();
  const rows = page.locator('.config-table tbody tr');
  await expect(rows).toHaveCount(21);
  await expect(rows.nth(19).getByLabel('工序编号').locator('option:checked')).toHaveText('HLT-LD');
  await expect(rows.last().getByRole('cell', { name: /5 V1/ })).toBeVisible();
  const ct = page.locator('.metric').filter({ hasText: '整线 CT' });
  await expect(ct).toContainText('82.5');
  await page.getByRole('button', { name: '按工位分组', exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath('station-groups.png') });
  const station = page.getByRole('region', { name: '工位 ST4', exact: true });
  await expect(station.getByText('82.5 秒', { exact: true })).toBeVisible();
  await station.getByRole('button', { name: '折叠 ST4' }).click();
  await expect(station.getByRole('row')).toHaveCount(0);
  await station.getByRole('button', { name: '展开 ST4' }).click();
  await page.setViewportSize({ width: 1440, height: 2050 });
  const target = page.getByRole('region', { name: '工位 ST2', exact: true });
  await station.locator('tr[data-assignment-key="21"]').getByRole('button', { name: '拖动工序' })
    .dragTo(target.locator('.station-group-header'));
  await expect(target.getByRole('row').last().getByLabel('工序编号').locator('option:checked')).toHaveText('PUMP-LD');
  await expect(target.getByRole('row').last().getByRole('cell', { name: /5 V1/ })).toBeVisible();
  await target.locator('tr[data-assignment-key="21"]').getByRole('checkbox').check();
  const region = page.getByRole('region', { name: '工序编辑区' });
  const copied = await region.evaluate(element => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }));
    return clipboardData.getData('text/plain');
  });
  expect(copied).toContain('PUMP\tPUMP-LD\tST2\tOP4');
  await region.evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  }, copied);
  await expect(paste.getByRole('textbox', { name: 'Excel 粘贴内容' })).toHaveValue(copied);
  await expect(paste.getByRole('button', { name: '确认加入配置' })).toBeEnabled();
  await paste.getByRole('button', { name: '取消' }).click();
});

test('从新建项目入口复制已有方案并修改参数', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: '新建项目', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建项目' });
  await dialog.getByRole('combobox', { name: '创建方式' }).selectOption('copy');
  await dialog.getByRole('combobox', { name: '来源项目' }).selectOption('1');
  await dialog.getByRole('textbox', { name: '项目编号', exact: true }).fill('CLONE-FROM-NEW');
  await dialog.getByRole('textbox', { name: '项目名称', exact: true }).fill('独立复制方案');
  await dialog.getByRole('spinbutton', { name: /目标 CT/ }).fill('60');
  await dialog.getByRole('button', { name: '创建项目', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#project-config').getByLabel('项目编号')).toHaveValue('CLONE-FROM-NEW');
  await expect(page.locator('#project-config').getByLabel(/目标 CT/)).toHaveValue('60');
  await expect(page.locator('.config-table tbody tr')).toHaveCount(19);
  const ct = page.locator('.metric').filter({ hasText: '整线 CT' });
  await expect(ct).toContainText('69.5');
  await page.getByRole('button', { name: '粘贴导入' }).click();
  const paste = page.getByRole('dialog', { name: '从 Excel 粘贴工序' });
  await paste.getByRole('textbox', { name: 'Excel 粘贴内容' }).fill('PUMP-LD\tST4\tOP4\nPUMP-LD\tST4\tOP4');
  await paste.getByRole('button', { name: '确认加入配置' }).click();
  await expect(ct).toContainText('79.5');
  await page.getByRole('button', { name: '保存项目' }).click();
  await expect(page.locator('#project-config').getByText('已保存', {exact:true})).toBeVisible();
  await page.reload();
  await expect(page.locator('.config-table tbody tr')).toHaveCount(21);
  await expect(ct).toContainText('79.5');
  await page.goto('/#config/1');
  await expect(page.locator('#project-config').getByLabel(/目标 CT/)).toHaveValue('90');
  await expect(page.locator('.config-table tbody tr')).toHaveCount(19);
});

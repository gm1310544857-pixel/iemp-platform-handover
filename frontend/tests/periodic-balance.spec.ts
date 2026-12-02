import { expect, test } from '@playwright/test';

test('固定两站下跨站减员并计入往返走动时间', async ({ page }) => {
  await page.goto('/#balance/1');
  await page.getByLabel('账号', { exact: true }).fill('e2e');
  await page.getByLabel('密码', { exact: true }).fill('BrowserTest-421!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '线平衡优化', exact: true })).toBeVisible();
  const headers = { 'X-Standard-Time': '1' };
  const seed = await (await page.request.get('/api/projects/1')).json();
  const operation = seed.assignments[0];
  const made = await page.request.post('/api/projects', { headers, data: {
    code: 'PERIODIC-BALANCE-E2E', name: '周期排程跨站验收', target_ct: '15', stations: ['ST1', 'ST2'],
    resources: [...['OP1', 'OP2'].map(code => ({ code, resource_type: 'OPERATOR' })), { code: 'M1', resource_type: 'MACHINE' }],
    assignments: [1, 2].map(index => ({ operation_id: operation.operation_id, station: 'ST' + index, resource: 'OP' + index })),
  } });
  expect(made.status()).toBe(201);
  const project = await made.json();
  const root = '/api/projects/' + project.id;
  const policy = await page.request.put(root + '/balance/policy', { headers, data: { revision: project.revision, policy: {
    resources: Object.fromEntries([1, 2].map(index => ['OP' + index, { station: 'ST' + index, qualified_categories: [operation.category] }])),
    operations: Object.fromEntries(project.assignments.map((row: {id: number; station: string}) => [row.id,
      { mode: 'FIXED', stations: [row.station], time_kind: 'OPERATOR', confirmed: true }])),
  } } });
  expect(policy.status()).toBe(200);

  await page.goto('/#balance/' + project.id);
  await expect(page.getByRole('radio', { name: '最少人员优化' })).toBeVisible();
  await expect(page.getByRole('button', { name: '设备容量', exact: true })).toHaveCount(0);
  await expect(page.getByText(/· 当前保存方案 V/)).toHaveCount(0);

  await page.getByRole('radio', { name: '最少人员优化' }).check();
  await page.getByRole('spinbutton', {name:'人工线平衡率上限（%）', exact:true}).fill('100');
  await page.screenshot({ path: test.info().outputPath('四种优化目标.png'), fullPage: true });
  await page.getByRole('button', { name: '开始优化', exact: true }).click();
  await expect(page.getByRole('img', { name: '工位节拍优化前后对比' })).toBeVisible();
  await expect(page.getByRole('img', { name: '操作员负荷优化前后对比' })).toBeVisible();
  await expect(page.getByRole('table', { name: '工位节拍明细' }).getByRole('row', { name: /ST1/ })).toBeVisible();
  await expect(page.getByRole('table', { name: '操作员负荷明细' })).toContainText('含走动 4 秒');
  const metrics = page.getByRole('region', {name:'线平衡指标'});
  const before = metrics.getByRole('group', {name:'优化前', exact:true});
  const after = metrics.getByRole('group', {name:'优化后', exact:true});
  await expect(before.getByRole('group', {name:'整线 CT'})).toContainText('5 秒');
  await expect(after.getByRole('group', {name:'整线 CT'})).toContainText('14 秒');
  const firstRow = await before.boundingBox();
  const secondRow = await after.boundingBox();
  expect(secondRow!.y).toBeGreaterThanOrEqual(firstRow!.y + firstRow!.height);
  for (const name of ['方案指标对比', '负荷对比', '连续生产排程', '工序迁移关系', '候选草稿', '设备负荷']) {
    await expect(page.getByRole('heading', {name, exact:true})).toHaveCount(0);
  }
  await expect(page.getByText('已通过连续生产校验', { exact: true })).toBeVisible();
  const allocation = page.getByRole('table', { name: '优化后工序分配表' });
  const operationRows = allocation.getByRole('row').filter({ has: page.getByRole('cell', { name: operation.code, exact: true }) });
  await expect(operationRows).toHaveCount(2);
  await expect(operationRows.nth(0).getByRole('cell', { name: 'ST1', exact: true })).toBeVisible();
  await expect(operationRows.nth(1).getByRole('cell', { name: 'ST2', exact: true })).toBeVisible();
  await expect(operationRows.first()).toContainText(operation.category);
  await expect(operationRows.first()).toContainText(operation.name);
  await expect(operationRows.first()).toContainText('V' + operation.operation_version);
  await expect(operationRows.filter({ hasText: '已调整' })).toHaveCount(1);
  await page.getByLabel('仅看变动').check();
  await expect(operationRows).toHaveCount(1);
  await page.getByLabel('仅看变动').uncheck();
  await expect(operationRows).toHaveCount(2);
  const resources = await operationRows.evaluateAll(rows => rows.map(row => row.querySelector('td:nth-child(7)')?.firstChild?.textContent));
  expect(resources[0]).toBeTruthy();
  expect(resources[0]).toBe(resources[1]);
  await expect(page.getByText(/人员走动/)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('跨站减员节拍对比.png'), fullPage: true });
});

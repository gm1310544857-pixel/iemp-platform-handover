import { expect, test, type Page } from '@playwright/test';

const headers = { 'X-Standard-Time': '1' };
async function login(page: Page) {
  await page.goto('/#balance/1');
  await page.getByLabel('账号', { exact: true }).fill('e2e');
  await page.getByLabel('密码', { exact: true }).fill('BrowserTest-421!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '线平衡优化', exact: true })).toBeVisible();
}
async function makeProject(page: Page, code: string, count = 2, target = '20') {
  const library = await (await page.request.get('/api/operations?size=100')).json();
  const source = library.items.find((row: {category: string}) => row.category === 'Final');
  const madeOperation = await page.request.post('/api/operations', { headers, data: {
    code: code + '-TASK', name: '人工任务', name_zh: '人工任务', category_id: source.category_id,
    seconds: '5', active: true, remark: '',
  } });
  expect(madeOperation.status()).toBe(201);
  const operation = await madeOperation.json();
  const created = await page.request.post('/api/projects', { headers, data: {
    code, name: code + ' 验收', target_ct: target, stations: ['ST1', 'ST2'],
    resources: ['OP1', 'OP2'].map(code => ({ code, resource_type: 'OPERATOR' })),
    assignments: Array.from({ length: count }, (_, index) => ({ operation_id: operation.id,
      station: index < count - 1 ? 'ST1' : 'ST2', resource: index < count - 1 ? 'OP1' : 'OP2' })),
  } });
  expect(created.status()).toBe(201);
  return created.json();
}

test('优化历史可取消删除或确认删除，保留项目版本并支持英文', async ({ page }) => {
  await login(page);
  const project = await makeProject(page, 'DELETE-RUN-UI');
  const path = '/api/projects/' + project.id;
  await page.goto('/#balance/' + project.id);
  await page.getByRole('radio', {name:'最少人员优化', exact:true}).check();
  await page.getByRole('button', {name:'开始优化', exact:true}).click();
  await expect(page.getByRole('button', {name:'保存为新版本', exact:true})).toBeVisible();
  await page.getByRole('button', {name:'保存为新版本', exact:true}).click();
  await page.getByLabel('草稿名称', {exact:true}).fill('待删除的历史草稿');
  await page.getByRole('button', {name:'保存草稿', exact:true}).click();
  await expect(page.getByRole('button', {name:'应用此方案', exact:true})).toBeVisible();
  const before = await (await page.request.get(path)).json();
  const versions = await (await page.request.get(path + '/versions')).json();
  const runs = await (await page.request.get(path + '/balance/runs')).json();
  expect(runs).toHaveLength(1);
  const runPath = path + '/balance/runs/' + runs[0].id;
  expect((await (await page.request.get(runPath)).json()).drafts).toHaveLength(1);
  await page.getByRole('button', {name:'优化历史', exact:true}).click();
  await page.getByRole('button', {name:'删除优化记录', exact:true}).click();
  let dialog = page.getByRole('dialog', {name:'删除优化记录', exact:true});
  await expect(dialog).toContainText('已应用的项目版本会保留');
  await dialog.getByRole('button', {name:'取消', exact:true}).click();
  await expect(page.getByRole('button', {name:'删除优化记录', exact:true})).toBeVisible();
  await page.locator('.platform-header').getByRole('button', {name:'Switch to English', exact:true}).click();
  await page.getByRole('button', {name:'Delete optimization record', exact:true}).click();
  dialog = page.getByRole('dialog', {name:'Delete optimization record', exact:true});
  await expect(dialog).toContainText('Applied project versions are retained');
  await dialog.getByRole('button', {name:'Confirm deletion', exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('No optimization runs.', {exact:true})).toBeVisible();
  expect((await page.request.get(runPath)).status()).toBe(404);
  expect(await (await page.request.get(path)).json()).toEqual(before);
  expect(await (await page.request.get(path + '/versions')).json()).toEqual(versions);
  await page.reload();
  await page.getByRole('button', {name:'Optimization history', exact:true}).click();
  await expect(page.getByText('No optimization runs.', {exact:true})).toBeVisible();
  await expect(page.getByRole('button', {name:'Advanced settings', exact:true})).toHaveCount(0);
});

test('GLY 四种目标共用入口，高级设置已移除', async ({ page }) => {
  await login(page);
  for (const name of ['最少工作站优化', '最少人员优化', '综合优化', '瓶颈工位优化']) {
    await expect(page.getByRole('radio', { name, exact: true })).toBeVisible();
  }
  await expect(page.locator('.metric').filter({ hasText: '整线 CT' }).first()).toContainText('69.5');
  await expect(page.getByRole('spinbutton', { name: '目标工作站数', exact: true })).toHaveValue('4');
  await page.getByRole('radio', { name: '综合优化', exact: true }).check();
  await page.getByLabel('综合优化策略').selectOption('STATIONS_FIRST');
  await expect(page.getByLabel('综合优化策略')).toHaveValue('STATIONS_FIRST');
  await expect(page.getByRole('button', { name: '高级设置', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '设备容量', exact: true })).toHaveCount(0);
});

test('三种优化可在自动求解和手动指定数量之间切换', async ({ page }) => {
  await login(page);
  const project = await makeProject(page, 'BALANCE-COUNTS');
  const path = '/api/projects/' + project.id + '/balance';
  await page.goto('/#balance/' + project.id);
  const stationMode = page.getByLabel('工作站数设置');
  const staffMode = page.getByLabel('人员数量设置');
  const stationCount = page.getByRole('spinbutton', {name:'目标工作站数', exact:true});
  const staffCount = page.getByRole('spinbutton', {name:'目标人员数量', exact:true});
  const laborLimit = page.getByRole('spinbutton', {name:'人工线平衡率上限（%）', exact:true});
  const after = page.getByRole('group', {name:'优化后', exact:true});
  async function run(settings: {target_stations?: number; target_staff?: number}) {
    const started = page.waitForResponse(response => response.url().endsWith(path + '/periodic/runs')
      && response.request().method() === 'POST');
    await page.getByRole('button', {name:'开始优化', exact:true}).click();
    const response = await started;
    expect(response.status()).toBe(202);
    const body = response.request().postDataJSON();
    expect(body.target_stations).toBe(settings.target_stations);
    expect(body.target_staff).toBe(settings.target_staff);
    expect(body.max_labor_balance_pct).toBe(await laborLimit.inputValue());
    const summary = await response.json();
    await expect.poll(async () => (await (await page.request.get(path + '/runs/' + summary.id)).json()).status)
      .toBe('COMPLETED');
    await expect(page.getByRole('button', {name:'开始优化', exact:true})).toBeEnabled();
  }
  await expect(stationMode).toHaveValue('manual');
  await expect(laborLimit).toHaveValue('85');
  await stationMode.selectOption('automatic');
  await expect(stationCount).toHaveCount(0);
  await run({});
  await expect(after.getByRole('group', {name:'工作站数'})).toContainText('1 站');

  await page.getByRole('radio', {name:'最少人员优化', exact:true}).check();
  await expect(staffMode).toHaveValue('automatic');
  await staffMode.selectOption('manual');
  await staffCount.fill('2');
  await laborLimit.fill('82.5');
  await run({target_staff:2});
  await expect(after.getByRole('group', {name:'人员数量'})).toContainText('2 人');

  await page.getByRole('radio', {name:'综合优化', exact:true}).check();
  await expect(stationMode).toHaveValue('automatic');
  await expect(staffMode).toHaveValue('automatic');
  await page.getByLabel('综合优化策略').selectOption('PARETO');
  await stationMode.selectOption('manual');
  await stationCount.fill('1');
  await staffMode.selectOption('manual');
  await staffCount.fill('2');
  await run({target_stations:1, target_staff:2});
  await expect(after.getByRole('group', {name:'工作站数'})).toContainText('1 站');
  await expect(after.getByRole('group', {name:'人员数量'})).toContainText('2 人');
});

test('周期候选保存、刷新、应用并回退，试算 CT 独立于项目目标', async ({ page }) => {
  await login(page);
  const project = await makeProject(page, 'PERIODIC-VERSIONS', 4, '60');
  const url = '/api/projects/' + project.id;
  await page.goto('/#balance/' + project.id);
  await page.getByRole('radio', { name: '最少人员优化', exact: true }).check();
  await page.getByLabel('本次目标 CT（秒 / 件）').fill('30');
  await page.getByRole('spinbutton', {name:'人工线平衡率上限（%）', exact:true}).fill('100');
  await page.getByRole('button', { name: '开始优化', exact: true }).click();
  await expect(page.getByRole('img', { name: '工位节拍优化前后对比' })).toBeVisible();
  const metrics = page.getByRole('region', {name:'线平衡指标'});
  const before = metrics.getByRole('group', {name:'优化前', exact:true});
  const after = metrics.getByRole('group', {name:'优化后', exact:true});
  await expect(before.getByRole('group', {name:'工作站数'})).toContainText('2 站');
  await expect(after.getByRole('group', {name:'工作站数'})).toContainText('2 站');
  await expect(before.getByRole('group', {name:'人员数量'})).toContainText('2 人');
  await expect(after.getByRole('group', {name:'人员数量'})).toContainText('1 人');
  await expect(before.getByRole('group', {name:'工位线平衡率'})).toContainText('66.67%');
  await expect(after.getByRole('group', {name:'工位线平衡率'})).toContainText('41.67%');
  await expect(before.getByRole('heading', {name:'优化前', exact:true})).toBeVisible();
  await expect(page.getByText(/· 当前保存方案 V/)).toHaveCount(0);
  await expect(page.getByText('瓶颈工位', {exact:true})).toHaveCount(0);
  const exportLink = page.locator('.page-heading').getByRole('link', {name:'导出 Excel', exact:true});
  const [download] = await Promise.all([page.waitForEvent('download'), exportLink.click()]);
  expect(download.suggestedFilename()).toBe('PERIODIC-VERSIONS 验收-线平衡优化方案.xlsx');
  expect(await download.failure()).toBeNull();
  await page.getByRole('button', { name: '保存为新版本' }).click();
  await page.getByLabel('草稿名称').fill('周期减员候选');
  await page.getByRole('button', { name: '保存草稿', exact: true }).click();
  await expect(page.getByText('周期减员候选', { exact: true })).toBeVisible();
  expect((await (await page.request.get(url)).json()).revision).toBe(1);
  await page.reload();
  await page.getByRole('button', { name: '应用此方案', exact: true }).click();
  await page.getByRole('button', { name: '确认应用', exact: true }).click();
  await expect(page.getByText('候选已应用为 V2', {exact:true})).toBeVisible();
  const saved = await (await page.request.get(url)).json();
  expect(Number(saved.target_ct)).toBe(60);
  expect(saved.result.operator_count).toBe(1);
  await page.getByRole('button', { name: '优化历史', exact: true }).click();
  await page.getByRole('button', { name: '回退到 V1', exact: true }).click();
  await page.getByRole('button', { name: '确认回退', exact: true }).click();
  await expect(page.getByText('已从 V1 恢复为 V3', {exact:true})).toBeVisible();
  expect((await (await page.request.get(url)).json()).result.operator_count).toBe(2);
});

test('工艺配置有未保存修改时引导先保存再优化', async ({ page }) => {
  await login(page);
  await page.goto('/#config/1');
  await page.locator('#project-config').getByLabel(/目标 CT/).fill('85');
  await page.getByRole('link', { name: '线平衡优化', exact: true }).click();
  await expect(page).toHaveURL(/#config\/1$/);
  await expect(page.getByText('工艺配置有未保存的修改，请先点击「保存项目」。')).toBeVisible();
});

test('人工试排可调整资源、撤销恢复并保存周期草稿', async ({ page }) => {
  await login(page);
  const project = await makeProject(page, 'PERIODIC-BOARD');
  await page.goto('/#balance/' + project.id);
  await page.getByRole('button', { name: '人工拖拽调整', exact: true }).click();
  const metrics = page.getByRole('region', {name:'线平衡指标'});
  const before = metrics.getByRole('group', {name:'优化前', exact:true});
  const after = metrics.getByRole('group', {name:'优化后', exact:true});
  await expect(before.getByRole('group', {name:'整线 CT'})).toContainText('5 秒');
  await expect(after.getByRole('group', {name:'整线 CT'})).toContainText('5 秒');
  await expect(after.getByRole('group', {name:'人工线平衡率'})).toContainText('100.00%');
  const original = page.getByRole('region', { name: '工位 ST1', exact: true });
  const target = page.getByRole('region', { name: '工位 ST2', exact: true });
  const inline = original.getByRole('combobox', {name:'1 PERIODIC-BOARD-TASK 执行资源', exact:true});
  await inline.selectOption('OP2');
  await expect(after.getByRole('group', {name:'人员数量'})).toContainText('1 人');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(inline).toHaveValue('OP1');
  await original.getByRole('button', { name: '1 PERIODIC-BOARD-TASK', exact: true }).click();
  await page.getByRole('combobox', { name: '目标工位', exact: true }).selectOption('ST2');
  await page.getByRole('combobox', { name: '目标资源', exact: true }).selectOption('OP2');
  await page.getByRole('button', { name: '调整到末尾', exact: true }).click();
  await expect(target.getByRole('button', { name: '1 PERIODIC-BOARD-TASK', exact: true })).toBeVisible();
  await expect(after.getByRole('group', {name:'整线 CT'})).toContainText('10 秒');
  await expect(after.getByRole('group', {name:'整线 UPH'})).toContainText('360.00');
  await expect(after.getByRole('group', {name:'工位线平衡率'})).toContainText('50.00%');
  await expect(after.getByRole('group', {name:'工作站数'})).toContainText('2 站');
  await expect(after.getByRole('group', {name:'人员数量'})).toContainText('1 人');
  await expect(before.getByRole('group', {name:'整线 CT'})).toContainText('5 秒');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(original.getByRole('button', { name: '1 PERIODIC-BOARD-TASK', exact: true })).toBeVisible();
  await expect(after.getByRole('group', {name:'整线 CT'})).toContainText('5 秒');
  await page.getByRole('button', { name: '恢复', exact: true }).click();
  await expect(after.getByRole('group', {name:'整线 CT'})).toContainText('10 秒');
  const remove = original.getByRole('button', {name:'删除空工作站 ST1', exact:true});
  await remove.click();
  await expect(original).toHaveCount(0);
  await expect(target.getByText('工作站 ST1', {exact:true})).toBeVisible();
  await expect(after.getByRole('group', {name:'工作站数'})).toContainText('1 站');
  await expect(after.getByRole('group', {name:'工位线平衡率'})).toContainText('100.00%');
  const add = page.getByRole('button', {name:'新增工作站', exact:true});
  await add.click();
  await expect(original).toBeVisible();
  await expect(after.getByRole('group', {name:'工作站数'})).toContainText('2 站');
  await add.click();
  await expect(page.getByRole('region', {name:'工位 ST3', exact:true})).toBeVisible();
  await expect(after.getByRole('group', {name:'工作站数'})).toContainText('3 站');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(original).toBeVisible();
  await expect(after.getByRole('group', {name:'工作站数'})).toContainText('2 站');
  await page.getByRole('button', { name: '恢复', exact: true }).click();
  await expect(after.getByRole('group', {name:'工作站数'})).toContainText('1 站');
  await page.getByRole('button', { name: '保存人工草稿', exact: true }).click();
  await expect(page.getByRole('img', { name: '工位节拍优化前后对比' })).toBeVisible();
  await expect(page.getByText('已通过连续生产校验', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '应用此方案', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '应用此方案', exact: true }).click();
  await page.getByRole('button', { name: '确认应用', exact: true }).click();
  await expect(page.getByText('候选已应用为 V2', {exact:true})).toBeVisible();
  const saved = await (await page.request.get('/api/projects/' + project.id)).json();
  expect(saved.periodic.station_groups).toEqual({ST1:['ST1','ST2']});
  expect(saved.assignments.map((item: {id: number}) => item.id)).toEqual([
    project.assignments[1].id, project.assignments[0].id,
  ]);
});

test('有顺序冲突的拖动保留在看板，切换项目加载各自工艺配置', async ({ page }) => {
  await login(page);
  const saved = await (await page.request.get('/api/projects/1')).json();
  const other = await makeProject(page, 'BOARD-SWITCH');
  await page.reload();
  await page.getByRole('button', { name: '人工拖拽调整', exact: true }).click();
  const origin = page.getByRole('region', { name: '工位 ST1', exact: true });
  const target = page.getByRole('region', { name: '工位 ST2', exact: true });
  const resourceCodes = saved.resources.map((item: {code: string}) => item.code);
  const operator = origin.getByRole('combobox', {name:'1 PUMP-LD 执行资源', exact:true});
  const machine = page.getByRole('combobox', {name:/HLT-ICV-1P 执行资源/});
  for (const picker of [operator, machine]) {
    await expect(picker.locator('option')).toHaveCount(resourceCodes.length);
    expect(await picker.locator('option').evaluateAll(items => items.map(item => (item as HTMLOptionElement).value))).toEqual(resourceCodes);
  }
  await operator.selectOption('M1');
  await expect(operator).toHaveValue('M1');
  await expect(page.getByText(/PUMP-LD 的资源类型不匹配/)).toBeVisible();
  await page.getByRole('button', {name:'撤销', exact:true}).click();
  await expect(operator).toHaveValue('OP1');
  await origin.getByRole('button', {name:'1 PUMP-LD', exact:true}).click();
  await expect(page.getByRole('combobox', {name:'目标资源', exact:true}).locator('option')).toHaveCount(resourceCodes.length);
  await page.getByRole('button', {name:'收起', exact:true}).click();
  const dropTarget = target.locator('.balance-drop-tail');
  await dropTarget.scrollIntoViewIfNeeded();
  await origin.getByRole('button', { name: '1 PUMP-LD', exact: true }).dragTo(dropTarget);
  await expect(target.getByRole('button', { name: '1 PUMP-LD', exact: true })).toBeVisible();
  await expect(page.getByText('试排待调整，可继续拖动或保存草稿。')).toBeVisible();
  await expect(page.getByText(/PUMP-LD（ST2）须排在/)).toBeVisible();
  const adjusted = page.getByRole('region', {name:'线平衡指标'}).getByRole('group', {name:'优化后', exact:true});
  await expect(adjusted.getByRole('group', {name:'整线 CT'})).toContainText('—');
  await expect(adjusted.getByRole('group', {name:'人员数量'})).toContainText(/\d 人/);
  await page.getByRole('button', { name: '保存人工草稿', exact: true }).click();
  await expect(page.getByRole('button', { name: '应用此方案', exact: true })).toBeDisabled();
  await expect(page.locator('.notice.warning').filter({hasText:'当前草稿未通过应用校验'})
    .getByText(/PUMP-LD（ST2）须排在/)).toBeVisible();

  const picker = page.getByRole('combobox', { name: '切换当前项目' });
  await picker.selectOption(String(other.id));
  await expect(page).toHaveURL(new RegExp('#balance/' + other.id + '$'));
  await expect(origin.getByRole('button', { name: '1 BOARD-SWITCH-TASK', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '工艺配置', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('#config/' + other.id + '$'));
  await expect(page.getByRole('heading', { name: '工艺配置', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '线平衡优化', exact: true }).click();
  await picker.selectOption('1');
  await expect(origin.getByRole('button', { name: '1 PUMP-LD', exact: true })).toBeVisible();
  expect(await (await page.request.get('/api/projects/1')).json()).toEqual(saved);
});

test('发布工序优先级后自动读取新版并阻止旧候选应用', async ({ page }) => {
  await login(page);
  const project = await makeProject(page, 'PERIODIC-ROUTE');
  const root = '/api/projects/' + project.id;
  await page.goto('/#balance/' + project.id);
  await page.getByRole('radio', { name: '最少人员优化', exact: true }).check();
  await page.getByRole('button', { name: '开始优化', exact: true }).click();
  await expect(page.getByRole('img', { name: '工位节拍优化前后对比' })).toBeVisible();
  await page.getByRole('button', { name: '保存为新版本', exact: true }).click();
  await page.getByLabel('草稿名称').fill('优先级变更前的候选');
  await page.getByRole('button', { name: '保存草稿', exact: true }).click();
  const saved = await (await page.request.get(root)).json();
  const route = await page.request.post(root + '/route/drafts', { headers, data: {
    revision: saved.revision, definition: { confirmed: true,
      edges: [['o:' + saved.assignments[0].id, 'o:' + saved.assignments[1].id]] },
  } });
  expect(route.status()).toBe(201);
  const draft = await route.json();
  const applied = await page.request.post(root + '/route/drafts/' + draft.id + '/apply', { headers,
    data: { revision: saved.revision, confirmed: true } });
  expect(applied.status()).toBe(200);
  await page.reload();
  await expect(page.getByRole('heading', {name:'线平衡优化', exact:true})).toBeVisible();
  await page.getByRole('button', { name: '优化历史', exact: true }).click();
  await page.getByRole('button', { name: '查看记录', exact: true }).click();
  await expect(page.getByText('源版本 V1 已变化。应用前请从当前版本重新优化。')).toBeVisible();
  await expect(page.getByRole('button', { name: '应用此方案', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '返回优化', exact: true }).click();
  await page.getByRole('radio', { name: '最少人员优化', exact: true }).check();
  await page.getByRole('button', { name: '开始优化', exact: true }).click();
  await expect(page.getByRole('img', { name: '工位节拍优化前后对比' })).toBeVisible();
  await expect(page.getByText('已通过连续生产校验', { exact: true })).toBeVisible();
});

test('放宽试算 CT 可存草稿，超过项目目标时禁止正式应用', async ({ page }) => {
  await login(page);
  const project = await makeProject(page, 'PERIODIC-TARGET', 2, '8');
  await page.goto('/#balance/' + project.id);
  await page.getByRole('radio', { name: '最少人员优化', exact: true }).check();
  await page.getByLabel('本次目标 CT（秒 / 件）').fill('17');
  await page.getByRole('button', { name: '开始优化', exact: true }).click();
  await expect(page.getByRole('img', { name: '工位节拍优化前后对比' })).toBeVisible();
  await expect(page.getByText(/此试算候选 CT 为.*超过项目目标/)).toBeVisible();
  await page.getByRole('button', { name: '保存为新版本', exact: true }).click();
  await page.getByRole('button', { name: '保存草稿', exact: true }).click();
  await expect(page.getByRole('button', { name: '应用此方案', exact: true })).toBeDisabled();
  const saved = await (await page.request.get('/api/projects/' + project.id)).json();
  expect(Number(saved.target_ct)).toBe(8);
  expect(saved.revision).toBe(1);
});

import { expect, test, type Locator } from '@playwright/test';

async function dragToVisibleTarget(source: Locator, target: Locator, position?: {x: number; y: number}) {
  const page = source.page();
  await source.evaluate(node => node.scrollIntoView({block:'center', inline:'nearest'}));
  const start = (await source.boundingBox())!;
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 12, y, {steps:4});
  await target.evaluate(node => node.scrollIntoView({block:'center', inline:'nearest'}));
  const end = (await target.boundingBox())!;
  const endX = end.x + (position?.x ?? end.width / 2);
  const endY = end.y + (position?.y ?? end.height / 2);
  await page.mouse.move(endX, endY, {steps:12});
  await page.mouse.move(endX + 1, endY);
  await page.mouse.up();
}

test('打开即显示流程图，草稿只计算当前启用工序', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  await expect(flow.getByRole('button', {name:'TURN 堵头', exact:true})).toBeVisible();
  const turnOver = flow.getByRole('button', {name:'TURN-Over', exact:true});
  await expect(turnOver).toBeVisible();
  await expect(flow.getByText('可选 · 未启用', {exact:true})).toHaveCount(0);
  const x = async (name: string) => (await flow.getByRole('button', {name, exact:true}).boundingBox())!.x;
  expect(await x('TURN 堵头')).toBeLessThan(await x('TURN-Over'));
  expect(await x('TURN-Over')).toBeLessThan(await x('TURN 隔热板'));
  const heading = page.locator('.page-heading');
  await expect(heading.getByRole('heading', {name:'工艺路线配置', exact:true})).toBeVisible();
  await expect(heading.getByRole('button', {name:'保存路线草稿', exact:true})).toBeVisible();
  await expect(heading.getByText(/当前保存方案/)).toHaveCount(0);
  await expect(page.getByRole('heading', {name:'标准工序优先级方案', exact:true})).toHaveCount(0);
  await expect(page.getByRole('button', {name:'载入当前方案', exact:true})).toHaveCount(0);
  await expect(page.getByLabel('工艺路线视图')).toHaveCount(0);
  await expect(page.getByLabel('已核实工序关系及当前产品分支')).toHaveCount(0);
  await expect(page.getByText(/待发布|新增固定工序 TURN-Over/)).toHaveCount(0);
  const position = (name: string) => flow.locator('.route-position').filter({has: page.getByRole('button', {name, exact:true})});
  for (const [prefix, middle] of [['SWEDGE', 'SWEDGE 中间工序'], ['HLT', 'HLT 中间工序'], ['TURN', 'TURN 堵头']]) {
    const load = await position(prefix + '-LD').boundingBox();
    const branch = await position(middle).boundingBox();
    const unload = await position(prefix + '-UL').boundingBox();
    expect(Math.abs(load!.y - branch!.y)).toBeLessThan(2);
    expect(Math.abs(load!.y - unload!.y)).toBeLessThan(2);
  }
  const swedge = await position('SWEDGE 中间工序').boundingBox();
  const hlt = await position('HLT 中间工序').boundingBox();
  expect(Math.max(swedge!.y, hlt!.y)).toBeGreaterThanOrEqual(Math.min(swedge!.y + swedge!.height, hlt!.y + hlt!.height));
  const freeSummary = page.getByRole('region', {name:'自由工序池'});
  await expect(freeSummary.getByRole('button', {name:'多选', exact:true})).toBeVisible();
  const pads = freeSummary.getByRole('button', {name:/^PAD-/});
  await expect(pads).toHaveCount(5);
  const rows = await pads.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().top));
  expect(Math.max(...rows) - Math.min(...rows)).toBeLessThan(2);
  for (const count of [2, 3, 4, 5, 6]) {
    await expect(freeSummary.getByRole('button', {name:`PAD-${count}PCS`, exact:true})).toBeInViewport();
  }
  const desktopViewport = page.viewportSize()!;
  await page.setViewportSize({width:390, height:844});
  expect(await freeSummary.evaluate(pool => pool.scrollWidth > pool.clientWidth)).toBe(true);
  const lastPad = freeSummary.getByRole('button', {name:'PAD-6PCS', exact:true});
  await lastPad.scrollIntoViewIfNeeded();
  await expect(lastPad).toBeInViewport();
  await page.setViewportSize(desktopViewport);
  await freeSummary.getByRole('button', {name:'PAD-2PCS', exact:true}).click();
  await expect(page.getByRole('dialog', {name:'PAD-2PCS'})).toContainText('未使用');
  await page.keyboard.press('Escape');
  await freeSummary.getByRole('button', {name:'PAD-4PCS', exact:true}).click();
  const pad = page.getByRole('dialog', {name:'PAD-4PCS'});
  await expect(pad).toContainText('15 秒');
  await expect(pad).not.toContainText(/ST3|OP3/);
  await page.keyboard.press('Escape');
  await flow.getByRole('button', {name:'HLT 中间工序', exact:true}).click();
  await expect(page.getByRole('dialog', {name:'HLT 中间工序'}).getByRole('button', {name:'HLT-ICV-1P · 工艺配置已选'})).toBeVisible();
  await page.keyboard.press('Escape');
  await freeSummary.getByRole('button', {name:'查看自由工序规则', exact:true}).click();
  const freeRules = page.getByRole('dialog', {name:'自由工序规则'});
  await expect(freeRules.getByRole('button', {name:'PAD-4PCS', exact:true})).toBeVisible();
  await expect(freeRules.getByText('允许工位', {exact:true})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const preview = page.getByRole('dialog', {name:'草稿试算'});
  await expect(preview.getByText('工艺配置已选 19 道工序参与试算', {exact:true})).toBeVisible();
  await expect(preview.getByText(/本路线排除/)).toHaveCount(0);
  await expect(preview.getByRole('button', {name:'应用路线', exact:true})).toBeEnabled();
});

test('载入标准方案恢复流程图', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  await flow.getByRole('button', {name:'从路线移除 TURN-UL', exact:true}).click();
  await page.getByRole('dialog', {name:'从路线移除工序'}).getByRole('button', {name:'移除工序', exact:true}).click();
  const unload = flow.getByRole('button', {name:'TURN-UL', exact:true});
  await expect(unload).toHaveCount(0);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('.page-heading').getByRole('button', {name:'载入标准方案', exact:true}).click();
  await expect(unload).toBeVisible();
});

test('切换到空项目也可以载入标准路线并独立保存', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  await expect(page.getByRole('heading', {name:'工艺路线配置', exact:true})).toBeVisible();
  const original = await (await page.request.get('/api/projects/1')).json();
  const created = await page.request.post('/api/projects', {
    headers: {'X-Standard-Time': '1'},
    data: {code:'EMPTY-ROUTE', name:'空白路线验收', target_ct:'90'},
  });
  expect(created.status()).toBe(201);
  const project = await created.json();
  await page.reload();
  const picker = page.getByRole('combobox', {name:'切换当前项目'});
  await picker.selectOption(String(project.id));
  await expect(page).toHaveURL(new RegExp('#route/' + project.id + '$'));
  const flow = page.locator('.route-flow');
  const starts = ['PUMP-LD', 'SWEDGE-LD', 'HLT-LD', 'TURN-LD', 'Final 标签'];
  async function checkStandard() {
    const tops = [];
    for (const name of starts) {
      const button = flow.getByRole('button', {name, exact:true});
      await expect(button).toBeVisible();
      tops.push((await button.boundingBox())!.y);
    }
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    await expect(page.getByRole('region', {name:'自由工序池'}).getByRole('button', {name:/^PAD-/})).toHaveCount(5);
  }
  await checkStandard();
  await flow.getByRole('button', {name:'从路线移除 TURN-UL', exact:true}).click();
  await page.getByRole('dialog', {name:'从路线移除工序'}).getByRole('button', {name:'移除工序', exact:true}).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', {name:'载入标准方案', exact:true}).click();
  await expect(flow.getByRole('button', {name:'TURN-UL', exact:true})).toBeVisible();
  await checkStandard();
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const preview = page.getByRole('dialog', {name:'草稿试算'});
  await expect(preview).toContainText('标准路线可先保存。');
  await expect(preview.getByRole('button', {name:'应用路线', exact:true})).toBeEnabled();
  const savedProject = await (await page.request.get('/api/projects/' + project.id)).json();
  expect(savedProject.assignments).toEqual([]);
  expect(savedProject.revision).toBe(project.revision);
  expect(await (await page.request.get('/api/projects/1')).json()).toEqual(original);
});

test('把单个工序拖到同级，两个工序共享前后约束且彼此可换序', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  const heatShield = flow.getByRole('button', {name:'TURN 隔热板', exact:true});
  const strap = flow.getByRole('button', {name:'TURN-STRAP-Strap Boss', exact:true});
  await dragToVisibleTarget(heatShield, flow.locator('[aria-label="移到 TURN 堵头之前"]'));
  await expect(flow.locator('[data-route-link="TURN-LD → TURN 隔热板"]')).toBeAttached();
  await dragToVisibleTarget(flow.getByRole('button', {name:'TURN-STRAP-Strap Boss', exact:true}),
    flow.locator('[aria-label="与 TURN 隔热板 同级"]'));
  await expect(strap).toBeVisible();
  const turnStage = flow.getByRole('group', {name:'同级工序'}).filter({has:page.getByRole('button', {name:'TURN-STRAP-Strap Boss', exact:true})});
  await expect(turnStage.getByRole('button', {name:'TURN 隔热板', exact:true})).toBeVisible();
  const strapGroup = flow.locator('.route-flow-card').filter({has:page.getByRole('button', {name:'TURN 绑带', exact:true})});
  await expect(strapGroup.getByRole('button', {name:'TURN-STRAP-Strap Boss', exact:true})).toHaveCount(0);
  expect((await strap.boundingBox())!.x).toBeCloseTo((await heatShield.boundingBox())!.x, 0);
  await dragToVisibleTarget(flow.getByRole('button', {name:'SWEDGE-1P', exact:true}),
    flow.locator('[aria-label="与 SWEDGE-UL 同级"]'));
  const swedge = flow.getByRole('button', {name:'SWEDGE-1P', exact:true});
  await expect(swedge).toBeVisible();
  const swedgeStage = flow.getByRole('group', {name:'同级工序'}).filter({has:page.getByRole('button', {name:'SWEDGE-1P', exact:true})});
  await expect(swedgeStage.getByRole('button', {name:'SWEDGE-UL', exact:true})).toBeVisible();
  const swedgeGroup = flow.locator('.route-flow-card').filter({has:page.getByRole('button', {name:'SWEDGE 中间工序', exact:true})});
  await expect(swedgeGroup.getByRole('button', {name:'SWEDGE-1P', exact:true})).toHaveCount(0);
  expect((await swedge.boundingBox())!.x).toBeCloseTo((await flow.getByRole('button', {name:'SWEDGE-UL', exact:true}).boundingBox())!.x, 0);
  await expect(flow.locator('[data-route-link$=" → TURN 堵头"]')).toHaveCount(1);
  await page.getByRole('button', {name:'连线模式', exact:true}).click();
  await expect(flow.getByRole('button', {name:/到 TURN 堵头$/})).toHaveCount(2);
  await page.getByRole('button', {name:'连线模式', exact:true}).click();

  const saved = page.waitForResponse(response => response.url().endsWith('/api/projects/1/route/drafts') && response.request().method() === 'POST');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const draft = await response.json();
  const labels = new Map(draft.preview.assignments.map((row: {route_key: string; code: string}) => [row.route_key, row.code]));
  const edges = draft.preview.edges.map(([from, to]: [string, string]) => [labels.get(from), labels.get(to)]);
  expect(edges).toEqual(expect.arrayContaining([['TURN-LD', 'TURN-HS-3BOSS'], ['TURN-LD', 'TURN-STRAP-Strap Boss'],
    ['TURN-HS-3BOSS', 'TURN-PLUG'], ['TURN-STRAP-Strap Boss', 'TURN-PLUG']]));
  expect(edges).not.toContainEqual(['TURN-HS-3BOSS', 'TURN-STRAP-Strap Boss']);
  expect(edges).not.toContainEqual(['TURN-STRAP-Strap Boss', 'TURN-HS-3BOSS']);
  expect([...labels.values()].filter(code => typeof code === 'string' && code.startsWith('SWEDGE-')))
    .toEqual(['SWEDGE-LD', 'SWEDGE-2P', 'SWEDGE-UL']);
});

test('拖到同级工序框前后时，对框内每道工序建立同样的先后关系', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  const item = (name: string) => flow.getByRole('button', {name, exact:true});
  await dragToVisibleTarget(item('PUMP-QC'), flow.locator('[aria-label="移到 PUMP-UL之前"]'));
  await dragToVisibleTarget(item('PUMP-NO-CONN'), flow.locator('[aria-label="与 PUMP-QC 同级"]'));
  const peers = flow.getByRole('group', {name:'同级工序'}).filter({has:page.getByRole('button', {name:'PUMP-QC', exact:true})});
  const secondPeer = peers.getByRole('button', {name:'PUMP-NO-CONN', exact:true});
  await expect(secondPeer).toBeVisible();
  const position = flow.locator('.route-position').filter({has:page.getByRole('group', {name:'同级工序'})});

  await dragToVisibleTarget(item('SWEDGE-1P'), position.locator('.route-drop-zone.before').first());
  await expect(secondPeer).toBeVisible({timeout:2500});
  await expect(position.locator('.route-drop-zone.before')).toHaveCount(1);
  await expect(position.locator('.route-drop-zone.after')).toHaveCount(1);
  await dragToVisibleTarget(item('SWEDGE-3P'), position.locator('.route-drop-zone.after'));
  await expect(secondPeer).toBeVisible();

  await page.getByRole('button', {name:'连线模式', exact:true}).click();
  for (const code of ['PUMP-QC', 'PUMP-NO-CONN']) {
    await expect(flow.locator(`[data-route-link="SWEDGE-1P → ${code}"]`)).toBeAttached();
    await expect(flow.locator(`[data-route-link="${code} → SWEDGE-3P"]`)).toBeAttached();
  }
  await expect(flow.locator('[data-route-link="PUMP-QC → PUMP-NO-CONN"], [data-route-link="PUMP-NO-CONN → PUMP-QC"]')).toHaveCount(0);
  const [previous, qc, noConn, next] = await Promise.all(['SWEDGE-1P', 'PUMP-QC', 'PUMP-NO-CONN', 'SWEDGE-3P']
    .map(code => item(code).evaluate(node => node.closest<HTMLElement>('[data-route-key]')!.dataset.routeKey)));

  const saved = page.waitForResponse(response => response.url().endsWith('/api/projects/1/route/drafts') && response.request().method() === 'POST');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const draft = await response.json();
  expect(draft.definition.edges).toEqual(expect.arrayContaining([[previous, qc], [previous, noConn], [qc, next], [noConn, next]]));
  const codes = draft.preview.assignments.map((row: {code: string}) => row.code);
  expect(codes).toEqual(expect.arrayContaining(['PUMP-QC', 'SWEDGE-2P']));
  for (const code of ['PUMP-NO-CONN', 'SWEDGE-1P', 'SWEDGE-3P']) expect(codes).not.toContain(code);
});

test('TURN-Over 可配置优先级，试算只读取工艺配置', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  const over = flow.getByRole('button', {name:'TURN-Over', exact:true});
  const plug = flow.getByRole('button', {name:'TURN 堵头', exact:true});
  await expect(plug).toBeVisible();
  await over.click();
  const detail = page.getByRole('dialog', {name:'TURN-Over', exact:true});
  await expect(detail.getByText('未选', {exact:true})).toBeVisible();
  await detail.getByRole('button', {name:'关闭', exact:true}).click();
  await dragToVisibleTarget(over, flow.locator('[aria-label="移到 TURN 堵头之前"]'));
  await expect(over).toBeVisible();
  expect((await over.boundingBox())!.x).toBeLessThan((await plug.boundingBox())!.x);
  await page.getByRole('region', {name:'自由工序池'}).getByRole('button', {name:'PAD-4PCS', exact:true})
    .dragTo(flow.locator('[aria-label="移到 HLT-LD之前"]'));
  await expect(flow.getByRole('button', {name:'PAD-4PCS', exact:true})).toBeVisible();

  const saved = page.waitForResponse(response => response.url().endsWith('/api/projects/1/route/drafts') && response.request().method() === 'POST');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const draft = await response.json();
  const turn = (rows: {code: string}[]) => rows.filter(row => row.code.startsWith('TURN-')).map(row => row.code);
  expect(draft.preview.pending_assignments).toEqual([]);
  expect(turn(draft.preview.assignments).slice(0, 3)).toEqual(['TURN-LD', 'TURN-PLUG', 'TURN-HS-3BOSS']);
  expect(draft.preview.assignments.filter((row: {station: string}) => row.station === 'ST3').map((row: {code: string}) => row.code))
    .toEqual(['PAD-4PCS', 'HLT-LD', 'HLT-ICV-1P', 'HLT-UL']);
  const current = await (await page.request.get('/api/projects/1')).json();
  expect(turn(current.assignments).slice(0, 3)).toEqual(['TURN-LD', 'TURN-PLUG', 'TURN-HS-3BOSS']);
});

test('分支组可移到另一条链后拖回，也可以一键撤销', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  const swedge = flow.getByRole('button', {name:'SWEDGE 中间工序', exact:true});
  const card = (name: string) => flow.locator('.route-flow-card').filter({has: page.getByRole('button', {name, exact:true})});
  const edge = (from: string, to: string) => flow.locator(`[data-route-link="${from} → ${to}"]`);
  const moveAcross = () => swedge.dragTo(card('PUMP 中间工序'), {targetPosition:{x:30, y:24}});

  await moveAcross();
  await expect(edge('SWEDGE-LD', 'SWEDGE 中间工序')).toHaveCount(0);
  await expect(edge('SWEDGE-LD', 'SWEDGE-UL')).toBeAttached();
  await expect(edge('PUMP-LD', 'SWEDGE 中间工序')).toBeAttached();
  await page.getByRole('button', {name:'撤销上一步', exact:true}).click();
  await expect(edge('SWEDGE-LD', 'SWEDGE 中间工序')).toBeAttached();
  await expect(edge('PUMP-LD', 'SWEDGE 中间工序')).toHaveCount(0);

  await moveAcross();
  await swedge.dragTo(card('SWEDGE-UL'), {targetPosition:{x:30, y:24}});
  await expect(edge('SWEDGE-LD', 'SWEDGE 中间工序')).toBeAttached();
  await expect(edge('SWEDGE 中间工序', 'SWEDGE-UL')).toBeAttached();
  await expect(edge('SWEDGE 中间工序', 'PUMP 中间工序')).toHaveCount(0);

  await page.getByRole('button', {name:'连线模式', exact:true}).click();
  await moveAcross();
  await expect(edge('SWEDGE 中间工序', 'PUMP 中间工序')).toBeAttached();
  await expect(edge('SWEDGE 中间工序', 'SWEDGE-UL')).toBeAttached();
  await page.getByRole('button', {name:'移除 SWEDGE 中间工序 到 PUMP 中间工序', exact:true}).click();
  await expect(edge('SWEDGE 中间工序', 'PUMP 中间工序')).toHaveCount(0);
  await page.getByRole('button', {name:'撤销上一步', exact:true}).click();
  await expect(edge('SWEDGE 中间工序', 'PUMP 中间工序')).toBeAttached();
});

test('可单独拖动互斥分支内的工序，保持原分组并随时放回', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  const pumpGroup = flow.locator('.route-flow-card').filter({has:page.getByRole('button', {name:'PUMP 中间工序', exact:true})});
  const option = pumpGroup.getByRole('button', {name:'PUMP-QC', exact:true});
  const independent = flow.getByRole('button', {name:'PUMP-QC', exact:true}).and(flow.locator('.route-flow-card > .route-fork > button'));
  const unload = flow.getByRole('button', {name:'PUMP-UL', exact:true});
  await expect(option).toHaveAttribute('draggable', 'true');
  const move = () => option.dragTo(flow.locator('[aria-label="移到 PUMP-UL之后"]'));
  await move();
  await expect(independent).toBeVisible();
  await expect(option).toHaveCount(0);
  expect((await independent.boundingBox())!.x).toBeGreaterThan((await unload.boundingBox())!.x);
  await expect(independent).toHaveClass(/route-choice.*chosen/);
  await independent.click();
  await page.getByRole('dialog', {name:'PUMP-QC', exact:true}).getByRole('button', {name:'放回分支组', exact:true}).click();
  await expect(independent).toHaveCount(0);
  await expect(option).toBeVisible();
  await move();
  const other = pumpGroup.getByRole('button', {name:'PUMP-QC-WH', exact:true});
  await dragToVisibleTarget(other, flow.locator('[aria-label="与 PUMP-QC 同级"]'));
  const peers = flow.getByRole('group', {name:'同级工序'}).filter({has:page.getByRole('button', {name:'PUMP-QC', exact:true})});
  await expect(peers.getByRole('button', {name:'PUMP-QC-WH', exact:true})).toBeVisible();
  await expect(peers.getByRole('button', {name:'PUMP-QC', exact:true})).toHaveClass(/route-choice.*chosen/);
  await expect(peers.getByRole('button', {name:'PUMP-QC-WH', exact:true})).toHaveText('PUMP-QC-WH');
  await expect(peers).not.toContainText(/已选|备选|PUMP 中间工序|放回分支组/);
  await expect(other).toHaveCount(0);
  await expect(flow.getByRole('button', {name:'PUMP-NO-CONN', exact:true})).toBeVisible();
  await peers.getByRole('button', {name:'PUMP-QC-WH', exact:true}).click();
  await page.getByRole('dialog', {name:'PUMP-QC-WH', exact:true}).getByRole('button', {name:'放回分支组', exact:true}).click();
  await expect(other).toBeVisible();
  await expect(peers).toHaveCount(0);
  await expect(independent).toBeVisible();

  const saved = page.waitForResponse(response => response.url().endsWith('/api/projects/1/route/drafts') && response.request().method() === 'POST');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const draft = await response.json();
  const pump = draft.definition.groups.find((group: {id: string}) => group.id === 'g:pump');
  expect(pump.options).toHaveLength(3);
  expect(draft.preview.assignments.filter((row: {station: string}) => row.station === 'ST1').map((row: {code: string}) => row.code))
    .toEqual(['PUMP-LD', 'PUMP-UL', 'PUMP-QC']);
});

test('可将流程图工序拖入自由工序池，并从工时库手动添加', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  const pool = page.getByRole('region', {name:'自由工序池'});
  const selected = flow.getByRole('button', {name:'PUMP-QC', exact:true});
  const backup = flow.getByRole('button', {name:'PUMP-QC-WH', exact:true});
  const load = flow.getByRole('button', {name:'PUMP-LD', exact:true});
  const pooled = (name: string) => pool.getByRole('button', {name, exact:true});

  await dragToVisibleTarget(load, pool);
  await expect(load).toHaveCount(0);
  await expect(pooled('PUMP-LD')).toBeVisible();
  await page.getByRole('button', {name:'撤销上一步', exact:true}).click();
  await expect(load).toBeVisible();
  await expect(pooled('PUMP-LD')).toHaveCount(0);
  await dragToVisibleTarget(selected, pool);
  await expect(selected).toHaveCount(0);
  await pooled('PUMP-QC').click();
  await page.getByRole('dialog', {name:'PUMP-QC', exact:true}).getByRole('button', {name:'放回分支组', exact:true}).click();
  await expect(selected).toBeVisible();
  await expect(pooled('PUMP-QC')).toHaveCount(0);
  await dragToVisibleTarget(selected, pool);
  await dragToVisibleTarget(backup, pool);
  await expect(pooled('PUMP-QC-WH')).toBeVisible();
  await dragToVisibleTarget(pooled('PUMP-QC-WH'), flow.locator('[aria-label="移到 PUMP-UL之后"]'));
  await expect(flow.getByRole('button', {name:'PUMP-QC-WH', exact:true})).toBeVisible();
  await expect(pooled('PUMP-QC-WH')).toHaveCount(0);

  const manual = pooled('手动添加');
  expect((await manual.boundingBox())!.x).toBeGreaterThan((await pooled('PAD-6PCS').boundingBox())!.x);
  await flow.getByRole('button', {name:'从路线移除 TURN-Over', exact:true}).click();
  await page.getByRole('dialog', {name:'从路线移除工序'}).getByRole('button', {name:'移除工序', exact:true}).click();
  await manual.click();
  const picker = page.getByRole('dialog', {name:'从标准工时库添加自由工序'});
  await picker.getByLabel('搜索工序').fill('TURN-Over');
  const option = picker.getByRole('option', {name:/^TURN-Over · /});
  await picker.getByRole('combobox', {name:'标准工序', exact:true}).selectOption(await option.getAttribute('value'));
  await picker.getByRole('button', {name:'加入自由工序池', exact:true}).click();
  await expect(pooled('TURN-Over')).toBeVisible();
  await expect(flow.getByRole('button', {name:'TURN-Over', exact:true})).toHaveCount(0);

  const saved = page.waitForResponse(response => response.url().endsWith('/api/projects/1/route/drafts') && response.request().method() === 'POST');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const draft = await response.json();
  const active = draft.preview.assignments as {route_key: string; code: string; station: string | null; resource: string | null}[];
  const qc = active.filter(row => row.code === 'PUMP-QC');
  expect(qc).toHaveLength(1);
  expect(draft.definition.free[qc[0].route_key]).toBeDefined();
  expect(active.some(row => row.code === 'PUMP-QC-WH')).toBe(false);
  expect(draft.preview.edges.every((edge: string[]) => !edge.includes(qc[0].route_key))).toBe(true);
  expect(active.some(row => row.code === 'TURN-Over')).toBe(false);
  expect(draft.preview.pending_assignments).toEqual([]);
  const current = await (await page.request.get('/api/projects/1')).json();
  expect(current.revision).toBe(draft.source_revision);
  expect(current.assignments.some((row: {code: string}) => row.code === 'TURN-Over')).toBe(false);
});

test('自由工序池支持删除现用、手动添加和工时库备选工序，撤销及保存后不会自动恢复', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  await expect(page.getByRole('heading', {name:'工艺路线配置', exact:true})).toBeVisible();
  const cloned = await page.request.post('/api/projects/1/clone', {headers:{'X-Standard-Time':'1'}, data:{
    name:'自由工序池删除验收', code:'POOL-DELETE-E2E',
  }});
  expect(cloned.status()).toBe(201);
  const project = await cloned.json();
  const root = '/api/projects/' + project.id;
  await page.goto('/#route/' + project.id);
  const pool = page.getByRole('region', {name:'自由工序池'});
  const pooled = (code: string) => pool.getByRole('button', {name:code, exact:true});
  const remove = async (code: string) => {
    await pool.getByRole('button', {name:'从自由工序池删除 ' + code, exact:true}).click();
    const dialog = page.getByRole('dialog', {name:'删除自由工序', exact:true});
    await expect(dialog).toContainText(code);
    await dialog.getByRole('button', {name:'删除工序', exact:true}).click();
    await expect(pooled(code)).toHaveCount(0);
  };
  await pool.getByRole('button', {name:'从自由工序池删除 PAD-4PCS', exact:true}).click({timeout:3000});
  await page.getByRole('dialog', {name:'删除自由工序', exact:true}).getByRole('button', {name:'取消', exact:true}).click();
  await expect(pooled('PAD-4PCS')).toBeVisible();
  await pool.screenshot({path:test.info().outputPath('free-pool-delete.png')});
  await remove('PAD-4PCS');
  await page.getByRole('button', {name:'撤销上一步', exact:true}).click();
  await expect(pooled('PAD-4PCS')).toBeVisible();
  await remove('PAD-4PCS');
  await remove('PAD-2PCS');
  await expect(pooled('PAD-3PCS')).toBeVisible();

  await page.locator('.route-flow').getByRole('button', {name:'从路线移除 TURN-Over', exact:true}).click();
  await page.getByRole('dialog', {name:'从路线移除工序'}).getByRole('button', {name:'移除工序', exact:true}).click();
  await pooled('手动添加').click();
  const picker = page.getByRole('dialog', {name:'从标准工时库添加自由工序'});
  await picker.getByLabel('搜索工序').fill('TURN-Over');
  const option = picker.getByRole('option', {name:/^TURN-Over · /});
  await picker.getByRole('combobox', {name:'标准工序', exact:true}).selectOption(await option.getAttribute('value'));
  await picker.getByRole('button', {name:'加入自由工序池', exact:true}).click();
  await remove('TURN-Over');
  await page.getByRole('button', {name:'撤销上一步', exact:true}).click();
  await expect(pooled('TURN-Over')).toBeVisible();
  await remove('TURN-Over');

  const saved = page.waitForResponse(response => response.url().endsWith(root + '/route/drafts') && response.request().method() === 'POST');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const draft = await response.json();
  expect(draft.preview.assignments.some((row: {code:string}) => row.code === 'PAD-4PCS')).toBe(true);
  expect(draft.preview.assignments.some((row: {code:string}) => ['PAD-2PCS', 'TURN-Over'].includes(row.code))).toBe(false);
  expect(draft.preview.pending_assignments).toEqual([]);
  expect(draft.preview.result).not.toBeNull();
  const original = await (await page.request.get(root)).json();
  expect(original.revision).toBe(project.revision);
  expect(original.assignments.some((row: {code:string}) => row.code === 'PAD-4PCS')).toBe(true);
  const library = await (await page.request.get('/api/operations?size=200')).json();
  for (const code of ['PAD-4PCS', 'PAD-2PCS', 'TURN-Over']) {
    expect(library.items.find((row: {code:string}) => row.code === code).active).toBe(true);
  }

  await page.goto('/#route/' + project.id + '?routeDraft=' + draft.id);
  await page.reload();
  const preview = page.getByRole('dialog', {name:'草稿试算', exact:true});
  await expect(preview).toBeVisible();
  await expect(preview.getByText('工艺配置已选 19 道工序参与试算', {exact:true})).toBeVisible();
  await preview.getByRole('button', {name:'关闭', exact:true}).click();
  for (const code of ['PAD-4PCS', 'PAD-2PCS', 'TURN-Over']) await expect(pooled(code)).toHaveCount(0);
  await page.reload();
  await page.getByRole('dialog', {name:'草稿试算', exact:true}).getByRole('button', {name:'应用路线', exact:true}).click();
  await page.getByRole('dialog', {name:'确认发布工艺路线', exact:true}).getByRole('button', {name:'确认应用', exact:true}).click();
  await expect(page.getByText('工艺路线已发布为 V2', {exact:true})).toBeVisible();
  await page.goto('/#route/' + project.id);
  await page.reload();
  for (const code of ['PAD-4PCS', 'PAD-2PCS', 'TURN-Over']) await expect(pooled(code)).toHaveCount(0);
  await expect(pooled('PAD-3PCS')).toBeVisible();
  const published = await (await page.request.get(root)).json();
  expect(published.assignments.some((row: {code:string}) => row.code === 'PAD-4PCS')).toBe(true);
  const removed = page.locator('details').filter({has:page.getByText(/^已移除工序（/)});
  await removed.locator('summary').click();
  await removed.getByRole('button', {name:'恢复 PAD-4PCS', exact:true}).click();
  await expect(pooled('PAD-4PCS')).toBeVisible();
  await removed.getByRole('button', {name:'恢复 PAD-2PCS', exact:true}).click();
  await expect(pooled('PAD-2PCS')).toBeVisible();
});

test('自由工序池可多选拖回路线，按选中顺序插入或同时设为同级', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  const pool = page.getByRole('region', {name:'自由工序池'});
  const item = (name: string) => flow.getByRole('button', {name, exact:true});
  const pooled = (name: string) => pool.getByRole('button', {name, exact:true});
  const load = 'TURN-LD';
  const unload = 'TURN-UL';
  const strap = 'TURN 绑带';
  await dragToVisibleTarget(item(load), pool);
  await dragToVisibleTarget(item(unload), pool);
  await expect(pooled('多选')).toBeVisible({timeout:2500});
  await pooled('多选').click();
  await pooled(unload).click();
  await pooled(load).click();
  await expect(pooled(unload)).toHaveAttribute('aria-pressed', 'true');
  await expect(pooled(load)).toHaveAttribute('aria-pressed', 'true');
  await dragToVisibleTarget(pooled(load), flow.locator(`[aria-label="移到 ${strap}之后"]`));
  await expect(pooled(load)).toHaveCount(0);
  await expect(pooled(unload)).toHaveCount(0);
  await expect(flow.locator(`[data-route-link="${strap} → ${unload}"]`)).toBeAttached();
  await expect(flow.locator(`[data-route-link="${unload} → ${load}"]`)).toBeAttached();

  await page.getByRole('button', {name:'撤销上一步', exact:true}).click();
  await expect(pooled(load)).toHaveAttribute('aria-pressed', 'false');
  await expect(pooled(unload)).toHaveAttribute('aria-pressed', 'false');
  await pooled(load).click();
  await pooled(unload).click();
  await dragToVisibleTarget(pooled(load), flow.locator(`[aria-label="移到 ${strap}之前"]`));
  await expect(flow.locator(`[data-route-link="TURN 隔热板 → ${load}"]`)).toBeAttached();
  await expect(flow.locator(`[data-route-link="${load} → ${unload}"]`)).toBeAttached();
  await expect(flow.locator(`[data-route-link="${unload} → ${strap}"]`)).toBeAttached();

  await page.getByRole('button', {name:'撤销上一步', exact:true}).click();
  await pooled(load).click();
  await pooled(unload).click();
  await dragToVisibleTarget(pooled(unload), flow.locator(`[aria-label="与 ${strap} 同级"]`));
  const peers = flow.getByRole('group', {name:'同级工序'}).filter({has:page.getByRole('button', {name:strap, exact:true})});
  for (const name of [load, unload]) {
    await expect(peers.getByRole('button', {name, exact:true})).toBeVisible();
    await expect(pooled(name)).toHaveCount(0);
  }
  const saved = page.waitForResponse(response => response.url().endsWith('/api/projects/1/route/drafts') && response.request().method() === 'POST');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const draft = await response.json();
  const codes = new Map(draft.preview.assignments.map((row: {route_key: string; code: string}) => [row.route_key, row.code]));
  const edges = draft.preview.edges.map(([from, to]: string[]) => [codes.get(from), codes.get(to)]);
  expect(edges).toEqual(expect.arrayContaining([['TURN-HS-3BOSS', load], ['TURN-HS-3BOSS', unload], ['TURN-HS-3BOSS', 'TURN-STRAP-Strap Boss']]));
  expect(edges).not.toContainEqual([load, unload]);
  expect(edges).not.toContainEqual([unload, load]);
});

test('PAD-4PCS 放入流程图后，其余 PAD 可逐个直接拖入路线草稿', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  const pool = page.getByRole('region', {name:'自由工序池'});
  const pooled = (name: string) => pool.getByRole('button', {name, exact:true});
  const placed = (name: string) => flow.getByRole('button', {name, exact:true});
  await dragToVisibleTarget(pooled('PAD-4PCS'), flow.locator('[aria-label="移到 PUMP-UL之后"]'));
  await expect(placed('PAD-4PCS')).toBeVisible();
  for (const code of ['PAD-2PCS', 'PAD-3PCS', 'PAD-5PCS', 'PAD-6PCS']) {
    await expect(pooled(code)).toHaveAttribute('draggable', 'true');
  }

  const swedge = flow.locator('.route-position').filter({has:page.getByRole('button', {name:'SWEDGE-UL', exact:true})});
  const width = (await swedge.boundingBox())!.width;
  await dragToVisibleTarget(pooled('PAD-2PCS'), swedge, {x:width + 68, y:21});
  await expect(placed('PAD-2PCS')).toBeVisible({timeout:2500});
  await expect(pooled('PAD-2PCS')).toHaveCount(0);
  await expect(pooled('PAD-3PCS')).toBeVisible();
  const placePad3 = () => dragToVisibleTarget(pooled('PAD-3PCS'), flow.locator('[aria-label="移到 PAD-4PCS之前"]'));
  await placePad3();
  await expect(placed('PAD-3PCS')).toBeVisible();
  await page.getByRole('button', {name:'撤销上一步', exact:true}).click();
  await expect(pooled('PAD-3PCS')).toBeVisible();
  await expect(placed('PAD-3PCS')).toHaveCount(0);
  await expect(placed('PAD-2PCS')).toBeVisible();
  await placePad3();
  await expect(flow.locator('[data-route-link="SWEDGE-UL → PAD-2PCS"]')).toBeAttached();
  await expect(flow.locator('[data-route-link="PUMP-UL → PAD-3PCS"]')).toBeAttached();
  await expect(flow.locator('[data-route-link="PAD-3PCS → PAD-4PCS"]')).toBeAttached();
  await dragToVisibleTarget(pooled('PAD-5PCS'), pool);
  await expect(pooled('PAD-5PCS')).toBeVisible();

  const saved = page.waitForResponse(response => response.url().endsWith('/api/projects/1/route/drafts') && response.request().method() === 'POST');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const draft = await response.json();
  const rows = draft.preview.assignments as {code: string; route_key: string; station: string | null; resource: string | null}[];
  expect(rows.filter(row => row.code.startsWith('PAD-')).map(row => row.code)).toEqual(['PAD-4PCS']);
  expect(draft.preview.pending_assignments).toEqual([]);
  const current = await (await page.request.get('/api/projects/1')).json();
  expect(current.revision).toBe(draft.source_revision);
  expect(current.assignments.filter((row: {code: string}) => row.code.startsWith('PAD-')).map((row: {code: string}) => row.code)).toEqual(['PAD-4PCS']);
});

test('PUMP-UL 可从自由工序池拖到流程图右侧空白接回链尾', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  const pool = page.getByRole('region', {name:'自由工序池'});
  const unload = flow.getByRole('button', {name:'PUMP-UL', exact:true});
  const pooled = pool.getByRole('button', {name:'PUMP-UL', exact:true});

  await dragToVisibleTarget(unload, pool);
  await expect(pooled).toBeVisible();
  await expect(unload).toHaveCount(0);
  const branch = flow.locator('.route-position').filter({has:page.getByRole('button', {name:'PUMP 中间工序', exact:true})});
  const branchWidth = (await branch.boundingBox())!.width;
  await dragToVisibleTarget(pooled, branch, {x:branchWidth + 80, y:48});
  await expect(unload).toBeVisible({timeout:2500});
  await expect(pooled).toHaveCount(0);
  await expect(flow.locator('[data-route-link="PUMP 中间工序 → PUMP-UL"]').locator('.route-link-arrow')).toHaveAttribute('d', /^M /);

  const saved = page.waitForResponse(response => response.url().endsWith('/api/projects/1/route/drafts') && response.request().method() === 'POST');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const draft = await response.json();
  const pump = draft.preview.assignments.filter((row: {station: string}) => row.station === 'ST1');
  expect(pump.map((row: {code: string}) => row.code)).toEqual(['PUMP-LD', 'PUMP-QC', 'PUMP-UL']);
  expect(draft.preview.edges).toContainEqual([pump[1].route_key, pump[2].route_key]);
});

test('可从刚更新的工时库加入工序、拖入路线并移除已有工序', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  const flow = page.locator('.route-flow');
  await expect(flow.getByRole('button', {name:'PUMP-UL', exact:true})).toBeVisible();
  const categories = await (await page.request.get('/api/categories')).json();
  const category_id = categories.find((item: {code: string}) => item.code === 'PUMP').id;
  const created = await page.request.post('/api/operations', {headers:{'X-Standard-Time':'1'},
    data:{category_id, code:'PUMP-NEW-CHECK', name:'新增复查', seconds:'11', active:true}});
  expect(created.status()).toBe(201);
  await page.getByRole('button', {name:'新增工序', exact:true}).click();
  const picker = page.getByRole('dialog', {name:'从标准工时库新增工序'});
  await picker.getByRole('button', {name:'刷新工时库'}).click();
  await picker.getByLabel('搜索工序').fill('PUMP-NEW-CHECK');
  await picker.getByRole('combobox', {name:'标准工序', exact:true}).selectOption({label:'PUMP-NEW-CHECK · 新增复查'});
  await expect(picker.getByRole('combobox')).toHaveCount(1);
  await picker.getByRole('button', {name:'加入路线草稿'}).click();

  await page.getByRole('region', {name:'未连线工序'}).getByRole('button', {name:'PUMP-NEW-CHECK', exact:true})
    .dragTo(flow.locator('[aria-label="移到 PUMP-UL之前"]'));
  await expect(flow.getByRole('button', {name:'PUMP-NEW-CHECK', exact:true})).toBeVisible();
  await flow.getByRole('button', {name:'从路线移除 PUMP-UL', exact:true}).click();
  await page.getByRole('dialog', {name:'从路线移除工序'}).getByRole('button', {name:'移除工序', exact:true}).click();
  await expect(flow.getByRole('button', {name:'PUMP-UL', exact:true})).toHaveCount(0);
  const saved = page.waitForResponse(response => response.url().endsWith('/api/projects/1/route/drafts') && response.request().method() === 'POST');
  await page.getByRole('button', {name:'保存路线草稿', exact:true}).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const preview = (await response.json()).preview;
  expect(preview.result).not.toBeNull();
  expect(preview.assignments.filter((row: {station: string}) => row.station === 'ST1').map((row: {code: string}) => row.code))
    .toEqual(['PUMP-LD', 'PUMP-QC', 'PUMP-UL']);
  await expect(page.getByRole('button', {name:'应用路线', exact:true})).toBeEnabled();
  await page.getByRole('dialog', {name:'草稿试算'}).getByRole('button', {name:'关闭'}).click();
  await expect(flow.getByRole('button', {name:'PUMP-NEW-CHECK', exact:true})).toBeVisible();
  await expect(flow.getByRole('button', {name:'PUMP-UL', exact:true})).toHaveCount(0);
  const current = await (await page.request.get('/api/projects/1')).json();
  expect(current.assignments.some((row: {code: string}) => row.code === 'PUMP-UL')).toBe(true);
});

test('发布优先级保留项目工序，PUMP 所有分支仍可编辑', async ({ page }) => {
  await page.goto('/#route/1');
  await page.getByLabel('账号', { exact: true }).fill('e2e');
  await page.getByLabel('密码', { exact: true }).fill('BrowserTest-421!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '工艺路线配置', exact: true })).toBeVisible();
  const cloned = await page.request.post('/api/projects/1/clone', { headers:{'X-Standard-Time':'1'}, data:{
    name: 'PUMP 路线验收', code: 'PUMP-ROUTE-E2E',
  } });
  expect(cloned.status()).toBe(201);
  const project = await cloned.json();
  const root = '/api/projects/' + project.id;
  await page.goto('/#route/' + project.id);
  const flow = page.getByText('工艺流程图', { exact:true });
  await expect(flow).toBeVisible();
  await expect(page.getByRole('button', { name: 'PUMP-QC', exact: true })).toBeVisible();
  await page.locator('.route-flow').getByRole('button', { name: 'PUMP 中间工序', exact:true }).click();
  await expect(page.getByRole('dialog', {name:'PUMP 中间工序'}).getByRole('button', {name:'PUMP-QC-WH', exact:true})).toBeEnabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '保存路线草稿' }).click();
  const preview = page.getByRole('dialog', {name:'草稿试算', exact:true});
  await expect(preview.getByText('工艺配置已选 19 道工序参与试算', {exact:true})).toBeVisible();
  await expect(preview.getByText('PUMP-QC-WH', {exact:true})).toHaveCount(0);
  expect((await (await page.request.get(root)).json()).revision).toBe(1);
  await page.getByRole('button', { name: '应用路线', exact: true }).click();
  await page.getByRole('dialog', { name:'确认发布工艺路线' }).getByRole('button', { name:'确认应用' }).click();
  await expect(page.getByText('工艺路线已发布为 V2', {exact:true})).toBeVisible();
  const result = await (await page.request.get(root)).json();
  expect(result.assignments.filter((row: {code:string}) => row.code.startsWith('PUMP')).map((row:{code:string}) => row.code))
    .toEqual(['PUMP-LD','PUMP-QC','PUMP-UL']);
  const old = await (await page.request.get(root + '/versions/1')).json();
  expect(old.configuration.assignments[1].code).toBe('PUMP-QC');
  await page.reload();
  await expect(page.getByRole('button', {name:'PUMP-QC-WH', exact:true})).toBeVisible();
  const diagram = page.locator('.route-flow');
  for (const name of ['TURN-LD', 'TURN 堵头', 'TURN-Over', 'TURN 隔热板', 'TURN 绑带', 'TURN-UL']) {
    const position = diagram.locator('.route-position').filter({has:page.getByRole('button', {name, exact:true})});
    await expect(position).toHaveCSS('grid-row-start', '4');
  }
  expect(result.assignments.some((row: {code:string}) => row.code === 'TURN-Over')).toBe(false);
});

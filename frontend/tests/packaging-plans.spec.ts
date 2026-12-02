import { expect, test } from '@playwright/test';

const modules = [
  ['shell', '壳体纸箱包装', '载入 MIA 壳体参考尺寸', '生成包装方案'],
  ['assembly', '总成纸箱包装', '载入 MIA 总成参考尺寸', '生成总成纸箱方案'],
  ['board-box', '围板箱包装', '载入 KO11 演示参数', '生成围板箱方案'],
  ['rack', '料架包装', '载入 X248 参考演示', '生成料架方案'],
] as const;

for (const [id, label, example, generate] of modules) {
  test(`${label}刷新后可打开保存的结果`, async ({page}) => {
    await page.goto('/?module=packaging');
    const frame = page.locator('iframe.packaging-frame').contentFrame();
    const dialog = frame.getByRole('dialog');
    const nav = frame.getByRole('navigation', {name:'包装模块'});
    const manager = frame.getByRole('region', {name:'方案管理', exact:true});
    const selectModule = () => nav.getByRole('button', {name:label, exact:true}).click();
    await selectModule();
    await frame.getByRole('button', {name:example, exact:true}).click();
    await frame.getByRole('button', {name:generate, exact:true}).click();
    const result = frame.locator('.key-result-summary');
    await expect(result).toBeVisible();
    if (id === 'shell') {
      const otherCandidate = frame.locator('.unified-candidates button[aria-pressed="false"]').first();
      await expect(otherCandidate).toBeVisible();
      await otherCandidate.click();
    }
    const facts = await result.innerText();
    const length = await frame.getByLabel('产品长度', {exact:true}).inputValue();
    const name = `浏览器测试 ${label}`;
    await frame.getByRole('button', {name:'保存方案', exact:true}).click();
    await dialog.getByLabel('方案名称', {exact:true}).fill(name);
    await dialog.getByRole('button', {name:'保存', exact:true}).click();
    await expect(dialog).toHaveCount(0);
    await page.reload();
    await expect(frame.getByRole('region', {name:'最近修改方案'}).getByRole('listitem').filter({hasText:name})).toBeVisible();
    await nav.getByRole('button', {name:'方案管理', exact:true}).click();
    await expect(nav.getByRole('button', {name:'方案管理', exact:true})).toHaveAttribute('aria-current', 'page');
    await manager.getByLabel('筛选包装类型').selectOption(id);
    await manager.getByLabel('搜索方案', {exact:true}).fill(name);
    await manager.getByRole('listitem').filter({hasText:name}).getByRole('button', {name:'打开', exact:true}).click();
    await expect(nav.getByRole('button', {name:label, exact:true})).toHaveAttribute('aria-current', 'page');
    await expect(result).toHaveText(facts, {useInnerText:true});
    await expect(frame.getByLabel('产品长度', {exact:true})).toHaveValue(length);
  });
}

test('草稿可更新、复制、查看历史并归档恢复', async ({page}) => {
  await page.goto('/?module=packaging');
  const frame = page.locator('iframe.packaging-frame').contentFrame();
  const dialog = frame.getByRole('dialog');
  const nav = frame.getByRole('navigation', {name:'包装模块'});
  const manager = frame.getByRole('region', {name:'方案管理', exact:true});
  const button = (name: string) => frame.getByRole('button', {name, exact:true});
  const record = (name: string) => manager.getByRole('listitem').filter({hasText:name});
  const length = frame.getByLabel('产品长度', {exact:true});
  const name = 'X248 包装草稿';
  await nav.getByRole('button', {name:'壳体纸箱包装', exact:true}).click();
  await length.fill('1200.5');
  await nav.getByRole('button', {name:'工作台', exact:true}).click();
  await expect(frame.getByRole('heading', {name:'包装工作台', exact:true})).toBeVisible();
  await nav.getByRole('button', {name:'壳体纸箱包装', exact:true}).click();
  await expect(length).toHaveValue('1200.5');
  await button('保存方案').click();
  await dialog.getByLabel('方案名称').fill(name);
  await dialog.getByLabel('方案编号（选填）').fill('PACK-001');
  await button('保存').click();
  await expect(dialog).toHaveCount(0);
  await length.fill('1205.5');
  await button('保存方案').click();
  await button('保存').click();
  await expect(dialog).toHaveCount(0);
  await button('方案管理').click();
  await manager.getByLabel('搜索方案').fill('PACK-001');
  await record(name).getByRole('button', {name:'历史记录'}).click();
  await dialog.getByRole('listitem').filter({hasText:'V1'}).getByRole('button', {name:'打开版本'}).click();
  await expect(length).toHaveValue('1200.5');
  await expect(frame.locator('.key-result-summary')).toHaveCount(0);
  await button('另存为').click();
  await dialog.getByLabel('方案名称').fill('X248 草稿副本');
  await button('保存').click();
  await expect(dialog).toHaveCount(0);
  await button('方案管理').click();
  await record(name).getByRole('button', {name:'归档', exact:true}).click();
  await expect(record(name)).toHaveCount(0);
  await button('已归档').click();
  await record(name).getByRole('button', {name:'恢复', exact:true}).click();
  await expect(record(name)).toHaveCount(0);
  await button('进行中').click();
  await expect(record(name)).toBeVisible();
  await record(name).getByRole('button', {name:'历史记录'}).click();
  await dialog.getByRole('listitem').filter({hasText:'V1'}).getByRole('button', {name:'打开版本'}).click();
  await button('恢复为新版本').click();
  await button('保存').click();
  await expect(frame.locator('.plan-overview')).toContainText('V3');
  await button('方案管理').click();
  const downloading = page.waitForEvent('download');
  await record(name).getByRole('button', {name:'导出 JSON', exact:true}).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`${name}.json`);
  await record(name).getByRole('button', {name:'删除', exact:true}).click();
  await button('确认删除').click();
  await expect(record(name)).toHaveCount(0);
  await expect(record('X248 草稿副本')).toBeVisible();
});

test('无法打开的旧快照显示提示，工作台仍可使用', async ({page}) => {
  const response = await page.request.post('/api/packaging-plans/shell', {
    headers: {'X-Standard-Time':'1'},
    data: {name:'不兼容的快照', snapshot:{schemaVersion:1, request:{}}},
  });
  expect(response.status()).toBe(201);
  await page.goto('/?module=packaging');
  const frame = page.locator('iframe.packaging-frame').contentFrame();
  const manager = frame.getByRole('region', {name:'方案管理', exact:true});
  await frame.getByRole('button', {name:'方案管理', exact:true}).click();
  await manager.getByRole('listitem').filter({hasText:'不兼容的快照'}).getByRole('button', {name:'打开', exact:true}).click();
  await expect(manager.getByRole('alert')).toHaveText('包装方案数据格式不受支持');
  await frame.getByRole('navigation', {name:'包装模块'}).getByRole('button', {name:'壳体纸箱包装', exact:true}).click();
  await frame.getByLabel('产品长度', {exact:true}).fill('1200');
  await expect(frame.getByLabel('产品长度', {exact:true})).toHaveValue('1200');
});

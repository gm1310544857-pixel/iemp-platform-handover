import { expect, test } from '@playwright/test';

test('工时库删除支持取消、英文确认和引用保护，刷新后保持结果', async ({page}) => {
  await page.goto('/#catalog');
  await page.getByLabel('账号', {exact:true}).fill('e2e');
  await page.getByLabel('密码', {exact:true}).fill('BrowserTest-421!');
  await page.getByRole('button', {name:'登录', exact:true}).click();
  await expect(page.getByRole('heading', {name:'标准工时库', exact:true})).toBeVisible();
  const library = await (await page.request.get('/api/operations')).json();
  const source = library.items.find((op: {code:string}) => op.code === 'PUMP-LD');
  const made = await page.request.post('/api/operations', {headers:{'X-Standard-Time':'1'}, data:{
    category_id:source.category_id, code:'DELETE-CATALOG-UI', name:'Delete catalog UI', seconds:'7.125',
  }});
  expect(made.status()).toBe(201);
  const op = await made.json();
  await page.getByLabel('搜索工序', {exact:true}).fill(op.code);
  const row = page.locator('.catalog-table tbody tr').filter({hasText:op.code});
  await expect(row).toBeVisible();
  await row.getByRole('checkbox').check();
  await row.getByRole('button', {name:'删除工序', exact:true}).click();
  let dialog = page.getByRole('dialog', {name:'删除标准工时', exact:true});
  await expect(dialog).toContainText(op.code);
  await dialog.getByRole('button', {name:'取消', exact:true}).click();
  await expect(row).toBeVisible();
  await page.locator('.platform-header').getByRole('button', {name:'Switch to English', exact:true}).click();
  await row.getByRole('button', {name:'Delete operation', exact:true}).click();
  dialog = page.getByRole('dialog', {name:'Delete standard time', exact:true});
  await dialog.getByRole('button', {name:'Confirm deletion', exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await expect(page.locator('.catalog-selection')).toHaveCount(0);
  expect((await page.request.get('/api/operations/' + op.id + '/history')).status()).toBe(404);
  await page.reload();
  await expect(page.locator('.catalog-table tbody tr').filter({hasText:op.code})).toHaveCount(0);
  await page.locator('.search-field input').fill('PUMP-LD');
  const used = page.locator('.catalog-table tbody tr').filter({hasText:'PUMP-LD'});
  await used.getByRole('button', {name:'Delete operation', exact:true}).click();
  dialog = page.getByRole('dialog', {name:'Delete standard time', exact:true});
  await dialog.getByRole('button', {name:'Confirm deletion', exact:true}).click();
  await expect(dialog).toContainText('This operation is referenced');
  await dialog.getByRole('button', {name:'Cancel', exact:true}).click();
  await expect(used).toBeVisible();
});

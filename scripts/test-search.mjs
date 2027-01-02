import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { testManaEditor } from './test-mana-editor.mjs';

const origin = process.env.KP_TEST_ORIGIN ?? 'http://127.0.0.1:4682';
if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Use an isolated local gallery');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1380, height: 860 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // The caret tests only need the list, no server-side renders.
  await page.route('**/api/render/**', route => route.fulfill({
    contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="14"/>',
  }));
  // Reproduce a fast cache hit before hydration installs any load listeners.
  const scripts = Promise.withResolvers();
  const hold = async route => { await scripts.promise; await route.continue(); };
  await page.route('**/_next/static/**/*.js', hold);
  await page.goto(origin, { waitUntil: 'commit' });
  const firstCard = page.locator('.collection-card').first();
  try {
    await firstCard.locator('img').evaluate(image => image.decode());
    assert.equal(await firstCard.locator('.card-skeleton strong').innerText(), 'Lantern Courier');
    assert.match(await firstCard.locator('.card-skeleton span').innerText(), /Creature.*Human Scout/);
  } finally { scripts.resolve(); }
  await firstCard.locator('[aria-busy=false] img').waitFor();
  assert.equal(await firstCard.locator('.card-skeleton').count(), 0);
  await page.unroute('**/_next/static/**/*.js', hold);
  await page.route('**/api/render/**', route => route.abort(), { times: 1 });
  await page.reload();
  await firstCard.locator('img[src*="retry=1"]').waitFor();
  await firstCard.locator('[aria-busy=false] img').waitFor();
  console.log('Pre-hydration images and retry after network failure passed');
  await page.getByRole('button', { name: 'Card index', exact: true }).click();
  await page.reload();
  await page.locator('.card-index .index-row').first().waitFor();
  await page.getByRole('button', { name: 'Gallery', exact: true }).click();
  await page.reload();
  await firstCard.waitFor();
  await page.goto(origin + '/sets');
  await page.getByRole('link', { name: 'Set symbols' }).click();
  await page.getByRole('button', { name: 'Add symbol' }).click();
  await page.getByLabel('Set code', { exact: true }).fill('TST');
  await page.locator('.symbol-upload input').setInputFiles({
    name: 'sample.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="13"/></svg>'),
  });
  await page.getByAltText('Proposed symbol').waitFor();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'Sets', exact: true }).last().click();
  const input = page.getByRole('searchbox', { name: 'Search cards' });
  await page.getByRole('link', { name: /Public cards/ }).click();
  await page.waitForURL(/is%3Apublic/i);
  await page.locator('.result-tools').waitFor();
  assert.equal(await input.inputValue(), 'is:public');
  const mirror = page.locator('.query-colors');
  const check = async (value, caret) => {
    await page.waitForTimeout(510);
    assert.equal(await input.inputValue(), value);
    assert.equal(await mirror.textContent(), value);
    assert.deepEqual(await input.evaluate(i => [i.selectionStart, i.selectionEnd]), [caret, caret]);
    assert.equal(new URL(page.url()).searchParams.get('q') ?? '', value.trim());
  };
  const query = 'set:KR   (t:"artifact" or c:u) ';
  await input.fill(query);
  await check(query, query.length);
  await input.evaluate(i => i.setSelectionRange(5, 5));
  await input.press('M');
  const corrected = query.replace('KR', 'KMR');
  await check(corrected, 6);
  assert.equal(await mirror.locator('.filter-value').count(), 3);
  assert.equal(await mirror.locator('.invalid').count(), 0);
  await input.evaluate(i => i.setSelectionRange(4, 7));
  await input.pressSequentially('LAB', { delay: 75 });
  await check(corrected.replace('KMR', 'LAB'), 7);
  await input.press('Control+f');
  await input.pressSequentially('r:nope');
  await input.press('Enter');
  await page.waitForURL(url => url.searchParams.get('q')?.endsWith('r:nope'));
  assert.equal(await mirror.locator('.invalid').textContent(), 'nope');
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('input[type=search]')?.value.startsWith('set:LAB') &&
    !document.querySelector('input[type=search]').value.includes('nope'));
  const long = 'set:KMR '.repeat(24) + 'is:public';
  await input.fill(long);
  await check(long, long.length);
  const left = await input.evaluate(i => i.scrollLeft);
  assert.ok(left > 0);
  assert.ok(Math.abs(left - await mirror.evaluate(i => i.scrollLeft)) <= 2);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await check('', 0);
  const card = await page.locator('.collection-card a').first().getAttribute('href');
  const [, , cid, slug] = new URL(card, origin).pathname.split('/');
  assert.equal(slug, 'lantern-courier');
  const linked = await browser.newPage();
  await linked.route('**/api/render/**', route => route.abort());
  for (const suffix of ['/previous-name', '']) {
    await linked.goto(origin + '/card/' + cid + suffix);
    await linked.locator('[data-editor-cid="' + cid + '"]').waitFor();
    await linked.waitForURL(origin + '/');
  }
  await linked.close();
  const openCard = async () => {
    await page.locator('.collection-card a').first().click();
    await page.getByRole('button', { name: 'Hide editors' }).waitFor();
  };
  const rail = page.getByRole('navigation', { name: 'Collapsed editors' });
  // A saved image stays usable even if live preview setup fails.
  await page.route('**/api/renderer/context', route => route.fulfill({ status: 503 }), { times: 1 });
  await openCard();
  await page.locator('.editor-preview [role=alert]').waitFor();
  const savedFace = page.locator('.editor-preview figure img').first();
  await savedFace.evaluate(image => image.decode());
  assert.equal(new URL(await savedFace.getAttribute('src'), origin).pathname, '/api/render/' + cid + '/0');
  await page.locator('.brand').click();
  await page.locator('.workspace-editor').waitFor({ state: 'detached' });
  assert.equal(await rail.count(), 0);
  await openCard();
  await page.getByRole('button', { name: 'Hide editors' }).click();
  await rail.getByRole('button', { name: 'Close all editors' }).click();
  await rail.waitFor({ state: 'detached' });
  await openCard();
  await page.getByRole('button', { name: /Commands/ }).click();
  const commands = page.getByLabel('Search commands');
  await commands.fill('compare');
  assert.match(await page.locator('.command-results .highlighted').innerText(), /^Compare or reload/);
  await commands.fill('/balance');
  assert.match(await page.locator('.command-results .highlighted').innerText(), /^\/balance/);
  await commands.fill('reset card');
  assert.equal(await page.locator('.command-results .highlighted').innerText(), 'Reset card changes');
  await commands.press('Escape');
  assert.equal(await page.locator('.editor-ai').count(), 0);
  await page.getByRole('button', { name: 'Card chat', exact: true }).click();
  const question = page.getByLabel('Ask AI to change this card');
  await question.fill('Unsent question');
  await page.locator('.brand').click();
  await rail.getByRole('button', { name: 'Show editors' }).click();
  assert.equal(await question.inputValue(), 'Unsent question');
  await question.clear();
  await page.getByRole('button', { name: 'Hide editors' }).click();
  await rail.getByRole('button', { name: 'Close all editors' }).click();
  await rail.waitFor({ state: 'detached' });
  console.log('Gallery previews, unsent questions and collapsed editor dismissal passed');

  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok((await input.boundingBox()).width > 190);
  const menu = page.getByRole('button', { name: 'Settings' });
  await menu.click();
  await page.getByRole('link', { name: 'Sets', exact: true }).waitFor();
  await menu.press('Escape');
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  await input.fill('set:KMR');
  assert.equal(await input.getAttribute('enterkeyhint'), 'search');
  await input.press('Enter');
  assert.equal(await input.evaluate(el => document.activeElement === el), false);
  await page.locator('.brand').click();
  await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('q') === 'set:KMR');
  assert.equal(await input.inputValue(), 'set:KMR');
  assert.deepEqual(errors, []);
  console.log('Search caret, highlights, history, scrolling and public collection passed');

  // Use the isolated editor so the clipboard checks never persist changes to the collection.
  for (const width of [1360, 320]) {
    const editor = await browser.newPage({ viewport: { width, height: 812 }, hasTouch: width < 500 });
    const rendererCalls = [];
    editor.on('request', request => {
      if (request.url().includes('/api/renderer/')) rendererCalls.push(new URL(request.url()).pathname);
    });
    await editor.route('**/api/render/**', route => route.fulfill({
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="14"/>',
    }));
    await editor.goto(origin + '/editor?cid=' + encodeURIComponent(cid));
    if (width === 320) {
      const region = editor.locator('.editor-body');
      await region.locator('figure[data-selected=true] img').last().evaluate(image => image.decode());
      const bounds = await region.evaluate(body => {
        const card = body.querySelector('figure[data-selected=true] canvas').getBoundingClientRect();
        return { width: card.width, bottom: card.bottom, end: body.getBoundingClientRect().bottom,
          scrolls: body.scrollHeight > body.clientHeight, fits: body.scrollWidth === body.clientWidth };
      });
      assert.ok(bounds.width >= 240 && bounds.bottom <= bounds.end, JSON.stringify(bounds));
      assert.ok(bounds.scrolls && bounds.fits, JSON.stringify(bounds));
      assert.deepEqual(rendererCalls, [], 'Reading a saved card should not start a renderer');
      const started = editor.waitForRequest('**/api/renderer/context');
      await region.evaluate(body => { body.scrollTop = 100; });
      await started;
    }
    await editor.getByRole('button', { name: 'Text formatting help' }).click();
    const help = editor.getByRole('dialog', { name: 'Text codes and symbols' });
    await editor.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await help.getByRole('button', { name: 'Copy {nbsp}' }).click();
    await help.getByText('Copied {nbsp}', { exact: true }).waitFor();
    assert.equal(await editor.evaluate(() => navigator.clipboard.readText()), '{nbsp}');
    await help.getByRole('searchbox').fill('phyrexian');
    await help.getByRole('button', { name: 'Copy {wup}' }).waitFor();
    await help.getByRole('button', { name: 'Layout' }).click();
    await help.getByRole('button', { name: 'Copy {permashift12,6}' }).waitFor();
    assert.ok(await help.evaluate(el => el.scrollWidth <= el.clientWidth));
    await editor.keyboard.press('Escape');
    await help.waitFor({ state: 'hidden' });
    const rule = editor.getByRole('textbox', { name: 'Rule 2 ability' });
    const suggestions = editor.getByRole('listbox', { name: 'Text codes' });
    const original = await rule.inputValue();
    await rule.fill('Pay } now');
    await rule.evaluate(el => el.setSelectionRange(4, 4));
    await rule.pressSequentially('{');
    await suggestions.waitFor();
    await rule.press('ArrowDown');
    await rule.press('Enter');
    assert.equal(await rule.inputValue(), 'Pay {lns} now');
    await rule.pressSequentially('{nb');
    await suggestions.getByRole('option', { name: /Nonbreaking/ }).click();
    assert.equal(await rule.inputValue(), 'Pay {lns}{nbsp} now');
    await rule.pressSequentially('{w/u');
    await rule.press('Tab');
    assert.equal(await rule.inputValue(), 'Pay {lns}{nbsp}{wu} now');
    await rule.pressSequentially('{');
    await rule.press('Escape');
    await suggestions.waitFor({ state: 'hidden' });
    assert.equal(await rule.inputValue(), 'Pay {lns}{nbsp}{wu}{ now');
    await rule.fill(original);
    const button = name => editor.getByRole('button', { name, exact: true });
    await button('Add bullet').click();
    const body = editor.getByLabel('Rule 3 bullet', { exact: true });
    const dash = editor.getByLabel('End rule 2 with a dash');
    await dash.check();
    await body.fill('Create a Treasure token.');
    await button('Add label for rule 3').click();
    await editor.getByLabel('Label for rule 3', { exact: true }).fill('Sell Contraband');
    await button('Raw text').click();
    assert.equal(await rule.inputValue(), original + ' {-}');
    const raw = editor.getByLabel('Rule 3 ability', { exact: true });
    assert.equal(await raw.inputValue(), '{bullet} {indent}{i}Sell Contraband{/i} {-} Create a Treasure token.{/indent}');
    await raw.fill('{bullet} Draw a card.');
    await button('Fields').click();
    assert.equal(await body.inputValue(), 'Draw a card.');
    assert.equal(await editor.getByLabel('Indent rule 3').isChecked(), false);
    await dash.uncheck();
    const actions = n => editor.getByLabel('Actions for rule ' + n, { exact: true });
    const activate = locator => width === 320 ? locator.tap() : locator.click();
    const openMenus = editor.locator('.rule-menu[open]');
    await activate(actions(3));
    await openMenus.waitFor();
    const outside = editor.getByLabel('Rule 1 keyword', { exact: true });
    await activate(outside);
    assert.ok(await outside.evaluate(el => el === document.activeElement));
    assert.equal(await openMenus.count(), 0, 'Click or tap outside dismisses the rule menu');
    await activate(actions(2));
    await activate(actions(3));
    assert.equal(await openMenus.count(), 1);
    const variant = editor.getByLabel('Variant for rule 3');
    await variant.focus();
    await editor.keyboard.press('Escape');
    assert.equal(await openMenus.count(), 0);
    assert.ok(await actions(3).evaluate(el => el === document.activeElement));
    await activate(actions(3));
    await variant.selectOption('flavor');
    assert.equal(await openMenus.count(), 0, 'Selecting a variant dismisses the menu');
    await activate(actions(3));
    await activate(button('Move rule 3 up'));
    assert.equal(await openMenus.count(), 0, 'Moving a rule dismisses the menu');
    await editor.getByLabel('Rule 2 flavor', { exact: true }).waitFor();
    await activate(actions(2));
    await editor.getByLabel('Rule 2 flavor', { exact: true }).focus();
    assert.equal(await openMenus.count(), 0, 'Keyboard focus outside dismisses the menu');
    await activate(actions(2));
    await activate(button('Delete rule 2'));
    assert.equal(await openMenus.count(), 0, 'Deleting a rule leaves no menu on the next row');
    await rule.waitFor();
    assert.equal(await rule.inputValue(), original);
    await testManaEditor(editor);
    await editor.getByRole('button', { name: 'Edit types and subtypes' }).click();
    await editor.getByRole('checkbox', { name: 'Token' }).check();
    await editor.keyboard.press('Escape');
    const choices = editor.getByRole('group', { name: 'Token colors' });
    const color = name => choices.getByRole('button', { name, exact: true });
    await color('Blue').click();
    await color('Black').click();
    assert.deepEqual(await choices.locator('[aria-pressed=true]').evaluateAll(nodes => nodes.map(n => n.ariaLabel)), ['Blue', 'Black']);
    await color('Colorless').click();
    assert.equal(await choices.locator('[aria-pressed=true]').count(), 1);
    assert.equal(await color('Colorless').getAttribute('aria-pressed'), 'true');
    assert.ok(await choices.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (width === 320) {
      // Overflow the strip. The active close button must be tappable without
      // Playwright scrolling it into view on our behalf.
      for (let i = 0; i < 2; i++) {
        await editor.locator('.command-trigger').tap();
        const search = editor.getByRole('textbox', { name: 'Search commands' });
        await search.fill('Clone this card');
        await search.press('Enter');
        await editor.locator('.panel-tab').nth(i + 1).waitFor();
      }
      const close = editor.locator('.panel-tab.is-active .tab-close');
      await editor.waitForFunction(() => {
        const button = document.querySelector('.panel-tab.is-active .tab-close');
        const { left, right, y } = button.getBoundingClientRect();
        return [left + 1, right - 1].every(x => button.contains(document.elementFromPoint(x, y + 22)));
      });
      const { x, y, width: w, height: h } = await close.boundingBox();
      assert.ok(w >= 44 && h >= 44);
      await editor.touchscreen.tap(x + 5, y + 5);
      await editor.getByRole('dialog', { name: 'Keep your changes?' }).waitFor();
      await editor.getByRole('button', { name: 'Keep editing' }).tap();
      assert.equal(await editor.locator('.panel-tab').count(), 3);
      console.log('Mobile tab visibility, touch targets and unsaved change protection passed');
    }
    await editor.close();
  }
  console.log('Mana entry, ordering, paste, copy and undo passed');
} finally { await browser.close(); }

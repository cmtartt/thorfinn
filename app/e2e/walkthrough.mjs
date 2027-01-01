// Clicks through the app in a real browser, against the real backend with test members.
// Setup: a fresh database with `npm run dev` and scripts/seed-dev.ts, and the web build served on :8081.
// Run: INVITE=<code> PRIVACY=<version from packs/privacy.ts> node app/e2e/walkthrough.mjs   (needs Playwright)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright').then((m) => m.default ?? m);
const browser = await chromium.launch();
const problems = [];
const API = 'http://localhost:3000/v1';
const call = (who, method, path, body) => fetch(API + path, { method, headers: { authorization: `Bearer ${who}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then(async (r) => r.status === 204 ? null : r.json());

async function enter(who, size = { width: 390, height: 844 }, hasTouch = false) {
  const context = await browser.newContext({ viewport: size, hasTouch, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) problems.push(`${who}: ${m.text().slice(0, 300)}`); });
  await page.goto('http://localhost:8081/');
  await page.getByLabel('Test name').fill(who);
  await page.getByRole('button', { name: 'Sign in' }).click();
  return page;
}
const button = (p, name) => p.getByRole('button', { name, exact: true }).filter({ visible: true });
// On a phone, Home carries the number of notifications.
const link = (p, name) => p.getByRole('link', name === 'Home' ? { name: /^Home( \(\d+\))?$/ } : { name, exact: true }).filter({ visible: true });
const text = (p, value) => p.getByText(value).filter({ visible: true });
const step = async (name, work) => { await work(); console.log('ok  ', name); };

let nova, wren;
const invited = !!process.env.INVITE; // empty when the site is open to everyone
await step('join: the note, the checks, and in', async () => {
  nova = await enter('nova');
  assert.equal(await nova.getByLabel('Invite code').count(), 0, 'the privacy note comes before the form');
  await nova.getByRole('heading', { name: 'Privacy' }).waitFor();
  await button(nova, 'I\u2019ve read this and agree').click();
  if (invited) await nova.getByLabel('Invite code').fill('wrong');
  else { await nova.getByLabel('Handle').waitFor(); assert.equal(await nova.getByText(/invite/i).count(), 0, 'an open site never mentions invites'); }
  await nova.getByLabel('Handle').fill('nova test!');
  assert.equal(await nova.getByLabel('Handle').inputValue(), 'novatest');
  await nova.getByLabel('Display name').fill('Nova Test');
  assert.ok(await button(nova, 'Create account').isDisabled(), 'age and guidelines come first');
  const picker = nova.getByRole('combobox', { name: 'Theme' });
  const themes = await picker.locator('option').evaluateAll((o) => o.map((x) => x.value));
  assert.equal(await picker.inputValue(), themes[0], 'starts on the default');
  await picker.selectOption(themes.at(-1));
  assert.equal(await nova.getByLabel('Handle').inputValue(), 'novatest', 'changing it keeps the form');
  await nova.getByRole('checkbox', { name: /18 or older/ }).click();
  await nova.getByRole('checkbox', { name: /guidelines/ }).click();
  await button(nova, 'Create account').click();
  if (invited) {
    await nova.getByRole('alert').getByText(/isn.t valid/).waitFor();
    await nova.getByLabel('Invite code').fill(process.env.INVITE);
    await button(nova, 'Create account').click();
  }
  await text(nova, /quiet here/).waitFor();
  assert.equal(await nova.evaluate(() => JSON.parse(localStorage.getItem('appearance')).theme), themes.at(-1), 'and it carries on after joining');
});
const tab = (p, name) => p.getByRole('tab', { name, exact: true }).filter({ visible: true });
await step('feeds: Following is empty and points to the firehose; the menu always starts on Following', async () => {
  await button(nova, 'Find people').waitFor();
  await button(nova, 'Drink from the firehose').click();
  await text(nova, /helped you most/).waitFor();
  assert.equal(await tab(nova, 'Firehose').getAttribute('aria-selected'), 'true');
  assert.equal(await text(nova, /for friends/).count(), 0, 'no private posts');
  await nova.getByRole('article').filter({ hasText: /helped you most/ }).getByRole('link', { name: '2 comments' }).click();
  await text(nova, 'Meeting people in person, once I felt ready.').waitFor();
  await button(nova, 'Back').click();
  await text(nova, /helped you most/).waitFor();
  assert.equal(await tab(nova, 'Firehose').getAttribute('aria-selected'), 'true', 'coming back from a post keeps your place');
  if (process.env.SHOTS) await nova.screenshot({ path: `${process.env.SHOTS}/firehose.png` });
  await link(nova, 'Search').click();
  await link(nova, 'Home').click();
  await text(nova, /quiet here/).waitFor();
  assert.equal(await tab(nova, 'Following').getAttribute('aria-selected'), 'true');
});
await step('reactions: react, change it, take it back, and it is remembered', async () => {
  await tab(nova, 'Firehose').click();
  const post = nova.getByRole('article').filter({ hasText: /helped you most/, visible: true });
  const press = (name) => post.getByRole('button', { name, exact: true }).click();
  await press('Like');
  await post.getByRole('button', { name: 'Like: 1' }).waitFor();
  await press('Cheers');
  await post.getByRole('button', { name: 'Cheers: 1' }).waitFor();
  assert.equal(await post.getByRole('button', { name: 'Like', exact: true }).getAttribute('aria-pressed'), 'false');
  await nova.reload();
  await tab(nova, 'Firehose').click();
  await post.getByRole('button', { name: 'Cheers: 1' }).waitFor();
  assert.equal(await post.getByRole('button', { name: 'Cheers: 1' }).getAttribute('aria-pressed'), 'true');
  await press('Cheers: 1');
  await post.getByRole('button', { name: 'Cheers', exact: true }).waitFor();
  await link(nova, 'Home').click();
  await text(nova, /quiet here/).waitFor();
});
await step('post: a fast double click publishes once', async () => {
  await nova.locator('#compose').fill('Test: hello from Nova');
  await button(nova, 'Publish').dblclick();
  await text(nova, 'Test: hello from Nova').first().waitFor();
  await nova.waitForTimeout(400);
  assert.equal(await text(nova, 'Test: hello from Nova').count(), 1);
  assert.equal(await nova.locator('#compose').inputValue(), '');
});
await step('post: friends only is marked, and links open safely', async () => {
  await nova.getByLabel('Who can see this').selectOption({ label: 'Friends only' });
  await button(nova, 'Add a link').click();
  await nova.getByLabel('Link', { exact: true }).fill('example.com/page');
  await button(nova, 'Publish').click();
  await text(nova, /· Friends only/).waitFor();
  const a = nova.locator('a[href="https://example.com/page"]');
  assert.match(await a.getAttribute('rel'), /noopener/);
  assert.equal(await a.getAttribute('target'), '_blank');
});
await step('people: search, follow, and ask to be friends', async () => {
  await link(nova, 'Search').click();
  await nova.getByLabel(/^Search for/).filter({ visible: true }).fill('en tes'); // the middle of "Wren Test"
  await nova.getByRole('link', { name: /Imogen Test/ }).waitFor();
  await nova.getByLabel(/^Search for/).filter({ visible: true }).fill('@wren');
  await nova.getByRole('link', { name: /Wren Test/ }).click();
  await button(nova, 'Follow').click();
  await button(nova, 'Following').waitFor();
  await button(nova, 'Add friend').click();
  await button(nova, 'Cancel request').waitFor();
});
await step('requests: accept one, and it leaves the list', async () => {
  wren = await enter('wren', { width: 1200, height: 850 });
  await wren.getByRole('link', { name: 'You (3)' }).click();
  await wren.getByRole('tab', { name: 'Requests (3)' }).click();
  const row = wren.getByRole('link', { name: /Nova Test/ }).locator('..');
  await row.getByRole('button', { name: 'Accept' }).click();
  await wren.getByRole('link', { name: /Nova Test/ }).waitFor({ state: 'detached' });
  await wren.getByRole('link', { name: 'You (2)' }).waitFor();
  await wren.getByRole('tab', { name: 'Friends' }).click();
  await wren.getByRole('link', { name: /Nova Test/ }).waitFor();
});
await step('reactions: pointing at them names who reacted, and so does holding one on a phone', async () => {
  const post = (await call('wren', 'GET', '/feed?view=firehose')).items.find((x) => /helped you most/.test(x.body));
  const react = (who, reaction) => call(who, 'PUT', `/posts/${post.id}/reaction`, { reaction });
  await react('otto', 'cheers'); await react('imogen', 'like'); await react('marlow', 'like');
  const size = { width: 1200, height: 850 };
  const desk = await enter('felix', size);
  await tab(desk, 'Firehose').click();
  const reactions = desk.getByRole('article').filter({ hasText: /helped you most/, visible: true }).getByRole('group', { name: 'Reactions' });
  const box = desk.getByRole('tooltip');
  await reactions.getByRole('button', { name: 'Like: 2' }).hover();
  await box.getByText('Marlow Test, Imogen Test').waitFor();
  await box.getByText('Otto Test').waitFor();
  const [a, b] = [await box.boundingBox(), await reactions.boundingBox()];
  assert.ok(a.y >= 0 && a.x >= 0 && a.x + a.width <= size.width && (a.y + a.height <= b.y + 1 || a.y >= b.y + b.height - 1), 'on the screen, and not over the buttons');
  if (process.env.SHOTS) await desk.screenshot({ path: `${process.env.SHOTS}/who-reacted.png` });
  await box.hover(); // the box can be reached without it closing
  await desk.waitForTimeout(400);
  assert.equal(await box.count(), 1);
  await reactions.getByRole('button', { name: 'Like: 2' }).click();
  await box.getByText('Felix Test, Marlow Test, Imogen Test').waitFor();
  await desk.keyboard.press('Escape');
  await box.waitFor({ state: 'detached' });
  await desk.mouse.move(0, 0);
  await reactions.getByRole('button', { name: 'Like: 3' }).hover();
  await box.waitFor();
  await desk.mouse.move(0, 0);
  await box.waitFor({ state: 'detached' });
  await reactions.getByRole('button', { name: 'Like: 3' }).click(); // takes it back
  await reactions.getByRole('button', { name: 'Like: 2' }).waitFor();
  await desk.mouse.move(0, 0);
  await box.waitFor({ state: 'detached' });
  await desk.keyboard.press('Tab');
  await box.waitFor();
  await desk.close();

  const phone = await enter('felix', { width: 390, height: 844 }, true);
  await tab(phone, 'Firehose').tap();
  const like = phone.getByRole('article').filter({ hasText: /helped you most/, visible: true }).getByRole('button', { name: 'Like: 2' });
  await like.scrollIntoViewIfNeeded();
  const at = await like.boundingBox();
  const touch = await phone.context().newCDPSession(phone);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x + 15, y: at.y + 20 }] });
  await phone.waitForTimeout(700);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const sheet = phone.getByRole('dialog', { name: 'Reactions' });
  await sheet.getByText('Marlow Test, Imogen Test').waitFor();
  await phone.waitForTimeout(400);
  if (process.env.SHOTS) await phone.screenshot({ path: `${process.env.SHOTS}/who-reacted-phone.png` });
  await phone.keyboard.press('Escape');
  await like.waitFor(); // still 2: holding didn't also react
  await like.tap();
  await phone.getByRole('button', { name: 'Like: 3' }).filter({ visible: true }).waitFor();
  assert.equal(await phone.getByRole('tooltip').count(), 0, 'and a tap opens nothing');
  await phone.close();
  for (const who of ['otto', 'imogen', 'marlow', 'felix']) await call(who, 'DELETE', `/posts/${post.id}/reaction`);
});
await step('replies: write one, then delete it', async () => {
  await link(wren, 'Home').click();
  await text(wren, /help you most|helped you most/).waitFor();
  await link(wren, '2 comments').click();
  await wren.getByLabel('Write a comment').filter({ visible: true }).fill('Test reply');
  await button(wren, 'Comment').click();
  const mine = wren.locator('div[dir=auto]').filter({ hasText: /^Test reply$/, visible: true }); // not the text box
  await mine.waitFor();
  await button(wren, 'More actions').last().click();
  await button(wren, 'Delete').click();
  await text(wren, 'Delete this comment?').waitFor();
  await button(wren, 'Delete').last().click();
  await mine.waitFor({ state: 'detached' });
  await button(wren, 'Back').click();
  await text(wren, 'Test post with a link.').waitFor();
});
await step('report: sent, and it reaches the moderators', async () => {
  await wren.getByRole('article').filter({ hasText: 'Test post with a link.', visible: true }).getByRole('button', { name: 'More actions' }).click();
  await button(wren, 'Report').click();
  assert.ok(await button(wren, 'Send report').isDisabled(), 'a reason is required');
  await wren.waitForTimeout(150);
  for (let i = 0; i < 14; i++) {
    assert.ok(await wren.evaluate(() => !!document.activeElement?.closest('[role=dialog]')), `keyboard focus left the dialog after ${i} tabs`);
    await wren.keyboard.press('Tab');
  }
  await wren.getByRole('radio', { name: 'Spam or scams' }).click();
  await button(wren, 'Send report').click();
  await text(wren, /A moderator will look/).waitFor();
  await wren.keyboard.press('Escape');
  await text(wren, /A moderator will look/).waitFor({ state: 'detached' });
  assert.ok((await call('rowan', 'GET', '/mod/reports')).items.some((r) => r.reason === 'spam'));
});
await step('block: they vanish from the feed, and can be unblocked in Settings', async () => {
  await link(wren, 'Marlow Test').first().click();
  await wren.getByRole('heading', { name: 'Marlow Test' }).waitFor();
  await button(wren, 'Following').waitFor();
  await button(wren, 'More actions').first().click();
  await button(wren, 'Block').click();
  await text(wren, 'Block Marlow Test?').waitFor();
  await button(wren, 'Block').last().click();
  await wren.getByRole('heading', { name: 'Home' }).waitFor();
  await text(wren, 'Test: hello from Nova').waitFor();
  assert.equal(await text(wren, 'Marlow Test').count(), 0);
  await link(wren, 'Settings').click();
  await button(wren, 'Unblock').click();
  await button(wren, 'Unblock').waitFor({ state: 'detached' });
});
await step('hidden and missing pages look the same, and the back button works', async () => {
  for (const id of ['00000000000', '00000000-0000-4000-8000-000000000000']) {
    await wren.goto(`http://localhost:8081/post/${id}`);
    await text(wren, 'Not available').waitFor();
  }
  await wren.goto('http://localhost:8081/post/nonsense');
  await text(wren, 'Not available').waitFor();
  await wren.goto('http://localhost:8081/search');
  await link(wren, 'Groups').click();
  await wren.getByRole('heading', { name: 'Groups' }).waitFor();
  await wren.goBack();
  await wren.getByRole('heading', { name: 'Search' }).filter({ visible: true }).waitFor();
});
await step('groups: create one, post inside, and find it by search', async () => {
  await wren.goto('http://localhost:8081/groups');
  await button(wren, 'New group').click();
  await wren.getByLabel('Name', { exact: true }).fill('Test Readers');
  await button(wren, 'Create').click();
  await wren.getByRole('heading', { name: 'Test Readers' }).waitFor();
  await wren.locator('#compose-group').fill('Test: first page');
  await button(wren, 'Publish').click();
  await text(wren, 'Test: first page').waitFor();
  assert.equal(await text(wren, 'Who can see this').count(), 0, 'a group post cannot be sent elsewhere by mistake');
  await link(nova, 'Search').click();
  await nova.getByLabel(/^Search for/).filter({ visible: true }).fill('readers');
  await nova.getByRole('link', { name: /Test Readers/ }).click();
  await text(nova, 'Join to see posts and members.').waitFor();
  assert.equal(await text(nova, 'Test: first page').count(), 0);
  await button(nova, 'Join').click();
  await text(nova, 'Test: first page').waitFor();
});
await step('invitation: accept one, and see the welcome and rules', async () => {
  await wren.getByRole('link', { name: 'Kindreds (1)' }).click();
  await wren.getByRole('heading', { name: 'Invitations' }).waitFor();
  await text(wren, 'Invited by Otto Test').waitFor();
  await button(wren, 'Accept').click();
  await wren.getByRole('heading', { name: 'Invitations' }).waitFor({ state: 'detached' });
  await wren.getByRole('link', { name: /Test River Circle/ }).filter({ visible: true }).first().click();
  await text(wren, /Introduce yourself when you feel ready/).waitFor();
  await wren.getByRole('tab', { name: 'About' }).click();
  await text(wren, /Speak for yourself/).waitFor();
  assert.equal(await wren.getByRole('tab', { name: 'Manage' }).count(), 0, 'members see no staff tools');
});
await step('kindred: create, customize, invite, and it stays hidden until invited', async () => {
  await link(wren, 'Kindreds').click();
  await button(wren, 'New kindred').click();
  await wren.getByLabel('Name', { exact: true }).fill('Test Hearth');
  assert.equal(await wren.getByLabel('How people join').inputValue(), 'invite', 'invite only is the default');
  await button(wren, 'Create').click();
  await wren.getByRole('heading', { name: 'Test Hearth' }).waitFor();
  await wren.getByRole('tab', { name: 'Manage' }).click();
  await wren.getByLabel('Title for the person who leads').fill('Gythia');
  await wren.getByLabel('Color', { exact: true }).selectOption({ label: 'Heather' });
  await button(wren, 'Save').click();
  await text(wren, 'Saved.').waitFor();
  await wren.getByRole('tab', { name: 'Members' }).click();
  await text(wren, /@wren_test · Gythia/).waitFor();

  await link(nova, 'Kindreds').click();
  await text(nova, 'Test Hill Circle').waitFor();
  assert.equal(await text(nova, 'Test Hearth').count(), 0);
  await wren.getByRole('tab', { name: 'Manage' }).click();
  await wren.getByLabel('Invite someone').fill('nova');
  await button(wren, 'Invite').click();
  await button(wren, 'Withdraw').waitFor();
  await link(nova, 'Home').click();
  await nova.getByRole('link', { name: 'Kindreds (1)' }).click();
  await text(nova, 'Test Hearth').waitFor();
});
await step('approval: ask with a note, take it back, ask again', async () => {
  await nova.getByRole('link', { name: /Test Hill Circle/ }).filter({ visible: true }).click();
  await button(nova, 'Ask to join').click();
  await nova.getByLabel(/A note for the people/).fill('Test note');
  await button(nova, 'Send request').click();
  await text(nova, /You.ve asked to join/).waitFor();
  await button(nova, 'Cancel request').click();
  await button(nova, 'Ask to join').waitFor();
});
await step('picture: choose, zoom, use, see it, and remove it', async () => {
  await nova.getByRole('link', { name: /^You/ }).click();
  await button(nova, 'Add a picture').click();
  await nova.getByTestId('photo-file').setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await text(nova, /can.t be used/).waitFor();
  await nova.getByTestId('photo-file').setInputFiles(process.env.PHOTO);
  await nova.getByLabel('Zoom').fill('2');
  await nova.getByLabel(/^Drag to move/).focus();
  await nova.keyboard.press('ArrowRight');
  await button(nova, 'Use this picture').click();
  await button(nova, 'Change picture').waitFor();
  await nova.waitForFunction(() => [...document.querySelectorAll('img')].some((i) => i.src.startsWith('blob:') && i.naturalWidth === 512));
  await button(nova, 'Change picture').click();
  await button(nova, 'Remove picture').click();
  await button(nova, 'Add a picture').waitFor();
});
await step('banners: set one, others see it, and only an owner gets the button on a group', async () => {
  await button(nova, 'Add a banner').click();
  await nova.getByTestId('photo-file').setInputFiles(process.env.PHOTO);
  await nova.getByLabel('Zoom').fill('1.5');
  await button(nova, 'Use this picture').click();
  await button(nova, 'Change banner').waitFor();
  const wide = () => [...document.querySelectorAll('img')].some((i) => i.src.startsWith('blob:') && i.naturalWidth === 1500 && i.naturalHeight === 500);
  await nova.waitForFunction(wide);
  if (process.env.SHOTS) await nova.screenshot({ path: `${process.env.SHOTS}/banner-phone.png` });
  const { id } = await call('nova', 'GET', '/me');
  await wren.goto(`http://localhost:8081/u/${id}`);
  await wren.waitForFunction(wide);
  const mine = (await call('wren', 'GET', '/groups?kind=group&mine=1')).items.find((g) => g.name === 'Test Readers');
  await wren.goto(`http://localhost:8081/g/${mine.id}`);
  await wren.getByRole('tab', { name: 'Manage' }).click();
  await button(wren, 'Add a banner').click();
  await wren.getByTestId('photo-file').setInputFiles(process.env.PHOTO);
  if (process.env.SHOTS) { await wren.waitForTimeout(400); await wren.screenshot({ path: `${process.env.SHOTS}/banner-sheet.png` }); }
  await button(wren, 'Use this picture').click();
  await button(wren, 'Change banner').waitFor();
  await wren.waitForFunction(wide);
  if (process.env.SHOTS) await wren.screenshot({ path: `${process.env.SHOTS}/banner-group.png` });
  await nova.goto(`http://localhost:8081/g/${mine.id}`);
  await nova.waitForFunction(wide);
  assert.equal(await nova.getByRole('tab', { name: 'Manage' }).count(), 0);
});
let rowan;
await step('moderation: see a report made twice, remove the post, ban, and close it', async () => {
  rowan = await enter('rowan', { width: 1200, height: 900 });
  await rowan.getByRole('link', { name: 'Moderation (3)' }).click();
  await text(rowan, 'Reported 2 times').waitFor();
  if (process.env.SHOTS) await rowan.screenshot({ path: `${process.env.SHOTS}/report-links.png` });
  await rowan.getByRole('link', { name: 'Marlow Test', exact: true }).first().click();
  await rowan.getByRole('heading', { name: 'Marlow Test' }).waitFor();
  await rowan.goBack();
  await rowan.getByRole('link', { name: /Reported 2 times/ }).click();
  await text(rowan, /Pretend this one breaks the rules/).waitFor();
  await text(rowan, 'Test report. Please take a look.').waitFor();
  await rowan.getByRole('link', { name: /Imogen Test/ }).waitFor();
  await button(rowan, 'Remove post').click();
  assert.ok(await button(rowan, 'Delete').isDisabled(), 'a reason is required');
  await rowan.getByLabel('Reason, for the log').fill('Test: rule 2');
  await button(rowan, 'Delete').click();
  await text(rowan, 'No longer on the site.').waitFor();
  await button(rowan, 'Ban from the site').click();
  await rowan.getByLabel('Reason they\u2019ll see').fill('Test: banned');
  await rowan.getByLabel(/Private note/).fill('Test: private');
  await button(rowan, 'Ban').click();
  await text(rowan, 'Banned').waitFor();
  // A banned person has no profile to open, so the name stops being a link.
  await rowan.getByRole('link', { name: /Marlow Test/ }).filter({ visible: true }).waitFor({ state: 'detached' });
  await text(rowan, 'Marlow Test').waitFor();
  if (process.env.SHOTS) await rowan.screenshot({ path: `${process.env.SHOTS}/report-banned.png` });
  await button(rowan, 'Action taken').click();
  await rowan.getByRole('link', { name: 'Moderation (2)' }).waitFor();
  assert.equal(await text(rowan, 'Reported 2 times').count(), 0);
  assert.equal((await call('marlow', 'GET', '/me')).error, 'banned');
});
await step('moderation: find a banned person, read their history, and let them back in', async () => {
  await rowan.getByRole('tab', { name: 'People' }).click();
  await rowan.getByRole('combobox', { name: 'Show' }).selectOption('banned');
  await rowan.getByRole('link', { name: /Marlow Test/ }).click();
  await text(rowan, 'Test: private').waitFor();
  await button(rowan, 'Lift site ban').click();
  await button(rowan, 'Lift site ban').last().click();
  await button(rowan, 'Ban from the site').waitFor();
  await text(rowan, /Lifted/).waitFor();
  if (process.env.SHOTS) await rowan.screenshot({ path: `${process.env.SHOTS}/person-links.png` });
  await text(rowan, /by @rowan_test/).getByRole('link', { name: '@rowan_test' }).waitFor();
  await rowan.getByRole('heading', { name: 'Marlow Test' }).getByRole('link').click();
  await rowan.waitForURL('**/u/*');
  await button(rowan, 'Moderator view').click();
  await text(rowan, /Lifted/).waitFor();
  await rowan.goBack();
  await rowan.goBack();
  assert.equal((await call('marlow', 'GET', '/me')).handle, 'marlow_test');
});
if (invited) await step('moderation: an invite made here really lets someone in, and shows as used', async () => {
  await button(rowan, 'Back').click();
  await rowan.getByRole('tab', { name: 'Invites' }).click();
  await button(rowan, 'Create an invite').click();
  const code = await rowan.locator('#invite-code').textContent();
  const joined = await call('newbie', 'POST', '/signup', { handle: 'newbie_test', displayName: 'Newbie Test', confirmsMinimumAge: true, confirmsPrivacy: process.env.PRIVACY, inviteCode: code });
  assert.ok(joined.id);
  await rowan.getByRole('tab', { name: 'Log' }).click();
  await text(rowan, /@rowan_test banned @marlow_test/).waitFor();
  await text(rowan, 'Test: rule 2').waitFor();
  await rowan.getByRole('tab', { name: 'Invites' }).click();
  await text(rowan, 'Used by @newbie_test').waitFor();
});
if (!invited) await step('moderation: no invites tab on an open site, and the log reads clearly', async () => {
  await button(rowan, 'Back').click();
  assert.equal(await rowan.getByRole('tab', { name: 'Invites' }).count(), 0);
  await rowan.getByRole('tab', { name: 'Log' }).click();
  await text(rowan, /@rowan_test banned @marlow_test/).waitFor();
  if (process.env.SHOTS) await rowan.screenshot({ path: `${process.env.SHOTS}/log-links.png` });
  await text(rowan, /@rowan_test banned @marlow_test/).getByRole('link', { name: '@marlow_test' }).click();
  await rowan.getByRole('heading', { name: 'Marlow Test' }).waitFor();
  await rowan.goBack();
});
if (process.env.CHECK) await step('moderation: the automatic check flags a post, says so, and can be told it was wrong', async () => {
  const res = await fetch('http://localhost:3000/v1/posts', { method: 'POST', headers: { authorization: 'Bearer tamsin', 'content-type': 'application/json' }, body: JSON.stringify({ body: 'Test post. Please flag me.', audience: 'everyone' }) });
  assert.equal(res.status, 201);
  await rowan.waitForTimeout(6000);
  await rowan.getByRole('tab', { name: 'Reports' }).click();
  await text(rowan, /^About Tamsin/).last().locator('..').getByRole('link').first().click();
  await text(rowan, 'Automatic check').waitFor();
  await text(rowan, 'Test flag, not a real judgment.').waitFor();
  await text(rowan, 'Test post. Please flag me.').waitFor();
  if (process.env.SHOTS) await rowan.screenshot({ path: `${process.env.SHOTS}/auto-check.png` });
  await button(rowan, 'No action needed').click();
  await rowan.getByRole('tab', { name: 'Reports' }).waitFor();
});
await step('admin: make a moderator, whose phone then shows the tools, within limits', async () => {
  await rowan.getByRole('tab', { name: 'People' }).click();
  await rowan.getByLabel(/^Find anyone/).fill('tamsin');
  await rowan.getByRole('link', { name: /Tamsin Test/ }).click();
  await rowan.getByRole('combobox', { name: 'Role' }).selectOption('moderator');
  await text(rowan, /see every report/).waitFor();
  await button(rowan, 'Change role').click();
  await text(rowan, /@tamsin_test · Site moderator/).waitFor();
  const tamsin = await enter('tamsin');
  await tamsin.getByRole('link', { name: /^You/ }).click();
  await tamsin.getByRole('button', { name: /^Moderation/ }).click();
  await tab(tamsin, 'Team').waitFor();
  assert.equal(await tab(tamsin, 'Features').count(), 0, 'only admins switch features');
  await tamsin.getByRole('tab', { name: 'Team' }).click();
  await tamsin.getByRole('link', { name: /Rowan Test/ }).click();
  await text(tamsin, 'Never banned.').waitFor();
  assert.equal(await button(tamsin, 'Ban from the site').count(), 0, 'moderators cannot act on admins');
  assert.equal(await tamsin.getByRole('combobox', { name: 'Role' }).count(), 0);
});
await step('moderation: a reported banner is shown in the report, and can be removed', async () => {
  const { id } = await call('nova', 'GET', '/me');
  await call('otto', 'POST', '/reports', { targetType: 'user', targetId: id, reason: 'other', note: 'Test: look at the banner' });
  const report = (await call('rowan', 'GET', '/mod/reports')).items.find((r) => r.targetId === id);
  await rowan.goto(`http://localhost:8081/moderate/report/${report.id}`);
  await rowan.waitForFunction(() => [...document.querySelectorAll('img')].some((i) => i.naturalWidth === 1500));
  if (process.env.SHOTS) await rowan.screenshot({ path: `${process.env.SHOTS}/banner-report.png` });
  await button(rowan, 'Remove banner').click();
  await rowan.getByLabel('Reason, for the log').fill('Test: banner');
  await button(rowan, 'Delete').click();
  await button(rowan, 'Remove banner').waitFor({ state: 'detached' });
  assert.equal((await call('nova', 'GET', '/me')).bannerId, null);
  await button(rowan, 'Action taken').click();
  await rowan.getByRole('tab', { name: 'Log' }).click();
  await text(rowan, /removed @novatest\u2019s banner/).waitFor();
});
await step('tokens: an admin makes one, sees it once, uses it, and deletes it', async () => {
  await link(rowan, 'Settings').click();
  await button(rowan, 'Create a token').click();
  await rowan.getByLabel(/What it.s for/).fill('Test script');
  assert.equal(await rowan.getByRole('combobox', { name: 'What it can do' }).inputValue(), 'read', 'read only unless changed');
  assert.equal(await rowan.getByRole('combobox', { name: 'Stops working after' }).inputValue(), '90');
  await button(rowan, 'Create a token').last().click();
  const token = await rowan.locator('#new-token').textContent();
  assert.match(token, /^api_/);
  await text(rowan, /Never used/).waitFor();
  if (process.env.SHOTS) { await rowan.locator('#new-token').evaluate((n) => { n.dataset.real = n.textContent; n.textContent = 'api_(shown once, hidden in this picture)'; }); await rowan.screenshot({ path: `${process.env.SHOTS}/tokens.png` }); }
  assert.equal((await call(token, 'GET', '/me')).handle, 'rowan_test');
  assert.equal((await call(token, 'POST', '/posts', { body: 'x', audience: 'everyone' })).error, 'token_read_only');
  await button(rowan, 'How to use the API').click();
  await rowan.getByRole('heading', { name: 'Using the API' }).waitFor();
  await text(rowan, 'GET /feed?view=firehose').waitFor();
  if (process.env.SHOTS) await rowan.screenshot({ path: `${process.env.SHOTS}/api.png` });
  await button(rowan, 'Back').click();
  await rowan.waitForURL('**/settings');
  await rowan.reload();
  await text(rowan, /Last used/).waitFor();
  assert.equal(await rowan.locator('#new-token').count(), 0, 'and never again');
  await button(rowan, 'Delete token').click();
  await button(rowan, 'Delete token').last().click();
  await text(rowan, 'You have no tokens.').waitFor();
  assert.equal((await call(token, 'GET', '/me')).error, 'invalid_token');
  await link(wren, 'Settings').click();
  await wren.getByRole('heading', { name: 'Settings' }).waitFor();
  assert.equal(await text(wren, 'API tokens').count(), 0, 'members see nothing about tokens');
});
if (process.env.CHECK) await step('picture check: a moderator sees what it saw, puts one back, and an admin preserves one', async () => {
  // With TEST_CHECK=1 the check goes by color: yellow is medium, red high, and magenta a suspicion.
  const { default: sharp } = await import('sharp');
  const put = async (who, what, background) => {
    const body = await sharp({ create: { width: 90, height: 90, channels: 3, background } }).png().toBuffer();
    return Object.values(await (await fetch(`${API}/me/${what}`, { method: 'PUT', headers: { authorization: `Bearer ${who}`, 'content-type': 'image/png' }, body })).json())[0];
  };
  const reported = async (id) => {
    for (let i = 0; i < 40; i++) {
      const found = (await call('rowan', 'GET', '/mod/reports')).items.find((r) => r.targetId === id);
      if (found) return found;
      await rowan.waitForTimeout(500);
    }
    throw new Error('never reported');
  };
  const shot = (name) => process.env.SHOTS && rowan.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  await call('pike', 'POST', '/signup', { handle: 'pike_test', displayName: 'Pike Test', confirmsMinimumAge: true, confirmsPrivacy: process.env.PRIVACY }); // nobody the later steps need
  const [yellow, red] = [await put('pike', 'avatar', '#ffff00'), await put('pike', 'banner', '#ff0000')];
  const pike = (await call('pike', 'GET', '/me')).id;
  await rowan.goto(`http://localhost:8081/moderate/report/${(await reported(yellow)).id}`);
  await text(rowan, /: Medium$/).waitFor();
  await button(rowan, 'This is wrong').click();
  await button(rowan, 'Marked as wrong').waitFor();
  await shot('picture-medium');
  await rowan.goto(`http://localhost:8081/moderate/report/${(await reported(red)).id}`);
  await text(rowan, /: High$/).waitFor();
  await text(rowan, 'Members can\u2019t see it.').waitFor();
  assert.ok(await button(rowan, 'Action taken').isDisabled(), 'the picture has to be decided first');
  await shot('picture-high');
  const opens = (who, id) => fetch(`${API}/media/${id}`, { headers: { authorization: `Bearer ${who}` } }).then((r) => r.ok);
  assert.equal(await opens('pike', red), false);
  await button(rowan, 'No action, put it back').click();
  await rowan.getByRole('tab', { name: 'Reports' }).waitFor();
  assert.equal(await opens('pike', red), true);
  await rowan.goto(`http://localhost:8081/moderate/person/${pike}`);
  await text(rowan, 'Automatic check of this picture').nth(1).waitFor();
  await shot('picture-person');

  const magenta = await put('pike', 'avatar', '#ff00ff');
  await reported(magenta);
  await rowan.goto('http://localhost:8081/moderate');
  await rowan.getByRole('link', { name: /Possible child sexual abuse/ }).click();
  await text(rowan, 'Test flag, not a real judgment.').waitFor();
  assert.equal(await rowan.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.offsetWidth >= 100).length), 0, 'no picture');
  await shot('sealed');
  await button(rowan, 'It\u2019s a mistake').click();
  await button(rowan, 'Cancel').click();
  await button(rowan, 'Report and preserve').click();
  await text(rowan, /locks the account that uploaded it/).waitFor();
  await rowan.waitForTimeout(400);
  await shot('preserve');
  await button(rowan, 'Report and preserve').last().click();
  await text(rowan, /^Preserved\. Now file/).waitFor();
  await rowan.goto(`http://localhost:8081/moderate/person/${pike}`);
  await text(rowan, /^Kept as evidence since/).waitFor();
  assert.equal((await call('pike', 'GET', '/me')).error, 'banned');
});
await step('members see no trace of moderation', async () => {
  await wren.goto('http://localhost:8081/moderate');
  await text(wren, 'Not available').waitFor();
  assert.equal(await wren.getByRole('link', { name: /Moderation/ }).count(), 0);
  await link(wren, 'Home').click();
  await text(wren, /helped you most/).waitFor();
  assert.equal(await text(wren, /Pretend this one breaks/).count(), 0);
  await wren.getByRole('article').filter({ hasText: /helped you most/, visible: true }).getByRole('button', { name: 'More actions' }).click();
  assert.equal(await button(wren, 'Remove as moderator').count(), 0);
  await button(wren, 'Cancel').click();
});
await step('moderators can remove a post straight from the feed', async () => {
  const { id } = await call('marlow', 'POST', '/posts', { body: 'Test: remove me', audience: 'everyone' });
  await rowan.goto(`http://localhost:8081/post/${id}`);
  await button(rowan, 'More actions').first().click();
  await button(rowan, 'Remove as moderator').click();
  await rowan.getByLabel('Reason, for the log').fill('Test');
  assert.ok(await button(rowan, 'Delete').isDisabled(), 'the person has to be told which rule');
  await rowan.getByRole('radio', { name: 'Spam or scams' }).click();
  await button(rowan, 'Delete').click();
  await rowan.getByRole('heading', { name: 'Home' }).waitFor();
  assert.equal((await call('wren', 'GET', `/posts/${id}`)).error, 'not_found');
});
await step('tapping tabs over and over does not pile up hidden pages', async () => {
  for (let i = 0; i < 12; i++) await link(nova, i % 2 ? 'Search' : 'Groups').click();
  assert.ok(await nova.getByLabel(/^Search for/).count() <= 1);
});
await step('a ban lands mid-session: reason, appeal and account deletion only', async () => {
  const { id } = await call('nova', 'GET', '/me');
  await call('rowan', 'PUT', `/mod/users/${id}/ban`, { reason: 'Test ban', internalNote: 'hidden note' });
  await link(nova, 'Home').click({ timeout: 2000 }).catch(() => {}); // the page may notice the ban first
  await text(nova, 'Your account is banned').waitFor();
  await text(nova, 'Test ban').waitFor();
  assert.equal(await text(nova, 'hidden note').count(), 0);
  assert.equal(await nova.getByRole('navigation').count(), 0);
  await button(nova, 'Delete account').click();
  await nova.getByLabel('Type your handle to confirm').fill('novatest');
  await button(nova, 'Delete account').click();
  await nova.getByLabel('Test name').waitFor();
});
await step('copy link: opens the post after signing in, but only for people who may see it', async () => {
  const p = await enter('wren');
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const post = p.getByRole('article').filter({ hasText: 'Test post for friends.' });
  await post.getByRole('button', { name: 'Copy link' }).click();
  await post.getByRole('button', { name: 'Link copied' }).waitFor();
  const url = await p.evaluate(() => navigator.clipboard.readText());
  assert.match(url, /^http:\/\/localhost:8081\/post\/[0-9A-Za-z]{11}$/);
  for (const [who, sees] of [['tamsin', false], ['wren', true]]) { // Tamsin isn't the author's friend
    const fresh = await (await browser.newContext()).newPage();
    await fresh.goto(url);
    await fresh.getByLabel('Test name').fill(who);
    await button(fresh, 'Sign in').click();
    await text(fresh, sees ? /help carry benches/ : 'Not available').waitFor();
  }
});
await step('appearance: theme, mode and text size change at once, stick, and leave the form alone', async () => {
  const p = await enter('wren', { width: 1200, height: 800 });
  await link(p, 'Settings').click();
  await p.getByLabel('About you').fill('half-written thought');
  const color = () => p.getByRole('navigation').evaluate((n) => getComputedStyle(n).backgroundColor);
  const height = () => text(p, 'Edit profile').evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
  const theme = p.getByRole('combobox', { name: 'Theme' });
  const ids = await theme.locator('option').evaluateAll((o) => o.map((x) => x.value));
  const seen = new Set();
  for (const id of ids) { await theme.selectOption(id); seen.add(await color()); }
  assert.equal(seen.size, ids.length);
  await p.getByRole('combobox', { name: 'Light or dark' }).selectOption('dark');
  assert.equal(await p.evaluate(() => document.documentElement.style.colorScheme), 'dark');
  const before = await height();
  await p.getByRole('combobox', { name: 'Text size' }).selectOption('largest');
  assert.equal(await height(), before * 1.5);
  assert.equal(await p.getByLabel('About you').inputValue(), 'half-written thought');
  const chosen = await color();
  await p.reload();
  await p.getByRole('heading', { name: 'Settings' }).waitFor();
  assert.deepEqual([await color(), await height()], [chosen, before * 1.5]);
});
const shot = async (p, name) => { if (process.env.SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); } };
await step('links: addresses in posts and comments open safely, and read as typed', async () => {
  const long = `https://example.com/${'long/'.repeat(30)}`;
  const { id } = await call('wren', 'POST', '/posts', { body: `Test links: example.com/page, https://example.org. Mail me@example.net or see ${long} (or https://bank.com@evil.com)`, audience: 'everyone' });
  await call('otto', 'POST', `/posts/${id}/comments`, { body: 'Test: www.example.com/reply' });
  const p = await enter('otto');
  await p.goto(`http://localhost:8081/post/${id}`);
  await text(p, 'www.example.com/reply').waitFor();
  const found = await p.locator('a[target=_blank]').evaluateAll((all) => all.map((a) => [a.textContent, a.getAttribute('href'), a.rel]));
  const rel = 'noopener noreferrer nofollow';
  assert.deepEqual(found, [['example.com/page', 'https://example.com/page', rel], ['https://example.org', 'https://example.org/', rel], [`${long.slice(0, 60)}\u2026`, long, rel], ['www.example.com/reply', 'https://www.example.com/reply', rel]]);
  await shot(p, 'links');
});
await step('notifications: the bell counts, the list explains, reading clears it, and Settings turns types off', async () => {
  const mine = await call('tamsin', 'POST', '/posts', { body: 'Test post for the bell.', audience: 'everyone' });
  for (const who of ['wren', 'otto', 'imogen']) await call(who, 'PUT', `/posts/${mine.id}/reaction`, { reaction: 'like' });
  for (const who of ['wren', 'otto']) await call(who, 'POST', `/posts/${mine.id}/comments`, { body: 'Test comment.' });
  const gone = await call('tamsin', 'POST', '/posts', { body: 'Test post that gets removed.', audience: 'everyone' });
  await call('rowan', 'POST', `/mod/posts/${gone.id}/remove`, { reason: 'Log only', rule: 'spam' });
  const p = await enter('tamsin');
  const bell = p.getByRole('button', { name: /^Notifications/ }).filter({ visible: true });
  await p.getByRole('button', { name: /^Notifications \(\d+\)$/ }).waitFor();
  await shot(p, 'bell-phone');
  await bell.click();
  await text(p, '3 people reacted to your post').waitFor();
  await text(p, 'Otto Test and 1 other commented on your post').waitFor();
  await text(p, 'A moderator removed your post').waitFor();
  await text(p, 'Reason: Spam or scams').waitFor();
  assert.equal(await text(p, /Log only|Rowan|Imogen/).count(), 0);
  await shot(p, 'notifications-phone');
  await link(p, 'Home').click();
  await p.getByRole('button', { name: 'Notifications', exact: true }).filter({ visible: true }).click();
  await p.getByRole('link', { name: /3 people reacted/ }).click();
  await p.waitForURL('**/post/*');
  await p.getByRole('article').filter({ hasText: 'Test post for the bell.', visible: true }).waitFor();
  await link(p, 'Settings').click();
  const box = p.getByRole('checkbox', { name: 'Reactions to what you share' });
  await box.click();
  await p.waitForFunction(() => document.querySelector('[role=checkbox]')?.getAttribute('aria-checked') === 'false');
  assert.equal((await call('tamsin', 'GET', '/me')).notify.reactions, false);
  assert.ok(!(await call('tamsin', 'GET', '/notifications')).items.some((n) => n.kind === 'reaction'));
});
await step('toy: find a stanza, change translation, copy it, and put it in a post without losing a draft', async () => {
  const p = await enter('wren');
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await p.locator('#compose').fill('Half a thought');
  await shot(p, 'toy-button');
  await link(p, 'Search').click();
  await button(p, 'Extras').click();
  await button(p, 'H\u00e1vam\u00e1l citations').click();
  await p.getByLabel(/^Stanza number/).fill('cattle die');
  await p.getByRole('button', { name: /^77\. Cattle die/ }).click();
  const cited = '\u201cCattle die, and kinsmen die,\nAnd so one dies one\u2019s self;\nOne thing now that never dies,\nThe fame of a dead man\u2019s deeds.\u201d - Havamal Stanza 77 (Bellows)';
  await button(p, 'Copy').click();
  await button(p, 'Copied').waitFor();
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), cited);
  await shot(p, 'toy');
  await p.getByRole('combobox', { name: 'Translation' }).selectOption('bray');
  await text(p, /Stanza 77 \(Bray\)/).waitFor();
  await p.getByRole('combobox', { name: 'Translation' }).selectOption('bellows');
  await button(p, 'Next').click();
  await text(p, /Stanza 78 /).waitFor();
  await p.getByLabel(/^Stanza number/).fill('77');
  await p.getByRole('button', { name: /^77\./ }).click();
  await button(p, 'Put it in a post').click();
  await p.getByRole('heading', { name: 'Home' }).waitFor();
  assert.equal(await p.locator('#compose').inputValue(), `Half a thought\n\n${cited}`);
  await button(p, 'Publish').click();
  await text(p, /Half a thought/).first().waitFor();
});
await step('bindrunes: snap two runes together, pull a stroke off and put it back, turn, undo and download', async () => {
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 850 }]) {
    const p = await enter('wren', size);
    const at = size.width > 800 ? 'desktop' : 'phone';
    await button(p, 'Extras').click();
    await button(p, 'Bindrune maker').click();
    assert.ok(await button(p, 'Download SVG').isDisabled(), 'nothing to download yet');
    await button(p, 'Add Ansuz').click();
    await button(p, 'Add Tiwaz').click();
    const canvas = p.getByRole('group', { name: /^Your bindrune/ });
    const drag = async (from, to, drop = true) => {
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      const spot = ([x, y]) => [box.x + x * box.width / 200, box.y + y * box.width / 200];
      await p.mouse.move(...spot(from)); await p.mouse.down(); await p.mouse.move(...spot(to), { steps: 8 });
      if (drop) await p.mouse.up();
    };
    const download = async (kind) => {
      const [file] = await Promise.all([p.waitForEvent('download'), button(p, `Download ${kind}`).click()]);
      return Buffer.concat(await (await file.createReadStream()).toArray());
    };
    const drawing = async () => { const s = String(await download('SVG')); const [, , w, h] = s.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number); return { w, h, d: s.match(/ d="([^"]+)"/)[1] }; };
    // Ansuz has its stave at 93 and Tiwaz at 150. Let go a little off, and they share one.
    await drag([150, 115], [96, 117], false);
    await shot(p, `bindrune-snap-${at}`);
    await p.mouse.up();
    const bound = await drawing();
    assert.ok(Math.abs(bound.h - 68) < 0.1, `the staves line up: ${bound.h}`);
    assert.ok(bound.w < 50, `and lie on each other: ${bound.w}`);
    await shot(p, `bindrune-${at}`);
    // Tiwaz's right arm, from (95, 72) to (111, 84).
    await button(p, 'Single strokes').click();
    await drag([108, 81.5], [160, 140]);
    await canvas.and(p.getByRole('group', { name: /3 pieces\. Part of Tiwaz is selected/ })).waitFor();
    assert.ok((await drawing()).h > 72);
    await shot(p, `bindrune-stroke-${at}`);
    await button(p, 'Put Tiwaz back together').click();
    await canvas.and(p.getByRole('group', { name: /2 pieces/ })).waitFor();
    await button(p, 'Undo').click();
    await button(p, 'Undo').click();
    assert.deepEqual(await drawing(), bound, 'undo goes all the way back');
    // The knob: a quarter turn, landing exactly on the stop.
    await button(p, 'Start over').click();
    const asked = p.getByRole('dialog', { name: 'Clear your bindrune?' });
    await asked.waitFor();
    if (at === 'phone') await shot(p, 'bindrune-start-over');
    await p.keyboard.press('Escape');
    await asked.waitFor({ state: 'detached' });
    await canvas.and(p.getByRole('group', { name: /2 pieces/ })).waitFor(); // only the question closed, not the toy
    await button(p, 'Start over').click();
    await asked.getByRole('button', { name: 'Cancel' }).click();
    assert.deepEqual(await drawing(), bound, 'cancelling keeps it');
    await button(p, 'Start over').click();
    await asked.getByRole('button', { name: 'Start over' }).click();
    await asked.waitFor({ state: 'detached' });
    await button(p, 'Whole runes').click();
    await button(p, 'Add Isa').click();
    const knob = 70 - 38 * 200 / (await canvas.boundingBox()).width;
    await drag([100, knob], [100 + (100 - knob), 99]);
    const flat = await drawing();
    assert.ok(Math.abs(flat.w - 68) < 0.1 && Math.abs(flat.h - 12) < 0.1, `lies flat: ${flat.w} by ${flat.h}`);
    await button(p, 'Turn right').click(); await button(p, 'Mirror').click(); await button(p, 'Turn right').click();
    const again = await drawing();
    assert.deepEqual([again.w, again.h], [flat.w, flat.h], 'mirroring reverses a turn');
    const png = await download('PNG');
    assert.equal(png.readUInt32BE(16), 2048);
    // Resize by a corner: the lines scale too, and the opposite corner stays. Then save, start over and open it again.
    const clear = async () => { await button(p, 'Start over').click(); await asked.getByRole('button', { name: 'Start over' }).click(); await asked.waitFor({ state: 'detached' }); };
    await clear();
    await button(p, 'Add Isa').click();
    const out = 2 + 12 * 200 / (await canvas.boundingBox()).width;
    await drag([100 + out, 130 + out], [100 + out, 160 + out], false);
    await shot(p, `bindrune-resize-${at}`);
    await p.mouse.up();
    const long = await drawing();
    assert.ok(Math.abs(long.w - 14) < 0.2 && Math.abs(long.h - 98) < 1, `half as big again: ${long.w} by ${long.h}`);
    await button(p, 'Make smaller').click(); await button(p, 'Make larger').click();
    await canvas.and(p.getByRole('group', { name: /at 150% of its size/ })).waitFor();
    await button(p, 'Add Ansuz').click();
    const design = await drawing();
    await p.getByLabel('Name', { exact: true }).fill('Wolf: test');
    const [saved] = await Promise.all([p.waitForEvent('download'), button(p, 'Save .rune').click()]);
    assert.equal(saved.suggestedFilename(), 'Wolf test.rune');
    const runeFile = { name: 'Wolf test.rune', mimeType: '', buffer: Buffer.concat(await (await saved.createReadStream()).toArray()) };
    await shot(p, `bindrune-save-${at}`);
    await clear();
    assert.equal(await p.getByLabel('Name', { exact: true }).inputValue(), '');
    const requests = [];
    const note = (r) => { if (r.method() !== 'GET') requests.push(r.url()); };
    p.on('request', note);
    await p.getByTestId('text-file').setInputFiles({ name: 'cat.rune', mimeType: '', buffer: runeFile.buffer.subarray(0, 100) });
    await p.getByRole('alert').getByText(/cat\.rune can.t be opened/).waitFor();
    await p.getByTestId('text-file').setInputFiles(runeFile);
    await canvas.and(p.getByRole('group', { name: /2 pieces/ })).waitFor();
    assert.equal(await p.getByRole('alert').count(), 0);
    assert.deepEqual(await drawing(), design, 'opens exactly as it was saved');
    assert.equal(await p.getByLabel('Name', { exact: true }).inputValue(), 'Wolf test');
    assert.deepEqual(requests, [], 'nothing is sent to the server');
    p.off('request', note);
    await button(p, 'Undo').click();
    await text(p, /Tap a rune to add it/).waitFor();
    await button(p, 'Add Isa').click();
    // From the keyboard, and still there after closing.
    await canvas.focus();
    await p.keyboard.press('ArrowLeft'); await p.keyboard.press('Escape');
    await button(p, 'Extras').click(); await button(p, 'Bindrune maker').click();
    await p.getByRole('group', { name: /1 piece\./ }).waitFor();
    await p.getByRole('group', { name: /^Your bindrune/ }).focus();
    await p.keyboard.press('Enter'); await p.keyboard.press('Delete');
    await text(p, /Tap a rune to add it/).waitFor();
    await p.context().close();
  }
});
await step('bots: an admin creates one with a picture and a token, and its posts are marked', async () => {
  const p = await enter('rowan', { width: 1200, height: 900 });
  await link(p, 'Settings').click();
  await button(p, 'Create a bot').click();
  await p.getByLabel('Handle', { exact: true }).fill('HavamalBot');
  await p.getByLabel('Display name').last().fill('Havamal Bot');
  await button(p, 'Create a bot').last().click();
  await text(p, /You.re responsible for it/).waitFor();
  await button(p, 'Add a picture').click();
  await p.getByTestId('photo-file').setInputFiles(process.env.PHOTO);
  await button(p, 'Use this picture').click();
  await button(p, 'Change picture').waitFor();
  await button(p, 'Create a token').click();
  await p.getByLabel(/What it.s for/).fill('Test bot');
  await p.getByRole('combobox', { name: 'Who it acts as' }).selectOption({ label: '@HavamalBot' });
  await p.getByRole('combobox', { name: 'What it can do' }).selectOption('write');
  await button(p, 'Create a token').last().click();
  const token = await p.locator('#new-token').textContent();
  await text(p, /@HavamalBot \u00b7 Read and write/).waitFor();
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [new URL('../../packs/norse/bots/havamal.ts', import.meta.url).pathname], { env: { SITE_URL: 'http://localhost:3000', BOT_TOKEN: token } });
  await p.locator('#new-token').evaluate((n) => { n.textContent = '(hidden)'; });
  await p.getByRole('heading', { name: 'Bots' }).scrollIntoViewIfNeeded();
  await shot(p, 'bots-settings');
  await link(p, 'Home').click();
  await tab(p, 'Firehose').click();
  const post = p.getByRole('article').filter({ hasText: /Havamal Stanza 1 \(Bellows\)/, visible: true });
  await post.getByText('Bot', { exact: true }).waitFor();
  await shot(p, 'bot-post');
  await post.getByRole('link', { name: 'Havamal Bot' }).click();
  await p.getByRole('heading', { name: 'Havamal Bot' }).waitFor();
  assert.equal(await button(p, 'Add friend').count(), 0);
});
await step('features: an admin turns HavamalBot on and off, and it is logged', async () => {
  const p = await enter('rowan', { width: 1200, height: 900 });
  await p.getByRole('link', { name: /^Moderation/ }).filter({ visible: true }).click();
  await tab(p, 'Features').click();
  const box = p.getByRole('checkbox', { name: 'HavamalBot' });
  await box.waitFor();
  assert.equal(await box.getAttribute('aria-checked'), 'false');
  await shot(p, 'features');
  for (const on of ['true', 'false']) { await box.click(); await p.locator(`[role=checkbox][aria-checked=${on}]`).waitFor(); }
  await tab(p, 'Log').click();
  await text(p, /turned off a feature/).first().waitFor();
});
await step('live: the bell and an open list notice things by themselves, a second device follows, and a ban lands at once', async () => {
  await call('livia', 'POST', '/signup', { handle: 'livia_test', displayName: 'Livia Test', confirmsMinimumAge: true, confirmsPrivacy: process.env.PRIVACY });
  const post = await call('livia', 'POST', '/posts', { body: 'Test post for live updates.', audience: 'everyone' });
  const [desk, phone] = [await enter('livia', { width: 1200, height: 800 }), await enter('livia')];
  const count = (p, n) => p.getByRole('link', { name: n ? new RegExp(`\\(${n}\\)$`) : 'Home', exact: true }).filter({ visible: true }).first().waitFor({ timeout: 3000 });
  await desk.getByRole('link', { name: 'Notifications', exact: true }).waitFor();
  await count(phone, 0);
  await call('wren', 'PUT', `/posts/${post.id}/reaction`, { reaction: 'like' });
  await Promise.all([count(desk, 1), count(phone, 1)]);
  await shot(desk, 'live-bell');
  await desk.getByRole('link', { name: 'Notifications (1)' }).click();
  await text(desk, '1 person reacted to your post').waitFor();
  await count(phone, 0); // read here, so it clears there
  await call('otto', 'POST', `/posts/${post.id}/comments`, { body: 'Test live comment.' });
  await text(desk, 'Otto Test commented on your post').waitFor({ timeout: 3000 });
  await desk.waitForTimeout(1500);
  assert.equal(await text(desk, /^New \u00b7/).count(), 2, 'both stay marked as new during this visit');
  await shot(desk, 'live-list');
  await link(desk, 'Home').click();
  await desk.getByRole('link', { name: 'Notifications', exact: true }).click();
  await desk.waitForTimeout(700);
  assert.equal(await text(desk, /^New \u00b7/).count(), 0, 'and not on the next');
  const { id } = await call('livia', 'GET', '/me');
  await call('rowan', 'PUT', `/mod/users/${id}/ban`, { reason: 'Test live ban' });
  for (const p of [desk, phone]) await text(p, 'Test live ban').waitFor({ timeout: 3000 });
});
await step('messages: write to a friend, live on both sides, delete for both, and report with what was around it', async () => {
  for (const [who, name] of [['signe', 'Signe Test'], ['torvald', 'Torvald Test']]) {
    await call(who, 'POST', '/signup', { handle: `${who}_test`, displayName: name, confirmsMinimumAge: true, confirmsPrivacy: process.env.PRIVACY });
  }
  const [s, v] = await Promise.all(['signe', 'torvald'].map(async (who) => (await call(who, 'GET', '/me')).id));
  const shot = async (p, name) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
  const desk = await enter('signe', { width: 1200, height: 800 });
  await link(desk, 'Messages').click();
  await text(desk, 'No messages yet').waitFor();
  await text(desk, /aren.t end-to-end encrypted/).waitFor();
  await call('signe', 'PUT', `/users/${v}/friend`);
  await call('torvald', 'PUT', `/users/${s}/friend`);
  const phone = await enter('torvald', { width: 390, height: 844 }, true);
  await button(desk, 'New message').click();
  await desk.getByRole('button', { name: /Torvald Test/ }).click();
  const box = desk.getByLabel('Write to Torvald Test').filter({ visible: true });
  await box.fill('Test: are you coming on Saturday?');
  await box.press('Enter');
  await text(desk, 'Test: are you coming on Saturday?').waitFor();
  assert.equal(await box.inputValue(), '');
  // It shows up on the phone by itself, and opening it clears the count.
  await phone.getByRole('link', { name: 'Home (1)' }).waitFor({ timeout: 3000 });
  await phone.getByRole('button', { name: 'Messages (1)' }).click();
  await phone.getByRole('link', { name: /Signe Test/ }).filter({ visible: true }).waitFor();
  await shot(phone, 'messages-phone');
  await phone.getByRole('link', { name: /Signe Test/ }).filter({ visible: true }).click();
  await text(phone, 'Test: are you coming on Saturday?').waitFor();
  await phone.getByRole('link', { name: 'Home', exact: true }).waitFor({ timeout: 3000 });
  const reply = phone.getByLabel('Write to Signe Test').filter({ visible: true });
  await reply.fill('Test: yes, see www.example.com/map');
  await button(phone, 'Send').click();
  await text(desk, 'www.example.com/map').waitFor({ timeout: 3000 });
  await desk.getByRole('link', { name: 'www.example.com/map' }).filter({ visible: true }).waitFor();
  assert.equal(await desk.getByRole('link', { name: 'Messages', exact: true }).count(), 1, 'an open conversation counts as read');
  for (let i = 1; i <= 30; i++) { await call(i % 2 ? 'signe' : 'torvald', 'POST', `/conversations/${i % 2 ? v : s}`, { body: `Test line ${i}` }); }
  await text(desk, 'Test line 30').waitFor({ timeout: 4000 });
  const inView = (p, value) => p.getByText(value, { exact: true }).evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  await desk.waitForTimeout(1500);
  assert.ok(await inView(desk, 'Test line 30'), 'it follows the newest');
  await shot(desk, 'conversation');
  await shot(phone, 'conversation-phone');
  await phone.reload();
  await text(phone, 'Test line 30').waitFor();
  await phone.waitForTimeout(500);
  assert.ok(await inView(phone, 'Test line 30'), 'opens at the end');
  const top = () => phone.getByText('Test line 12', { exact: true }).evaluate((e) => e.getBoundingClientRect().top);
  await phone.getByText('Test line 12', { exact: true }).scrollIntoViewIfNeeded();
  await button(phone, 'Load older messages').scrollIntoViewIfNeeded();
  await phone.waitForTimeout(200);
  const was = await top();
  await button(phone, 'Load older messages').click();
  await phone.getByText('Test: are you coming on Saturday?').waitFor();
  await phone.waitForTimeout(300);
  assert.ok(Math.abs(await top() - was) < 3, 'older ones come in above without moving the page');
  // Deleting takes it from both, even far up.
  const more = (p, value) => p.getByText(value, { exact: true }).locator('xpath=ancestor::*[.//*[@aria-label="More actions"]][1]').getByRole('button', { name: 'More actions' }).click();
  await more(desk, 'Test line 29');
  await button(desk, 'Delete').click();
  await button(desk, 'Delete').last().click();
  for (const p of [desk, phone]) await p.getByText('Test line 29', { exact: true }).waitFor({ state: 'detached', timeout: 4000 });
  // Report one. The moderator sees it among its neighbours, and nothing further away.
  await more(phone, 'Test line 21');
  await button(phone, 'Report').click();
  await text(phone, /up to five before and after/).waitFor();
  await phone.getByRole('radio').first().click();
  await button(phone, 'Send report').click();
  await text(phone, /Thank you/).waitFor();
  const report = (await call('rowan', 'GET', '/mod/reports')).items.find((r) => r.targetType === 'message');
  const mod = await enter('rowan', { width: 1000, height: 1000 });
  await mod.goto(`http://localhost:8081/moderate/report/${report.id}`);
  await text(mod, 'Test line 21').waitFor();
  for (const n of [16, 26]) await text(mod, `Test line ${n}`).waitFor();
  for (const n of [15, 27]) assert.equal(await text(mod, `Test line ${n}`).count(), 0);
  assert.equal(await mod.getByRole('button', { name: /^Remove/ }).count(), 0);
  await shot(mod, 'report-message');
  await button(mod, 'No action needed').click();
  // Ending the friendship closes the box on both sides and keeps what was said.
  await button(phone, 'Close').click();
  await call('torvald', 'DELETE', `/users/${s}/friend`);
  await desk.reload();
  await text(desk, /neither of you can send/).waitFor();
  await text(desk, 'Test line 30').waitFor();
  await call('torvald', 'PUT', `/users/${s}/block`);
  await desk.reload();
  await text(desk, 'Not available').waitFor();
});
for (const size of ['standard', 'largest']) await step(`no sideways scrolling on a small phone, on any screen, with ${size} text`, async () => {
  const p = await enter('wren', { width: 320, height: 640 });
  await p.evaluate((s) => localStorage.setItem('appearance', JSON.stringify({ size: s })), size);
  const me = await call('wren', 'GET', '/me');
  const post = (await call('wren', 'GET', '/feed')).items[0];
  const circle = (await call('wren', 'GET', '/groups?kind=circle&mine=1')).items[0];
  const report = (await call('rowan', 'GET', '/mod/reports')).items[0];
  const friend = (await call('wren', 'GET', '/conversations')).items[0];
  for (const path of ['/', '/search', '/groups', '/circles', '/you', '/settings', '/notifications', '/messages', `/messages/${friend.id}`, `/g/${circle.id}`, `/u/${post.author.id}`, `/post/${post.id}`, '/api']) {
    await p.goto(`http://localhost:8081${path}`);
    await p.waitForTimeout(700);
    const wide = await p.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('[role=tablist]')).length);
    assert.equal(wide, 0, path);
  }
  const staff = await enter('rowan', { width: 320, height: 640 });
  await staff.evaluate((s) => localStorage.setItem('appearance', JSON.stringify({ size: s })), size);
  for (const path of ['/settings', '/moderate', `/moderate/report/${report.id}`, `/moderate/person/${post.author.id}`]) {
    await staff.goto(`http://localhost:8081${path}`);
    await staff.waitForTimeout(700);
    assert.equal(await staff.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('[role=tablist]')).length), 0, path);
  }
});
await browser.close();
assert.deepEqual(problems, []);
console.log('All good');

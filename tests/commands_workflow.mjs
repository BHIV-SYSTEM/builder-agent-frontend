// WS3 Stage 1 commands in a real browser against the backend's browser fixture (real HTTP, migrated
// SQLite). The Niyantran integration is OFF in this suite, so /start shows a copy-only AIM preview and
// nothing is sent anywhere. The command registry, its availability reasons and the invocation answers
// come from the backend (app/agent/commands, Stage 1 contract 2.16, E6-E7). Accounts, projects and
// tasks are synthetic fixtures created here; the registered fixture user runs every step.
import assert from 'node:assert/strict';
import path from 'node:path';

const WS0 = 'needs the agent runtime (WS0)';
const RUN_CONTEXT = 'Open a coding run, or a task with a run of its current plan, to use /review.';
const REVIEW_OFF = "Model reviews are off on this server: the operator's review budget (REVIEW_MODEL_CALL_BUDGET) is 0.";

export async function runCommandsWorkflow({ page, api, click, waitText, textVisible, until, uiBase, token, evidenceDir, results }) {
  // Earlier workflows switch accounts; every step here runs as the registered fixture user.
  let views = 0;
  const open = async (route, ready) => {
    await page.evaluate((value) => sessionStorage.setItem('bhiv_auth_token', value), token);
    await page.goto(`${uiBase}/?commands=${++views}#${route}`);
    if (ready) await waitText(ready);
  };
  const paletteOpen = () => page.evaluate(() => !!document.querySelector('#command-palette[role="dialog"]'));
  const activeId = () => page.evaluate(() => document.activeElement?.id ?? '');
  const ctrlK = async () => {
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyK');
    await page.keyboard.up('Control');
  };
  // A registry button's state and the reason text it points to (aria-describedby).
  const commandButton = (label) =>
    page.evaluate((text) => {
      const button = [...document.querySelectorAll('button[data-command]')].find((b) => b.textContent.trim() === text);
      if (!button) return null;
      const reasonId = button.getAttribute('aria-describedby');
      return { disabled: button.disabled, reason: reasonId ? (document.getElementById(reasonId)?.textContent ?? '') : '' };
    }, label);
  const waitReason = (label, reason) =>
    until(async () => (await commandButton(label))?.reason.includes(reason), `${label}: ${reason}`, 20000);
  const field = (selector, value) =>
    page.evaluate(
      (target, next) => {
        const element = document.querySelector(target);
        if (!element) throw new Error('Missing field: ' + target);
        const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, next);
        element.dispatchEvent(new Event('input', { bubbles: true }));
      },
      selector,
      value,
    );

  // ------------------------------------------------------------------ the palette (AT-WS3-07)
  await open('/', 'What needs you');
  await page.waitForSelector('#topnav-commands');
  await click('Commands');
  await until(paletteOpen, 'palette opened by the Commands button');
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute('role')),
    'combobox',
    'the search field takes focus when the palette opens',
  );
  await page.keyboard.press('Escape');
  await until(async () => !(await paletteOpen()), 'palette closed by Escape');
  assert.equal(await activeId(), 'topnav-commands', 'focus returns to the Commands button');
  await page.focus('#topnav-commands');
  await ctrlK();
  await until(paletteOpen, 'palette opened by Ctrl+K');
  results.push('commands: Ctrl+K and the Commands button open the palette');
  await page.keyboard.press('Escape');
  await until(async () => !(await paletteOpen()), 'palette closed by Escape after Ctrl+K');
  assert.equal(await activeId(), 'topnav-commands', 'focus returns to where it was before Ctrl+K');
  results.push('commands: Escape closes the palette and returns focus');

  await ctrlK();
  await until(paletteOpen, 'palette open for filtering');
  await until(
    () => page.evaluate(() => document.querySelectorAll('#command-palette [role="option"]').length > 5),
    'the registry is listed',
  );
  await page.type('#command-palette input[role="combobox"]', 're');
  const filtered = await page.evaluate(() =>
    [...document.querySelectorAll('#command-palette [role="option"]')].map((option) => ({
      name: option.getAttribute('data-command'),
      disabled: option.getAttribute('aria-disabled') === 'true',
      text: option.textContent,
    })),
  );
  const review = filtered.find((option) => option.name === 'review');
  assert.ok(review, 'review is listed for "re"');
  assert.ok(filtered.every((option) => option.name.includes('re') || option.text.toLowerCase().includes('re')), 'the list filters');
  assert.equal(review.disabled, true);
  assert.ok(review.text.includes(`Unavailable: ${RUN_CONTEXT}`), 'the disabled entry carries its reason');
  // The highlighted option is announced (aria-activedescendant) with its reason.
  for (let index = 0; index < filtered.findIndex((option) => option.name === 'review') + 1; index += 1)
    await page.keyboard.press('ArrowDown');
  const announced = await page.evaluate(() => {
    const input = document.querySelector('#command-palette input[role="combobox"]');
    return document.getElementById(input.getAttribute('aria-activedescendant'))?.textContent ?? '';
  });
  assert.ok(announced.includes(RUN_CONTEXT), `the highlighted entry announces its reason (${announced})`);
  await field('#command-palette input[role="combobox"]', 'zzz-no-such-command');
  await until(() => textVisible('No command matches.'), 'empty filter');
  await page.screenshot({ path: path.join(evidenceDir, 'commands-palette.png') });
  results.push('commands: the list filters and disabled commands announce their reason');

  // A command typed with its prompt, as the help text shows it, is listed; Enter chooses it with the
  // prompt, and "Back to the list" puts focus back in the search field (never on the page itself).
  await field('#command-palette input[role="combobox"]', '/start focus on parsing');
  await until(
    () => page.evaluate(() => document.querySelector('#command-palette [role="option"]')?.getAttribute('data-command') === 'start'),
    '/start listed for a typed prompt',
  );
  await page.focus('#command-palette input[role="combobox"]');
  await page.keyboard.press('Enter');
  await waitText('Run /start');
  assert.equal(await page.$eval('#command-palette input[id$="-prompt"]', (input) => input.value), 'focus on parsing');
  await click('Back to the list');
  await until(
    async () => (await page.evaluate(() => document.activeElement?.getAttribute('role'))) === 'combobox',
    'focus back in the search field after Back to the list',
  );
  await page.keyboard.press('Escape');
  await until(async () => !(await paletteOpen()), 'palette closed after the prompt check');
  results.push('commands: "/start focus on parsing" chooses /start with its prompt; Back to the list returns focus to the search');

  // ------------------------------------------------------------------ the Workspace box (AT-WS3-08)
  const project = await api('/projects', { method: 'POST', body: JSON.stringify({ name: 'Commands workflow fixture' }) });
  await page.evaluate((id) => sessionStorage.setItem('bhiv_active_project_id', id), project.id);
  const sent = [];
  const record = (request) => {
    if (request.method() === 'POST') sent.push({ url: request.url(), body: request.postData() ?? '' });
  };
  page.on('request', record);
  await open('/workspace');
  await page.waitForSelector('textarea[aria-label="Build instruction"]');
  await until(
    async () => (await page.$eval('select[aria-label="Active project"]', (s) => s.value).catch(() => '')) === project.id,
    'command fixture project selected',
  );
  const submit = async (instruction) => {
    await field('textarea[aria-label="Build instruction"]', instruction);
    await click('Submit');
  };
  const promptPosts = () => sent.filter((item) => item.url.endsWith(`/projects/${project.id}/prompts`));
  const invokes = () => sent.filter((item) => item.url.endsWith('/agent/commands/invoke'));
  // The registry has answered for this project (the toolbar modes show their reason), so unknown
  // names are refused in the browser before anything is sent.
  await waitReason('UI/UX mode', 'needs WS5');
  await waitReason('Backend mode', 'needs WS5');
  await submit('/review focus on parsing');
  await until(
    () => page.evaluate((reason) => document.querySelector('[data-testid="workspace-command-result"]')?.textContent.includes(reason), RUN_CONTEXT),
    'workspace shows the run-context reason',
  );
  assert.equal(promptPosts().length, 0, '/review sent no prompt to the model');
  assert.equal(invokes().length, 1);
  assert.deepEqual(JSON.parse(invokes()[0].body), { command: 'review', prompt: 'focus on parsing', context: { kind: 'project', id: project.id } });
  assert.equal(
    await page.$eval('textarea[aria-label="Build instruction"]', (input) => input.value),
    '/review focus on parsing',
    'a refused command keeps its text',
  );
  await submit('/nosuch thing');
  await waitText('Unknown command. Start with a space to send this as text.');
  assert.equal(invokes().length, 1, 'an unknown command is refused in the browser and never sent');
  assert.equal(promptPosts().length, 0);
  results.push('commands: /review in the Workspace sends no prompt and shows that it needs a coding run');
  await submit('scaffold a bounded service');
  await waitText('AI Proposed Code Changes');
  assert.equal(promptPosts().length, 1, 'plain text posts to the model as before');
  assert.equal(JSON.parse(promptPosts()[0].body).text, 'scaffold a bounded service');
  assert.equal(invokes().length, 1);
  page.off('request', record);
  results.push('commands: plain Workspace text still posts as before');

  // ------------------------------------------------------------------ the task bar (AT-WS3-09)
  const task = await api('/tasks', {
    method: 'POST',
    body: JSON.stringify({ title: 'Commands bar fixture', description: 'Synthetic task for the command bar.', owner: 'Fixture builder', module_ids: ['builder-workflow'] }),
  });
  await open(`/tasks/${task.id}`, 'Commands for this task');
  await until(async () => (await commandButton('Start today'))?.disabled === false, 'Start today enabled');
  assert.equal((await commandButton('Stop for today')).disabled, false);
  for (const label of ['Pause', 'Resume']) {
    await waitReason(label, WS0);
    assert.equal((await commandButton(label)).disabled, true, `${label} is disabled`);
  }
  for (const label of ['Review', 'Security', 'Audit']) {
    await waitReason(label, REVIEW_OFF);
    assert.equal((await commandButton(label)).disabled, true, `${label} is disabled`);
  }
  await waitText('Does not start or end your Niyantran attendance day');
  await page.screenshot({ path: path.join(evidenceDir, 'commands-task-bar.png') });
  results.push('commands: task bar shows Start today and Stop for today with the attendance note; later buttons disabled with reasons');

  // Start today with Niyantran off: Builder records the day and offers the line for copying only.
  await click('Start today');
  await waitText('Preview your Niyantran aim');
  await waitText('This does not start or end your Niyantran attendance day.');
  await waitText('The Niyantran integration is off on this server, so copy the lines into your aim yourself.');
  assert.equal(await textVisible('Confirm and post to Niyantran'), false, 'nothing can be posted while Niyantran is off');
  await page.keyboard.press('Escape');
  await until(() => page.evaluate(() => !document.querySelector('#aim-preview-dialog')), 'AIM preview closed');
  await click('Stop for today');
  await until(() => page.evaluate(() => location.hash.startsWith('#/today')), 'Stop for today opens Today');
  await waitText('End of day');
  await waitText('This does not start or end your Niyantran attendance day.');
  results.push('commands: Start today records the day (copy-only AIM while Niyantran is off) and Stop for today opens Today');

  // ------------------------------------------------------------------ later workstreams' buttons (AT-WS3-22)
  // Stage 2 part 1b: /docx, /pdf, /ocr and /html are browser commands with no registry button; the
  // Exports sheet's Brief as PDF and the Editor's document actions replace the old disabled buttons.
  const documentButtons = () =>
    page.evaluate(() => document.querySelectorAll('button[data-command="docx"],button[data-command="pdf"],button[data-command="ocr"],button[data-command="html"]').length);
  await open(`/tasks/${task.id}`, 'Commands for this task');
  await waitText('Brief as PDF');
  assert.equal(await documentButtons(), 0, 'no registry document buttons on the task page');
  await open('/editor', 'Export as PDF');
  await waitText('Import document');
  assert.equal(await documentButtons(), 0, 'no registry document buttons in the Editor');
  await open('/coding', 'Coding Runtime');
  for (const label of ['UI/UX mode', 'Backend mode']) {
    await waitReason(label, 'needs WS5');
    assert.equal((await commandButton(label)).disabled, true);
  }
  results.push('commands: UI/UX and Backend mode buttons disabled with needs WS5; the document commands have no registry buttons (Brief as PDF and the Editor document actions replace them)');
}

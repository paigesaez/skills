#!/usr/bin/env node
/* One participant, one screen size, one browser. The page gets real pointer, touch and key events, and the
 * participant is told only what is on screen. Nothing here sets a value or calls element.click(), so a control
 * that is covered, off screen or dead fails here the way it fails for a person.
 *
 *   session.mjs start --plan plan.json --who first-timer --frame phone --out runs/first-timer-phone
 *   session.mjs --out DIR goal keep-it        begin a goal from the plan
 *   session.mjs --out DIR look                what is on screen now, and a screenshot
 *   session.mjs --out DIR tap 4 | tap "Save"  press a control from the last look
 *   session.mjs --out DIR type 2 "Tuesday"    press a field, replace what is in it
 *   session.mjs --out DIR drag 5 right 60     press a handle or slider and pull it: left, right, up or down, in pixels
 *   session.mjs --out DIR scroll down [N]     the page, or the panel that control N is in
 *   session.mjs --out DIR key Enter | back | accept | dismiss
 *   session.mjs --out DIR note "I expected this to say saved"
 *   session.mjs --out DIR done | stuck "why"  end the goal; done is checked against the plan's proof
 *   session.mjs --out DIR end                 close the browser
 *
 * start also takes --inject FILE.js, to plant a fault, and --allow-host HOST, needed for any site that is not local. */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRAMES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
};
const argv = process.argv.slice(2), opts = {}, words = [];
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) opts[argv[i].slice(2)] = argv[++i]; else words.push(argv[i]);
const die = (m) => { console.error(m); process.exit(1); };
if (!opts.out) die('--out DIR is needed: the folder that holds this participant\'s run');
const OUT = resolve(opts.out), STATE = join(OUT, 'session.json'), LOG = join(OUT, 'log.jsonl');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---- in the page: what a person could see and reach. It only reads. ---- */
function eyes() {
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const ALL = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [contenteditable=true], [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=switch], [role=radio], [role=slider], [role=combobox]';
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) return false;
    for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const c = getComputedStyle(n); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity < 0.05) return false; }
    return true;
  };
  const inside = (x, y) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
  const kind = (e) => e.getAttribute('role') || (e.tagName === 'A' ? 'link' : e.tagName === 'INPUT' ? ({ checkbox: 'checkbox', radio: 'radio', range: 'slider', submit: 'button', button: 'button' }[e.type] || 'field') : e.tagName === 'SELECT' ? 'menu' : e.tagName === 'TEXTAREA' || e.isContentEditable ? 'field' : 'button');
  function name(e) {
    const label = e.labels && e.labels[0] && seen(e.labels[0]) ? clean(e.labels[0].textContent) : '';
    const shown = label || (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) ? (/^(submit|button)$/.test(e.type) ? e.value : '') : clean(e.innerText));
    const by = clean((e.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => (id && document.getElementById(id) || {}).textContent || '').join(' '));
    // A slider or switch is often labelled by words beside it that the page ties to it only by the hidden name.
    const said = clean(e.getAttribute('aria-label')) || by || (kind(e) === 'slider' && e.closest('[aria-label]') ? clean(e.closest('[aria-label]').getAttribute('aria-label')) : '');
    if (!shown && said) for (let n = e.parentElement, d = 0; n && d < 6; n = n.parentElement, d++) if (clean(n.innerText).toLowerCase().includes(said.toLowerCase())) return { name: said.slice(0, 80), hidden: false };
    // Words only a screen reader gets are marked: a sighted participant cannot read them.
    return /[\p{L}\p{N}]/u.test(shown) ? { name: shown.slice(0, 80), hidden: false } : { name: (clean(e.getAttribute('aria-label')) || by || clean(e.placeholder) || clean(e.title) || shown).slice(0, 80), hidden: !(clean(e.placeholder) && !e.value) };
  }
  /** Passwords, card details and one-time codes: never printed and never written to the log. */
  const secret = (e) => e.type === 'password' || /password|one-time-code|cc-/.test(e.getAttribute('autocomplete') || '');
  const value = (e) => secret(e) ? (e.value ? '(filled)' : '') : e.type === 'checkbox' || e.type === 'radio' ? (e.checked ? 'on' : 'off') : e.tagName === 'SELECT' ? clean((e.selectedOptions[0] || {}).textContent) : 'value' in e && e.tagName !== 'BUTTON' ? String(e.value).slice(0, 80) : (e.getAttribute('aria-checked') || e.getAttribute('aria-selected') || e.getAttribute('aria-pressed') || '');
  function over(e, x, y) {
    const h = document.elementFromPoint(x, y);
    if (!h || h === e || e.contains(h) || h.contains(e) || (h.closest('label') && h.closest('label').control === e)) return '';
    const c = h.closest(ALL) || h;
    return (clean(c.innerText) || 'something with no words on it').slice(0, 60);
  }
  /** Nothing of it shows: something lies over the middle and all four corners. A person does not know it is there. */
  const buried = (e, r) => [[.5, .5], [.1, .15], [.9, .15], [.1, .85], [.9, .85]].every(([a, b]) => over(e, r.left + r.width * a, r.top + r.height * b));
  let found = [];
  function look() {
    found = [];
    const controls = [], under = [];
    for (const e of document.querySelectorAll(ALL)) {
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (!seen(e) || !inside(x, y)) continue;
      let clipped = false;      // scrolled out of its own panel: not on screen
      for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(n).overflow)) { const q = n.getBoundingClientRect(); if (x < q.left || x > q.right || y < q.top || y > q.bottom) { clipped = true; break; } }
      if (clipped) continue;
      const nm = name(e);
      if (buried(e, r)) { under.push({ name: nm.name, by: over(e, x, y) }); continue; }
      found.push(e);
      controls.push({ kind: kind(e), name: nm.name, wordless: nm.hidden, value: value(e), secret: secret(e), off: !!e.disabled || e.getAttribute('aria-disabled') === 'true', covered: over(e, x, y), x: Math.round(x), y: Math.round(y), w: Math.round(r.width), h: Math.round(r.height) });
    }
    const text = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const t = clean(n.nodeValue), p = n.parentElement;
      if (!t || /^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(p.tagName) || !seen(p)) continue;
      const g = document.createRange(); g.selectNodeContents(n);
      const r = g.getBoundingClientRect(), x = r.left + Math.min(r.width / 2, 40), y = r.top + Math.min(r.height / 2, 10);
      if (!inside(x, y)) continue;
      const h = document.elementFromPoint(x, y);
      if (h && !(p.contains(h) || h.contains(p))) continue;      // something lies over it
      text.push(t);
    }
    const s = document.scrollingElement;
    // Embedded frames and closed-off components are drawn on screen but cannot be read from here: say so, or they look like something missing.
    const blind = [...document.querySelectorAll('*')].filter((n) => (/^I?FRAME$/.test(n.tagName) || (n.shadowRoot && n.shadowRoot.querySelector(ALL))) && seen(n) && inside(n.getBoundingClientRect().left + 5, n.getBoundingClientRect().top + 5)).length;
    const panel = [...document.querySelectorAll('body *')].some((n) => n.scrollHeight > n.clientHeight + 8 && n.clientHeight > 80 && /(auto|scroll)/.test(getComputedStyle(n).overflowY) && seen(n) && n.scrollTop + n.clientHeight < n.scrollHeight - 8);
    return { url: location.href, title: document.title, controls, under, text, blind, above: s.scrollTop > 4, below: s.scrollTop + innerHeight < s.scrollHeight - 4, panel };
  }
  function point(i) {
    const e = found[i];
    if (!e || !e.isConnected) return null;
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    return { x, y, visible: seen(e) && inside(x, y), covered: over(e, x, y), menu: e.tagName === 'SELECT' };
  }
  window.__eyes = { look, point };
}

/* ---- the command line: one request to the running session ---- */
if (words[0] === 'start') {
  const plan = JSON.parse(readFileSync(opts.plan || die('start needs --plan'), 'utf8'));
  const who = plan.participants.find((p) => p.id === opts.who) || die(`no participant "${opts.who}" in the plan`);
  if (!FRAMES[opts.frame]) die('--frame is desktop or phone');
  const url = new URL(opts.url || plan.url);
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname) && !/\.(localhost|test)$/.test(url.hostname) && opts['allow-host'] !== url.hostname) die(`${url.hostname} is not local. Test only a site you may test, then add --allow-host ${url.hostname}`);
  if (existsSync(LOG)) die(`${OUT} already holds a run. Use a new folder: a run is evidence and is not written over.`);
  mkdirSync(OUT, { recursive: true });
  const err = openSync(join(OUT, 'browser.log'), 'a');
  spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve', '--out', OUT, '--frame', opts.frame, '--who', who.id, '--plan', resolve(opts.plan), '--url', url.href, ...(opts.inject ? ['--inject', resolve(opts.inject)] : [])], { detached: true, stdio: ['ignore', err, err] }).unref();
  for (let i = 0; i < 150 && !existsSync(STATE); i++) await sleep(200);
  if (!existsSync(STATE)) die('the browser did not start:\n' + readFileSync(join(OUT, 'browser.log'), 'utf8'));
  console.log(`You are ${who.id}, on a ${opts.frame}. ${who.brief}\nGoals: ${(who.goals || plan.goals.map((g) => g.id)).join(', ')}`);
} else if (words[0] !== 'serve') {
  if (!existsSync(STATE)) die('no session is running in ' + OUT);
  const { port, token } = JSON.parse(readFileSync(STATE, 'utf8'));
  const r = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', headers: { 'x-token': token }, body: JSON.stringify(words) }).catch(() => die('the session has ended'));
  const said = await r.text();
  if (r.ok) console.log(said); else die(said);
} else await serve();

/* ---- the session itself ---- */
async function serve() {
  let pw;
  for (const from of [join(process.cwd(), 'x.js'), import.meta.url]) try { pw = createRequire(from)('playwright'); break; } catch { /* look in the next place */ }
  if (!pw) die('Playwright is missing. Run: npm install playwright && npx playwright install chromium');
  const plan = JSON.parse(readFileSync(opts.plan, 'utf8'));
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const context = await browser.newContext({ ...FRAMES[opts.frame], acceptDownloads: true });
  await context.addInitScript(eyes);
  if (opts.inject) await context.addInitScript({ path: opts.inject });
  let page, dialog = null, last = null, goal = null, step = 0, events = [], onDialog = () => {};
  const adopt = (p) => {
    page = p;
    p.on('dialog', (d) => { dialog = d; onDialog(); });
    p.on('download', (d) => events.push(`a file arrived: ${d.suggestedFilename()}`));
    p.on('pageerror', (e) => events.push(`page error: ${String(e).slice(0, 160)}`));
    p.on('close', () => { const rest = context.pages(); if (rest.length) page = rest.at(-1); });
  };
  context.on('page', adopt);
  await context.newPage();
  await page.goto(opts.url, { waitUntil: 'load' });
  /** What a sighted participant can call it. The hidden name of an icon goes to the log only: hearing it would give the answer away. */
  const called = (c) => c.wordless || !c.name ? `with no words on it, at ${c.x}, ${c.y}` : `"${c.name}"`;
  const touch = !!FRAMES[opts.frame].hasTouch;
  const write = (o) => { appendFileSync(LOG, JSON.stringify({ step: ++step, goal: goal && goal.id, ...o }) + '\n'); return step; };
  write({ act: 'start', who: opts.who, frame: opts.frame, url: opts.url, fault: opts.inject || null });
  const see = () => page.evaluate(() => window.__eyes.look());
  const print = (s) => JSON.stringify([s.url, s.text, s.controls.map((c) => [c.name, c.value, c.off])]);
  const photo = () => page.screenshot().catch(() => Buffer.from(''));
  /** Do something, wait for the page to go quiet, and say whether anything a person could read has changed. */
  async function act(what, fn, extra, shown) {
    const before = print(await see()), picture = await photo(); events = [];
    // An alert stops the page until it is answered, so the press is not waited for once one opens.
    await Promise.race([(async () => { await fn(); await sleep(250); for (let was = '', n = 0; n < 12 && !dialog; n++) { const now = print(await see().catch(() => ({ text: [], controls: [] }))); if (now === was) break; was = now; await sleep(200); } })(), new Promise((r) => { onDialog = r; })]);
    const changed = !!dialog || events.some((e) => e.startsWith('a file')) || print(await see()) !== before;
    const redrawn = !dialog && !(await photo()).equals(picture);
    last = null;
    const n = write({ act: what, ...extra, changed, redrawn, events });
    return [`step ${n}: ${what}${shown ? ' ' + shown : ''}`, extra && extra.covered ? `The press landed on "${extra.covered}", which is lying over it.` : '', changed ? '' : redrawn ? 'No words or values changed, but the picture did. Look at it.' : 'Nothing on screen changed.', ...events, dialog ? `A ${dialog.type()} opened: "${dialog.message()}" (accept or dismiss)` : ''].filter(Boolean).join('\n');
  }
  async function target(ref) {
    if (!last) throw new Error('look first: the screen may have changed');
    let i = /^\d+$/.test(ref) ? +ref - 1 : last.controls.findIndex((c) => c.name === ref && !c.wordless);
    if (!last.controls[i]) throw new Error(`"${ref}" is not on screen`);
    const c = last.controls[i], at = await page.evaluate((k) => window.__eyes.point(k), i);
    if (!at || !at.visible) throw new Error(`The ${c.kind} ${called(c)} has gone from the screen. Look again.`);
    return { c, at, shown: called(c), extra: { target: c.name || c.kind, covered: at.covered || undefined, off: c.off || undefined } };
  }
  const press = (at) => touch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y);
  const DO = {
    async look() {
      if (dialog) return `A ${dialog.type()} is open: "${dialog.message()}" (accept or dismiss)`;
      last = await see();
      const n = write({ act: 'look', url: last.url, shot: `step-${step + 1}.png`, buried: last.under, blind: last.blind, small: touch ? last.controls.filter((c) => c.w < 24 || c.h < 24).map((c) => c.name) : [], wordless: last.controls.filter((c) => c.wordless).map((c) => c.name || c.kind) });
      await page.screenshot({ path: join(OUT, `step-${n}.png`) });
      return [`step ${n}: ${last.title} (${join(OUT, `step-${n}.png`)})`, 'READS: ' + last.text.join(' | '), 'CONTROLS:', ...last.controls.map((c, i) => `${i + 1}. ${c.kind} ${called(c)}${c.value ? ` = ${c.value}` : ''}${c.off ? ' (greyed out)' : ''}${c.covered ? ` (under "${c.covered}")` : ''}`), last.above ? 'There is more above.' : '', last.below ? 'There is more below.' : '', last.blind ? `${last.blind} part(s) of this screen cannot be read here (an embedded frame or component). Check the screenshot, and do not report what is in them as missing.` : '', last.panel ? 'A panel on this screen scrolls further down.' : ''].filter(Boolean).join('\n');
    },
    async tap(ref) { const t = await target(ref); return act('tap', () => press(t.at), t.extra, t.shown); },
    async type(ref, text) {
      const t = await target(ref);
      return act('type', async () => {
        await press(t.at);
        if (t.at.menu) { await page.keyboard.type(text, { delay: 20 }); await page.keyboard.press('Enter'); return; }
        await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type(text, { delay: 20 });
      }, { ...t.extra, text: t.c.secret || /pass(word|code)|\bpin\b|secret|token|api key|card number|cvc|cvv|security code/i.test(t.c.name) ? '(hidden)' : text }, t.shown);
    },
    async drag(ref, way, far) {
      const t = await target(ref), n = Number(far), [dx, dy] = { left: [-n, 0], right: [n, 0], up: [0, -n], down: [0, n] }[way] || [];
      if (!n || dx === undefined) throw new Error('drag N left|right|up|down PIXELS');
      const { x, y } = t.at, pt = (k) => [x + dx * k / 10, y + dy * k / 10];
      return act('drag', async () => {
        if (!touch) { await page.mouse.move(x, y); await page.mouse.down(); for (let k = 1; k <= 10; k++) { await page.mouse.move(...pt(k)); await sleep(16); } return page.mouse.up(); }
        const cdp = await context.newCDPSession(page), finger = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
        await finger('touchStart', [x, y]); for (let k = 1; k <= 10; k++) { await finger('touchMove', pt(k)); await sleep(16); } await finger('touchEnd'); await cdp.detach();
      }, { ...t.extra, text: `${way} ${n}` }, t.shown);
    },
    key: (k) => act('key', () => page.keyboard.press(k), { target: k }, k),
    scroll: async (d, ref) => { const v = FRAMES[opts.frame].viewport, from = ref ? (await target(ref)).at : { x: v.width / 2, y: v.height / 2 }; return act('scroll', async () => { await page.mouse.move(from.x, from.y); await page.mouse.wheel(0, (d === 'up' ? -1 : 1) * v.height * (ref ? 0.4 : 0.7)); }, { target: d || 'down' }, d || 'down'); },
    back: () => act('back', () => page.goBack()),
    async accept() { return DO.answer(true); },
    async dismiss() { return DO.answer(false); },
    async answer(yes) { if (!dialog) throw new Error('nothing is asking'); const d = dialog; dialog = null; await (yes ? d.accept() : d.dismiss()); await sleep(300); last = null; return `step ${write({ act: yes ? 'accept' : 'dismiss', target: d.message(), changed: true })}: answered`; },
    async goal(id) { const g = plan.goals.find((q) => q.id === id); if (!g) throw new Error(`no goal "${id}" in the plan`); if (goal) throw new Error(`finish "${goal.id}" first: done or stuck`); goal = g; write({ act: 'goal' }); return `Your goal: ${g.ask}`; },
    async note(text) { return `step ${write({ act: 'note', text })}: noted`; },
    async done() {
      if (!goal) throw new Error('no goal has been started');
      const s = await see(), all = [...s.text, ...s.controls.map((c) => c.value)].join(' ').toLowerCase();
      const missing = (goal.proof || []).filter((w) => !all.includes(w.toLowerCase()));
      const n = write({ act: 'done', finished: !missing.length && !!(goal.proof || []).length, missing, shot: `step-${step + 1}.png` });
      await page.screenshot({ path: join(OUT, `step-${n}.png`) }); goal = null;
      return missing.length ? `step ${n}: NOT finished. The participant believes it is done, but the screen does not show the proof.` : `step ${n}: finished, and the screen shows it.`;
    },
    async stuck(why) { if (!goal) throw new Error('no goal has been started'); const n = write({ act: 'stuck', text: why, finished: false }); goal = null; return `step ${n}: stopped`; },
    async end() { if (goal) await DO.stuck('the session ended'); write({ act: 'end' }); setTimeout(async () => { await browser.close(); process.exit(0); }, 50); return 'closed'; },
  };
  const PUBLIC = Object.keys(DO).filter((k) => k !== 'answer');
  const token = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  let queue = Promise.resolve();
  const server = createServer((req, res) => {
    if (req.headers['x-token'] !== token) return res.writeHead(403).end();
    let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => { queue = queue.then(async () => {
      const [cmd, ...rest] = JSON.parse(body || '[]');
      try {
        if (!PUBLIC.includes(cmd)) throw new Error('commands: ' + PUBLIC.join(', '));
        if (dialog && !['look', 'accept', 'dismiss', 'note', 'end'].includes(cmd)) throw new Error('an alert is open: accept or dismiss it first');
        res.end(await DO[cmd](...rest));
      } catch (e) { res.writeHead(400).end(e.message.split('\n')[0]); }
    }); });
  });
  server.listen(0, '127.0.0.1', () => writeFileSync(STATE, JSON.stringify({ port: server.address().port, token }), { mode: 0o600 }));
  setTimeout(async () => { await browser.close(); process.exit(0); }, 60 * 60 * 1000).unref();      // never left running
}

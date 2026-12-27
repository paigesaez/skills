#!/usr/bin/env node
/* Turns runs and findings into a report, and refuses a finding with no evidence behind it.
 *   report.mjs --plan plan.json --runs runs --findings findings.json --out report.md */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, dirname, resolve } from 'node:path';
const a = process.argv.slice(2), o = {}; for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1];
for (const k of ['plan', 'runs', 'findings', 'out']) if (!o[k]) { console.error(`--${k} is needed`); process.exit(1); }
const read = (f) => JSON.parse(readFileSync(f, 'utf8')), plan = read(o.plan), findings = read(o.findings), runs = {}, wrong = [];
for (const d of readdirSync(o.runs).sort()) { const f = join(o.runs, d, 'log.jsonl'); if (existsSync(f)) runs[d] = readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); }
const PRESS = ['tap', 'type', 'drag', 'key', 'back'], SEVERITY = ['blocks', 'slows', 'polish'];
for (const [i, f] of findings.entries()) {
  const at = `finding ${i + 1} ("${f.title || 'untitled'}")`;
  for (const k of ['title', 'severity', 'what', 'why', 'fix']) if (!f[k]) wrong.push(`${at} has no ${k}`);
  if (!SEVERITY.includes(f.severity)) wrong.push(`${at}: severity is one of ${SEVERITY.join(', ')}`);
  if (!(f.evidence || []).length) wrong.push(`${at} points at no step`);
  for (const e of f.evidence || []) { const [r, n] = e.split('#'); if (!runs[r] || !runs[r].some((s) => s.step === +n)) wrong.push(`${at}: there is no step ${e}`); }
}
if (wrong.length) { console.error('Not written:\n' + wrong.map((w) => '  - ' + w).join('\n')); process.exit(1); }
const cell = (t) => String(t).replace(/\|/g, '\\|').replace(/\n/g, ' '), rows = [], tried = new Set();
for (const [name, log] of Object.entries(runs)) {
  const s = log[0]; if (s.fault) continue;      // a planted-fault run checks the test, not the product
  for (const g of plan.goals) {
    const mine = log.filter((l) => l.goal === g.id), end = mine.find((l) => 'finished' in l); if (!mine.length) continue;
    tried.add(`${s.who}|${g.id}|${s.frame}`);
    const presses = mine.filter((l) => PRESS.includes(l.act)), dead = presses.filter((l) => l.changed === false && !l.redrawn).length;
    rows.push(`| ${s.who} | ${s.frame} | ${cell(g.ask)} | ${!end ? 'not ended' : end.finished ? 'finished' : end.act === 'done' ? '**believed done, was not**' : '**stuck**'} | ${presses.length}${g.fewest ? ` / ${g.fewest}` : ''} | ${dead} | ${name} |`);
  }
}
const gaps = [];
for (const p of plan.participants) for (const g of p.goals || plan.goals.map((q) => q.id)) for (const f of p.frames || ['desktop', 'phone']) if (!tried.has(`${p.id}|${g}|${f}`)) gaps.push(`${p.id}, ${g}, ${f}`);
const planted = Object.entries(runs).filter(([, l]) => l[0].fault).map(([n, l]) => `- ${n}: ${l.some((s) => s.finished === false) ? 'caught' : '**not caught: the goal passes on a broken app**'}`);
const shot = (e) => { const [r, n] = e.split('#'), s = runs[r].filter((l) => l.shot && l.step <= +n).pop(); return s ? `[${e}](${relative(dirname(resolve(o.out)), resolve(o.runs, r, s.shot)).replace(/ /g, '%20')})` : e; };
const md = [`# Synthetic user test: ${plan.name}`, '', 'Simulated participants, not people. This finds places where the interface fails; it says nothing about whether anyone wants the product, how often a problem happens, or how it feels to use. Confirm what matters with real users.', '',
  '## Goals', '', '| Participant | Screen | Goal | Result | Presses / fewest | Dead presses | Run |', '|---|---|---|---|---|---|---|', ...rows, '', '## Findings', '',
  ...(findings.length ? SEVERITY.flatMap((v) => findings.filter((f) => f.severity === v)).flatMap((f, i) => [`### ${i + 1}. ${f.title}`, '', `**${f.severity}** · evidence: ${f.evidence.map(shot).join(', ')}`, '', f.what, '', `**Why it matters:** ${f.why}`, '', `**Fix:** ${f.fix}`, '']) : ['None found.', '']),
  '## Not covered', '', ...(gaps.length ? gaps.map((g) => '- ' + g) : ['- Every planned combination was run.']), ...(plan.not_tested || []).map((g) => '- ' + g), '',
  '## Would this test notice a broken app?', '', ...(planted.length ? planted : ['- Not checked. No run was made with a planted fault.']), ''];
writeFileSync(o.out, md.join('\n'));
console.log(`${o.out}: ${rows.length} goal runs, ${findings.length} findings, ${gaps.length} planned combinations not run`);

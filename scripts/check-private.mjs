#!/usr/bin/env node
// Blocks personal or health data from being committed.
//
// Checks every tracked file (or only staged files with --staged) for:
//   - Google Sheets / Drive links and bare spreadsheet-style IDs
//   - email addresses
//   - any term listed in an untracked `.private-terms` file (one per line),
//     or in the PRIVATE_TERMS environment variable (newline or comma separated).
//     Put your name, domain, sheet IDs, etc. there. That list never enters git;
//     in CI it comes from a repository secret.
//
// Exit code 1 with a list of hits if anything is found.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const staged = process.argv.includes('--staged');

const ALLOWED_EMAILS = [/noreply@/i, /@example\.(com|org)$/i, /^git@github\.com$/i];
const SKIP_FILES = [/^package-lock\.json$/, /\.(png|jpg|jpeg|gif|webp|ico|woff2?)$/i];

const rules = [
  { name: 'Google Sheets/Drive link', re: /docs\.google\.com\/(spreadsheets|document)\/d\/[A-Za-z0-9_-]{20,}|drive\.google\.com\/[^\s'"]*[A-Za-z0-9_-]{25,}/g },
  { name: 'Spreadsheet-style ID', re: /(?<![A-Za-z0-9_-])1[A-Za-z0-9_-]{42,43}(?![A-Za-z0-9_-])/g },
  { name: 'Email address', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, allow: (m) => ALLOWED_EMAILS.some((a) => a.test(m)) },
];

function loadTerms() {
  const terms = [];
  if (existsSync('.private-terms')) terms.push(...readFileSync('.private-terms', 'utf8').split(/\r?\n/));
  if (process.env.PRIVATE_TERMS) terms.push(...process.env.PRIVATE_TERMS.split(/[\n,]/));
  return terms.map((t) => t.trim()).filter((t) => t && !t.startsWith('#') && t.length >= 3);
}

function files() {
  const args = staged ? ['diff', '--cached', '--name-only', '--diff-filter=ACMR'] : ['ls-files'];
  return execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
}

function content(file) {
  if (staged) return execFileSync('git', ['show', `:${file}`], { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
  return readFileSync(file, 'utf8');
}

const terms = loadTerms();
const hits = [];
for (const file of files()) {
  if (SKIP_FILES.some((r) => r.test(file)) || file === '.private-terms') continue;
  let text;
  try { text = content(file); } catch { continue; }
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    for (const rule of rules) {
      for (const m of line.matchAll(rule.re)) {
        if (rule.allow?.(m[0])) continue;
        hits.push(`${file}:${i + 1}  ${rule.name}`);
      }
    }
    const lower = line.toLowerCase();
    for (const t of terms) if (lower.includes(t.toLowerCase())) hits.push(`${file}:${i + 1}  private term`);
  });
}

if (!terms.length) console.warn('check-private: no private terms loaded (.private-terms or PRIVATE_TERMS); only generic rules ran.');
if (hits.length) {
  console.error('check-private: possible personal or health data found. Nothing was committed.\n' + hits.join('\n'));
  process.exit(1);
}
console.log(`check-private: OK (${terms.length} private terms checked)`);

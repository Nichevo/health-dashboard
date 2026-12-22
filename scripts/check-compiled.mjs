#!/usr/bin/env node
// Fails the build when a compiled .js file sits next to its .ts/.tsx source.
//
// Vite picks "auth.js" over "auth.ts", so a stray compiled copy freezes that
// file: the site keeps building from the copy and later changes to the source
// never go live, with every check still green.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const found = [];
function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules') walk(path);
      continue;
    }
    const m = path.match(/^(.*)\.(js|jsx|mjs)$/);
    if (m && ['.ts', '.tsx'].some((x) => existsSync(m[1] + x))) found.push(path);
  }
}
for (const dir of ['src', 'server', 'functions', 'tests']) if (existsSync(dir)) walk(dir);

if (found.length) {
  console.error(`check-compiled: ${found.length} compiled file(s) next to their source would be built instead of it. Delete them:\n${found.join('\n')}`);
  process.exit(1);
}
console.log('check-compiled: OK');

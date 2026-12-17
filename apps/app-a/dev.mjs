// Stands in for a dev build: writes FILES files to the git-ignored `dist/`, then stays alive.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const FILES = Number(process.env.FILES ?? 10_000);
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
for (let i = 0; i < FILES; i++) writeFileSync(`dist/${i}.js`, 'x'.repeat(20_000));

console.log('dev task started');
setInterval(() => {}, 1000);

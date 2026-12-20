// Writes dist/demo.json so a Forge app can bundle the demo fleet without file system access.
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadDemo } from './load.mjs';

mkdirSync(new URL('./dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('./dist/demo.json', import.meta.url), JSON.stringify(loadDemo()));
console.log('wrote dist/demo.json');

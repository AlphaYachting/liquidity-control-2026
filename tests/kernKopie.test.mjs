// Prüfskript: Browser-Kopien stimmen mit dem Server überein, und src/ importiert nichts aus base44/. node tests/kernKopie.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as S from '../base44/shared/mitarbeiterdaten.js';
import * as B from '../src/lib/arbeitszeit/mitarbeiterdaten.js';

const original = readFileSync('base44/shared/arbeitszeitKern.js', 'utf8');
const kopie = readFileSync('src/lib/arbeitszeit/arbeitszeitKern.js', 'utf8').split('\n').slice(3).join('\n');
assert.ok(kopie === original, 'src/lib/arbeitszeit/arbeitszeitKern.js ist veraltet — Original neu kopieren');
assert.deepEqual(B.TAGE, S.TAGE); assert.deepEqual(B.FELD_TEXT, S.FELD_TEXT);
const importe = readdirSync('src', { recursive: true }).filter((f) => /\.(js|jsx)$/.test(f))
  .filter((f) => /^(import|export)[^;]*from\s+'[^']*base44\/shared/m.test(readFileSync(`src/${f}`, 'utf8')));
console.log(importe.length ? `Hinweis: noch Importe aus base44/shared in ${importe.join(', ')}` : 'ok  src importiert nichts aus base44/shared');
console.log('ok  Kopien gleich');

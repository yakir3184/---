// בדיקות לחישובים (כמויות, שורות לדוחות, שעות) – בלי דפדפן ובלי מסד נתונים.
// הרצה: node tests/lib.test.mjs
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'libtest-'));
execFileSync('npx', ['tsc', 'lib/quantity.ts', 'lib/formdata.ts', '--outDir', out, '--module', 'commonjs', '--target', 'es2020', '--skipLibCheck', '--esModuleInterop'], { stdio: 'inherit' });
fs.writeFileSync(path.join(out, 'package.json'), '{"type":"commonjs"}');
const require = createRequire(path.join(out, 'x.js'));
const q = require('./quantity.js');
const fd = require('./formdata.js');

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('✔', name); };

const supply = {
  key: 'supply', qty_unit: null, fields: [
    { key: 'items', label: 'פריטים', type: 'group', lines: true, row_label: 'פריט', fields: [
      { key: 'item', label: 'פריט', type: 'text', required: true },
      { key: 'qty', label: 'כמות', type: 'number', quantity: true },
      { key: 'unit', label: 'יחידה', type: 'select', unit_of_row: true, options: ['משטחים', 'בלות'] },
    ] },
  ],
};
const manpower = {
  key: 'manpower', fields: [
    { key: 'contractors', label: 'קבלני משנה', type: 'group', lines: true, fields: [
      { key: 'supplier_id', label: 'קבלן', type: 'supplier' },
      { key: 'workers', label: 'עובדים', type: 'number', unit: 'עובדים', quantity: true },
    ] },
  ],
  qty_unit: 'עובדים',
};

test('supply: each item is its own report line', () => {
  const lines = q.eventLines(supply, { supplier_id: 'S', data: { items: [{ item: 'בלוק', qty: 2, unit: 'משטחים' }, { item: 'שומשום', qty: 4, unit: 'בלות' }] } });
  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map((l) => [l.supplier_id, l.qty, l.unit]), [['S', 2, 'משטחים'], ['S', 4, 'בלות']]);
});

test('manpower: each contractor line carries its own supplier', () => {
  const lines = q.eventLines(manpower, { supplier_id: null, data: { contractors: [{ supplier_id: 'A', workers: 5 }, { supplier_id: 'B', workers: 3 }] } });
  assert.deepEqual(lines.map((l) => [l.supplier_id, l.qty]), [['A', 5], ['B', 3]]);
});

test('old-format reports (before rows) still give one line', () => {
  const old = q.eventLines(manpower, { supplier_id: 'A', data: { workers: 6 } });
  assert.deepEqual(old.map((l) => [l.supplier_id, l.qty]), [['A', 6]]);
  const oldSupply = q.eventLines(supply, { supplier_id: 'S', data: { items: 'בלוק', qty: 3, unit: 'משטחים' } });
  assert.deepEqual(oldSupply.map((l) => [l.supplier_id, l.desc, l.qty, l.unit]), [['S', 'בלוק', 3, 'משטחים']]);
  const earth = { key: 'earthworks', qty_unit: 'ימים', fields: [{ key: 'machines', type: 'group', lines: true, fields: [
    { key: 'machine', type: 'select' },
    { key: 'duration', type: 'select', options: ['יום מלא', 'חצי יום', 'לפי שעות'], quantity: true, qty_map: { 'יום מלא': 1, 'חצי יום': 0.5 }, qty_alt_field: 'hours', qty_alt_unit: 'שעות' },
    { key: 'hours', type: 'number', show_if: { field: 'duration', in: ['לפי שעות'] } },
  ] }] };
  assert.deepEqual(q.eventLines(earth, { supplier_id: 'M', data: { machine: 'מיני', days: 0.5 } }).map((l) => [l.qty, l.unit]), [[0.5, 'ימים']]);
  assert.deepEqual(q.eventLines(earth, { supplier_id: 'M', data: { machine: 'מיני', hours: 3 } }).map((l) => [l.qty, l.unit]), [[3, 'שעות']]);
});

const sri = [
  { key: 'start_time', label: 'משעה', type: 'time', min: '07:00' },
  { key: 'end_time', label: 'עד שעה', type: 'time', round_up: 15 },
];
test('Sri Lanka: start not before 07:00, end rounded up to 15 minutes', () => {
  assert.equal(fd.applyTimeRules(sri[1], '15:25'), '15:30');
  assert.equal(fd.applyTimeRules(sri[1], '17:10'), '17:15');
  assert.equal(fd.applyTimeRules(sri[1], '17:15'), '17:15');
  assert.equal(fd.applyTimeRules(sri[0], '06:40'), '07:00');
  const c = fd.cleanRecord(sri, { start_time: '06:40', end_time: '15:25' });
  assert.deepEqual(c, { start_time: '07:00', start_time_actual: '06:40', end_time: '15:30', end_time_actual: '15:25' });
});

test('editing a report keeps the original time that was entered', () => {
  const saved = { start_time: '07:00', start_time_actual: '06:40', end_time: '15:30', end_time_actual: '15:25' };
  assert.deepEqual(fd.cleanRecord(sri, saved), saved);
  // שעה ששונתה בעריכה – השעה המקורית הישנה לא נשארת
  assert.deepEqual(fd.cleanRecord(sri, { ...saved, end_time: '16:00' }), { start_time: '07:00', start_time_actual: '06:40', end_time: '16:00' });
});

test('required fields inside rows are checked', () => {
  assert.equal(fd.missingRequired(supply.fields, { items: [{ qty: 2 }] }), 'פריט 1: פריט');
  assert.equal(fd.missingRequired(supply.fields, { items: [{ item: 'בלוק' }] }), null);
});

test('show_if: hammer only for mini, broom only for bobcat', () => {
  const hammer = { key: 'attachment', type: 'select', show_if: { field: 'machine', in: ['מיני קטן', 'מיני גדול'] } };
  assert.equal(q.isVisible(hammer, { machine: 'מיני קטן' }), true);
  assert.equal(q.isVisible(hammer, { machine: 'בובקט זחל' }), false);
  assert.equal(q.isVisible(hammer, {}), false);
});

console.log(`\n${n} lib tests passed`);
fs.rmSync(out, { recursive: true, force: true });

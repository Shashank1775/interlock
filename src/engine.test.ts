import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, parseRows, restoreCell } from './engine';
import { DEMO_BODY } from './demo-page';

const valueOf = (body: string, key: string) => parseRows(body).find((r) => r.key === key)?.value;

test('parseRows reads the demo page: header lines, table rows (not the header row), list lines', () => {
  assert.deepEqual(
    parseRows(DEMO_BODY).map((r) => [r.key, r.label, r.value]),
    [
      ['document', 'Document', 'WI-WELD-07'],
      ['revision', 'Revision', 'C'],
      ['part', 'Part', 'BRK-220 bracket'],
      ['cell', 'Cell', 'R2 robotic MIG cell, Line 2, Plant 4'],
      ['weld current', 'Weld current', '185 A ± 5'],
      ['wire feed speed', 'Wire feed speed', '7.5 m/min ± 0.3'],
      ['arc voltage', 'Arc voltage', '24–26 V'],
      ['travel speed', 'Travel speed', '45 cm/min +5/-3'],
      ['shielding gas flow', 'Shielding gas flow', '≥ 15 L/min'],
      ['interpass temperature', 'Interpass temperature', '≤ 150 °C'],
      ['contact tip to work distance', 'Contact tip to work distance', '15 mm ± 2'],
      ['filler wire', 'Filler wire', 'ER70S-6, 1.0 mm'],
      ['torque check', 'Torque check', '25 N·m ± 2'],
      ['sampling', 'Sampling', '5 parts per shift'],
    ],
  );
  assert.equal(valueOf('<table><tr><th>Gap:</th><td>1&#x2009;mm &#177; 0.5</td></tr></table>', 'gap'), '1 mm ± 0.5');
});

test('compare handles every value form', () => {
  const cases: [string, string, 'OK' | 'DRIFT'][] = [
    ['185 A ± 5', '190 A', 'OK'],
    ['185 ± 5 A', '191 A', 'DRIFT'],
    ['185 A +/- 5', '185 amps', 'OK'],
    ['185 A ± 2%', '188.7 A', 'OK'],
    ['185 A ± 2%', '189 A', 'DRIFT'],
    ['45 cm/min +5/-3', '42 cm/min', 'OK'],
    ['45 cm/min +5/-3', '41 cm/min', 'DRIFT'],
    ['45 cm/min +5 -3', '50 cm/min', 'OK'],
    ['24–26 V', '26 volts', 'OK'],
    ['24 to 26 V', '23.9 V', 'DRIFT'],
    ['≤ 120 °C', '119 deg C', 'OK'],
    ['<= 120', '121', 'DRIFT'],
    ['max 120', '100 to 110', 'OK'],
    ['120 max', '130', 'DRIFT'],
    ['≥ 15 L/min', '16 lpm', 'OK'],
    ['>= 15', '14', 'DRIFT'],
    ['min 15', '≥ 18', 'OK'],
    ['at least 15', '14.9', 'DRIFT'],
    ['7.5 m/min', '7.5 mpm', 'OK'],
    ['7.5 m/min', '7.6 m/min', 'DRIFT'],
    ['7.5 m/min ± 0.3', '7.6 m/min ± 0.3', 'DRIFT'], // shifted band leaves the locked one
    ['−5 to 5 °C', '-4 c', 'OK'],
    ['25 N·m ± 2', '26 nm', 'OK'],
    ['ER70S-6, 1.0 mm', 'er70s-6,  1.0 MM', 'OK'],
    ['ER70S-6, 1.0 mm', 'ER70S-3, 1.0 mm', 'DRIFT'],
    ['185 A ± 5', '185', 'DRIFT'],
  ];
  for (const [locked, observed, status] of cases) assert.equal(compare(locked, observed).status, status, `${locked} vs ${observed}`);
});

test('compare explains the demo edits', () => {
  const edited = DEMO_BODY.replace('7.5 m/min &plusmn; 0.3', '7.6 m/min').replace('185 A &plusmn; 5', '170 A');
  assert.deepEqual(compare('7.5 m/min ± 0.3', valueOf(edited, 'wire feed speed')), {
    status: 'OK',
    reason: 'within locked 7.2–7.8 m/min',
    observedRaw: '7.6 m/min',
  });
  assert.deepEqual(compare('185 A ± 5', valueOf(edited, 'weld current')), {
    status: 'DRIFT',
    reason: '170 A is below the locked minimum 180 A',
    observedRaw: '170 A',
  });
  assert.equal(compare('185 A ± 5', '196 A').reason, '196 A is above the locked maximum 190 A');
  assert.equal(compare('185 A ± 5', '185 A ± 10').reason, 'tolerance widened to 175–195 A (locked 180–190 A)');
  assert.equal(compare('185 A ± 5', '185 amps ± 5').status, 'OK');
  assert.equal(compare('185 A ± 5', '185 V ± 5').reason, 'unit changed from A to V');
});

test('compare reports MISSING when the row is deleted', () => {
  const body = DEMO_BODY.replace(/<tr><td><p>Weld current[\s\S]*?<\/tr>/, '');
  assert.notEqual(body, DEMO_BODY);
  assert.deepEqual(compare('185 A ± 5', valueOf(body, 'weld current')), { status: 'MISSING', reason: 'Row removed from the page', observedRaw: undefined });
});

test('restoreCell rewrites only the drifted table cell', () => {
  const edited = DEMO_BODY.replace('<p>185 A &plusmn; 5</p>', '<p>170 A</p>');
  const restored = restoreCell(edited, 'weld current', '185 A ± 5');
  assert.equal(restored, edited.replace('<p>170 A</p>', '<p>185 A ± 5</p>'));
  assert.equal(valueOf(restored, 'weld current'), '185 A ± 5');
});

test('restoreCell rewrites a Label: value line and escapes markup', () => {
  const edited = DEMO_BODY.replace('25 N&middot;m', '30 N&middot;m');
  const restored = restoreCell(edited, 'torque check', '25 N·m ± 2 <checked & signed>');
  assert.equal(
    restored,
    edited.replace('<p>Torque check: 30 N&middot;m &plusmn; 2</p>', '<p>Torque check: 25 N·m ± 2 &lt;checked &amp; signed&gt;</p>'),
  );
  assert.equal(valueOf(restored, 'torque check'), '25 N·m ± 2 <checked & signed>');
});

test('restoreCell throws when the row is gone', () => {
  assert.throws(() => restoreCell(DEMO_BODY, 'weld voltage', '24 V'), /Row "weld voltage" not found/);
});

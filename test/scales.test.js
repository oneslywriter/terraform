'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../js/scales.js');
const S = require('../js/smp.js');

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, a + ' ≠ ' + b);
const equal = K.SYSTEMS[0], just = K.find(K.SYSTEMS, 'just'), pyth = K.find(K.SYSTEMS, 'pythagorean');

test('every set has a unique id and notes in ascending order within its period', () => {
  const ids = new Set();
  for (const set of K.SETS) {
    assert.ok(!ids.has(set.id), set.id);
    ids.add(set.id);
    const r = K.layout(set, equal, 16, 1);
    for (let i = 1; i < r.length; ++i) assert.ok(r[i] > r[i - 1], set.id + ' note ' + i);
    const d = K.layout(set, equal, 16, -1);
    for (let i = 1; i < d.length; ++i) assert.ok(d[i] < d[i - 1], set.id + ' down ' + i);
  }
});

test('major scale wraps into the next octave', () => {
  const major = K.find(K.SETS, 'major');
  const r = K.layout(major, equal, 12, 1);
  const semis = r.map((x) => Math.round(12 * Math.log2(x)));
  assert.deepEqual(semis, [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19]);
  const down = K.layout(major, equal, 4, -1).map((x) => Math.round(12 * Math.log2(x)));
  assert.deepEqual(down, [0, -1, -3, -5]);
});

test('just and Pythagorean systems give their ratios', () => {
  close(K.systemRatio(just, 4), 5 / 4);
  close(K.systemRatio(just, 19), 3);
  close(K.systemRatio(pyth, 7), 3 / 2);
  close(K.systemRatio(pyth, -5), 3 / 4);
  close(K.systemRatio(equal, 7), Math.pow(2, 7 / 12));
});

test('just system agrees with the fine-tune table the editor used before', () => {
  for (let k = 0; k < 12; ++k) {
    const p = S.ratioToPitch(K.systemRatio(just, k), 0, -128, 127);
    assert.equal(p.semitone, k);
    assert.equal(p.fineTune, S.JUST_FINE[k], 'semitone ' + k);
  }
});

test('equal divisions, Bohlen–Pierce and the harmonic series', () => {
  close(K.degreeRatio(K.find(K.SETS, 'edo-19'), null, 19), 2);
  close(K.degreeRatio(K.find(K.SETS, 'bohlen-pierce'), null, 13), 3);
  const h = K.find(K.SETS, 'harmonics');
  assert.deepEqual(K.layout(h, null, 4, 1), [1, 2, 3, 4]);
  assert.deepEqual(K.layout(h, null, 4, -1), [1, 1 / 2, 1 / 3, 1 / 4]);
  const h8 = K.find(K.SETS, 'harmonics-8');
  close(K.degreeRatio(h8, null, 4), 12 / 8);
});

test('sets are offered where they make sense', () => {
  const kb = K.setsFor('keyboard').map((s) => s.id);
  const sh = K.setsFor('shifter').map((s) => s.id);
  assert.ok(kb.includes('harmonics-8') && !kb.includes('harmonics'));
  assert.ok(sh.includes('harmonics') && !sh.includes('harmonics-8'));
});

test('reads a Scala file with cents, ratios and comments', () => {
  const scl = [
    '! meantone.scl',
    '!',
    'Quarter-comma meantone (part)',
    ' 4',
    '!',
    ' 193.157',
    ' 5/4   major third',
    ' 696.578',
    ' 2/1',
    ''
  ].join('\r\n');
  const set = K.parseScala(scl, 'x.scl');
  assert.equal(set.name, 'Quarter-comma meantone (part)');
  assert.equal(set.ratios.length, 4);
  close(set.ratios[2], 5 / 4);
  close(set.period, 2);
  close(K.degreeRatio(set, null, 4), 2);
  close(K.degreeRatio(set, null, 6), 2 * 5 / 4);
  close(K.degreeRatio(set, null, -2), 5 / 8);
  close(K.degreeRatio(set, null, 1), Math.pow(2, 193.157 / 1200));
});

test('a Scala file whose period is not the octave', () => {
  const set = K.parseScala('BP\n2\n9/7\n3\n');
  close(set.period, 3);
  close(K.degreeRatio(set, null, 3), 3 * 9 / 7);
});

test('rejects broken Scala files', () => {
  assert.throws(() => K.parseScala('hello'), K.ScalaError);
  assert.throws(() => K.parseScala('x\nfive\n'), K.ScalaError);
  assert.throws(() => K.parseScala('x\n3\n100.0\n'), /says it has 3 notes but lists 1/);
  assert.throws(() => K.parseScala('x\n1\nabc\n'), /Can’t read/);
  assert.throws(() => K.parseScala('x\n1\n1/2\n'), /above 1\/1/);
});

test('interval and note names', () => {
  assert.equal(K.intervalName(0), 'unison');
  assert.equal(K.intervalName(7), '↑P5');
  assert.equal(K.intervalName(12), '↑8ve');
  assert.equal(K.intervalName(19), '↑8ve+P5');
  assert.equal(K.intervalName(-24), '↓2×8ve');
  assert.equal(K.intervalName(-5), '↓P4');
  assert.equal(K.noteName(57), 'A4');
  assert.equal(K.noteName(49), 'C#4');
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const S = require('../js/smp.js');
const A = require('../js/algorithms.js');

// Deterministic pseudo-random bytes.
function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x;
  };
}

function randomBytes(n, seed) {
  const next = rng(seed);
  const b = new Uint8Array(n);
  for (let i = 0; i < n; ++i) b[i] = next() & 0xff;
  return b;
}

// The checksum routine from the original editor, kept as a reference.
function referenceCrc(bytes) {
  const poly = 0x04c11db7;
  function word(x) {
    let crc = 0;
    for (let i = 31; i >= 0; --i) {
      if (((x >> i) & 1) !== 0) {
        x ^= poly >> (32 - i);
        crc ^= poly << i;
      }
    }
    return crc;
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let crc = 0xffffffff;
  for (let i = 0; i + 4 <= dv.byteLength; i += 4) crc = word(crc ^ dv.getUint32(i, true));
  return crc >>> 0;
}

function header(type, crc) {
  const h = new Uint8Array(16);
  const dv = new DataView(h.buffer);
  dv.setUint32(0, 0x534f4d41);
  dv.setUint32(4, type, true);
  dv.setUint32(8, 0x54455252);
  dv.setUint32(12, crc, true);
  return h;
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out.buffer;
}


test('checksum matches the STM32 CRC unit and the original editor', () => {
  // ST's reference value for the single word 0x12345678.
  const word = new Uint8Array([0x78, 0x56, 0x34, 0x12]);
  assert.equal(S.crc32(word), 0xdf8a8a2b);

  for (let seed = 1; seed <= 20; ++seed) {
    const b = randomBytes(64 + seed * 4, seed);
    assert.equal(S.crc32(b), referenceCrc(b));
  }
});

test('a preset survives parse and encode unchanged', () => {
  for (let seed = 1; seed <= 200; ++seed) {
    const raw = randomBytes(0x20, seed);
    const p = S.parsePatch(raw);
    const out = new Uint8Array(0x20);
    S.encodePatch(out, p);
    assert.deepEqual(out, raw, 'seed ' + seed);
  }
});

test('preset fields land where the format notes say', () => {
  const raw = new Uint8Array(0x20);
  for (let i = 0; i < 12; ++i) raw[i] = 48 + i;
  raw[0] |= 0x80;            // shifter preset bit 0
  raw[2] |= 0x80;            // shifter preset bit 2
  raw[4] |= 0x80;            // shifter bank bit 1
  raw[0x0c] = 0xfb;          // fine tune -5
  raw[0x18] = 0x80 | 0x40 | 0x3b; // variation bit 0, echo, engine 0x3b
  raw[0x19] = (0x15 << 3) | 4;    // variation bits 1-5, gyroscope 4
  raw.set([10, 20, 30, 40, 50, 60], 0x1a);

  const p = S.parsePatch(raw);
  assert.equal(p.shifterPreset, 5);
  assert.equal(p.shifterBank, 2);
  assert.equal(p.semitone[0], 48);
  assert.equal(p.fineTune[0], -5);
  assert.equal(p.engine, 0x3b);
  assert.equal(p.echo, true);
  assert.equal(p.variation, 1 | (0x15 << 1));
  assert.equal(p.gyro, 4);
  assert.deepEqual(
    [p.noteDecay, p.sea, p.sun, p.fxTime, p.fxMix, p.paramDecay],
    [10, 20, 30, 40, 50, 60]);
});

test('the pitch shifter choice is written back', () => {
  const p = S.newPatch();
  p.shifterBank = 2;
  p.shifterPreset = 6;
  const out = new Uint8Array(0x20);
  S.encodePatch(out, p);
  const q = S.parsePatch(out);
  assert.equal(q.shifterBank, 2);
  assert.equal(q.shifterPreset, 6);
});

test('an erased record is an empty slot', () => {
  const erased = new Uint8Array(0x20).fill(0xff);
  assert.equal(S.parsePatch(erased), null);
  assert.equal(S.parseShifter(erased), null);
  const out = new Uint8Array(0x20);
  S.encodePatch(out, null);
  assert.deepEqual(out, erased);
});

test('a pitch shifter preset survives parse and encode unchanged', () => {
  for (let seed = 1; seed <= 100; ++seed) {
    const raw = randomBytes(0x20, seed + 1000);
    const s = S.parseShifter(raw);
    const out = new Uint8Array(0x20);
    S.encodeShifter(out, s);
    assert.deepEqual(out, raw);
  }
});

test('single preset and pitch shifter files round-trip with valid checksums', () => {
  const p = S.parsePatch(randomBytes(0x20, 7));
  const r = S.readFile(S.patchFile(p));
  assert.equal(r.type, S.TYPE_PATCH);
  assert.equal(r.checksumOk, true);
  assert.ok(S.samePatch(r.patch, p));

  const s = S.parseShifter(randomBytes(0x20, 8));
  const rs = S.readFile(S.shifterFile(s));
  assert.equal(rs.type, S.TYPE_SHIFTER);
  assert.equal(rs.checksumOk, true);
  assert.ok(S.sameShifter(rs.shifter, s));
});

test('a damaged file is reported, not trusted', () => {
  const buf = S.patchFile(S.newPatch());
  new Uint8Array(buf)[0x10 + 0x1b] ^= 1;
  assert.equal(S.readFile(buf).checksumOk, false);

  assert.throws(() => S.readFile(new ArrayBuffer(8)), S.SmpError);
  assert.throws(() => S.readFile(new Uint8Array(48).buffer), S.SmpError);
});

function syntheticDump(seed) {
  const body = new Uint8Array(0xfc0).fill(0xff);
  const next = rng(seed);
  for (let b = 0; b < 6; ++b) {
    for (let s = 0; s < 16; ++s) {
      if (next() % 3 === 0) continue; // leave some slots empty
      body.set(randomBytes(0x20, next()), 0x200 * b + 0x20 * s);
    }
  }
  for (let b = 0; b < 3; ++b) {
    for (let s = 0; s < 8; ++s) {
      if (next() % 2 === 0) continue;
      body.set(randomBytes(0x20, next()), 0xc00 + 0x100 * b + 0x20 * s);
    }
  }
  return concat(header(S.TYPE_DUMP, S.crc32(body)), body);
}

test('a memory dump is rewritten byte for byte when nothing changed', () => {
  const file = syntheticDump(42);
  const r = S.readFile(file);
  assert.equal(r.type, S.TYPE_DUMP);
  assert.equal(r.checksumSpan, 0xfc0);
  const out = S.dumpFile(r.image, r.checksumSpan, r.memory);
  assert.deepEqual(new Uint8Array(out), new Uint8Array(file));
});

test('editing one preset in a dump changes only that record and the checksum', () => {
  const file = syntheticDump(43);
  const r = S.readFile(file);
  const mem = S.cloneMemory(r.memory);
  const bank = 3, slot = 5;
  mem.patches[bank][slot] = S.newPatch();
  mem.patches[bank][slot].sea = 99;
  const out = new Uint8Array(S.dumpFile(r.image, r.checksumSpan, mem));
  const before = new Uint8Array(file);
  const start = 0x10 + 0x200 * bank + 0x20 * slot;
  for (let i = 0x10; i < before.length; ++i) {
    if (i >= start && i < start + 0x20) continue;
    assert.equal(out[i], before[i], 'byte 0x' + i.toString(16));
  }
  const again = S.readFile(out.buffer);
  assert.equal(again.checksumSpan, 0xfc0);
  assert.equal(again.memory.patches[bank][slot].sea, 99);
});

test('a dump whose checksum covers only the known area is still recognised', () => {
  const body = new Uint8Array(0xfc0).fill(0xff);
  body.set(randomBytes(0x20, 5), 0);
  const file = concat(header(S.TYPE_DUMP, S.crc32(body.subarray(0, 0xf00))), body);
  assert.equal(S.readFile(file).checksumSpan, 0xf00);
});

test('a dump with an unrecognised checksum cannot be rewritten', () => {
  const body = new Uint8Array(0xfc0).fill(0xff);
  const file = concat(header(S.TYPE_DUMP, 0x12345678), body);
  const r = S.readFile(file);
  assert.equal(r.checksumSpan, null);
  assert.equal(r.checksumOk, false);
});

test('file names follow what TERRA writes and looks for', () => {
  // Storage order is banks 1, 4, 6, 5, 3, 2.
  assert.equal(S.patchFileName(0, 0), 'TER_B1PA.smp');
  assert.equal(S.patchFileName(5, 2), 'TER_B2PC.smp');
  assert.equal(S.patchFileName(2, 15), 'TER_B6P12.smp');
  assert.equal(S.shifterFileName(0, 0), 'TER_PS1N1.smp');
  assert.equal(S.shifterFileName(2, 7), 'TER_PS3N8.smp');

  assert.match(S.patchFileName(1, 4), /^TER_B.*P.*\.smp$/);
  assert.match(S.shifterFileName(1, 4), /^TER_PS.*N.*\.smp$/);
  assert.match(S.DUMP_FILE_NAME, /^TERRA_.*\.smp$/);
});

test('fine tune spans a semitone each way in ~0.8% steps', () => {
  assert.ok(Math.abs(S.fineCents(127) - 99.5) < 0.5);
  assert.ok(Math.abs(S.fineCents(-128) + 99.6) < 0.5);
  for (let f = -128; f <= 127; ++f) assert.equal(S.ratioToFine(S.fineRatio(f)), f);
});

test('frequencies convert back to the same pitch', () => {
  for (let semi = 0; semi <= 127; semi += 7) {
    for (let fine = -60; fine <= 60; fine += 15) {
      const back = S.ratioToPitch(S.sensorRatio(semi, fine), 57, 0, 127);
      assert.deepEqual(back, { semitone: semi, fineTune: fine });
    }
  }
  assert.equal(S.ratioToPitch(1e-6, 57, 0, 127), null);
});

test('engine codes decode to the algorithm the manual shows', () => {
  const bit = A.bitOf;
  assert.equal(A.decodeEngine(0).algorithm.name, 'Acoustic family');
  assert.equal(A.decodeEngine(bit('left') | bit('bl')).algorithm.name, 'Drum kit');
  assert.equal(A.decodeEngine(bit('right') | bit('bm')).algorithm.name, 'Organ bass');
  assert.equal(A.decodeEngine(bit('left') | bit('right') | bit('br')).algorithm.name, 'Soft Solo');
  const voder = A.decodeEngine(bit('left') | bit('right') | bit('bl') | bit('bm') | bit('br'));
  assert.equal(voder.algorithm.name, 'Voder');
  assert.equal(voder.lowRate, false);
  assert.equal(A.decodeEngine(bit('top')).lowRate, true);

  for (let e = 0; e < 64; ++e) {
    const d = A.decodeEngine(e);
    assert.equal(A.encodeEngine(d.group, d.index, d.lowRate), e);
  }
});

test('every algorithm is fully described', () => {
  const names = new Set();
  A.ALGORITHMS.forEach((group, g) => {
    assert.equal(group.length, 8, A.GROUPS[g].name);
    group.forEach((alg) => {
      assert.ok(alg.name && alg.about && alg.sea && alg.sun, alg.name);
      assert.equal(alg.sensors.length, 4, alg.name);
      for (const pos of A.POSITIONS) assert.ok(alg.variation[pos], alg.name + ' ' + pos);
      for (const c of alg.combos || []) {
        assert.equal(c.values.length, 4);
        for (const b of c.bits) assert.ok(b in A.BIT);
      }
      names.add(alg.name);
    });
  });
  assert.equal(names.size, 32);
});

/*
 * SOMA TERRA .smp files: header, checksum, presets, pitch shifter presets and
 * full memory dumps. Layout notes are in FORMAT.md.
 *
 * Works as a plain browser script (exposes window.TerraSmp) and as a
 * CommonJS module for the tests.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TerraSmp = api;
})(this, function () {
  'use strict';

  var MAGIC_SOMA = 0x534f4d41;
  var MAGIC_TERR = 0x54455252;

  var TYPE_PATCH = 2;
  var TYPE_DUMP = 3;
  var TYPE_SHIFTER = 4;

  var HEADER_SIZE = 0x10;
  var PATCH_SIZE = 0x20;
  var SHIFTER_SIZE = 0x20;

  // Offsets inside the body of a full dump (after the 16-byte header).
  var DUMP_PATCHES = 0x000;
  var DUMP_BANK_STRIDE = 0x200;
  var DUMP_SHIFTERS = 0xc00;
  var DUMP_SHIFTER_BANK_STRIDE = 0x100;
  var DUMP_KNOWN_SIZE = 0xf00;

  var BANKS = 6;
  var SLOTS = 16;
  var SHIFTER_BANKS = 3;
  var SHIFTER_PRESETS = 8;
  var SENSORS = 12;
  var SHIFTER_COMBOS = 16;

  // Banks are stored in this order; the value is the bank number Terra shows
  // (counted clockwise on the triangle, starting bottom-left).
  var BANK_NUMBER = [1, 4, 6, 5, 3, 2];

  var SLOT_NAMES = ['A', 'B', 'C', 'D'];
  for (var n = 1; n <= 12; ++n) SLOT_NAMES.push(String(n));

  function SmpError(message) {
    this.name = 'SmpError';
    this.message = message;
  }
  SmpError.prototype = Object.create(Error.prototype);
  SmpError.prototype.constructor = SmpError;


  //
  // Checksum: CRC-32/MPEG-2 fed one little-endian 32-bit word at a time
  // (what the STM32 CRC unit computes).
  //

  var CRC_POLY = 0x04c11db7;

  function crcWord(crc, word) {
    crc = (crc ^ word) >>> 0;
    for (var bit = 0; bit < 32; ++bit) {
      crc = (crc & 0x80000000) ? ((crc << 1) ^ CRC_POLY) >>> 0 : (crc << 1) >>> 0;
    }
    return crc;
  }

  function crc32(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var crc = 0xffffffff;
    for (var i = 0; i + 4 <= bytes.byteLength; i += 4) {
      crc = crcWord(crc, dv.getUint32(i, true));
    }
    return crc;
  }

  function writeHeader(buf, type, checkedBytes) {
    var dv = new DataView(buf, 0, HEADER_SIZE);
    dv.setUint32(0, MAGIC_SOMA);
    dv.setUint32(4, type, true);
    dv.setUint32(8, MAGIC_TERR);
    dv.setUint32(12, crc32(checkedBytes), true);
  }


  //
  // Records
  //

  function isErased(bytes) {
    for (var i = 0; i < bytes.length; ++i) {
      if (bytes[i] !== 0xff) return false;
    }
    return true;
  }

  function int8(b) {
    return (b << 24) >> 24;
  }

  function newPatch() {
    var p = {
      semitone: [], fineTune: [],
      shifterBank: 0, shifterPreset: 0, spare: 0,
      engine: 0, variation: 0, echo: false, gyro: 0,
      paramDecay: 0, noteDecay: 0, sea: 0, sun: 0, fxTime: 0, fxMix: 0
    };
    for (var i = 0; i < SENSORS; ++i) {
      p.semitone[i] = 48 + i; // C4 upwards, as Terra initialises its keyboard
      p.fineTune[i] = 0;
    }
    return p;
  }

  function newShifter() {
    var s = { semitone: [], fineTune: [] };
    for (var i = 0; i < SHIFTER_COMBOS; ++i) {
      s.semitone[i] = 0;
      s.fineTune[i] = 0;
    }
    return s;
  }

  function parsePatch(b) {
    if (isErased(b)) return null;
    var p = newPatch();
    for (var i = 0; i < SENSORS; ++i) {
      p.semitone[i] = b[i] & 0x7f;
      p.fineTune[i] = int8(b[0x0c + i]);
    }
    // The top bit of each of the twelve pitch bytes carries one more bit.
    var hi = 0;
    for (i = 0; i < SENSORS; ++i) hi |= (b[i] >> 7) << i;
    p.shifterPreset = hi & 0x07;
    p.shifterBank = (hi >> 3) & 0x03;
    p.spare = hi >> 5; // unidentified; kept so a round trip is lossless

    p.engine = b[0x18] & 0x3f;
    p.echo = (b[0x18] & 0x40) !== 0;
    p.variation = (b[0x18] >> 7) | ((b[0x19] >> 3) << 1);
    p.gyro = b[0x19] & 0x07;
    p.noteDecay = b[0x1a];
    p.sea = b[0x1b];
    p.sun = b[0x1c];
    p.fxTime = b[0x1d];
    p.fxMix = b[0x1e];
    p.paramDecay = b[0x1f];
    return p;
  }

  function encodePatch(b, p) {
    if (p === null) {
      b.fill(0xff);
      return;
    }
    var hi = (p.shifterPreset & 0x07) | ((p.shifterBank & 0x03) << 3) | ((p.spare & 0x7f) << 5);
    for (var i = 0; i < SENSORS; ++i) {
      b[i] = (((hi >> i) & 1) << 7) | (p.semitone[i] & 0x7f);
      b[0x0c + i] = p.fineTune[i] & 0xff;
    }
    b[0x18] = ((p.variation & 1) << 7) | (p.echo ? 0x40 : 0) | (p.engine & 0x3f);
    b[0x19] = (((p.variation >> 1) & 0x1f) << 3) | (p.gyro & 0x07);
    b[0x1a] = p.noteDecay;
    b[0x1b] = p.sea;
    b[0x1c] = p.sun;
    b[0x1d] = p.fxTime;
    b[0x1e] = p.fxMix;
    b[0x1f] = p.paramDecay;
  }

  function parseShifter(b) {
    if (isErased(b)) return null;
    var s = newShifter();
    for (var i = 0; i < SHIFTER_COMBOS; ++i) {
      s.semitone[i] = int8(b[i]);
      s.fineTune[i] = int8(b[0x10 + i]);
    }
    return s;
  }

  function encodeShifter(b, s) {
    if (s === null) {
      b.fill(0xff);
      return;
    }
    for (var i = 0; i < SHIFTER_COMBOS; ++i) {
      b[i] = s.semitone[i] & 0xff;
      b[0x10 + i] = s.fineTune[i] & 0xff;
    }
  }

  function patchOffset(bank, slot) {
    return DUMP_PATCHES + DUMP_BANK_STRIDE * bank + PATCH_SIZE * slot;
  }

  function shifterOffset(bank, preset) {
    return DUMP_SHIFTERS + DUMP_SHIFTER_BANK_STRIDE * bank + SHIFTER_SIZE * preset;
  }

  function emptyMemory() {
    var m = { patches: [], shifters: [] };
    for (var b = 0; b < BANKS; ++b) {
      m.patches[b] = [];
      for (var s = 0; s < SLOTS; ++s) m.patches[b][s] = null;
    }
    for (b = 0; b < SHIFTER_BANKS; ++b) {
      m.shifters[b] = [];
      for (s = 0; s < SHIFTER_PRESETS; ++s) m.shifters[b][s] = null;
    }
    return m;
  }

  function parseDump(body) {
    var m = emptyMemory();
    for (var b = 0; b < BANKS; ++b) {
      for (var s = 0; s < SLOTS; ++s) {
        var o = patchOffset(b, s);
        m.patches[b][s] = parsePatch(body.subarray(o, o + PATCH_SIZE));
      }
    }
    for (b = 0; b < SHIFTER_BANKS; ++b) {
      for (s = 0; s < SHIFTER_PRESETS; ++s) {
        var q = shifterOffset(b, s);
        m.shifters[b][s] = parseShifter(body.subarray(q, q + SHIFTER_SIZE));
      }
    }
    return m;
  }


  //
  // Copy and compare
  //

  function clonePatch(p) {
    if (p === null) return null;
    var c = {};
    for (var k in p) c[k] = Array.isArray(p[k]) ? p[k].slice() : p[k];
    return c;
  }

  function cloneShifter(s) {
    if (s === null) return null;
    return { semitone: s.semitone.slice(), fineTune: s.fineTune.slice() };
  }

  function cloneMemory(m) {
    return {
      patches: m.patches.map(function (bank) { return bank.map(clonePatch); }),
      shifters: m.shifters.map(function (bank) { return bank.map(cloneShifter); })
    };
  }

  function sameArray(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; ++i) if (a[i] !== b[i]) return false;
    return true;
  }

  function samePatch(a, b) {
    if (a === null || b === null) return a === b;
    for (var k in a) {
      if (Array.isArray(a[k]) ? !sameArray(a[k], b[k]) : a[k] !== b[k]) return false;
    }
    return true;
  }

  function sameShifter(a, b) {
    if (a === null || b === null) return a === b;
    return sameArray(a.semitone, b.semitone) && sameArray(a.fineTune, b.fineTune);
  }

  var SOUND_KEYS = ['engine', 'variation', 'echo', 'gyro', 'paramDecay', 'noteDecay',
    'sea', 'sun', 'fxTime', 'fxMix', 'shifterBank', 'shifterPreset'];

  function copySound(to, from) {
    SOUND_KEYS.forEach(function (k) { to[k] = from[k]; });
  }

  function copyTuning(to, from) {
    to.semitone = from.semitone.slice();
    to.fineTune = from.fineTune.slice();
  }


  //
  // Files
  //

  function readFile(buf) {
    if (buf.byteLength < HEADER_SIZE) throw new SmpError('This is not a TERRA .smp file.');
    var dv = new DataView(buf);
    if (dv.getUint32(0) !== MAGIC_SOMA || dv.getUint32(8) !== MAGIC_TERR) {
      throw new SmpError('This is not a TERRA .smp file.');
    }
    var type = dv.getUint32(4, true);
    var stored = dv.getUint32(12, true);
    var body = new Uint8Array(buf, HEADER_SIZE);

    switch (type) {
      case TYPE_PATCH: {
        if (body.length < PATCH_SIZE) throw new SmpError('The preset file is truncated.');
        var rec = body.subarray(0, PATCH_SIZE);
        var patch = parsePatch(rec);
        if (patch === null) throw new SmpError('The preset file holds an empty preset.');
        return { type: type, patch: patch, checksumOk: crc32(rec) === stored };
      }

      case TYPE_SHIFTER: {
        if (body.length < SHIFTER_SIZE) throw new SmpError('The pitch shifter file is truncated.');
        var srec = body.subarray(0, SHIFTER_SIZE);
        var shifter = parseShifter(srec);
        if (shifter === null) throw new SmpError('The pitch shifter file holds an empty preset.');
        return { type: type, shifter: shifter, checksumOk: crc32(srec) === stored };
      }

      case TYPE_DUMP: {
        if (body.length < DUMP_KNOWN_SIZE) throw new SmpError('The memory dump is truncated.');
        // Work out how much of the body the stored checksum covers, so a
        // rewritten dump can be signed the same way. Unknown => no rewrite.
        var span = null;
        if (body.length % 4 === 0 && crc32(body) === stored) span = body.length;
        else if (crc32(body.subarray(0, DUMP_KNOWN_SIZE)) === stored) span = DUMP_KNOWN_SIZE;
        return {
          type: type,
          memory: parseDump(body),
          image: buf.slice(0),
          checksumSpan: span,
          checksumOk: span !== null
        };
      }

      default:
        throw new SmpError('Unknown .smp type (' + type + ').');
    }
  }

  function patchFile(patch) {
    var buf = new ArrayBuffer(HEADER_SIZE + PATCH_SIZE);
    var body = new Uint8Array(buf, HEADER_SIZE);
    encodePatch(body, patch);
    writeHeader(buf, TYPE_PATCH, body);
    return buf;
  }

  function shifterFile(shifter) {
    var buf = new ArrayBuffer(HEADER_SIZE + SHIFTER_SIZE);
    var body = new Uint8Array(buf, HEADER_SIZE);
    encodeShifter(body, shifter);
    writeHeader(buf, TYPE_SHIFTER, body);
    return buf;
  }

  // Rewrites the presets in a copy of an imported dump; any bytes this editor
  // does not understand are carried over untouched.
  function dumpFile(image, checksumSpan, memory) {
    var buf = image.slice(0);
    var body = new Uint8Array(buf, HEADER_SIZE);
    for (var b = 0; b < BANKS; ++b) {
      for (var s = 0; s < SLOTS; ++s) {
        var o = patchOffset(b, s);
        encodePatch(body.subarray(o, o + PATCH_SIZE), memory.patches[b][s]);
      }
    }
    for (b = 0; b < SHIFTER_BANKS; ++b) {
      for (s = 0; s < SHIFTER_PRESETS; ++s) {
        var q = shifterOffset(b, s);
        encodeShifter(body.subarray(q, q + SHIFTER_SIZE), memory.shifters[b][s]);
      }
    }
    writeHeader(buf, TYPE_DUMP, body.subarray(0, checksumSpan));
    return buf;
  }


  //
  // Names. Terra writes TER_B<bank>P<preset>.smp and TER_PS<bank>N<preset>.smp,
  // and when loading takes the first file matching TER_B*P**.smp,
  // TER_PS*N*.smp or TERRA_**.smp.
  //

  function slotName(slot) {
    return SLOT_NAMES[slot];
  }

  function patchFileName(bank, slot) {
    return 'TER_B' + BANK_NUMBER[bank] + 'P' + SLOT_NAMES[slot] + '.smp';
  }

  function shifterFileName(bank, preset) {
    return 'TER_PS' + (bank + 1) + 'N' + (preset + 1) + '.smp';
  }

  var DUMP_FILE_NAME = 'TERRA_ED.smp';


  //
  // Pitch. A fine-tune step is ~0.8% of a semitone: the positive range reaches
  // up to the next semitone and the negative range down to the previous one.
  //

  var FINE_UP = 0.059 / 127;
  var FINE_DOWN = 0.056 / 128;

  function fineRatio(fine) {
    return 1 + fine * (fine < 0 ? FINE_DOWN : FINE_UP);
  }

  function ratioToFine(ratio) {
    var f = Math.round((ratio - 1) / (ratio < 1 ? FINE_DOWN : FINE_UP));
    return Math.max(-128, Math.min(127, f));
  }

  function fineCents(fine) {
    return 1200 * Math.log2(fineRatio(fine));
  }

  // Frequency ratio to A4 (semitone 57).
  function sensorRatio(semitone, fine) {
    return Math.pow(2, (semitone - 57) / 12) * fineRatio(fine);
  }

  function shifterRatio(semitone, fine) {
    return Math.pow(2, semitone / 12) * fineRatio(fine);
  }

  // Splits a ratio (relative to `origin` semitones) into the nearest semitone
  // plus fine steps, within [min, max]. Returns null when out of range.
  function ratioToPitch(ratio, origin, min, max) {
    var semitone = Math.round(Math.log2(ratio) * 12) + origin;
    var rest = ratio / Math.pow(2, (semitone - origin) / 12) - 1;
    var fine = rest / (rest < 0 ? FINE_DOWN : FINE_UP);
    if (semitone === min - 1 && fine >= 0) { ++semitone; fine -= 128; }
    if (semitone === max + 1 && fine < 0) { --semitone; fine += 128; }
    if (semitone < min || semitone > max) return null;
    return { semitone: semitone, fineTune: Math.max(-128, Math.min(127, Math.round(fine))) };
  }

  // Fine-tune offsets for 5-limit just intonation, by semitones above the tonic.
  var JUST_FINE = [0, 15, 5, 20, -18, -3, -13, 2, 17, -21, 22, -15];

  return {
    TYPE_PATCH: TYPE_PATCH,
    TYPE_DUMP: TYPE_DUMP,
    TYPE_SHIFTER: TYPE_SHIFTER,
    BANKS: BANKS,
    SLOTS: SLOTS,
    SHIFTER_BANKS: SHIFTER_BANKS,
    SHIFTER_PRESETS: SHIFTER_PRESETS,
    SENSORS: SENSORS,
    SHIFTER_COMBOS: SHIFTER_COMBOS,
    BANK_NUMBER: BANK_NUMBER,
    DUMP_FILE_NAME: DUMP_FILE_NAME,
    JUST_FINE: JUST_FINE,
    SmpError: SmpError,
    crc32: crc32,
    newPatch: newPatch,
    newShifter: newShifter,
    parsePatch: parsePatch,
    encodePatch: encodePatch,
    parseShifter: parseShifter,
    encodeShifter: encodeShifter,
    emptyMemory: emptyMemory,
    clonePatch: clonePatch,
    cloneShifter: cloneShifter,
    cloneMemory: cloneMemory,
    samePatch: samePatch,
    sameShifter: sameShifter,
    copySound: copySound,
    copyTuning: copyTuning,
    readFile: readFile,
    patchFile: patchFile,
    shifterFile: shifterFile,
    dumpFile: dumpFile,
    slotName: slotName,
    patchFileName: patchFileName,
    shifterFileName: shifterFileName,
    fineRatio: fineRatio,
    ratioToFine: ratioToFine,
    fineCents: fineCents,
    sensorRatio: sensorRatio,
    shifterRatio: shifterRatio,
    ratioToPitch: ratioToPitch
  };
});

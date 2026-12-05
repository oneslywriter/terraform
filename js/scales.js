/*
 * Scales, chords and tuning systems for filling in the twelve keyboard
 * sensors or the sixteen pitch shifter combinations, and a reader for Scala
 * (.scl) scale files.
 *
 * Everything here works in frequency ratios above a root; the editor turns
 * them into TERRA's semitone and fine-tune steps.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TerraScales = api;
})(this, function () {
  'use strict';

  // Ratio above the root for each semitone of the octave.
  var SYSTEMS = [
    { id: 'equal', name: 'Equal', short: 'Equal', ratios: null },
    { id: 'just', name: 'Just', short: 'Just', ratios: [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8] },
    { id: 'pythagorean', name: 'Pythagorean', short: 'Pyth.', ratios: [1, 256 / 243, 9 / 8, 32 / 27, 81 / 64, 4 / 3, 729 / 512, 3 / 2, 128 / 81, 27 / 16, 16 / 9, 243 / 128] }
  ];

  function range(n) {
    var a = [];
    for (var i = 0; i < n; ++i) a.push(i);
    return a;
  }

  // `steps` are semitones above the root within one octave, tuned by the
  // chosen system. `size` divides `period` (default 2, the octave) into equal
  // steps. `series` counts up the harmonic series from that harmonic.
  // `use` limits an entry to the keyboard or the pitch shifter.
  var SETS = [
    { id: 'chromatic', group: 'Scales', name: 'Chromatic', steps: range(12) },
    { id: 'major', group: 'Scales', name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
    { id: 'minor', group: 'Scales', name: 'Natural minor', steps: [0, 2, 3, 5, 7, 8, 10] },
    { id: 'harmonic-minor', group: 'Scales', name: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
    { id: 'melodic-minor', group: 'Scales', name: 'Melodic minor', steps: [0, 2, 3, 5, 7, 9, 11] },
    { id: 'dorian', group: 'Scales', name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
    { id: 'phrygian', group: 'Scales', name: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
    { id: 'lydian', group: 'Scales', name: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
    { id: 'mixolydian', group: 'Scales', name: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
    { id: 'locrian', group: 'Scales', name: 'Locrian', steps: [0, 1, 3, 5, 6, 8, 10] },
    { id: 'major-pentatonic', group: 'Scales', name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
    { id: 'minor-pentatonic', group: 'Scales', name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
    { id: 'blues', group: 'Scales', name: 'Blues', steps: [0, 3, 5, 6, 7, 10] },
    { id: 'whole-tone', group: 'Scales', name: 'Whole tone', steps: [0, 2, 4, 6, 8, 10] },
    { id: 'diminished', group: 'Scales', name: 'Diminished (half, whole)', steps: [0, 1, 3, 4, 6, 7, 9, 10] },
    { id: 'phrygian-dominant', group: 'Scales', name: 'Phrygian dominant', steps: [0, 1, 4, 5, 7, 8, 10] },
    { id: 'double-harmonic', group: 'Scales', name: 'Double harmonic', steps: [0, 1, 4, 5, 7, 8, 11] },
    { id: 'hungarian-minor', group: 'Scales', name: 'Hungarian minor', steps: [0, 2, 3, 6, 7, 8, 11] },
    { id: 'hirajoshi', group: 'Scales', name: 'Hirajoshi', steps: [0, 2, 3, 7, 8] },
    { id: 'in', group: 'Scales', name: 'In (Miyako-bushi)', steps: [0, 1, 5, 7, 8] },
    { id: 'iwato', group: 'Scales', name: 'Iwato', steps: [0, 1, 5, 6, 10] },
    { id: 'yo', group: 'Scales', name: 'Yo', steps: [0, 2, 5, 7, 9] },

    { id: 'octaves', group: 'Chords and intervals', name: 'Octaves', steps: [0] },
    { id: 'fifths', group: 'Chords and intervals', name: 'Fifths and octaves', steps: [0, 7] },
    { id: 'fourths', group: 'Chords and intervals', name: 'Fourths and octaves', steps: [0, 5] },
    { id: 'major-triad', group: 'Chords and intervals', name: 'Major triad', steps: [0, 4, 7] },
    { id: 'minor-triad', group: 'Chords and intervals', name: 'Minor triad', steps: [0, 3, 7] },
    { id: 'sus2', group: 'Chords and intervals', name: 'Sus2', steps: [0, 2, 7] },
    { id: 'sus4', group: 'Chords and intervals', name: 'Sus4', steps: [0, 5, 7] },
    { id: 'major-7', group: 'Chords and intervals', name: 'Major 7th', steps: [0, 4, 7, 11] },
    { id: 'minor-7', group: 'Chords and intervals', name: 'Minor 7th', steps: [0, 3, 7, 10] },
    { id: 'dominant-7', group: 'Chords and intervals', name: 'Dominant 7th', steps: [0, 4, 7, 10] },
    { id: 'diminished-7', group: 'Chords and intervals', name: 'Diminished 7th', steps: [0, 3, 6, 9] },

    { id: 'quarter-tones', group: 'Microtonal', name: 'Quarter tones (24 equal)', size: 24 },
    { id: 'edo-19', group: 'Microtonal', name: '19 equal', size: 19 },
    { id: 'edo-22', group: 'Microtonal', name: '22 equal', size: 22 },
    { id: 'edo-17', group: 'Microtonal', name: '17 equal', size: 17 },
    { id: 'edo-10', group: 'Microtonal', name: '10 equal', size: 10 },
    { id: 'edo-5', group: 'Microtonal', name: '5 equal (slendro-like)', size: 5 },
    { id: 'bohlen-pierce', group: 'Microtonal', name: 'Bohlen–Pierce (13 equal of 3:1)', size: 13, period: 3 },
    { id: 'harmonics-8', group: 'Microtonal', name: 'Harmonics 8–19', series: 8, use: 'keyboard' },
    { id: 'harmonics', group: 'Microtonal', name: 'Harmonics 1–16', series: 1, use: 'shifter' }
  ];

  function find(list, id) {
    for (var i = 0; i < list.length; ++i) if (list[i].id === id) return list[i];
    return null;
  }

  function setsFor(use) {
    return SETS.filter(function (s) { return !s.use || s.use === use; });
  }

  // Whether the tuning system applies (only to sets of semitones).
  function usesSystem(set) {
    return !!set.steps;
  }

  function systemRatio(system, semitones) {
    var oct = Math.floor(semitones / 12);
    var pc = semitones - oct * 12;
    var r = system.ratios ? system.ratios[pc] : Math.pow(2, pc / 12);
    return r * Math.pow(2, oct);
  }

  // Ratio of note `k` of a set above its root; negative k counts down.
  function degreeRatio(set, system, k) {
    if (set.series) {
      return k >= 0 ? (set.series + k) / set.series : set.series / (set.series - k);
    }
    if (set.size) {
      return Math.pow(set.period || 2, k / set.size);
    }
    var notes = set.steps || set.ratios;
    var n = notes.length;
    var oct = Math.floor(k / n);
    var i = k - oct * n;
    if (set.ratios) return Math.pow(set.period, oct) * set.ratios[i];
    return Math.pow(2, oct) * systemRatio(system || SYSTEMS[0], set.steps[i]);
  }

  // The first `count` notes of a set from its root, upwards (direction 1) or
  // downwards (direction -1).
  function layout(set, system, count, direction) {
    var out = [];
    for (var k = 0; k < count; ++k) out.push(degreeRatio(set, system, direction < 0 ? -k : k));
    return out;
  }


  //
  // Scala files: http://www.huygens-fokker.org/scala/scl_format.html
  //

  function ScalaError(message) {
    this.name = 'ScalaError';
    this.message = message;
  }
  ScalaError.prototype = Object.create(Error.prototype);
  ScalaError.prototype.constructor = ScalaError;

  function parsePitch(token) {
    if (/^[+-]?(\d+\.\d*|\.\d+)$/.test(token)) return Math.pow(2, parseFloat(token) / 1200);
    var m = /^(\d+)(?:\/(\d+))?$/.exec(token);
    if (m) {
      var num = +m[1], den = m[2] === undefined ? 1 : +m[2];
      if (num > 0 && den > 0) return num / den;
    }
    throw new ScalaError('Can’t read the pitch “' + token + '”.');
  }

  function parseScala(text, fallbackName) {
    var lines = String(text).split(/\r\n|\r|\n/).filter(function (l) { return l.charAt(0) !== '!'; });
    if (lines.length < 2) throw new ScalaError('This isn’t a Scala scale file.');
    var count = parseInt(lines[1].trim(), 10);
    if (!(count >= 1 && count <= 1200)) throw new ScalaError('This isn’t a Scala scale file: the note count is missing.');

    var pitches = [];
    for (var i = 2; i < lines.length && pitches.length < count; ++i) {
      var token = lines[i].trim().split(/\s+/)[0];
      if (token !== '') pitches.push(parsePitch(token));
    }
    if (pitches.length < count) throw new ScalaError('The file says it has ' + count + ' notes but lists ' + pitches.length + '.');
    var period = pitches[count - 1];
    if (!(period > 1)) throw new ScalaError('The last note, which repeats the scale, has to be above 1/1.');

    return {
      id: 'scala',
      group: 'From a file',
      name: lines[0].trim() || fallbackName || 'Scala scale',
      ratios: [1].concat(pitches.slice(0, count - 1)),
      period: period
    };
  }


  //
  // Names
  //

  var NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var INTERVALS = ['', 'm2', 'M2', 'm3', 'M3', 'P4', 'TT', 'P5', 'm6', 'M6', 'm7', 'M7'];

  // Short name for a whole number of semitones: "8ve+P5", "↓P4".
  function intervalName(semitones) {
    if (semitones === 0) return 'unison';
    var a = Math.abs(semitones);
    var oct = Math.floor(a / 12);
    var parts = [];
    if (oct) parts.push((oct > 1 ? oct + '×' : '') + '8ve');
    if (a % 12) parts.push(INTERVALS[a % 12]);
    return (semitones < 0 ? '↓' : '↑') + parts.join('+');
  }

  function noteName(semitone) {
    return NOTE_NAMES[((semitone % 12) + 12) % 12] + Math.floor(semitone / 12);
  }

  return {
    SYSTEMS: SYSTEMS,
    SETS: SETS,
    NOTE_NAMES: NOTE_NAMES,
    ScalaError: ScalaError,
    find: find,
    setsFor: setsFor,
    usesSystem: usesSystem,
    systemRatio: systemRatio,
    degreeRatio: degreeRatio,
    layout: layout,
    parseScala: parseScala,
    intervalName: intervalName,
    noteName: noteName
  };
});

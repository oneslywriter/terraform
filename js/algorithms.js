/*
 * TERRA's 32 synthesis algorithms, transcribed from the SOMA TERRA user
 * manual (v1.4, "Description of the synthesis algorithms").
 *
 * The engine byte uses the six triangle positions:
 *   top            low sample rate
 *   middle row     group:  none Polyphonic, left Experimental,
 *                          right Bass, both Solo
 *   bottom row     algorithm within the group: left 1, middle 2, right 4
 *
 * `name` is the manual's own quoted name where it gives one (most of the
 * Solo group, some basses) and otherwise a short label taken from the
 * manual's description, which is kept verbatim in `about`.
 *
 * `variation` labels follow the manual's diagrams; positions are
 * top, left/right (middle row) and bl/bm/br (bottom row).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TerraAlgorithms = api;
})(this, function () {
  'use strict';

  // Triangle positions as bits, in the order Terra numbers them:
  // 1 bottom-left, 2 middle-left, 3 top, 4 middle-right, 5 bottom-right, 6 bottom-middle.
  var BIT = { bl: 0, left: 1, top: 2, right: 3, br: 4, bm: 5 };
  var POSITIONS = ['top', 'left', 'right', 'bl', 'bm', 'br'];

  var GROUPS = [
    { name: 'Polyphonic', about: 'Polyphonic synthesis with a standard polyphonic keyboard.' },
    { name: 'Experimental', about: 'Experimental, noise and percussive synthesis. Most use the tri-phonic keyboard: three mono zones, 1–4, 5–8 and 9–12.' },
    { name: 'Bass', about: 'Monophonic bass sounds.' },
    { name: 'Solo', about: 'Monophonic solo sounds.' }
  ];

  var HOLD = 'Hold timbre: keeps the state of A–D and G for each note after its sensor is released';
  var PULL_DOWN = 'Pitch down until the oscillators come to a full stop';
  var LEVELS = ['1 of 4', '2 of 4', '3 of 4', '4 of 4'];
  var LFO_SHAPES = ['triangle', 'saw', 'reverse saw', 'square'];

  function level(name) {
    return { name: name, bits: ['left', 'right'], values: LEVELS };
  }
  var LFO_SHAPE = { name: 'Rhythmic LFO waveform', bits: ['left', 'right'], values: LFO_SHAPES };

  // Shared by the rhythmic basses and the arpeggiators.
  var RHYTHMIC = {
    top: '"Sharp" rhythmic LFO waveform',
    left: 'Rhythmic LFO waveform, first switch',
    right: 'Rhythmic LFO waveform, second switch',
    bl: 'LFO tempo × 1',
    bm: 'LFO tempo × 3/2',
    br: 'LFO tempo × 2'
  };
  var TRI_MONO = '3 (one per zone: 1–4, 5–8, 9–12)';
  var MONO = 'Mono, with smart glissando';
  var GYRO = 'X: note pitch. Y: Echo delay time.';

  var ALGORITHMS = [
    // Polyphonic
    [
      {
        name: 'Acoustic family',
        about: 'A family of sounds inspired by acoustic and electro-acoustic instruments: plucked, bowed, reed, hammered.',
        voices: '11',
        sea: 'LFO frequency', sun: 'Attack brightness',
        sensors: [PULL_DOWN, 'Depth of modulation by the 1st modulation oscillator', 'Depth of modulation by the 2nd modulation oscillator', 'Depth of "LYRA-style" modulation'],
        variation: {
          top: HOLD,
          left: 'Adds LFO modulation',
          right: 'Keyboard mode (switches the bottom row to the functions after the slash)',
          bl: 'Pitch variation for the 1st modulation oscillator (B) / Sitar',
          bm: 'Pitch variation for the 2nd modulation oscillator (C) / Crystal',
          br: 'HF harmonics / "Bell" mode for 1–12'
        }
      },
      {
        name: 'Distortion LPF',
        about: 'An ecstasy in the realm of distortion, embraced tightly by a resonance low-pass filter.',
        voices: '12 (2 in duophonic mode)',
        sea: 'LPF resonance', sun: 'Distortion gain',
        sensors: [PULL_DOWN + ' / transition to duophonic mode of 1–12', 'Depth of modulation by the 1st modulating oscillator', 'Depth of modulation by the 2nd modulating oscillator', 'Opens the LPF'],
        variation: {
          top: HOLD,
          left: 'Duophonic mono mode for 1–12',
          right: 'Feedback from the FX output into the distortion input',
          bl: 'Pitch variation for the 1st modulating oscillator (B)',
          bm: 'Pitch variation for the 2nd modulating oscillator (C)',
          br: 'HF harmonics'
        },
        note: 'Duophonic mode isolates the lowest note and merges the rest into one mono voice with a smart glissando.'
      },
      {
        name: 'Casiotone',
        about: 'The 80\'s sweet dreams, inspired by a small CASIOTONE synth.',
        voices: '8',
        sea: 'LFO frequency', sun: 'Wavetable selection',
        sensors: ['Chorus', 'Depth of LFO modulation of the wavetable selector', 'The filter\'s first component', 'The filter\'s second component'],
        variation: {
          top: HOLD,
          left: 'Filter resonance, less significant switch',
          right: 'Filter resonance, more significant switch',
          bl: '"Octave down" pitch variation for summing the wavetables',
          bm: 'Anti-aliasing',
          br: '"Fifth over two octaves down" pitch variation for summing the wavetables'
        },
        combos: [level('Filter resonance')]
      },
      {
        name: 'Saws & resonators',
        about: 'Warm rays of detuned saws through resonator prisms.',
        voices: '10',
        sea: 'Oscillator detune', sun: 'Shine',
        sensors: ['Sidechain-like mute', 'First resonator frequency', 'Second resonator frequency', 'Triangle → saw'],
        variation: {
          top: HOLD,
          left: 'Resonator excitation, less significant switch',
          right: 'Resonator excitation, more significant switch',
          bl: 'Wavefolder tuning variation',
          bm: 'Wavefolder tuning variation',
          br: 'Super Shine'
        },
        combos: [level('Resonator excitation')]
      },
      {
        name: 'Singing bowls',
        about: 'A realm of meditative singing bowls and bells.',
        voices: '10',
        sea: 'LFO frequency', sun: 'Distortion gain',
        sensors: ['Pitch down until full stop', 'Amplitude modulation by the LFO', 'Beyond good and evil', 'The Wheel of Samsara'],
        variation: {
          top: HOLD,
          left: 'Itchy nose',
          right: 'Global feedback from the FX output into the FM input',
          bl: 'Atonal harmonics',
          bm: 'Pitch variation for the harmonics',
          br: 'The edge of awareness'
        }
      },
      {
        name: 'Church organ',
        about: 'An exalted synthesis, inspired by church organs.',
        voices: '9',
        sea: 'Portamento', sun: 'Waveshaper drive',
        sensors: ['Pitchbender merging all notes into the lower one', 'Octave down', 'Octave up', 'Triangle → saw'],
        variation: {
          top: HOLD,
          left: 'FM from the FX output, less significant switch',
          right: 'FM from the FX output, more significant switch',
          bl: 'Waveshaper variation',
          bm: 'Waveshaper variation',
          br: 'Waveshaper on'
        },
        combos: [level('FM from the FX output')]
      },
      {
        name: 'FM wavefolder',
        about: 'A combination of FM + wavefolder + HPF in a feedback loop.',
        voices: '9',
        sea: 'LPF resonance / attack → HF harmonics', sun: 'Drive into the oscillator–wavefolder–HPF chain',
        sensors: ['Transition into duophonic mode', 'Depth of modulation by the modulating oscillator', 'Waveshape + feedback', 'HPF frequency'],
        variation: {
          top: HOLD,
          left: 'Dynamic LPF following the main envelope',
          right: 'Algorithm structure variation',
          bl: 'Pitch variation for the modulating oscillator',
          bm: 'Pitch variation for the modulating oscillator',
          br: 'Harmonics variation for the modulating oscillator'
        }
      },
      {
        name: 'Noise modulation',
        about: 'A synthesis mode prominently using the modulation of various parameters by noise.',
        voices: '6',
        sea: 'Depth of modulation by the modulating oscillator', sun: 'HF harmonics of the main oscillator',
        sensors: ['Octave-up pitchbender', 'Waveshaper', 'Noise transformer', 'Noise modulator'],
        variation: {
          top: HOLD,
          left: '"Bell" modulation, less significant switch',
          right: '"Bell" modulation, more significant switch',
          bl: 'Pitch variation for the modulating oscillator',
          bm: 'Pitch variation for the modulating oscillator',
          br: 'Oscillator harmonics variation'
        },
        combos: [level('"Bell" modulation')]
      }
    ],

    // Experimental
    [
      {
        name: 'Feedback',
        about: 'A unique oscillatorless algorithm: notes born from feedback, fed through bandpass filters and accumulated in delay lines.',
        voices: TRI_MONO,
        sea: 'Delay line length', sun: 'Delay line feedback',
        sensors: ['Sidechain-like mute', 'Waveshaper', 'Closes the LPF', 'Adds a sawtooth to the delay lines\' seed signal'],
        variation: {
          top: HOLD,
          left: 'Additional sustain in the delay lines',
          right: 'Mixes the FX output into the delay lines\' input',
          bl: 'Gyroscope works as a microphone picking up TERRA\'s body',
          bm: 'Waveshaper and LPF in the delay lines\' feedback',
          br: 'Waveshaper drive follows sensor velocity'
        },
        gyro: 'X: delay line time. Y: seed sawtooth frequency.',
        note: 'The FX processor runs as Reverb only here: the Echo memory is used for the delay lines.'
      },
      {
        name: 'Drum kit',
        about: 'A drum kit. Kick, snare and cymbals, all synthesized, no samples used.',
        voices: TRI_MONO,
        sea: 'Hi-hat decay', sun: 'Distortion gain',
        paramDecay: 'Kick decay', noteDecay: 'Snare decay',
        sensors: ['Mute', 'Kick pitchbend 1 octave down', 'Snare pitchbend 1 octave up', 'Hi-hat pitchbend 1 octave up'],
        variation: {
          top: 'Resonant filter with envelope on the snare',
          left: 'Kick pitch modulated by envelope',
          right: 'Cymbals pitch variation',
          bl: 'Kick drum attack',
          bm: 'Snare drum sound variation',
          br: 'Cymbals pitch variation'
        }
      },
      {
        name: 'Tri-mono FM',
        about: 'FM synthesis, with each of the three mono-groups working as a separate controllable operator inside the FM synthesis.',
        voices: TRI_MONO,
        sea: 'Vibrato frequency', sun: 'LPF resonance',
        sensors: ['Closes the LPF', 'HF harmonics for group 1', 'HF harmonics for group 2', 'HF harmonics for group 3'],
        variation: {
          top: 'FM structure. Off: 1 → 3, 2 → 3. On: 1 → 2 → 3',
          left: 'FM level, less significant switch',
          right: 'FM level, more significant switch',
          bl: 'Vibrato for group 1',
          bm: 'Vibrato for group 2',
          br: 'Vibrato for group 3'
        },
        combos: [level('FM level')]
      },
      {
        name: 'Tri-mono synths',
        about: 'Three mono-synthesizers controlled by a tri-monophonic keyboard.',
        voices: TRI_MONO,
        sea: 'Vibrato frequency', sun: 'LPF resonance',
        sensors: ['Closes the LPF', 'HF harmonics for group 1', 'HF harmonics for group 2', 'HF harmonics for group 3'],
        variation: {
          top: 'FM using the FX output as the source',
          left: 'Timbre switch for group 1',
          right: 'Timbre switch for group 2 (with the group 1 switch: group 3)',
          bl: 'Vibrato for group 1',
          bm: 'Vibrato for group 2',
          br: 'Vibrato for group 3'
        }
      },
      {
        name: 'Tri-mono rhythm',
        about: 'Three mono-synthesizers with rhythmic modulation, usable for a soundtrack to "The Draughtman\'s Contract 2095".',
        voices: TRI_MONO,
        sea: 'Rhythmic LFO tempo', sun: 'LPF resonance',
        sensors: ['Closes the LPF', 'Waveshaper drive', 'Triangle → saw', 'Depth of modulation by the rhythmic LFO'],
        variation: {
          top: RHYTHMIC.top,
          left: RHYTHMIC.left,
          right: RHYTHMIC.right,
          bl: 'Rhythm 2 : 1 : 0.5 across the groups',
          bm: 'Rhythm 1 : 1 : 1 across the groups',
          br: 'Rhythm 0.5 : 1 : 2 across the groups'
        },
        combos: [LFO_SHAPE]
      },
      {
        name: 'Three-operator FM',
        about: 'Three-operator FM synthesis with independent tuning of the modulating oscillators.',
        voices: '11',
        sea: 'Frequency of modulating oscillator 1', sun: 'Frequency of modulating oscillator 2',
        sensors: [PULL_DOWN, 'Level of modulation by oscillator 1', 'Level of modulation by oscillator 2', 'Depth of "LYRA-style" frequency modulation'],
        variation: {
          top: HOLD,
          left: 'FM structure. Off: 1 → main, 2 → main. On: 1 → 2 → main',
          right: 'Global feedback from the FX output into the FM input',
          bl: 'Waveform variation for modulating oscillator 1',
          bm: 'Waveform variation for modulating oscillator 2',
          br: 'Waveform variation for the main oscillator'
        }
      },
      {
        name: 'Gyroscope FM',
        about: 'FM madness controlled by the Gyroscope: the modulating oscillator frequencies follow the tilt of TERRA. With B and C on, take TERRA into your hands and tilt it.',
        voices: '11',
        sea: 'Depth of the Gyroscope\'s Z axis on the main oscillator frequency', sun: 'HF harmonics of the main oscillator',
        sensors: [PULL_DOWN, 'Level of modulation by oscillator 1', 'Level of modulation by oscillator 2', 'Depth of "LYRA-style" frequency modulation'],
        variation: {
          top: HOLD,
          left: 'FM structure. Off: 1 → main, 2 → main. On: 1 → 2 → main',
          right: 'Global feedback from the FX output into the FM input',
          bl: 'Waveform variation for modulating oscillator 1',
          bm: 'Waveform variation for modulating oscillator 2',
          br: 'Waveform variation for the main oscillator'
        },
        gyro: 'X: oscillator 1 frequency. Y: oscillator 2 frequency. Z: main oscillator frequency.'
      },
      {
        name: 'Soft PWM',
        about: 'A sunny afternoon bathed in rays of soft PWM modulation and octave iridescence.',
        voices: '11',
        sea: 'PWM LFO rate for the triangle wave', sun: 'PWM LFO rate for the square wave',
        sensors: ['Pitchbender pulling all notes to the lowest or highest one', 'Adds a square wave', 'Transitions up in octaves', 'Depth of PWM'],
        variation: {
          top: HOLD,
          left: 'Pitchbender (A) type. Off: pulls to the lowest note. On: to the highest',
          right: 'Distortion gain',
          bl: 'Waveshaper variation',
          bm: 'Waveshaper variation',
          br: 'Timbral attack'
        }
      }
    ],

    // Bass
    [
      {
        name: 'Fat FM bass',
        about: 'Fat FM bass with rhythmic LFO.',
        voices: MONO,
        sea: 'Rhythmic LFO tempo', sun: 'Attack brightness',
        sensors: ['Pitchbender, octave down', 'Harmonics 1', 'Harmonics 2', 'Depth of modulation by the rhythmic LFO'],
        variation: RHYTHMIC, combos: [LFO_SHAPE]
      },
      {
        name: 'Metallic FM bass',
        about: '"Metallic" FM bass with rhythmic LFO.',
        voices: MONO,
        sea: 'Rhythmic LFO tempo', sun: 'Attack brightness',
        sensors: ['Distortion + LPF', 'Mid-frequency harmonics', 'High-frequency harmonics', 'Depth of modulation by the rhythmic LFO'],
        variation: RHYTHMIC, combos: [LFO_SHAPE]
      },
      {
        name: 'Organ bass',
        about: 'Organ-like FM bass with additive synthesis.',
        voices: MONO,
        sea: 'Mid-frequency component level', sun: 'High-frequency component level',
        sensors: ['Pitchbender', 'Closes the LPF', 'HF harmonics', 'Reverb'],
        variation: {
          top: 'Bass drum component',
          left: 'Pitchbender (A) direction. Off: down. On: up',
          right: 'Raises the high-frequency component an octave',
          bl: 'Distortion',
          bm: 'Varies the mid-frequency component',
          br: 'Varies the high-frequency component'
        }
      },
      {
        name: 'Square bass',
        about: 'Wicked square-wave bass with a rhythmic LFO.',
        voices: MONO,
        sea: 'Rhythmic LFO tempo', sun: 'LPF frequency',
        sensors: ['Pitch "falling"', 'Pulse width', 'Volume envelope → LPF frequency', 'Depth of modulation by the rhythmic LFO'],
        variation: RHYTHMIC, combos: [LFO_SHAPE]
      },
      {
        name: 'Kick drum bass',
        about: '"Kick drum" bass with rhythmic LFO.',
        voices: MONO,
        sea: 'Rhythmic LFO tempo', sun: 'Bass drum attack',
        sensors: ['Pitch "falling"', 'Distortion', 'Fat harmonics', 'Depth of modulation by the rhythmic LFO'],
        variation: RHYTHMIC, combos: [LFO_SHAPE]
      },
      {
        name: 'Saw bass',
        about: 'A sawtooth-wave bass with a resonance LPF and distortion with rhythmic LFO.',
        voices: MONO,
        sea: 'Rhythmic LFO tempo', sun: 'LPF resonance',
        sensors: ['Noise modulation of the LPF frequency', 'Distortion', 'Opens the LPF', 'Depth of modulation by the rhythmic LFO'],
        variation: RHYTHMIC, combos: [LFO_SHAPE]
      },
      {
        name: 'Stereo saw bass',
        about: 'Stereo detuned saw bass with rhythmic LFO.',
        voices: MONO,
        sea: 'Rhythmic LFO tempo', sun: 'LPF resonance',
        sensors: ['Detune', 'Triangle → saw', 'Opens the LPF', 'Depth of modulation by the rhythmic LFO'],
        variation: RHYTHMIC, combos: [LFO_SHAPE]
      },
      {
        name: 'Detuned bass',
        about: 'A complex "detuned" bass with a multitude of parameters.',
        voices: MONO,
        sea: 'Detune', sun: 'Envelope amount on the FM feedback (with Envelope → FM feedback on)',
        sensors: ['Pitch down until full stop', 'Waveshaper', 'Closes the LPF', 'FM feedback'],
        variation: {
          top: 'Beat frequency across notes. Off: different. On: the same',
          left: 'LPF frequency in the FM feedback, less significant switch',
          right: 'LPF frequency in the FM feedback, more significant switch',
          bl: 'Harmonics variation 1',
          bm: 'Harmonics variation 2',
          br: 'Envelope → FM feedback'
        },
        combos: [level('LPF in the FM feedback')]
      }
    ],

    // Solo
    [
      {
        name: 'Organ arpeggiator',
        about: '"Organ" arpeggiator with noise modulation.',
        sea: 'Rhythmic LFO tempo', sun: 'Arpeggiator pattern',
        sensors: ['Octave-up pitchbender + noise modulation', 'Adds an octave down', 'Adds an octave up with harmonics', 'HF harmonics'],
        variation: RHYTHMIC, combos: [LFO_SHAPE]
      },
      {
        name: 'Synthi arpeggiator',
        about: '"Synthi" arpeggiator with noise modulation.',
        sea: 'Rhythmic LFO tempo', sun: 'Arpeggiator pattern',
        sensors: ['Noise modulation', 'Adds an octave down', 'Wavefolder', 'Triangle → saw'],
        variation: RHYTHMIC, combos: [LFO_SHAPE]
      },
      {
        name: 'Resonance arpeggiator',
        about: '"Resonance" arpeggiator with reverb.',
        sea: 'Rhythmic LFO tempo', sun: 'Arpeggiator pattern',
        sensors: ['Reverb', 'Adds an octave down', 'Opens the LPF', 'Triangle → saw'],
        variation: RHYTHMIC, combos: [LFO_SHAPE]
      },
      {
        name: 'Metallic arpeggiator',
        about: '"Metallic" arpeggiator with reverb and distortion.',
        sea: 'Rhythmic LFO tempo', sun: 'Arpeggiator pattern',
        sensors: ['Reverb + distortion', 'Modulating oscillator 1 an octave down', 'Modulating oscillator 2 an octave up', 'Depth of FM'],
        variation: RHYTHMIC, combos: [LFO_SHAPE]
      },
      {
        name: 'Soft Solo',
        about: 'A "Soft Solo" with shades of nostalgia for the lost faith in Cosmic Space... also with noise modulation and distortion.',
        voices: MONO,
        sea: 'Feedback from the FX output into the FM input', sun: 'Distortion drive',
        sensors: ['Noise modulation', 'Modulation by oscillator 1', 'Modulation by oscillator 2', 'Closes the LPF'],
        variation: {
          top: 'Odd tuning for the modulating oscillator frequencies',
          left: 'Modulating oscillator 1 an octave down',
          right: 'Modulating oscillator 2 an octave up',
          bl: 'Variation for modulating oscillator 1',
          bm: 'Second LPF (D sensor) after the FX',
          br: 'Variation for modulating oscillator 2'
        }
      },
      {
        name: 'LFO Solo',
        about: '"LFO Solo" with shades of faith in Cosmic Space restored! Also comes with detune and strange feedbacks.',
        voices: MONO,
        sea: 'LFO frequency', sun: 'Detune',
        sensors: ['Harmonics 1', 'Harmonics 2', 'Closes the LPF', 'FM feedback'],
        variation: {
          top: 'Beat frequency across notes. Off: different. On: the same',
          left: RHYTHMIC.left,
          right: RHYTHMIC.right,
          bl: 'LFO → LPF frequency',
          bm: 'LFO → FM feedback',
          br: 'LFO → pitch'
        },
        combos: [LFO_SHAPE]
      },
      {
        name: 'Electrons singing',
        about: '"Electrons singing" — a formant voice synthesizer.',
        voices: MONO + '; 5 in choir mode',
        sea: 'Vibrato frequency', sun: 'Age and gender of the electrons',
        sensors: ['Noise', 'Vowel 1', 'Vowel 2', 'La-la-la'],
        variation: {
          top: 'An old electronic military choir, with vibrato on Sea',
          left: 'Vowel 1 variation',
          right: 'Vowel 2 variation',
          bl: 'Doubling voice 1',
          bm: 'Doubling voice 2',
          br: 'Doubling voice 3'
        }
      },
      {
        name: 'Voder',
        about: '"Voder" is a reconstruction of the voice synthesizer created by Homer Dudley at Bell Labs in 1939.',
        sea: 'Vibrato frequency', sun: 'Voice pitch',
        sensors: ['Vibrato depth', 'Pitchbend down', 'Pitchbend up', 'Noise'],
        variation: {
          top: 'Voice source. Off: a relaxation generator. On: a model of vocal cords',
          left: 'Random modulation of the voice pitch',
          right: 'Raises the filter resonance',
          bl: 'Raises the filter\'s quality factor (Q)',
          bm: 'Growl',
          br: 'Doubling voice a fifth up'
        },
        ignoresTuning: '1–12 play a fixed filter bank here, so the keyboard tuning has no effect.',
        note: '1–12 play a fixed filter bank (1 staccato, 2–11 from 0–225 Hz up to 5400–7500 Hz, 12 trill consonant), so the keyboard tuning has no effect. The pitch shifter is not tunable here: single or neighbouring sensors give an octave, fifth, fourth or second up or down.'
      }
    ]
  ];

  function bitOf(position) {
    return 1 << BIT[position];
  }

  function decodeEngine(engine) {
    var group = ((engine >> BIT.left) & 1) | (((engine >> BIT.right) & 1) << 1);
    var index = ((engine >> BIT.bl) & 1) | (((engine >> BIT.bm) & 1) << 1) | (((engine >> BIT.br) & 1) << 2);
    return {
      group: group,
      index: index,
      lowRate: ((engine >> BIT.top) & 1) === 1,
      algorithm: ALGORITHMS[group][index]
    };
  }

  function encodeEngine(group, index, lowRate) {
    var e = 0;
    if (group & 1) e |= bitOf('left');
    if (group & 2) e |= bitOf('right');
    if (index & 1) e |= bitOf('bl');
    if (index & 2) e |= bitOf('bm');
    if (index & 4) e |= bitOf('br');
    if (lowRate) e |= bitOf('top');
    return e;
  }

  // Readout for a pair of switches that together pick one of four values.
  function comboValue(combo, variation) {
    var i = ((variation & bitOf(combo.bits[0])) ? 1 : 0) | ((variation & bitOf(combo.bits[1])) ? 2 : 0);
    return combo.values[i];
  }

  return {
    BIT: BIT,
    POSITIONS: POSITIONS,
    GROUPS: GROUPS,
    ALGORITHMS: ALGORITHMS,
    DEFAULT_GYRO: GYRO,
    bitOf: bitOf,
    decodeEngine: decodeEngine,
    encodeEngine: encodeEngine,
    comboValue: comboValue
  };
});

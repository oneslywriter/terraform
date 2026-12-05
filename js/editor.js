(function () {
  'use strict';

  var S = window.TerraSmp;
  var A = window.TerraAlgorithms;

  var SVG_NS = 'http://www.w3.org/2000/svg';

  // Where each triangle position sits, by bit: [column 0–4, row 0–2].
  var TRI_XY = [[0, 2], [1, 1], [2, 0], [3, 1], [4, 2], [2, 2]];
  var POSITION_NAMES = {
    top: 'Top', left: 'Middle left', right: 'Middle right',
    bl: 'Bottom left', bm: 'Bottom middle', br: 'Bottom right'
  };
  var ALL = 0x3f;
  var BOTTOM_ROW = A.bitOf('bl') | A.bitOf('bm') | A.bitOf('br');
  var MIDDLE_ROW = A.bitOf('left') | A.bitOf('right');
  var GROUP_LETTERS = ['P', 'E', 'B', 'S'];
  var NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

  // Pitch shifter banks sit on the left, top and right positions; the preset
  // number is read from the bottom row, left to right, least significant first.
  var SHIFTER_BANK_BITS = [A.BIT.left, A.BIT.top, A.BIT.right];
  var SHIFTER_PRESET_BITS = [A.BIT.bl, A.BIT.bm, A.BIT.br];
  // Combinations of the four pitch shifter sensors, fewest pressed first.
  var COMBO_ORDER = [0, 1, 2, 4, 8, 3, 6, 12, 5, 10, 9, 7, 11, 13, 14, 15];

  // Bank numbers 1–6 in display order, as storage indices.
  var BANK_ROWS = [];
  S.BANK_NUMBER.forEach(function (n, i) { BANK_ROWS[n - 1] = i; });

  var state = {
    mem: S.emptyMemory(),
    saved: S.emptyMemory(),
    bank: 0,
    slot: 0,
    sBank: 0,
    sPreset: 0,
    clip: null,
    sClip: null,
    image: null,
    checksumSpan: null,
    fileName: null
  };

  var ui = {};


  //
  // Small helpers
  //

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (var i = 2; i < arguments.length; ++i) add(e, arguments[i]);
    return e;
  }

  function add(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) child.forEach(function (c) { add(parent, c); });
    else parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }

  function svg(tag, attrs) {
    var e = document.createElementNS(SVG_NS, tag);
    for (var k in attrs || {}) {
      if (k === 'text') e.textContent = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    return e;
  }

  function trim(x, digits) {
    return String(Number(x.toFixed(digits)));
  }

  function clamp(x, lo, hi) {
    return Math.max(lo, Math.min(hi, x));
  }

  function plural(n, word) {
    return n + ' ' + word + (n === 1 ? '' : 's');
  }

  // Best rational approximation of x within ±eps (Stern–Brocot search).
  function toFraction(x, eps) {
    if (!isFinite(x) || x <= 0) return { num: 0, den: 1 };
    var numL = 0, denL = 1, numU = 1, denU = 0;
    for (var guard = 0; guard < 64; ++guard) {
      var n = Math.floor((numL - (x - eps) * denL) / ((x - eps) * denU - numU));
      numL += n * numU;
      denL += n * denU;
      var m = Math.floor((numU - (x + eps) * denU) / ((x + eps) * denL - numL));
      numU += m * numL;
      denU += m * denL;
      if (n <= 0 && m <= 0) break;
    }
    return { num: numL + numU, den: denL + denU };
  }

  function fractionOfOctaves(x) {
    var sign = x < 0 ? -1 : 1;
    var f = toFraction(Math.abs(x), 0.0004);
    if (Math.abs(x) < 0.0002) return { num: 0, den: 1 };
    return { num: sign * f.num, den: f.den };
  }


  //
  // State access
  //

  function patch() { return state.mem.patches[state.bank][state.slot]; }
  function shifter() { return state.mem.shifters[state.sBank][state.sPreset]; }

  function patchDirty(b, s) {
    return !S.samePatch(state.mem.patches[b][s], state.saved.patches[b][s]);
  }

  function shifterDirty(b, s) {
    return !S.sameShifter(state.mem.shifters[b][s], state.saved.shifters[b][s]);
  }

  function dirtyCount() {
    var n = 0;
    for (var b = 0; b < S.BANKS; ++b) for (var s = 0; s < S.SLOTS; ++s) if (patchDirty(b, s)) ++n;
    for (b = 0; b < S.SHIFTER_BANKS; ++b) for (s = 0; s < S.SHIFTER_PRESETS; ++s) if (shifterDirty(b, s)) ++n;
    return n;
  }

  function patchLabel(b, s) {
    return 'Bank ' + S.BANK_NUMBER[b] + ' · ' + S.slotName(s);
  }

  function shifterLabel(b, p) {
    return 'Bank ' + (b + 1) + ' · Preset ' + (p + 1);
  }

  function algorithmOf(p) {
    return A.decodeEngine(p.engine);
  }

  function followShifter() {
    var p = patch();
    if (p && p.shifterBank < S.SHIFTER_BANKS) {
      state.sBank = p.shifterBank;
      state.sPreset = p.shifterPreset;
    }
  }

  function setStatus(message, problem) {
    ui.status.textContent = message;
    ui.status.classList.toggle('problem', !!problem);
  }


  //
  // Triangles
  //

  function miniTri(bits, mask, label) {
    var s = svg('svg', { viewBox: '0 0 20 12', class: 'mini' });
    if (label) {
      s.setAttribute('role', 'img');
      s.setAttribute('aria-label', label);
    } else {
      s.setAttribute('aria-hidden', 'true');
    }
    TRI_XY.forEach(function (xy, bit) {
      var m = 1 << bit;
      s.appendChild(svg('circle', {
        cx: 2 + xy[0] * 4, cy: 2 + xy[1] * 4, r: 1.7,
        class: !(mask & m) ? 'na' : (bits & m) ? 'on' : 'off'
      }));
    });
    return s;
  }

  function makeTri(label, onToggle, small) {
    var box = el('div', { class: 'tri' + (small ? ' small' : ''), role: 'group', 'aria-label': label });
    var inner = el('div', { class: 'tri-inner' });
    box.appendChild(inner);
    box.dots = TRI_XY.map(function (xy, bit) {
      var d = el('button', {
        type: 'button',
        class: 'dot',
        style: 'left:' + xy[0] * 25 + '%;top:' + xy[1] * 50 + '%',
        'aria-pressed': 'false',
        onclick: function () { onToggle(bit); }
      });
      inner.appendChild(d);
      return d;
    });
    return box;
  }

  function setTri(box, bits, labels) {
    box.dots.forEach(function (d, bit) {
      var on = (bits & (1 << bit)) !== 0;
      d.classList.toggle('on', on);
      d.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (labels) d.setAttribute('aria-label', labels[bit]);
    });
  }


  //
  // Building the page
  //

  function buildPatchGrid() {
    var table = $('patch-grid');
    var head = el('tr', null, el('th', { scope: 'col' }, el('span', { class: 'visually-hidden', text: 'Bank' })));
    for (var s = 0; s < S.SLOTS; ++s) head.appendChild(el('th', { scope: 'col', text: S.slotName(s) }));
    table.appendChild(el('thead', null, head));

    var body = el('tbody');
    ui.patchCells = [];
    BANK_ROWS.forEach(function (b, row) {
      var tr = el('tr', null, el('th', { scope: 'row' }, miniTri(1 << row, ALL), 'Bank ' + (row + 1)));
      ui.patchCells[b] = [];
      for (var s = 0; s < S.SLOTS; ++s) {
        var cell = el('button', {
          type: 'button', class: 'cell',
          'data-row': row, 'data-col': s,
          onclick: selectPatchFromGrid.bind(null, b, s)
        });
        ui.patchCells[b][s] = cell;
        tr.appendChild(el('td', null, cell));
      }
      body.appendChild(tr);
    });
    table.appendChild(body);
    table.addEventListener('keydown', gridKeys.bind(null, function (row, col) {
      return ui.patchCells[BANK_ROWS[row]] && ui.patchCells[BANK_ROWS[row]][col];
    }));
  }

  function buildShifterGrid() {
    var table = $('shifter-grid');
    var head = el('tr', null, el('th', { scope: 'col' }, el('span', { class: 'visually-hidden', text: 'Bank' })));
    for (var p = 0; p < S.SHIFTER_PRESETS; ++p) head.appendChild(el('th', { scope: 'col', text: String(p + 1) }));
    table.appendChild(el('thead', null, head));

    var body = el('tbody');
    ui.shifterCells = [];
    var topThree = MIDDLE_ROW | A.bitOf('top');
    for (var b = 0; b < S.SHIFTER_BANKS; ++b) {
      var tr = el('tr', null, el('th', { scope: 'row' }, miniTri(1 << SHIFTER_BANK_BITS[b], topThree), 'Bank ' + (b + 1)));
      ui.shifterCells[b] = [];
      for (p = 0; p < S.SHIFTER_PRESETS; ++p) {
        var cell = el('button', {
          type: 'button', class: 'cell',
          'data-row': b, 'data-col': p,
          onclick: selectShifter.bind(null, b, p)
        });
        ui.shifterCells[b][p] = cell;
        tr.appendChild(el('td', null, cell));
      }
      body.appendChild(tr);
    }
    table.appendChild(body);
    table.addEventListener('keydown', gridKeys.bind(null, function (row, col) {
      return ui.shifterCells[row] && ui.shifterCells[row][col];
    }));
  }

  function gridKeys(cellAt, ev) {
    var t = ev.target;
    if (!t.classList.contains('cell')) return;
    var row = +t.getAttribute('data-row'), col = +t.getAttribute('data-col');
    var moves = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    var mv = moves[ev.key];
    if (!mv) return;
    var next = cellAt(row + mv[0], col + mv[1]);
    if (!next) return;
    ev.preventDefault();
    next.click();
    next.focus();
  }

  function buildMatrix() {
    var table = $('matrix');
    var head = el('tr', null, el('th', { scope: 'col' }, el('span', { class: 'visually-hidden', text: 'Bottom row' })));
    A.GROUPS.forEach(function (g, gi) {
      var bits = (gi & 1 ? A.bitOf('left') : 0) | (gi & 2 ? A.bitOf('right') : 0);
      head.appendChild(el('th', { scope: 'col', title: g.about }, miniTri(bits, MIDDLE_ROW), el('span', { text: g.name })));
    });
    table.appendChild(el('thead', null, head));

    var body = el('tbody');
    ui.matrix = [];
    for (var i = 0; i < 8; ++i) {
      var bits = (i & 1 ? A.bitOf('bl') : 0) | (i & 2 ? A.bitOf('bm') : 0) | (i & 4 ? A.bitOf('br') : 0);
      var tr = el('tr', null, el('th', { scope: 'row' }, miniTri(bits, BOTTOM_ROW, 'Algorithm ' + (i + 1))));
      ui.matrix[i] = [];
      for (var g = 0; g < 4; ++g) {
        var alg = A.ALGORITHMS[g][i];
        var btn = el('button', {
          type: 'button', class: 'algo-pick', title: alg.about,
          'aria-pressed': 'false',
          onclick: pickAlgorithm.bind(null, g, i)
        }, alg.name);
        ui.matrix[i][g] = btn;
        tr.appendChild(el('td', null, btn));
      }
      body.appendChild(tr);
    }
    table.appendChild(body);

    ui.engineTri = makeTri('Engine code', function (bit) {
      editPatch(function (p) { p.engine ^= 1 << bit; });
    });
    $('engine-tri').appendChild(ui.engineTri);
  }

  function buildVariation() {
    ui.variationTri = makeTri('Variation', toggleVariation);
    $('variation-tri').appendChild(ui.variationTri);

    var list = $('variation-list');
    ui.variationRows = {};
    A.POSITIONS.forEach(function (pos) {
      var bit = A.BIT[pos];
      var input = el('input', { type: 'checkbox', class: 'visually-hidden' });
      input.addEventListener('change', function () { toggleVariation(bit); });
      var led = el('span', { class: 'led', 'aria-hidden': 'true' });
      var text = el('span', { class: 'text' });
      var li = el('li', null, el('label', null,
        input, led,
        miniTri(1 << bit, ALL),
        el('span', null, el('span', { class: 'pos', text: POSITION_NAMES[pos] }), text)));
      ui.variationRows[pos] = { li: li, input: input, led: led, text: text };
      list.appendChild(li);

      var dot = ui.variationTri.dots[bit];
      function on() { li.classList.add('hl'); dot.classList.add('hl'); }
      function off() { li.classList.remove('hl'); dot.classList.remove('hl'); }
      li.addEventListener('mouseenter', on);
      li.addEventListener('mouseleave', off);
      dot.addEventListener('mouseenter', on);
      dot.addEventListener('mouseleave', off);
      input.addEventListener('focus', on);
      input.addEventListener('blur', off);
    });
    // The list is the accessible control; the triangle mirrors it.
    ui.variationTri.setAttribute('aria-hidden', 'true');
    ui.variationTri.dots.forEach(function (d) { d.tabIndex = -1; });
  }

  function buildKnobs() {
    ui.knobs = {};
    ['paramDecay', 'noteDecay', 'sea', 'sun', 'fxTime', 'fxMix'].forEach(function (key) {
      var input = $('k-' + key);
      input.addEventListener('input', function () {
        editPatch(function (p) { p[key] = input.valueAsNumber; });
      });
      ui.knobs[key] = { input: input, out: $('o-' + key), fn: $('fn-' + key) };
    });

    $('k-echo').addEventListener('change', function (ev) {
      editPatch(function (p) { p.echo = ev.target.checked; });
    });

    var steps = $('k-gyro');
    ui.gyro = [];
    for (var v = 0; v <= 6; ++v) {
      var r = el('input', { type: 'radio', name: 'gyro', value: v, 'aria-label': 'Sensitivity ' + v });
      r.addEventListener('change', function (ev) {
        var value = +ev.target.value;
        editPatch(function (p) { p.gyro = value; });
      });
      ui.gyro[v] = r;
      steps.appendChild(el('label', null, r, el('span', { 'aria-hidden': 'true', text: String(v) })));
    }
  }

  function buildTuning() {
    var ref = $('t-ref');
    for (var i = 0; i < S.SENSORS; ++i) {
      ref.appendChild(el('option', { value: i, selected: i === 0 }, 'sensor ' + (i + 1)));
    }

    var table = $('tuning-table');
    table.appendChild(el('thead', null,
      el('tr', null,
        el('th', { rowspan: 2, scope: 'col', text: 'Sensor' }),
        el('th', { rowspan: 2, scope: 'col', text: 'Octave' }),
        el('th', { rowspan: 2, scope: 'col', text: 'Note' }),
        el('th', { colspan: 2, scope: 'colgroup', class: 'span', text: 'Fine tune' }),
        el('th', { rowspan: 2, scope: 'col', text: 'Hz' }),
        el('th', { colspan: 3, scope: 'colgroup', class: 'span', text: 'Ratio to reference' })),
      el('tr', null,
        el('th', { scope: 'col', text: 'steps' }),
        el('th', { scope: 'col', text: 'cents' }),
        el('th', { scope: 'col', text: 'decimal' }),
        el('th', { scope: 'col', text: 'fraction' }),
        el('th', { scope: 'col', text: 'octaves' }))));

    var body = el('tbody');
    ui.tuning = [];
    for (i = 0; i < S.SENSORS; ++i) {
      var name = 'Sensor ' + (i + 1);
      var r = {
        octave: el('input', { type: 'number', class: 'octave', min: 0, max: 10, step: 1, 'aria-label': name + ' octave' }),
        note: el('select', { 'aria-label': name + ' note' }),
        fine: el('input', { type: 'number', class: 'fine', min: -128, max: 127, step: 1, 'aria-label': name + ' fine tune steps' }),
        cents: el('input', { type: 'number', class: 'cents free', min: -100, max: 100, step: 'any', 'aria-label': name + ' fine tune cents' }),
        flip: el('button', { type: 'button', class: 'button flip', title: 'Same pitch, spelled from the neighbouring semitone', 'aria-label': name + ': respell from the neighbouring semitone', text: '±' }),
        hz: el('input', { type: 'number', class: 'hz free', min: 10, max: 40000, step: 'any', 'aria-label': name + ' frequency in hertz' }),
        dec: el('input', { type: 'number', class: 'dec free', min: 0, step: 'any', 'aria-label': name + ' ratio, decimal' }),
        num: el('input', { type: 'number', class: 'frac free', min: 1, step: 1, 'aria-label': name + ' ratio numerator' }),
        den: el('input', { type: 'number', class: 'frac free', min: 1, step: 1, 'aria-label': name + ' ratio denominator' }),
        lnum: el('input', { type: 'number', class: 'frac free', step: 1, 'aria-label': name + ' octaves numerator' }),
        lden: el('input', { type: 'number', class: 'frac free', min: 1, step: 1, 'aria-label': name + ' octaves denominator' })
      };
      NOTE_NAMES.forEach(function (n, k) { r.note.appendChild(el('option', { value: k, text: n })); });
      r.row = el('tr', null,
        el('th', { scope: 'row', text: String(i + 1) }),
        el('td', null, r.octave),
        el('td', null, r.note),
        el('td', null, r.fine),
        el('td', null, r.cents, r.flip),
        el('td', null, r.hz),
        el('td', null, r.dec),
        el('td', null, r.num, el('span', { class: 'sep', text: ':' }), r.den),
        el('td', null, r.lnum, el('span', { class: 'sep', text: '/' }), r.lden));
      body.appendChild(r.row);
      wireSensor(r, i);
      ui.tuning[i] = r;
    }
    table.appendChild(body);
  }

  function buildShifterTable() {
    var table = $('shifter-table');
    table.appendChild(el('thead', null,
      el('tr', null,
        el('th', { rowspan: 2, scope: 'col', text: 'Pressed' }),
        el('th', { rowspan: 2, scope: 'col', text: 'Semitones' }),
        el('th', { colspan: 2, scope: 'colgroup', class: 'span', text: 'Fine tune' }),
        el('th', { colspan: 3, scope: 'colgroup', class: 'span', text: 'Interval' })),
      el('tr', null,
        el('th', { scope: 'col', text: 'steps' }),
        el('th', { scope: 'col', text: 'cents' }),
        el('th', { scope: 'col', text: 'decimal' }),
        el('th', { scope: 'col', text: 'fraction' }),
        el('th', { scope: 'col', text: 'octaves' }))));

    var body = el('tbody');
    ui.shifter = [];
    COMBO_ORDER.forEach(function (c) {
      var pattern = '';
      var dots = el('span', { class: 'combo', 'aria-hidden': 'true' });
      for (var k = 3; k >= 0; --k) {
        var on = (c >> k) & 1;
        pattern += on ? '1' : '0';
        dots.appendChild(el('i', { class: on ? 'on' : '' }));
      }
      var name = c === 0 ? 'Nothing pressed' : 'Combination ' + pattern;
      var r = {
        semi: el('input', { type: 'number', class: 'fine', min: -128, max: 127, step: 1, 'aria-label': name + ' semitones' }),
        fine: el('input', { type: 'number', class: 'fine', min: -128, max: 127, step: 1, 'aria-label': name + ' fine tune steps' }),
        cents: el('input', { type: 'number', class: 'cents free', min: -100, max: 100, step: 'any', 'aria-label': name + ' fine tune cents' }),
        flip: el('button', { type: 'button', class: 'button flip', title: 'Same interval, spelled from the neighbouring semitone', 'aria-label': name + ': respell from the neighbouring semitone', text: '±' }),
        dec: el('input', { type: 'number', class: 'dec free', min: 0, step: 'any', 'aria-label': name + ' interval, decimal' }),
        num: el('input', { type: 'number', class: 'frac free', min: 1, step: 1, 'aria-label': name + ' interval numerator' }),
        den: el('input', { type: 'number', class: 'frac free', min: 1, step: 1, 'aria-label': name + ' interval denominator' }),
        lnum: el('input', { type: 'number', class: 'frac free', step: 1, 'aria-label': name + ' octaves numerator' }),
        lden: el('input', { type: 'number', class: 'frac free', min: 1, step: 1, 'aria-label': name + ' octaves denominator' })
      };
      body.appendChild(el('tr', null,
        el('th', { scope: 'row', title: name }, dots, el('span', { class: 'visually-hidden', text: name })),
        el('td', null, r.semi),
        el('td', null, r.fine),
        el('td', null, r.cents, r.flip),
        el('td', null, r.dec),
        el('td', null, r.num, el('span', { class: 'sep', text: ':' }), r.den),
        el('td', null, r.lnum, el('span', { class: 'sep', text: '/' }), r.lden)));
      wireCombo(r, c);
      ui.shifter[c] = r;
    });
    table.appendChild(body);
  }

  function buildShifterRef() {
    ui.refTri = makeTri('Pitch shifter used by this preset', function (bit) {
      editPatch(function (p) {
        var bank = SHIFTER_BANK_BITS.indexOf(bit);
        if (bank >= 0) p.shifterBank = bank;
        var k = SHIFTER_PRESET_BITS.indexOf(bit);
        if (k >= 0) p.shifterPreset ^= 1 << k;
      });
      followShifter();
      render();
    }, true);
    $('ref-tri').appendChild(ui.refTri);
  }


  //
  // Editing
  //

  function editPatch(fn, skip) {
    var p = patch();
    if (!p) return;
    fn(p);
    render(skip);
  }

  function editShifter(fn, skip) {
    var s = shifter();
    if (!s) return;
    fn(s);
    render(skip);
  }

  function pickAlgorithm(group, index) {
    editPatch(function (p) {
      p.engine = A.encodeEngine(group, index, algorithmOf(p).lowRate);
    });
  }

  function toggleVariation(bit) {
    editPatch(function (p) { p.variation ^= 1 << bit; });
  }

  function referenceSensor(i) {
    var ref = +ui.ref.value;
    return ref < 0 ? (i + S.SENSORS - 1) % S.SENSORS : ref;
  }

  function a4() {
    var v = ui.a4.valueAsNumber;
    return ui.a4.validity.valid && v > 0 ? v : 440;
  }

  function setSensorRatio(i, ratioToA4, skip) {
    var pitch = isFinite(ratioToA4) && ratioToA4 > 0 ? S.ratioToPitch(ratioToA4, 57, 0, 127) : null;
    if (!pitch) {
      setStatus('That pitch is outside what a sensor can hold (C0 to G10).', true);
      render();
      return;
    }
    editPatch(function (p) {
      p.semitone[i] = pitch.semitone;
      p.fineTune[i] = pitch.fineTune;
    }, skip);
  }

  function wireSensor(r, i) {
    function guard(fn) {
      return function (ev) {
        if (!ev.target.validity.valid) { render(); return; }
        fn(ev);
      };
    }

    function primary(ev) {
      var semitone = r.octave.valueAsNumber * 12 + +r.note.value;
      if (!(semitone >= 0 && semitone <= 127) || isNaN(r.fine.valueAsNumber)) { render(); return; }
      editPatch(function (p) {
        p.semitone[i] = semitone;
        p.fineTune[i] = clamp(Math.round(r.fine.valueAsNumber), -128, 127);
      }, ev.target);
    }

    r.octave.addEventListener('change', guard(primary));
    r.note.addEventListener('change', primary);
    r.fine.addEventListener('change', guard(primary));

    r.cents.addEventListener('change', guard(function (ev) {
      editPatch(function (p) {
        p.fineTune[i] = S.ratioToFine(Math.pow(2, ev.target.valueAsNumber / 1200));
      }, ev.target);
    }));

    r.flip.addEventListener('click', function () {
      editPatch(function (p) {
        if (p.fineTune[i] >= 0 && p.semitone[i] < 127) {
          p.semitone[i] += 1;
          p.fineTune[i] -= 128;
        } else if (p.fineTune[i] < 0 && p.semitone[i] > 0) {
          p.semitone[i] -= 1;
          p.fineTune[i] += 128;
        }
      });
    });

    r.hz.addEventListener('change', guard(function (ev) {
      setSensorRatio(i, ev.target.valueAsNumber / a4(), ev.target);
    }));

    function relative(ratio, target) {
      var p = patch(), ref = referenceSensor(i);
      setSensorRatio(i, ratio * S.sensorRatio(p.semitone[ref], p.fineTune[ref]), target);
    }

    r.dec.addEventListener('change', guard(function (ev) {
      relative(ev.target.valueAsNumber, ev.target);
    }));
    wirePair(r.num, r.den, function () {
      relative(r.num.valueAsNumber / r.den.valueAsNumber, null);
    });
    wirePair(r.lnum, r.lden, function () {
      relative(Math.pow(2, r.lnum.valueAsNumber / r.lden.valueAsNumber), null);
    });
  }

  function setComboRatio(c, ratio, skip) {
    var pitch = isFinite(ratio) && ratio > 0 ? S.ratioToPitch(ratio, 0, -128, 127) : null;
    if (!pitch) {
      setStatus('That interval is outside what the pitch shifter can hold (about ±10 octaves).', true);
      render();
      return;
    }
    editShifter(function (s) {
      s.semitone[c] = pitch.semitone;
      s.fineTune[c] = pitch.fineTune;
    }, skip);
  }

  function wireCombo(r, c) {
    function guard(fn) {
      return function (ev) {
        if (!ev.target.validity.valid) { render(); return; }
        fn(ev);
      };
    }

    function primary(ev) {
      editShifter(function (s) {
        s.semitone[c] = clamp(Math.round(r.semi.valueAsNumber), -128, 127);
        s.fineTune[c] = clamp(Math.round(r.fine.valueAsNumber), -128, 127);
      }, ev.target);
    }

    r.semi.addEventListener('change', guard(primary));
    r.fine.addEventListener('change', guard(primary));

    r.cents.addEventListener('change', guard(function (ev) {
      editShifter(function (s) {
        s.fineTune[c] = S.ratioToFine(Math.pow(2, ev.target.valueAsNumber / 1200));
      }, ev.target);
    }));

    r.flip.addEventListener('click', function () {
      editShifter(function (s) {
        if (s.fineTune[c] >= 0 && s.semitone[c] < 127) {
          s.semitone[c] += 1;
          s.fineTune[c] -= 128;
        } else if (s.fineTune[c] < 0 && s.semitone[c] > -128) {
          s.semitone[c] -= 1;
          s.fineTune[c] += 128;
        }
      });
    });

    r.dec.addEventListener('change', guard(function (ev) {
      setComboRatio(c, ev.target.valueAsNumber, ev.target);
    }));
    wirePair(r.num, r.den, function () {
      setComboRatio(c, r.num.valueAsNumber / r.den.valueAsNumber, null);
    });
    wirePair(r.lnum, r.lden, function () {
      setComboRatio(c, Math.pow(2, r.lnum.valueAsNumber / r.lden.valueAsNumber), null);
    });
  }

  // A fraction is one value typed into two boxes: apply it on Enter or when
  // focus leaves the pair, never half-way through.
  function wirePair(a, b, commit) {
    function changed() {
      return a.value !== a.dataset.shown || b.value !== b.dataset.shown;
    }
    function apply() {
      if (!changed()) return;
      if (!a.validity.valid || !b.validity.valid || a.value === '' || b.value === '') {
        setStatus('Enter a fraction with whole numbers, for example 3 and 2.', true);
        render();
        return;
      }
      commit();
    }
    [a, b].forEach(function (input) {
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') apply();
      });
      input.addEventListener('focusout', function (ev) {
        if (ev.relatedTarget !== a && ev.relatedTarget !== b) apply();
      });
    });
  }

  function transpose(semis) {
    var p = patch();
    if (!p) return;
    for (var i = 0; i < S.SENSORS; ++i) {
      var t = p.semitone[i] + semis;
      if (t < 0 || t > 127) {
        setStatus('Can’t transpose: a sensor would leave the range C0–G10.', true);
        return;
      }
    }
    editPatch(function (q) {
      for (var j = 0; j < S.SENSORS; ++j) q.semitone[j] += semis;
    });
  }


  //
  // Memory actions
  //

  function selectPatchFromGrid(b, s) {
    state.bank = b;
    state.slot = s;
    followShifter();
    render();
  }

  function selectShifter(b, p) {
    state.sBank = b;
    state.sPreset = p;
    render();
  }

  // Asks before anything unexported is thrown away. The dialog is modal, so
  // nothing else changes until it is answered; `then` runs on yes.
  function ask(question, yes, then) {
    ui.askText.textContent = question;
    ui.askYes.textContent = yes;
    ui.ask.returnValue = '';
    ui.ask.onclose = function () {
      if (ui.ask.returnValue === 'yes') then();
    };
    ui.ask.showModal();
  }

  function askLoss(what, yes, then) {
    ask(what + ' has changes that haven’t been exported. ' + yes + ' anyway?', yes, then);
  }

  // Actions that replace the selected slot, and the word for doing so.
  var REPLACING = { paste: 'Replace', init: 'Replace', clear: 'Clear' };

  function patchAction(name, sure) {
    var b = state.bank, s = state.slot;
    var row = state.mem.patches[b];
    var cur = row[s];
    var clip = state.clip;
    var src = clip ? state.mem.patches[clip.bank][clip.slot] : null;
    var here = patchLabel(b, s);

    if (!sure && REPLACING[name] && cur && patchDirty(b, s) && (clip || name !== 'paste')) {
      askLoss(here, REPLACING[name], function () { patchAction(name, true); });
      return;
    }

    switch (name) {
      case 'export':
        if (!cur) return;
        var file = S.patchFileName(b, s), copy = S.clonePatch(cur);
        save(S.patchFile(cur), file, function (note) {
          state.saved.patches[b][s] = copy;
          setStatus('Exported ' + here + ' as ' + file + '.' + note);
          render();
        });
        return;

      case 'copy':
        if (!cur) return;
        state.clip = { bank: b, slot: s };
        setStatus('Copied ' + here + '.');
        break;

      case 'paste':
        if (!clip) return;
        row[s] = S.clonePatch(src);
        followShifter();
        break;

      case 'paste-sound':
        if (!cur || !src) return;
        S.copySound(cur, src);
        followShifter();
        break;

      case 'paste-tuning':
        if (!cur || !src) return;
        S.copyTuning(cur, src);
        break;

      case 'swap':
        if (!clip) return;
        state.mem.patches[clip.bank][clip.slot] = cur;
        row[s] = src;
        followShifter();
        setStatus('Swapped ' + here + ' with ' + patchLabel(clip.bank, clip.slot) + '.');
        break;

      case 'move':
        if (!clip || clip.bank !== b || clip.slot === s) return;
        var moving = row[clip.slot];
        var dir = s > clip.slot ? 1 : -1;
        for (var i = clip.slot; i !== s; i += dir) row[i] = row[i + dir];
        row[s] = moving;
        setStatus('Moved ' + patchLabel(b, clip.slot) + ' to ' + S.slotName(s) + ', shifting the presets in between.');
        state.clip = { bank: b, slot: s };
        followShifter();
        break;

      case 'revert':
        row[s] = S.clonePatch(state.saved.patches[b][s]);
        followShifter();
        break;

      case 'clear':
        row[s] = null;
        break;

      case 'init':
        row[s] = S.newPatch();
        followShifter();
        break;
    }
    render();
  }

  function shifterAction(name, sure) {
    var b = state.sBank, p = state.sPreset;
    var row = state.mem.shifters[b];
    var cur = row[p];
    var clip = state.sClip;
    var src = clip ? state.mem.shifters[clip.bank][clip.preset] : null;
    var here = 'Pitch shifter ' + shifterLabel(b, p);

    if (!sure && REPLACING[name] && cur && shifterDirty(b, p) && (clip || name !== 'paste')) {
      askLoss(here, REPLACING[name], function () { shifterAction(name, true); });
      return;
    }

    switch (name) {
      case 'export':
        if (!cur) return;
        var file = S.shifterFileName(b, p), copy = S.cloneShifter(cur);
        save(S.shifterFile(cur), file, function (note) {
          state.saved.shifters[b][p] = copy;
          setStatus('Exported ' + here.toLowerCase() + ' as ' + file + '.' + note);
          render();
        });
        return;

      case 'copy':
        if (!cur) return;
        state.sClip = { bank: b, preset: p };
        setStatus('Copied ' + here.toLowerCase() + '.');
        break;

      case 'paste':
        if (!clip) return;
        row[p] = S.cloneShifter(src);
        break;

      case 'swap':
        if (!clip) return;
        state.mem.shifters[clip.bank][clip.preset] = cur;
        row[p] = src;
        break;

      case 'revert':
        row[p] = S.cloneShifter(state.saved.shifters[b][p]);
        break;

      case 'clear':
        row[p] = null;
        break;

      case 'init':
        row[p] = S.newShifter();
        break;

      case 'just':
        if (!cur) return;
        for (var c = 0; c < S.SHIFTER_COMBOS; ++c) {
          cur.fineTune[c] = S.JUST_FINE[((cur.semitone[c] % 12) + 12) % 12];
        }
        break;

      case 'use':
        var pt = patch();
        if (!pt) return;
        pt.shifterBank = b;
        pt.shifterPreset = p;
        break;
    }
    render();
  }

  function tuningAction(name) {
    var p = patch();
    if (!p) return;
    switch (name) {
      case 'revert':
        var saved = state.saved.patches[state.bank][state.slot];
        if (saved) S.copyTuning(p, saved);
        break;
      case 'reset':
        for (var i = 0; i < S.SENSORS; ++i) {
          p.semitone[i] = 48 + i;
          p.fineTune[i] = 0;
        }
        break;
      case 'just':
        var tonic = +ui.ref.value;
        if (tonic < 0) return;
        for (i = 0; i < S.SENSORS; ++i) {
          p.fineTune[i] = S.JUST_FINE[(p.semitone[i] - p.semitone[tonic] + 132) % 12];
        }
        break;
    }
    render();
  }


  //
  // Files
  //

  // Saves through the browser's downloads, unless the page around the editor
  // supplies window.terraSave(name, bytes): a promise that resolves to true,
  // or to a sentence to add to the status, once the file is saved, and to
  // false if saving was cancelled. `done` gets that sentence.
  function save(buffer, name, done) {
    var custom = window.terraSave;
    if (typeof custom === 'function') {
      Promise.resolve(custom(name, new Uint8Array(buffer))).then(function (result) {
        if (result === false) setStatus(name + ' wasn’t saved.');
        else done(typeof result === 'string' ? ' ' + result : '');
      }, function (e) {
        setStatus(name + ' couldn’t be saved' + (e && e.message ? ': ' + e.message + '.' : '.'), true);
      });
      return;
    }
    var url = URL.createObjectURL(new Blob([buffer], { type: 'application/octet-stream' }));
    var a = el('a', { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    done('');
  }

  function openFile(file) {
    if (!file) return;
    if (file.size > 1 << 20) {
      setStatus(file.name + ' is too large to be a TERRA .smp file.', true);
      return;
    }
    file.arrayBuffer().then(function (buf) {
      importBuffer(buf, file.name, false);
    }, function () {
      setStatus(file.name + ' could not be read.', true);
    });
  }

  function importBuffer(buf, name, sure) {
    var r;
    try {
      r = S.readFile(buf);
    } catch (e) {
      if (!(e instanceof S.SmpError)) throw e;
      setStatus(name + ': ' + e.message, true);
      return;
    }

    var b = state.bank, s = state.slot;
    var warn = r.checksumOk ? '' : ' Its checksum doesn’t match, so the file may be damaged.';
    var retry = importBuffer.bind(null, buf, name, true);

    switch (r.type) {
      case S.TYPE_DUMP:
        var n = dirtyCount();
        if (n > 0 && !sure) {
          ask('Opening ' + name + ' replaces everything, including ' + plural(n, 'unexported change') + '.', 'Open', retry);
          return;
        }
        state.mem = r.memory;
        state.saved = S.cloneMemory(r.memory);
        state.image = r.image;
        state.checksumSpan = r.checksumSpan;
        state.fileName = name;
        state.clip = null;
        state.sClip = null;
        followShifter();
        if (r.checksumSpan === null) {
          setStatus('Opened ' + name + ', but its checksum doesn’t match, so Export all is off for this file. Single presets can still be exported.', true);
        } else {
          setStatus('Opened ' + name + ': ' + countFilled() + '.');
        }
        break;

      case S.TYPE_PATCH:
        var cur = state.mem.patches[b][s];
        if (cur && patchDirty(b, s) && !sure) {
          askLoss(patchLabel(b, s), 'Replace', retry);
          return;
        }
        state.mem.patches[b][s] = r.patch;
        state.saved.patches[b][s] = S.clonePatch(r.patch);
        followShifter();
        setStatus('Opened ' + name + ' into ' + patchLabel(b, s) + '.' + warn, !r.checksumOk);
        break;

      case S.TYPE_SHIFTER:
        var sb = state.sBank, sp = state.sPreset;
        var cs = state.mem.shifters[sb][sp];
        if (cs && shifterDirty(sb, sp) && !sure) {
          askLoss('Pitch shifter ' + shifterLabel(sb, sp), 'Replace', retry);
          return;
        }
        state.mem.shifters[sb][sp] = r.shifter;
        state.saved.shifters[sb][sp] = S.cloneShifter(r.shifter);
        setStatus('Opened ' + name + ' into pitch shifter ' + shifterLabel(sb, sp) + '.' + warn, !r.checksumOk);
        break;
    }
    render();
  }

  function countFilled() {
    var p = 0, s = 0;
    state.mem.patches.forEach(function (bank) { bank.forEach(function (x) { if (x) ++p; }); });
    state.mem.shifters.forEach(function (bank) { bank.forEach(function (x) { if (x) ++s; }); });
    return plural(p, 'preset') + ' and ' + plural(s, 'pitch shifter preset');
  }

  function exportAll() {
    if (!state.image || state.checksumSpan === null) return;
    var copy = S.cloneMemory(state.mem);
    save(S.dumpFile(state.image, state.checksumSpan, state.mem), S.DUMP_FILE_NAME, function (note) {
      state.saved = copy;
      setStatus('Exported all presets as ' + S.DUMP_FILE_NAME + '.' + note + ' To load it on TERRA, hold L and G, then press H.');
      render();
    });
  }


  //
  // Rendering
  //

  function setValue(input, value, skip) {
    if (input === skip) return;
    input.value = value;
    input.dataset.shown = input.value;
  }

  function render(skip) {
    renderFile();
    renderGrids();
    renderHead();
    var p = patch();
    $('patch-fields').hidden = !p;
    ui.emptyNote.hidden = !!p;
    $('shifter-ref').hidden = !p;
    if (p) {
      renderEngine(p);
      renderVariation(p);
      renderKnobs(p);
      renderTuning(p, skip);
      renderShifterRef(p);
    }
    renderShifter(skip);
  }

  function renderFile() {
    ui.fileName.textContent = state.fileName || 'No memory dump loaded';
    var n = dirtyCount();
    ui.unsaved.hidden = n === 0;
    ui.unsaved.textContent = plural(n, 'unexported change');
    ui.exportAll.disabled = !state.image || state.checksumSpan === null;
    ui.exportAll.title = ui.exportAll.disabled
      ? 'Open a TERRA memory dump first; Export all rewrites it'
      : 'Save every preset as ' + S.DUMP_FILE_NAME;
  }

  function renderGrids() {
    var cur = patch();
    for (var b = 0; b < S.BANKS; ++b) {
      for (var s = 0; s < S.SLOTS; ++s) {
        var p = state.mem.patches[b][s];
        var cell = ui.patchCells[b][s];
        var dirty = patchDirty(b, s);
        var selected = b === state.bank && s === state.slot;
        var clipped = state.clip && state.clip.bank === b && state.clip.slot === s;
        var alg = p ? algorithmOf(p) : null;
        cell.textContent = alg ? GROUP_LETTERS[alg.group] : '';
        cell.className = 'cell ' + (p ? 'filled' : 'empty') + (dirty ? ' dirty' : '') + (clipped ? ' clip' : '');
        if (selected) cell.setAttribute('aria-current', 'true');
        else cell.removeAttribute('aria-current');
        cell.tabIndex = selected ? 0 : -1;
        var label = patchLabel(b, s) + (alg ? ': ' + alg.algorithm.name + ' (' + A.GROUPS[alg.group].name + ')' : ': empty') +
          (dirty ? ', changed' : '') + (clipped ? ', copied' : '');
        cell.setAttribute('aria-label', label);
        cell.title = label;
      }
    }

    for (b = 0; b < S.SHIFTER_BANKS; ++b) {
      for (s = 0; s < S.SHIFTER_PRESETS; ++s) {
        var sh = state.mem.shifters[b][s];
        var sc = ui.shifterCells[b][s];
        var sd = shifterDirty(b, s);
        var sSel = b === state.sBank && s === state.sPreset;
        var sClip = state.sClip && state.sClip.bank === b && state.sClip.preset === s;
        var uses = cur && cur.shifterBank === b && cur.shifterPreset === s;
        sc.className = 'cell ' + (sh ? 'filled' : 'empty') + (sd ? ' dirty' : '') + (sClip ? ' clip' : '') + (uses ? ' uses' : '');
        if (sSel) sc.setAttribute('aria-current', 'true');
        else sc.removeAttribute('aria-current');
        sc.tabIndex = sSel ? 0 : -1;
        var sl = 'Pitch shifter ' + shifterLabel(b, s) + (sh ? '' : ': empty') + (sd ? ', changed' : '') +
          (uses ? ', used by ' + patchLabel(state.bank, state.slot) : '') + (sClip ? ', copied' : '');
        sc.setAttribute('aria-label', sl);
        sc.title = sl;
      }
    }
  }

  function renderHead() {
    var b = state.bank, s = state.slot;
    var p = patch();
    var clip = state.clip;
    var src = clip ? state.mem.patches[clip.bank][clip.slot] : undefined;
    var sameSlot = clip && clip.bank === b && clip.slot === s;

    ui.title.textContent = patchLabel(b, s);
    if (p) {
      var e = algorithmOf(p);
      ui.sub.textContent = e.algorithm.name + ' · ' + A.GROUPS[e.group].name + ' ' + (e.index + 1) +
        (e.lowRate ? ' · low sample rate' : '') + ' · ' + S.patchFileName(b, s);
    } else {
      ui.sub.textContent = 'Empty';
    }

    var dirty = patchDirty(b, s);
    $('p-export').disabled = !p;
    $('p-copy').disabled = !p;
    $('p-paste').disabled = !clip || sameSlot || !src;
    $('p-paste-sound').disabled = !clip || sameSlot || !p || !src;
    $('p-paste-tuning').disabled = !clip || sameSlot || !p || !src;
    $('p-swap').disabled = !clip || sameSlot;
    $('p-move').disabled = !clip || sameSlot || clip.bank !== b;
    $('p-revert').disabled = !dirty;
    $('p-clear').disabled = !p;

    var from = clip ? ' from ' + patchLabel(clip.bank, clip.slot) : '';
    $('p-paste').title = clip ? 'Paste' + from : 'Copy a preset first';
    $('p-paste-sound').title = clip ? 'Paste algorithm, variation, knobs and pitch shifter choice' + from : 'Copy a preset first';
    $('p-paste-tuning').title = clip ? 'Paste the keyboard tuning' + from : 'Copy a preset first';
    $('p-swap').title = clip ? 'Swap with ' + patchLabel(clip.bank, clip.slot) : 'Copy a preset first';
  }

  function renderEngine(p) {
    var e = algorithmOf(p);
    var alg = e.algorithm;

    ui.matrix.forEach(function (row, i) {
      row.forEach(function (btn, g) {
        btn.setAttribute('aria-pressed', g === e.group && i === e.index ? 'true' : 'false');
      });
    });
    setTri(ui.engineTri, p.engine, ['Bottom left', 'Middle left: Experimental group', 'Top: low sample rate',
      'Middle right: Bass group', 'Bottom right', 'Bottom middle']);
    ui.lowRate.checked = e.lowRate;

    $('algo-group').textContent = A.GROUPS[e.group].name + ' · ' + (e.index + 1) + ' of 8';
    $('algo-name').textContent = alg.name;
    $('algo-about').textContent = alg.about;
    $('fact-voices').hidden = !alg.voices;
    $('algo-voices').textContent = alg.voices || '';
    $('algo-sea').textContent = alg.sea;
    $('algo-sun').textContent = alg.sun;

    var list = $('algo-sensors');
    list.textContent = '';
    alg.sensors.forEach(function (text, k) {
      list.appendChild(el('li', null, el('b', { text: 'ABCD'[k] }), el('span', { text: text })));
    });
    $('algo-note').textContent = alg.note || '';
  }

  function renderVariation(p) {
    var alg = algorithmOf(p).algorithm;
    var labels = [];
    A.POSITIONS.forEach(function (pos) {
      var bit = A.BIT[pos];
      var on = (p.variation & (1 << bit)) !== 0;
      var row = ui.variationRows[pos];
      row.input.checked = on;
      row.led.classList.toggle('on', on);
      row.text.textContent = alg.variation[pos];
      labels[bit] = POSITION_NAMES[pos] + ': ' + alg.variation[pos];
    });
    setTri(ui.variationTri, p.variation, labels);

    var combos = $('variation-combos');
    combos.textContent = '';
    (alg.combos || []).forEach(function (c) {
      combos.appendChild(el('span', null, c.name + ': ', el('b', { text: A.comboValue(c, p.variation) })));
    });
  }

  function renderKnobs(p) {
    var alg = algorithmOf(p).algorithm;
    var fns = {
      paramDecay: alg.paramDecay || 'Envelope decay of sensors A–D',
      noteDecay: alg.noteDecay || 'Envelope decay of sensors 1–12',
      sea: alg.sea,
      sun: alg.sun,
      fxTime: p.echo ? 'Echo delay time' : 'Reverb decay time'
    };
    for (var key in ui.knobs) {
      var k = ui.knobs[key];
      k.input.value = p[key];
      k.input.style.setProperty('--fill', (p[key] / 255 * 100) + '%');
      k.out.textContent = p[key];
      if (fns[key]) k.fn.textContent = fns[key];
    }
    $('k-echo').checked = p.echo;
    $('echo-state').textContent = p.echo ? 'Echo' : 'Reverb';
    ui.gyro.forEach(function (r, v) { r.checked = p.gyro === v; });
    $('fn-gyro').textContent = 'Sensitivity, from off to maximum. ' + (alg.gyro || A.DEFAULT_GYRO);
  }

  function renderTuning(p, skip) {
    var alg = algorithmOf(p).algorithm;
    var ignored = $('t-ignored');
    ignored.hidden = !alg.ignoresTuning;
    ignored.textContent = alg.ignoresTuning ? alg.name + ': ' + alg.ignoresTuning : '';

    var fixedRef = +ui.ref.value;
    $('t-just').disabled = fixedRef < 0;
    var saved = state.saved.patches[state.bank][state.slot];
    $('t-revert').disabled = !saved ||
      (saved.semitone.join() === p.semitone.join() && saved.fineTune.join() === p.fineTune.join());

    for (var i = 0; i < S.SENSORS; ++i) {
      var r = ui.tuning[i];
      var semi = p.semitone[i], fine = p.fineTune[i];
      var ratio = S.sensorRatio(semi, fine);
      var ref = referenceSensor(i);
      var rel = ratio / S.sensorRatio(p.semitone[ref], p.fineTune[ref]);
      var isRef = ref === i;

      setValue(r.octave, Math.floor(semi / 12), skip);
      setValue(r.note, semi % 12, skip);
      setValue(r.fine, fine, skip);
      setValue(r.cents, trim(S.fineCents(fine), 1), skip);
      setValue(r.hz, trim(a4() * ratio, 2), skip);

      r.row.classList.toggle('ref', isRef);
      [r.dec, r.num, r.den, r.lnum, r.lden].forEach(function (input) { input.disabled = isRef; });
      setValue(r.dec, trim(rel, 4), skip);
      var f = toFraction(rel, rel * 0.0003);
      setValue(r.num, f.num, skip);
      setValue(r.den, f.den, skip);
      var o = fractionOfOctaves(Math.log2(rel));
      setValue(r.lnum, o.num, skip);
      setValue(r.lden, o.den, skip);
    }

    drawScale(p, fixedRef);
  }

  function drawScale(p, fixedRef) {
    var s = ui.scale;
    s.textContent = '';
    var X0 = 24;
    var marks = [];
    for (var i = 0; i < S.SENSORS; ++i) {
      var cents = p.semitone[i] * 100 + S.fineCents(p.fineTune[i]);
      marks.push({ i: i, x: X0 + ((cents % 1200) + 1200) % 1200 });
    }
    marks.sort(function (a, b) { return a.x - b.x || a.i - b.i; });

    // Stack markers that would overlap.
    var levels = [];
    marks.forEach(function (m) {
      var lv = 0;
      while (levels[lv] !== undefined && m.x - levels[lv] < 34) ++lv;
      levels[lv] = m.x;
      m.level = lv;
    });
    var depth = levels.length;
    var base = 34 + depth * 34 + 8;
    s.setAttribute('viewBox', '0 0 1248 ' + (base + 30));

    s.appendChild(svg('line', { class: 'base', x1: X0, x2: X0 + 1200, y1: base, y2: base }));
    for (var k = 0; k <= 12; ++k) {
      var x = X0 + k * 100;
      s.appendChild(svg('line', { class: 'tick' + (k % 12 === 0 ? ' c' : ''), x1: x, x2: x, y1: base, y2: base + 8 }));
      s.appendChild(svg('text', { class: 'name', x: x, y: base + 27, text: NOTE_NAMES[k % 12] }));
    }
    marks.forEach(function (m) {
      var y = base - 26 - m.level * 34;
      s.appendChild(svg('line', { class: 'stem', x1: m.x, x2: m.x, y1: y, y2: base }));
      var g = svg('g', { class: 'mark' + (m.i === fixedRef ? ' ref' : '') });
      g.appendChild(svg('circle', { cx: m.x, cy: y, r: 15 }));
      g.appendChild(svg('text', { x: m.x, y: y + 1, text: String(m.i + 1) }));
      s.appendChild(g);
    });
  }

  function renderShifterRef(p) {
    var bits = 0;
    if (p.shifterBank < S.SHIFTER_BANKS) bits |= 1 << SHIFTER_BANK_BITS[p.shifterBank];
    SHIFTER_PRESET_BITS.forEach(function (bit, k) {
      if (p.shifterPreset & (1 << k)) bits |= 1 << bit;
    });
    setTri(ui.refTri, bits, ['Preset bit 1', 'Bank 1', 'Bank 2', 'Bank 3', 'Preset bit 4', 'Preset bit 2']);
    $('ref-name').textContent = p.shifterBank < S.SHIFTER_BANKS
      ? shifterLabel(p.shifterBank, p.shifterPreset)
      : 'bank ' + (p.shifterBank + 1) + ' (unknown) · preset ' + (p.shifterPreset + 1);
  }

  function renderShifter(skip) {
    var b = state.sBank, pr = state.sPreset;
    var s = shifter();
    var p = patch();
    var clip = state.sClip;
    var sameSlot = clip && clip.bank === b && clip.preset === pr;

    $('sh-name').textContent = shifterLabel(b, pr);
    var used = p && p.shifterBank === b && p.shifterPreset === pr;
    ui.useShifter.hidden = !p || used;

    $('sh-export').disabled = !s;
    $('sh-copy').disabled = !s;
    $('sh-paste').disabled = !clip || sameSlot || !state.mem.shifters[clip.bank][clip.preset];
    $('sh-swap').disabled = !clip || sameSlot;
    $('sh-revert').disabled = !shifterDirty(b, pr);
    $('sh-clear').disabled = !s;
    $('sh-just').disabled = !s;
    $('sh-empty').hidden = !!s;
    $('shifter-fields').hidden = !s;
    if (!s) return;

    COMBO_ORDER.forEach(function (c) {
      var r = ui.shifter[c];
      var semi = s.semitone[c], fine = s.fineTune[c];
      var ratio = S.shifterRatio(semi, fine);
      setValue(r.semi, semi, skip);
      setValue(r.fine, fine, skip);
      setValue(r.cents, trim(S.fineCents(fine), 1), skip);
      setValue(r.dec, trim(ratio, 4), skip);
      var f = toFraction(ratio, ratio * 0.0003);
      setValue(r.num, f.num, skip);
      setValue(r.den, f.den, skip);
      var o = fractionOfOctaves(Math.log2(ratio));
      setValue(r.lnum, o.num, skip);
      setValue(r.lden, o.den, skip);
    });
  }


  //
  // Start
  //

  function init() {
    ui.status = $('status');
    ui.fileName = $('file-name');
    ui.unsaved = $('unsaved');
    ui.exportAll = $('export-all');
    ui.title = $('patch-title');
    ui.sub = $('patch-sub');
    ui.emptyNote = $('empty-note');
    ui.lowRate = $('low-rate');
    ui.ref = $('t-ref');
    ui.a4 = $('t-a4');
    ui.scale = $('scale');
    ui.useShifter = $('sh-use');
    ui.ask = $('ask');
    ui.askText = $('ask-text');
    ui.askYes = $('ask-yes');

    buildPatchGrid();
    buildShifterGrid();
    buildMatrix();
    buildVariation();
    buildKnobs();
    buildTuning();
    buildShifterTable();
    buildShifterRef();

    $('open').addEventListener('change', function (ev) {
      openFile(ev.target.files[0]);
      ev.target.value = '';
    });
    ui.exportAll.addEventListener('click', exportAll);

    ['export', 'copy', 'paste', 'paste-sound', 'paste-tuning', 'swap', 'move', 'revert', 'clear', 'init'].forEach(function (name) {
      $('p-' + name).addEventListener('click', function () { patchAction(name, false); });
    });
    ['export', 'copy', 'paste', 'swap', 'revert', 'clear', 'init', 'just', 'use'].forEach(function (name) {
      $('sh-' + name).addEventListener('click', function () { shifterAction(name, false); });
    });

    ui.lowRate.addEventListener('change', function () {
      editPatch(function (p) {
        p.engine = (p.engine & ~A.bitOf('top')) | (ui.lowRate.checked ? A.bitOf('top') : 0);
      });
    });

    $('t-revert').addEventListener('click', tuningAction.bind(null, 'revert'));
    $('t-reset').addEventListener('click', tuningAction.bind(null, 'reset'));
    $('t-just').addEventListener('click', tuningAction.bind(null, 'just'));
    $('t-oct-down').addEventListener('click', transpose.bind(null, -12));
    $('t-down').addEventListener('click', transpose.bind(null, -1));
    $('t-up').addEventListener('click', transpose.bind(null, 1));
    $('t-oct-up').addEventListener('click', transpose.bind(null, 12));
    ui.ref.addEventListener('change', function () { render(); });
    ui.a4.addEventListener('change', function () { render(); });

    var depth = 0;
    window.addEventListener('dragenter', function (ev) {
      if (!ev.dataTransfer || Array.prototype.indexOf.call(ev.dataTransfer.types, 'Files') < 0) return;
      ++depth;
      document.body.classList.add('dragging');
    });
    window.addEventListener('dragleave', function () {
      if (--depth <= 0) { depth = 0; document.body.classList.remove('dragging'); }
    });
    window.addEventListener('dragover', function (ev) { ev.preventDefault(); });
    window.addEventListener('drop', function (ev) {
      ev.preventDefault();
      depth = 0;
      document.body.classList.remove('dragging');
      if (ev.dataTransfer && ev.dataTransfer.files.length) openFile(ev.dataTransfer.files[0]);
    });

    window.addEventListener('beforeunload', function (ev) {
      if (dirtyCount() > 0) {
        ev.preventDefault();
        ev.returnValue = '';
      }
    });

    render();
  }

  init();
})();

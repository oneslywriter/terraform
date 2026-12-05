(function () {
  'use strict';

  var S = window.TerraSmp;
  var A = window.TerraAlgorithms;
  var K = window.TerraScales;
  var SOUND = window.TerraSound || { available: false, tone: function () {}, stop: function () {} };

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
  var NOTE_NAMES = K.NOTE_NAMES;
  var KNOBS = ['paramDecay', 'noteDecay', 'sea', 'sun', 'fxTime', 'fxMix'];
  var PLAY_KEYS = '1234567890-=';

  // Pitch shifter banks sit on the left, top and right positions; the preset
  // number is read from the bottom row, left to right, least significant first.
  var SHIFTER_BANK_BITS = [A.BIT.left, A.BIT.top, A.BIT.right];
  var SHIFTER_PRESET_BITS = [A.BIT.bl, A.BIT.bm, A.BIT.br];
  // Combinations of the four pitch shifter sensors, fewest held first, and
  // read as a binary number.
  var COMBO_ORDER = [0, 1, 2, 4, 8, 3, 6, 12, 5, 10, 9, 7, 11, 13, 14, 15];
  var BINARY_ORDER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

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
    fileName: null,
    tab: 'sound',
    side: 'tuning',
    sensor: 0,
    combo: 1,
    keys: { set: 'major', system: 'equal', root: 0, octave: 4 },
    fill: { set: 'major', system: 'equal', dir: 1, order: 'held' },
    scala: null
  };

  var hist = { undo: [], redo: [], key: null, time: 0 };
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

  function playIcon() {
    var s = svg('svg', { viewBox: '0 0 10 10', 'aria-hidden': 'true' });
    s.appendChild(svg('path', { d: 'M2 1v8l7-4z' }));
    return s;
  }

  function trim(x, digits) {
    return String(Number(x.toFixed(digits)));
  }

  function signed(x, digits) {
    var t = trim(x, digits);
    return x > 0 && t !== '0' ? '+' + t : t.replace('-', '−');
  }

  function clamp(x, lo, hi) {
    return Math.max(lo, Math.min(hi, x));
  }

  function plural(n, word) {
    return n + ' ' + word + (n === 1 ? '' : 's');
  }

  function cents(ratio) {
    return 1200 * Math.log2(ratio);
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
    if (Math.abs(x) < 0.0002) return { num: 0, den: 1 };
    var f = toFraction(Math.abs(x), 0.0004);
    return { num: (x < 0 ? -1 : 1) * f.num, den: f.den };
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
    ui.status.title = message;
    ui.status.classList.toggle('problem', !!problem);
  }

  function setById(id) {
    return id === 'scala' ? state.scala : K.find(K.SETS, id);
  }

  function systemById(id) {
    return K.find(K.SYSTEMS, id) || K.SYSTEMS[0];
  }

  function a4() {
    var v = ui.a4.valueAsNumber;
    return ui.a4.validity.valid && v > 0 ? v : 440;
  }

  function sensorHz(p, i) {
    return a4() * S.sensorRatio(p.semitone[i], p.fineTune[i]);
  }


  //
  // Undo. Every change to memory takes a snapshot first; changes with the
  // same key in quick succession (one slider drag, one field) undo together.
  //

  function snapshot() {
    return {
      mem: S.cloneMemory(state.mem),
      bank: state.bank, slot: state.slot, sBank: state.sBank, sPreset: state.sPreset
    };
  }

  function remember(key) {
    var now = Date.now();
    if (key && key === hist.key && now - hist.time < 1500) {
      hist.time = now;
      return;
    }
    hist.undo.push(snapshot());
    if (hist.undo.length > 200) hist.undo.shift();
    hist.redo = [];
    hist.key = key || null;
    hist.time = now;
  }

  function travel(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    var s = from.pop();
    state.mem = s.mem;
    state.bank = s.bank;
    state.slot = s.slot;
    state.sBank = s.sBank;
    state.sPreset = s.sPreset;
    hist.key = null;
    render();
  }

  function undo() { travel(hist.undo, hist.redo); }
  function redo() { travel(hist.redo, hist.undo); }

  function forget() {
    hist.undo = [];
    hist.redo = [];
    hist.key = null;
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

  function makeSeg(box, items, onPick) {
    box.textContent = '';
    items.forEach(function (it) {
      box.appendChild(el('button', {
        type: 'button', 'data-v': it.value, title: it.title || null,
        onclick: function () { onPick(it.value); }
      }, it.text));
    });
  }

  function wireSeg(box, onPick) {
    Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () { onPick(b.getAttribute('data-v')); });
    });
  }

  function pressSeg(box, value) {
    Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === String(value)));
    });
  }


  //
  // Building the page
  //

  function buildPatchGrid() {
    var table = $('patch-grid');
    var head = el('tr', null, el('th', { scope: 'col' }, el('span', { class: 'vh', text: 'Bank' })));
    for (var s = 0; s < S.SLOTS; ++s) head.appendChild(el('th', { scope: 'col', class: s === 4 ? 'gap' : null, text: S.slotName(s) }));
    table.appendChild(el('thead', null, head));

    var body = el('tbody');
    ui.patchCells = [];
    BANK_ROWS.forEach(function (b, row) {
      var tr = el('tr', null, el('th', { scope: 'row', title: 'Bank ' + (row + 1) },
        miniTri(1 << row, ALL), ' ' + (row + 1), el('span', { class: 'vh', text: ' Bank ' + (row + 1) })));
      ui.patchCells[b] = [];
      for (var s = 0; s < S.SLOTS; ++s) {
        var cell = el('button', {
          type: 'button', class: 'cell',
          'data-row': row, 'data-col': s,
          onclick: selectPatch.bind(null, b, s)
        });
        ui.patchCells[b][s] = cell;
        tr.appendChild(el('td', { class: s === 4 ? 'gap' : null }, cell));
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
    var head = el('tr', null, el('th', { scope: 'col' }, el('span', { class: 'vh', text: 'Bank' })));
    for (var p = 0; p < S.SHIFTER_PRESETS; ++p) head.appendChild(el('th', { scope: 'col', text: String(p + 1) }));
    table.appendChild(el('thead', null, head));

    var body = el('tbody');
    ui.shifterCells = [];
    var topThree = MIDDLE_ROW | A.bitOf('top');
    for (var b = 0; b < S.SHIFTER_BANKS; ++b) {
      var tr = el('tr', null, el('th', { scope: 'row', title: 'Bank ' + (b + 1) },
        miniTri(1 << SHIFTER_BANK_BITS[b], topThree), ' ' + (b + 1), el('span', { class: 'vh', text: ' Bank ' + (b + 1) })));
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
    var head = el('tr', null, el('th', { scope: 'col' }, el('span', { class: 'vh', text: 'Bottom row' })));
    A.GROUPS.forEach(function (g, gi) {
      var bits = (gi & 1 ? A.bitOf('left') : 0) | (gi & 2 ? A.bitOf('right') : 0);
      head.appendChild(el('th', { scope: 'col', title: g.about }, miniTri(bits, MIDDLE_ROW), g.name));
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
        var n = el('span', { class: 'n' });
        var btn = el('button', {
          type: 'button', class: 'algo-pick', title: alg.about,
          'aria-pressed': 'false',
          onclick: pickAlgorithm.bind(null, g, i)
        }, el('span', { text: alg.name }), n);
        btn.count = n;
        ui.matrix[i][g] = btn;
        tr.appendChild(el('td', null, btn));
      }
      body.appendChild(tr);
    }
    table.appendChild(body);

    ui.engineTri = makeTri('Engine code', function (bit) {
      editPatch(function (p) { p.engine ^= 1 << bit; });
    }, true);
    $('engine-tri').appendChild(ui.engineTri);
    ui.lowRate.addEventListener('click', function () {
      editPatch(function (p) { p.engine ^= A.bitOf('top'); });
    });
  }

  function buildVariation() {
    ui.variationTri = makeTri('Variation', toggleVariation, true);
    $('variation-tri').appendChild(ui.variationTri);

    var list = $('variation-list');
    ui.variationRows = {};
    A.POSITIONS.forEach(function (pos) {
      var bit = A.BIT[pos];
      var input = el('input', { type: 'checkbox', class: 'vh' });
      input.addEventListener('change', function () { toggleVariation(bit); });
      var led = el('span', { class: 'led', 'aria-hidden': 'true' });
      var text = el('span', { class: 'text' });
      var li = el('li', null, el('label', null,
        input, led, miniTri(1 << bit, ALL),
        el('span', null, el('span', { class: 'vh', text: POSITION_NAMES[pos] + ': ' }), text)));
      li.title = POSITION_NAMES[pos];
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
    KNOBS.forEach(function (key) {
      var input = $('k-' + key);
      input.addEventListener('input', function () {
        editPatch(function (p) { p[key] = input.valueAsNumber; }, null, 'knob:' + key);
      });
      ui.knobs[key] = { input: input, out: $('o-' + key), fn: $('fn-' + key) };
    });

    ui.fx = $('fx');
    wireSeg(ui.fx, function (v) {
      editPatch(function (p) { p.echo = v === 'echo'; });
    });

    ui.gyro = $('k-gyro');
    var steps = [];
    for (var v = 0; v <= 6; ++v) steps.push({ value: v, text: String(v), title: v === 0 ? 'Off' : 'Sensitivity ' + v });
    makeSeg(ui.gyro, steps, function (value) {
      editPatch(function (p) { p.gyro = +value; });
    });
  }

  function fillSetSelect(select, use) {
    select.textContent = '';
    var groups = {};
    var sets = K.setsFor(use).concat(state.scala ? [state.scala] : []);
    sets.forEach(function (set) {
      if (!groups[set.group]) {
        groups[set.group] = el('optgroup', { label: set.group });
        select.appendChild(groups[set.group]);
      }
      groups[set.group].appendChild(el('option', { value: set.id, text: set.name }));
    });
  }

  function systemItems() {
    return K.SYSTEMS.map(function (s) { return { value: s.id, text: s.short, title: s.name }; });
  }

  function buildTuning() {
    ui.ksSet = $('ks-set');
    ui.ksRoot = $('ks-root');
    ui.ksOct = $('ks-oct');
    ui.ksSystem = $('ks-system');
    ui.ksMatch = $('ks-match');
    fillSetSelect(ui.ksSet, 'keyboard');
    NOTE_NAMES.forEach(function (n, k) { ui.ksRoot.appendChild(el('option', { value: k, text: n })); });

    ui.ksSet.addEventListener('change', function () { state.keys.set = ui.ksSet.value; render(); });
    ui.ksRoot.addEventListener('change', function () { state.keys.root = +ui.ksRoot.value; render(); });
    ui.ksOct.addEventListener('change', function () {
      if (ui.ksOct.validity.valid && ui.ksOct.value !== '') state.keys.octave = ui.ksOct.valueAsNumber;
      render();
    });
    makeSeg(ui.ksSystem, systemItems(), function (v) { state.keys.system = v; render(); });
    $('ks-apply').addEventListener('click', applyKeyboardScale);
    $('ks-scl').addEventListener('change', function (ev) {
      openScala(ev.target.files[0]);
      ev.target.value = '';
    });

    ui.retune = $('t-retune');
    makeSeg(ui.retune, systemItems(), retuneKeyboard);

    for (var i = 0; i < S.SENSORS; ++i) {
      ui.ref.appendChild(el('option', { value: i, selected: i === 0 }, 'to sensor ' + (i + 1)));
    }

    var table = $('tuning-table');
    table.appendChild(el('thead', null, el('tr', null,
      el('th', { scope: 'col' }, el('span', { class: 'vh', text: 'Play' })),
      el('th', { scope: 'col', text: '#' }),
      el('th', { scope: 'col', text: 'Note' }),
      el('th', { scope: 'col', text: 'Oct' }),
      el('th', { scope: 'col', text: 'Fine' }),
      el('th', { scope: 'col', text: 'Cents' }),
      el('th', { scope: 'col', text: 'Hz' }))));

    var body = el('tbody');
    ui.tuning = [];
    for (i = 0; i < S.SENSORS; ++i) {
      var name = 'Sensor ' + (i + 1);
      var r = {
        play: el('button', { type: 'button', class: 'play', 'aria-label': 'Play ' + name }, playIcon()),
        idx: el('span', { class: 'idx', text: String(i + 1) }),
        note: el('select', { 'aria-label': name + ' note' }),
        octave: el('input', { type: 'number', class: 'oct', min: 0, max: 10, step: 1, 'aria-label': name + ' octave' }),
        fine: el('input', { type: 'number', min: -128, max: 127, step: 1, 'aria-label': name + ' fine tune steps' }),
        cents: el('input', { type: 'number', min: -100, max: 100, step: 'any', 'aria-label': name + ' fine tune in cents' }),
        hz: el('input', { type: 'number', class: 'hz', min: 10, max: 40000, step: 'any', 'aria-label': name + ' frequency in hertz' })
      };
      NOTE_NAMES.forEach(function (n, k) { r.note.appendChild(el('option', { value: k, text: n })); });
      r.row = el('tr', null,
        el('td', null, r.play),
        el('th', { scope: 'row' }, r.idx),
        el('td', null, r.note),
        el('td', null, r.octave),
        el('td', null, r.fine),
        el('td', null, r.cents),
        el('td', null, r.hz));
      body.appendChild(r.row);
      wireSensor(r, i);
      ui.tuning[i] = r;
    }
    table.appendChild(body);

    ui.tDec = $('t-dec');
    ui.tNum = $('t-num');
    ui.tDen = $('t-den');
    ui.tLnum = $('t-lnum');
    ui.tLden = $('t-lden');
    ui.tDec.addEventListener('change', guard(function () { relative(state.sensor, ui.tDec.valueAsNumber, ui.tDec); }));
    wirePair(ui.tNum, ui.tDen, function () { relative(state.sensor, ui.tNum.valueAsNumber / ui.tDen.valueAsNumber, null); });
    wirePair(ui.tLnum, ui.tLden, function () { relative(state.sensor, Math.pow(2, ui.tLnum.valueAsNumber / ui.tLden.valueAsNumber), null); });

    ui.strip = $('scale');
    if (window.ResizeObserver) {
      var stripObserver = new ResizeObserver(function () {
        var p = patch();
        if (p) drawStrip(p);
      });
      stripObserver.observe(ui.strip);
    }
  }

  function buildShifter() {
    ui.fSet = $('f-set');
    ui.fDir = $('f-dir');
    ui.fSystem = $('f-system');
    ui.fOrder = $('f-order');
    ui.fMatch = $('f-match');
    fillSetSelect(ui.fSet, 'shifter');
    ui.fSet.addEventListener('change', function () { state.fill.set = ui.fSet.value; render(); });
    wireSeg(ui.fDir, function (v) { state.fill.dir = +v; render(); });
    makeSeg(ui.fSystem, systemItems(), function (v) { state.fill.system = v; render(); });
    wireSeg(ui.fOrder, function (v) { state.fill.order = v; render(); });
    $('f-apply').addEventListener('click', applyShifterFill);

    ui.shRetune = $('sh-retune');
    makeSeg(ui.shRetune, systemItems(), retuneShifter);

    var table = $('shifter-table');
    table.appendChild(el('thead', null, el('tr', null,
      el('th', { scope: 'col' }, el('span', { class: 'vh', text: 'Play' })),
      el('th', { scope: 'col', text: 'Held' }),
      el('th', { scope: 'col', text: 'Semi' }),
      el('th', { scope: 'col', text: 'Fine' }),
      el('th', { scope: 'col', text: 'Cents' }),
      el('th', { scope: 'col', text: 'Interval' }))));

    var body = el('tbody');
    ui.shifter = [];
    COMBO_ORDER.forEach(function (c) {
      var pattern = '';
      var dots = el('span', { class: 'combo', 'aria-hidden': 'true' });
      for (var k = 0; k < 4; ++k) {
        var on = (c >> k) & 1;
        pattern += on ? (k + 1) : '';
        dots.appendChild(el('i', { class: on ? 'on' : '' }));
      }
      var name = c === 0 ? 'Nothing held' : 'Sensors ' + pattern.split('').join('+') + ' held';
      var r = {
        name: name,
        play: el('button', { type: 'button', class: 'play', 'aria-label': 'Play ' + name }, playIcon()),
        semi: el('input', { type: 'number', min: -128, max: 127, step: 1, 'aria-label': name + ': semitones' }),
        fine: el('input', { type: 'number', min: -128, max: 127, step: 1, 'aria-label': name + ': fine tune steps' }),
        cents: el('input', { type: 'number', min: -100, max: 100, step: 'any', 'aria-label': name + ': fine tune in cents' }),
        interval: el('span', { class: 'interval' })
      };
      r.row = el('tr', null,
        el('td', null, r.play),
        el('th', { scope: 'row', title: name }, dots, el('span', { class: 'vh', text: name })),
        el('td', null, r.semi),
        el('td', null, r.fine),
        el('td', null, r.cents),
        el('td', null, r.interval));
      body.appendChild(r.row);
      wireCombo(r, c);
      ui.shifter[c] = r;
    });
    table.appendChild(body);

    ui.sDec = $('s-dec');
    ui.sNum = $('s-num');
    ui.sDen = $('s-den');
    ui.sLnum = $('s-lnum');
    ui.sLden = $('s-lden');
    ui.sDec.addEventListener('change', guard(function () { setComboRatio(state.combo, ui.sDec.valueAsNumber, ui.sDec); }));
    wirePair(ui.sNum, ui.sDen, function () { setComboRatio(state.combo, ui.sNum.valueAsNumber / ui.sDen.valueAsNumber, null); });
    wirePair(ui.sLnum, ui.sLden, function () { setComboRatio(state.combo, Math.pow(2, ui.sLnum.valueAsNumber / ui.sLden.valueAsNumber), null); });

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

  function editPatch(fn, skip, key) {
    var p = patch();
    if (!p) return;
    remember(key);
    fn(p);
    render(skip);
  }

  function editShifter(fn, skip, key) {
    var s = shifter();
    if (!s) return;
    remember(key);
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

  function guard(fn) {
    return function (ev) {
      if (!ev.target.validity.valid || ev.target.value === '') { render(); return; }
      fn(ev);
    };
  }

  function referenceSensor(i) {
    var ref = +ui.ref.value;
    return ref < 0 ? (i + S.SENSORS - 1) % S.SENSORS : ref;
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
    }, skip, 'sensor:' + i);
  }

  function relative(i, ratio, skip) {
    var p = patch();
    if (!p) return;
    var ref = referenceSensor(i);
    setSensorRatio(i, ratio * S.sensorRatio(p.semitone[ref], p.fineTune[ref]), skip);
  }

  function wireSensor(r, i) {
    function primary(ev) {
      var semitone = r.octave.valueAsNumber * 12 + +r.note.value;
      if (!(semitone >= 0 && semitone <= 127) || isNaN(r.fine.valueAsNumber)) {
        setStatus('Sensors reach from C0 to G10.', true);
        render();
        return;
      }
      editPatch(function (p) {
        p.semitone[i] = semitone;
        p.fineTune[i] = clamp(Math.round(r.fine.valueAsNumber), -128, 127);
      }, ev.target, 'sensor:' + i);
    }

    r.note.addEventListener('change', primary);
    r.octave.addEventListener('change', guard(primary));
    r.fine.addEventListener('change', guard(primary));
    r.cents.addEventListener('change', guard(function (ev) {
      editPatch(function (p) {
        p.fineTune[i] = S.ratioToFine(Math.pow(2, ev.target.valueAsNumber / 1200));
      }, ev.target, 'sensor:' + i);
    }));
    r.hz.addEventListener('change', guard(function (ev) {
      setSensorRatio(i, ev.target.valueAsNumber / a4(), ev.target);
    }));
    r.play.addEventListener('click', function () { playSensor(i); });
    r.row.addEventListener('focusin', function () { selectSensor(i); });
    r.row.addEventListener('click', function () { selectSensor(i); });
  }

  function setComboRatio(c, ratio, skip) {
    var pitch = isFinite(ratio) && ratio > 0 ? S.ratioToPitch(ratio, 0, -128, 127) : null;
    if (!pitch) {
      setStatus('That interval is outside what the pitch shifter can hold (about ten octaves either way).', true);
      render();
      return;
    }
    editShifter(function (s) {
      s.semitone[c] = pitch.semitone;
      s.fineTune[c] = pitch.fineTune;
    }, skip, 'combo:' + c);
  }

  function wireCombo(r, c) {
    function primary(ev) {
      editShifter(function (s) {
        s.semitone[c] = clamp(Math.round(r.semi.valueAsNumber), -128, 127);
        s.fineTune[c] = clamp(Math.round(r.fine.valueAsNumber), -128, 127);
      }, ev.target, 'combo:' + c);
    }
    r.semi.addEventListener('change', guard(primary));
    r.fine.addEventListener('change', guard(primary));
    r.cents.addEventListener('change', guard(function (ev) {
      editShifter(function (s) {
        s.fineTune[c] = S.ratioToFine(Math.pow(2, ev.target.valueAsNumber / 1200));
      }, ev.target, 'combo:' + c);
    }));
    r.play.addEventListener('click', function () { playCombo(c); });
    r.row.addEventListener('focusin', function () { selectCombo(c); });
    r.row.addEventListener('click', function () { selectCombo(c); });
  }

  // A fraction is one value typed into two boxes: apply it on Enter or when
  // focus leaves the pair, never half-way through.
  function wirePair(a, b, commit) {
    function changed() {
      return a.value !== a.dataset.shown || b.value !== b.dataset.shown;
    }
    function apply() {
      if (!changed()) return;
      if (!a.validity.valid || !b.validity.valid || a.value === '' || b.value === '' || +b.value === 0) {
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
        setStatus('Can’t transpose: a sensor would leave the range C0 to G10.', true);
        return;
      }
    }
    editPatch(function (q) {
      for (var j = 0; j < S.SENSORS; ++j) q.semitone[j] += semis;
    }, null, 'transpose');
  }

  function revertTuning() {
    var saved = state.saved.patches[state.bank][state.slot];
    if (!saved) return;
    editPatch(function (p) { S.copyTuning(p, saved); });
  }


  //
  // Scales
  //

  function describeSet(set, system) {
    return set.name + (system && K.usesSystem(set) ? ', ' + system.name.toLowerCase() : '');
  }

  function keyboardPitches(set, system, rootRatio) {
    return K.layout(set, system, S.SENSORS, 1).map(function (r) {
      return S.ratioToPitch(rootRatio * r, 57, 0, 127);
    });
  }

  function applyKeyboardScale() {
    var p = patch();
    var set = setById(state.keys.set);
    if (!p || !set) return;
    var system = systemById(state.keys.system);
    var root = state.keys.octave * 12 + state.keys.root;
    var pitches = keyboardPitches(set, system, Math.pow(2, (root - 57) / 12));
    if (pitches.some(function (x) { return !x; })) {
      setStatus('From ' + K.noteName(root) + ' that runs past G10, the highest note a sensor holds. Start lower.', true);
      return;
    }
    editPatch(function (q) {
      pitches.forEach(function (x, i) {
        q.semitone[i] = x.semitone;
        q.fineTune[i] = x.fineTune;
      });
    });
    setStatus('Sensors 1–12: ' + K.noteName(root) + ' ' + describeSet(set, system) + '. Ctrl+Z undoes it.');
  }

  // The scale in the list that sensors 1–12 play, counted up from sensor 1.
  function matchKeyboard(p) {
    var base = S.sensorRatio(p.semitone[0], p.fineTune[0]);
    var sets = K.setsFor('keyboard').concat(state.scala ? [state.scala] : []);
    for (var n = 0; n < sets.length; ++n) {
      var systems = K.usesSystem(sets[n]) ? K.SYSTEMS : [null];
      for (var m = 0; m < systems.length; ++m) {
        var ratios = K.layout(sets[n], systems[m], S.SENSORS, 1);
        var ok = true;
        for (var i = 0; ok && i < S.SENSORS; ++i) {
          ok = Math.abs(cents(S.sensorRatio(p.semitone[i], p.fineTune[i]) / (base * ratios[i]))) < 0.9;
        }
        if (ok) return { set: sets[n], system: systems[m] };
      }
    }
    return null;
  }

  // Point the scale picker at what the selected preset already plays.
  function syncKeyboardPicker() {
    var p = patch();
    if (!p) return;
    state.keys.root = p.semitone[0] % 12;
    state.keys.octave = Math.floor(p.semitone[0] / 12);
    var m = matchKeyboard(p);
    if (m) {
      state.keys.set = m.set.id;
      if (m.system) state.keys.system = m.system.id;
    }
  }

  function retuneKeyboard(systemId) {
    var p = patch();
    if (!p) return;
    var system = systemById(systemId);
    var t = +ui.ref.value < 0 ? 0 : +ui.ref.value;
    var tonic = S.sensorRatio(p.semitone[t], p.fineTune[t]);
    var pitches = [];
    for (var i = 0; i < S.SENSORS; ++i) {
      pitches[i] = S.ratioToPitch(tonic * K.systemRatio(system, p.semitone[i] - p.semitone[t]), 57, 0, 127);
      if (!pitches[i]) {
        setStatus('Can’t retune: sensor ' + (i + 1) + ' would leave the range C0 to G10.', true);
        return;
      }
    }
    editPatch(function (q) {
      pitches.forEach(function (x, j) {
        q.semitone[j] = x.semitone;
        q.fineTune[j] = x.fineTune;
      });
    });
    setStatus('Retuned to ' + system.name.toLowerCase() + ' intervals from sensor ' + (t + 1) + '.');
  }

  function shifterPitches(set, system, dir) {
    return K.layout(set, system, S.SHIFTER_COMBOS, dir).map(function (r) {
      return S.ratioToPitch(r, 0, -128, 127);
    });
  }

  function orderOf(id) {
    return id === 'binary' ? BINARY_ORDER : COMBO_ORDER;
  }

  function applyShifterFill() {
    var s = shifter();
    var set = setById(state.fill.set);
    if (!s || !set) return;
    var system = systemById(state.fill.system);
    var pitches = shifterPitches(set, system, state.fill.dir);
    if (pitches.some(function (x) { return !x; })) {
      setStatus('Sixteen steps of ' + set.name.toLowerCase() + ' reach further than the pitch shifter can.', true);
      return;
    }
    var order = orderOf(state.fill.order);
    editShifter(function (q) {
      order.forEach(function (c, k) {
        q.semitone[c] = pitches[k].semitone;
        q.fineTune[c] = pitches[k].fineTune;
      });
    });
    setStatus('Pitch shifter ' + shifterLabel(state.sBank, state.sPreset) + ': ' + describeSet(set, system) +
      (state.fill.dir < 0 ? ', downwards' : '') + '. Ctrl+Z undoes it.');
  }

  function matchShifter(s) {
    var sets = K.setsFor('shifter').concat(state.scala ? [state.scala] : []);
    var orders = ['held', 'binary'];
    for (var n = 0; n < sets.length; ++n) {
      var systems = K.usesSystem(sets[n]) ? K.SYSTEMS : [null];
      for (var m = 0; m < systems.length; ++m) {
        for (var d = 1; d >= -1; d -= 2) {
          var ratios = K.layout(sets[n], systems[m], S.SHIFTER_COMBOS, d);
          for (var o = 0; o < orders.length; ++o) {
            var order = orderOf(orders[o]);
            var ok = true;
            for (var k = 0; ok && k < S.SHIFTER_COMBOS; ++k) {
              var c = order[k];
              ok = Math.abs(cents(S.shifterRatio(s.semitone[c], s.fineTune[c]) / ratios[k])) < 0.9;
            }
            if (ok) return { set: sets[n], system: systems[m], dir: d, order: orders[o] };
          }
        }
      }
    }
    return null;
  }

  function retuneShifter(systemId) {
    var s = shifter();
    if (!s) return;
    var system = systemById(systemId);
    editShifter(function (q) {
      for (var c = 0; c < S.SHIFTER_COMBOS; ++c) {
        var x = S.ratioToPitch(K.systemRatio(system, q.semitone[c]), 0, -128, 127);
        if (x) {
          q.semitone[c] = x.semitone;
          q.fineTune[c] = x.fineTune;
        }
      }
    });
    setStatus('Pitch shifter retuned to ' + system.name.toLowerCase() + ' intervals.');
  }

  function openScala(file) {
    if (!file) return;
    if (file.size > 1 << 20) {
      setStatus(file.name + ' is too large to be a scale file.', true);
      return;
    }
    file.text().then(function (text) {
      var set;
      try {
        set = K.parseScala(text, file.name.replace(/\.scl$/i, ''));
      } catch (e) {
        if (!(e instanceof K.ScalaError)) throw e;
        setStatus(file.name + ': ' + e.message, true);
        return;
      }
      state.scala = set;
      fillSetSelect(ui.ksSet, 'keyboard');
      fillSetSelect(ui.fSet, 'shifter');
      state.keys.set = 'scala';
      setStatus('Read ' + file.name + ': ' + set.name + ', ' + plural(set.ratios.length, 'note') +
        ' per period. Pick where it starts and press Apply; it is also in the pitch shifter’s list.');
      render();
    }, function () {
      setStatus(file.name + ' could not be read.', true);
    });
  }


  //
  // Listening
  //

  function flash(button) {
    button.classList.add('on');
    setTimeout(function () { button.classList.remove('on'); }, 300);
  }

  function playSensor(i) {
    var p = patch();
    if (!p) return;
    SOUND.tone(sensorHz(p, i), 0, 1.2);
    flash(ui.tuning[i].play);
  }

  function playKeyboard() {
    var p = patch();
    if (!p) return;
    SOUND.stop();
    for (var i = 0; i < S.SENSORS; ++i) SOUND.tone(sensorHz(p, i), i * 0.2, 0.7);
  }

  // The pitch shifter is heard against sensor 1 of the selected preset.
  function shifterBaseHz() {
    var p = patch();
    return p ? sensorHz(p, 0) : a4() / 2;
  }

  function playCombo(c) {
    var s = shifter();
    if (!s) return;
    var base = shifterBaseHz();
    SOUND.tone(base, 0, 1.3, 0.3);
    SOUND.tone(base * S.shifterRatio(s.semitone[c], s.fineTune[c]), 0, 1.3, 0.5);
    flash(ui.shifter[c].play);
  }

  function playShifter() {
    var s = shifter();
    if (!s) return;
    var base = shifterBaseHz();
    SOUND.stop();
    COMBO_ORDER.forEach(function (c, k) {
      SOUND.tone(base * S.shifterRatio(s.semitone[c], s.fineTune[c]), k * 0.18, 0.6);
    });
  }


  //
  // Selection and tabs
  //

  function selectPatch(b, s) {
    state.bank = b;
    state.slot = s;
    followShifter();
    syncKeyboardPicker();
    render();
  }

  function selectShifter(b, p) {
    state.sBank = b;
    state.sPreset = p;
    setTab('shifter');
    render();
  }

  function selectSensor(i) {
    if (state.sensor === i) return;
    state.sensor = i;
    render();
  }

  function selectCombo(c) {
    if (state.combo === c) return;
    state.combo = c;
    render();
  }

  function setTab(v) {
    state.tab = v;
    if (v !== 'sound') state.side = v;
    renderTabs();
  }


  //
  // Memory actions
  //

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
        setStatus('Copied ' + here + '. Pick a slot and paste, swap or move.');
        break;

      case 'paste':
        if (!clip) return;
        remember();
        row[s] = S.clonePatch(src);
        followShifter();
        break;

      case 'paste-sound':
        if (!cur || !src) return;
        remember();
        S.copySound(cur, src);
        followShifter();
        break;

      case 'paste-tuning':
        if (!cur || !src) return;
        remember();
        S.copyTuning(cur, src);
        break;

      case 'swap':
        if (!clip) return;
        remember();
        state.mem.patches[clip.bank][clip.slot] = cur;
        row[s] = src;
        followShifter();
        setStatus('Swapped ' + here + ' with ' + patchLabel(clip.bank, clip.slot) + '.');
        break;

      case 'move':
        if (!clip || clip.bank !== b || clip.slot === s) return;
        remember();
        var moving = row[clip.slot];
        var dir = s > clip.slot ? 1 : -1;
        for (var i = clip.slot; i !== s; i += dir) row[i] = row[i + dir];
        row[s] = moving;
        setStatus('Moved ' + patchLabel(b, clip.slot) + ' to ' + S.slotName(s) + ', shifting the presets in between.');
        state.clip = { bank: b, slot: s };
        followShifter();
        break;

      case 'revert':
        remember();
        row[s] = S.clonePatch(state.saved.patches[b][s]);
        followShifter();
        break;

      case 'clear':
        if (!cur) return;
        remember();
        row[s] = null;
        break;

      case 'init':
        remember();
        row[s] = S.newPatch();
        followShifter();
        break;
    }
    syncKeyboardPicker();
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
        remember();
        row[p] = S.cloneShifter(src);
        break;

      case 'swap':
        if (!clip) return;
        remember();
        state.mem.shifters[clip.bank][clip.preset] = cur;
        row[p] = src;
        break;

      case 'revert':
        remember();
        row[p] = S.cloneShifter(state.saved.shifters[b][p]);
        break;

      case 'clear':
        if (!cur) return;
        remember();
        row[p] = null;
        break;

      case 'init':
        remember();
        row[p] = S.newShifter();
        break;

      case 'use':
        var pt = patch();
        if (!pt) return;
        remember();
        pt.shifterBank = b;
        pt.shifterPreset = p;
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
    if (/\.scl$/i.test(file.name)) {
      openScala(file);
      return;
    }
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
        forget();
        state.mem = r.memory;
        state.saved = S.cloneMemory(r.memory);
        state.image = r.image;
        state.checksumSpan = r.checksumSpan;
        state.fileName = name;
        state.clip = null;
        state.sClip = null;
        if (!patch()) selectFirstFilled();
        followShifter();
        syncKeyboardPicker();
        if (r.checksumSpan === null) {
          setStatus('Opened ' + name + ', but its checksum doesn’t match, so Export all is off for this file. Single presets can still be exported.', true);
        } else {
          setStatus('Opened ' + name + ': ' + countFilled() + '.');
        }
        break;

      case S.TYPE_PATCH:
        if (state.mem.patches[b][s] && patchDirty(b, s) && !sure) {
          askLoss(patchLabel(b, s), 'Replace', retry);
          return;
        }
        remember();
        state.mem.patches[b][s] = r.patch;
        state.saved.patches[b][s] = S.clonePatch(r.patch);
        followShifter();
        syncKeyboardPicker();
        setStatus('Opened ' + name + ' into ' + patchLabel(b, s) + '.' + warn, !r.checksumOk);
        break;

      case S.TYPE_SHIFTER:
        var sb = state.sBank, sp = state.sPreset;
        if (state.mem.shifters[sb][sp] && shifterDirty(sb, sp) && !sure) {
          askLoss('Pitch shifter ' + shifterLabel(sb, sp), 'Replace', retry);
          return;
        }
        remember();
        state.mem.shifters[sb][sp] = r.shifter;
        state.saved.shifters[sb][sp] = S.cloneShifter(r.shifter);
        setTab('shifter');
        setStatus('Opened ' + name + ' into pitch shifter ' + shifterLabel(sb, sp) + '.' + warn, !r.checksumOk);
        break;
    }
    render();
  }

  function selectFirstFilled() {
    for (var row = 0; row < S.BANKS; ++row) {
      var b = BANK_ROWS[row];
      for (var s = 0; s < S.SLOTS; ++s) {
        if (state.mem.patches[b][s]) {
          state.bank = b;
          state.slot = s;
          return;
        }
      }
    }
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
    ui.soundFields.hidden = !p;
    ui.emptyPatch.hidden = !!p;
    if (p) {
      renderEngine(p);
      renderVariation(p);
      renderKnobs(p);
    }
    renderTuning(p, skip);
    renderShifter(skip);
    renderTabs();
  }

  function renderFile() {
    ui.fileName.textContent = state.fileName || 'No file open';
    ui.fileName.title = state.fileName || '';
    var n = dirtyCount();
    ui.unsaved.hidden = n === 0;
    ui.unsaved.textContent = n + ' not exported';
    ui.unsaved.title = plural(n, 'preset') + ' changed since opened or exported';
    ui.exportAll.disabled = !state.image || state.checksumSpan === null;
    ui.exportAll.title = ui.exportAll.disabled
      ? 'Open a TERRA memory dump first; Export all rewrites it'
      : 'Save every preset as ' + S.DUMP_FILE_NAME;
    ui.undo.disabled = hist.undo.length === 0;
    ui.redo.disabled = hist.redo.length === 0;

    var filled = 0;
    state.mem.patches.forEach(function (bank) { bank.forEach(function (x) { if (x) ++filled; }); });
    ui.presetCount.textContent = filled + ' of 96 in use';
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
        cell.className = 'cell' + (p ? '' : ' empty') + (dirty ? ' dirty' : '') + (clipped ? ' clip' : '');
        if (selected) cell.setAttribute('aria-current', 'true');
        else cell.removeAttribute('aria-current');
        cell.tabIndex = selected ? 0 : -1;
        var label = patchLabel(b, s) + (alg ? ': ' + alg.algorithm.name + ' (' + A.GROUPS[alg.group].name + ')' : ': empty') +
          (dirty ? ', not exported' : '') + (clipped ? ', copied' : '');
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
        sc.className = 'cell' + (sh ? '' : ' empty') + (sd ? ' dirty' : '') + (sClip ? ' clip' : '') + (uses ? ' uses' : '');
        if (sSel) sc.setAttribute('aria-current', 'true');
        else sc.removeAttribute('aria-current');
        sc.tabIndex = sSel ? 0 : -1;
        var sl = 'Pitch shifter ' + shifterLabel(b, s) + (sh ? '' : ': empty') + (sd ? ', not exported' : '') +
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
      ui.algoTitle.textContent = e.algorithm.name;
      var voices = e.algorithm.voices;
      ui.sub.textContent = A.GROUPS[e.group].name + ' ' + (e.index + 1) +
        (voices ? ' · ' + (/^\d+$/.test(voices) ? voices + ' voices' : voices) : '') +
        (e.lowRate ? ' · low sample rate' : '') + ' · ' + S.patchFileName(b, s);
      ui.about.textContent = e.algorithm.about;
    } else {
      ui.algoTitle.textContent = 'Empty';
      ui.sensors.hidden = true;
      ui.note.hidden = true;
      ui.sub.textContent = S.patchFileName(b, s);
      ui.about.textContent = state.fileName
        ? 'Nothing is stored in this slot.'
        : 'Open TERRA___.smp from the stick (hold S and G, then H on TERRA to save it), or start a preset from scratch here.';
    }

    var dirty = patchDirty(b, s);
    $('p-export').disabled = !p;
    $('p-copy').disabled = !p;
    $('p-paste').disabled = $('p-paste2').disabled = !clip || sameSlot || !src;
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
    $('p-move').title = clip ? 'Move ' + patchLabel(clip.bank, clip.slot) + ' here, shifting the presets in between' : 'Copy a preset first';
  }

  function renderEngine(p) {
    var e = algorithmOf(p);
    var alg = e.algorithm;

    var counts = [[], [], [], []];
    state.mem.patches.forEach(function (bank) {
      bank.forEach(function (q) {
        if (!q) return;
        var d = algorithmOf(q);
        counts[d.group][d.index] = (counts[d.group][d.index] || 0) + 1;
      });
    });

    ui.matrix.forEach(function (row, i) {
      row.forEach(function (btn, g) {
        btn.setAttribute('aria-pressed', g === e.group && i === e.index ? 'true' : 'false');
        var n = counts[g][i] || 0;
        btn.count.textContent = n ? String(n) : '';
        btn.count.title = n ? plural(n, 'preset') + ' in memory' : '';
      });
    });
    setTri(ui.engineTri, p.engine, ['Bottom left', 'Middle left: Experimental group', 'Top: low sample rate',
      'Middle right: Bass group', 'Bottom right', 'Bottom middle']);
    ui.lowRate.setAttribute('aria-pressed', String(e.lowRate));

    ui.sensors.textContent = '';
    ui.sensors.hidden = false;
    alg.sensors.forEach(function (text, k) {
      ui.sensors.appendChild(el('li', null, el('b', { text: 'ABCD'[k] }), el('span', { text: text })));
    });
    ui.note.textContent = alg.note || '';
    ui.note.hidden = !alg.note;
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
      row.li.classList.toggle('on', on);
      row.text.textContent = alg.variation[pos];
      labels[bit] = POSITION_NAMES[pos] + ': ' + alg.variation[pos];
    });
    setTri(ui.variationTri, p.variation, labels);

    ui.combos.textContent = '';
    (alg.combos || []).forEach(function (c) {
      ui.combos.appendChild(el('span', null, c.name + ': ', el('b', { text: A.comboValue(c, p.variation) })));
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
    KNOBS.forEach(function (key) {
      var k = ui.knobs[key];
      k.input.value = p[key];
      k.input.style.setProperty('--fill', (p[key] / 255 * 100) + '%');
      k.out.textContent = p[key];
      if (fns[key]) k.fn.textContent = fns[key];
    });
    pressSeg(ui.fx, p.echo ? 'echo' : 'reverb');
    pressSeg(ui.gyro, p.gyro);
    ui.fnGyro.textContent = (p.gyro === 0 ? 'Gyroscope off. ' : 'Sensitivity ' + p.gyro + ' of 6. ') + (alg.gyro || A.DEFAULT_GYRO);
  }

  function renderTuning(p, skip) {
    ui.tuningFields.hidden = !p;
    ui.tEmpty.hidden = !!p;
    $('t-play').disabled = !p || !SOUND.available;
    if (!p) {
      ui.tSummary.textContent = '';
      return;
    }

    var alg = algorithmOf(p).algorithm;
    ui.tIgnored.hidden = !alg.ignoresTuning;
    ui.tIgnored.textContent = alg.ignoresTuning ? alg.name + ': ' + alg.ignoresTuning : '';

    var lo = 127, hi = 0;
    p.semitone.forEach(function (x) { lo = Math.min(lo, x); hi = Math.max(hi, x); });
    ui.tSummary.textContent = patchLabel(state.bank, state.slot) + ' · ' + K.noteName(lo) + ' to ' + K.noteName(hi);

    var saved = state.saved.patches[state.bank][state.slot];
    $('t-revert').disabled = !saved ||
      (saved.semitone.join() === p.semitone.join() && saved.fineTune.join() === p.fineTune.join());

    var fixedRef = +ui.ref.value;
    for (var i = 0; i < S.SENSORS; ++i) {
      var r = ui.tuning[i];
      var semi = p.semitone[i], fine = p.fineTune[i];
      setValue(r.note, semi % 12, skip);
      setValue(r.octave, Math.floor(semi / 12), skip);
      setValue(r.fine, fine, skip);
      setValue(r.cents, trim(S.fineCents(fine), 1), skip);
      setValue(r.hz, trim(sensorHz(p, i), 2), skip);
      r.row.classList.toggle('sel', i === state.sensor);
      r.row.classList.toggle('ref', i === fixedRef);
      r.play.hidden = !SOUND.available;
    }

    // Ratio of the selected sensor to its reference.
    var n = state.sensor;
    var ref = referenceSensor(n);
    var rel = S.sensorRatio(p.semitone[n], p.fineTune[n]) / S.sensorRatio(p.semitone[ref], p.fineTune[ref]);
    $('t-sel-name').textContent = 'Sensor ' + (n + 1);
    $('t-self').hidden = ref !== n;
    $('t-ratio-fields').hidden = ref === n;
    setValue(ui.tDec, trim(rel, 4), skip);
    var f = toFraction(rel, rel * 0.0003);
    setValue(ui.tNum, f.num, skip);
    setValue(ui.tDen, f.den, skip);
    var o = fractionOfOctaves(Math.log2(rel));
    setValue(ui.tLnum, o.num, skip);
    setValue(ui.tLden, o.den, skip);

    // Scale picker.
    var set = setById(state.keys.set) || K.SETS[0];
    ui.ksSet.value = set.id;
    ui.ksRoot.value = state.keys.root;
    setValue(ui.ksOct, state.keys.octave, skip);
    pressSeg(ui.ksSystem, state.keys.system);
    Array.prototype.forEach.call(ui.ksSystem.querySelectorAll('button'), function (btn) { btn.disabled = !K.usesSystem(set); });

    var m = matchKeyboard(p);
    ui.ksMatch.textContent = '';
    if (m) {
      add(ui.ksMatch, ['Plays ', el('b', { text: K.noteName(p.semitone[0]) + ' ' + describeSet(m.set, m.system) }), ' from sensor 1.']);
    } else {
      add(ui.ksMatch, 'Its own tuning: no scale in the list matches.');
    }

    var t = fixedRef < 0 ? 0 : fixedRef;
    Array.prototype.forEach.call(ui.retune.querySelectorAll('button'), function (btn) {
      btn.title = 'Keep each sensor’s note, tuned to ' + btn.textContent.toLowerCase() + ' intervals from sensor ' + (t + 1);
    });

    drawStrip(p);
  }

  function drawStrip(p) {
    var s = ui.strip;
    var W = s.clientWidth;
    if (!W) return;
    var X0 = 12, X1 = W - 12, span = X1 - X0;
    var marks = [];
    for (var i = 0; i < S.SENSORS; ++i) {
      var c = p.semitone[i] * 100 + S.fineCents(p.fineTune[i]);
      marks.push({ i: i, x: X0 + ((c % 1200) + 1200) % 1200 / 1200 * span });
    }
    marks.sort(function (a, b) { return a.x - b.x || a.i - b.i; });
    var levels = [];
    marks.forEach(function (m) {
      var lv = 0;
      while (levels[lv] !== undefined && m.x - levels[lv] < 19) ++lv;
      levels[lv] = m.x;
      m.level = lv;
    });
    var H = 46 + levels.length * 19;
    var base = H - 18;
    s.style.height = H + 'px';
    s.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    s.textContent = '';

    s.appendChild(svg('line', { class: 'base', x1: X0, x2: X1, y1: base, y2: base }));
    var every = span < 300 ? 2 : 1;
    for (var k = 0; k <= 12; ++k) {
      var x = X0 + k / 12 * span;
      s.appendChild(svg('line', { class: 'tick' + (k % 12 === 0 ? ' c' : ''), x1: x, x2: x, y1: base, y2: base + 5 }));
      if (k % every === 0) s.appendChild(svg('text', { class: 'name', x: x, y: base + 15, text: NOTE_NAMES[k % 12] }));
    }
    var fixedRef = +ui.ref.value;
    marks.forEach(function (m) {
      var y = base - 14 - m.level * 19;
      s.appendChild(svg('line', { class: 'stem', x1: m.x, x2: m.x, y1: y + 8, y2: base }));
      var g = svg('g', { class: 'mark' + (m.i === state.sensor ? ' sel' : '') + (m.i === fixedRef ? ' ref' : '') });
      g.appendChild(svg('title', { text: 'Sensor ' + (m.i + 1) }));
      g.appendChild(svg('circle', { cx: m.x, cy: y, r: 9 }));
      g.appendChild(svg('text', { x: m.x, y: y + 0.5, text: String(m.i + 1) }));
      g.addEventListener('click', function () {
        playSensor(m.i);
        state.sensor = m.i;
        render();
      });
      s.appendChild(g);
    });
  }

  function renderShifter(skip) {
    var b = state.sBank, pr = state.sPreset;
    var s = shifter();
    var p = patch();
    var clip = state.sClip;
    var sameSlot = clip && clip.bank === b && clip.preset === pr;
    var used = p && p.shifterBank === b && p.shifterPreset === pr;

    ui.shTitle.textContent = shifterLabel(b, pr) + ' · ' + S.shifterFileName(b, pr);
    ui.shUses.textContent = !p ? 'No preset selected.'
      : used ? 'Used by ' + patchLabel(state.bank, state.slot) + '.'
      : patchLabel(state.bank, state.slot) + ' uses ' + (p.shifterBank < S.SHIFTER_BANKS
        ? shifterLabel(p.shifterBank, p.shifterPreset)
        : 'bank ' + (p.shifterBank + 1) + ' (unknown), preset ' + (p.shifterPreset + 1)) + '.';
    ui.useShifter.hidden = !p || used;
    ui.useShifter.textContent = 'Use with ' + patchLabel(state.bank, state.slot);
    ui.refTri.hidden = !p;
    if (p) {
      var bits = 0;
      if (p.shifterBank < S.SHIFTER_BANKS) bits |= 1 << SHIFTER_BANK_BITS[p.shifterBank];
      SHIFTER_PRESET_BITS.forEach(function (bit, k) {
        if (p.shifterPreset & (1 << k)) bits |= 1 << bit;
      });
      setTri(ui.refTri, bits, ['Preset bit 1', 'Bank 1', 'Bank 2', 'Bank 3', 'Preset bit 4', 'Preset bit 2']);
    }

    $('sh-export').disabled = !s;
    $('sh-play').disabled = !s || !SOUND.available;
    $('sh-copy').disabled = !s;
    $('sh-paste').disabled = !clip || sameSlot || !state.mem.shifters[clip.bank][clip.preset];
    $('sh-swap').disabled = !clip || sameSlot;
    $('sh-revert').disabled = !shifterDirty(b, pr);
    $('sh-clear').disabled = !s;
    ui.shEmpty.hidden = !!s;
    ui.shifterFields.hidden = !s;
    if (!s) return;

    COMBO_ORDER.forEach(function (c) {
      var r = ui.shifter[c];
      var semi = s.semitone[c], fine = s.fineTune[c];
      setValue(r.semi, semi, skip);
      setValue(r.fine, fine, skip);
      setValue(r.cents, trim(S.fineCents(fine), 1), skip);
      r.interval.textContent = K.intervalName(semi) + (fine ? ' ' + signed(S.fineCents(fine), 0) + '¢' : '');
      r.row.classList.toggle('sel', c === state.combo);
      r.play.hidden = !SOUND.available;
    });

    var ratio = S.shifterRatio(s.semitone[state.combo], s.fineTune[state.combo]);
    $('s-sel-name').textContent = ui.shifter[state.combo].name;
    setValue(ui.sDec, trim(ratio, 4), skip);
    var f = toFraction(ratio, ratio * 0.0003);
    setValue(ui.sNum, f.num, skip);
    setValue(ui.sDen, f.den, skip);
    var o = fractionOfOctaves(Math.log2(ratio));
    setValue(ui.sLnum, o.num, skip);
    setValue(ui.sLden, o.den, skip);

    var set = setById(state.fill.set) || K.SETS[0];
    ui.fSet.value = set.id;
    pressSeg(ui.fDir, state.fill.dir);
    pressSeg(ui.fSystem, state.fill.system);
    pressSeg(ui.fOrder, state.fill.order);
    Array.prototype.forEach.call(ui.fSystem.querySelectorAll('button'), function (btn) { btn.disabled = !K.usesSystem(set); });

    var m = matchShifter(s);
    ui.fMatch.textContent = '';
    if (m) {
      add(ui.fMatch, ['Holds ', el('b', { text: describeSet(m.set, m.system) + (m.dir < 0 ? ', down' : ', up') }),
        m.order === 'binary' ? ', in binary order.' : ', by sensors held.']);
    } else {
      add(ui.fMatch, 'Its own intervals: nothing in the list matches.');
    }
  }

  function renderTabs() {
    ui.app.setAttribute('data-tab', state.tab);
    ui.app.setAttribute('data-side', state.side);
    var wide = ui.wide.matches;
    ui.tabs.forEach(function (t) {
      var v = t.getAttribute('data-v');
      t.setAttribute('aria-selected', String(wide ? v === state.side : v === state.tab));
    });
  }


  //
  // Start
  //

  function init() {
    ui.app = $('app');
    ui.status = $('status');
    ui.fileName = $('file-name');
    ui.unsaved = $('unsaved');
    ui.exportAll = $('export-all');
    ui.undo = $('undo');
    ui.redo = $('redo');
    ui.presetCount = $('preset-count');
    ui.title = $('patch-title');
    ui.algoTitle = $('algo-title');
    ui.sub = $('patch-sub');
    ui.about = $('algo-about');
    ui.emptyPatch = $('empty-patch');
    ui.soundFields = $('sound-fields');
    ui.lowRate = $('low-rate');
    ui.sensors = $('algo-sensors');
    ui.note = $('algo-note');
    ui.combos = $('variation-combos');
    ui.fnGyro = $('fn-gyro');
    ui.ref = $('t-ref');
    ui.a4 = $('t-a4');
    ui.tuningFields = $('tuning-fields');
    ui.tEmpty = $('t-empty');
    ui.tSummary = $('t-summary');
    ui.tIgnored = $('t-ignored');
    ui.shTitle = $('sh-title');
    ui.shUses = $('sh-uses');
    ui.useShifter = $('sh-use');
    ui.shEmpty = $('sh-empty');
    ui.shifterFields = $('shifter-fields');
    ui.ask = $('ask');
    ui.askText = $('ask-text');
    ui.askYes = $('ask-yes');
    ui.tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
    ui.wide = window.matchMedia('(min-width: 1600px)');

    buildPatchGrid();
    buildShifterGrid();
    buildMatrix();
    buildVariation();
    buildKnobs();
    buildTuning();
    buildShifter();

    $('open').addEventListener('change', function (ev) {
      openFile(ev.target.files[0]);
      ev.target.value = '';
    });
    ui.exportAll.addEventListener('click', exportAll);
    ui.undo.addEventListener('click', undo);
    ui.redo.addEventListener('click', redo);

    ['export', 'copy', 'paste', 'paste-sound', 'paste-tuning', 'swap', 'move', 'revert', 'clear', 'init'].forEach(function (name) {
      $('p-' + name).addEventListener('click', function () { patchAction(name, false); });
    });
    $('p-init2').addEventListener('click', function () { patchAction('init', false); });
    $('p-paste2').addEventListener('click', function () { patchAction('paste', false); });
    ['export', 'copy', 'paste', 'swap', 'revert', 'clear', 'init', 'use'].forEach(function (name) {
      $('sh-' + name).addEventListener('click', function () { shifterAction(name, false); });
    });
    $('sh-init2').addEventListener('click', function () { shifterAction('init', false); });

    $('t-play').addEventListener('click', playKeyboard);
    $('sh-play').addEventListener('click', playShifter);
    $('t-revert').addEventListener('click', revertTuning);
    $('t-oct-down').addEventListener('click', transpose.bind(null, -12));
    $('t-down').addEventListener('click', transpose.bind(null, -1));
    $('t-up').addEventListener('click', transpose.bind(null, 1));
    $('t-oct-up').addEventListener('click', transpose.bind(null, 12));
    ui.ref.addEventListener('change', function () { render(); });
    ui.a4.addEventListener('change', function () { render(); });

    ui.tabs.forEach(function (t) {
      t.addEventListener('click', function () { setTab(t.getAttribute('data-v')); });
    });
    if (ui.wide.addEventListener) ui.wide.addEventListener('change', renderTabs);

    document.addEventListener('keydown', function (ev) {
      if (ui.ask.open) return;
      var t = ev.target;
      var typing = t && ((t.tagName === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox') ||
        t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
        var k = ev.key.toLowerCase();
        if (typing || (k !== 'z' && k !== 'y')) return;
        ev.preventDefault();
        if (k === 'y' || ev.shiftKey) redo();
        else undo();
        return;
      }
      if (typing || ev.altKey || ev.repeat) return;
      var n = PLAY_KEYS.indexOf(ev.key);
      if (n >= 0 && patch() && SOUND.available) {
        ev.preventDefault();
        playSensor(n);
      }
    });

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

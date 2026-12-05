/*
 * A small plucked tone for hearing tunings in the browser. It is not TERRA's
 * sound, only a way to check pitches and intervals.
 */
(function () {
  'use strict';

  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null;
  var out = null;
  var voices = [];

  function context() {
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      out = ctx.createGain();
      out.gain.value = 0.22;
      var comp = ctx.createDynamicsCompressor();
      out.connect(comp);
      comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // One note: a triangle wave through a soft low-pass, fading over `length`
  // seconds, starting `delay` seconds from now.
  function tone(freq, delay, length, level) {
    var c = context();
    if (!c || !(freq >= 16 && freq <= 16000)) return;
    var t = c.currentTime + (delay || 0) + 0.01;
    var len = length || 0.9;

    var osc = c.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    var filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(9000, freq * 5);
    var gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level || 0.6, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + len + 0.05);

    var v = { osc: osc, gain: gain };
    voices.push(v);
    osc.onended = function () {
      gain.disconnect();
      voices.splice(voices.indexOf(v), 1);
    };
  }

  function stop() {
    if (!ctx) return;
    var t = ctx.currentTime;
    voices.slice().forEach(function (v) {
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setTargetAtTime(0.0001, t, 0.01);
      try { v.osc.stop(t + 0.06); } catch (e) { /* already stopped */ }
    });
  }

  window.TerraSound = { available: !!AC, tone: tone, stop: stop };
})();

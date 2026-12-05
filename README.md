# TERRA patch editor

A preset editor for the [SOMA TERRA](https://somasynths.com/terra/) synthesizer.
It reads and writes the `.smp` files TERRA saves to a USB stick: single
presets, pitch shifter presets and the full memory dump.

Open `index.html` in a browser. There is nothing to install or build, it works
offline, and files never leave your computer.

## Layout

Everything is on one screen. The memory map stays on the left; the sound of
the chosen preset fills the middle, with the keyboard tuning and the pitch
shifter beside it on wide screens (1600 pixels and up) or behind tabs on
laptops. Each part fits its own column, so nothing needs scrolling down to
find. On a phone the parts stack.

Dark or light follows the system setting.

## What it does

- **Memory map.** All 96 presets and 24 pitch shifter presets at a glance,
  with each preset's algorithm group, unexported changes and the pitch shifter
  the current preset uses. Arrow keys move around the grid.
- **Algorithms by name.** The engine byte is decoded the way TERRA reads it:
  group (Polyphonic, Experimental, Bass, Solo), one of eight algorithms, and
  the low sample rate switch. All 32 are laid out as on the instrument, with
  the manual's description, voice count and what Sea, Sun and sensors A–D do,
  and how many presets in the file use each one.
- **Variations explained.** Each of the six variation switches is labelled
  with what it does in the selected algorithm, and paired switches show the
  level or LFO waveform they add up to.
- **Scales for the keyboard.** Pick a scale, a root note and octave and a
  tuning system (equal, 5-limit just or Pythagorean), press Apply, and the
  twelve sensors play it upwards from sensor 1. There are 22 scales and
  modes, chords and intervals that repeat up the octaves, and microtonal sets
  (quarter tones, 19, 22, 17, 10 and 5 equal, Bohlen–Pierce, harmonics 8–19).
  The editor also says which scale a preset already plays, if any.
- **Scala files.** Load any `.scl` scale from the
  [Scala archive](https://www.huygens-fokker.org/scala/) or your own, by the
  `.scl` key or by dropping it on the page. It joins both lists.
- **Fine tuning.** Every sensor can be set by note, fine-tune step, cents,
  hertz, decimal ratio, fraction or fraction of an octave, against a fixed
  sensor or the previous one. A strip shows where the twelve pitches fall in
  the octave. Transpose by semitones or octaves, retune the current notes to
  equal, just or Pythagorean, and change the A4 reference for the hertz
  column.
- **Pitch shifter fills.** Fill the 16 sensor combinations with a scale,
  chord, harmonic series or Scala file, upwards or downwards, single sensors
  first or in binary order, then adjust each interval by hand.
- **Listen.** Play buttons sound each sensor, the whole keyboard or every
  pitch shifter interval in the browser, and the keys 1–9, 0, - and = play
  sensors 1–12. It is a plain tone for checking pitches, not TERRA's sound.
- **Undo.** Ctrl+Z (Cmd+Z) undoes any edit, Ctrl+Shift+Z or Ctrl+Y redoes.
- **Copy, paste, swap and move** presets, or paste only the sound or only the
  tuning from one preset into another.
- **Export** single files under the names TERRA expects, or the whole memory
  as `TERRA_ED.smp` (needs an opened dump, which it rewrites, leaving any
  bytes it doesn't understand untouched).

## Getting files on and off TERRA

With a FAT32 stick inserted, hold **S**, pick a bank and a preset, and press
**H** while still holding **S** to save that preset; hold **S** and **G**, then
press **H**, to save everything. Loading works the same way with **L**, into
the slot you pick. TERRA loads the first matching file it finds, so keep one
file of each kind on the stick. See "Saving presets to a USB drive" in the
manual.

## Tests

```
npm test
```

Runs the file format, algorithm table and scale tests with Node's built-in
test runner (Node 18 or later, no dependencies).

## Files

| Path | |
|---|---|
| `index.html`, `css/editor.css` | The page |
| `js/smp.js` | Reading and writing `.smp` files, checksums, pitch maths |
| `js/algorithms.js` | The 32 algorithms, transcribed from the TERRA manual |
| `js/scales.js` | Scales, tuning systems and the Scala file reader |
| `js/sound.js` | The test tone |
| `js/editor.js` | The editor |
| `fonts/` | IBM Plex Mono and Sans (SIL Open Font License, see the `OFL-*.txt` files) |
| `FORMAT.md` | The file format |
| `test/` | Tests |

## Credits

Based on Chris Pacejo's [TERRA patch editor](https://gitlab.com/cpacejo/terra)
and file format notes. Algorithm names and descriptions are from SOMA's TERRA
user manual: names in quotes there (most of the Solo group, a few basses) are
SOMA's own, and the rest are short labels drawn from the manual's
descriptions.

Not affiliated with SOMA Laboratory.

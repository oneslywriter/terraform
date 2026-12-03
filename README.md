# TERRA patch editor

A preset editor for the [SOMA TERRA](https://somasynths.com/terra/) synthesizer.
It reads and writes the `.smp` files TERRA saves to a USB stick: single
presets, pitch shifter presets and the full memory dump.

Open `index.html` in a browser. There is nothing to install or build, it works
offline, and files never leave your computer.

## What it does

- **Memory map.** All 96 presets and 24 pitch shifter presets at a glance,
  with each preset's algorithm group, unexported changes and the pitch shifter
  the current preset uses. Arrow keys move around the grid.
- **Algorithms by name.** The engine byte is decoded the way TERRA reads it:
  group (Polyphonic, Experimental, Bass, Solo), one of eight algorithms, and
  the low sample rate switch. All 32 are laid out as on the instrument, with
  the manual's description, voice count and what Sea, Sun and sensors A–D do.
- **Variations explained.** Each of the six variation switches is labelled
  with what it does in the selected algorithm, and paired switches show the
  level or LFO waveform they add up to.
- **Tuning.** Every sensor can be set by note, fine-tune step, cents, hertz,
  decimal ratio, fraction or fraction of an octave, against a fixed sensor or
  the previous one. A strip shows where the twelve pitches fall in the octave.
  Includes transpose, chromatic reset and just intonation.
- **Pitch shifter presets** with the same tuning tools for all 16 combinations.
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

Runs the file format and algorithm table tests with Node's built-in test
runner (Node 18 or later, no dependencies).

## Files

| Path | |
|---|---|
| `index.html`, `css/editor.css` | The page |
| `js/smp.js` | Reading and writing `.smp` files, checksums, pitch maths |
| `js/algorithms.js` | The 32 algorithms, transcribed from the TERRA manual |
| `js/editor.js` | The editor |
| `FORMAT.md` | The file format |
| `test/` | Tests |

## Credits

Based on Chris Pacejo's [TERRA patch editor](https://gitlab.com/cpacejo/terra)
and file format notes. Algorithm names and descriptions are from SOMA's TERRA
user manual: names in quotes there (most of the Solo group, a few basses) are
SOMA's own, and the rest are short labels drawn from the manual's
descriptions.

Not affiliated with SOMA Laboratory.

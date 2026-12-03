# TERRA `.smp` file format

Notes on the files SOMA TERRA reads from and writes to a USB stick. The byte
layout was worked out by Chris Pacejo ([terra-smp.txt][upstream]); the meaning
of the engine and variation bits comes from the TERRA user manual (v1.4) and
SOMA's firmware 1.7 notes.

All multi-byte numbers are little-endian unless noted.

## The triangle

Most settings are six bits, one per sensor of the Triangular
Indicator-Controller. TERRA numbers them clockwise from the bottom left, and
bit *n − 1* is position *n*:

```
        3                 0x04
      2   4           0x02    0x08
    1   6   5     0x01    0x20    0x10
```

## Header (16 bytes)

| Offset | Size | Contents |
|---|---|---|
| 0x00 | 4 | `SOMA` (ASCII) |
| 0x04 | 4 | Type: 2 = one preset, 3 = full memory dump, 4 = one pitch shifter preset |
| 0x08 | 4 | `TERR` (ASCII) |
| 0x0c | 4 | Checksum of the body |

The checksum is CRC-32/MPEG-2 (polynomial 0x04C11DB7, initial value
0xFFFFFFFF, no reflection, no final XOR) fed one little-endian 32-bit word at
a time, which is what the STM32 CRC unit computes. It covers the whole record
for single presets and pitch shifter presets. For dumps the editor checks
whether it covers the whole body or only the first 0xF00 bytes, and refuses to
rewrite a dump when neither matches.

## File names

TERRA saves `TER_B<bank>P<preset>.smp` (preset A–D or 1–12),
`TER_PS<bank>N<preset>.smp` and `TERRA___.smp`. When loading it takes the first
file it finds matching `TER_B*P**.smp`, `TER_PS*N*.smp` or `TERRA_**.smp`, into
whichever slot is selected on the instrument, so the name does not choose the
slot.

## Full dump (type 3)

| Body offset | Contents |
|---|---|
| 0x000–0xBFF | 6 banks × 16 presets × 32 bytes |
| 0xC00–0xEFF | 3 banks × 8 pitch shifter presets × 32 bytes |
| 0xF00–0xFBF | 0xFF |

Preset banks are stored in the order 1, 4, 6, 5, 3, 2 (one bank per 0x200
bytes). Within a bank the presets run A, B, C, D, 1 … 12. Pitch shifter banks
are stored 1 (left), 2 (top), 3 (right), 0x100 bytes each.

An erased record (all 0xFF) is an empty slot.

## Preset (32 bytes)

| Offset | Bits | Contents |
|---|---|---|
| 0x00–0x0B | low 7 | Pitch of sensors 1–12 in semitones (48 = C4, 57 = A4) |
| 0x00–0x02 | top bit | Pitch shifter preset, bits 0–2 (bottom row left, middle, right) |
| 0x03–0x04 | top bit | Pitch shifter bank, bits 0–1 (0 left, 1 top, 2 right) |
| 0x05–0x0B | top bit | Unknown; the editor keeps whatever it read |
| 0x0C–0x17 | s8 | Fine tune of sensors 1–12 |
| 0x18 | bit 7 | Variation bit 0 |
| 0x18 | bit 6 | Echo (off = Reverb) |
| 0x18 | bits 0–5 | Engine (triangle bits, see below) |
| 0x19 | bits 3–7 | Variation bits 1–5 |
| 0x19 | bits 0–2 | Gyroscope sensitivity |
| 0x1A | u8 | Note decay knob |
| 0x1B | u8 | Sea knob |
| 0x1C | u8 | Sun knob |
| 0x1D | u8 | FX time knob |
| 0x1E | u8 | FX mix knob |
| 0x1F | u8 | Parameter decay knob |

Fine tune steps are about 0.8% of a semitone: a positive value *f* multiplies
the frequency by 1 + *f* × 0.059 / 127, a negative one by 1 + *f* × 0.056 / 128,
so the range reaches the neighbouring semitone on either side.

### Engine bits

| Position | Bit | Meaning |
|---|---|---|
| Top (3) | 0x04 | Low sample rate: halves the DSP clock |
| Middle left (2) | 0x02 | Group, low bit |
| Middle right (4) | 0x08 | Group, high bit |
| Bottom left (1) | 0x01 | Algorithm, value 1 |
| Bottom middle (6) | 0x20 | Algorithm, value 2 |
| Bottom right (5) | 0x10 | Algorithm, value 4 |

Groups: neither middle bit = Polyphonic, left = Experimental, right = Bass,
both = Solo. The 32 algorithms and what each variation bit does in them are
listed in [`js/algorithms.js`](js/algorithms.js).

### Variation bits

Also in triangle order. Their meaning depends on the algorithm. Where the
manual pairs a "less significant" and a "more significant" switch (always
middle left and middle right), the four combinations give levels 1–4 in the
order off/off, left, right, both.

## Pitch shifter preset (32 bytes)

| Offset | Contents |
|---|---|
| 0x00–0x0F | Interval in semitones (s8) for each of the 16 sensor combinations |
| 0x10–0x1F | Fine tune (s8), same steps as above |

The combination index is a 4-bit number, one bit per pitch shifter sensor,
with the lowest sensor as the least significant bit. Index 0 is "nothing
pressed".

## SysEx (firmware 1.7)

SOMA documents a SysEx interface that carries the same `.smp` data:

```
F0 7E 54 45 52 <command> <bank> <preset> <command> <data …> F7
```

Bank is 0–5 (bank numbers counted clockwise from the lower left, as above) or
0x7F for a full dump; preset is 0–15 (A–D, 1–12) or 0x7F for the live preset.
Every 4 file bytes travel as 5 data bytes, high bits first:
`0000 b0[7:4]`, `0 b0[3:0] b1[7:5]`, `0 b1[4:0] b2[7:6]`, `0 b2[5:0] b3[7]`,
`0 b3[6:0]`.

| Command | Meaning |
|---|---|
| 0x00 / 0x01 | Read / write full dump |
| 0x02 / 0x03 | Read / write all pitch shifters |
| 0x04 / 0x05 | Read / write one pitch shifter |
| 0x06 / 0x07 | Read / write one preset |
| 0x08 / 0x09 | Read / write a preset's sound data |
| 0x0A / 0x0B | Read / write a preset's tuning |

TERRA answers with the same header, the command, bank and preset, an
acknowledgement byte (0 = success) and the requested file.

## Easter eggs

From the original notes:

- Bank 6, preset 8: "spooky". Bank 6, preset 7 is fun too.
- Voder with all pitch shifter sensors pressed: throat singing.

[upstream]: https://gitlab.com/cpacejo/terra/-/blob/main/terra-smp.txt

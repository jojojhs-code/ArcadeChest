#!/usr/bin/env python3
"""Music mood loops for Arcade Chest.

Four soft, modern synth loops (hub / calm / arcade / tense), generated with
the Python standard library only (wave, math, random, os, struct).

Design notes:
  * Instruments are layered sine partials only -- marimba (fundamental +
    ~4x partial, fast decay), glass pluck (longer, brighter partials),
    pad (detuned sine pairs, slow attack/release) and a round sine bass.
    No square waves, no buzzers, nothing 80s-chiptune.
  * Each mood is a real chord progression (add9 / minor-9 voicings) with a
    deterministic arpeggio + sparse melody, so loops feel composed rather
    than random, and sit quietly under gameplay.
  * Seamless loop: the pattern is rendered for loop_length + CROSSFADE,
    with the pattern repeating into the extra tail (so note tails from the
    end of the loop are present). The tail is then equal-power crossfaded
    over the head and truncated -- sample N-1 flows straight into sample 0.
  * 22050 Hz mono 16-bit keeps each ~13-16 s loop around 600 KB.
  * Loudness: gentle tanh soft-clip, then RMS-normalized to a low target
    with a peak ceiling, so music never fights the sound effects.

Outputs:
  assets/sounds/music/{hub,calm,arcade,tense}.wav
"""
import math
import os
import random
import struct
import wave

SR = 22050
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "assets", "sounds", "music")
CROSSFADE = 0.6          # seconds of tail folded over the head
RMS_TARGET = 0.10        # deliberately low; player volume lowers it further
PEAK_CEILING = 0.72

random.seed(20261227)


def freq(midi):
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


# --------------------------------------------------------------------------
# Voices. Each adds into `buf` starting at sample `start` (may run past the
# loop end into the crossfade tail; samples beyond the buffer are dropped).
# --------------------------------------------------------------------------

def _add(buf, start, samples):
    lo = max(0, start)
    end = min(len(buf), start + len(samples))
    for i in range(lo, end):
        buf[i] += samples[i - start]


def pluck(buf, start, midi, gain, kind):
    """Marimba / glass note: sine partials with exponential decay."""
    if kind == "marimba":
        partials = ((1.0, 1.0), (3.98, 0.34), (9.2, 0.07))
        decay, dur, attack = 7.5, 0.85, 0.003
    else:  # glass
        partials = ((1.0, 1.0), (2.0, 0.28), (2.99, 0.12), (4.16, 0.05))
        decay, dur, attack = 2.6, 1.9, 0.006
    f = freq(midi)
    n = int(SR * dur)
    out = [0.0] * n
    for ratio, pgain in partials:
        w = 2.0 * math.pi * f * ratio / SR
        # Higher partials decay faster, like a real struck bar / glass.
        d = decay * (1.0 + 0.55 * (ratio - 1.0))
        amp = gain * pgain
        for i in range(n):
            t = i / SR
            env = math.exp(-d * t)
            if t < attack:
                env *= t / attack
            out[i] += amp * env * math.sin(w * i)
    _add(buf, start, out)


def bass_note(buf, start, midi, gain, dur):
    """Round sine bass with a whisper of 2nd harmonic and soft edges."""
    f = freq(midi)
    n = int(SR * dur)
    w1 = 2.0 * math.pi * f / SR
    w2 = 2.0 * w1
    attack = min(0.02, dur * 0.15)
    out = [0.0] * n
    for i in range(n):
        t = i / SR
        # Smooth bump envelope: quick-ish in, gentle out, no clicks.
        env = min(1.0, t / attack) * (0.35 + 0.65 * math.exp(-1.6 * t / dur))
        tail = dur - t
        if tail < 0.06:
            env *= tail / 0.06
        out[i] = gain * env * (math.sin(w1 * i) + 0.18 * math.sin(w2 * i))
    _add(buf, start, out)


def pad_chord(buf, start, midis, gain, dur):
    """Detuned sine pairs per chord tone, raised-cosine swell in/out.

    Adjacent chords overlap slightly (caller extends dur), so harmony
    changes melt into each other instead of stepping.
    """
    n = int(SR * dur)
    env = [0.0] * n
    for i in range(n):
        x = i / n
        # Raised cosine over the whole chord: 0 at both ends, 1 mid-way,
        # flattened a little so the middle sustains.
        env[i] = math.sin(math.pi * x) ** 0.7
    per = gain / max(1, len(midis))
    for midi in midis:
        f = freq(midi)
        for detune_cents in (-5.0, 5.0):
            fd = f * (2.0 ** (detune_cents / 1200.0))
            w = 2.0 * math.pi * fd / SR
            w2 = 2.0 * w
            out = [per * 0.5 * env[i] * (math.sin(w * i) + 0.10 * math.sin(w2 * i))
                   for i in range(n)]
            _add(buf, start, out)


def soft_kick(buf, start, gain):
    """Felt, not heard: sine pitch-drop, very short and quiet."""
    n = int(SR * 0.16)
    phase = 0.0
    out = [0.0] * n
    for i in range(n):
        t = i / SR
        f = 52.0 + 68.0 * math.exp(-28.0 * t)
        phase += 2.0 * math.pi * f / SR
        out[i] = gain * math.exp(-16.0 * t) * math.sin(phase)
    _add(buf, start, out)


def shaker(buf, start, gain, rng):
    """Breathy off-beat tick: low-passed noise, heavily damped."""
    n = int(SR * 0.07)
    y = 0.0
    out = [0.0] * n
    for i in range(n):
        t = i / SR
        x = rng.random() * 2.0 - 1.0
        y += 0.22 * (x - y)
        env = math.sin(math.pi * i / n) ** 1.5
        out[i] = gain * env * y
    _add(buf, start, out)


# --------------------------------------------------------------------------
# Composition. A chord is (bass_midi, pad_midis, arp_midis). Melodies are
# (bar, beat, midi, gain) glass notes, sparse on purpose.
# --------------------------------------------------------------------------

MOODS = {
    # Warm welcome-home feel: Cmaj9 - Am9 - Fmaj9 - Gadd9, gentle marimba.
    "hub": dict(
        bpm=72, bars=4,
        chords=[
            (48, [60, 64, 71, 74], [72, 76, 79, 83]),   # Cmaj9
            (45, [57, 60, 64, 71], [69, 72, 76, 79]),   # Am9
            (41, [57, 60, 64, 67], [69, 72, 76, 77]),   # Fmaj9
            (43, [59, 62, 64, 69], [71, 74, 76, 79]),   # Gadd9
        ],
        arp_pattern=[0, 1, 2, 3, 2, 1, 2, 3],   # eighth-note indices
        arp_kind="marimba", arp_gain=0.16,
        pad_gain=0.20, bass_gain=0.20, bass_style="half",
        melody=[(0, 0.0, 79, .13), (0, 2.5, 76, .11), (1, 1.0, 81, .12),
                (2, 0.0, 77, .13), (2, 3.0, 76, .10), (3, 1.5, 74, .11),
                (3, 3.0, 79, .10)],
        kick=0.0, shaker_gain=0.0,
    ),
    # Puzzle focus: Fmaj9 - Cmaj9 - Dm9 - Bbmaj9, sparse glass, lots of air.
    "calm": dict(
        bpm=64, bars=4,
        chords=[
            (41, [57, 60, 64, 67], [69, 72, 76, 79]),   # Fmaj9
            (48, [60, 64, 67, 71], [72, 76, 79, 83]),   # Cmaj9
            (50, [57, 60, 64, 65], [69, 72, 76, 77]),   # Dm9
            (46, [58, 62, 65, 69], [70, 74, 77, 81]),   # Bbmaj9
        ],
        arp_pattern=[0, None, 2, None, 1, None, 3, None],
        arp_kind="glass", arp_gain=0.11,
        pad_gain=0.24, bass_gain=0.17, bass_style="whole",
        melody=[(0, 2.0, 81, .09), (1, 1.0, 79, .09), (2, 3.0, 77, .08),
                (3, 2.0, 81, .09)],
        kick=0.0, shaker_gain=0.0,
    ),
    # Bouncy but soft: D - Bm - G - A twice, marimba eighths, round bass
    # pulse, felt kick on quarters, breathy off-beat shaker.
    "arcade": dict(
        bpm=124, bars=8,
        chords=[
            (50, [62, 66, 69], [74, 78, 81, 86]),       # D
            (47, [62, 66, 71], [74, 78, 83, 86]),       # Bm
            (43, [59, 62, 67], [71, 74, 79, 83]),       # G
            (45, [61, 64, 69], [73, 76, 81, 85]),       # A
        ] * 2,
        arp_pattern=[0, 1, 2, 3, 2, 3, 1, 2],
        arp_kind="marimba", arp_gain=0.15,
        pad_gain=0.13, bass_gain=0.20, bass_style="pulse",
        melody=[(0, 0.0, 86, .10), (1, 2.0, 83, .10), (2, 0.0, 83, .10),
                (3, 2.0, 85, .10), (4, 0.0, 86, .10), (5, 2.0, 83, .10),
                (6, 1.0, 79, .09), (7, 3.0, 81, .09)],
        kick=0.16, shaker_gain=0.05,
    ),
    # Low-time pressure without alarm bells: Dm - Dm - Bb - Gm - Dm - A,
    # low eighth-note pulse, dark pad, sparse high glass, heartbeat kick.
    "tense": dict(
        bpm=96, bars=6,
        chords=[
            (38, [57, 62, 65], [74, 77, 81]),           # Dm
            (38, [57, 62, 65, 69], [74, 77, 81]),       # Dm(add11-ish)
            (46, [58, 62, 65], [74, 77, 82]),           # Bb
            (43, [58, 62, 67], [74, 79, 82]),           # Gm
            (38, [57, 62, 65], [74, 77, 81]),           # Dm
            (45, [57, 61, 64], [73, 76, 81]),           # A
        ],
        arp_pattern=[0, None, None, 1, None, None, 2, None],
        arp_kind="glass", arp_gain=0.09,
        pad_gain=0.18, bass_gain=0.22, bass_style="tense_pulse",
        melody=[(0, 3.0, 81, .08), (2, 1.0, 82, .08), (4, 3.0, 81, .08),
                (5, 2.0, 85, .07)],
        kick=0.13, shaker_gain=0.0,
    ),
}


def render(spec):
    beat = 60.0 / spec["bpm"]
    bar = beat * 4.0
    loop_dur = bar * spec["bars"]
    n_loop = int(round(loop_dur * SR))
    n_fade = int(round(CROSSFADE * SR))
    buf = [0.0] * (n_loop + n_fade)
    rng = random.Random(1234)  # same humanization every run

    def at(seconds):
        return int(round(seconds * SR))

    # Schedule the whole pattern, then schedule it again shifted by one
    # loop so the crossfade tail contains the true continuation (note
    # tails + the first notes of the next pass). Only the shifted copy's
    # first CROSSFADE seconds survive the fold-over below.
    for shift in (0.0, loop_dur):
        for bar_idx, (bass, pad, arp) in enumerate(spec["chords"]):
            t0 = shift + bar_idx * bar

            # Pad: slight overlap into the next chord for a melted change.
            pad_chord(buf, at(t0 - 0.15), pad, spec["pad_gain"], bar + 0.3)

            # Bass.
            style = spec["bass_style"]
            if style == "whole":
                bass_note(buf, at(t0), bass, spec["bass_gain"], bar * 0.98)
            elif style == "half":
                bass_note(buf, at(t0), bass, spec["bass_gain"], beat * 1.9)
                bass_note(buf, at(t0 + 2 * beat), bass + 7,
                          spec["bass_gain"] * 0.7, beat * 1.9)
            elif style == "pulse":
                for eighth in range(8):
                    note = bass + (12 if eighth % 4 == 2 else 0)
                    bass_note(buf, at(t0 + eighth * beat / 2), note,
                              spec["bass_gain"] * (0.9 if eighth % 2 else 1.0),
                              beat * 0.46)
            elif style == "tense_pulse":
                for eighth in range(8):
                    note = bass + (12 if eighth == 6 else 0)
                    bass_note(buf, at(t0 + eighth * beat / 2), note,
                              spec["bass_gain"] * (0.75 + 0.045 * eighth),
                              beat * 0.44)

            # Arpeggio (eighth notes; None = rest).
            for eighth, idx in enumerate(spec["arp_pattern"]):
                if idx is None:
                    continue
                vel = 0.88 + 0.24 * rng.random()
                accent = 1.12 if eighth % 4 == 0 else 1.0
                pluck(buf, at(t0 + eighth * beat / 2), arp[idx % len(arp)],
                      spec["arp_gain"] * vel * accent, spec["arp_kind"])

            # Felt kick / shaker.
            if spec["kick"]:
                beats = (0, 2) if spec["bass_style"] == "tense_pulse" else (0, 1, 2, 3)
                for b in beats:
                    soft_kick(buf, at(t0 + b * beat), spec["kick"])
            if spec["shaker_gain"]:
                for eighth in (1, 3, 5, 7):
                    shaker(buf, at(t0 + eighth * beat / 2),
                           spec["shaker_gain"], rng)

        # Sparse glass melody.
        for bar_idx, beat_pos, midi, gain in spec["melody"]:
            pluck(buf, at(shift + bar_idx * bar + beat_pos * beat),
                  midi, gain, "glass")

    # Fold the tail over the head (equal-power), then truncate to the loop.
    out = buf[:n_loop]
    for i in range(n_fade):
        x = i / n_fade
        head_w = math.sin(0.5 * math.pi * x)
        tail_w = math.cos(0.5 * math.pi * x)
        out[i] = out[i] * head_w + buf[n_loop + i] * tail_w

    # Gentle soft-clip, then RMS-normalize low with a peak ceiling.
    out = [math.tanh(1.15 * s) for s in out]
    rms = math.sqrt(sum(s * s for s in out) / len(out)) or 1.0
    gain = RMS_TARGET / rms
    peak = max(abs(s) for s in out) * gain
    if peak > PEAK_CEILING:
        gain *= PEAK_CEILING / peak
    out = [s * gain for s in out]
    return out, loop_dur


def write_wav(path, samples):
    frames = b"".join(
        struct.pack("<h", max(-32767, min(32767, int(round(s * 32767)))))
        for s in samples
    )
    with wave.open(path, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(SR)
        wav.writeframes(frames)


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, spec in MOODS.items():
        samples, dur = render(spec)
        path = os.path.join(OUT, name + ".wav")
        write_wav(path, samples)
        rms = math.sqrt(sum(s * s for s in samples) / len(samples))
        peak = max(abs(s) for s in samples)
        # Loop seam check: last->first step vs. typical adjacent step.
        seam = abs(samples[0] - samples[-1])
        print("%-7s %5.2fs  %6.1f KB  RMS %.3f  peak %.3f  seam %.4f"
              % (name, dur, os.path.getsize(path) / 1024.0, rms, peak, seam))


if __name__ == "__main__":
    main()

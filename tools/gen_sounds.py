#!/usr/bin/env python3
"""Modern per-game sound pack for Arcade Chest (v2).

Soft synthesized instruments only — no square waves, no harsh buzzers:
layered sine partials (inharmonic per timbre), a quiet sub-octave body,
a filtered-noise touch transient, gentle stereo detune/width, and a
short cross-panned echo tail on success/win. Each of the 20 games has
its own root note, motif intervals and timbre family, so games sound
related (one polished family) but individually recognizable.
Loudness is normalized per kind (RMS target + soft peak ceiling), all
sounds are short, stereo 24 kHz/16-bit WAV.

Outputs (filenames/API unchanged):
  assets/sounds/games/<game>-{tap,move,success,error,win}.wav
  assets/sounds/{tap,success,error,win}.wav   (generic UI identity)
  src/gameSounds.ts                            (require map)
"""
import math, os, random, struct, wave

SR = 24000
ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'assets', 'sounds', 'games')
os.makedirs(OUT, exist_ok=True)
random.seed(11)

# ---------------------------------------------------------------- synth core
# timbre: (partial ratios, partial gains, decay/s, attack s, noise gain, noise LP)
TIMBRES = {
    'glass':   ((1, 2.76, 5.40, 8.93), (1, .38, .16, .05), 5.5, .003, .05, .55),
    'marimba': ((1, 3.98, 9.20),       (1, .42, .10),       11., .002, .10, .35),
    'felt':    ((1, 2.00, 3.01, 4.16), (1, .45, .18, .06),  6.5, .006, .04, .30),
    'wood':    ((1, 2.42, 4.90),       (1, .50, .14),       22., .001, .22, .28),
    'water':   ((1, 2.02, 3.90),       (1, .30, .08),       6.,  .008, .16, .10),
    'card':    ((1, 2.00, 3.00),       (1, .22, .06),       13., .004, .55, .42),
    'paper':   ((1, 2.00, 3.02),       (1, .26, .07),       12., .004, .38, .34),
    'metal':   ((1, 2.74, 4.07, 5.43), (1, .55, .30, .14),  8.,  .002, .14, .60),
    'pop':     ((1, 2.00, 3.00),       (1, .30, .08),       17., .003, .06, .45),
}

def _noise(n, lp, decay, swell=0.0):
    out, y, hp = [], 0.0, 0.0
    for i in range(n):
        t = i / SR
        x = random.random() * 2 - 1
        y += lp * (x - y)              # one-pole low-pass
        hp += 0.04 * (y - hp)          # gentle high-pass (remove rumble)
        env = math.exp(-decay * t) * (min(1.0, t / swell) if swell else 1.0)
        out.append(env * (y - hp) * 2.4)
    return out

def voice(freq, dur, timbre, glide=0.0, pan=0.0, gain=1.0):
    """One soft note -> stereo [(l, r), ...] with detuned chorus layer."""
    ratios, gains, decay, attack, ngain, nlp = TIMBRES[timbre]
    n = int(SR * dur)
    noise = _noise(n, nlp, decay * 2.2) if ngain else [0.0] * n
    lp_, rp_ = math.sqrt((1 - pan) / 2), math.sqrt((1 + pan) / 2)
    out = []
    phase = phase_d = phase_sub = 0.0
    for i in range(n):
        t = i / SR
        f = freq * math.exp(glide * t)          # smooth pitch glide (semitone-ish rate)
        phase += 2 * math.pi * f / SR
        phase_d += 2 * math.pi * f * 1.0023 / SR  # +4 cents chorus layer
        phase_sub += 2 * math.pi * f * 0.5 / SR
        env = min(1.0, t / attack) ** 0.7 * math.exp(-decay * t)
        main = sum(g * math.sin(phase * r) * math.exp(-decay * (0.55 * r) * t)
                   for r, g in zip(ratios, gains))
        chorus = 0.35 * sum(g * math.sin(phase_d * r) * math.exp(-decay * (0.55 * r) * t)
                            for r, g in zip(ratios, gains))
        sub = 0.32 * math.sin(phase_sub) * math.exp(-decay * 0.8 * t) if freq >= 160 else 0.0
        s = gain * (env * (main + sub) + ngain * noise[i])
        out.append((s * lp_, gain * (env * (chorus + main * 0.82 + sub) + ngain * noise[i] * 0.85) * rp_))
    return out

def mix(*tracks):
    n = max(len(t) for t in tracks)
    out = [[0.0, 0.0] for _ in range(n)]
    for tr in tracks:
        for i, (l, r) in enumerate(tr):
            out[i][0] += l; out[i][1] += r
    return [(l, r) for l, r in out]

def delay(track, sec):
    return [(0.0, 0.0)] * int(SR * sec) + list(track)

def echo(track, taps=((0.115, .16), (0.23, .07))):
    """Short cross-panned echo = modern spacious tail, kept subtle."""
    layers = [track]
    for sec, g in taps:
        layers.append(delay([(r * g, l * g) for l, r in track], sec))
    return mix(*layers)

def seq(freqs, step, dur, timbre, pans=None, gains=None):
    tracks = []
    for i, f in enumerate(freqs):
        pan = pans[i] if pans else (-0.25 if i % 2 == 0 else 0.25)
        gain = gains[i] if gains else 1.0
        tracks.append(delay(voice(f, dur, timbre, pan=pan, gain=gain), step * i))
    return mix(*tracks)

def knock(freq, dur=0.16):
    """Wooden knock: pitch-dropping sine body + soft noise tick, stereo."""
    n = int(SR * dur); out = []; phase = 0.0
    noise = _noise(n, .30, 55)
    for i in range(n):
        t = i / SR
        f = freq * (1.55 * math.exp(-38 * t) + 0.72)
        phase += 2 * math.pi * f / SR
        s = math.exp(-30 * t) * math.sin(phase) + 0.35 * noise[i]
        out.append((s * .72, s * .66))
    return out

def write(path, track, rms_target):
    # trim to where the tail is inaudible, 8 ms fade-out, DC removal
    mono_peak = [max(abs(l), abs(r)) for l, r in track]
    last = max((i for i, v in enumerate(mono_peak) if v > 0.004), default=len(track) - 1)
    track = track[:min(len(track), last + int(SR * 0.03))]
    fade = min(len(track), int(SR * 0.008))
    track = [(l * (1 - max(0, i - (len(track) - fade)) / fade),
              r * (1 - max(0, i - (len(track) - fade)) / fade))
             for i, (l, r) in enumerate(track)]
    rms = math.sqrt(sum(l * l + r * r for l, r in track) / (2 * len(track))) or 1e-9
    g = rms_target / rms
    frames = b''.join(
        struct.pack('<hh', int(max(-1, min(1, math.tanh(l * g * 1.15) / 1.15)) * 32767 * 0.92),
                    int(max(-1, min(1, math.tanh(r * g * 1.15) / 1.15)) * 32767 * 0.92))
        for l, r in track)
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(frames)
    return len(track) / SR

# ---------------------------------------------------------------- game pack
# game: (root midi, timbre, success motif semitones, win motif semitones)
GAMES = {
    'matching':    (76, 'glass',   (0, 4, 7),    (0, 4, 7, 12, 16)),
    'warship':     (55, 'water',   (0, 3, 7),    (0, 3, 7, 12, 15)),
    'snake':       (72, 'pop',     (0, 7, 12),   (0, 4, 7, 12, 19)),
    '2048':        (69, 'marimba', (0, 4, 9),    (0, 4, 9, 12, 16)),
    'sudoku':      (74, 'paper',   (0, 5, 9),    (0, 5, 9, 12, 17)),
    'mines':       (67, 'metal',   (0, 3, 10),   (0, 3, 7, 10, 15)),
    'memory':      (79, 'glass',   (0, 7, 4),    (0, 4, 7, 11, 12)),
    'tictac':      (71, 'wood',    (0, 4, 7),    (0, 7, 4, 12, 16)),
    'connect4':    (65, 'wood',    (0, 5, 7),    (0, 5, 9, 12, 17)),
    'solitaire':   (70, 'card',    (0, 4, 11),   (0, 4, 7, 11, 16)),
    'word':        (73, 'felt',    (0, 5, 9),    (0, 5, 9, 14, 17)),
    'blocks':      (64, 'wood',    (0, 7, 9),    (0, 4, 9, 12, 19)),
    'hangman':     (68, 'paper',   (0, 3, 8),    (0, 3, 8, 12, 15)),
    'checkers':    (60, 'wood',    (0, 4, 7),    (0, 4, 7, 12, 16)),
    'boltsort':    (63, 'metal',   (0, 6, 10),   (0, 3, 6, 10, 15)),
    'petqueens':   (77, 'glass',   (0, 4, 11),   (0, 7, 11, 12, 16)),
    'arenasnake':  (70, 'pop',     (0, 3, 10),   (0, 3, 10, 12, 19)),
    'arrowescape': (75, 'marimba', (0, 7, 9),    (0, 7, 9, 12, 21)),
    'mazeroller':  (66, 'water',   (0, 5, 12),   (0, 5, 9, 12, 17)),
    'helixbounce': (78, 'pop',     (0, 9, 12),   (0, 4, 9, 12, 21)),
}
RMS = {'tap': .16, 'move': .17, 'success': .20, 'error': .17, 'win': .21}
hz = lambda midi: 440.0 * 2 ** ((midi - 69) / 12)

def make(root_midi, timbre, motif, win_motif):
    base = hz(root_midi)
    if timbre == 'wood':
        tap = knock(base * 1.5)
        move = knock(base)
        success = echo(mix(knock(base), delay(knock(base * 1.5), .075),
                           delay(voice(base * 2, .4, 'marimba', gain=.5), .15)))
    elif timbre == 'card':
        tap = mix(voice(base, .2, timbre, gain=.45),
                  [(l, r) for l, r in zip(_noise(int(SR*.09), .42, 20), _noise(int(SR*.09), .42, 20))])
        move = mix(voice(base * .89, .24, timbre, gain=.4),
                   [(l, r) for l, r in zip(_noise(int(SR*.17), .36, 11, .035), _noise(int(SR*.17), .36, 11, .035))])
        success = echo(seq([hz(root_midi + s) for s in motif], .085, .45, 'felt'))
    elif timbre == 'water':
        tap = voice(base * 2, .3, timbre, glide=-.55)
        move = mix(voice(base * 1.5, .34, timbre, glide=-.35, gain=.7),
                   [(l * .5, r * .5) for l, r in zip(_noise(int(SR*.3), .09, 7, .07), _noise(int(SR*.3), .09, 7, .07))])
        success = echo(seq([hz(root_midi + 12 + s) for s in motif], .1, .5, timbre))
    elif timbre == 'pop':
        tap = voice(base, .16, timbre, glide=.85)
        move = voice(base * .8, .15, timbre, glide=.55)
        success = echo(seq([hz(root_midi + s) for s in motif], .07, .3, timbre))
    else:
        tap = voice(base, .24, timbre)
        move = voice(base * .89, .2, timbre, pan=.15)
        success = echo(seq([hz(root_midi + s) for s in motif], .085, .5, timbre))
    # soft low "not quite": two descending felt notes, never a buzzer
    error = seq([hz(root_midi - 5), hz(root_midi - 9)], .13, .34, 'felt',
                pans=(-.1, .1), gains=(.8, .9))
    win = echo(seq([hz(root_midi + s) for s in win_motif], .105, .55, timbre if timbre != 'wood' else 'marimba',
                   gains=(.85, .9, .95, 1.0, 1.05)))
    # sparkle octave on the final win note
    win = mix(win, delay(voice(hz(root_midi + win_motif[-1] + 12), .4, 'glass', gain=.28), .105 * (len(win_motif) - 1)))
    return {'tap': tap, 'move': move, 'success': success, 'error': error, 'win': win}

total = 0
for game, (root, timbre, motif, win_motif) in GAMES.items():
    for kind, track in make(root, timbre, motif, win_motif).items():
        d = write(os.path.join(OUT, f'{game}-{kind}.wav'), track, RMS[kind])
        total += os.path.getsize(os.path.join(OUT, f'{game}-{kind}.wav'))
        print(f'{game}-{kind}: {d:.2f}s')
# generic UI identity: soft felt/glass, distinct from any single game
for kind, track in make(72, 'felt', (0, 4, 9), (0, 4, 9, 12, 16)).items():
    if kind == 'move':
        continue
    write(os.path.join(ROOT, 'assets', 'sounds', f'{kind}.wav'), track, RMS[kind])

lines = ['// Generated by tools/gen_sounds.py — modern per-game sound identities.']
lines.append('export const GAME_SOUNDS: Record<string, Record<string, any>> = {')
for game in GAMES:
    reqs = ', '.join(f"{k}: require('../assets/sounds/games/{game}-{k}.wav')" for k in ['tap', 'move', 'success', 'error', 'win'])
    lines.append(f"  '{game}': {{ {reqs} }},")
lines.append('};')
with open(os.path.join(ROOT, 'src', 'gameSounds.ts'), 'w') as f:
    f.write('\n'.join(lines) + '\n')
print(f'sounds: {len(os.listdir(OUT))} game files, {total/1e6:.2f} MB')

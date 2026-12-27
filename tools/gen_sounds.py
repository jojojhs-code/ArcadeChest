#!/usr/bin/env python3
"""Modern per-game sound pack for Arcade Chest.
Soft synthesized instruments (marimba/glass/wood/card/water) — no square-wave 80s bleeps.
Each game gets its own base pitch + timbre so it has a sound identity.
Outputs assets/sounds/games/<game>-<kind>.wav and src/gameSounds.ts require map.
"""
import math, os, random, struct, wave

SR = 22050
ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'assets', 'sounds', 'games')
os.makedirs(OUT, exist_ok=True)
random.seed(7)

def write(name, samples):
    # gentle limiter + fade edges
    peak = max(1e-6, max(abs(s) for s in samples))
    g = min(1.0, 0.82 / peak)
    frames = b''.join(struct.pack('<h', int(max(-1, min(1, s * g)) * 32767)) for s in samples)
    with wave.open(os.path.join(OUT, name), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(frames)

def tone(freq, dur, decay=9, harm=(1, .35, .12), attack=0.004, glide=0.0):
    n = int(SR * dur); out = []
    for i in range(n):
        t = i / SR; f = freq * (1 + glide * t)
        env = min(1, t / attack) * math.exp(-decay * t)
        out.append(env * sum(a * math.sin(2 * math.pi * f * (k + 1) * t) for k, a in enumerate(harm)))
    return out

def knock(freq, dur=0.14):
    # wooden knock: fast pitch drop sine + tiny noise tick
    n = int(SR * dur); out = []
    for i in range(n):
        t = i / SR; f = freq * (1.6 * math.exp(-40 * t) + 0.7)
        out.append(math.exp(-34 * t) * math.sin(2 * math.pi * f * t) + 0.25 * math.exp(-160 * t) * (random.random() * 2 - 1))
    return out

def noise(dur, lp=0.18, decay=7, swell=0.0):
    n = int(SR * dur); out = []; y = 0.0
    for i in range(n):
        t = i / SR; x = random.random() * 2 - 1
        y += lp * (x - y)
        env = math.exp(-decay * t) * (min(1, t / swell) if swell else 1)
        out.append(env * y * 2.2)
    return out

def mix(*tracks):
    n = max(len(t) for t in tracks); out = [0.0] * n
    for tr in tracks:
        for i, s in enumerate(tr): out[i] += s
    return out

def seq(notes, step=0.09, **kw):
    tracks = []
    for i, f in enumerate(notes):
        tracks.append([0.0] * int(SR * step * i) + tone(f, kw.pop('dur', 0.5) if i == 0 else 0.5, **kw))
    return mix(*tracks)

# game: (base Hz, timbre) timbre in glass|marimba|wood|water|card|metal|paper|pop
GAMES = {
    'matching': (659, 'glass'), 'warship': (196, 'water'), 'snake': (523, 'pop'),
    '2048': (440, 'marimba'), 'sudoku': (587, 'paper'), 'mines': (392, 'metal'),
    'memory': (784, 'glass'), 'tictac': (494, 'wood'), 'connect4': (349, 'wood'),
    'solitaire': (466, 'card'), 'word': (554, 'paper'), 'blocks': (330, 'wood'),
    'hangman': (415, 'paper'), 'checkers': (262, 'wood'),
    'boltsort': (311, 'metal'), 'petqueens': (698, 'glass'), 'arenasnake': (466, 'pop'),
    'arrowescape': (622, 'marimba'), 'mazeroller': (370, 'water'), 'helixbounce': (740, 'pop'),
}
HARM = {'glass': (1, .18, .45, .1), 'marimba': (1, .5, .08), 'paper': (1, .25, .05),
        'metal': (1, .6, .4, .25), 'pop': (1, .3), 'water': (1, .2), 'wood': (1, .4), 'card': (1, .2)}
DECAY = {'glass': 6, 'marimba': 11, 'paper': 14, 'metal': 9, 'pop': 16, 'water': 5, 'wood': 20, 'card': 12}

def make(game, base, tim):
    h, d = HARM[tim], DECAY[tim]
    if tim == 'wood':
        tap = knock(base * 1.4); move = knock(base); success = mix(knock(base), [0]*int(SR*.07)+knock(base*1.5))
    elif tim == 'card':
        tap = noise(0.09, lp=0.35, decay=18); move = noise(0.16, lp=0.3, decay=10, swell=0.03)
        success = mix(noise(0.14, lp=0.3, decay=10), tone(base * 1.5, 0.35, decay=8, harm=h))
    elif tim == 'water':
        tap = mix(tone(base * 2, 0.3, decay=7, harm=h, glide=-0.6), noise(0.2, lp=0.08, decay=9))
        move = noise(0.35, lp=0.06, decay=6, swell=0.08)
        success = mix(tone(base * 2, 0.45, decay=5, harm=h, glide=-0.4), noise(0.4, lp=0.07, decay=7, swell=0.05))
    elif tim == 'pop':
        tap = tone(base, 0.12, decay=22, harm=h, glide=0.8)
        move = tone(base * 0.75, 0.1, decay=24, harm=h, glide=0.5)
        success = mix(tone(base, 0.16, decay=18, harm=h, glide=1.1), [0]*int(SR*.06)+tone(base*1.5, 0.2, decay=14, harm=h, glide=0.7))
    else:
        tap = tone(base, 0.22, decay=d + 4, harm=h)
        move = tone(base * 0.89, 0.18, decay=d + 5, harm=h)
        success = seq([base, base * 1.25, base * 1.5], step=0.07, decay=d, harm=h)
    error = tone(base * 0.5, 0.28, decay=10, harm=(1, .25), glide=-0.25)  # soft low thud, no buzzer
    win = seq([base, base * 1.25, base * 1.5, base * 2], step=0.11, decay=max(4, d - 3), harm=h)
    for kind, samples in [('tap', tap), ('move', move), ('success', success), ('error', error), ('win', win)]:
        write(f'{game}-{kind}.wav', samples)

for game, (base, tim) in GAMES.items():
    make(game, base, tim)
# modern generic UI sounds replace old tap/success/error/win
for kind in ['tap', 'success', 'error', 'win']:
    src = os.path.join(OUT, f'2048-{kind}.wav')
    dst = os.path.join(ROOT, 'assets', 'sounds', f'{kind}.wav')
    with open(src, 'rb') as a, open(dst, 'wb') as b: b.write(a.read())

lines = ['// Generated by tools/gen_sounds.py — modern per-game sound identities.']
lines.append('export const GAME_SOUNDS: Record<string, Record<string, any>> = {')
for game in GAMES:
    reqs = ', '.join(f"{k}: require('../assets/sounds/games/{game}-{k}.wav')" for k in ['tap','move','success','error','win'])
    lines.append(f"  '{game}': {{ {reqs} }},")
lines.append('};')
with open(os.path.join(ROOT, 'src', 'gameSounds.ts'), 'w') as f:
    f.write('\n'.join(lines) + '\n')
print('sounds:', len(os.listdir(OUT)), 'files')

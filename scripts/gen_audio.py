#!/usr/bin/env python3
"""Процедурный генератор звукового пака «Буквенный луг».

Синтезирует офлайн-ассеты (WAV, mono 22050 Hz, 16-bit): мягкий музыкальный луп,
короткие SFX и эмбиенты четырёх арен. Все звуки спокойные, без резких транзиентов,
пик ограничен (~0.3). Права на процедурный синтез — собственные (без заимствований).

Запуск: python3 scripts/gen_audio.py [outdir]   (по умолчанию ../audio относительно скрипта)
"""
import math, os, random, struct, sys, wave

SR = 22050
random.seed(20261124)

def silence(dur):
    return [0.0] * int(SR * dur)

def add(buf, start, samples, gain=1.0):
    i0 = int(start * SR)
    for i, s in enumerate(samples):
        j = i0 + i
        if 0 <= j < len(buf):
            buf[j] += s * gain

def env(n, attack, decay):
    a = max(1, int(attack * SR)); d = max(1, int(decay * SR))
    out = []
    for i in range(n):
        if i < a:
            out.append(i / a)
        else:
            out.append(math.exp(-(i - a) / d))
    return out

def bell(freq, dur, amp=0.3, bright=0.35):
    n = int(SR * dur); e = env(n, 0.004, dur * 0.35); out = []
    for i in range(n):
        t = i / SR
        s = math.sin(2 * math.pi * freq * t) + bright * math.sin(2 * math.pi * freq * 2 * t) * math.exp(-t * 6)
        out.append(amp * e[i] * s)
    return out

def pluck(freq, dur, amp=0.3):
    n = int(SR * dur); e = env(n, 0.002, dur * 0.25); out = []
    for i in range(n):
        t = i / SR
        s = math.sin(2 * math.pi * freq * t) + 0.4 * math.sin(2 * math.pi * freq * 3 * t) * math.exp(-t * 12)
        out.append(amp * e[i] * s)
    return out

def thud(freq, dur, amp=0.3):
    n = int(SR * dur); e = env(n, 0.002, dur * 0.3); out = []
    for i in range(n):
        t = i / SR
        f = freq * (1 - 0.4 * min(1, t / dur))
        out.append(amp * e[i] * math.sin(2 * math.pi * f * t))
    return out

def noise(dur, amp=0.2, lp=None, hp=None):
    n = int(SR * dur); out = []; y = 0.0; prev = 0.0
    for i in range(n):
        x = random.uniform(-1, 1)
        if lp is not None:
            y += lp * (x - y)
        else:
            y = x
        v = y
        if hp is not None:
            v = y - prev
            prev = y
        out.append(amp * v)
    return out

def whoosh(dur, amp=0.25, rise=True):
    n = int(SR * dur); out = []; y = 0.0
    for i in range(n):
        x = random.uniform(-1, 1)
        cut = 0.05 + 0.3 * (i / n if rise else 1 - i / n)
        y += cut * (x - y)
        e = math.sin(math.pi * i / n) ** 1.5
        out.append(amp * e * y)
    return out

def chirp(f0, f1, dur, amp=0.12):
    n = int(SR * dur); e = env(n, 0.01, dur * 0.4); out = []
    ph = 0.0
    for i in range(n):
        t = i / SR
        f = f0 + (f1 - f0) * (t / dur)
        ph += 2 * math.pi * f / SR
        out.append(amp * e[i] * math.sin(ph))
    return out

def swell(dur, amp=0.2, cycles=2):
    # periodic wave swell (seamless loop): filtered noise amplitude modulated by whole cycles
    n = int(SR * dur); out = []; y = 0.0
    for i in range(n):
        x = random.uniform(-1, 1)
        y += 0.08 * (x - y)
        m = 0.5 + 0.5 * math.sin(2 * math.pi * cycles * i / n - math.pi / 2)
        out.append(amp * m * y)
    return out

def wind(dur, amp=0.15, cycles=1):
    n = int(SR * dur); out = []; y = 0.0
    for i in range(n):
        x = random.uniform(-1, 1)
        y += 0.03 * (x - y)
        m = 0.6 + 0.4 * math.sin(2 * math.pi * cycles * i / n)
        out.append(amp * m * y)
    return out

def limit(buf, peak=0.3):
    m = max(1e-9, max(abs(s) for s in buf))
    g = peak / m if m > peak else 1.0
    return [s * g for s in buf]

def fade_loop(buf, fade=0.4):
    n = int(fade * SR)
    for i in range(n):
        w = i / n
        buf[i] *= w
        buf[-1 - i] *= w
    return buf

def write(name, buf, outdir):
    buf = limit(buf)
    path = os.path.join(outdir, name)
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32767)) for s in buf))
    return path, len(buf) / SR

def main():
    outdir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "audio")
    os.makedirs(outdir, exist_ok=True)
    made = []

    # --- music loop: gentle pentatonic bells + soft pad, 24 s seamless ---
    dur = 24.0
    m = silence(dur)
    pent = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25]
    t = 0.6
    idx = 0
    while t < dur - 1.5:
        f = pent[idx % len(pent)]
        add(m, t, bell(f, 1.6, amp=0.16, bright=0.25))
        if idx % 4 == 0:
            add(m, t, bell(f / 2, 2.4, amp=0.08, bright=0.1))
        t += random.choice([0.9, 1.2, 1.5, 1.8])
        idx += 1
    # soft pad chord (whole cycles for seamless loop)
    n = int(SR * dur)
    for i in range(n):
        tt = i / SR
        pad = (math.sin(2 * math.pi * 130.81 * tt) + math.sin(2 * math.pi * 196.0 * tt) + math.sin(2 * math.pi * 261.63 * tt)) / 3
        m[i] += 0.035 * pad * (0.7 + 0.3 * math.sin(2 * math.pi * tt / dur))
    made.append(write("music_loop.wav", fade_loop(m), outdir))

    # --- SFX ---
    made.append(write("sfx_tap.wav", pluck(660, 0.16, 0.25), outdir))
    made.append(write("sfx_place.wav", thud(220, 0.22, 0.28), outdir))
    made.append(write("sfx_pin.wav", bell(523.25, 0.3, 0.2) , outdir))
    b = silence(0.5); add(b, 0, bell(523.25, 0.3, 0.18)); add(b, 0.12, bell(659.25, 0.35, 0.18)); made.append(write("sfx_pin.wav", b, outdir))
    b = silence(0.5); add(b, 0, bell(659.25, 0.3, 0.16)); add(b, 0.12, bell(523.25, 0.35, 0.16)); made.append(write("sfx_unpin.wav", b, outdir))
    made.append(write("sfx_undo.wav", pluck(440, 0.18, 0.2), outdir))
    b = silence(0.9)
    for k, f in enumerate([523.25, 659.25, 783.99]):
        add(b, k * 0.14, bell(f, 0.5, 0.16))
    made.append(write("sfx_word.wav", b, outdir))
    made.append(write("sfx_disperse.wav", whoosh(0.5, 0.2, rise=False), outdir))
    b = silence(0.3); add(b, 0, pluck(660, 0.14, 0.18)); add(b, 0.09, pluck(880, 0.14, 0.18)); made.append(write("sfx_copy.wav", b, outdir))
    made.append(write("sfx_delete.wav", thud(160, 0.2, 0.2), outdir))
    made.append(write("sfx_sway.wav", whoosh(0.4, 0.12, rise=True), outdir))
    made.append(write("sfx_stone.wav", thud(120, 0.25, 0.26), outdir))
    made.append(write("sfx_slide.wav", whoosh(0.6, 0.14, rise=True), outdir))

    # --- arena ambience loops (12 s, seamless) ---
    b = silence(12.0)
    add(b, 0, wind(12.0, 0.06, cycles=1))
    for t in [1.0, 3.4, 6.2, 9.1]:
        add(b, t, chirp(2200, 3000, 0.18, 0.05)); add(b, t + 0.22, chirp(2600, 2100, 0.15, 0.04))
    made.append(write("amb_meadow.wav", fade_loop(b), outdir))
    b = silence(12.0)
    add(b, 0, wind(12.0, 0.09, cycles=1))
    for t in [2.2, 7.6]:
        add(b, t, chirp(1500, 1900, 0.25, 0.04))
    made.append(write("amb_forest.wav", fade_loop(b), outdir))
    b = silence(12.0)
    add(b, 0, swell(12.0, 0.16, cycles=2))
    add(b, 0, wind(12.0, 0.04, cycles=1))
    made.append(write("amb_beach.wav", fade_loop(b), outdir))
    b = silence(12.0)
    add(b, 0, wind(12.0, 0.10, cycles=1))
    made.append(write("amb_snow.wav", fade_loop(b), outdir))

    for path, d in made:
        print(f"{os.path.basename(path):20s} {d:5.2f}s  {os.path.getsize(path)//1024:5d} KB")

if __name__ == "__main__":
    main()

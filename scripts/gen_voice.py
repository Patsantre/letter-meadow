"""Generate Russian letter names. Requires espeakng-loader and macOS afconvert."""
import ctypes as c
import subprocess
import tempfile
import wave
from pathlib import Path
import espeakng_loader

root = Path(espeakng_loader.__file__).parent
lib = c.CDLL(str(root / 'libespeak-ng.dylib'))
rate = lib.espeak_Initialize(2, 0, str(root).encode(), 0)
assert rate > 0 and lib.espeak_SetVoiceByName(b'ru') == 0
chunks = []

@c.CFUNCTYPE(c.c_int, c.POINTER(c.c_short), c.c_int, c.c_void_p)
def receive(samples, count, events):
    if count:
        chunks.append(c.string_at(samples, count * 2))
    return 0

lib.espeak_SetSynthCallback(receive)
names = 'а бэ вэ гэ дэ е ё жэ зэ и и-краткое ка эль эм эн о пэ эр эс тэ у эф ха цэ че ша ща твёрдый-знак ы мягкий-знак э ю я'.split()
out = Path(__file__).resolve().parents[1] / 'src/assets/audio/voice/ru'
out.mkdir(parents=True, exist_ok=True)
for letter, name in zip('абвгдеёжзийклмнопрстуфхцчшщъыьэюя', names):
    chunks.clear()
    data = name.replace('-', ' ').encode() + bytes(1)
    assert lib.espeak_Synth(data, len(data), 0, 1, 0, 1, None, None) == 0
    assert chunks
    with tempfile.NamedTemporaryFile(suffix='.wav') as f:
        with wave.open(f.name, 'wb') as wav:
            wav.setparams((1, 2, rate, 0, 'NONE', ''))
            wav.writeframes(b''.join(chunks))
        subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', f.name, str(out / (letter + '.m4a'))], check=True)

# Voice to text for Wingman: it loads the model once, then takes a line of JSON a recording, {id, wav: base64}, and answers
# with one, {id, language, text}. Started by ears.js. With mlx-whisper on a Mac, else with faster-whisper.
import base64
import io
import json
import os
import sys
import wave

import numpy as np

os.environ["HF_HUB_OFFLINE"] = "1"  # it never asks the net for anything
MODEL = sys.argv[1]
SPOKEN = tuple(os.environ.get("WINGMAN_LANGUAGES", "en").split(","))  # left to itself it takes a short sentence for any language

sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")


def tell(**what):
    print(json.dumps(what, ensure_ascii=False), flush=True)


def read(wav):
    """What record.js writes: 16 bits, one channel. The model wants 16000 a second."""
    with wave.open(io.BytesIO(wav)) as w:
        rate, channels = w.getframerate(), w.getnchannels()
        sound = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    sound = sound.reshape(-1, channels).mean(axis=1)
    if rate != 16000:
        n = int(len(sound) * 16000 / rate)
        sound = np.interp(np.arange(n) * rate / 16000, np.arange(len(sound)), sound).astype(np.float32)
    return sound


def on_the_mac():
    import mlx_whisper

    def run(sound, language=None):
        r = mlx_whisper.transcribe(sound, path_or_hf_repo=MODEL, language=language, condition_on_previous_text=False, verbose=None)
        parts = r["segments"]
        return r["language"], r["text"].strip(), sum(p["avg_logprob"] for p in parts) / max(1, len(parts))

    def hear(sound):
        language, text, _ = run(sound)
        if language not in SPOKEN:
            language, text, _ = max((run(sound, k) for k in SPOKEN), key=lambda r: r[2])
        return language, text

    run(np.zeros(16000, np.float32))  # the first use is the slow one
    return hear


def on_this_computer():
    from faster_whisper import WhisperModel

    def load():
        """The graphics card when NVIDIA's cuBLAS is there (a sentence in under a second), else the processor (about 15 s)."""
        cublas = os.path.join(sys.prefix, "Lib", "site-packages", "nvidia", "cublas", "bin")
        if os.path.isdir(cublas):
            os.add_dll_directory(cublas)
            os.environ["PATH"] = cublas + os.pathsep + os.environ["PATH"]
            try:
                m = WhisperModel(MODEL, device="cuda", compute_type="int8_float16")
                m.detect_language(np.zeros(16000, np.float32))  # a missing piece shows only at the first use, which is also the slow one
                return m
            except Exception as e:
                print(f"hear.py: not on the graphics card: {e}", file=sys.stderr)
        return WhisperModel(MODEL, device="cpu", compute_type="int8", cpu_threads=4)

    model, how = load(), dict(vad_filter=True, condition_on_previous_text=False, beam_size=1)

    def hear(sound):
        parts, about = model.transcribe(sound, **how)
        if about.language not in SPOKEN:
            chances = dict(about.all_language_probs or [])
            parts, about = model.transcribe(sound, language=max(SPOKEN, key=lambda k: chances.get(k, 0)), **how)
        return about.language, " ".join(p.text.strip() for p in parts).strip()

    return hear


hear = on_the_mac() if sys.platform == "darwin" else on_this_computer()
tell(ready=True)
for line in sys.stdin:
    if not line.strip():
        continue
    asked = json.loads(line)
    try:
        sound = read(base64.b64decode(asked["wav"]))
        # in silence the model makes words up
        language, text = hear(sound) if len(sound) and np.abs(sound).max() > 0.03 else ("", "")
        tell(id=asked["id"], language=language, text=text if any(c.isalnum() for c in text) else "")
    except Exception as e:  # one bad recording does not end it
        tell(id=asked["id"], error=str(e))

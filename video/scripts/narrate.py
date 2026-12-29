#!/usr/bin/env python3
"""One audio clip per narration line, with an offline voice (Kokoro). Writes <out>/<line-id>.wav and <out>/durations.json.

usage: narrate.py SCENE.json OUT_DIR [--voice af_heart] [--speed 0.95] [--model DIR]
The model files (kokoro-v1.0.onnx, voices-v1.0.bin) are read from --model (default /tmp/kmodel); nothing is fetched.
A line's `say` text is what the voice reads when set; the captions always use `text`.
"""
import argparse, json, os
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

SR = 24000

def trim(a, th=0.004, pad=0.04):
    idx = np.where(np.abs(a) > th)[0]
    if len(idx) == 0:
        return a
    return a[max(0, idx[0] - int(pad * SR)): idx[-1] + int(pad * SR)]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene"); ap.add_argument("out")
    ap.add_argument("--voice", default="af_heart"); ap.add_argument("--speed", type=float, default=0.95)
    ap.add_argument("--model", default="/tmp/kmodel")
    a = ap.parse_args()
    scene = json.load(open(a.scene))
    os.makedirs(a.out, exist_ok=True)
    k = Kokoro(os.path.join(a.model, "kokoro-v1.0.onnx"), os.path.join(a.model, "voices-v1.0.bin"))
    durations = {}
    for step in scene["steps"]:
        for line in step["lines"]:
            audio, sr = k.create(line.get("say") or line["text"], voice=a.voice, speed=a.speed, lang="en-us")
            assert sr == SR
            audio = trim(audio)
            sf.write(os.path.join(a.out, line["id"] + ".wav"), audio, SR, subtype="PCM_16")
            durations[line["id"]] = len(audio) / SR
    json.dump({"voice": a.voice, "speed": a.speed, "durations": durations}, open(os.path.join(a.out, "durations.json"), "w"), indent=1)
    print("clips:", len(durations))

main()

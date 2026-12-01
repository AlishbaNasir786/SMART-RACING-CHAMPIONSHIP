"""Reproduce the project's original revving exhaust loop (no external assets).
Six-cylinder four-stroke approximation: 3600 crank RPM, 180 Hz firing rate.
All oscillations have integer cycles in four seconds for a seamless loop.
"""
import math
import struct
import wave
from pathlib import Path

sample_rate, seconds = 44100, 4
output = Path(__file__).resolve().parents[1] / 'public/audio/touring-engine.wav'
samples = []
for index in range(sample_rate * seconds):
    time = index / sample_rate
    crank = 2 * math.pi * 60 * time
    firing = crank * 3 + .10 * math.sin(crank) + .045 * math.sin(2 * crank + .7)
    # Band-limited combustion pulses give the rev sweep exhaust harmonics,
    # rather than a nearly pure bass hum. No continuous noise/hiss is added.
    harmonics = [.42, .28, .18, .11, .075, .05, .035, .02]
    engine = sum(gain * math.sin((k + 1) * firing + .12 * k)
                 for k, gain in enumerate(harmonics))
    engine += .10 * math.sin(crank + .4)
    envelope = 1 + .045 * math.sin(2 * math.pi * 4 * time)
    value = .44 * math.tanh(engine * envelope * 1.3)
    samples.append(round(value * 32767))
# Keep the periodic waveform intact, but put the loop seam at a low-slope
# sample pair so even the brighter exhaust harmonics have a quiet boundary.
seam = min(range(len(samples)), key=lambda i: abs(samples[i] - samples[i - 1]))
samples = samples[seam:] + samples[:seam]
with wave.open(str(output), 'wb') as audio:
    audio.setparams((1, 2, sample_rate, 0, 'NONE', 'not compressed'))
    audio.writeframes(struct.pack('<' + 'h' * len(samples), *samples))
print(f'Generated {output}: {seconds}s mono PCM16 at {sample_rate} Hz')

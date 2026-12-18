"""Generate the looping focus sounds in web/public/sounds.

These are synthesised rather than sampled so the repository stays free of
third-party audio licensing, and so anyone can regenerate them:

    python scripts/generate_sounds.py

Each clip is mono 16-bit PCM at 22.05 kHz and crossfades its own tail into its
head, so looping it produces no click. Standard library only -- no numpy.
"""
from __future__ import annotations

import math
import random
import struct
import wave
from pathlib import Path

SAMPLE_RATE = 22_050
DURATION_SECONDS = 6.0
CROSSFADE_SECONDS = 0.75
OUTPUT_DIR = Path(__file__).resolve().parent.parent / "web" / "public" / "sounds"

TOTAL_SAMPLES = int(SAMPLE_RATE * DURATION_SECONDS)
CROSSFADE_SAMPLES = int(SAMPLE_RATE * CROSSFADE_SECONDS)


def _one_pole_lowpass(samples: list[float], cutoff_hz: float) -> list[float]:
    """Simple one-pole low-pass; enough to turn harsh noise into something soft."""
    dt = 1.0 / SAMPLE_RATE
    rc = 1.0 / (2 * math.pi * cutoff_hz)
    alpha = dt / (rc + dt)
    out: list[float] = []
    previous = 0.0
    for sample in samples:
        previous += alpha * (sample - previous)
        out.append(previous)
    return out


def _one_pole_highpass(samples: list[float], cutoff_hz: float) -> list[float]:
    dt = 1.0 / SAMPLE_RATE
    rc = 1.0 / (2 * math.pi * cutoff_hz)
    alpha = rc / (rc + dt)
    out: list[float] = []
    previous_in = 0.0
    previous_out = 0.0
    for sample in samples:
        previous_out = alpha * (previous_out + sample - previous_in)
        previous_in = sample
        out.append(previous_out)
    return out


def _normalise(samples: list[float], peak: float = 0.85) -> list[float]:
    largest = max((abs(s) for s in samples), default=0.0)
    if largest == 0:
        return samples
    scale = peak / largest
    return [s * scale for s in samples]


def _render_extra(length: int) -> int:
    """Clips are generated long, then the tail is folded back for the crossfade."""
    return length + CROSSFADE_SAMPLES


def brown_noise(length: int) -> list[float]:
    """Integrated white noise: the deep, even hiss people use to block speech."""
    out: list[float] = []
    value = 0.0
    for _ in range(length):
        value += random.uniform(-1.0, 1.0) * 0.02
        value = max(-1.0, min(1.0, value * 0.998))
        out.append(value)
    return _normalise(_one_pole_highpass(out, 25.0))


def rain(length: int) -> list[float]:
    """Filtered hiss plus sparse droplet transients."""
    base = [random.uniform(-1.0, 1.0) for _ in range(length)]
    body = _one_pole_lowpass(base, 2_200.0)
    body = _one_pole_highpass(body, 220.0)

    out = [s * 0.55 for s in body]
    droplets = int(length / SAMPLE_RATE * 55)  # ~55 droplets a second
    for _ in range(droplets):
        start = random.randrange(0, max(1, length - 400))
        amplitude = random.uniform(0.15, 0.5)
        pitch = random.uniform(1_400.0, 3_400.0)
        for offset in range(300):
            decay = math.exp(-offset / 60.0)
            out[start + offset] += (
                amplitude * decay * math.sin(2 * math.pi * pitch * offset / SAMPLE_RATE)
            )
    return _normalise(out)


def waves(length: int) -> list[float]:
    """Noise under a slow swell, about one breath every eight seconds."""
    base = [random.uniform(-1.0, 1.0) for _ in range(length)]
    body = _one_pole_lowpass(base, 1_100.0)

    out: list[float] = []
    for index, sample in enumerate(body):
        seconds = index / SAMPLE_RATE
        # Two offset swells keep the loop from sounding mechanical.
        swell = 0.5 + 0.5 * math.sin(2 * math.pi * seconds / 6.0 - math.pi / 2)
        ripple = 0.85 + 0.15 * math.sin(2 * math.pi * seconds / 2.0)
        out.append(sample * (swell**1.6) * ripple)
    return _normalise(out)


def lofi(length: int) -> list[float]:
    """A soft four-chord loop with tape hiss, low-passed into the background."""
    # Am7 - Fmaj7 - Cmaj7 - G, one chord every 1.5 s.
    chords = [
        (220.00, 261.63, 329.63, 392.00),
        (174.61, 220.00, 261.63, 329.63),
        (130.81, 196.00, 261.63, 329.63),
        (196.00, 246.94, 293.66, 392.00),
    ]
    chord_samples = length // len(chords)

    out = [0.0] * length
    for chord_index, chord in enumerate(chords):
        start = chord_index * chord_samples
        for offset in range(chord_samples):
            if start + offset >= length:
                break
            seconds = offset / SAMPLE_RATE
            # Gentle pluck envelope so chords breathe instead of droning.
            envelope = math.exp(-seconds * 1.1) * (1 - math.exp(-seconds * 40))
            value = 0.0
            for voice_index, frequency in enumerate(chord):
                detune = 1.0 + (voice_index - 1.5) * 0.0012
                value += math.sin(2 * math.pi * frequency * detune * seconds) / (
                    voice_index + 2
                )
            out[start + offset] += value * envelope * 0.5

    hiss = _one_pole_lowpass([random.uniform(-1.0, 1.0) for _ in range(length)], 5_000.0)
    out = [sample + hiss_sample * 0.06 for sample, hiss_sample in zip(out, hiss)]
    return _normalise(_one_pole_lowpass(out, 3_200.0), peak=0.7)


def cafe(length: int) -> list[float]:
    """Low murmur, with occasional cup and spoon clinks over the top."""
    murmur = _one_pole_lowpass([random.uniform(-1.0, 1.0) for _ in range(length)], 900.0)
    murmur = _one_pole_highpass(murmur, 120.0)

    out: list[float] = []
    for index, sample in enumerate(murmur):
        seconds = index / SAMPLE_RATE
        # Crowd noise rises and falls instead of sitting at one level.
        swell = 0.75 + 0.25 * math.sin(2 * math.pi * seconds / 4.0)
        out.append(sample * swell * 0.6)

    clinks = max(2, int(length / SAMPLE_RATE * 1.2))
    for _ in range(clinks):
        start = random.randrange(0, max(1, length - 2_000))
        pitch = random.uniform(1_800.0, 4_200.0)
        amplitude = random.uniform(0.08, 0.22)
        for offset in range(1_800):
            decay = math.exp(-offset / 240.0)
            out[start + offset] += (
                amplitude * decay * math.sin(2 * math.pi * pitch * offset / SAMPLE_RATE)
            )
    return _normalise(out, peak=0.8)


def make_seamless(samples: list[float]) -> list[float]:
    """Fold the tail back over the head so the loop point is inaudible."""
    body = samples[:TOTAL_SAMPLES]
    tail = samples[TOTAL_SAMPLES : TOTAL_SAMPLES + CROSSFADE_SAMPLES]

    out = list(body)
    for index, tail_sample in enumerate(tail):
        ramp = index / len(tail)
        out[index] = out[index] * ramp + tail_sample * (1 - ramp)
    return out


def write_wav(path: Path, samples: list[float]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    frames = b"".join(
        struct.pack("<h", int(max(-1.0, min(1.0, sample)) * 32_767)) for sample in samples
    )
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(SAMPLE_RATE)
        handle.writeframes(frames)


GENERATORS = {
    "rain": rain,
    "brown-noise": brown_noise,
    "lofi": lofi,
    "waves": waves,
    "cafe": cafe,
}


def main() -> None:
    random.seed(20_261_218)  # reproducible output
    for name, generator in GENERATORS.items():
        print(f"generating {name}...", flush=True)
        clip = make_seamless(generator(_render_extra(TOTAL_SAMPLES)))
        destination = OUTPUT_DIR / f"{name}.wav"
        write_wav(destination, clip)
        print(f"  wrote {destination.relative_to(Path.cwd())} "
              f"({destination.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()

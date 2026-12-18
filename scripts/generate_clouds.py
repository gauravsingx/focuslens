"""Generate the two tileable cloud layers used behind the sign-in sky.

Clouds are drawn as clusters of soft white ellipses on a transparent canvas.
Each layer tiles horizontally: any shape crossing an edge is drawn twice, once
on each side, so `background-repeat: repeat-x` leaves no seam.

Run:  python scripts/generate_clouds.py
"""
from __future__ import annotations

import random
from pathlib import Path

WIDTH = 1200
HEIGHT = 520
OUT = Path(__file__).resolve().parent.parent / "web" / "public"
SEED = 20_261_218


class Puff:
    """One ellipse of a cloud."""

    def __init__(self, cx: float, cy: float, rx: float, ry: float) -> None:
        self.cx, self.cy, self.rx, self.ry = cx, cy, rx, ry

    def svg(self, dx: float = 0.0) -> str:
        return (
            f'<ellipse cx="{self.cx + dx:.1f}" cy="{self.cy:.1f}" '
            f'rx="{self.rx:.1f}" ry="{self.ry:.1f}"/>'
        )


def build_cloud(rng: random.Random, cx: float, cy: float, scale: float) -> list[Puff]:
    """A cumulus: a wide flat base with three or four rounded stacks on top."""
    puffs = [Puff(cx, cy, 86 * scale, 19 * scale)]
    stacks = rng.randint(3, 4)
    span = 112 * scale
    for i in range(stacks):
        # Spread the stacks across the base, tallest near the middle.
        t = (i + 0.5) / stacks
        offset = (t - 0.5) * 2 * span
        nearness = 1.0 - abs(t - 0.5) * 1.4
        radius = (26 + 24 * nearness) * scale * rng.uniform(0.88, 1.12)
        lift = (7 + 20 * nearness) * scale
        puffs.append(Puff(cx + offset, cy - lift, radius * 1.15, radius))
    return puffs


def layer_svg(clouds: list[list[Puff]], opacity: float, blur: float) -> str:
    """Wrap the clouds in an SVG, repeating edge-crossers on the far side."""
    body: list[str] = []
    for cloud in clouds:
        for puff in cloud:
            body.append(puff.svg())
            # Tile: if a puff pokes past either edge, draw its wrapped twin.
            if puff.cx - puff.rx < 0:
                body.append(puff.svg(WIDTH))
            if puff.cx + puff.rx > WIDTH:
                body.append(puff.svg(-WIDTH))
    shapes = "".join(body)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}">'
        f'<defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%">'
        f'<feGaussianBlur stdDeviation="{blur}"/></filter></defs>'
        f'<g fill="#FFFFFF" fill-opacity="{opacity}" filter="url(#s)">{shapes}</g>'
        f"</svg>"
    )


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)

    # Far layer: small, faint, high in the frame, drifts slowly.
    rng = random.Random(SEED)
    far = [
        build_cloud(rng, x, rng.uniform(60, 200), rng.uniform(0.40, 0.58))
        for x in (80, 340, 700, 1030)
    ]
    (OUT / "clouds-far.svg").write_text(layer_svg(far, 0.40, 4.5), encoding="utf-8")

    # Near layer: large, bright, lower, drifts faster.
    rng = random.Random(SEED + 1)
    near = [
        build_cloud(rng, x, rng.uniform(250, 410), rng.uniform(0.52, 0.76))
        for x in (40, 500, 950, 1200)
    ]
    (OUT / "clouds-near.svg").write_text(layer_svg(near, 0.90, 5.5), encoding="utf-8")

    for name in ("clouds-far.svg", "clouds-near.svg"):
        print(f"wrote {OUT / name}  ({(OUT / name).stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()

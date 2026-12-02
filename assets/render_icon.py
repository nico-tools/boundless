from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
S = 8
BLACK = (0, 0, 0, 255)
WHITE = (255, 255, 255, 255)


def px(v):
    return int(round(v * S))


def cubic(p0, p1, p2, p3, steps=100):
    points = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        x = u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0]
        y = u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1]
        points.append((px(x), px(y)))
    return points


def render():
    size = 64 * S
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=px(14), fill=BLACK)

    segments = [
        ((32, 32), (26, 22), (12, 22), (12, 32)),
        ((12, 32), (12, 42), (26, 42), (32, 32)),
        ((32, 32), (38, 22), (52, 22), (52, 32)),
        ((52, 32), (52, 42), (38, 42), (32, 32)),
    ]
    points = []
    for seg in segments:
        points.extend(cubic(*seg))
    d.line(points, fill=WHITE, width=px(4.5), joint="curve")

    return img.resize((256, 256), Image.Resampling.LANCZOS)


def main():
    img = render()
    png_path = ROOT / "icon-256.png"
    ico_path = ROOT / "icon.ico"
    img.save(png_path)
    img.save(
        ico_path,
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print(png_path)
    print(ico_path)


if __name__ == "__main__":
    main()

# Outlines the "mirt" wordmark from Google Sans Flex (SIL OFL 1.1) and prints the TypeScript
# constants pasted into scripts/lib/mirt-brand.ts and apps/web/src/components/MirtWordmark.tsx.
#
#   curl -L -o /tmp/gsf.ttf "https://raw.githubusercontent.com/google/fonts/main/ofl/googlesansflex/GoogleSansFlex%5BROND%2Copsz%2Cslnt%2Cwdth%2Cwght%5D.ttf"
#   uv run --no-project --with fonttools python scripts/outline-wordmark.py /tmp/gsf.ttf
#
# Hand tuning on top of the font: the i's round dot becomes a square (the mark's cursor), and the
# letters are spaced by their outlines instead of their advances.
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.boundsPen import BoundsPen

AXES = {"wght": 600, "ROND": 0, "opsz": 144, "wdth": 100, "slnt": 0}
# Gap between neighbouring outlines, in font units (2000 per em).
GAPS = {"mi": 150, "ir": 150, "rt": 64}
# The cursor dot: its side and its gap above the x-height, in font units.
DOT_GAP = 150

font = instantiateVariableFont(TTFont(sys.argv[1]), AXES)
glyphs = font.getGlyphSet()
cmap = font.getBestCmap()
x_height = font["OS/2"].sxHeight


def contours(char):
    pen = DecomposingRecordingPen(glyphs)
    glyphs[cmap[ord(char)]].draw(pen)
    out, current = [], []
    for op, args in pen.value:
        current.append((op, args))
        if op in ("closePath", "endPath"):
            out.append(current)
            current = []
    return out


def bounds(contour_list):
    pen = BoundsPen(glyphs)
    for contour in contour_list:
        for op, args in contour:
            getattr(pen, op)(*args)
    return pen.bounds


def fmt(v):
    return f"{round(v)}"


def path(contour_list, dx):
    # Flip y so the baseline sits at y=0 and the x-height at y=-x_height. Segments that collapse
    # to a point after rounding (the font's zero-length corner curves) are dropped.
    parts = []
    for contour in contour_list:
        here = None
        for op, args in contour:
            pts = [(x + dx, -y) for x, y in args]
            if op == "moveTo":
                here = (fmt(pts[0][0]), fmt(pts[0][1]))
                parts.append(f"M{here[0]} {here[1]}")
            elif op == "lineTo":
                end = (fmt(pts[0][0]), fmt(pts[0][1]))
                if end != here:
                    parts.append(f"L{end[0]} {end[1]}")
                here = end
            elif op == "qCurveTo":
                # Expand TrueType implied on-curve points into plain quadratics.
                *offs, last = pts
                for i, (cx, cy) in enumerate(offs):
                    if i + 1 < len(offs):
                        nx, ny = offs[i + 1]
                        ex, ey = (cx + nx) / 2, (cy + ny) / 2
                    else:
                        ex, ey = last
                    ctrl, end = (fmt(cx), fmt(cy)), (fmt(ex), fmt(ey))
                    if ctrl == here and end == here:
                        continue
                    if ctrl == here or ctrl == end:
                        parts.append(f"L{end[0]} {end[1]}")
                    else:
                        parts.append(f"Q{ctrl[0]} {ctrl[1]} {end[0]} {end[1]}")
                    here = end
            elif op == "curveTo":
                (a, b), (c, d), (e, f) = pts
                parts.append(f"C{fmt(a)} {fmt(b)} {fmt(c)} {fmt(d)} {fmt(e)} {fmt(f)}")
            elif op == "closePath":
                parts.append("Z")
    return "".join(parts)


letters = {c: contours(c) for c in "mirt"}
# The i: keep the stem (the lowest contour), drop the round dot.
i_parts = sorted(letters["i"], key=lambda c: bounds([c])[1])
letters["i"] = [i_parts[0]]

x = 0
bottom = -min(bounds(letters[c])[1] for c in "mirt")
body = []
order = "mirt"
stem = None
for index, char in enumerate(order):
    xmin, _, xmax, _ = bounds(letters[char])
    dx = x - xmin
    body.append(path(letters[char], dx))
    if char == "i":
        stem = (xmin + dx, xmax + dx)
    x = xmax + dx
    if index + 1 < len(order):
        x += GAPS[char + order[index + 1]]

width = x
side = stem[1] - stem[0]
top = -(x_height + DOT_GAP + side)
dot = f"M{fmt(stem[0])} {fmt(top)}H{fmt(stem[1])}V{fmt(top + side)}H{fmt(stem[0])}Z"
view_box = f"0 {fmt(top)} {fmt(width)} {fmt(bottom - top)}"
print(f'export const WORDMARK_VIEW_BOX = "{view_box}";')
print(f'export const WORDMARK_LETTERS_PATH =\n  "{"".join(body)}";')
print(f'export const WORDMARK_DOT_PATH = "{dot}";')

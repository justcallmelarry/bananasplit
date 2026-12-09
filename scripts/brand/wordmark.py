# Extracts the "bananasplit" wordmark from Outfit (weight 600) as SVG path data, so the logo SVGs
# do not depend on the font. Writes scripts/brand/wordmark.json, used by assets.mjs.
# Run: uvx --from fonttools --with brotli python scripts/brand/wordmark.py
import json
import pathlib

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

root = pathlib.Path(__file__).resolve().parents[2]
font = TTFont(root / 'node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2')
font = instantiateVariableFont(font, {'wght': 600})
glyphs = font.getGlyphSet()
cmap = font.getBestCmap()
upm = font['head'].unitsPerEm
ascent = font['hhea'].ascent

parts = {}
x = 0
bounds = BoundsPen(glyphs)
for word in ('banana', 'split'):
    pen = SVGPathPen(glyphs)
    start = x
    for ch in word:
        name = cmap[ord(ch)]
        # Flip y (font units point up) and shift to the pen position.
        transform = (1, 0, 0, -1, x, ascent)
        glyphs[name].draw(TransformPen(pen, transform))
        glyphs[name].draw(TransformPen(bounds, transform))
        x += glyphs[name].width
        # Outfit's default spacing, tightened like `tracking-tight` (-0.025em).
        x -= 0.025 * upm
    parts[word] = {'d': pen.getCommands(), 'start': start, 'end': x}

x_min, y_min, x_max, y_max = bounds.bounds
out = {
    'unitsPerEm': upm,
    'bounds': {'x': x_min, 'y': y_min, 'width': x_max - x_min, 'height': y_max - y_min},
    'parts': parts,
}
(root / 'scripts/brand/wordmark.json').write_text(json.dumps(out, indent='\t') + '\n')
print(f'wordmark bounds {bounds.bounds}')

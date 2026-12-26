"""Regenerate outline data for the SWF typesetter. Normal builds use letters.json."""
from pathlib import Path
import json
import sys
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont


class Contours(BasePen):
    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.commands = []

    def _moveTo(self, p):
        self.commands.append(["M", *p])

    def _lineTo(self, p):
        self.commands.append(["L", *p])

    def _qCurveToOne(self, a, b):
        self.commands.append(["Q", *a, *b])

    def _closePath(self):
        self.commands.append(["Z"])


font = TTFont(sys.argv[1])
glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
data = {"em": font["head"].unitsPerEm, "letters": {}}
for n in range(32, 127):
    pen = Contours(glyphs)
    glyphs[cmap[n]].draw(pen)
    data["letters"][chr(n)] = [glyphs[cmap[n]].width, pen.commands]
Path(__file__).with_name("letters.json").write_text(json.dumps(data, separators=(",", ":"))+"\n")

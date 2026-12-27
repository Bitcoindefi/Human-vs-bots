"""The cutter: takes Alegreya Sans down to the signs this game writes.

Alegreya Sans is the running text. It is by the Alegreya Sans Project Authors,
under the SIL Open Font License 1.1 (OFL.txt, beside this file, and it reserves
no name). The whole files, about 93 kB each, come from
https://github.com/huertatipografica/Alegreya-Sans and are not kept here.

    python3 recorte.py FOLDER    reads FOLDER/AlegreyaSans-Medium.woff2 and
                                 -Bold.woff2, writes the short ones here

Two things change: only the signs below stay, and the figures are the lining
ones from the start, so a canvas gets them too. Needs fonttools and brotli.
"""
import os
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
# What the game says, plus what somebody can write on a sign or a name in
# Spanish, English, Italian, Portuguese, French or German.
SIGNS = set(range(0x20, 0x7f)) | {ord(c) for c in (
    '\u00e1\u00e9\u00ed\u00f3\u00fa\u00fc\u00f1\u00c1\u00c9\u00cd\u00d3\u00da\u00dc\u00d1\u00bf\u00a1\u00aa\u00ba'
    '\u00e0\u00e8\u00ec\u00f2\u00f9\u00c0\u00c8\u00cc\u00d2\u00d9\u00e2\u00ea\u00ee\u00f4\u00fb\u00c2\u00ca\u00ce\u00d4\u00db'
    '\u00e3\u00f5\u00c3\u00d5\u00e7\u00c7\u00e4\u00eb\u00ef\u00f6\u00c4\u00cb\u00cf\u00d6'
    '\u00a0\u00ab\u00bb\u00b0\u00b7\u00d7\u2010\u2011\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u20ac\u2212')}


def lining(font):
    """The default figures of the typeface go up and down like small letters."""
    table = font['GSUB'].table
    turns = {}
    for record in table.FeatureList.FeatureRecord:
        if record.FeatureTag != 'lnum':
            continue
        for index in record.Feature.LookupListIndex:
            for part in table.LookupList.Lookup[index].SubTable:
                turns.update(getattr(part, 'ExtSubTable', part).mapping)
    for part in font['cmap'].tables:
        for sign, glyph in list(part.cmap.items()):
            if sign in SIGNS and glyph in turns:
                part.cmap[sign] = turns[glyph]


def cut(folder, name):
    font = TTFont(os.path.join(folder, name))
    lining(font)
    options = subset.Options()
    options.layout_features = ['kern', 'liga', 'ccmp']
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    options.notdef_outline = True
    tool = subset.Subsetter(options)
    tool.populate(unicodes=SIGNS)
    tool.subset(font)
    font.flavor = 'woff2'
    out = os.path.join(HERE, name)
    font.save(out)
    print(name, os.path.getsize(out), 'bytes')


if __name__ == '__main__':
    for one in ('AlegreyaSans-Medium.woff2', 'AlegreyaSans-Bold.woff2'):
        cut(sys.argv[1], one)

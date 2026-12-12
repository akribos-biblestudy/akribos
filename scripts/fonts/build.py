#!/usr/bin/env python3
# SPDX-License-Identifier: OFL-1.1
"""Build Akribos Text from two pinned OFL families. See docs/typography.md."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unicodedata
import urllib.request
import zipfile

from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.ttLib.scaleUpem import scale_upem
from fontTools.varLib.instancer import instantiateVariableFont
import uharfbuzz as hb


ROOT = Path(__file__).resolve().parents[2]
METADATA = ROOT / "data/fonts/akribos-text"
VERSION = "2.000"
TIMESTAMP = 3879878400  # 2026-12-12 UTC, OpenType epoch. Never use wall-clock time.
UPM = 2048
OPTICAL_SIZE = 18
ADOBE = "https://raw.githubusercontent.com/adobe-fonts/source-serif/4.005R/VAR/"
GENTIUM = "GentiumBook-7.000"
SOURCES = {
    "roman": {
        "url": ADOBE + "SourceSerif4Variable-Roman.ttf",
        "sha256": "14d360ee1b76655da9276628b229e11671bc1f5d1083636144db6677d452cf55",
    },
    "italic": {
        "url": ADOBE + "SourceSerif4Variable-Italic.ttf",
        "sha256": "6a059a64838978d54e8fab71ed86b0d82e948c0e12b2664d0c15166326dcff82",
    },
    "gentium": {
        "url": f"https://github.com/silnrsi/font-gentium/releases/download/v7.000/{GENTIUM}.zip",
        "sha256": "fa4e35bcea62dd68befabf4bb7c2765aacd2691f51ec8ae008f5f913ef49f419",
    },
}
STYLES = {
    "Regular": (400, False, "regular"),
    "Italic": (400, True, "italic"),
    "SemiBold": (600, False, "semibold"),
    "SemiBoldItalic": (600, True, "semibold-italic"),
    "Bold": (700, False, "bold"),
    "BoldItalic": (700, True, "bold-italic"),
}
# Latin, IPA/transliteration, Greek including polytonic, combining marks,
# punctuation, currency, number forms and scholarly symbols; no Hebrew glyphs.
RANGES = (
    (0x0000, 0x03FF), (0x1AB0, 0x1AFF), (0x1DC0, 0x218F),
    (0xFE20, 0xFE2F),
)
SAMPLES = (
    "Im Anfang war das Wort, und das Wort war bei Gott. ÄÖÜ äöü ß ẞ.",
    "Il1 rn m cl d 0123456789 3,16–18 „Wahrheit“ ›Wort‹ … € †",
    "Ἐν ἀρχῇ ἦν ὁ λόγος, καὶ ὁ λόγος ἦν πρὸς τὸν θεόν.",
    "ᾠδή ᾗ ᾧ Ἄ Ὦ ΐ ῗ ῧ ῥ ἀ ἁ ἄ ἅ ἆ ἇ ῳ ᾆ",
    "šālôm ḥesed ʾĕlōhîm ʿālam r̥ ḗ ō̂ ā́",
)


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_source(key: str, folder: Path | None) -> bytes:
    item = SOURCES[key]
    if folder:
        data = (folder / item["url"].rsplit("/", 1)[1]).read_bytes()
    else:
        request = urllib.request.Request(item["url"], headers={"User-Agent": "Akribos-font-build/2.0"})
        with urllib.request.urlopen(request, timeout=90) as response:
            data = response.read()
    if digest(data) != item["sha256"]:
        raise ValueError(f"Unverified font source: {key}")
    return data


def greek(cp: int) -> bool:
    return 0x370 <= cp <= 0x3FF or 0x1F00 <= cp <= 0x1FFF


def subset_source(font: TTFont, points: set[int], script: str) -> None:
    options = subset.Options()
    options.layout_scripts = ["DFLT", script]
    options.layout_features = (
        "ccmp locl kern mark mkmk liga clig calt case frac lnum onum "
        "pnum tnum sups subs smcp c2sc numr dnom"
    ).split()
    # The upstream programs target different grids. Never run either one on the union.
    options.hinting = False
    options.notdef_outline = True
    options.drop_tables += ["Silt", "BASE", "STAT"]
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=points)
    subsetter.subset(font)


def bridge_marks(font: TTFont) -> None:
    """Attach the additional scholarly marks (e.g. r + ring below) to Latin bases."""
    cmap = font.getBestCmap()
    tables = [sub for lookup in font["GPOS"].table.LookupList.Lookup if lookup.LookupType == 4
              for sub in lookup.SubTable]
    # Both sources have separate above/below mark-to-base tables. Reuse Gentium's
    # mark anchors with Source Serif's base anchors on the now common grid.
    for reference, extra in [("\u0301", "\u0305"), ("\u0323", "\u0325")]:
        def find(base: str, mark: str):
            return next(t for t in tables if cmap[ord(base)] in t.BaseCoverage.glyphs
                        and cmap[ord(mark)] in t.MarkCoverage.glyphs)

        latin = find("a", reference)
        other = find("α", extra)
        assert latin.ClassCount == other.ClassCount == 1
        additions = dict(zip(other.MarkCoverage.glyphs, other.MarkArray.MarkRecord))
        for cp, name in sorted(cmap.items(), key=lambda item: font.getGlyphID(item[1])):
            if (name in additions and unicodedata.category(chr(cp)) == "Mn"
                    and name not in latin.MarkCoverage.glyphs):
                latin.MarkCoverage.glyphs.append(name)
                latin.MarkArray.MarkRecord.append(additions[name])
        latin.MarkArray.MarkCount = len(latin.MarkCoverage.glyphs)


def combine(latin: TTFont, other: TTFont, weight: int) -> tuple[TTFont, int]:
    instantiateVariableFont(latin, {"wght": weight, "opsz": OPTICAL_SIZE}, inplace=True)
    primary = {cp for cp in latin.getBestCmap() if not greek(cp) and cp < 0x2200}
    # Keep common combining marks in *both* subsets. Merger creates grek-specific
    # locl substitutions, so both scripts retain their own positioning tables.
    complement = {cp for cp in other.getBestCmap()
                  if (cp not in primary or 0x300 <= cp <= 0x36F)
                  and any(lo <= cp <= hi for lo, hi in RANGES)}
    subset_source(latin, primary, "latn")
    subset_source(other, complement, "grek")
    scale_upem(latin, UPM)
    # Match the round lowercase overshoot for each real weight and slant. Apply
    # the same factor to contours, advances, composites, kerning and mark anchors.
    target = latin["glyf"][latin.getBestCmap()[ord("o")]].yMax
    current = other["glyf"][other.getBestCmap()[ord("ο")]].yMax
    optical_em = round(UPM * target / current)
    scale_upem(other, optical_em)
    other["head"].unitsPerEm = UPM
    with tempfile.TemporaryDirectory() as temp:
        files = [Path(temp) / name for name in ("latin.ttf", "greek.ttf")]
        latin.save(files[0])
        other.save(files[1])
        font = Merger().merge(files)
    font.recalcTimestamp = False
    bridge_marks(font)
    # Keep the text line metrics of the Latin design; Win bounds remain large
    # enough for the union, including stacked polytonic accents.
    for key in ("sxHeight", "sCapHeight", "sTypoAscender", "sTypoDescender", "sTypoLineGap"):
        setattr(font["OS/2"], key, getattr(latin["OS/2"], key))
    for key in ("ascent", "descent", "lineGap"):
        setattr(font["hhea"], key, getattr(latin["hhea"], key))
    font["OS/2"].recalcUnicodeRanges(font)
    font["OS/2"].recalcCodePageRanges(font)
    return font, optical_em


def rename(font: TTFont, style: str, license_text: str, designer: str) -> None:
    weight, italic, _ = STYLES[style]
    # A variable instance inherits the default face's flags. Set the static
    # family/style links explicitly for Flutter, system installers and Typst.
    font["head"].macStyle = (1 if weight == 700 else 0) | (2 if italic else 0)
    font["OS/2"].fsSelection = 0x80 | int(italic) | (0x20 if weight == 700 else 0)
    if not italic and weight != 700:
        font["OS/2"].fsSelection |= 0x40
    names = font["name"]
    copyright_text = license_text.split("This Font Software", 1)[0].strip()
    family = "Akribos Text"
    subfamily = {"SemiBold": "SemiBold", "SemiBoldItalic": "SemiBold Italic",
                 "BoldItalic": "Bold Italic"}.get(style, style)
    legacy_family = family + (" SemiBold" if weight == 600 else "")
    legacy_style = ("Italic" if italic else "Regular") if weight == 600 else subfamily
    # Recreate naming records deliberately; retain attribution in copyright and
    # designer, never the reserved upstream family in primary font names.
    names.names = []
    values = {
        0: copyright_text, 1: legacy_family, 2: legacy_style,
        3: f"AkribosText-{style}-{VERSION}", 4: f"{family} {subfamily}",
        5: f"Version {VERSION}", 6: f"AkribosText-{style}",
        8: "Akribos contributors", 9: designer + "; Akribos modifications: Akribos contributors",
        11: "https://github.com/akribos-biblestudy/akribos",
        13: license_text, 14: "https://openfontlicense.org/",
        16: family, 17: subfamily,
    }
    for name_id, value in values.items():
        names.setName(value, name_id, 3, 1, 0x409)
    font["head"].fontRevision = float(VERSION)
    font["head"].created = TIMESTAMP
    font["head"].modified = TIMESTAMP
    font["OS/2"].achVendID = "AKRB"
    font["OS/2"].fsType = 0
    for table in ("DSIG", "Silt"):
        if table in font:
            del font[table]


def sfnt_bytes(font: TTFont) -> bytes:
    flavor = font.flavor
    font.flavor = None
    target = io.BytesIO()
    font.save(target)
    font.flavor = flavor
    return target.getvalue()


def shape(font: hb.Font, text: str) -> list[tuple]:
    buffer = hb.Buffer()
    buffer.add_str(text)
    buffer.guess_segment_properties()
    hb.shape(font, buffer)
    return [(info.codepoint, pos.x_advance, pos.y_advance, pos.x_offset, pos.y_offset)
            for info, pos in zip(buffer.glyph_infos, buffer.glyph_positions)]


def validate(font: TTFont, latin: TTFont, other: TTFont, style: str, license_text: str) -> dict:
    weight, italic, _ = STYLES[style]
    assert font["OS/2"].usWeightClass == weight
    assert bool(font["OS/2"].fsSelection & 1) == italic
    assert bool(font["OS/2"].fsSelection & 0x20) == (weight == 700)
    assert (font["post"].italicAngle != 0) == italic
    names = font["name"]
    assert names.getDebugName(16) == "Akribos Text"
    assert names.getDebugName(13) == license_text
    for name_id in (1, 2, 3, 4, 6, 16, 17):
        assert not any(word in names.getDebugName(name_id) for word in ("Source", "Gentium", "SIL"))
    assert all(table in font for table in ("GSUB", "GDEF", "GPOS"))
    assert not any(table in font for table in ("fvar", "gvar", "STAT", "DSIG"))
    cmap = font.getBestCmap()
    assert cmap.keys() == latin.getBestCmap().keys() | other.getBestCmap().keys()
    assert not any(0x590 <= cp < 0x600 for cp in cmap)
    # Check actual contours including Greek composites after WOFF2 decoding.
    for source, sample in [(latin, "aöüAẞWorg"), (other, "Ωοαἦᾧῇ")]:
        for cp in map(ord, sample):
            actual = font["glyf"][cmap[cp]].getCoordinates(font["glyf"])[0]
            original = source["glyf"][source.getBestCmap()[cp]].getCoordinates(source["glyf"])[0]
            assert list(actual) == list(original), f"Unexpected outline: {chr(cp)}"
    assert abs(font["glyf"][cmap[ord("o")]].yMax - font["glyf"][cmap[ord("ο")]].yMax) <= 1
    hb_font = hb.Font(hb.Face(sfnt_bytes(font)))
    for sample in SAMPLES:
        nfc = shape(hb_font, unicodedata.normalize("NFC", sample))
        nfd = shape(hb_font, unicodedata.normalize("NFD", sample))
        assert all(glyph[0] != 0 for glyph in nfc + nfd), f".notdef in {sample}"
        assert nfc == nfd, f"Canonical shaping mismatch: {sample}"
    assert shape(hb_font, "AV")[0][1] < shape(hb_font, "A")[0][1]
    for sample in ("a\u0304\u0301", "r\u0325"):
        assert any(item[3] or item[4] for item in shape(hb_font, sample)), sample
    return {"codepoints": len(cmap), "glyphs": len(font.getGlyphOrder()),
            "nfc_nfd_samples": len(SAMPLES), "weight": weight, "italic": italic}


def build(sources: dict[str, bytes], destination: Path) -> dict:
    destination.mkdir(parents=True, exist_ok=True)
    license_text = (METADATA / "OFL.txt").read_text()
    assert "Reserved Font Name ‘Source’" in license_text and "SIL OPEN FONT LICENSE" in license_text
    manifest = {"family": "Akribos Text", "version": VERSION, "sources": SOURCES,
                "licenseSha256": digest(license_text.encode()), "unitsPerEm": UPM,
                "opticalSize": OPTICAL_SIZE, "files": {}}
    with zipfile.ZipFile(io.BytesIO(sources["gentium"])) as archive:
        notice = archive.read(f"{GENTIUM}/OFL.txt").decode().split("This Font Software")[0]
        assert notice.replace("\r\n", "\n").strip() in license_text
        for style, (weight, italic, slug) in STYLES.items():
            raw = archive.read(f"{GENTIUM}/GentiumBook-{style}.ttf")
            other = TTFont(io.BytesIO(raw), recalcTimestamp=False)
            latin = TTFont(io.BytesIO(sources["italic" if italic else "roman"]), recalcTimestamp=False)
            designer = latin["name"].getDebugName(9) + ", " + other["name"].getDebugName(9)
            font, optical_em = combine(latin, other, weight)
            rename(font, style, license_text, designer)
            filename = f"akribos-text-{slug}.woff2"
            font.flavor = "woff2"
            font.save(destination / filename)
            encoded = TTFont(destination / filename, recalcTimestamp=False)
            validation = validate(encoded, latin, other, style, license_text)
            data = (destination / filename).read_bytes()
            manifest["files"][filename] = {"sha256": digest(data), "bytes": len(data),
                                           "gentiumScaledEm": optical_em, **validation}
            print(f"{filename}: {len(data):,} bytes, {validation['codepoints']} codepoints; shaping OK")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, help="Local folder with all three upstream files")
    parser.add_argument("--output", type=Path, default=ROOT / "src/lib/assets/fonts")
    parser.add_argument("--check", action="store_true", help="Rebuild and compare all committed bytes")
    args = parser.parse_args()
    sources = {key: read_source(key, args.source_dir) for key in SOURCES}
    manifest_path = METADATA / "manifest.json"
    with tempfile.TemporaryDirectory(prefix="akribos-text-") as temp:
        destination = Path(temp)
        manifest = build(sources, destination)
        output = {args.output / name: (destination / name).read_bytes() for name in manifest["files"]}
        output[manifest_path] = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode()
        for path, data in output.items():
            if args.check:
                if path.read_bytes() != data:
                    raise ValueError(f"Font artifact differs: {path}")
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
    if args.check:
        print("All six WOFF2 files and manifest reproduce byte-for-byte.")


if __name__ == "__main__":
    main()

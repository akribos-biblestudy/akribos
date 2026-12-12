#!/usr/bin/env python3
# SPDX-License-Identifier: OFL-1.1
"""Create a standalone proof of the six bundled Akribos Text web fonts."""

import argparse
import base64
from html import escape
from pathlib import Path
from string import Template
import sys

sys.dont_write_bytecode = True
from build import ROOT, STYLES, VERSION


PAGE = Template("""<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Akribos Text $version · Schriftprobe</title>
<style>
$faces
:root {
    --paper: #f8f7f2;
    --ink: #1c1917;
    --muted: #605e57;
    --line: #d3d4c9;
    --accent: #286035;
}
:root:has(#dark:checked) {
    color-scheme: dark;
    --paper: #111512;
    --ink: #f5f5f4;
    --muted: #bebfb8;
    --line: #384239;
    --accent: #95d29b;
}
body {
    margin: 0;
    background: var(--paper);
    color: var(--ink);
    font: 1.125rem/1.7 "Akribos Text", serif;
    font-synthesis: none;
    overflow-wrap: anywhere;
}
main { max-width: 70rem; margin: auto; padding: clamp(1rem, 4vw, 2.5rem); }
header { border-bottom: 2px solid var(--accent); padding-bottom: 1.25rem; }
h1, h2, p { margin: 0; }
h1 { font-size: clamp(2.5rem, 6vw, 4rem); line-height: 1.2; font-weight: 600; }
h2, .eyebrow, label, small, summary {
    font: 500 0.8125rem/1.5 system-ui, sans-serif;
    color: var(--muted);
}
h2, .eyebrow { color: var(--accent); font-weight: 650; }
h2 { margin-bottom: 0.5rem; }
.eyebrow { display: flex; flex-wrap: wrap; gap: 0.5rem; justify-content: space-between; }
label, summary, input { cursor: pointer; }
label { display: flex; align-items: center; gap: 0.5rem; }
input { accent-color: var(--accent); margin: 0; width: 1rem; height: 1rem; }
.columns {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.25rem 3rem;
    padding: 1.25rem 0;
    border-bottom: 1px solid var(--line);
}
.passage { text-align: justify; hyphens: auto; }
sup { font-size: 0.72em; line-height: 0; font-weight: 700; color: var(--accent); }
.greek, .study, h2 + .sample { text-wrap: balance; }
.study { margin-top: 0.75rem; }
.sample { font-size: 1.375rem; line-height: 1.5; }
small { display: block; }
.sample small { margin-bottom: 0.25rem; }
.sample span { display: inline-block; }
details { margin-top: 1rem; }
pre { white-space: pre-wrap; font: 0.8125rem/1.5 monospace; }
@media (max-width: 55rem) {
    .columns { grid-template-columns: minmax(0, 1fr); }
}
</style>
</head>
<body>
<main>
<header>
    <div class="eyebrow">
        Schriftprobe · Version $version
        <label><input id="dark" type="checkbox"> Dunkelmodus</label>
    </div>
    <h1>Akribos Text</h1>
    <small>Lateinische Zeichen aus Source Serif 4 (Version 4.005) · Polytonisches Griechisch aus
    Gentium Book 7.000, an die lateinische Schrift angeglichen</small>
</header>
<div class="columns">
    <section>
        <h2>Johannes 1,1–4 · Deutsch</h2>
        <p class="passage"><sup>1</sup> Im Anfang war das Wort, und das Wort war bei Gott,
        und das Wort war Gott. <sup>2</sup> Dieses war im Anfang bei Gott.
        <sup>3</sup> Alles ward durch dasselbe, und ohne dasselbe ward auch nicht eines,
        das geworden ist. <sup>4</sup> In ihm war Leben, und das Leben war das Licht der Menschen.</p>
    </section>
    <section>
        <h2>Johannes 1,1 · Griechisch und Wortstudie</h2>
        <p class="greek" lang="grc"><sup>1</sup> Ἐν ἀρχῇ ἦν ὁ λόγος, καὶ ὁ λόγος ἦν πρὸς
        τὸν θεόν, καὶ θεὸς ἦν ὁ λόγος.</p>
        <p class="study">In <strong>Johannes 1,1</strong> steht <em lang="grc">λόγος</em>
        für „Wort“. Der Ausdruck <span lang="grc">ἐν ἀρχῇ</span> bedeutet „im Anfang“.</p>
    </section>
</div>
<section class="columns" aria-label="Schriftschnitte">
$samples
</section>
<div class="columns">
    <section>
        <h2>Wissenschaftliche Umschrift</h2>
        <p class="sample">šālôm · ḥesed · ʾĕlōhîm · ʿālam · r̥ · ḗ · ō̂ · ā́</p>
    </section>
    <section>
        <h2>Akzente und Spiritus</h2>
        <p class="sample" lang="grc">ᾠδή ᾗ ᾧ Ἄ Ὦ ΐ ῗ ῧ ῥ ἀ ἁ ἄ ἅ ἆ ἇ ῳ ᾆ</p>
    </section>
</div>
<details>
    <summary>Urheberrechte und Lizenz · SIL Open Font License 1.1</summary>
    <pre lang="en">$license</pre>
</details>
</main>
</body>
</html>
""")


def specimen() -> str:
    faces = []
    samples = []
    for weight, italic, slug in STYLES.values():
        path = ROOT / f"src/lib/assets/fonts/akribos-text-{slug}.woff2"
        encoded = base64.b64encode(path.read_bytes()).decode("ascii")
        style = "italic" if italic else "normal"
        faces.append(
            f'@font-face {{ font-family: "Akribos Text"; font-weight: {weight}; '
            f'font-style: {style}; src: url(data:font/woff2;base64,{encoded}) format("woff2"); }}'
        )
        samples.append(
            f'    <p class="sample" style="font-weight: {weight}; font-style: {style}">'
            f'<small>{weight} · {"Kursiv" if italic else "Aufrecht"}</small>'
            '<span>Im Anfang war das Wort.</span> <span lang="grc">Ἐν ἀρχῇ ἦν ὁ λόγος.</span></p>'
        )
    license_text = (ROOT / "data/fonts/akribos-text/OFL.txt").read_text(encoding="utf-8")
    return PAGE.substitute(
        version=VERSION,
        faces="\n".join(faces),
        samples="\n".join(samples),
        license=escape(license_text),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("/tmp/akribos-font-proof.html"))
    args = parser.parse_args()
    args.output.write_text(specimen(), encoding="utf-8")
    print(args.output)


if __name__ == "__main__":
    main()

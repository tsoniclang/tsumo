import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const { entries } = JSON.parse(readFileSync("dist/engine/manifest.json", "utf8"));
const entry = entries.find(e => e.name === "build");
const { build } = await import("../dist/engine/" + entry.module);
mkdirSync(".temp", { recursive: true });

function html(markdown) {
    const directory = mkdtempSync(".temp/slice-");
    writeFileSync(join(directory, "a.md"), markdown);
    build(join(directory, "a.md"), join(directory, "out/a.html"));
    return readFileSync(join(directory, "out/a.html"), "utf8");
}

test("headings, paragraphs and escaping", () => {
    assert.equal(html("# Notes & <things>\r\n\r\nA first paragraph\non two lines.\n\n## Next\nText"),
        "<h1>Notes &amp; &lt;things&gt;</h1>\n<p>A first paragraph\non two lines.</p>\n<h2>Next</h2>\n<p>Text</p>\n");
});

test("empty input and lines that only look like headings", () => {
    assert.equal(html(""), "");
    assert.equal(html("#none\n\n####### seven"), "<p>#none</p>\n<p>####### seven</p>\n");
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { entry } from "../support/engine.mjs";

const render = await entry("renderMarkdown");
const cases = JSON.parse(readFileSync(new URL("./commonmark-0.31.2.json", import.meta.url), "utf8"));

for (const section of new Set(cases.map(c => c.section))) {
    test("CommonMark 0.31.2: " + section, () => {
        const failed = [];
        for (const c of cases.filter(c => c.section === section)) {
            let html;
            try { html = render(c.markdown); } catch (error) { html = String(error); }
            if (html !== c.html) failed.push({ example: c.example, markdown: c.markdown, expected: c.html, actual: html });
        }
        assert.deepEqual(failed, []);
    });
}

test("tables", () => {
    assert.equal(render("| a | b |\n| --- | :-: |\n| `x \\| y` | *z* |\n| only |\n\nafter\n"),
        "<table>\n<thead>\n<tr>\n<th>a</th>\n<th align=\"center\">b</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><code>x | y</code></td>\n<td align=\"center\"><em>z</em></td>\n</tr>\n<tr>\n<td>only</td>\n<td align=\"center\"></td>\n</tr>\n</tbody>\n</table>\n<p>after</p>\n");
    assert.equal(render("a | b\n--- | --- | ---\n"), "<p>a | b\n--- | --- | ---</p>\n");
    assert.equal(render("| a |\n| - |\n> quote\n"), "<table>\n<thead>\n<tr>\n<th>a</th>\n</tr>\n</thead>\n</table>\n<blockquote>\n<p>quote</p>\n</blockquote>\n");
});

test("strikethrough", () => {
    assert.equal(render("~~old~~ ~one~ ~~~~not~~~~ ~~a~"), "<p><del>old</del> <del>one</del> ~~~~not~~~~ ~~a~</p>\n");
});

test("headings, paragraphs and escaping", () => {
    assert.equal(render("# Notes & 1 < 2\r\n\r\nA first paragraph\non two lines.\n\n## Next\nText"),
        "<h1>Notes &amp; 1 &lt; 2</h1>\n<p>A first paragraph\non two lines.</p>\n<h2>Next</h2>\n<p>Text</p>\n");
});

test("empty input and lines that only look like headings", () => {
    assert.equal(render(""), "");
    assert.equal(render("#none\n\n####### seven"), "<p>#none</p>\n<p>####### seven</p>\n");
});

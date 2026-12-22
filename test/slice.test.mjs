import assert from "node:assert/strict";
import test from "node:test";
import { entry } from "./engine.mjs";

const render = await entry("renderMarkdown");

function html(markdown) { return render(markdown); }

test("headings, paragraphs and escaping", () => {
    assert.equal(html("# Notes & 1 < 2\r\n\r\nA first paragraph\non two lines.\n\n## Next\nText"),
        "<h1>Notes &amp; 1 &lt; 2</h1>\n<p>A first paragraph\non two lines.</p>\n<h2>Next</h2>\n<p>Text</p>\n");
});

test("empty input and lines that only look like headings", () => {
    assert.equal(html(""), "");
    assert.equal(html("#none\n\n####### seven"), "<p>#none</p>\n<p>####### seven</p>\n");
});

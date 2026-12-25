import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { entry } from "../support/engine.mjs";

// The outputs were made by Hugo 0.172.4 from the same templates.
const render = await entry("renderTemplate");
const { base, cases, parts, refused } = JSON.parse(readFileSync(new URL("./templates.json", import.meta.url), "utf8"));

function run(template, extra = {}) {
    const files = { "page.html": template, ...extra };
    for (const name in parts) files["partials/" + name] = parts[name];
    return render(JSON.stringify(files), "page.html", extra["base.html"] === undefined ? "page.html" : "base.html", '{"Title":"T"}', base);
}

test("templates print what Hugo prints", () => {
    for (const { template, output } of cases) assert.equal(run(template), output, template);
});

test("templates that Hugo refuses", () => {
    for (const template of refused) assert.throws(() => run(template), /^Error: page\.html:1:\d+: /, template);
});

test("numbers and characters have the forms of Go", () => {
    const numbers = JSON.parse(readFileSync(new URL("./numbers.json", import.meta.url), "utf8"));
    const complex = numbers.filter(row => row.number.endsWith("i") && row.output !== null);
    assert.equal(complex.length, 9);
    for (const { number } of complex) assert.throws(() => run(`{{ ${number} }}`), /Complex numbers are not supported|This is not a number/, number);
    const shown = number => { try { return run(`{{ ${number} }}`); } catch (error) { return /^page\.html:\d+:\d+: /.test(error.message) ? null : error.message; } };
    const plain = numbers.filter(row => !complex.includes(row));
    assert.deepEqual(plain.map(row => ({ number: row.number, output: shown(row.number) })), plain);
    assert.equal(run("{{ add 1_0 0x10 }} {{ 1|add 0b11 }} {{ (1) }} {{ 'a' | add 1 }} {{ 1 -}}  "), "26 4 1 98 1");
    assert.equal(run("{{ print 2500000.5 }} {{ slice 1e6 }} {{ jsonify 1e6 }} {{ upper 1e6 }} {{ delimit (slice 1e6 2.5) \" \" }}"),
        "2.5000005e&#43;06 [1e&#43;06] 1000000 1000000 1000000 2.5");
    assert.throws(() => run("{{ 1__0 }}"), { message: "page.html:1:4: This is not a number" });
});

test("a page fills the blocks of its frame", () => {
    const frame = '<title>{{ block "title" . }}none{{ end }}</title>{{ block "main" . }}empty{{ end }}';
    assert.equal(run('ignored{{ define "main" }}<h1>{{ .Title }}</h1>{{ end }}', { "base.html": frame }), "<title>none</title><h1>T</h1>");
});

test("mistakes name their file, line and column", () => {
    const wrong = [
        ["a\n{{ nothing }}", 'page.html:2:4: There is no function named "nothing"'],
        ["{{ if true }}x", "page.html:1:4: This block has no end"],
        ["{{ end }}", "page.html:1:10: There is no open block here"],
        ["{{ $x }}", "page.html:1:4: There is no variable $x"],
        ["{{ break }}", "page.html:1:9: This can only be used in a range"],
        ["{{ div 1 0 }}", "page.html:1:4: div: cannot divide by zero"],
        ["{{ .Title.Name }}", "page.html:1:10: Name: there is no such member of a string"],
        ["{{ (index . \"a\").b }}", "page.html:1:17: b: its owner has no value"],
        ["{{ partial \"z\" . }}", "page.html:1:4: partial: there is no partial named z"],
        ["{{ lower }}", "page.html:1:4: Wrong number of arguments for lower"],
        ["{{ \"a", "page.html:1:6: The string has no closing quote"],
        ["{{ template \"q\" }}", 'page.html:1:4: there is no template named "q"'],
        ["{{ errorf \"no %s\" \"x\" }}", "page.html:1:4: errorf: no x"],
    ];
    for (const [template, message] of wrong) assert.throws(() => run(template), { message }, template);
});

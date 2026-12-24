import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { entry } from "./engine.mjs";

// The recorded values were compared with Python's tomllib and PyYAML and with
// JSON.parse. They differ on purpose in four places: a repeated YAML key is an
// error, 12:30 is text, 1e3 is a number and complex YAML keys are an error. A
// lone surrogate in JSON becomes U+FFFD.
const convert = await entry("convertData");
const cases = JSON.parse(readFileSync(new URL("data/values.json", import.meta.url), "utf8"));

for (const format of ["json", "toml", "yaml"]) {
    test(format + " values and errors", () => {
        for (const c of cases.filter(c => c.format === format)) {
            if (c.error !== undefined) assert.throws(() => convert(format, c.text, "a"), { message: c.error }, c.text);
            else assert.deepEqual(JSON.parse(convert(format, c.text, "a")), c.value, c.text);
        }
    });
}

// The references are the libraries that Hugo 0.172.4 reads these formats with. encoding/json refuses what JSON.parse refuses.
// go-toml 2 refuses what tomllib refuses. goccy/go-yaml 1.19.2 allows every control character. YAML 1.2 allows U+007F and
// U+0080 to U+009F inside quotes. `at` stands for the character.
test("control characters", () => {
    const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const controls = [...range(0, 31), ...range(127, 159), 0xfffe, 0xffff];
    const refused = (read, text) => controls.filter(code => {
        try { read(text.replace("at", String.fromCharCode(code))); return false; } catch { return true; }
    });
    const ours = format => text => convert(format, text, "a");
    assert.deepEqual(refused(ours("json"), '"xaty"'), refused(JSON.parse, '"xaty"'));
    const toml = [...range(0, 8), ...range(10, 31), 127], block = toml.filter(code => code !== 10);
    for (const text of ['a = "xaty"', "a = 'xaty'", "a = 1 # xaty"]) assert.deepEqual(refused(ours("toml"), text), toml, text);
    for (const text of ['a = """xaty"""', "a = '''xaty'''"]) assert.deepEqual(refused(ours("toml"), text), block, text);
    for (const text of ["a: 'xat  y'", "a: |\n  z\n  at\n  y", "a: xat  y"]) assert.deepEqual(refused(ours("yaml"), text), [], text);
    // A carriage return alone is not read as the end of a line.
    assert.deepEqual(refused(ours("yaml"), 'a: "xat  y"'), [13]);
    for (const code of [1, 127, 128, 159]) {
        const text = `x${String.fromCharCode(code)}y`;
        for (const quoted of [`'${text}'`, `"${text}"`]) assert.equal(JSON.parse(convert("yaml", "a: " + quoted, "a")).a, text);
    }
    assert.equal(convert("toml", "a = 1\r\n", "a"), '{"a":1}');
    assert.throws(() => convert("json", '"x\ty"', "a"), { message: "a:1:3: A string of JSON cannot have this control character" });
    assert.throws(() => convert("toml", "a = 1\nb = '\x01'", "a"), { message: "a:2:6: This control character is not allowed" });
    assert.equal(convert("json", '"x\\ty"', "a"), '"x\\ty"');
});

test("nesting is limited", () => {
    for (const format of ["json", "yaml"]) assert.throws(() => convert(format, "[".repeat(5000), "a"), /Too many nested values|closing/);
    assert.throws(() => convert("toml", "a = " + "[".repeat(5000), "a"), /Too many nested values/);
});

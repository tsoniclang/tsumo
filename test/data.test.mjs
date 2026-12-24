import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { entry } from "./engine.mjs";

// The recorded values were compared with Python's tomllib and PyYAML and with
// JSON.parse. They differ on purpose in four places: a repeated YAML key is an
// error, 12:30 is text, 1e3 is a number and complex YAML keys are an error. A
// lone surrogate in JSON becomes U+FFFD, and in TOML and YAML it is an error.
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
    assert.deepEqual(refused(ours("yaml"), 'a: "xat  y"'), []);
    for (const code of [1, 127, 128, 159]) {
        const text = `x${String.fromCharCode(code)}y`;
        for (const quoted of [`'${text}'`, `"${text}"`]) assert.equal(JSON.parse(convert("yaml", "a: " + quoted, "a")).a, text);
    }
    assert.equal(convert("toml", "a = 1\r\n", "a"), '{"a":1}');
    assert.throws(() => convert("json", '"x\ty"', "a"), { message: "a:1:3: A string of JSON cannot have this control character" });
    assert.throws(() => convert("toml", "a = 1\nb = '\x01'", "a"), { message: "a:2:6: This control character is not allowed" });
    assert.equal(convert("json", '"x\\ty"', "a"), '"x\\ty"');
});

const yaml = text => JSON.parse(convert("yaml", text, "a")).a;

test("an escape gives the character that it names", () => {
    for (const [format, text] of [["json", '{"a":"x\\u0000y"}'], ["toml", 'a = "x\\u0000y"'], ["toml", 'a = "x\\U00000000y"'], ["yaml", 'a: "x\\x00y"']]) {
        assert.equal(JSON.parse(convert(format, text, "a")).a, "x\0y", text);
    }
    assert.throws(() => convert("toml", 'a = "x\\ud800y"', "a"), { message: "a:1:8: This character does not exist" });
    assert.throws(() => convert("yaml", 'a: "x\\U00110000y"', "a"), { message: "a:1:4: This character does not exist" });
});

test("the lines of YAML", () => {
    const cases = [
        // A carriage return alone ends a line.
        ['a: "x\r  y"', "x y"], ["a: 'x\r  y'", "x y"], ["a: x\r  y", "x y"], ["a: |\r  x\r  y\r", "x\ny\n"], ["b: 1\ra: 2\r", 2],
        ["a: 'x\r\r  y'", "x\ny"], ["a: 'x\n\n  y'", "x\ny"], ['a: "x\n\n  y"', "x\ny"], ["a: |\r\n  x\r\n  y\r\n", "x\ny\n"],
        // A block does not get a line end that the text does not have.
        ["a: |\n  x", "x"], ["a: |\n  z\n  x\n  y", "z\nx\ny"], ["a: >\n  x", "x"], ["a: |+\n  x", "x"], ["a: >+\n  x", "x"], ["a: |-\n  x", "x"],
        ["a: |\n  x\n", "x\n"], ["a: |+\n  x\n\n", "x\n\n"], ["a: |\n  x\n  ", "x\n"], ["a: |+\n  x\n  ", "x\n"], ["a: |+\n\n", "\n"], ["a: |\n  x\n\nb: 1", "x\n"],
        // A tab behind the indentation is text.
        ["a: |\n  z\n  \t\n  y\n", "z\n\t\ny\n"], ["a: |\n  \t\n  y\n", "\t\ny\n"], ["a: >\n  z\n  \t\n  y\n", "z\n\t\ny\n"],
        ["a: |\n  x\n  \t\nb: 1", "x\n\t\n"], ["a: |\n  z\n \n  y\n", "z\n\ny\n"], ["a: |\n  z\n   \n  y\n", "z\n \ny\n"],
    ];
    for (const [text, value] of cases) assert.equal(yaml(text), value, JSON.stringify(text));
    assert.throws(() => yaml("a: |\n  z\n\t\n  y\n"), { message: /indented too far/ });
});

// goccy/go-yaml 1.19.2 gives another value here, and the rules of YAML 1.2.2 give this one.
test("where YAML and the library of Hugo differ", () => {
    const cases = [
        // Rule 132: spaces and tabs inside of a plain text belong to it. The library leaves the tab out.
        ["a: x\ty", "x\ty"], ["a: x\t  y", "x\t  y"], ["a: [x\ty]", "x\ty"],
        // Rule 28: CR LF is one line end. The library reads two, and gives "x\ny".
        ['a: "x\r\n  y"', "x y"],
        // Section 6.5: the lines of a folded text are joined. The library joins them only if the last one has a line end.
        ["a: >\n  x\n  y", "x y"],
        // Rule 171: the last line has a tab. The library leaves it out at the end of the file.
        ["a: |\n  z\n  \t", "z\n\t"],
        // Rule 173: a block without a line is empty. The library gives "\n".
        ["a: |+\n", ""],
    ];
    for (const [text, value] of cases) assert.equal([yaml(text)].flat()[0], value, JSON.stringify(text));
});

test("nesting is limited", () => {
    for (const format of ["json", "yaml"]) assert.throws(() => convert(format, "[".repeat(5000), "a"), /Too many nested values|closing/);
    assert.throws(() => convert("toml", "a = " + "[".repeat(5000), "a"), /Too many nested values/);
});

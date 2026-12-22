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

test("nesting is limited", () => {
    for (const format of ["json", "yaml"]) assert.throws(() => convert(format, "[".repeat(5000), "a"), /Too many nested values|closing/);
    assert.throws(() => convert("toml", "a = " + "[".repeat(5000), "a"), /Too many nested values/);
});

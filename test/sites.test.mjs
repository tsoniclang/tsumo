import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build, filesIn } from "./engine.mjs";

// Tsumo names itself as the generator. XML is compared by its elements and
// their text: indentation and the way a character is escaped may differ, and
// Hugo declares a namespace in the sitemap that nothing in it uses.
const escapes = { "&#xA;": "\n", "&#43;": "+", "&#34;": '"', "&#39;": "'" };
function comparable(file, text) {
    const named = text.replaceAll('content="Hugo 0.172.4"', 'content="Tsumo"');
    if (!file.endsWith(".xml")) return named;
    return named.replace("<generator>Hugo</generator>", "<generator>Tsumo</generator>").replace(/\s*xmlns:xhtml="[^"]*"\s*/, "")
        .replace(/&#(?:xA|43|34|39);/g, found => escapes[found]).replace(/>\s+</g, "><").trim();
}

const root = join(dirname(fileURLToPath(import.meta.url)), "sites");

for (const site of readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory())) {
    test(`the site ${site.name} is what Hugo makes of it`, context => {
        const target = build(context, join(root, site.name, "site"));
        const expected = join(root, site.name, "expected");
        assert.deepEqual(filesIn(target), filesIn(expected));
        for (const file of filesIn(expected)) {
            const made = readFileSync(join(target, file)), wanted = readFileSync(join(expected, file));
            if (!made.equals(wanted)) assert.equal(comparable(file, made.toString()), comparable(file, wanted.toString()), file);
        }
    });
}

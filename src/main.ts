import { type Block, Heading, parseBlocks } from "./blocks.js";
import { splitLines } from "./lines.js";
import { readText, writeText } from "./native/files.js";
import { at, count, type List } from "./native/list.js";
import { type Builder, builder, codeAt, finish, length, put, slice } from "./native/text.js";

function escaped(code: uint32): string | null {
    if (code === 38) return "&amp;";
    if (code === 60) return "&lt;";
    if (code === 62) return "&gt;";
    if (code === 34) return "&quot;";
    return null;
}

function putEscaped(output: mut<Builder>, text: string): void {
    let start: uint32 = 0;
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const entity = escaped(codeAt(text, i));
        if (entity === null) continue;
        put(output, slice(text, start, i));
        put(output, entity);
        start = i + 1;
    }
    put(output, slice(text, start, length(text)));
}

function headingTag(level: uint32): string {
    if (level === 1) return "h1";
    if (level === 2) return "h2";
    if (level === 3) return "h3";
    if (level === 4) return "h4";
    return level === 5 ? "h5" : "h6";
}

function putElement(output: mut<Builder>, tag: string, text: string): void {
    put(output, "<");
    put(output, tag);
    put(output, ">");
    putEscaped(output, text);
    put(output, "</");
    put(output, tag);
    put(output, ">\n");
}

function render(blocks: List<Block>): string {
    let output = builder();
    for (let i: uint32 = 0; i < count(blocks); i += 1) {
        const block = at(blocks, i);
        if (is<Heading>(block)) putElement(output, headingTag(block.level), block.text);
        else putElement(output, "p", block.text);
    }
    return finish(output);
}

export function build(source: string, target: string): void {
    writeText(target, render(parseBlocks(splitLines(readText(source)))));
}

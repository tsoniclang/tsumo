import { type Block, BlockParser, kindCode, kindDocument, kindEmpty, kindHeading, kindHtml, kindItem, kindList, kindParagraph,
    kindQuote, kindRule, kindTable } from "./blocks.js";
import { isWhite, trimEnd } from "./characters.js";
import { inlineCode, inlineEmphasis, inlineHard, inlineHtml, inlineImage, inlineLink, inlineSoft, inlineStrike, inlineStrong,
    inlineText, InlineParser } from "./inlines.js";
import { splitLines } from "./lines.js";
import { at, count, type List } from "./native/list.js";
import { type Builder, builder, clean, codeAt, finish, lastCode, length, put, slice } from "./native/text.js";
import { type References } from "./references.js";
import { alignment, cells } from "./tables.js";

function entity(code: uint32): string | null {
    if (code === 38) return "&amp;";
    if (code === 60) return "&lt;";
    if (code === 62) return "&gt;";
    if (code === 34) return "&quot;";
    return null;
}

export function putEscaped(output: mut<Builder>, text: string): void {
    let start: uint32 = 0;
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const escaped = entity(codeAt(text, i));
        if (escaped === null) continue;
        put(output, slice(text, start, i));
        put(output, escaped);
        start = i + 1;
    }
    put(output, slice(text, start, length(text)));
}

function digit(value: uint32): string { return slice("0123456789", value, value + 1); }

function putNumber(output: mut<Builder>, value: uint32): void {
    if (value >= 10) putNumber(output, value / 10);
    put(output, digit(value % 10));
}

function putAttribute(output: mut<Builder>, name: string, value: string): void {
    put(output, " ");
    put(output, name);
    put(output, "=\"");
    putEscaped(output, value);
    put(output, "\"");
}

function putPlain(output: mut<Builder>, parser: InlineParser, parent: uint32): void {
    let id = at(parser.nodes, parent).first;
    while (id !== 0) {
        const node = at(parser.nodes, id);
        if (node.kind === inlineText || node.kind === inlineCode) putEscaped(output, node.text);
        else if (node.kind === inlineSoft || node.kind === inlineHard) put(output, "\n");
        else putPlain(output, parser, id);
        id = node.next;
    }
}

function putWrapped(output: mut<Builder>, parser: InlineParser, id: uint32, tag: string): void {
    put(output, "<");
    put(output, tag);
    put(output, ">");
    putInlines(output, parser, id);
    put(output, "</");
    put(output, tag);
    put(output, ">");
}

function putInlines(output: mut<Builder>, parser: InlineParser, parent: uint32): void {
    let id = at(parser.nodes, parent).first;
    while (id !== 0) {
        const node = at(parser.nodes, id);
        const kind = node.kind;
        if (kind === inlineText) putEscaped(output, node.text);
        else if (kind === inlineSoft) put(output, "\n");
        else if (kind === inlineHard) put(output, "<br />\n");
        else if (kind === inlineHtml) put(output, node.text);
        else if (kind === inlineCode) {
            put(output, "<code>");
            putEscaped(output, node.text);
            put(output, "</code>");
        } else if (kind === inlineEmphasis) putWrapped(output, parser, id, "em");
        else if (kind === inlineStrong) putWrapped(output, parser, id, "strong");
        else if (kind === inlineStrike) putWrapped(output, parser, id, "del");
        else if (kind === inlineLink) {
            put(output, "<a");
            putAttribute(output, "href", node.text);
            if (node.title !== "") putAttribute(output, "title", node.title);
            put(output, ">");
            putInlines(output, parser, id);
            put(output, "</a>");
        } else if (kind === inlineImage) {
            put(output, "<img");
            putAttribute(output, "src", node.text);
            put(output, " alt=\"");
            putPlain(output, parser, id);
            put(output, "\"");
            if (node.title !== "") putAttribute(output, "title", node.title);
            put(output, " />");
        }
        id = node.next;
    }
}

function putText(output: mut<Builder>, text: string, references: References): void {
    let start: uint32 = 0;
    while (isWhite(codeAt(text, start))) start += 1;
    let parser = new InlineParser(slice(text, start, trimEnd(text, start)), references);
    parser.parse();
    putInlines(output, parser, 0);
}

function putLine(output: mut<Builder>): void {
    const last = lastCode(output);
    if (last !== 0 && last !== 10) put(output, "\n");
}

function putRow(output: mut<Builder>, row: string, marks: List<string>, tag: string, references: References): void {
    const values = cells(row);
    put(output, "<tr>\n");
    for (let i: uint32 = 0; i < count(marks); i += 1) {
        const side = alignment(at(marks, i));
        put(output, "<");
        put(output, tag);
        if (side !== 0) putAttribute(output, "align", side === 1 ? "left" : side === 2 ? "right" : "center");
        put(output, ">");
        if (i < count(values)) putText(output, at(values, i), references);
        put(output, "</");
        put(output, tag);
        put(output, ">\n");
    }
    put(output, "</tr>\n");
}

function putTable(output: mut<Builder>, text: string, references: References): void {
    const rows = splitLines(text);
    const marks = cells(at(rows, 1));
    put(output, "<table>\n<thead>\n");
    putRow(output, at(rows, 0), marks, "th", references);
    put(output, "</thead>\n");
    if (count(rows) > 2) {
        put(output, "<tbody>\n");
        for (let i: uint32 = 2; i < count(rows); i += 1) putRow(output, at(rows, i), marks, "td", references);
        put(output, "</tbody>\n");
    }
    put(output, "</table>\n");
}

function putCode(output: mut<Builder>, block: Block): void {
    put(output, "<pre><code");
    let end: uint32 = 0;
    while (end < length(block.info) && !isWhite(codeAt(block.info, end))) end += 1;
    if (end !== 0) {
        put(output, " class=\"language-");
        putEscaped(output, slice(block.info, 0, end));
        put(output, "\"");
    }
    put(output, ">");
    putEscaped(output, finish(block.text));
    put(output, "</code></pre>\n");
}

function putBlock(output: mut<Builder>, parser: BlockParser, id: uint32, tight: boolean): void {
    const block = at(parser.blocks, id);
    const kind = block.kind;
    if (kind === kindEmpty) return;
    if (kind === kindParagraph && tight) {
        putText(output, finish(block.text), parser.references);
        return;
    }
    if (kind !== kindDocument) putLine(output);
    if (kind === kindParagraph) {
        put(output, "<p>");
        putText(output, finish(block.text), parser.references);
        put(output, "</p>\n");
    } else if (kind === kindHeading) {
        put(output, "<h");
        put(output, digit(block.level));
        put(output, ">");
        putText(output, finish(block.text), parser.references);
        put(output, "</h");
        put(output, digit(block.level));
        put(output, ">\n");
    } else if (kind === kindCode) putCode(output, block);
    else if (kind === kindHtml) {
        const text = finish(block.text);
        put(output, slice(text, 0, trimEnd(text, 0)));
        put(output, "\n");
    } else if (kind === kindRule) put(output, "<hr />\n");
    else if (kind === kindTable) putTable(output, finish(block.text), parser.references);
    else {
        if (kind === kindQuote) put(output, "<blockquote>\n");
        if (kind === kindItem) put(output, "<li>");
        if (kind === kindList) {
            put(output, block.ordered ? "<ol" : "<ul");
            if (block.ordered && block.level !== 1) {
                put(output, " start=\"");
                putNumber(output, block.level);
                put(output, "\"");
            }
            put(output, ">\n");
        }
        const inner = kind === kindList ? block.tight : kind === kindItem && tight;
        let child = block.first;
        while (child !== 0) {
            putBlock(output, parser, child, inner);
            child = at(parser.blocks, child).next;
        }
        if (kind === kindQuote) put(output, "</blockquote>\n");
        if (kind === kindItem) put(output, "</li>\n");
        if (kind === kindList) put(output, block.ordered ? "</ol>\n" : "</ul>\n");
    }
}

export function renderMarkdown(text: string): string {
    let parser = new BlockParser();
    const lines = splitLines(clean(text));
    for (let i: uint32 = 0; i < count(lines); i += 1) parser.read(at(lines, i));
    parser.end();
    let output = builder();
    putBlock(output, parser, 0, false);
    return finish(output);
}

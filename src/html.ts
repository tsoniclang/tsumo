import { type Block, BlockParser, kindCode, kindDocument, kindEmpty, kindHeading, kindHtml, kindItem, kindList, kindParagraph,
    kindQuote, kindRule, kindTable } from "./blocks.js";
import { isDigit, isLetter, isWhite, trimEnd } from "./characters.js";
import { inlineCode, inlineEmphasis, inlineHard, inlineHtml, inlineImage, inlineLink, inlineSoft, inlineStrike, inlineStrong,
    inlineText, InlineParser } from "./inlines.js";
import { splitLines } from "./lines.js";
import { createIndex, type Index, insert } from "./native/index.js";
import { append, at, count, createList, type List } from "./native/list.js";
import { type Builder, builder, clean, codeAt, concat, encodeUrl, find, finish, isPunctuation, isUnicodeSpace, lastCode, length, lower,
    put, slice, startsAt } from "./native/text.js";
import { type References } from "./references.js";
import { digit, putNumber } from "./numbers.js";
import { plainText } from "./plain.js";
import { unescape } from "./scan.js";
import { alignment, cells } from "./tables.js";

// Decides where a link or an image in a document leads.
export interface Links { resolve(address: string): string; }

export class SameLinks implements Links {
    resolve(address: string): string { return address; }
}

export class Style implements ImplicitlyCopyable {
    readonly site: boolean;     // add heading ids, task lists and bare links, and write elements as Hugo does
    readonly html: boolean;     // keep HTML that is part of the text
    constructor(site: boolean, html: boolean) { this.site = site; this.html = html; }
}

export class Heading implements Copyable {
    readonly level: uint32;
    readonly id: string;
    readonly html: string;
    constructor(level: uint32, id: string, html: string) { this.level = level; this.id = id; this.html = html; }
}

export class Document {
    readonly html: string;
    readonly headings: List<Heading>;
    constructor(html: string, headings: owned<List<Heading>>) { this.html = html; this.headings = move(headings); }
}

// Marks the end of the summary in the HTML of a document.
export const moreMark: string = "<!--more-->";
const omitted: string = "<!-- raw HTML omitted -->";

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

function putLine(output: mut<Builder>): void {
    const last = lastCode(output);
    if (last !== 0 && last !== 10) put(output, "\n");
}

// The name of a heading in an address: its letters and digits in lower case,
// with a hyphen for every space.
export function headingId(text: string): string {
    let output = builder();
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const code = codeAt(text, i);
        if (isWhite(code) || isUnicodeSpace(text, i, false)) put(output, "-");
        else if (isLetter(code) || isDigit(code) || code === 45 || code === 95) put(output, slice(text, i, i + 1));
        else if (code > 127 && (code < 0xd800 || code > 0xdfff) && !isPunctuation(text, i, false)) put(output, slice(text, i, i + 1));
    }
    const id = lower(finish(output));
    return id === "" ? "heading" : id;
}

// The end of an address in running text, or null if none starts here.
function bareEnd(text: string, start: uint32): uint32 | null {
    const host = startsAt(text, "https://", start) ? start + 8 : startsAt(text, "http://", start) ? start + 7
        : startsAt(text, "www.", start) ? start + 4 : uint32(0);
    if (host === 0) return null;
    let end = host;
    let dot = false;
    let path = false;
    while (end < length(text) && !isWhite(codeAt(text, end)) && codeAt(text, end) !== 60) {
        const code = codeAt(text, end);
        if (code === 47 || code === 63 || code === 35) path = true;
        if (!path && code === 46 && isLetter(codeAt(text, end + 1))) dot = true;
        end += 1;
    }
    if (!dot) return null;
    while (end > host) {
        const code = codeAt(text, end - 1);
        if (code === 41) {
            let open: uint32 = 0;
            let close: uint32 = 0;
            for (let i = start; i < end; i += 1) {
                if (codeAt(text, i) === 40) open += 1;
                if (codeAt(text, i) === 41) close += 1;
            }
            if (close <= open) return end;
        } else if (find("?!.,:;*_~'\"", slice(text, end - 1, end), 0) === null) return end;
        end -= 1;
    }
    return null;
}

function putBareLinks(output: mut<Builder>, text: string): void {
    let start: uint32 = 0;
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const code = codeAt(text, i);
        if (code !== 104 && code !== 119) continue;
        if (i !== 0 && !isWhite(codeAt(text, i - 1)) && find("*_~(", slice(text, i - 1, i), 0) === null) continue;
        const end = bareEnd(text, i);
        if (end === null) continue;
        const shown = slice(text, i, end);
        putEscaped(output, slice(text, start, i));
        put(output, "<a");
        putAttribute(output, "href", encodeUrl(code === 119 ? concat("http://", shown) : shown));
        put(output, ">");
        putEscaped(output, shown);
        put(output, "</a>");
        start = end;
        i = end - 1;
    }
    putEscaped(output, slice(text, start, length(text)));
}

// The text without `{#name}` at its end, and that name.
class Named {
    readonly text: string;
    readonly name: string;
    constructor(text: string, name: string) { this.text = text; this.name = name; }
}

function namedHeading(text: string): Named {
    const end = trimEnd(text, 0);
    if (end > 3 && codeAt(text, end - 1) === 125) {
        let start = end - 1;
        while (start > 0 && codeAt(text, start) !== 123) start -= 1;
        if (startsAt(text, "{#", start) && start !== 0) {
            const name = slice(text, start + 2, end - 1);
            if (find(name, " ", 0) === null) return new Named(slice(text, 0, start), name);
        }
    }
    return new Named(text, "");
}

class Writer {
    private readonly style: Style;
    private readonly links: borrow<Links, links>;
    private ids: Index;
    headings: List<Heading>;

    constructor(style: Style, links: Links) {
        this.style = style;
        this.links = links;
        this.ids = createIndex();
        this.headings = createList<Heading>();
    }

    private wrapped(output: mut<Builder>, parser: InlineParser, id: uint32, tag: string, inLink: boolean): void {
        put(output, "<");
        put(output, tag);
        put(output, ">");
        this.inlines(output, parser, id, inLink);
        put(output, "</");
        put(output, tag);
        put(output, ">");
    }

    private html(output: mut<Builder>, text: string): void {
        put(output, this.style.html || text === moreMark ? text : omitted);
    }

    private inlines(output: mut<Builder>, parser: InlineParser, parent: uint32, inLink: boolean): void {
        const site = this.style.site;
        const close = site ? ">" : " />";
        let id = at(parser.nodes, parent).first;
        while (id !== 0) {
            const node = at(parser.nodes, id);
            const kind = node.kind;
            if (kind === inlineText && site && !inLink) {
                // An address can be split into several texts by its marks.
                let text = builder();
                put(text, node.text);
                while (at(parser.nodes, id).next !== 0 && at(parser.nodes, at(parser.nodes, id).next).kind === inlineText) {
                    id = at(parser.nodes, id).next;
                    put(text, at(parser.nodes, id).text);
                }
                putBareLinks(output, finish(text));
            } else if (kind === inlineText) putEscaped(output, node.text);
            else if (kind === inlineSoft) put(output, "\n");
            else if (kind === inlineHard) put(output, site ? "<br>\n" : "<br />\n");
            else if (kind === inlineHtml) this.html(output, node.text);
            else if (kind === inlineCode) {
                put(output, "<code>");
                putEscaped(output, node.text);
                put(output, "</code>");
            } else if (kind === inlineEmphasis) this.wrapped(output, parser, id, "em", inLink);
            else if (kind === inlineStrong) this.wrapped(output, parser, id, "strong", inLink);
            else if (kind === inlineStrike) this.wrapped(output, parser, id, "del", inLink);
            else if (kind === inlineLink) {
                put(output, "<a");
                putAttribute(output, "href", this.links.resolve(node.text));
                if (node.title !== "") putAttribute(output, "title", node.title);
                put(output, ">");
                this.inlines(output, parser, id, true);
                put(output, "</a>");
            } else if (kind === inlineImage) {
                put(output, "<img");
                putAttribute(output, "src", this.links.resolve(node.text));
                put(output, " alt=\"");
                putPlain(output, parser, id);
                put(output, "\"");
                if (node.title !== "") putAttribute(output, "title", node.title);
                put(output, close);
            }
            id = at(parser.nodes, id).next;
        }
    }

    private text(output: mut<Builder>, text: string, references: References): void {
        let start: uint32 = 0;
        while (isWhite(codeAt(text, start))) start += 1;
        let parser = new InlineParser(slice(text, start, trimEnd(text, start)), references);
        parser.parse();
        this.inlines(output, parser, 0, false);
    }

    private row(output: mut<Builder>, row: string, marks: List<string>, tag: string, references: References): void {
        const site = this.style.site;
        const values = cells(row);
        put(output, site ? "\t\t\t<tr>\n" : "<tr>\n");
        for (let i: uint32 = 0; i < count(marks); i += 1) {
            const side = alignment(at(marks, i));
            const name = side === 1 ? "left" : side === 2 ? "right" : "center";
            if (site) put(output, "\t\t\t\t\t");
            put(output, "<");
            put(output, tag);
            if (side !== 0 && site) putAttribute(output, "style", concat("text-align: ", name));
            else if (side !== 0) putAttribute(output, "align", name);
            put(output, ">");
            if (i < count(values)) this.text(output, at(values, i), references);
            put(output, "</");
            put(output, tag);
            put(output, ">\n");
        }
        put(output, site ? "\t\t\t</tr>\n" : "</tr>\n");
    }

    private table(output: mut<Builder>, text: string, references: References): void {
        const site = this.style.site;
        const rows = splitLines(text);
        const marks = cells(at(rows, 1));
        put(output, site ? "<table>\n\t<thead>\n" : "<table>\n<thead>\n");
        this.row(output, at(rows, 0), marks, "th", references);
        put(output, site ? "\t</thead>\n" : "</thead>\n");
        if (count(rows) > 2) {
            put(output, site ? "\t<tbody>\n" : "<tbody>\n");
            for (let i: uint32 = 2; i < count(rows); i += 1) this.row(output, at(rows, i), marks, "td", references);
            put(output, site ? "\t</tbody>\n" : "</tbody>\n");
        }
        put(output, "</table>\n");
    }

    private code(output: mut<Builder>, block: Block): void {
        put(output, "<pre><code");
        let end: uint32 = 0;
        while (end < length(block.info) && !isWhite(codeAt(block.info, end)) && !(this.style.site && codeAt(block.info, end) === 123)) end += 1;
        if (end !== 0) putAttribute(output, "class", concat("language-", slice(block.info, 0, end)));
        put(output, ">");
        putEscaped(output, finish(block.text));
        put(output, "</code></pre>\n");
    }

    // Two headings with one name get different ids.
    private newId(this: mut<Writer>, wanted: string): string {
        if (insert(this.ids, wanted, 0)) return wanted;
        let next: uint32 = 1;
        while (true) {
            let output = builder();
            put(output, wanted);
            put(output, "-");
            putNumber(output, next);
            const id = finish(output);
            if (insert(this.ids, id, 0)) return id;
            next += 1;
        }
    }

    private heading(this: mut<Writer>, output: mut<Builder>, block: Block, references: References): void {
        const source = finish(block.text);
        const named = this.style.site ? namedHeading(source) : new Named(source, "");
        let inner = builder();
        this.text(inner, named.text, references);
        const html = finish(inner);
        put(output, "<h");
        put(output, digit(block.level));
        if (this.style.site) {
            const id = this.newId(named.name === "" ? headingId(unescape(plainText(html))) : named.name);
            putAttribute(output, "id", id);
            append<Heading>(this.headings, new Heading(block.level, id, html));
        }
        put(output, ">");
        put(output, html);
        put(output, "</h");
        put(output, digit(block.level));
        put(output, ">\n");
    }

    // The box of a task at the start of a list item. Returns the text after it.
    private task(output: mut<Builder>, text: string): string {
        const box = startsAt(text, "[ ] ", 0) || startsAt(text, "[x] ", 0) || startsAt(text, "[X] ", 0);
        if (!box) return text;
        put(output, codeAt(text, 1) === 32 ? "<input disabled=\"\" type=\"checkbox\"> " : "<input checked=\"\" disabled=\"\" type=\"checkbox\"> ");
        return slice(text, 4, length(text));
    }

    block(this: mut<Writer>, output: mut<Builder>, parser: BlockParser, id: uint32, tight: boolean, item: boolean): void {
        const block = at(parser.blocks, id);
        const kind = block.kind;
        const site = this.style.site;
        if (kind === kindEmpty) return;
        if (kind === kindParagraph) {
            if (!tight) {
                putLine(output);
                put(output, "<p>");
            }
            const whole = finish(block.text);
            const text = site && item ? this.task(output, whole) : whole;
            this.text(output, text, parser.references);
            if (!tight) put(output, "</p>\n");
            return;
        }
        if (kind !== kindDocument) putLine(output);
        if (kind === kindHeading) this.heading(output, block, parser.references);
        else if (kind === kindCode) this.code(output, block);
        else if (kind === kindHtml) {
            const text = finish(block.text);
            this.html(output, slice(text, 0, trimEnd(text, 0)));
            put(output, "\n");
        } else if (kind === kindRule) put(output, site ? "<hr>\n" : "<hr />\n");
        else if (kind === kindTable) this.table(output, finish(block.text), parser.references);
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
                this.block(output, parser, child, inner, kind === kindItem && child === block.first);
                child = at(parser.blocks, child).next;
            }
            if (kind === kindQuote) put(output, "</blockquote>\n");
            if (kind === kindItem) put(output, "</li>\n");
            if (kind === kindList) put(output, block.ordered ? "</ol>\n" : "</ul>\n");
        }
    }
}

export function renderDocument(text: string, style: Style, links: Links): Document {
    let parser = new BlockParser();
    const lines = splitLines(clean(text));
    for (let i: uint32 = 0; i < count(lines); i += 1) parser.read(at(lines, i));
    parser.end();
    let output = builder();
    let writer = new Writer(style, links);
    writer.block(output, parser, 0, false, false);
    let headings = createList<Heading>();
    for (let i: uint32 = 0; i < count(writer.headings); i += 1) {
        const heading = at(writer.headings, i);
        append<Heading>(headings, new Heading(heading.level, heading.id, heading.html));
    }
    return new Document(finish(output), move(headings));
}

export function renderMarkdown(text: string): string {
    const links = new SameLinks();
    const document = renderDocument(text, new Style(false, true), links);
    return document.html;
}

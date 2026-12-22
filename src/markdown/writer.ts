import { isLetter, isWhite, skipBlank, trimEnd } from "../characters.js";
import { type Builder, builder, clean, codeAt, concat, find, finish, length, lower, put, slice, startsAt } from "../native/text.js";
import { highlight } from "../highlight/highlight.js";
import { settingsOf } from "../highlight/options.js";
import { createIndex, type Index, insert } from "../native/index.js";
import { append, at, count, createList, type List } from "../native/list.js";
import { digit, putNumber } from "../numbers.js";
import { plainText } from "../plain.js";
import { type Content, Fenced, Grid, Heading as HeadingBlock, Indented, Item, ListBlock, Markup, Meaning, Note, Nothing, Paragraph,
    Quote, Rule, Term, Terms } from "./blocks.js";
import { putAttribute, putEscaped, putLine } from "./elements.js";
import { headingId, readHeading } from "./headings.js";
import { CodePart, HeadingPart, type Hooks, LinkPart, NoHooks, QuotePart } from "./hooks.js";
import { Character, CodeSpan, Element, Emphasis, HardBreak, Image, type InlineContent, InlineParser, Link, NoteMark, SoftBreak, Strike, Strong,
    Text } from "./inlines.js";
import { splitLines } from "./lines.js";
import { NoteUses } from "./notes.js";
import { BlockParser } from "./parser.js";
import { unescape } from "./scan.js";
import { alignment, cells } from "./tables.js";

export class Style implements ImplicitlyCopyable {
    readonly site: boolean;     // add heading ids, task lists, notes and bare links, and write elements as Hugo does
    readonly html: boolean;     // keep HTML that is part of the text
    readonly typography: boolean;
    readonly colors: boolean;   // mark the parts of code
    constructor(site: boolean, html: boolean, typography: boolean, colors: boolean) {
        this.site = site;
        this.html = html;
        this.typography = typography;
        this.colors = colors;
    }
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


function putPlain(output: mut<Builder>, line: InlineParser, parent: uint32): void {
    let id = at(line.nodes, parent).first;
    while (id !== 0) {
        const content: borrow<InlineContent> = at(line.nodes, id).content;
        if (is<Text>(content)) putEscaped(output, content.text);
        else if (is<CodeSpan>(content)) putEscaped(output, content.text);
        else if (is<Character>(content)) put(output, content.html);
        else if (is<SoftBreak>(content) || is<HardBreak>(content)) put(output, "\n");
        else putPlain(output, line, id);
        id = at(line.nodes, id).next;
    }
}

// The first line of a quote such as `[!NOTE] A title`.
class Alert {
    readonly kind: string;
    readonly title: string;
    readonly end: uint32;           // where the text after the line starts
    constructor(kind: string, title: string, end: uint32) { this.kind = kind; this.title = title; this.end = end; }
}

function alertOf(text: string): Alert | null {
    const close = find(text, "]", 0);
    if (!startsAt(text, "[!", 0) || close === null || close < 3) return null;
    for (let i: uint32 = 2; i < close; i += 1) if (!isLetter(codeAt(text, i))) return null;
    const line = find(text, "\n", close) ?? length(text);
    const start = skipBlank(text, close + 1);
    const title = start >= line ? "" : slice(text, start, trimEnd(slice(text, 0, line), start));
    return new Alert(lower(slice(text, 2, close)), title, line === length(text) ? line : line + 1);
}

class Writer<Own extends Hooks> {
    private readonly style: Style;
    private hooks: mut<Own, hooks>;
    private ids: Index;
    private notes: NoteUses;
    private links: uint32;
    private images: uint32;
    private codes: uint32;
    private quotes: uint32;
    private joins: boolean;         // a list of terms goes on in the next block
    headings: List<Heading>;

    constructor(style: Style, hooks: mut<Own>) {
        this.style = style;
        this.hooks = hooks;
        this.ids = createIndex();
        this.notes = new NoteUses();
        this.links = 0;
        this.images = 0;
        this.codes = 0;
        this.quotes = 0;
        this.joins = false;
        this.headings = createList<Heading>();
    }

    private wrapped(this: mut<Writer<Own>>, output: mut<Builder>, line: InlineParser, id: uint32, tag: string): void {
        put(output, "<");
        put(output, tag);
        put(output, ">");
        this.inlines(output, line, id);
        put(output, "</");
        put(output, tag);
        put(output, ">");
    }

    private html(output: mut<Builder>, text: string): void {
        put(output, this.style.html || text === moreMark ? text : omitted);
    }

    private link(this: mut<Writer<Own>>, output: mut<Builder>, line: InlineParser, id: uint32, written: string, title: string): void {
        const position = this.links;
        this.links += 1;
        let inner = builder();
        this.inlines(inner, line, id);
        const html = finish(inner);
        const own = this.hooks.link(new LinkPart(written, title, html, unescape(plainText(html)), position));
        if (own !== null) {
            put(output, own);
            return;
        }
        put(output, "<a");
        putAttribute(output, "href", this.hooks.resolve(written));
        if (title !== "") putAttribute(output, "title", title);
        put(output, ">");
        put(output, html);
        put(output, "</a>");
    }

    private image(this: mut<Writer<Own>>, output: mut<Builder>, line: InlineParser, id: uint32, written: string, title: string): void {
        const position = this.images;
        this.images += 1;
        let inner = builder();
        putPlain(inner, line, id);
        const text = finish(inner);
        const own = this.hooks.image(new LinkPart(written, title, text, unescape(text), position));
        if (own !== null) {
            put(output, own);
            return;
        }
        put(output, "<img");
        putAttribute(output, "src", this.hooks.resolve(written));
        put(output, " alt=\"");
        put(output, text);
        put(output, "\"");
        if (title !== "") putAttribute(output, "title", title);
        put(output, this.style.site ? ">" : " />");
    }

    private noteMark(this: mut<Writer<Own>>, output: mut<Builder>, note: uint32): void {
        const before = this.notes.refer(note);
        const number = this.notes.number(note);
        put(output, "<sup id=\"fnref");
        if (before !== 0) putNumber(output, before);
        put(output, ":");
        putNumber(output, number);
        put(output, "\"><a href=\"#fn:");
        putNumber(output, number);
        put(output, "\" class=\"footnote-ref\" role=\"doc-noteref\">");
        putNumber(output, number);
        put(output, "</a></sup>");
    }

    private inlines(this: mut<Writer<Own>>, output: mut<Builder>, line: InlineParser, parent: uint32): void {
        let id = at(line.nodes, parent).first;
        while (id !== 0) {
            const content: borrow<InlineContent> = at(line.nodes, id).content;
            if (is<Text>(content)) putEscaped(output, content.text);
            else if (is<Character>(content)) put(output, content.html);
            else if (is<SoftBreak>(content)) put(output, "\n");
            else if (is<HardBreak>(content)) put(output, this.style.site ? "<br>\n" : "<br />\n");
            else if (is<Element>(content)) this.html(output, content.html);
            else if (is<CodeSpan>(content)) {
                put(output, "<code>");
                putEscaped(output, content.text);
                put(output, "</code>");
            } else if (is<Emphasis>(content)) this.wrapped(output, line, id, "em");
            else if (is<Strong>(content)) this.wrapped(output, line, id, "strong");
            else if (is<Strike>(content)) this.wrapped(output, line, id, "del");
            else if (is<Link>(content)) this.link(output, line, id, content.address, content.title);
            else if (is<Image>(content)) this.image(output, line, id, content.address, content.title);
            else if (is<NoteMark>(content)) this.noteMark(output, content.note);
            id = at(line.nodes, id).next;
        }
    }

    private text(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser, text: string): void {
        let start: uint32 = 0;
        while (isWhite(codeAt(text, start))) start += 1;
        let line = new InlineParser(slice(text, start, trimEnd(text, start)), parser.tree.references, parser.notes,
            this.style.site, this.style.typography);
        line.parse();
        this.inlines(output, line, 0);
    }

    private row(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser, row: string, marks: List<string>, tag: string): void {
        const site = this.style.site;
        const values = cells(row);
        put(output, site ? "\t\t\t<tr>\n" : "<tr>\n");
        for (let i: uint32 = 0; i < count(marks); i += 1) {
            const side = alignment(at(marks, i));
            if (site) put(output, "\t\t\t\t\t");
            put(output, "<");
            put(output, tag);
            if (side !== "" && site) putAttribute(output, "style", concat("text-align: ", side));
            else if (side !== "") putAttribute(output, "align", side);
            put(output, ">");
            if (i < count(values)) this.text(output, parser, at(values, i));
            put(output, "</");
            put(output, tag);
            put(output, ">\n");
        }
        put(output, site ? "\t\t\t</tr>\n" : "</tr>\n");
    }

    private table(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser, text: string): void {
        const site = this.style.site;
        const rows = splitLines(text);
        const marks = cells(at(rows, 1));
        put(output, site ? "<table>\n\t<thead>\n" : "<table>\n<thead>\n");
        this.row(output, parser, at(rows, 0), marks, "th");
        put(output, site ? "\t</thead>\n" : "</thead>\n");
        if (count(rows) > 2) {
            put(output, site ? "\t<tbody>\n" : "<tbody>\n");
            for (let i: uint32 = 2; i < count(rows); i += 1) this.row(output, parser, at(rows, i), marks, "td");
            put(output, site ? "\t</tbody>\n" : "</tbody>\n");
        }
        put(output, "</table>\n");
    }

    private code(this: mut<Writer<Own>>, output: mut<Builder>, info: string, text: string): void {
        const brace = this.style.site ? find(info, "{", 0) ?? length(info) : length(info);
        let end: uint32 = 0;
        while (end < brace && !isWhite(codeAt(info, end))) end += 1;
        const language = slice(info, 0, end);
        const last = trimEnd(info, brace);
        const settings = last > brace + 1 && codeAt(info, last - 1) === 125 ? slice(info, brace + 1, last - 1) : "";
        const position = this.codes;
        this.codes += 1;
        const own = this.hooks.code(new CodePart(language, settings, text, position));
        if (own !== null) {
            put(output, own);
            return;
        }
        if (this.style.colors) {
            put(output, highlight(text, language, settingsOf(settings, true)));
            put(output, "\n");
            return;
        }
        put(output, "<pre><code");
        if (language !== "") putAttribute(output, "class", concat("language-", language));
        put(output, ">");
        putEscaped(output, text);
        put(output, "</code></pre>\n");
    }

    // Two headings with one name get different ids.
    private newId(this: mut<Writer<Own>>, wanted: string): string {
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

    private plainHeading(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser, level: uint32, text: string): void {
        put(output, "<h");
        put(output, digit(level));
        put(output, ">");
        this.text(output, parser, text);
        put(output, "</h");
        put(output, digit(level));
        put(output, ">\n");
    }

    private heading(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser, level: uint32, text: string): void {
        const named = readHeading(text);
        let inner = builder();
        this.text(inner, parser, named.text);
        const html = finish(inner);
        const plain = unescape(plainText(html));
        const id = this.newId(named.name === "" ? headingId(plain) : named.name);
        append<Heading>(this.headings, new Heading(level, id, html));
        const own = this.hooks.heading(new HeadingPart(level, id, html, plain));
        if (own !== null) {
            put(output, own);
            return;
        }
        put(output, "<h");
        put(output, digit(level));
        putAttribute(output, "id", id);
        put(output, ">");
        put(output, html);
        put(output, "</h");
        put(output, digit(level));
        put(output, ">\n");
    }

    // The box of a task at the start of a list item. Returns the text after it.
    private task(output: mut<Builder>, text: string): string {
        const box = startsAt(text, "[ ] ", 0) || startsAt(text, "[x] ", 0) || startsAt(text, "[X] ", 0);
        if (!box) return text;
        put(output, codeAt(text, 1) === 32 ? "<input disabled=\"\" type=\"checkbox\"> " : "<input checked=\"\" disabled=\"\" type=\"checkbox\"> ");
        return slice(text, 4, length(text));
    }

    private children(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser, id: uint32, tight: boolean, item: boolean): void {
        const first = at(parser.tree.blocks, id).first;
        let child: uint32 = first;
        while (child !== 0) {
            this.block(output, parser, child, tight, item && child === first);
            child = at(parser.tree.blocks, child).next;
        }
    }

    private list(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser, id: uint32, list: ListBlock): void {
        put(output, list.ordered ? "<ol" : "<ul");
        if (list.ordered && list.start !== 1) {
            put(output, " start=\"");
            putNumber(output, list.start);
            put(output, "\"");
        }
        put(output, ">\n");
        this.children(output, parser, id, list.tight, false);
        put(output, list.ordered ? "</ol>\n" : "</ul>\n");
    }

    // A quote that the site writes itself.
    private ownQuote(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser, id: uint32): void {
        const position = this.quotes;
        this.quotes += 1;
        const first = at(parser.tree.blocks, id).first;
        const starts = first !== 0 && is<Paragraph>(at(parser.tree.blocks, first).content);
        const text = starts ? finish(at(parser.tree.blocks, first).text) : "";
        const alert = alertOf(text);
        let inner = builder();
        if (alert === null) this.children(inner, parser, id, false, false);
        else {
            const rest = slice(text, alert.end, length(text));
            if (trimEnd(rest, 0) !== 0) this.paragraph(inner, parser, rest);
            let child = at(parser.tree.blocks, first).next;
            while (child !== 0) {
                this.block(inner, parser, child, false, false);
                child = at(parser.tree.blocks, child).next;
            }
        }
        const html = finish(inner);
        const part = new QuotePart(alert === null ? html : slice(html, 0, trimEnd(html, 0)), alert === null ? "" : alert.kind, alert === null ? "" : alert.title, position);
        put(output, this.hooks.quote(part) ?? "");
    }

    private paragraph(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser, text: string): void {
        putLine(output);
        put(output, "<p>");
        this.text(output, parser, text);
        put(output, "</p>\n");
    }

    private block(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser, id: uint32, tight: boolean, first: boolean): void {
        const block = at(parser.tree.blocks, id);
        const content: borrow<Content> = block.content;
        if (is<Nothing>(content) || is<Note>(content)) return;
        if (is<Term>(content)) {
            put(output, "<dt>");
            this.text(output, parser, finish(block.text));
            put(output, "</dt>\n");
            return;
        }
        if (is<Paragraph>(content)) {
            const whole = finish(block.text);
            if (!tight) {
                putLine(output);
                put(output, "<p>");
            }
            const text = this.style.site && first ? this.task(output, whole) : whole;
            this.text(output, parser, text);
            if (!tight) put(output, "</p>\n");
            return;
        }
        putLine(output);
        if (is<HeadingBlock>(content)) {
            if (this.style.site) this.heading(output, parser, content.level, finish(block.text));
            else this.plainHeading(output, parser, content.level, finish(block.text));
        } else if (is<Fenced>(content)) this.code(output, content.info, finish(block.text));
        else if (is<Indented>(content)) this.code(output, "", finish(block.text));
        else if (is<Markup>(content)) {
            const text = finish(block.text);
            this.html(output, slice(text, 0, trimEnd(text, 0)));
            put(output, "\n");
        } else if (is<Rule>(content)) put(output, this.style.site ? "<hr>\n" : "<hr />\n");
        else if (is<Grid>(content)) this.table(output, parser, finish(block.text));
        else if (is<ListBlock>(content)) this.list(output, parser, id, content);
        else if (is<Item>(content)) {
            put(output, "<li>");
            this.children(output, parser, id, tight, true);
            put(output, "</li>\n");
        } else if (is<Terms>(content)) {
            // Lists of terms that follow each other are one.
            if (!this.joins) put(output, "<dl>\n");
            this.joins = false;
            this.children(output, parser, id, false, false);
            this.joins = block.next !== 0 && is<Terms>(at(parser.tree.blocks, block.next).content);
            if (!this.joins) put(output, "</dl>\n");
        } else if (is<Meaning>(content)) {
            put(output, content.tight ? "<dd>" : "<dd>\n");
            this.children(output, parser, id, content.tight, false);
            put(output, "</dd>\n");
        } else if (is<Quote>(content)) {
            if (this.hooks.writesQuotes()) this.ownQuote(output, parser, id);
            else {
                put(output, "<blockquote>\n");
                this.children(output, parser, id, false, false);
                put(output, "</blockquote>\n");
            }
        }
    }

    // The way back from a note to each of its references.
    private backLinks(output: mut<Builder>, note: uint32): void {
        for (let i: uint32 = 0; i < this.notes.references(note); i += 1) {
            put(output, "&#160;<a href=\"#fnref");
            if (i !== 0) putNumber(output, i);
            put(output, ":");
            putNumber(output, this.notes.number(note));
            put(output, "\" class=\"footnote-backref\" role=\"doc-backlink\">&#x21a9;&#xfe0e;</a>");
        }
    }

    private noteTexts(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser): void {
        if (count(this.notes.shown) === 0) return;
        putLine(output);
        put(output, "<div class=\"footnotes\" role=\"doc-endnotes\">\n<hr>\n<ol>\n");
        for (let i: uint32 = 0; i < count(this.notes.shown); i += 1) {
            const note: uint32 = at(this.notes.shown, i);
            let inner = builder();
            this.children(inner, parser, parser.notes.block(note), false, false);
            const html = finish(inner);
            put(output, "<li id=\"fn:");
            putNumber(output, this.notes.number(note));
            put(output, "\">\n");
            const paragraph = length(html) > 5 && startsAt(html, "</p>\n", length(html) - 5);
            put(output, paragraph ? slice(html, 0, length(html) - 5) : html);
            this.backLinks(output, note);
            put(output, paragraph ? "</p>\n</li>\n" : "</li>\n");
        }
        put(output, "</ol>\n</div>\n");
    }

    document(this: mut<Writer<Own>>, output: mut<Builder>, parser: BlockParser): void {
        this.children(output, parser, 0, false, false);
        this.noteTexts(output, parser);
    }
}

export function renderDocument<Own extends Hooks>(text: string, style: Style, hooks: mut<Own>): Document {
    let parser = new BlockParser(style.site);
    const lines = splitLines(clean(text));
    for (let i: uint32 = 0; i < count(lines); i += 1) parser.read(at(lines, i));
    parser.end();
    let output = builder();
    let writer = new Writer<Own>(style, hooks);
    writer.document(output, parser);
    let headings = createList<Heading>();
    for (let i: uint32 = 0; i < count(writer.headings); i += 1) append<Heading>(headings, copy(at(writer.headings, i)));
    return new Document(finish(output), move(headings));
}

export function renderMarkdown(text: string): string {
    let hooks = new NoHooks();
    const document = renderDocument<NoHooks>(text, new Style(false, true, false, false), hooks);
    return document.html;
}

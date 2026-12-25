// Writes Markdown documents as HTML.
import { isLetter, isWhite, skipBlank, skipWhite, trimEnd } from "../text/characters";
import { highlight } from "../highlight/highlight";
import { settingsOf } from "../highlight/options";
import { Output } from "../text/output";
import { plainText } from "../text/plain";
import { clean } from "../text/source";
import { type Content, Fenced, Grid, Heading as HeadingBlock, Indented, Item, ListBlock, Markup, Meaning, Note,
    Nothing, Paragraph, Quote, Rule, Term, Terms } from "./blocks";
import { putAttribute, putEscaped, putLine } from "./html/elements";
import { headingId, readHeading } from "./headings";
import { CodePart, HeadingPart, type Hooks, LinkPart, NoHooks, QuotePart } from "./hooks";
import { Character, CodeSpan, Element, Emphasis, HardBreak, Image, type InlineContent, Link, NoteMark, SoftBreak,
    Strike, Strong, Text } from "./inline";
import { InlineParser } from "./inlines";
import { splitLines } from "./lines";
import { NoteUses } from "./notes";
import { BlockParser } from "./parser";
import { unescape } from "./html/scan";
import { alignment, cells } from "./tables";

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
    constructor(level: uint32, id: string, html: string) {
        this.level = level;
        this.id = id;
        this.html = html;
    }
}

export class Document {
    readonly html: string;
    readonly headings: Heading[];
    constructor(html: string, headings: owned<Heading[]>) {
        this.html = html;
        this.headings = move(headings);
    }
}

// Marks the end of the summary in the HTML of a document.
export const moreMark: string = '<!--more-->';
const omitted: string = '<!-- raw HTML omitted -->';

function putPlain(output: mut<Output>, line: InlineParser, parent: uint32): void {
    let id = line.tree.nodes[parent].first;
    while (id !== 0) {
        const content: borrow<InlineContent> = line.tree.nodes[id].content;
        if (is<Text>(content)) putEscaped(output, content.text);
        else if (is<CodeSpan>(content)) putEscaped(output, content.text);
        else if (is<Character>(content)) output.put(content.html);
        else if (is<SoftBreak>(content) || is<HardBreak>(content)) output.put('\n');
        else putPlain(output, line, id);
        id = line.tree.nodes[id].next;
    }
}

// The first line of a quote such as `[!NOTE] A title`.
class Alert {
    readonly kind: string;
    readonly title: string;
    readonly end: Position;         // where the text after the line starts
    constructor(kind: string, title: string, end: Position) {
        this.kind = kind;
        this.title = title;
        this.end = end;
    }
}

function trimBetween(start: Position, end: Position): Position {
    let stop = end;
    while (start < stop) {
        const before = stop.previous();
        if (before === null) break;
        const code = before.code;
        if (code === null || !isWhite(code)) break;
        stop = before;
    }
    return stop;
}

function alertOf(text: string): Alert | null {
    const bodyStart = text.start.after('[!');
    const close = text.find(']');
    if (bodyStart === null || close === null || !(bodyStart < close)) return null;
    let at = bodyStart;
    while (at < close) {
        const code = at.code;
        if (code === null || !isLetter(code)) return null;
        const next = at.next();
        if (next === null) return null;
        at = next;
    }
    const line = text.find('\n', close) ?? text.end;
    const afterClose = close.next();
    if (afterClose === null) return null;
    const start = skipBlank(afterClose);
    const title = start < line ? text.slice(start, trimBetween(start, line)) : '';
    const kind = text.slice(bodyStart, close).lower();
    const end = line === text.end ? line : line.next() ?? text.end;
    return new Alert(kind, title, end);
}

function codeSettings(info: string, brace: Position): string {
    const last = trimEnd(info, brace);
    const afterBrace = brace.next();
    if (afterBrace === null || !(afterBrace < last)) return '';
    const close = last.previous();
    if (close === null) return '';
    const closeCode = close.code;
    if (closeCode === null || closeCode !== '}'.code) return '';
    return info.slice(afterBrace, close);
}

class Writer<Own extends Hooks> {
    private readonly style: Style;
    private hooks: mut<Own, hooks>;
    private ids: Set<string>;
    private notes: NoteUses;
    private links: uint32;
    private images: uint32;
    private codes: uint32;
    private quotes: uint32;
    private joins: boolean;         // a list of terms goes on in the next block
    headings: Heading[];

    constructor(style: Style, hooks: mut<Own>) {
        this.style = style;
        this.hooks = hooks;
        this.ids = new Set<string>();
        this.notes = new NoteUses();
        this.links = 0;
        this.images = 0;
        this.codes = 0;
        this.quotes = 0;
        this.joins = false;
        this.headings = [];
    }

    private wrapped(this: mut<Writer<Own>>, output: mut<Output>, line: InlineParser, id: uint32,
        tag: string): void {
        output.put('<');
        output.put(tag);
        output.put('>');
        this.inlines(output, line, id);
        output.put('</');
        output.put(tag);
        output.put('>');
    }

    private html(output: mut<Output>, text: string): void {
        output.put(this.style.html || text === moreMark ? text : omitted);
    }

    private link(this: mut<Writer<Own>>, output: mut<Output>, line: InlineParser, id: uint32, written: string,
        title: string): void {
        const position = this.links;
        this.links += 1;
        let inner = new Output();
        this.inlines(inner, line, id);
        const html = inner.finish();
        const own = this.hooks.link(new LinkPart(written, title, html, unescape(plainText(html)), position));
        if (own !== null) {
            output.put(own);
            return;
        }
        output.put('<a');
        putAttribute(output, 'href', this.hooks.resolve(written));
        if (title !== '') putAttribute(output, 'title', title);
        output.put('>');
        output.put(html);
        output.put('</a>');
    }

    private image(this: mut<Writer<Own>>, output: mut<Output>, line: InlineParser, id: uint32, written: string,
        title: string): void {
        const position = this.images;
        this.images += 1;
        let inner = new Output();
        putPlain(inner, line, id);
        const text = inner.finish();
        const own = this.hooks.image(new LinkPart(written, title, text, unescape(text), position));
        if (own !== null) {
            output.put(own);
            return;
        }
        output.put('<img');
        putAttribute(output, 'src', this.hooks.resolve(written));
        output.put(' alt="');
        output.put(text);
        output.put('"');
        if (title !== '') putAttribute(output, 'title', title);
        output.put(this.style.site ? '>' : ' />');
    }

    private noteMark(this: mut<Writer<Own>>, output: mut<Output>, note: uint32): void {
        const before = this.notes.refer(note);
        const label = `${this.notes.number(note)}`;
        output.put('<sup id="fnref');
        if (before !== 0) output.put(`${before}`);
        output.put(':');
        output.put(label);
        output.put('"><a href="#fn:');
        output.put(label);
        output.put('" class="footnote-ref" role="doc-noteref">');
        output.put(label);
        output.put('</a></sup>');
    }

    private inlines(this: mut<Writer<Own>>, output: mut<Output>, line: InlineParser,
        parent: uint32): void {
        let id = line.tree.nodes[parent].first;
        while (id !== 0) {
            const content: borrow<InlineContent> = line.tree.nodes[id].content;
            if (is<Text>(content)) putEscaped(output, content.text);
            else if (is<Character>(content)) output.put(content.html);
            else if (is<SoftBreak>(content)) output.put('\n');
            else if (is<HardBreak>(content)) output.put(this.style.site ? '<br>\n' : '<br />\n');
            else if (is<Element>(content)) this.html(output, content.html);
            else if (is<CodeSpan>(content)) {
                output.put('<code>');
                putEscaped(output, content.text);
                output.put('</code>');
            } else if (is<Emphasis>(content)) this.wrapped(output, line, id, 'em');
            else if (is<Strong>(content)) this.wrapped(output, line, id, 'strong');
            else if (is<Strike>(content)) this.wrapped(output, line, id, 'del');
            else if (is<Link>(content)) this.link(output, line, id, content.address, content.title);
            else if (is<Image>(content)) this.image(output, line, id, content.address, content.title);
            else if (is<NoteMark>(content)) this.noteMark(output, content.note);
            id = line.tree.nodes[id].next;
        }
    }

    private text(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, text: string): void {
        const start = skipWhite(text.start);
        let line = new InlineParser(text.slice(start, trimEnd(text, start)), parser.tree.references, parser.notes,
            this.style.site, this.style.typography);
        line.parse();
        this.inlines(output, line, 0);
    }

    private row(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, row: string, marks: string[],
        tag: string): void {
        const site = this.style.site;
        const values = cells(row);
        output.put(site ? '\t\t\t<tr>\n' : '<tr>\n');
        for (let i: uint32 = 0; i < marks.count; i += 1) {
            const side = alignment(marks[i]);
            if (site) output.put('\t\t\t\t\t');
            output.put('<');
            output.put(tag);
            if (side !== '' && site) putAttribute(output, 'style', 'text-align: ' + side);
            else if (side !== '') putAttribute(output, 'align', side);
            output.put('>');
            if (i < values.count) this.text(output, parser, values[i]);
            output.put('</');
            output.put(tag);
            output.put('>\n');
        }
        output.put(site ? '\t\t\t</tr>\n' : '</tr>\n');
    }

    private table(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, text: string): void {
        const site = this.style.site;
        const rows = splitLines(text);
        const marks = cells(rows[1]);
        output.put(site ? '<table>\n\t<thead>\n' : '<table>\n<thead>\n');
        this.row(output, parser, rows[0], marks, 'th');
        output.put(site ? '\t</thead>\n' : '</thead>\n');
        if (rows.count > 2) {
            output.put(site ? '\t<tbody>\n' : '<tbody>\n');
            for (let i: uint32 = 2; i < rows.count; i += 1) {
                this.row(output, parser, rows[i], marks, 'td');
            }
            output.put(site ? '\t</tbody>\n' : '</tbody>\n');
        }
        output.put('</table>\n');
    }

    private code(this: mut<Writer<Own>>, output: mut<Output>, info: string, text: string): void {
        const brace = this.style.site ? (info.find('{') ?? info.end) : info.end;
        let end = info.start;
        while (end < brace) {
            const code = end.code;
            if (code === null || isWhite(code)) break;
            const next = end.next();
            if (next === null) break;
            end = next;
        }
        const language = info.slice(info.start, end);
        const settings = codeSettings(info, brace);
        const position = this.codes;
        this.codes += 1;
        const own = this.hooks.code(new CodePart(language, settings, text, position));
        if (own !== null) {
            output.put(own);
            return;
        }
        if (this.style.colors) {
            output.put(highlight(text, language, settingsOf(settings, true)));
            output.put('\n');
            return;
        }
        output.put('<pre><code');
        if (language !== '') putAttribute(output, 'class', 'language-' + language);
        output.put('>');
        putEscaped(output, text);
        output.put('</code></pre>\n');
    }

    // Two headings with one name get different ids.
    private newId(this: mut<Writer<Own>>, wanted: string): string {
        if (this.ids.add(wanted)) return wanted;
        let next: uint32 = 1;
        while (true) {
            const id = `${wanted}-${next}`;
            if (this.ids.add(id)) return id;
            next += 1;
        }
    }

    private plainHeading(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, level: uint32,
        text: string): void {
        output.put('<h');
        output.put(`${level}`);
        output.put('>');
        this.text(output, parser, text);
        output.put('</h');
        output.put(`${level}`);
        output.put('>\n');
    }

    private heading(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, level: uint32,
        text: string): void {
        const named = readHeading(text);
        let inner = new Output();
        this.text(inner, parser, named.text);
        const html = inner.finish();
        const plain = unescape(plainText(html));
        const id = this.newId(named.name === '' ? headingId(plain) : named.name);
        this.headings.add(new Heading(level, id, html));
        const own = this.hooks.heading(new HeadingPart(level, id, html, plain));
        if (own !== null) {
            output.put(own);
            return;
        }
        output.put('<h');
        output.put(`${level}`);
        putAttribute(output, 'id', id);
        output.put('>');
        output.put(html);
        output.put('</h');
        output.put(`${level}`);
        output.put('>\n');
    }

    // The box of a task at the start of a list item. Returns the text after it.
    private task(output: mut<Output>, text: string): string {
        const unchecked = text.start.after('[ ] ');
        if (unchecked !== null) {
            output.put('<input disabled="" type="checkbox"> ');
            return text.slice(unchecked);
        }
        const checked = text.start.after('[x] ') ?? text.start.after('[X] ');
        if (checked === null) return text;
        output.put('<input checked="" disabled="" type="checkbox"> ');
        return text.slice(checked);
    }

    private children(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, id: uint32,
        tight: boolean, item: boolean): void {
        const first = parser.tree.blocks[id].first;
        let child = first;
        while (child !== 0) {
            this.block(output, parser, child, tight, item && child === first);
            child = parser.tree.blocks[child].next;
        }
    }

    private list(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, id: uint32,
        list: ListBlock): void {
        output.put(list.ordered ? '<ol' : '<ul');
        if (list.ordered && list.start !== 1) {
            output.put(' start="');
            output.put(`${list.start}`);
            output.put('"');
        }
        output.put('>\n');
        this.children(output, parser, id, list.tight, false);
        output.put(list.ordered ? '</ol>\n' : '</ul>\n');
    }

    // A quote that the site writes itself.
    private ownQuote(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, id: uint32): void {
        const position = this.quotes;
        this.quotes += 1;
        const first = parser.tree.blocks[id].first;
        const starts = first !== 0 && is<Paragraph>(parser.tree.blocks[first].content);
        const text = starts ? parser.tree.blocks[first].text.finish() : '';
        const alert = alertOf(text);
        let inner = new Output();
        if (alert === null) {
            this.children(inner, parser, id, false, false);
        } else {
            const rest = text.slice(alert.end);
            if (trimEnd(rest, rest.start) !== rest.start) this.paragraph(inner, parser, rest);
            let child = parser.tree.blocks[first].next;
            while (child !== 0) {
                this.block(inner, parser, child, false, false);
                child = parser.tree.blocks[child].next;
            }
        }
        const html = inner.finish();
        const body = alert === null ? html : html.slice(html.start, trimEnd(html, html.start));
        const part = new QuotePart(body, alert === null ? '' : alert.kind,
            alert === null ? '' : alert.title, position);
        output.put(this.hooks.quote(part) ?? '');
    }

    private paragraph(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, text: string): void {
        putLine(output);
        output.put('<p>');
        this.text(output, parser, text);
        output.put('</p>\n');
    }

    private block(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, id: uint32, tight: boolean,
        first: boolean): void {
        const content: borrow<Content> = parser.tree.blocks[id].content;
        if (is<Nothing>(content) || is<Note>(content)) return;
        if (is<Term>(content)) {
            output.put('<dt>');
            this.text(output, parser, parser.tree.blocks[id].text.finish());
            output.put('</dt>\n');
            return;
        }
        if (is<Paragraph>(content)) {
            const whole = parser.tree.blocks[id].text.finish();
            if (!tight) {
                putLine(output);
                output.put('<p>');
            }
            const text = this.style.site && first ? this.task(output, whole) : whole;
            this.text(output, parser, text);
            if (!tight) output.put('</p>\n');
            return;
        }
        putLine(output);
        this.otherBlock(output, parser, id, tight, content);
    }

    private otherBlock(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, id: uint32,
        tight: boolean, content: Content): void {
        if (is<HeadingBlock>(content)) {
            this.headingBlock(output, parser, id, content);
        } else if (is<Fenced>(content)) {
            this.code(output, content.info, parser.tree.blocks[id].text.finish());
        } else if (is<Indented>(content)) {
            this.code(output, '', parser.tree.blocks[id].text.finish());
        } else if (is<Markup>(content)) {
            const text = parser.tree.blocks[id].text.finish();
            this.html(output, text.slice(text.start, trimEnd(text, text.start)));
            output.put('\n');
        } else if (is<Rule>(content)) {
            output.put(this.style.site ? '<hr>\n' : '<hr />\n');
        } else if (is<Grid>(content)) {
            this.table(output, parser, parser.tree.blocks[id].text.finish());
        } else if (is<ListBlock>(content)) {
            this.list(output, parser, id, content);
        } else if (is<Item>(content)) {
            output.put('<li>');
            this.children(output, parser, id, tight, true);
            output.put('</li>\n');
        } else if (is<Terms>(content)) {
            this.terms(output, parser, id);
        } else if (is<Meaning>(content)) {
            this.meaning(output, parser, id, content);
        } else if (is<Quote>(content)) {
            this.quoteBlock(output, parser, id);
        }
    }

    private headingBlock(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, id: uint32,
        content: HeadingBlock): void {
        const text = parser.tree.blocks[id].text.finish();
        if (this.style.site) this.heading(output, parser, content.level, text);
        else this.plainHeading(output, parser, content.level, text);
    }

    // Lists of terms that follow each other are one.
    private terms(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, id: uint32): void {
        if (!this.joins) output.put('<dl>\n');
        this.joins = false;
        this.children(output, parser, id, false, false);
        const next = parser.tree.blocks[id].next;
        this.joins = next !== 0 && is<Terms>(parser.tree.blocks[next].content);
        if (!this.joins) output.put('</dl>\n');
    }

    private meaning(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, id: uint32,
        content: Meaning): void {
        output.put(content.tight ? '<dd>' : '<dd>\n');
        this.children(output, parser, id, content.tight, false);
        output.put('</dd>\n');
    }

    private quoteBlock(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser, id: uint32): void {
        if (this.hooks.writesQuotes()) {
            this.ownQuote(output, parser, id);
            return;
        }
        output.put('<blockquote>\n');
        this.children(output, parser, id, false, false);
        output.put('</blockquote>\n');
    }

    // The way back from a note to each of its references.
    private backLinks(output: mut<Output>, note: uint32): void {
        const number = `${this.notes.number(note)}`;
        for (let i: uint32 = 0; i < this.notes.references(note); i += 1) {
            output.put('&#160;<a href="#fnref');
            if (i !== 0) output.put(`${i}`);
            output.put(':');
            output.put(number);
            output.put('" class="footnote-backref" role="doc-backlink">&#x21a9;&#xfe0e;</a>');
        }
    }

    private noteTexts(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser): void {
        if (this.notes.shown.count === 0) return;
        putLine(output);
        output.put('<div class="footnotes" role="doc-endnotes">\n<hr>\n<ol>\n');
        for (let i: uint32 = 0; i < this.notes.shown.count; i += 1) {
            const note = this.notes.shown[i];
            let inner = new Output();
            this.children(inner, parser, parser.notes.block(note), false, false);
            const html = inner.finish();
            output.put('<li id="fn:');
            output.put(`${this.notes.number(note)}`);
            output.put('">\n');
            const suffix = '</p>\n';
            const suffixAt = html.findLast(suffix);
            let body = html;
            let paragraph: boolean = false;
            if (suffixAt !== null && html.endsWith(suffix) && html.characterCount > suffix.characterCount) {
                body = html.slice(html.start, suffixAt);
                paragraph = true;
            }
            output.put(body);
            this.backLinks(output, note);
            output.put(paragraph ? '</p>\n</li>\n' : '</li>\n');
        }
        output.put('</ol>\n</div>\n');
    }

    document(this: mut<Writer<Own>>, output: mut<Output>, parser: BlockParser): void {
        this.children(output, parser, 0, false, false);
        this.noteTexts(output, parser);
    }
}

export function renderDocument<Own extends Hooks>(text: string, style: Style, hooks: mut<Own>): Document {
    let parser = new BlockParser(style.site);
    const lines = splitLines(clean(text));
    for (let i: uint32 = 0; i < lines.count; i += 1) parser.read(lines[i]);
    parser.end();
    let output = new Output();
    let writer = new Writer<Own>(style, hooks);
    writer.document(output, parser);
    let headings: Heading[] = [];
    for (let i: uint32 = 0; i < writer.headings.count; i += 1) {
        headings.add(copy(writer.headings[i]));
    }
    return new Document(output.finish(), move(headings));
}

export function renderMarkdown(text: string): string {
    let hooks = new NoHooks();
    const document = renderDocument<NoHooks>(text, new Style(false, true, false, false), hooks);
    return document.html;
}

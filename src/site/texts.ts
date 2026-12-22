import { Shared } from "tsonic/resources";
import { type CodePart, type HeadingPart, type Hooks, type LinkPart, type QuotePart } from "../markdown/hooks.js";
import { type Document, type Heading, moreMark, renderDocument, Style } from "../markdown/writer.js";
import { append, at, count, createList, type List } from "../native/list.js";
import { type Builder, builder, concat, find, finish, length, put, slice } from "../native/text.js";
import { countWords, firstParagraphs, plainText, trimmed, withoutLinks } from "../plain.js";
import type { Library } from "./library.js";
import { PageLinks } from "./links.js";

// What the text of one page became.
export class Rendered {
    readonly html: string;
    readonly summary: string;
    readonly plain: string;
    readonly contents: string;      // the table of contents
    readonly words: uint32;
    readonly shortened: boolean;    // the summary is not the whole text

    constructor(html: string, summary: string, contents: string, shortened: boolean) {
        this.html = html;
        this.summary = summary;
        this.plain = plainText(html);
        this.contents = contents;
        this.words = countWords(this.plain);
        this.shortened = shortened;
    }
}

function putSpace(output: mut<Builder>, depth: uint32): void {
    put(output, "\n");
    for (let i: uint32 = 0; i < depth; i += 1) put(output, "  ");
}

// Writes the headings from a position on that are at least as deep as a level.
// Returns the position after them.
function putHeadings(output: mut<Builder>, headings: List<Heading>, start: uint32, level: uint32, depth: uint32): uint32 {
    let i = start;
    putSpace(output, depth);
    put(output, "<ul>");
    while (i < count(headings) && at(headings, i).level >= level) {
        const heading = at(headings, i);
        putSpace(output, depth + 1);
        put(output, "<li>");
        if (heading.level === level) {
            put(output, "<a href=\"#");
            put(output, heading.id);
            put(output, "\">");
            put(output, withoutLinks(heading.html));
            put(output, "</a>");
            i += 1;
        }
        if (i < count(headings) && at(headings, i).level > level) {
            const next = putHeadings(output, headings, i, level + 1, depth + 2);
            i = next;
            putSpace(output, depth + 1);
        }
        put(output, "</li>");
    }
    putSpace(output, depth);
    put(output, "</ul>");
    return i;
}

function contentsOf(document: Document): string {
    let shown = createList<Heading>();
    for (let i: uint32 = 0; i < count(document.headings); i += 1) {
        const heading = at(document.headings, i);
        if (heading.level === 2 || heading.level === 3) append<Heading>(shown, copy(heading));
    }
    let output = builder();
    put(output, "<nav id=\"TableOfContents\">");
    if (count(shown) !== 0) {
        putHeadings(output, shown, 0, 2, 1);
        put(output, "\n");
    }
    put(output, "</nav>");
    return finish(output);
}

const summaryWords: uint32 = 70;

function renderedFrom(document: Document): Rendered {
    const more = find(document.html, moreMark, 0);
    const contents = contentsOf(document);
    if (more === null) {
        const summary = firstParagraphs(document.html, summaryWords);
        return new Rendered(document.html, summary, contents, length(summary) < length(trimmed(document.html)));
    }
    const before = slice(document.html, 0, more);
    const after = slice(document.html, more + length(moreMark) + 1, length(document.html));
    return new Rendered(concat(before, after), trimmed(before), contents, trimmed(after) !== "");
}

// The texts of all pages, by the position of the page.
export class Texts {
    readonly pages: List<Rendered>;
    constructor(pages: owned<List<Rendered>>) { this.pages = move(pages); }
}

// What the site does with the parts of its documents.
class PageHooks implements Hooks {
    private readonly links: borrow<PageLinks, links>;
    constructor(links: PageLinks) { this.links = links; }
    resolve(address: string): string { return this.links.resolve(address); }
    link(part: LinkPart): string | null { return null; }
    image(part: LinkPart): string | null { return null; }
    heading(part: HeadingPart): string | null { return null; }
    code(part: CodePart): string | null { return null; }
    writesQuotes(): boolean { return false; }
    quote(part: QuotePart): string | null { return null; }
}

export function renderTexts(library: Library): Shared<Texts> {
    const style = new Style(true, library.documents || library.config.flag("markup.goldmark.renderer.unsafe", false),
        library.config.flag("markup.goldmark.extensions.typographer", true));
    let pages = createList<Rendered>();
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        const page = library.page(id);
        const links = new PageLinks(library, page);
        const hooks = new PageHooks(links);
        append<Rendered>(pages, renderedFrom(renderDocument(page.body.text, style, hooks)));
    }
    return new Shared<Texts>(new Texts(move(pages)));
}

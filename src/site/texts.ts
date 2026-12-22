import { trimEnd } from "../characters.js";
import { Document, Heading, moreMark, renderDocument } from "../markdown/writer.js";
import { append, at, count, createList, type List } from "../native/list.js";
import { type Builder, builder, concat, find, finish, length, put, slice } from "../native/text.js";
import { firstParagraphs, trimmed, withoutLinks } from "../plain.js";
import type { Source } from "../source.js";
import type { State } from "../state.js";
import type { Templates } from "../template/templates.js";
import type { Library } from "./library.js";
import { Rendered } from "./rendered.js";
import { PageHooks } from "./hooks.js";
import { PageLinks } from "./links.js";
import { expandShortcodes } from "./shortcodes.js";
import type { Book } from "./views.js";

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
    return new Rendered(concat(before, slice(after, 0, trimEnd(after, 0))), trimmed(before), contents, trimmed(after) !== "");
}

// Renders a text that belongs to a page.
export function renderText(templates: Templates, book: Book, id: uint32, source: Source, state: mut<State>): Document {
    const library: borrow<Library> = book.library.value;
    const links = new PageLinks(library, library.page(id));
    if (library.documents) {
        let hooks = new PageHooks(templates, links, book, id, state);
        return renderDocument<PageHooks>(source.text, templates.style, hooks);
    }
    const expanded = expandShortcodes(templates, book, id, source, state);
    let hooks = new PageHooks(templates, links, book, id, state);
    const document = renderDocument<PageHooks>(expanded.text, templates.style, hooks);
    let headings = createList<Heading>();
    for (let i: uint32 = 0; i < count(document.headings); i += 1) {
        const heading = at(document.headings, i);
        append<Heading>(headings, new Heading(heading.level, heading.id, expanded.fill(heading.html)));
    }
    return new Document(expanded.fill(document.html), move(headings));
}

export function renderTexts(templates: Templates, book: Book, state: mut<State>): void {
    for (let id: uint32 = 0; id < book.library.value.size(); id += 1) {
        const text = renderedFrom(renderText(templates, book, id, book.page(id).body, state));
        append<Rendered>(state.texts, move(text));
    }
}

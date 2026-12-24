// Renders page texts, their summaries and tables of contents.
import { trimEnd } from "../characters";
import { Document, Heading, moreMark, renderDocument } from "../markdown/writer";
import { firstParagraphs, trimmed, withoutLinks } from "../plain";
import type { Source } from "../source";
import type { State } from "../state";
import type { Templates } from "../template/templates";
import type { Library } from "./library";
import { Rendered } from "./rendered";
import { PageHooks } from "./hooks";
import { PageLinks } from "./links";
import { expandShortcodes } from "./shortcodes";
import type { Book } from "./views";

function putSpace(output: mut<string[]>, depth: uint32): void {
    output.add("\n");
    for (let i: uint32 = 0; i < depth; i += 1) output.add("  ");
}

// Writes the headings from a position on that are at least as deep as a level.
// Returns the position after them.
function putHeadings(output: mut<string[]>, headings: Heading[], start: uint32, level: uint32,
    depth: uint32): uint32 {
    let i = start;
    putSpace(output, depth);
    output.add("<ul>");
    while (i < headings.count && headings[i].level >= level) {
        const heading: borrow<Heading> = headings[i];
        putSpace(output, depth + 1);
        output.add("<li>");
        if (heading.level === level) {
            output.add("<a href=\"#");
            output.add(heading.id);
            output.add("\">");
            output.add(withoutLinks(heading.html));
            output.add("</a>");
            i += 1;
        }
        if (i < headings.count && headings[i].level > level) {
            const next = putHeadings(output, headings, i, level + 1, depth + 2);
            i = next;
            putSpace(output, depth + 1);
        }
        output.add("</li>");
    }
    putSpace(output, depth);
    output.add("</ul>");
    return i;
}

function contentsOf(document: Document): string {
    let shown: Heading[] = [];
    for (let i: uint32 = 0; i < document.headings.count; i += 1) {
        const heading: borrow<Heading> = document.headings[i];
        if (heading.level === 2 || heading.level === 3) shown.add(copy(heading));
    }
    let parts: string[] = [];
    parts.add("<nav id=\"TableOfContents\">");
    if (shown.count !== 0) {
        putHeadings(parts, shown, 0, 2, 1);
        parts.add("\n");
    }
    parts.add("</nav>");
    return parts.join("");
}

const summaryWords: uint32 = 70;

function renderedFrom(document: Document): Rendered {
    const more = document.html.find(moreMark);
    const contents = contentsOf(document);
    if (more === null) {
        const summary = firstParagraphs(document.html, summaryWords);
        return new Rendered(document.html, summary, contents,
            summary.characterCount < trimmed(document.html).characterCount);
    }
    const before = document.html.slice(document.html.start, more);
    const markEnd = more.after(moreMark);
    const afterStart = markEnd === null ? null : markEnd.next();
    const after = afterStart === null ? "" : document.html.slice(afterStart);
    const afterEnd = trimEnd(after, after.start);
    const afterKept = after.slice(after.start, afterEnd);
    return new Rendered(before + afterKept, trimmed(before), contents, trimmed(after) !== "");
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
    let headings: Heading[] = [];
    for (let i: uint32 = 0; i < document.headings.count; i += 1) {
        const heading: borrow<Heading> = document.headings[i];
        headings.add(new Heading(heading.level, heading.id, expanded.fill(heading.html)));
    }
    return new Document(expanded.fill(document.html), move(headings));
}

export function renderTexts(templates: Templates, book: Book, state: mut<State>): void {
    for (let id: uint32 = 0; id < book.library.value.size(); id += 1) {
        const text = renderedFrom(renderText(templates, book, id, book.page(id).body, state));
        state.texts.add(move(text));
    }
}

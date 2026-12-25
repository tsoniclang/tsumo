// The kinds of Markdown blocks and the links between them.
import { Output } from "../text/output";
import { Marker } from "./starts";

// The text of a block and its place in the tree are in Block.
export class Whole {}
export class Quote {}
export class ListBlock {
    readonly mark: uint32;          // the character of its marks
    readonly ordered: boolean;
    readonly start: uint32;
    tight: boolean;                 // no blank line between its items

    constructor(marker: Marker) {
        this.mark = marker.code;
        this.ordered = marker.ordered;
        this.start = marker.start;
        this.tight = true;
    }
}
export class Item {
    readonly width: uint32;         // the columns that the lines of the item leave free
    constructor(width: uint32) { this.width = width; }
}
export class Note {
    readonly label: string;
    constructor(label: string) { this.label = label; }
}
// A list of terms and what they mean, as in `Term` and then `: Meaning`.
export class Terms {}
export class Term {}
export class Meaning {
    readonly width: uint32;
    readonly tight: boolean;
    constructor(width: uint32, tight: boolean) { this.width = width; this.tight = tight; }
}
export class Paragraph {}
export class Heading {
    readonly level: uint32;
    constructor(level: uint32) { this.level = level; }
}
export class Fenced {
    readonly mark: uint32;
    readonly size: uint32;
    readonly indent: uint32;
    info: string;

    constructor(mark: uint32, size: uint32, indent: uint32) {
        this.mark = mark;
        this.size = size;
        this.indent = indent;
        this.info = "";
    }
}
export class Indented {}
export class Markup {
    readonly form: uint32;          // the number of its start condition in CommonMark
    constructor(form: uint32) { this.form = form; }
}
export class Rule {}
export class Grid {}
export class Nothing {}
export type Content = Whole | Quote | ListBlock | Item | Note | Terms | Term | Meaning | Paragraph
    | Heading | Fenced | Indented | Markup | Rule | Grid | Nothing;

// Blocks refer to each other by position. Zero is the document, which is
// never a child, so a zero link means that there is no such block.
export class Block {
    content: Content;
    parent: uint32;
    first: uint32;
    last: uint32;
    next: uint32;
    open: boolean;
    endsBlank: boolean;
    text: Output;
    readonly line: uint32;

    constructor(content: owned<Content>, parent: uint32, line: uint32) {
        this.content = move(content);
        this.parent = parent;
        this.first = 0;
        this.last = 0;
        this.next = 0;
        this.open = true;
        this.endsBlank = false;
        this.text = new Output();
        this.line = line;
    }
}

export function holdsBlocks(content: Content): boolean {
    return is<Whole>(content) || is<Quote>(content) || is<Item>(content) || is<Note>(content) || is<Meaning>(content);
}

export function holdsLines(content: Content): boolean {
    return is<Fenced>(content) || is<Indented>(content) || is<Markup>(content);
}

// What a line of text consists of: a tree in one list, in which each node knows its neighbours by their positions.

export class Root {}
export class Text {
    readonly text: string;
    constructor(text: string) { this.text = text; }
}
export class Character {
    readonly html: string;          // written as it is
    constructor(html: string) { this.html = html; }
}
export class SoftBreak {}
export class HardBreak {}
export class CodeSpan {
    readonly text: string;
    constructor(text: string) { this.text = text; }
}
export class Element {
    readonly html: string;
    constructor(html: string) { this.html = html; }
}
export class Emphasis {}
export class Strong {}
export class Strike {}
export class Link {
    readonly address: string;
    readonly title: string;
    constructor(address: string, title: string) { this.address = address; this.title = title; }
}
export class Image {
    readonly address: string;
    readonly title: string;
    constructor(address: string, title: string) { this.address = address; this.title = title; }
}
export class NoteMark {
    readonly note: uint32;
    constructor(note: uint32) { this.note = note; }
}
export type InlineContent = Root | Text | Character | SoftBreak | HardBreak | CodeSpan | Element
    | Emphasis | Strong | Strike | Link | Image | NoteMark;

export class Inline {
    content: InlineContent;
    parent: uint32;
    first: uint32;
    last: uint32;
    next: uint32;
    previous: uint32;

    constructor(content: owned<InlineContent>) {
        this.content = move(content);
        this.parent = 0;
        this.first = 0;
        this.last = 0;
        this.next = 0;
        this.previous = 0;
    }
}

export function textOf(content: InlineContent): string | null {
    if (!is<Text>(content)) return null;
    return content.text;
}

export class Inlines {
    nodes: Inline[];

    constructor() { this.nodes = [new Inline(new Root())]; }

    create(this: mut<Inlines>, content: owned<InlineContent>): uint32 {
        const id = this.nodes.count;
        this.nodes.add(new Inline(move(content)));
        return id;
    }

    attach(this: mut<Inlines>, parent: uint32, id: uint32): void {
        const last = this.nodes[parent].last;
        this.nodes[id].parent = parent;
        this.nodes[id].previous = last;
        this.nodes[id].next = 0;
        if (last === 0) this.nodes[parent].first = id;
        else this.nodes[last].next = id;
        this.nodes[parent].last = id;
    }

    detach(this: mut<Inlines>, id: uint32): void {
        const parent = this.nodes[id].parent;
        const previous = this.nodes[id].previous;
        const next = this.nodes[id].next;
        if (previous !== 0) this.nodes[previous].next = next;
        if (next !== 0) this.nodes[next].previous = previous;
        if (previous === 0) this.nodes[parent].first = next;
        if (next === 0) this.nodes[parent].last = previous;
    }

    // Puts everything between two siblings, or up to the end, into wrapper
    // and places wrapper after the first one.
    wrap(this: mut<Inlines>, from: uint32, to: uint32, wrapper: uint32): void {
        let current = this.nodes[from].next;
        while (current !== 0 && current !== to) {
            const following = this.nodes[current].next;
            this.detach(current);
            this.attach(wrapper, current);
            current = following;
        }
        const parent = this.nodes[from].parent;
        const next = this.nodes[from].next;
        this.nodes[wrapper].parent = parent;
        this.nodes[wrapper].previous = from;
        this.nodes[wrapper].next = next;
        this.nodes[from].next = wrapper;
        if (next !== 0) {
            this.nodes[next].previous = wrapper;
        } else {
            this.nodes[parent].last = wrapper;
        }
    }

    write(this: mut<Inlines>, content: owned<InlineContent>): uint32 {
        const id = this.create(move(content));
        this.attach(0, id);
        return id;
    }

    trimLast(this: mut<Inlines>): uint32 {
        const id = this.nodes[0].last;
        if (id === 0) return 0;
        const text = textOf(this.nodes[id].content);
        if (text === null) return 0;
        let end = text.end;
        let spaces: uint32 = 0;
        while (text.start < end) {
            const before = end.previous();
            if (before === null) break;
            if ((before.code ?? 0) !== ' '.code) break;
            end = before;
            spaces += 1;
        }
        this.nodes[id].content = new Text(text.slice(text.start, end));
        return spaces;
    }
}

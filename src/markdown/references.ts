import { isWhite, skipWhite } from "../characters.js";
import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { append, at, count, createList, type List } from "../native/list.js";
import { codeAt, foldLabel, slice } from "../native/text.js";
import { destination, lineEnd, scanDestination, scanLabel, scanTitle, unescape } from "./scan.js";

export class Target {
    url: string;
    title: string;
    constructor(url: string, title: string) { this.url = url; this.title = title; }
}

export class References {
    private index: Index;
    private targets: List<Target>;

    constructor() {
        this.index = createIndex();
        this.targets = createList<Target>();
    }

    find(label: string): uint32 | null { return lookup(this.index, foldLabel(label)); }
    at(position: uint32): Target { return new Target(at(this.targets, position).url, at(this.targets, position).title); }

    private add(this: mut<References>, label: string, url: string, title: string): void {
        if (insert(this.index, foldLabel(label), count(this.targets))) append<Target>(this.targets, new Target(url, title));
    }

    // Reads one definition at start and returns the start of the line after it.
    define(this: mut<References>, text: string, start: uint32): uint32 | null {
        const label = scanLabel(text, start);
        if (label === null) return null;
        if (codeAt(text, label) !== 58) return null;
        const from = skipWhite(text, label + 1);
        const to = scanDestination(text, from);
        if (to === null) return null;
        if (to === from) return null;
        const name = slice(text, start + 1, label - 1);
        const url = destination(text, from, to);
        const next = skipWhite(text, to);
        if (isWhite(codeAt(text, to))) {
            const title = scanTitle(text, next);
            if (title !== null) {
                const end = lineEnd(text, title);
                if (end !== null) {
                    this.add(name, url, unescape(slice(text, next + 1, title - 1)));
                    return end;
                }
            }
        }
        const end = lineEnd(text, to);
        if (end === null) return null;
        this.add(name, url, "");
        return end;
    }
}

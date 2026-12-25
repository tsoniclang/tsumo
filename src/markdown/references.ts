// Reference definitions and their folded labels.
import { isWhite, skipWhite } from "../text/characters";
import { destination, lineEnd, scanDestination, scanLabel, scanTitle, unescape } from "./html/scan";

const labelSpacePattern = /[ \t\r\n]+/;

export class Target {
    url: string;
    title: string;
    constructor(url: string, title: string) { this.url = url; this.title = title; }
}

export function foldLabel(text: string): string {
    return text.trim().replaceAll(labelSpacePattern, " ").lower().upper();
}

export class References {
    private targets: Map<string, Target>;

    constructor() {
        this.targets = new Map<string, Target>();
    }

    find(label: string): Target | null {
        const key = foldLabel(label);
        if (!this.targets.has(key)) return null;
        const target: borrow<Target> = this.targets[key];
        return new Target(target.url, target.title);
    }

    private add(this: mut<References>, label: string, url: string, title: string): void {
        const key = foldLabel(label);
        if (this.targets.has(key)) return;
        this.targets.set(key, new Target(url, title));
    }

    // Reads one definition at start and returns the start of the line after it.
    define(this: mut<References>, text: string, start: Position): Position | null {
        const label = scanLabel(start);
        if (label === null) return null;
        const labelCode = label.code;
        if (labelCode === null) return null;
        if (labelCode !== ":".code) return null;
        const afterLabel = label.next() ?? text.end;
        const from = skipWhite(afterLabel);
        const to = scanDestination(from);
        if (to === null) return null;
        if (to === from) return null;
        const nameStart = start.next() ?? text.end;
        const nameEnd = label.previous();
        if (nameEnd === null) return null;
        const name = text.slice(nameStart, nameEnd);
        const url = destination(text, from, to);
        const next = skipWhite(to);
        const endCode = to.code;
        if (endCode !== null && isWhite(endCode)) {
            const title = scanTitle(next);
            if (title !== null) {
                const end = lineEnd(title);
                if (end !== null) {
                    const titleStart = next.next() ?? text.end;
                    const titleEnd = title.previous();
                    if (titleEnd !== null) {
                        this.add(name, url, unescape(text.slice(titleStart, titleEnd)));
                        return end;
                    }
                }
            }
        }
        const end = lineEnd(to);
        if (end === null) return null;
        this.add(name, url, "");
        return end;
    }
}

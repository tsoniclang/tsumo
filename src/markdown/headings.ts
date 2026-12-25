// Heading ids and explicit heading names.

import { isDigit, isLetter, isPunctuation, isSpace, isWhite, trimEnd } from "../text/characters";

// The name of a heading in an address: its letters and digits in lower case,
// with a hyphen for every space.
export function headingId(text: string): string {
    let parts: string[] = [];
    let at = text.start;
    while (at < text.end) {
        const code = at.code;
        if (code === null) break;
        const next = at.next();
        if (next === null) break;
        if (isWhite(code) || isSpace(code)) {
            parts.add("-");
        } else if (isLetter(code) || isDigit(code) || code === "-".code || code === "_".code
            || (code > 127 && !isPunctuation(code))) {
            parts.add(text.slice(at, next));
        }
        at = next;
    }
    const id = parts.join("").lower();
    return id === "" ? "heading" : id;
}

// The text without a trailing `{#name}`, and that name.
export class NamedHeading {
    readonly text: string;
    readonly name: string;
    constructor(text: string, name: string) {
        this.text = text;
        this.name = name;
    }
}

export function readHeading(text: string): NamedHeading {
    const end = trimEnd(text, text.start);
    const close = end.previous();
    if (close !== null) {
        const closeCode = close.code;
        if (closeCode !== null && closeCode === "}".code) {
            let start = close;
            while (start > text.start) {
                const code = start.code;
                if (code === null || code === "{".code) break;
                const before = start.previous();
                if (before === null) break;
                start = before;
            }
            const bodyStart = start.after("{#");
            if (bodyStart !== null && start !== text.start) {
                const name = text.slice(bodyStart, close);
                if (name.find(" ") === null) return new NamedHeading(text.slice(text.start, start), name);
            }
        }
    }
    return new NamedHeading(text, "");
}

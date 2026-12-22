import { isDigit, isLetter, isWhite, trimEnd } from "../characters.js";
import { builder, codeAt, find, finish, isPunctuation, isUnicodeSpace, length, lower, put, slice, startsAt } from "../native/text.js";

// The name of a heading in an address: its letters and digits in lower case,
// with a hyphen for every space.
export function headingId(text: string): string {
    let output = builder();
    for (let i: uint32 = 0; i < length(text); i += 1) {
        const code = codeAt(text, i);
        if (isWhite(code) || isUnicodeSpace(text, i, false)) put(output, "-");
        else if (isLetter(code) || isDigit(code) || code === 45 || code === 95) put(output, slice(text, i, i + 1));
        else if (code > 127 && (code < 0xd800 || code > 0xdfff) && !isPunctuation(text, i, false)) put(output, slice(text, i, i + 1));
    }
    const id = lower(finish(output));
    return id === "" ? "heading" : id;
}

// The text without `{#name}` at its end, and that name.
export class NamedHeading {
    readonly text: string;
    readonly name: string;
    constructor(text: string, name: string) { this.text = text; this.name = name; }
}

export function readHeading(text: string): NamedHeading {
    const end = trimEnd(text, 0);
    if (end > 3 && codeAt(text, end - 1) === 125) {
        let start = end - 1;
        while (start > 0 && codeAt(text, start) !== 123) start -= 1;
        if (startsAt(text, "{#", start) && start !== 0) {
            const name = slice(text, start + 2, end - 1);
            if (find(name, " ", 0) === null) return new NamedHeading(slice(text, 0, start), name);
        }
    }
    return new NamedHeading(text, "");
}

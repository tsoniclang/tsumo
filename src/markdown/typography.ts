import { isDigit, isLetter } from "../characters.js";
import { codeAt, isPunctuation, isUnicodeSpace, length, slice, startsAt } from "../native/text.js";

// A typographic character and the length of the text it stands for.
export class Typeset {
    readonly html: string;
    readonly length: uint32;
    constructor(html: string, length: uint32) { this.html = html; this.length = length; }
}

const apostrophe: string = "&rsquo;";

export function isTypographic(code: uint32): boolean {
    return code === 39 || code === 34 || code === 45 || code === 46 || code === 60 || code === 62;
}

function isWord(code: uint32): boolean { return isLetter(code) || isDigit(code) || code > 127; }

// Whether a mark, or the end of the word, stands at a position.
function wordEnds(text: string, position: uint32): boolean {
    return position >= length(text) || isUnicodeSpace(text, position, false) || isPunctuation(text, position, false);
}

// Replaces quotes, dashes and dots in the way of Hugo.
export class Quotes {
    private single: uint32;     // quotes that are open
    private double: uint32;

    constructor() {
        this.single = 0;
        this.double = 0;
    }

    private dashes(text: string, at: uint32): Typeset | null {
        if (startsAt(text, "---", at)) return new Typeset("&mdash;", 3);
        if (startsAt(text, "--", at)) return new Typeset("&ndash;", 2);
        if (startsAt(text, "...", at)) return new Typeset("&hellip;", 3);
        if (startsAt(text, "<<", at)) return new Typeset("&laquo;", 2);
        if (startsAt(text, ">>", at)) return new Typeset("&raquo;", 2);
        return null;
    }

    private opening(text: string, at: uint32): string {
        const next = slice(text, at + 1, at + 2 > length(text) ? length(text) : at + 2);
        const pair = slice(text, at + 1, at + 3 > length(text) ? length(text) : at + 3);
        if ((next === "s" || next === "m" || next === "t" || next === "d") && wordEnds(text, at + 2)) return apostrophe;
        if ((pair === "ve" || pair === "ll" || pair === "re") && wordEnds(text, at + 3)) return apostrophe;
        return "&lsquo;";
    }

    private isApostrophe(text: string, at: uint32, opens: boolean): boolean {
        if (opens && isDigit(codeAt(text, at + 1)) && isDigit(codeAt(text, at + 2)) && codeAt(text, at + 3) === 115
            && wordEnds(text, at + 4)) return true;
        const spaced = at === 0 || isUnicodeSpace(text, at, true) || isPunctuation(text, at, true);
        if (startsAt(text, "'n'", at) && isUnicodeSpace(text, at, true) && wordEnds(text, at + 3)) return true;
        if (codeAt(text, at - 1) === 110 && startsAt(text, "'n'", at - 2)) return true;
        if (spaced && (startsAt(text, "'twas", at) || startsAt(text, "'em", at) || startsAt(text, "'net", at))) return true;
        return at !== 0 && isWord(codeAt(text, at - 1)) && !spaced && at + 1 < length(text)
            && !isDigit(codeAt(text, at + 1)) && isWord(codeAt(text, at + 1)) && !wordEnds(text, at + 1);
    }

    private quote(this: mut<Quotes>, text: string, at: uint32, opens: boolean, closes: boolean): string | null {
        const single = codeAt(text, at) === 39;
        if (single && this.isApostrophe(text, at, opens && !closes)) return apostrophe;
        if (opens && !closes) {
            const html = single ? this.opening(text, at) : "&ldquo;";
            if (html === "&lsquo;") this.single += 1;
            if (!single) this.double += 1;
            return html;
        }
        const mark = at + 1 < length(text) && isPunctuation(text, at + 1, false);
        if (single && mark && at + 2 < length(text) && !isDigit(codeAt(text, at + 1)) && this.single === 0) return apostrophe;
        const last = closes && (!opens || (mark && wordEnds(text, at + 2)));
        if (!last || (single ? this.single : this.double) === 0) return single && closes && !opens ? apostrophe : null;
        if (!single && codeAt(text, at + 1) === 34 && at !== 0 && isDigit(codeAt(text, at - 1))) return null;
        if (single) this.single -= 1;
        else this.double -= 1;
        return single ? apostrophe : "&rdquo;";
    }

    read(this: mut<Quotes>, text: string, at: uint32): Typeset | null {
        const code = codeAt(text, at);
        if (code !== 39 && code !== 34) return this.dashes(text, at);
        const spaceBefore = at === 0 || isUnicodeSpace(text, at, true);
        const spaceAfter = at + 1 >= length(text) || isUnicodeSpace(text, at + 1, false);
        const markBefore = at !== 0 && isPunctuation(text, at, true);
        const markAfter = at + 1 < length(text) && isPunctuation(text, at + 1, false);
        const opens = !spaceAfter && (!markAfter || spaceBefore || markBefore);
        const closes = !spaceBefore && (!markBefore || spaceAfter || markAfter);
        const html = this.quote(text, at, opens, closes);
        return html === null ? null : new Typeset(html, 1);
    }
}

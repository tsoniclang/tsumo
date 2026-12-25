// Typographic quotes, dashes and dots in the way of Hugo.
import { isDigit, isLetter, isPunctuation, isSpace } from "../text/characters";

// A typographic character and the length of the text it stands for.
export class Typeset {
    readonly html: string;
    readonly length: uint32;
    constructor(html: string, length: uint32) {
        this.html = html;
        this.length = length;
    }
}

const apostrophe: string = "&rsquo;";

export function isTypographic(code: uint32): boolean {
    return code === "'".code || code === '"'.code || code === "-".code
        || code === ".".code || code === "<".code || code === ">".code;
}

function isWord(code: uint32): boolean { return isLetter(code) || isDigit(code) || code > 127; }

function advance(from: Position, count: uint32): Position | null {
    let at: Position | null = from;
    for (let i: uint32 = 0; i < count; i += 1) {
        if (at === null) return null;
        at = at.next();
    }
    return at;
}

function codeAt(from: Position, steps: uint32): uint32 | null {
    const at = advance(from, steps);
    return at === null ? null : at.code;
}

function spaceAt(at: Position | null): boolean {
    if (at === null) return true;
    const code = at.code;
    return code === null || isSpace(code);
}

// Whether a mark, or the end of the word, stands at a position.
function wordEnds(at: Position | null): boolean {
    if (at === null) return true;
    const code = at.code;
    return code === null || isSpace(code) || isPunctuation(code);
}

function punctuationAt(at: Position | null): boolean {
    if (at === null) return false;
    const code = at.code;
    return code !== null && isPunctuation(code);
}

function endsWord(at: Position, tail: string): boolean {
    const end = at.after(tail);
    return end !== null && wordEnds(end);
}

// Replaces quotes, dashes and dots in the way of Hugo.
export class Quotes {
    private single: uint32;     // quotes that are open
    private double: uint32;

    constructor() {
        this.single = 0;
        this.double = 0;
    }

    private dashes(at: Position): Typeset | null {
        if (at.after("---") !== null) return new Typeset("&mdash;", 3);
        if (at.after("--") !== null) return new Typeset("&ndash;", 2);
        if (at.after("...") !== null) return new Typeset("&hellip;", 3);
        if (at.after("<<") !== null) return new Typeset("&laquo;", 2);
        if (at.after(">>") !== null) return new Typeset("&raquo;", 2);
        return null;
    }

    private opening(at: Position): string {
        if (endsWord(at, "'s") || endsWord(at, "'m") || endsWord(at, "'t") || endsWord(at, "'d")) {
            return apostrophe;
        }
        if (endsWord(at, "'ve") || endsWord(at, "'ll") || endsWord(at, "'re")) return apostrophe;
        return "&lsquo;";
    }

    private isApostrophe(at: Position, opens: boolean): boolean {
        const next = advance(at, 1);
        const first = next === null ? null : next.code;
        const second = codeAt(at, 2);
        const third = codeAt(at, 3);
        const fourth = advance(at, 4);
        if (opens && first !== null && isDigit(first) && second !== null && isDigit(second)
            && third !== null && third === "s".code && wordEnds(fourth)) return true;
        const before = at.previous();
        const spaceBefore = spaceAt(before);
        const spaced = spaceBefore || punctuationAt(before);
        if (spaceBefore && endsWord(at, "'n'")) return true;
        const beforeCode = before === null ? null : before.code;
        const beforeStart = before === null ? null : before.previous();
        if (beforeCode !== null && beforeCode === "n".code && beforeStart !== null
            && beforeStart.after("'n'") !== null) return true;
        if (spaced && (at.after("'twas") !== null || at.after("'em") !== null || at.after("'net") !== null)) {
            return true;
        }
        if (beforeCode === null || first === null) return false;
        return isWord(beforeCode) && !spaced && !isDigit(first) && isWord(first) && !wordEnds(next);
    }

    private quote(this: mut<Quotes>, at: Position, opens: boolean, closes: boolean): string | null {
        const code = at.code;
        const single = code !== null && code === "'".code;
        if (single && this.isApostrophe(at, opens && !closes)) return apostrophe;
        if (opens && !closes) {
            const html = single ? this.opening(at) : "&ldquo;";
            if (html === "&lsquo;") this.single += 1;
            if (!single) this.double += 1;
            return html;
        }
        const next = at.next();
        const mark = punctuationAt(next);
        const afterNext = advance(at, 2);
        const nextCode = next === null ? null : next.code;
        if (single && mark && afterNext !== null && afterNext.code !== null
            && nextCode !== null && !isDigit(nextCode) && this.single === 0) return apostrophe;
        const last = closes && (!opens || (mark && wordEnds(afterNext)));
        if (!last || (single ? this.single : this.double) === 0) {
            return single && closes && !opens ? apostrophe : null;
        }
        const before = at.previous();
        const beforeCode = before === null ? null : before.code;
        if (!single && nextCode !== null && nextCode === '"'.code
            && beforeCode !== null && isDigit(beforeCode)) return null;
        if (single) this.single -= 1;
        else this.double -= 1;
        return single ? apostrophe : "&rdquo;";
    }

    read(this: mut<Quotes>, at: Position): Typeset | null {
        const code = at.code;
        if (code === null) return this.dashes(at);
        if (code !== "'".code && code !== '"'.code) return this.dashes(at);
        const before = at.previous();
        const spaceBefore = spaceAt(before);
        const spaceAfter = spaceAt(at.next());
        const markBefore = punctuationAt(before);
        const markAfter = punctuationAt(at.next());
        const opens = !spaceAfter && (!markAfter || spaceBefore || markBefore);
        const closes = !spaceBefore && (!markBefore || spaceAfter || markAfter);
        const html = this.quote(at, opens, closes);
        return html === null ? null : new Typeset(html, 1);
    }
}

import { isDigit, isLetter, isWhite } from "../characters.js";
import { builder, codeAt, find, finish, length, lower, put, slice, startsAt } from "../native/text.js";
import { annotation, attribute, builtin, className, comment, constant, directive, functionName, keyword, type Kind, type Lines, mark, number, operator,
    type Painter, plain, tagName, text, typeName, variable } from "./painter.js";

// Words are written with a space on both sides of each.
function has(words: string, word: string): boolean {
    let part = builder();
    put(part, " ");
    put(part, word);
    put(part, " ");
    return find(words, finish(part), 0) !== null;
}

function isWord(code: uint32): boolean { return isLetter(code) || isDigit(code) || code === 95 || code > 127; }

// How a language that is made of words, texts and signs is written.
export class Code {
    readonly line: string;          // what starts a comment to the end of its line
    readonly open: string;          // and what stands around longer comments
    readonly close: string;
    readonly quotes: string;
    readonly long: string;          // quotes that can go over several lines
    readonly keywords: string;
    readonly types: string;
    readonly constants: string;
    readonly builtins: string;
    readonly capitals: boolean;     // words with a capital are names of types
    readonly folded: boolean;       // case does not matter

    constructor(line: string, open: string, close: string, quotes: string, long: string, keywords: string, types: string,
        constants: string, builtins: string, capitals: boolean, folded: boolean) {
        this.line = line;
        this.open = open;
        this.close = close;
        this.quotes = quotes;
        this.long = long;
        this.keywords = keywords;
        this.types = types;
        this.constants = constants;
        this.builtins = builtins;
        this.capitals = capitals;
        this.folded = folded;
    }

    private kindOf(word: string, next: uint32): Kind {
        const name = this.folded ? lower(word) : word;
        if (has(this.keywords, name)) return keyword;
        if (has(this.constants, name)) return constant;
        if (has(this.types, name)) return typeName;
        if (has(this.builtins, name)) return builtin;
        const first = codeAt(word, 0);
        if (this.capitals && first >= 65 && first <= 90) return className;
        return next === 40 ? functionName : plain;
    }

    private quotedEnd(source: string, start: uint32): uint32 {
        const quote = slice(source, start, start + 1);
        const triple = slice(source, start, start + 3 > length(source) ? length(source) : start + 3);
        const many = triple === "\"\"\"" || triple === "'''";
        const end = many ? triple : quote;
        const lines = many || find(this.long, quote, 0) !== null;
        let i = start + length(end);
        while (i < length(source) && !startsAt(source, end, i)) {
            if (!lines && codeAt(source, i) === 10) return i;
            const step: uint32 = codeAt(source, i) === 92 ? 2 : 1;
            i += step;
        }
        const stop = i + length(end);
        return stop > length(source) ? length(source) : stop;
    }

    // Where the comment ends that starts at a position, or null if none does.
    private commentEnd(source: string, start: uint32): uint32 | null {
        const spaced = this.line !== "#" || start === 0 || isWhite(codeAt(source, start - 1));
        if (this.line !== "" && spaced && startsAt(source, this.line, start)) return find(source, "\n", start) ?? length(source);
        if (this.open === "" || !startsAt(source, this.open, start)) return null;
        const close = find(source, this.close, start + length(this.open));
        return close === null ? length(source) : close + length(this.close);
    }

    paint<Chosen extends Lines>(source: string, painter: mut<Painter<Chosen>>): void {
        let i: uint32 = 0;
        while (i < length(source)) {
            const code = codeAt(source, i);
            const start = i;
            const noted = this.commentEnd(source, i);
            let kind = plain;
            if (noted !== null) {
                i = noted;
                kind = comment;
            } else if (find(this.quotes, slice(source, i, i + 1), 0) !== null) {
                i = this.quotedEnd(source, i);
                kind = text;
            } else if (isDigit(code)) {
                while (isWord(codeAt(source, i)) || (codeAt(source, i) === 46 && isDigit(codeAt(source, i + 1)))) i += 1;
                kind = number;
            } else if (isWord(code)) {
                while (isWord(codeAt(source, i))) i += 1;
                kind = this.kindOf(slice(source, start, i), codeAt(source, i));
            } else if (code === 64 && isLetter(codeAt(source, i + 1))) {
                i += 1;
                while (isWord(codeAt(source, i)) || codeAt(source, i) === 45) i += 1;
                kind = annotation;
            } else if (code === 36 && (isWord(codeAt(source, i + 1)) || codeAt(source, i + 1) === 123)) {
                i += 1;
                if (codeAt(source, i) === 123) i = (find(source, "}", i) ?? i) + 1;
                while (isWord(codeAt(source, i))) i += 1;
                kind = variable;
            } else {
                i += 1;
                kind = isWhite(code) ? plain : find("(){}[];,.", slice(source, start, i), 0) !== null ? mark : operator;
            }
            painter.paint(kind, slice(source, start, i));
        }
    }
}

// HTML and XML.
export class Elements {
    paint<Chosen extends Lines>(source: string, painter: mut<Painter<Chosen>>): void {
        let i: uint32 = 0;
        while (i < length(source)) {
            const start = i;
            const next = codeAt(source, i + 1);
            if (startsAt(source, "<!--", i)) {
                const close = find(source, "-->", i);
                i = close === null ? length(source) : close + 3;
                painter.paint(comment, slice(source, start, i));
            } else if (codeAt(source, i) === 60 && (next === 33 || next === 63)) {
                i = (find(source, ">", i) ?? length(source) - 1) + 1;
                painter.paint(directive, slice(source, start, i));
            } else if (codeAt(source, i) === 60 && (isLetter(next) || next === 47)) i = this.tag<Chosen>(source, i, painter);
            else {
                i = find(source, "<", i + 1) ?? length(source);
                painter.paint(plain, slice(source, start, i));
            }
        }
    }

    private tag<Chosen extends Lines>(source: string, start: uint32, painter: mut<Painter<Chosen>>): uint32 {
        let i = start + (codeAt(source, start + 1) === 47 ? uint32(2) : uint32(1));
        painter.paint(mark, slice(source, start, i));
        let first = true;
        while (i < length(source) && codeAt(source, i) !== 62) {
            const from = i;
            const code = codeAt(source, i);
            if (code === 34 || code === 39) {
                i = (find(source, slice(source, i, i + 1), i + 1) ?? length(source) - 1) + 1;
                painter.paint(text, slice(source, from, i));
            } else if (isWord(code) || code === 58) {
                while (isWord(codeAt(source, i)) || codeAt(source, i) === 45 || codeAt(source, i) === 58) i += 1;
                painter.paint(first ? tagName : attribute, slice(source, from, i));
                first = false;
            } else {
                i += 1;
                painter.paint(code === 61 ? operator : isWhite(code) ? plain : mark, slice(source, from, i));
            }
        }
        if (i < length(source)) i += 1;
        painter.paint(mark, slice(source, i - 1, i));
        return i;
    }
}

// Paints code of word-based languages, HTML and XML.
import { isDigit, isLetter, isWhite } from "../text/characters";
import {
    annotation,
    attribute,
    builtin,
    className,
    comment,
    constant,
    directive,
    functionName,
    keyword,
    type Kind,
    type Lines,
    mark,
    number,
    operator,
    type Painter,
    plain,
    tagName,
    text,
    typeName,
    variable
} from "./painter";

function advance(at: Position, count: uint32): Position {
    let current = at;
    for (let i: uint32 = 0; i < count; i += 1) {
        const next = current.next();
        if (next === null) break;
        current = next;
    }
    return current;
}

function isWord(code: uint32): boolean {
    return isLetter(code) || isDigit(code) || code === '_'.code || code > '\x7f'.code;
}

function wordEnd(from: Position): Position {
    let at = from;
    while (true) {
        const code = at.code;
        if (code === null || !isWord(code)) return at;
        at = advance(at, 1);
    }
}

function numberEnd(from: Position): Position {
    let at = from;
    while (true) {
        const code = at.code;
        if (code === null) return at;
        if (isWord(code)) {
            at = advance(at, 1);
            continue;
        }
        if (at.after('.') === null) return at;
        const next = at.next();
        if (next === null) return at;
        const nextCode = next.code;
        if (nextCode === null || !isDigit(nextCode)) return at;
        at = advance(at, 1);
    }
}

function annotationEnd(from: Position): Position {
    let at = from;
    while (true) {
        const code = at.code;
        if (code === null) return at;
        if (!isWord(code) && code !== '-'.code) return at;
        at = advance(at, 1);
    }
}

function variableEnd(source: string, from: Position): Position {
    let at = from;
    if (at.after('{') !== null) {
        const close = source.find('}', at);
        at = advance(close ?? at, 1);
    }
    return wordEnd(at);
}

function markupWordEnd(from: Position): Position {
    let at = from;
    while (true) {
        const code = at.code;
        if (code === null) return at;
        if (!isWord(code) && code !== '-'.code && code !== ':'.code) return at;
        at = advance(at, 1);
    }
}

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

    constructor(line: string, open: string, close: string, quotes: string, long: string,
        keywords: string, types: string, constants: string, builtins: string, capitals: boolean, folded: boolean) {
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
        const name = this.folded ? word.lower() : word;
        if (this.keywords.contains(' ' + name + ' ')) return keyword;
        if (this.constants.contains(' ' + name + ' ')) return constant;
        if (this.types.contains(' ' + name + ' ')) return typeName;
        if (this.builtins.contains(' ' + name + ' ')) return builtin;
        const first = word.start.code;
        if (this.capitals && first !== null && first >= 'A'.code && first <= 'Z'.code) return className;
        return next === '('.code ? functionName : plain;
    }

    private quotedEnd(source: string, start: Position): Position {
        const afterFirst = advance(start, 1);
        const quote = source.slice(start, afterFirst);
        const many = start.after('\x22\x22\x22') !== null || start.after('\x27\x27\x27') !== null;
        const end = many ? quote + quote + quote : quote;
        const lines = many || this.long.contains(quote);
        let at = advance(start, end.characterCount);
        while (at < source.end && at.after(end) === null) {
            const code = at.code ?? 0;
            if (!lines && code === '\n'.code) return at;
            const step: uint32 = code === '\\'.code ? 2 : 1;
            at = advance(at, step);
        }
        return at.after(end) ?? source.end;
    }

    // Where the comment ends that starts at a position, or null if none does.
    private commentEnd(source: string, start: Position): Position | null {
        let spaced = this.line !== '#';
        if (!spaced) {
            const before = start.previous();
            if (before === null) {
                spaced = true;
            } else {
                const code = before.code;
                spaced = code !== null && isWhite(code);
            }
        }
        if (this.line !== '' && spaced && start.after(this.line) !== null) {
            return source.find('\n', start) ?? source.end;
        }
        if (this.open === '') return null;
        const afterOpen = start.after(this.open);
        if (afterOpen === null) return null;
        const close = source.find(this.close, afterOpen);
        if (close === null) return source.end;
        return close.after(this.close) ?? source.end;
    }

    paint<Chosen extends Lines>(source: string, painter: mut<Painter<Chosen>>): void {
        let at = source.start;
        while (at < source.end) {
            const code = at.code ?? 0;
            const afterOne = advance(at, 1);
            const nextCode = afterOne.code ?? 0;
            const start = at;
            const noted = this.commentEnd(source, at);
            let kind = plain;
            if (noted !== null) {
                at = noted;
                kind = comment;
            } else if (this.quotes.contains(source.slice(start, afterOne))) {
                at = this.quotedEnd(source, start);
                kind = text;
            } else if (isDigit(code)) {
                at = numberEnd(at);
                kind = number;
            } else if (isWord(code)) {
                at = wordEnd(at);
                kind = this.kindOf(source.slice(start, at), at.code ?? 0);
            } else if (code === '@'.code && isLetter(nextCode)) {
                at = annotationEnd(afterOne);
                kind = annotation;
            } else if (code === '$'.code && (isWord(nextCode) || nextCode === '{'.code)) {
                at = variableEnd(source, afterOne);
                kind = variable;
            } else {
                at = afterOne;
                const part = source.slice(start, at);
                kind = isWhite(code) ? plain : '(){}[];,.'.contains(part) ? mark : operator;
            }
            painter.paint(kind, source.slice(start, at));
        }
    }
}

// HTML and XML.
export class Elements {
    paint<Chosen extends Lines>(source: string, painter: mut<Painter<Chosen>>): void {
        let at = source.start;
        while (at < source.end) {
            const start = at;
            const code = at.code ?? 0;
            const afterOne = advance(at, 1);
            const nextCode = afterOne.code ?? 0;
            if (at.after('<!--') !== null) {
                const close = source.find('-->', at);
                at = close === null ? source.end : advance(close, 3);
                painter.paint(comment, source.slice(start, at));
            } else if (code === '<'.code && (nextCode === '!'.code || nextCode === '?'.code)) {
                const close = source.find('>', at);
                at = close === null ? source.end : advance(close, 1);
                painter.paint(directive, source.slice(start, at));
            } else if (code === '<'.code && (isLetter(nextCode) || nextCode === '/'.code)) {
                at = this.tag<Chosen>(source, at, painter);
            } else {
                at = source.find('<', afterOne) ?? source.end;
                painter.paint(plain, source.slice(start, at));
            }
        }
    }

    private tag<Chosen extends Lines>(source: string, start: Position, painter: mut<Painter<Chosen>>): Position {
        const afterMark = advance(start, 1);
        const slash = afterMark.after('/') !== null;
        let at = slash ? advance(afterMark, 1) : afterMark;
        painter.paint(mark, source.slice(start, at));
        let first = true;
        while (at < source.end && at.after('>') === null) {
            const from = at;
            const code = at.code ?? 0;
            if (code === '\x22'.code || code === '\x27'.code) {
                const afterQuote = advance(from, 1);
                const quote = source.slice(from, afterQuote);
                const close = source.find(quote, afterQuote);
                at = close === null ? source.end : advance(close, 1);
                painter.paint(text, source.slice(from, at));
            } else if (isWord(code) || code === ':'.code) {
                at = markupWordEnd(at);
                painter.paint(first ? tagName : attribute, source.slice(from, at));
                first = false;
            } else {
                at = advance(at, 1);
                painter.paint(code === '='.code ? operator : isWhite(code) ? plain : mark, source.slice(from, at));
            }
        }
        if (at < source.end) at = advance(at, 1);
        const last = at.previous();
        if (last !== null) painter.paint(mark, source.slice(last, at));
        return at;
    }
}

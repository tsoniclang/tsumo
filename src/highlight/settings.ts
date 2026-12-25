// Highlights key-value settings languages and line differences.
import { isBlank, isDigit, isWhite, skipBlank } from "../text/characters";
import { parseNumber } from "../data/cursor";
import {
    added,
    className,
    comment,
    constant,
    heading,
    type Kind,
    type Lines,
    mark,
    number,
    type Painter,
    plain,
    removed,
    tagName,
    text
} from "./painter";

function advance(at: Position): Position {
    return at.next() ?? at;
}

export class Settings {
    readonly separator: string;

    constructor(separator: string) {
        this.separator = separator;
    }

    private blankBefore(at: Position): boolean {
        const before = at.previous();
        if (before === null) return true;
        const code = before.code;
        return code !== null && isBlank(code);
    }

    private quotedEnd(line: string, start: Position, quote: uint32): Position {
        let i = advance(start);
        while (i < line.end) {
            const code = i.code;
            if (code === null || code === quote) break;
            i = advance(i);
            if (code === '\\'.code) i = advance(i);
        }
        if (i < line.end) i = advance(i);
        return i;
    }

    private isMarkAt(line: string, at: Position): boolean {
        return '[]{},:='.contains(line.slice(at, advance(at)));
    }

    private wordEnd(line: string, start: Position): Position {
        let i = start;
        while (i < line.end) {
            const code = i.code;
            if (code === null || isBlank(code)) break;
            const next = advance(i);
            if ('[]{},'.contains(line.slice(i, next))) break;
            i = next;
        }
        return i;
    }

    private wordKind(word: string): Kind {
        if (word === 'true' || word === 'false' || word === 'null') return constant;
        const first = word.start.code;
        if (first !== null && isDigit(first)) return number;
        if (parseNumber(word) !== null) return number;
        return plain;
    }

    private nameEnd(line: string, start: Position): Position | null {
        const quote = start.code;
        const doubleQuoted = quote !== null && quote === '"'.code;
        const quoted = doubleQuoted || (quote !== null && quote === "'".code);
        let i = start;
        if (quoted) {
            const afterQuote = advance(start);
            const found = line.find(line.slice(start, afterQuote), afterQuote);
            if (found === null) return null;
            i = advance(found);
        } else {
            while (i < line.end) {
                const code = i.code;
                if (code === null) break;
                if (i.after(this.separator) !== null || code === '#'.code || code === '"'.code) break;
                i = advance(i);
            }
        }
        const afterBlanks = skipBlank(i);
        if (afterBlanks === start || afterBlanks.after(this.separator) === null) return null;
        const afterSeparator = afterBlanks.next();
        const next = afterSeparator === null ? null : afterSeparator.code;
        return this.separator === ':' && !doubleQuoted && next !== null && !isWhite(next) ? null : i;
    }

    private value<Chosen extends Lines>(line: string, from: Position, painter: mut<Painter<Chosen>>): void {
        let i = from;
        while (i < line.end) {
            const start = i;
            const code = i.code;
            if (code === null) return;
            if (code === '#'.code && this.blankBefore(i)) {
                painter.paint(comment, line.slice(i));
                return;
            }
            if (code === '"'.code || code === "'".code) {
                i = this.quotedEnd(line, i, code);
                const end = skipBlank(i);
                const endCode = end.code;
                const kind = this.separator === ':' && endCode !== null && endCode === ':'.code ? tagName : text;
                painter.paint(kind, line.slice(start, i));
            } else if (isBlank(code)) {
                i = skipBlank(i);
                painter.paint(plain, line.slice(start, i));
            } else if (this.isMarkAt(line, i)) {
                i = advance(i);
                painter.paint(mark, line.slice(start, i));
            } else {
                i = this.wordEnd(line, i);
                const word = line.slice(start, i);
                painter.paint(this.wordKind(word), word);
            }
        }
    }

    paint<Chosen extends Lines>(source: string, painter: mut<Painter<Chosen>>): void {
        let start = source.start;
        while (start < source.end) {
            const end = source.find('\n', start) ?? source.end;
            const line = source.slice(start, end);
            let first = skipBlank(line.start);
            while (true) {
                const behind = first.after('- ');
                if (behind === null) break;
                first = behind;
            }
            painter.paint(plain, line.slice(line.start, first));
            const firstCode = first.code;
            if (this.separator === '=' && firstCode !== null && firstCode === '['.code) {
                painter.paint(className, line.slice(first));
            } else {
                const name = this.nameEnd(line, first);
                if (name !== null) painter.paint(tagName, line.slice(first, name));
                this.value<Chosen>(line, name ?? first, painter);
            }
            if (end < source.end) painter.paint(plain, '\n');
            start = advance(end);
        }
    }
}

export class Difference {
    paint<Chosen extends Lines>(source: string, painter: mut<Painter<Chosen>>): void {
        let start = source.start;
        while (start < source.end) {
            const newline = source.find('\n', start);
            const end = newline === null ? source.end : advance(newline);
            const code = start.code;
            let kind = plain;
            if (code !== null) {
                if (code === '+'.code) kind = added;
                else if (code === '-'.code) kind = removed;
                else if (code === '@'.code) kind = heading;
            }
            painter.paint(kind, source.slice(start, end));
            start = end;
        }
    }
}

import { isBlank, isDigit, isWhite, skipBlank } from "../characters.js";
import { parseNumber } from "../data/cursor.js";
import { codeAt, find, length, slice, startsAt } from "../native/text.js";
import { added, className, comment, constant, heading, type Lines, mark, number, type Painter, plain, removed, tagName, text } from "./painter.js";

// Languages in which a line gives a value to a name: YAML, TOML, INI and JSON.
export class Settings {
    readonly separator: string;
    constructor(separator: string) { this.separator = separator; }

    // Where the name ends that starts a line, or null.
    private nameEnd(line: string, start: uint32): uint32 | null {
        const quote = codeAt(line, start);
        let i = start;
        if (quote === 34 || quote === 39) i = (find(line, slice(line, start, start + 1), start + 1) ?? length(line)) + 1;
        else while (i < length(line) && !startsAt(line, this.separator, i) && codeAt(line, i) !== 35 && codeAt(line, i) !== 34) i += 1;
        if (i > length(line)) return null;
        const mark = skipBlank(line, i);
        const next = codeAt(line, mark + 1);
        if (mark === start || !startsAt(line, this.separator, mark)) return null;
        return this.separator === ":" && quote !== 34 && next !== 0 && !isWhite(next) ? null : i;
    }

    private value<Chosen extends Lines>(line: string, from: uint32, painter: mut<Painter<Chosen>>): void {
        let i = from;
        while (i < length(line)) {
            const start = i;
            const code = codeAt(line, i);
            if (code === 35 && (i === 0 || isBlank(codeAt(line, i - 1)))) {
                painter.paint(comment, slice(line, i, length(line)));
                return;
            }
            if (code === 34 || code === 39) {
                i += 1;
                while (i < length(line) && codeAt(line, i) !== code) {
                    const step: uint32 = codeAt(line, i) === 92 ? 2 : 1;
                    i += step;
                }
                i = i < length(line) ? i + 1 : length(line);
                const end = skipBlank(line, i);
                painter.paint(this.separator === ":" && codeAt(line, end) === 58 ? tagName : text, slice(line, start, i));
            } else if (isBlank(code)) {
                i = skipBlank(line, i);
                painter.paint(plain, slice(line, start, i));
            } else if (find("[]{},:=", slice(line, i, i + 1), 0) !== null) {
                i += 1;
                painter.paint(mark, slice(line, start, i));
            } else {
                while (i < length(line) && !isBlank(codeAt(line, i)) && find("[]{},", slice(line, i, i + 1), 0) === null) i += 1;
                const word = slice(line, start, i);
                const known = word === "true" || word === "false" || word === "null";
                painter.paint(known ? constant : isDigit(codeAt(word, 0)) || parseNumber(word) !== null ? number : plain, word);
            }
        }
    }

    paint<Chosen extends Lines>(source: string, painter: mut<Painter<Chosen>>): void {
        let start: uint32 = 0;
        while (start < length(source)) {
            const end = find(source, "\n", start) ?? length(source);
            const line = slice(source, start, end);
            let first = skipBlank(line, 0);
            while (startsAt(line, "- ", first)) first += 2;
            painter.paint(plain, slice(line, 0, first));
            if (this.separator === "=" && codeAt(line, first) === 91) painter.paint(className, slice(line, first, length(line)));
            else {
                const name = this.nameEnd(line, first);
                if (name !== null) painter.paint(tagName, slice(line, first, name));
                this.value<Chosen>(line, name ?? first, painter);
            }
            if (end < length(source)) painter.paint(plain, "\n");
            start = end + 1;
        }
    }
}

// The difference between two texts.
export class Difference {
    paint<Chosen extends Lines>(source: string, painter: mut<Painter<Chosen>>): void {
        let start: uint32 = 0;
        while (start < length(source)) {
            const end = (find(source, "\n", start) ?? length(source) - 1) + 1;
            const code = codeAt(source, start);
            painter.paint(code === 43 ? added : code === 45 ? removed : code === 64 ? heading : plain, slice(source, start, end));
            start = end;
        }
    }
}

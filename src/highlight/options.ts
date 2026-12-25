// Options of code blocks: which are for the highlighter and the chosen lines.
import { isDigit, isWhite } from "../text/characters";
import { parseNumber } from "../data/cursor";
import { flagIn, integerIn, textIn } from "../data/read";
import { Table } from "../values/value";
import type { Lines } from "./painter";

const names: string =
    " hl_lines hl_inline linenos linenostart linenostyle anchorlinenos " +
    "lineanchors tabwidth style noclasses wrapperclass ";

// The names that are for the highlighter. The others are for templates.
export function isOption(name: string): boolean {
    return names.contains(" " + name + " ");
}

function skipSeparators(at: Position): Position {
    let pos = at;
    while (true) {
        const code = pos.code;
        if (code === null || !(isWhite(code) || code === ",".code)) return pos;
        const next = pos.next();
        if (next === null) return pos;
        pos = next;
    }
}

function readName(at: Position): Position {
    let pos = at;
    while (true) {
        const code = pos.code;
        if (code === null || code === "=".code || code === ",".code || isWhite(code)) return pos;
        const next = pos.next();
        if (next === null) return pos;
        pos = next;
    }
}

function closingCode(code: uint32 | null): uint32 | null {
    if (code === null) return null;
    if (code === '"'.code) return '"'.code;
    if (code === "'".code) return "'".code;
    if (code === "[".code) return "]".code;
    return null;
}

function readWord(at: Position, close: uint32 | null): Position {
    let pos = at;
    while (true) {
        const code = pos.code;
        if (code === null) return pos;
        if (close !== null) {
            if (code === close) return pos;
        } else if (code === ",".code || isWhite(code)) {
            return pos;
        }
        const next = pos.next();
        if (next === null) return pos;
        pos = next;
    }
}

function nextPosition(at: Position): Position {
    return at.next() ?? at;
}

function addBare(table: mut<Table>, name: string, options: boolean): void {
    const first = name.start.code;
    if (options) {
        if (first !== null && isDigit(first)) {
            const lines = textIn(table, "hl_lines") + " " + name;
            table.set("hl_lines", lines);
        }
        return;
    }
    if (first === null) return;
    const rest = name.start.next();
    if (rest === null) return;
    if (first === ".".code) table.set("class", name.slice(rest));
    if (first === "#".code) table.set("id", name.slice(rest));
}

function setValue(table: mut<Table>, name: string, word: string, bare: boolean): void {
    const number = bare ? parseNumber(word) : null;
    if (number !== null) {
        table.set(name, number);
        return;
    }
    if (bare && (word === "true" || word === "false")) {
        table.set(name, word === "true");
        return;
    }
    table.set(name, word);
}

// Reads the settings of a code block, such as `linenos=true hl_lines=[2,"4-6"] file="a.ts"`.
export function settingsOf(text: string, options: boolean): Table {
    let table = new Table(false);
    let at = text.start;
    while (at < text.end) {
        at = skipSeparators(at);
        const start = at;
        const nameEnd = readName(at);
        const name = text.slice(start, nameEnd);
        if (name.isEmpty) break;
        at = nameEnd;
        const stop = at.code;
        if (stop === null || stop !== "=".code) {
            addBare(table, name, options);
            continue;
        }
        const valueStart = nextPosition(at);
        const close = closingCode(valueStart.code);
        const from = close === null ? valueStart : nextPosition(valueStart);
        const wordEnd = readWord(from, close);
        const word = text.slice(from, wordEnd);
        at = close === null ? wordEnd : nextPosition(wordEnd);
        if (isOption(name) !== options) continue;
        setValue(table, name, word, close === null);
    }
    return move(table);
}

// The lines of one block of code.
export class ChosenLines implements Lines {
    private readonly chosenLines: string;       // such as `2 4-6`
    private readonly numbered: boolean;
    private readonly first: uint32;

    constructor(options: Table) {
        const start = integerIn(options, "linenostart");
        const numbers = textIn(options, "linenos");
        this.chosenLines = textIn(options, "hl_lines");
        this.numbered = flagIn(options, "linenos") || numbers === "table" || numbers === "inline";
        this.first = start > 0 && start < 1000000000 ? uint32(start) : 1;
    }

    chosen(line: uint32): boolean {
        const text = this.chosenLines;
        let from: uint32 = 0;
        let value: uint32 = 0;
        let range = false;
        let digits = false;
        let at = text.start;
        while (true) {
            const code = at.code;
            if (code !== null && isDigit(code)) {
                value = digits ? value * 10 + code - "0".code : code - "0".code;
                digits = true;
            } else {
                const dash = code !== null && code === "-".code;
                if (digits && !dash && line >= (range ? from : value) && line <= value) return true;
                if (digits && dash) from = value;
                range = dash;
                digits = false;
            }
            const next = at.next();
            if (next === null) break;
            at = next;
        }
        return false;
    }

    label(line: uint32): uint32 | null { return this.numbered ? this.first + line - 1 : null; }
}

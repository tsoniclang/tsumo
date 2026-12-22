import { isDigit, isWhite } from "../characters.js";
import { flagIn, integerIn, textIn } from "../data/read.js";
import { parseNumber } from "../data/cursor.js";
import { codeAt, concat, find, length, slice } from "../native/text.js";
import { Table } from "../template/value.js";
import type { Lines } from "./painter.js";

const names: string = " hl_lines hl_inline linenos linenostart linenostyle anchorlinenos lineanchors tabwidth style noclasses wrapperclass ";

// The names that are for the highlighter. The others are for templates.
export function isOption(name: string): boolean { return find(names, concat(concat(" ", name), " "), 0) !== null; }

// Reads the settings of a code block, such as `linenos=true hl_lines=[2,"4-6"] file="a.ts"`.
export function settingsOf(text: string, options: boolean): Table {
    let table = new Table(false);
    let i: uint32 = 0;
    while (i < length(text)) {
        while (isWhite(codeAt(text, i)) || codeAt(text, i) === 44) i += 1;
        const start = i;
        while (i < length(text) && codeAt(text, i) !== 61 && codeAt(text, i) !== 44 && !isWhite(codeAt(text, i))) i += 1;
        const name = slice(text, start, i);
        if (name === "") break;
        if (codeAt(text, i) !== 61) {
            const first = codeAt(name, 0);
            if (options && isDigit(first)) {
                const lines = concat(concat(textIn(table, "hl_lines"), " "), name);
                table.set("hl_lines", lines);
            }
            if (!options && first === 46) table.set("class", slice(name, 1, length(name)));
            if (!options && first === 35) table.set("id", slice(name, 1, length(name)));
            continue;
        }
        i += 1;
        const quote = codeAt(text, i);
        const close = quote === 34 || quote === 39 ? quote : quote === 91 ? uint32(93) : uint32(0);
        const from = close === 0 ? i : i + 1;
        i = from;
        while (i < length(text) && (close !== 0 ? codeAt(text, i) !== close : codeAt(text, i) !== 44 && !isWhite(codeAt(text, i)))) i += 1;
        const word = slice(text, from, i);
        if (close !== 0) i += 1;
        if (isOption(name) !== options) continue;
        const number = close === 0 ? parseNumber(word) : null;
        if (number !== null) table.set(name, number);
        else if (close === 0 && (word === "true" || word === "false")) table.set(name, word === "true");
        else table.set(name, word);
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
        for (let i: uint32 = 0; i <= length(text); i += 1) {
            const code = codeAt(text, i);
            if (isDigit(code)) {
                value = digits ? value * 10 + code - 48 : code - 48;
                digits = true;
                continue;
            }
            if (digits && code !== 45 && line >= (range ? from : value) && line <= value) return true;
            if (digits && code === 45) from = value;
            range = code === 45;
            digits = false;
        }
        return false;
    }

    label(line: uint32): uint32 | null { return this.numbered ? this.first + line - 1 : null; }
}

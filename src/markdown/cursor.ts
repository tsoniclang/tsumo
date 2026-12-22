import { isBlank } from "../characters.js";
import { type Builder, codeAt, length, put, slice } from "../native/text.js";

// A place in the current line. A tab reaches to the next multiple of four
// columns, so a block can take a part of it.
export class Cursor {
    line: string;
    offset: uint32;
    column: uint32;
    partialTab: boolean;
    next: uint32;                   // the first sign that is not blank
    private nextColumn: uint32;
    indent: uint32;                 // the columns up to that sign
    blank: boolean;

    constructor() {
        this.line = "";
        this.offset = 0;
        this.column = 0;
        this.partialTab = false;
        this.next = 0;
        this.nextColumn = 0;
        this.indent = 0;
        this.blank = false;
    }

    open(this: mut<Cursor>, line: string): void {
        this.line = line;
        this.move(0, 0);
    }

    move(this: mut<Cursor>, offset: uint32, column: uint32): void {
        this.offset = offset;
        this.column = column;
        this.partialTab = false;
    }

    peek(): uint32 { return codeAt(this.line, this.next); }
    atBlank(): boolean { return isBlank(codeAt(this.line, this.offset)); }
    atEnd(): boolean { return this.offset >= length(this.line); }
    rest(): string { return slice(this.line, this.offset, length(this.line)); }

    look(this: mut<Cursor>): void {
        let i = this.offset;
        let column = this.column;
        while (isBlank(codeAt(this.line, i))) {
            column = codeAt(this.line, i) === 9 ? column + 4 - column % 4 : column + 1;
            i += 1;
        }
        this.next = i;
        this.nextColumn = column;
        this.indent = column - this.column;
        this.blank = i === length(this.line);
    }

    advance(this: mut<Cursor>, amount: uint32, columns: boolean): void {
        let left = amount;
        while (left > 0 && this.offset < length(this.line)) {
            if (codeAt(this.line, this.offset) !== 9) {
                this.partialTab = false;
                this.offset += 1;
                this.column += 1;
                left -= 1;
                continue;
            }
            const width = 4 - this.column % 4;
            this.partialTab = columns && width > left;
            const step = this.partialTab ? left : width;
            this.column += step;
            if (!this.partialTab) this.offset += 1;
            left -= columns ? step : uint32(1);
        }
    }

    skipIndent(this: mut<Cursor>): void {
        this.offset = this.next;
        this.column = this.nextColumn;
        this.partialTab = false;
    }

    skipLine(this: mut<Cursor>): void { this.offset = length(this.line); }

    // Adds the rest of the line to a text. A tab that was used in part becomes spaces.
    write(output: mut<Builder>): void {
        const start = this.partialTab ? this.offset + 1 : this.offset;
        const spaces = this.partialTab ? 4 - this.column % 4 : uint32(0);
        for (let i: uint32 = 0; i < spaces; i += 1) put(output, " ");
        put(output, slice(this.line, start, length(this.line)));
        put(output, "\n");
    }
}

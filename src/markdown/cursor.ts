// A cursor in the current line, where a tab reaches the next multiple of four columns.
import { isBlank } from "../text/characters";
import { Output } from "../text/output";

export class Cursor {
    line: string;
    offset: Position;
    column: uint32;
    partialTab: boolean;
    next: Position;
    private nextColumn: uint32;
    indent: uint32;
    blank: boolean;

    constructor() {
        this.line = "";
        this.offset = this.line.start;
        this.column = 0;
        this.partialTab = false;
        this.next = this.line.start;
        this.nextColumn = 0;
        this.indent = 0;
        this.blank = false;
    }

    open(this: mut<Cursor>, line: string): void {
        this.line = line;
        this.move(line.start, 0);
        this.next = this.line.start;
    }

    move(this: mut<Cursor>, offset: Position, column: uint32): void {
        this.offset = offset;
        this.column = column;
        this.partialTab = false;
    }

    peek(): uint32 | null {
        return this.next.code;
    }

    atBlank(): boolean {
        const code = this.offset.code;
        return code !== null && isBlank(code);
    }

    atEnd(): boolean {
        return this.offset === this.line.end;
    }

    rest(): string {
        return this.line.slice(this.offset);
    }

    look(this: mut<Cursor>): void {
        let at = this.offset;
        let column = this.column;
        while (true) {
            const code = at.code;
            if (code === null || !isBlank(code)) break;
            column = code === "\t".code ? column + 4 - column % 4 : column + 1;
            const following = at.next();
            if (following === null) break;
            at = following;
        }
        this.next = at;
        this.nextColumn = column;
        this.indent = column - this.column;
        this.blank = at === this.line.end;
    }

    private forward(this: mut<Cursor>): boolean {
        const following = this.offset.next();
        if (following === null) return false;
        this.offset = following;
        return true;
    }

    advance(this: mut<Cursor>, amount: uint32, columns: boolean): void {
        let left = amount;
        while (left > 0 && this.offset < this.line.end) {
            const code = this.offset.code;
            if (code === null) break;
            if (code !== "\t".code) {
                this.partialTab = false;
                if (!this.forward()) break;
                this.column += 1;
                left -= 1;
                continue;
            }
            const width = 4 - this.column % 4;
            this.partialTab = columns && width > left;
            const step = this.partialTab ? left : width;
            this.column += step;
            if (!this.partialTab && !this.forward()) break;
            left -= columns ? step : uint32(1);
        }
    }

    skipIndent(this: mut<Cursor>): void {
        this.offset = this.next;
        this.column = this.nextColumn;
        this.partialTab = false;
    }

    skipLine(this: mut<Cursor>): void {
        this.offset = this.line.end;
    }

    // Adds the rest of the line to a text. A tab that was used in part becomes spaces.
    write(output: mut<Output>): void {
        let start = this.offset;
        if (this.partialTab) {
            const after = this.offset.next();
            if (after !== null) start = after;
        }
        const spaces = this.partialTab ? 4 - this.column % 4 : uint32(0);
        for (let i: uint32 = 0; i < spaces; i += 1) output.put(" ");
        output.put(this.line.slice(start));
        output.put("\n");
    }
}

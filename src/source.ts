import { Error } from "tsonic/resources";
import { builder, codeAt, finish, length, put } from "./native/text.js";
import { putNumber } from "./numbers.js";

// A named text. Every error message starts with a place in one.
export class Source implements ImplicitlyCopyable {
    readonly name: string;
    readonly text: string;
    readonly line: uint32;

    constructor(name: string, text: string, line: uint32) {
        this.name = name;
        this.text = text;
        this.line = line;
    }

    lineAt(position: uint32): uint32 {
        let line = this.line;
        for (let i: uint32 = 0; i < position && i < length(this.text); i += 1) if (codeAt(this.text, i) === 10) line += 1;
        return line;
    }

    fail(position: uint32, message: string): never {
        let line = this.line;
        let column: uint32 = 1;
        for (let i: uint32 = 0; i < position && i < length(this.text); i += 1) {
            column += 1;
            if (codeAt(this.text, i) === 10) {
                line += 1;
                column = 1;
            }
        }
        let output = builder();
        put(output, this.name);
        put(output, ":");
        putNumber(output, line);
        put(output, ":");
        putNumber(output, column);
        put(output, ": ");
        put(output, message);
        throw new Error(finish(output));
    }
}

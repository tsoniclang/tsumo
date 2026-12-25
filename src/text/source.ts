// A named text, where each error message starts with its place.
export class Source implements ImplicitlyCopyable {
    readonly name: string;
    readonly text: string;
    readonly line: uint32;

    constructor(name: string, text: string, line: uint32) {
        this.name = name;
        this.text = text;
        this.line = line;
    }

    lineAt(at: Position): uint32 {
        let line = this.line;
        let pos = this.text.start;
        while (pos < at) {
            const code = pos.code;
            if (code === null) break;
            if (code === "\n".code) line += 1;
            const next = pos.next();
            if (next === null) break;
            pos = next;
        }
        return line;
    }

    fail(at: Position, message: string): never {
        let line = this.line;
        let column: uint32 = 1;
        let pos = this.text.start;
        while (pos < at) {
            const code = pos.code;
            if (code === null) break;
            column += 1;
            if (code === "\n".code) {
                line += 1;
                column = 1;
            }
            const next = pos.next();
            if (next === null) break;
            pos = next;
        }
        throw new Error(`${this.name}:${line}:${column}: ${message}`);
    }
}

export function clean(text: string): string {
    const start = text.start.after("\uFEFF");
    const body = start === null ? text : text.slice(start);
    return body.split("\0").join("\uFFFD");
}

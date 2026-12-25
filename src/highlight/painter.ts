// Kinds of highlighted code and a painter that writes them into lines.
import { putEscaped } from "../markdown/html/elements";
import { Output } from "../text/output";

// The part that a piece of code plays. Style sheets know it by the class
// names that Pygments and Chroma use.
export class Kind implements ImplicitlyCopyable {
    readonly name: string;
    constructor(name: string) { this.name = name; }
}
export const plain = new Kind("");
export const comment = new Kind("c");
export const keyword = new Kind("k");
export const constant = new Kind("kc");
export const typeName = new Kind("kt");
export const className = new Kind("nc");
export const functionName = new Kind("nf");
export const builtin = new Kind("nb");
export const tagName = new Kind("nt");
export const attribute = new Kind("na");
export const annotation = new Kind("nd");
export const variable = new Kind("nv");
export const text = new Kind("s");
export const number = new Kind("m");
export const operator = new Kind("o");
export const mark = new Kind("p");
export const directive = new Kind("cp");
export const added = new Kind("gi");
export const removed = new Kind("gd");
export const heading = new Kind("gh");

// Which lines stand out, and whether lines have numbers.
export interface Lines {
    chosen(line: uint32): boolean;
    label(line: uint32): uint32 | null;
}

// Writes pieces of code. A piece that goes over several lines is closed at
// the end of each line, so that every line is an element of its own.
export class Painter<Chosen extends Lines> {
    private output: Output;
    private readonly lines: borrow<Chosen, lines>;
    private line: uint32;
    private open: boolean;

    constructor(lines: Chosen) {
        this.output = new Output();
        this.lines = lines;
        this.line = 0;
        this.open = false;
    }

    private start(this: mut<Painter<Chosen>>): void {
        this.line += 1;
        this.open = true;
        this.output.put(this.lines.chosen(this.line) ? "<span class=\"line hl\">" : "<span class=\"line\">");
        const label = this.lines.label(this.line);
        if (label !== null) {
            this.output.put("<span class=\"ln\">");
            this.output.put(`${label}`);
            this.output.put("</span>");
        }
        this.output.put("<span class=\"cl\">");
    }

    private piece(this: mut<Painter<Chosen>>, kind: Kind, part: string): void {
        if (part.isEmpty) return;
        if (kind.name === "") {
            putEscaped(this.output, part);
            return;
        }
        this.output.put("<span class=\"");
        this.output.put(kind.name);
        this.output.put("\">");
        putEscaped(this.output, part);
        this.output.put("</span>");
    }

    paint(this: mut<Painter<Chosen>>, kind: Kind, part: string): void {
        let at = part.start;
        while (at < part.end) {
            if (!this.open) this.start();
            const end = part.find("\n", at);
            if (end === null) {
                this.piece(kind, part.slice(at));
                return;
            }
            this.piece(kind, part.slice(at, end));
            this.output.put("\n</span></span>");
            this.open = false;
            const next = end.next();
            if (next === null) return;
            at = next;
        }
    }

    finish(this: mut<Painter<Chosen>>): string {
        if (this.open) this.output.put("</span></span>");
        this.open = false;
        return this.output.finish();
    }
}

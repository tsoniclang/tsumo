// Template files, their definitions, and running them.
import { skipWhite } from "../text/characters";
import type { Assets } from "../assets/library";
import type { Style } from "../markdown/writer";
import type { Source } from "../text/source";
import type { State } from "../values/state";
import { endingOf } from "../files/paths";
import type { Operations } from "../values/operations";
import { Content, Outside, type Place } from "../format/place";
import { parseTemplate } from "./parse";
import { Frame, Literal, Return, runAll, type Statement } from "./run";
import { Html, Safe, type Value } from "../values/value";

export class Definition {
    readonly name: string;
    readonly source: Source;
    readonly body: Statement[];
    readonly slots: uint32;

    constructor(name: string, source: Source, body: owned<Statement[]>, slots: uint32) {
        this.name = name;
        this.source = source;
        this.body = move(body);
        this.slots = slots;
    }
}

// One file. Its first definition is the text outside every `define`.
export class Template {
    readonly definitions: Definition[];

    constructor(definitions: owned<Definition[]>) {
        this.definitions = move(definitions);
    }

    find(name: string): uint32 | null {
        for (let i: uint32 = 1; i < this.definitions.count; i += 1) {
            if (this.definitions[i].name === name) return i;
        }
        return null;
    }
}

// The template of a page and the frame around it. The page's definitions
// replace the blocks of the frame.
export class View implements ImplicitlyCopyable {
    readonly page: uint32;
    readonly base: uint32;

    constructor(page: uint32, base: uint32) {
        this.page = page;
        this.base = base;
    }
}

// One definition of one file.
export class Location implements ImplicitlyCopyable {
    readonly file: uint32;
    readonly definition: uint32;

    constructor(file: uint32, definition: uint32) {
        this.file = file;
        this.definition = definition;
    }
}

// A layout for a file that is not HTML writes its values as they are.
function placeIn(name: string): Place {
    const ending = endingOf(name);
    if (ending === "txt" || ending === "md" || ending === "json" || ending === "css" || ending === "js") {
        return new Outside();
    }
    return new Content();
}

export class Templates {
    readonly operations: origins<Operations, operations>;
    readonly site: Value;
    readonly program: Value;
    readonly now: int64;
    readonly root: string;
    readonly base: string;
    readonly assets: Assets;
    readonly style: Style;
    private files: Template[];
    private index: Map<string, uint32>;

    constructor(
        operations: owned<Operations>,
        site: owned<Value>,
        program: owned<Value>,
        now: int64,
        root: string,
        base: string,
        assets: owned<Assets>,
        style: Style
    ) {
        this.operations = move(operations);
        this.site = move(site);
        this.program = move(program);
        this.now = now;
        this.root = root;
        this.base = base;
        this.assets = move(assets);
        this.style = style;
        this.files = [];
        this.index = new Map<string, uint32>();
    }

    add(this: mut<Templates>, name: string, source: Source): void {
        const template = parseTemplate(source, this.operations, placeIn(name));
        if (!this.index.has(name)) this.index.set(name, this.files.count);
        this.files.add(move(template));
    }

    find(name: string): uint32 | null {
        return this.index.get(name);
    }

    // Whether a file has only definitions, which fill the blocks of a frame.
    fillsBlocks(file: uint32): boolean {
        const definitions: borrow<Definition[]> = this.files[file].definitions;
        const body: borrow<Statement[]> = definitions[0].body;
        for (let i: uint32 = 0; i < body.count; i += 1) {
            const statement: borrow<Statement> = body[i];
            if (!is<Literal>(statement)) return false;
            if (skipWhite(statement.text.start) !== statement.text.end) return false;
        }
        return definitions.count > 1;
    }

    // The definition that a name stands for on a page.
    resolve(view: View, name: string): Location | null {
        const internal = name.start.after("_internal/");
        if (internal !== null) {
            return this.resolve(view, "partials/" + name.slice(internal));
        }
        const own = this.files[view.page].find(name);
        if (own !== null) return new Location(view.page, own);
        const outer = this.files[view.base].find(name);
        if (outer !== null) return new Location(view.base, outer);
        const file = this.find(name);
        return file === null ? null : new Location(file, 0);
    }

    run(location: Location, view: View, value: owned<Value>, state: mut<State>): Value {
        const definition: borrow<Definition> = this.files[location.file].definitions[location.definition];
        const root = copy(value);
        let frame = new Frame(this, view, definition, move(value), state);
        const exit = runAll(definition.body, root, frame);
        if (is<Return>(exit)) return copy(exit.value);
        return new Safe<Html>(frame.output.finish());
    }

    // Runs a template that is not one of the files.
    runLoose(template: Template, value: owned<Value>, state: mut<State>): Value {
        const definition: borrow<Definition> = template.definitions[0];
        const root = copy(value);
        let frame = new Frame(this, new View(0, 0), definition, move(value), state);
        const exit = runAll(definition.body, root, frame);
        if (is<Return>(exit)) return copy(exit.value);
        return frame.output.finish();
    }

    // Runs a file on its own, as a partial.
    call(file: uint32, value: owned<Value>, state: mut<State>): Value {
        return this.run(new Location(file, 0), new View(file, file), move(value), state);
    }

    render(view: View, value: owned<Value>, state: mut<State>): Value {
        return this.run(new Location(view.base, 0), view, move(value), state);
    }
}

import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { append, at, count, createList, type List } from "../native/list.js";
import { finish } from "../native/text.js";
import type { Source } from "../source.js";
import type { Operations } from "./operations.js";
import { parseTemplate } from "./parse.js";
import { Frame, Return, runAll, type Statement } from "./run.js";
import { Html, Safe, type Value } from "./value.js";

export class Definition {
    readonly name: string;
    readonly source: Source;
    readonly body: List<Statement>;
    readonly slots: uint32;

    constructor(name: string, source: Source, body: owned<List<Statement>>, slots: uint32) {
        this.name = name;
        this.source = source;
        this.body = move(body);
        this.slots = slots;
    }
}

// One file. Its first definition is the text outside every `define`.
export class Template {
    readonly definitions: List<Definition>;
    constructor(definitions: owned<List<Definition>>) { this.definitions = move(definitions); }

    find(name: string): uint32 | null {
        for (let i: uint32 = 1; i < count(this.definitions); i += 1) if (at(this.definitions, i).name === name) return i;
        return null;
    }
}

// The template of a page and the frame around it. The page's definitions
// replace the blocks of the frame.
export class View implements ImplicitlyCopyable {
    readonly page: uint32;
    readonly base: uint32;
    constructor(page: uint32, base: uint32) { this.page = page; this.base = base; }
}

// One definition of one file.
export class Location implements ImplicitlyCopyable {
    readonly file: uint32;
    readonly definition: uint32;
    constructor(file: uint32, definition: uint32) { this.file = file; this.definition = definition; }
}

export class Templates {
    readonly operations: Operations;
    readonly site: Value;
    readonly base: string;       // the address of the home page
    private files: List<Template>;
    private index: Index;

    constructor(operations: owned<Operations>, site: owned<Value>, base: string) {
        this.operations = move(operations);
        this.site = move(site);
        this.base = base;
        this.files = createList<Template>();
        this.index = createIndex();
    }

    add(this: mut<Templates>, source: Source): void {
        const template = parseTemplate(source, this.operations);
        insert(this.index, source.name, count(this.files));
        append<Template>(this.files, move(template));
    }

    find(name: string): uint32 | null { return lookup(this.index, name); }

    // The definition that a name stands for on a page.
    resolve(view: View, name: string): Location | null {
        const own = at(this.files, view.page).find(name);
        if (own !== null) return new Location(view.page, own);
        const outer = at(this.files, view.base).find(name);
        if (outer !== null) return new Location(view.base, outer);
        const file = this.find(name);
        return file === null ? null : new Location(file, 0);
    }

    run(location: Location, view: View, value: owned<Value>): Value {
        const definition: borrow<Definition> = at(at(this.files, location.file).definitions, location.definition);
        const root = copy(value);
        let frame = new Frame(this, view, definition, move(value));
        const exit = runAll(definition.body, root, frame);
        if (is<Return>(exit)) return copy(exit.value);
        return new Safe<Html>(finish(frame.output));
    }

    // Runs a file on its own, as a partial.
    call(file: uint32, value: owned<Value>): Value {
        return this.run(new Location(file, 0), new View(file, file), move(value));
    }

    render(view: View, value: owned<Value>): Value {
        return this.run(new Location(view.base, 0), view, move(value));
    }
}

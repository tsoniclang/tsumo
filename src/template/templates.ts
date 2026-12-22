import { skipWhite } from "../characters.js";
import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { append, at, count, createList, type List } from "../native/list.js";
import { concat, finish, length, slice, startsAt } from "../native/text.js";
import type { Assets } from "../assets/library.js";
import type { Style } from "../markdown/writer.js";
import type { Source } from "../source.js";
import type { State } from "../state.js";
import type { Operations } from "./operations.js";
import { Content, Outside, type Place } from "./place.js";
import { endingOf } from "../paths.js";
import { parseTemplate } from "./parse.js";
import { Frame, Literal, Return, runAll, type Statement } from "./run.js";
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

// A layout for a file that is not HTML writes its values as they are.
function placeIn(name: string): Place {
    const ending = endingOf(name);
    if (ending === "txt" || ending === "md" || ending === "json" || ending === "css" || ending === "js") return new Outside();
    return new Content();
}

export class Templates {
    readonly operations: Operations;
    readonly site: Value;
    readonly program: Value;     // what `hugo` stands for
    readonly now: int64;         // the time of the build, in seconds since 1970
    readonly root: string;       // the folder of the site
    readonly base: string;       // the address of the home page
    readonly assets: Assets;
    readonly style: Style;       // how the site writes Markdown
    private files: List<Template>;
    private index: Index;

    constructor(operations: owned<Operations>, site: owned<Value>, program: owned<Value>, now: int64, root: string, base: string, assets: owned<Assets>, style: Style) {
        this.operations = move(operations);
        this.site = move(site);
        this.program = move(program);
        this.now = now;
        this.root = root;
        this.base = base;
        this.assets = move(assets);
        this.style = style;
        this.files = createList<Template>();
        this.index = createIndex();
    }

    add(this: mut<Templates>, name: string, source: Source): void {
        const template = parseTemplate(source, this.operations, placeIn(name));
        insert(this.index, name, count(this.files));
        append<Template>(this.files, move(template));
    }

    find(name: string): uint32 | null { return lookup(this.index, name); }

    // Whether a file has only definitions, which fill the blocks of a frame.
    fillsBlocks(file: uint32): boolean {
        const definitions: borrow<List<Definition>> = at(this.files, file).definitions;
        const body: borrow<List<Statement>> = at(definitions, 0).body;
        for (let i: uint32 = 0; i < count(body); i += 1) {
            const statement = at(body, i);
            if (!is<Literal>(statement) || skipWhite(statement.text, 0) !== length(statement.text)) return false;
        }
        return count(definitions) > 1;
    }

    // The definition that a name stands for on a page.
    resolve(view: View, name: string): Location | null {
        if (startsAt(name, "_internal/", 0)) return this.resolve(view, concat("partials/", slice(name, 10, length(name))));
        const own = at(this.files, view.page).find(name);
        if (own !== null) return new Location(view.page, own);
        const outer = at(this.files, view.base).find(name);
        if (outer !== null) return new Location(view.base, outer);
        const file = this.find(name);
        return file === null ? null : new Location(file, 0);
    }

    run(location: Location, view: View, value: owned<Value>, state: mut<State>): Value {
        const definition: borrow<Definition> = at(at(this.files, location.file).definitions, location.definition);
        const root = copy(value);
        let frame = new Frame(this, view, definition, move(value), state);
        const exit = runAll(definition.body, root, frame);
        if (is<Return>(exit)) return copy(exit.value);
        return new Safe<Html>(finish(frame.output));
    }

    // Runs a template that is not one of the files.
    runLoose(template: Template, value: owned<Value>, state: mut<State>): Value {
        const definition: borrow<Definition> = at(template.definitions, 0);
        const root = copy(value);
        let frame = new Frame(this, new View(0, 0), definition, move(value), state);
        const exit = runAll(definition.body, root, frame);
        if (is<Return>(exit)) return copy(exit.value);
        return finish(frame.output);
    }

    // Runs a file on its own, as a partial.
    call(file: uint32, value: owned<Value>, state: mut<State>): Value {
        return this.run(new Location(file, 0), new View(file, file), move(value), state);
    }

    render(view: View, value: owned<Value>, state: mut<State>): Value {
        return this.run(new Location(view.base, 0), view, move(value), state);
    }
}

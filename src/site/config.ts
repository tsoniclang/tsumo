import { Error, Shared } from "tsonic/resources";
import { flagIn, folded, formatOf, readData, tableIn, textIn, textsIn } from "../data/read.js";
import { append, at, count, createList, type List } from "../native/list.js";
import { fileCount, fileName, isFile, openFolder } from "../native/files.js";
import { concat, lower } from "../native/text.js";
import { endsWith, joinPath, split, withoutEnding } from "../paths.js";
import { show } from "../template/show.js";
import { Table, tableOf, type Value } from "../template/value.js";

function taxonomiesOf(table: Table): List<Taxonomy> {
    let list = createList<Taxonomy>();
    const chosen = tableIn(table, "taxonomies");
    if (chosen === null) {
        append<Taxonomy>(list, new Taxonomy("category", "categories"));
        append<Taxonomy>(list, new Taxonomy("tag", "tags"));
    } else {
        const order = chosen.value.order();
        for (let i: uint32 = 0; i < count(order); i += 1) {
            append<Taxonomy>(list, new Taxonomy(chosen.value.name(at(order, i)), lower(show(chosen.value.value(at(order, i))))));
        }
    }
    return move(list);
}

function disabledIn(table: Table): List<string> {
    let list = createList<string>();
    const names = textsIn(table, "disableKinds");
    for (let i: uint32 = 0; i < count(names); i += 1) append<string>(list, lower(at(names, i)));
    return move(list);
}

// What the command line decides.
export class Request {
    readonly source: string;
    readonly target: string;
    readonly base: string;          // empty to use the one of the site
    readonly themes: string;
    readonly standard: string;      // the folder of the layouts that come with Tsumo
    readonly environment: string;
    readonly server: boolean;       // made to be looked at while it is written
    readonly drafts: boolean;
    readonly future: boolean;
    readonly now: int64;            // in seconds since 1970

    constructor(options: Table, now: int64) {
        this.source = textIn(options, "source");
        this.target = textIn(options, "target");
        this.standard = textIn(options, "standard");
        this.base = textIn(options, "base");
        this.themes = textIn(options, "themes");
        const environment = textIn(options, "environment");
        this.environment = environment === "" ? "production" : environment;
        this.server = flagIn(options, "server");
        this.drafts = flagIn(options, "drafts");
        this.future = flagIn(options, "future");
        this.now = now;
    }
}

// A kind of term, such as tags: one page has a tag, the site has tags.
export class Taxonomy {
    readonly one: string;
    readonly many: string;
    constructor(one: string, many: string) { this.one = one; this.many = many; }
}

export class Config {
    readonly table: Shared<Table>;
    readonly params: Shared<Table>;
    readonly title: string;
    readonly base: string;
    readonly language: string;
    readonly copyright: string;
    readonly content: string;
    readonly theme: string;
    readonly taxonomies: List<Taxonomy>;
    private readonly disabled: List<string>;

    constructor(table: owned<Shared<Table>>, base: string) {
        const values: borrow<Table> = table.value;
        const address = base === "" ? textIn(values, "baseURL") : base;
        const language = textIn(values, "languageCode");
        const locale = textIn(values, "locale");
        const content = textIn(values, "contentDir");
        this.title = textIn(values, "title");
        this.base = address === "" || endsWith(address, "/") ? address : concat(address, "/");
        this.language = locale !== "" ? locale : language !== "" ? language : "en";
        this.copyright = textIn(values, "copyright");
        this.content = content === "" ? "content" : content;
        this.theme = textIn(values, "theme");
        this.params = tableIn(values, "params") ?? new Shared<Table>(new Table(true));
        this.taxonomies = taxonomiesOf(values);
        this.disabled = disabledIn(values);
        this.table = move(table);
    }

    makes(kind: string): boolean {
        for (let i: uint32 = 0; i < count(this.disabled); i += 1) if (at(this.disabled, i) === kind) return false;
        return true;
    }

    // Follows names separated by dots.
    setting(path: string): Value {
        let value: Value = copy(this.table);
        const names = split(path, ".");
        for (let i: uint32 = 0; i < count(names); i += 1) {
            if (!is<Shared<Table>>(value)) return null;
            const next = value.value.get(at(names, i));
            value = move(next);
        }
        return move(value);
    }

    flag(path: string, usual: boolean): boolean {
        const value = this.setting(path);
        return is<boolean>(value) ? value : usual;
    }
}

function configFile(folder: string): string | null {
    for (let kind: uint32 = 0; kind < 2; kind += 1) {
        for (let ending: uint32 = 0; ending < 4; ending += 1) {
            const name = concat(kind === 0 ? "hugo" : "config", ending === 0 ? ".toml" : ending === 1 ? ".yaml" : ending === 2 ? ".yml" : ".json");
            const path = joinPath(folder, name);
            if (isFile(path)) return path;
        }
    }
    return null;
}

function tableFrom(path: string): Shared<Table> {
    const value = folded(readData(path, formatOf(path) ?? "json"));
    if (value === null) return new Shared<Table>(new Table(true));
    if (!is<Shared<Table>>(value)) throw new Error(concat(path, ": a configuration has to be a table"));
    return copy(value);
}

// Settings come from one file, and from `config/_default`, where the name of a
// file is the name of its setting.
export function readConfig(request: Request): Config {
    let table = new Table(true);
    const folder = joinPath(request.source, "config/_default");
    const main = configFile(request.source) ?? configFile(folder);
    if (main !== null) {
        const read = tableFrom(main);
        for (let i: uint32 = 0; i < read.value.size(); i += 1) table.set(read.value.name(i), copy(read.value.value(i)));
    }
    const files = openFolder(folder);
    for (let i: uint32 = 0; i < fileCount(files); i += 1) {
        const name = fileName(files, i);
        const setting = withoutEnding(name);
        if (setting === "hugo" || setting === "config" || formatOf(name) === null) continue;
        table.set(setting, tableFrom(joinPath(folder, name)));
    }
    return new Config(new Shared<Table>(move(table)), request.base);
}

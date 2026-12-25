// The settings of a site, from the command line and its files.
import { flagIn, folded, formatOf, readData, tableIn, textIn, textsIn } from "../../data/read";
import { filesBelow, isFile } from "../../files/files";
import { endsWith, joinPath, split, withoutEnding } from "../../files/paths";
import { show } from "../../format/show";
import { Table, type Value } from "../../values/value";

function taxonomiesOf(table: Table): Taxonomy[] {
    let list: Taxonomy[] = [];
    const chosen = tableIn(table, "taxonomies");
    if (chosen === null) {
        list.add(new Taxonomy("category", "categories"));
        list.add(new Taxonomy("tag", "tags"));
    } else {
        const names = chosen.value.names();
        for (let i: uint32 = 0; i < names.count; i += 1) {
            const name = names[i];
            const many = show(chosen.value.value(name)).lower();
            list.add(new Taxonomy(name, many));
        }
    }
    return move(list);
}

function disabledIn(table: Table): string[] {
    let list: string[] = [];
    const names = textsIn(table, "disableKinds");
    for (let i: uint32 = 0; i < names.count; i += 1) list.add(names[i].lower());
    return move(list);
}

// What the command line decides.
export class Request {
    readonly source: string;
    readonly target: string;
    readonly standard: string;      // the folder of the layouts that come with Tsumo
    readonly now: int64;            // in seconds since 1970
    base: string;                   // empty to use the one of the site
    themes: string;                 // empty for the folder themes of the site
    environment: string;
    server: boolean;                // made to be looked at while it is written
    drafts: boolean;
    future: boolean;

    constructor(source: string, target: string, standard: string, now: int64) {
        this.source = source;
        this.target = target;
        this.standard = standard;
        this.now = now;
        this.base = "";
        this.themes = "";
        this.environment = "production";
        this.server = false;
        this.drafts = false;
        this.future = false;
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
    readonly taxonomies: Taxonomy[];
    private readonly disabled: string[];

    constructor(table: owned<Shared<Table>>, base: string) {
        const values: borrow<Table> = table.value;
        const address = base === "" ? textIn(values, "baseURL") : base;
        const language = textIn(values, "languageCode");
        const locale = textIn(values, "locale");
        const content = textIn(values, "contentDir");
        this.title = textIn(values, "title");
        this.base = address === "" || endsWith(address, "/") ? address : address + "/";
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
        for (let i: uint32 = 0; i < this.disabled.count; i += 1) {
            if (this.disabled[i] === kind) return false;
        }
        return true;
    }

    // Follows names separated by dots.
    setting(path: string): Value {
        let value: Value = copy(this.table);
        const names = split(path, ".");
        for (let i: uint32 = 0; i < names.count; i += 1) {
            if (!is<Shared<Table>>(value)) return null;
            const next = value.value.get(names[i]);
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
            const start = kind === 0 ? "hugo" : "config";
            const endingText = ending === 0 ? ".toml" : ending === 1 ? ".yaml" : ending === 2 ? ".yml" : ".json";
            const path = joinPath(folder, start + endingText);
            if (isFile(path)) return path;
        }
    }
    return null;
}

function tableFrom(path: string): Shared<Table> {
    const value = folded(readData(path, formatOf(path) ?? "json"));
    if (value === null) return new Shared<Table>(new Table(true));
    if (!is<Shared<Table>>(value)) throw new Error(path + ": a configuration has to be a table");
    return copy(value);
}

// Settings come from one file, and from `config/_default`, where the name of a
// file is the name of its setting. A folder without them is not a site.
export function readConfig(request: Request): Config {
    let table = new Table(true);
    const folder = joinPath(request.source, "config/_default");
    const main = configFile(request.source) ?? configFile(folder);
    if (main !== null) {
        const read = tableFrom(main);
        const names = read.value.names();
        for (let i: uint32 = 0; i < names.count; i += 1) {
            const name = names[i];
            table.set(name, copy(read.value.value(name)));
        }
    }
    const files = filesBelow(folder);
    let found = main !== null;
    for (let i: uint32 = 0; i < files.count; i += 1) {
        const name = files[i];
        const setting = withoutEnding(name);
        if (setting === "hugo" || setting === "config" || formatOf(name) === null) continue;
        table.set(setting, tableFrom(joinPath(folder, name)));
        found = true;
    }
    if (!found) throw new Error(`There is no site in ${request.source}: it has no hugo.toml and no settings in config/_default`);
    return new Config(new Shared<Table>(move(table)), request.base);
}

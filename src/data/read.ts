// Reads data files and looks up their values.
import { filesBelow, readText } from "../files/files";
import { endsWith, joinPath } from "../files/paths";
import { Source } from "../text/source";
import { textOf } from "../format/show";
import { type Items, itemsOf, Table, tableOf, type Value } from "../values/value";
import { Moment, noTime, parseTime } from "../text/time";
import { parseJson } from "./json";
import { parseToml } from "./toml";
import { parseYaml } from "./yaml";

export function parseData(format: string, source: Source): Value {
    if (format === "yaml" || format === "yml") return parseYaml(source);
    return format === "toml" ? parseToml(source) : parseJson(source);
}

// The format that the name of a file promises, or null.
export function formatOf(name: string): string | null {
    if (endsWith(name, ".toml")) return "toml";
    if (endsWith(name, ".yaml") || endsWith(name, ".yml")) return "yaml";
    return endsWith(name, ".json") ? "json" : null;
}

export function readData(path: string, format: string): Value {
    return parseData(format, new Source(path, readText(path), 1));
}

// The same value with names that are found in upper and lower case.
export function folded(value: Value): Value {
    if (is<Shared<Table>>(value)) {
        let table = new Table(true);
        for (const name of value.value.names()) {
            table.set(name, folded(value.value.value(name)));
        }
        return tableOf(move(table));
    }
    if (is<Shared<Items>>(value)) {
        let values: Value[] = [];
        for (const item of value.value.values) values.add(folded(item));
        return itemsOf(move(values));
    }
    return copy(value);
}

export function textIn(table: Table, name: string): string {
    return textOf(table.get(name));
}

export function flagIn(table: Table, name: string): boolean {
    const value = table.get(name);
    if (is<boolean>(value)) return value;
    if (is<string>(value)) return value === "true";
    return false;
}

export function integerIn(table: Table, name: string): int64 {
    const value = table.get(name);
    if (is<int64>(value)) return value;
    if (is<float64>(value)) return int64(value);
    return 0;
}

export function tableIn(table: Table, name: string): Shared<Table> | null {
    const value = table.get(name);
    if (is<Shared<Table>>(value)) return copy(value);
    return null;
}

// One text or a list of them.
export function textsIn(table: Table, name: string): string[] {
    let texts: string[] = [];
    const value = table.get(name);
    if (is<Shared<Items>>(value)) {
        for (const item of value.value.values) texts.add(textOf(item));
    } else if (value !== null) {
        const text = textOf(value);
        if (!text.isEmpty) texts.add(text);
    }
    return move(texts);
}

export function timeIn(table: Table, name: string): Moment {
    const value = table.get(name);
    if (is<Moment>(value)) return value;
    if (is<string>(value)) return parseTime(value) ?? noTime();
    return noTime();
}

// The files of a folder as one table: `team/people.yaml` is `team.people`.
export function readFolder(root: string, prefix: string): Table {
    let table = new Table(false);
    let last = "";
    for (const name of filesBelow(root)) {
        let start = name.start;
        if (prefix !== "") {
            const behind = start.after(prefix);
            if (behind === null) continue;
            start = behind;
        }
        const rest = name.slice(start);
        const slash = rest.find("/");
        if (slash !== null) {
            const inner = rest.slice(rest.start, slash);
            if (inner !== last) {
                table.set(inner, tableOf(readFolder(root, prefix + inner + "/")));
            }
            last = inner;
            continue;
        }
        const format = formatOf(rest);
        if (format === null) continue;
        const dot = rest.find(".") ?? rest.end;
        table.set(rest.slice(rest.start, dot), readData(joinPath(root, name), format));
    }
    return move(table);
}

import type { Shared } from "tsonic/resources";
import { append, at, count, createList, type List } from "../native/list.js";
import { fileCount, fileName, openFolder, readText } from "../native/files.js";
import { concat, find, length, slice, startsAt } from "../native/text.js";
import { endsWith, joinPath } from "../paths.js";
import { Source } from "../source.js";
import { show } from "../template/show.js";
import { type Items, itemsOf, Table, tableOf, type Value } from "../template/value.js";
import { Moment, noTime, parseTime } from "../time.js";
import { parseJson } from "./json.js";
import { parseToml } from "./toml.js";
import { parseYaml } from "./yaml.js";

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

export function readData(path: string, format: string): Value { return parseData(format, new Source(path, readText(path), 1)); }

// The same value with names that are found in upper and lower case.
export function folded(value: Value): Value {
    if (is<Shared<Table>>(value)) {
        let table = new Table(true);
        for (let i: uint32 = 0; i < value.value.size(); i += 1) table.set(value.value.name(i), folded(value.value.value(i)));
        return tableOf(move(table));
    }
    if (is<Shared<Items>>(value)) {
        let values = createList<Value>();
        for (let i: uint32 = 0; i < count(value.value.values); i += 1) append<Value>(values, folded(at(value.value.values, i)));
        return itemsOf(move(values));
    }
    return copy(value);
}

export function textIn(table: Table, name: string): string { return show(table.get(name)); }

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
export function textsIn(table: Table, name: string): List<string> {
    let texts = createList<string>();
    const value = table.get(name);
    if (is<Shared<Items>>(value)) {
        for (let i: uint32 = 0; i < count(value.value.values); i += 1) append<string>(texts, show(at(value.value.values, i)));
    } else if (value !== null && show(value) !== "") append<string>(texts, show(value));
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
    const folder = openFolder(root);
    let last = "";
    for (let i: uint32 = 0; i < fileCount(folder); i += 1) {
        const name = fileName(folder, i);
        if (prefix !== "" && !startsAt(name, prefix, 0)) continue;
        const rest = slice(name, length(prefix), length(name));
        const slash = find(rest, "/", 0);
        if (slash !== null) {
            const inner = slice(rest, 0, slash);
            if (inner !== last) table.set(inner, tableOf(readFolder(root, concat(concat(prefix, inner), "/"))));
            last = inner;
            continue;
        }
        const format = formatOf(rest);
        if (format === null) continue;
        const dot = find(rest, ".", 0) ?? length(rest);
        table.set(slice(rest, 0, dot), readData(joinPath(root, name), format));
    }
    return move(table);
}

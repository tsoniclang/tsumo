import { pathEnd } from "../addresses.js";
import { at, count } from "../native/list.js";
import { isFile, readText } from "../native/files.js";
import { builder, codeAt, concat, find, finish, length, put, slice, startsAt } from "../native/text.js";
import { endingOf, endsWith, folderOf, follow, joinPath, lastName, withoutEnding } from "../paths.js";
import { encodeAddress } from "../template/escape.js";
import type { Operations } from "../template/operations.js";
import type { Arguments } from "../template/run.js";
import { show } from "../template/show.js";
import { Table, tableOf, type Value } from "../template/value.js";
import { replaceText } from "./text.js";

// Joins parts with one slash between them and resolves dots.
function joined(input: Arguments): string {
    let output = builder();
    for (let i: uint32 = 0; i < input.size(); i += 1) {
        if (input.text(i) === "") continue;
        if (i !== 0) put(output, "/");
        put(output, input.text(i));
    }
    return cleaned(finish(output));
}

function cleaned(path: string): string {
    const whole = startsAt(path, "/", 0);
    const inner = follow("", path) ?? path;
    return whole ? concat("/", inner) : inner === "" ? "." : inner;
}

function folder(path: string): string {
    const outer = folderOf(path);
    return outer !== "" ? outer : startsAt(path, "/", 0) ? "/" : ".";
}

function ending(path: string): string {
    const name = endingOf(path);
    return name === "" ? "" : concat(".", name);
}

// Joins an address and more parts of its path.
function joinedAddress(input: mut<Arguments>): Value {
    const first = input.text(0);
    const scheme = find(first, "://", 0);
    if (scheme === null) return joined(input);
    let output = builder();
    put(output, slice(first, scheme + 3, length(first)));
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        put(output, "/");
        put(output, input.text(i));
    }
    const text = finish(output);
    const path = concat(slice(first, 0, scheme + 3), follow("", text) ?? text);
    const last = input.text(input.size() - 1);
    return endsWith(last, "/") ? concat(path, "/") : path;
}

function parsed(input: mut<Arguments>): Value {
    const address = input.text(0);
    const end = pathEnd(address);
    const mark = find(address, "#", 0);
    const colon = find(address, ":", 0);
    const absolute = colon !== null && colon !== 0 && (find(address, "/", 0) ?? end) > colon && colon < end;
    const start = absolute && colon !== null ? colon + 1 : uint32(0);
    const hosted = startsAt(address, "//", start);
    const slash = hosted ? find(address, "/", start + 2) : start;
    const path = slash === null || slash > end ? end : slash;
    const host = hosted ? slice(address, start + 2, path) : "";
    const port = find(host, ":", 0);
    const query = codeAt(address, end) === 63 ? slice(address, end + 1, mark ?? length(address)) : "";
    let table = new Table(false);
    table.set("IsAbs", absolute);
    table.set("Scheme", absolute ? slice(address, 0, start - 1) : "");
    table.set("Host", host);
    table.set("Hostname", slice(host, 0, port ?? length(host)));
    table.set("Port", port === null ? "" : slice(host, port + 1, length(host)));
    table.set("Path", slice(address, path, end));
    table.set("RawQuery", query);
    table.set("Fragment", mark === null ? "" : slice(address, mark + 1, length(address)));
    table.set("String", address);
    return tableOf(move(table));
}

// Forms write a space as a plus sign.
function formText(text: string): string { return replaceText(encodeAddress(text, false, true), "%20", "+", -1); }

// `querify "a" 1 "b" 2` or `querify (dict "a" 1)` gives `a=1&b=2`.
function query(input: mut<Arguments>): Value {
    let table = new Table(false);
    if (input.size() === 1) {
        const given = input.table(0);
        for (let i: uint32 = 0; i < given.value.size(); i += 1) table.set(given.value.name(i), copy(given.value.value(i)));
    } else {
        if (input.size() % 2 !== 0) input.fail("every name needs a value");
        for (let i: uint32 = 0; i < input.size(); i += 2) table.set(input.text(i), input.value(i + 1));
    }
    let output = builder();
    const order = table.order();
    for (let i: uint32 = 0; i < count(order); i += 1) {
        if (i !== 0) put(output, "&");
        put(output, formText(table.name(at(order, i))));
        put(output, "=");
        put(output, formText(show(table.value(at(order, i)))));
    }
    return finish(output);
}

// The place of a file of the site. Templates cannot read anything else.
function fileOf(input: Arguments): string {
    const path = follow("", input.text(0));
    if (path === null) input.fail("this path leads out of the site");
    return joinPath(input.templates.root, path);
}

function readFile(input: mut<Arguments>): Value {
    const path = fileOf(input);
    if (!isFile(path)) input.fail(concat("there is no file ", input.text(0)));
    return readText(path);
}

export function addPaths(operations: mut<Operations>, many: uint32): void {
    operations.add("path.Join", 1, many, (input: mut<Arguments>): Value => joined(input));
    operations.add("path.Clean", 1, 1, (input: mut<Arguments>): Value => cleaned(input.text(0)));
    operations.add("path.Base", 1, 1, (input: mut<Arguments>): Value => lastName(input.text(0)));
    operations.add("path.BaseName", 1, 1, (input: mut<Arguments>): Value => withoutEnding(lastName(input.text(0))));
    operations.add("path.Dir", 1, 1, (input: mut<Arguments>): Value => folder(input.text(0)));
    operations.add("path.Ext", 1, 1, (input: mut<Arguments>): Value => ending(input.text(0)));
    operations.add("urls.JoinPath", 1, many, joinedAddress);
    operations.add("urls.Parse", 1, 1, parsed);
    operations.add("querify collections.Querify", 1, many, query);
    operations.add("readFile os.ReadFile", 1, 1, readFile);
    operations.add("fileExists os.FileExists", 1, 1, (input: mut<Arguments>): Value => isFile(fileOf(input)));
}

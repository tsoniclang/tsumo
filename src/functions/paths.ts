// Template functions for paths, addresses, queries and files of the site.
import { Address } from "../format/addresses";
import { decodeUrl } from "../text/encoding";
import { isFile, readText } from "../files/files";
import { cleanPath, endsWith, follow, joinPath, lastName } from "../files/paths";
import { encodeAddress } from "../format/escape";
import { Entry, type Operations } from "../values/operations";
import type { Arguments } from "../values/arguments";
import { argumentText, textOf } from "../format/show";
import { Table, tableOf, type Value } from "../values/value";
import { replaceText } from "./text";

function joined(parts: string[]): string {
    let names: string[] = [];
    for (const part of parts) if (part !== "") names.add(part);
    return names.count === 0 ? "" : cleanPath(names.join("/"));
}

function textsOf(input: Arguments): string[] {
    let texts: string[] = [];
    for (let i: uint32 = 0; i < input.size(); i += 1) texts.add(argumentText(input, i));
    return move(texts);
}

function folder(path: string): string {
    const slash = path.findLast("/");
    const after = slash === null ? null : slash.after("/");
    return cleanPath(after === null ? "" : path.slice(path.start, after));
}

function base(path: string): string {
    if (path === "") return ".";
    let end = path.end;
    while (true) {
        const before = end.previous();
        if (before === null) return "/";
        if ((before.code ?? 0) !== "/".code) break;
        end = before;
    }
    return lastName(path.slice(path.start, end));
}

// The last dot of a path and what follows it, unless a slash follows.
function ending(path: string): string {
    const name = lastName(path);
    const dot = name.findLast(".");
    return dot === null ? "" : name.slice(dot);
}

function baseName(path: string): string {
    const name = base(path);
    const end = ending(path);
    const dot = end === "" ? null : name.findLast(".");
    return dot === null ? name : name.slice(name.start, dot);
}

// The parts go behind the path of the address, and its query and fragment stay behind them.
function joinedAddress(input: mut<Arguments>): Value {
    const text = argumentText(input, 0);
    const address = new Address(text);
    if (address.opaque !== "") return text;
    // A relative path is joined as if it had a slash, so no `..` leads out of it.
    const relative = !address.path.startsWith("/");
    let parts = textsOf(input);
    parts[0] = relative ? "/" + address.path : address.path;
    const whole = joined(parts);
    let path = relative ? whole.slice(whole.start.after("/") ?? whole.start) : whole;
    if (endsWith(parts[parts.count - 1], "/") && !endsWith(path, "/")) path = path + "/";
    if (relative && address.front !== "" && path !== "" && !path.startsWith("/")) path = "/" + path;
    if (decodeUrl(path) === null) input.fail("the address has a wrong escape");
    const kept = encodeAddress(path, true, true).split("?").join("%3F").split("#").join("%23");
    return address.front + kept + address.back;
}

function parsed(input: mut<Arguments>): Value {
    const text = argumentText(input, 0);
    const address = new Address(text);
    const path = decodeUrl(address.path);
    const fragment = decodeUrl(address.fragment);
    if (path === null || fragment === null) input.fail("the address has a wrong escape");
    let table = new Table(false);
    table.set("IsAbs", address.scheme !== "");
    table.set("Scheme", address.scheme);
    table.set("Opaque", address.opaque);
    table.set("Host", address.host);
    table.set("Hostname", address.hostName());
    table.set("Port", address.port());
    table.set("Path", path);
    table.set("RawQuery", address.query);
    table.set("Fragment", fragment);
    table.set("String", text);
    return tableOf(move(table));
}

// Forms write a space as a plus sign.
function formText(text: string): string {
    return replaceText(encodeAddress(text, false, true), "%20", "+", -1);
}

function query(input: mut<Arguments>): Value {
    let table = new Table(false);
    if (input.size() === 1) {
        const given = input.table(0);
        for (const name of given.value.names()) {
            table.set(name, given.value.get(name));
        }
    } else {
        if (input.size() % 2 !== 0) input.fail("every name needs a value");
        for (let i: uint32 = 0; i < input.size(); i += 2) {
            table.set(argumentText(input, i), input.value(i + 1));
        }
    }
    let parts: string[] = [];
    let first = true;
    for (const name of table.names()) {
        if (!first) parts.add("&");
        first = false;
        parts.add(formText(name));
        parts.add("=");
        parts.add(formText(textOf(table.value(name))));
    }
    return parts.join("");
}

// The place of a file of the site. Templates cannot read anything else.
function fileOf(input: Arguments): string {
    const path = follow("", argumentText(input, 0));
    if (path === null) input.fail("this path leads out of the site");
    return joinPath(input.templates.root, path);
}

function readFile(input: mut<Arguments>): Value {
    const path = fileOf(input);
    if (!isFile(path)) input.fail("there is no file " + argumentText(input, 0));
    return readText(path);
}

export function addPaths(operations: mut<Operations>, many: uint32): void {
    operations.entries.add(new Entry("path.Join", 1, many, (input: mut<Arguments>): Value => joined(textsOf(input))));
    operations.entries.add(new Entry("path.Clean", 1, 1, (input: mut<Arguments>): Value => cleanPath(argumentText(input, 0))));
    operations.entries.add(new Entry("path.Base", 1, 1, (input: mut<Arguments>): Value => base(argumentText(input, 0))));
    operations.entries.add(new Entry("path.BaseName", 1, 1, (input: mut<Arguments>): Value => baseName(argumentText(input, 0))));
    operations.entries.add(new Entry("path.Dir", 1, 1, (input: mut<Arguments>): Value => folder(argumentText(input, 0))));
    operations.entries.add(new Entry("path.Ext", 1, 1, (input: mut<Arguments>): Value => ending(argumentText(input, 0))));
    operations.entries.add(new Entry("urls.JoinPath", 1, many, joinedAddress));
    operations.entries.add(new Entry("urls.Parse", 1, 1, parsed));
    operations.entries.add(new Entry("querify collections.Querify", 1, many, query));
    operations.entries.add(new Entry("readFile os.ReadFile", 1, 1, readFile));
    operations.entries.add(new Entry("fileExists os.FileExists", 1, 1,
        (input: mut<Arguments>): Value => isFile(fileOf(input))));
}

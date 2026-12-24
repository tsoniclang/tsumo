// Template functions for paths, addresses, queries and files of the site.
import { pathEnd } from "../addresses";
import { isFile, readText } from "../files";
import { endingOf, endsWith, folderOf, follow, joinPath, lastName, withoutEnding } from "../paths";
import { encodeAddress } from "../template/escape";
import { Entry, type Operations } from "../template/operations";
import type { Arguments } from "../template/run";
import { textOf } from "../template/show";
import { Table, tableOf, type Value } from "../template/value";
import { replaceText } from "./text";

function joined(input: Arguments): string {
    let parts: string[] = [];
    for (let i: uint32 = 0; i < input.size(); i += 1) {
        const part = input.text(i);
        if (part === "") continue;
        if (i !== 0) parts.add("/");
        parts.add(part);
    }
    return cleaned(parts.join(""));
}

function cleaned(path: string): string {
    const whole = path.start.after("/") !== null;
    const inner = follow("", path) ?? path;
    return whole ? "/" + inner : inner === "" ? "." : inner;
}

function folder(path: string): string {
    const outer = folderOf(path);
    const whole = path.start.after("/") !== null;
    return outer !== "" ? outer : (whole ? "/" : ".");
}

function ending(path: string): string {
    const name = endingOf(path);
    return name === "" ? "" : "." + name;
}

function joinedAddress(input: mut<Arguments>): Value {
    const first = input.text(0);
    const scheme = first.find("://");
    if (scheme === null) return joined(input);
    const rest = scheme.after("://");
    if (rest === null) return joined(input);
    let parts: string[] = [];
    parts.add(first.slice(rest));
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        parts.add("/");
        parts.add(input.text(i));
    }
    const text = parts.join("");
    const path = first.slice(first.start, rest) + (follow("", text) ?? text);
    const last = input.text(input.size() - 1);
    return endsWith(last, "/") ? path + "/" : path;
}

function parsed(input: mut<Arguments>): Value {
    const address = input.text(0);
    const end = pathEnd(address);
    const mark = address.find("#");
    const colon = address.find(":");
    const firstSlash = address.find("/") ?? end;
    const absolute = colon !== null && colon !== address.start && firstSlash > colon && colon < end;
    const start = absolute && colon !== null ? (colon.after(":") ?? address.start) : address.start;
    const afterHost = start.after("//");
    const slash = afterHost !== null ? address.find("/", afterHost) : start;
    const path = slash === null || slash > end ? end : slash;
    const host = afterHost !== null ? address.slice(afterHost, path) : "";
    const port = host.find(":");
    const queryStart = (end.code ?? 0) === "?".code ? end.after("?") : null;
    const query = queryStart === null ? "" : address.slice(queryStart, mark ?? address.end);
    let table = new Table(false);
    table.set("IsAbs", absolute);
    table.set("Scheme", absolute && colon !== null ? address.slice(address.start, colon) : "");
    table.set("Host", host);
    table.set("Hostname", host.slice(host.start, port ?? host.end));
    const portStart = port === null ? null : port.after(":");
    table.set("Port", portStart === null ? "" : host.slice(portStart));
    table.set("Path", address.slice(path, end));
    table.set("RawQuery", query);
    const markStart = mark === null ? null : mark.after("#");
    table.set("Fragment", markStart === null ? "" : address.slice(markStart));
    table.set("String", address);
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
            table.set(input.text(i), input.value(i + 1));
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
    const path = follow("", input.text(0));
    if (path === null) input.fail("this path leads out of the site");
    return joinPath(input.templates.root, path);
}

function readFile(input: mut<Arguments>): Value {
    const path = fileOf(input);
    if (!isFile(path)) input.fail("there is no file " + input.text(0));
    return readText(path);
}

export function addPaths(operations: mut<Operations>, many: uint32): void {
    operations.entries.add(new Entry("path.Join", 1, many, (input: mut<Arguments>): Value => joined(input)));
    operations.entries.add(new Entry("path.Clean", 1, 1, (input: mut<Arguments>): Value => cleaned(input.text(0))));
    operations.entries.add(new Entry("path.Base", 1, 1, (input: mut<Arguments>): Value => lastName(input.text(0))));
    operations.entries.add(new Entry("path.BaseName", 1, 1,
        (input: mut<Arguments>): Value => withoutEnding(lastName(input.text(0)))));
    operations.entries.add(new Entry("path.Dir", 1, 1, (input: mut<Arguments>): Value => folder(input.text(0))));
    operations.entries.add(new Entry("path.Ext", 1, 1, (input: mut<Arguments>): Value => ending(input.text(0))));
    operations.entries.add(new Entry("urls.JoinPath", 1, many, joinedAddress));
    operations.entries.add(new Entry("urls.Parse", 1, 1, parsed));
    operations.entries.add(new Entry("querify collections.Querify", 1, many, query));
    operations.entries.add(new Entry("readFile os.ReadFile", 1, 1, readFile));
    operations.entries.add(new Entry("fileExists os.FileExists", 1, 1,
        (input: mut<Arguments>): Value => isFile(fileOf(input))));
}

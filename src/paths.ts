import { append, at, count, createList, type List, pop } from "./native/list.js";
import { builder, codeAt, concat, find, finish, length, lower, put, slice, startsAt } from "./native/text.js";

// Paths use a slash between names on every system.

export function endsWith(text: string, part: string): boolean {
    return length(text) >= length(part) && startsAt(text, part, length(text) - length(part));
}

export function joinPath(folder: string, name: string): string {
    if (folder === "" || startsAt(name, "/", 0)) return name;
    return concat(endsWith(folder, "/") ? folder : concat(folder, "/"), name);
}

function lastSlash(path: string): uint32 | null {
    for (let i = length(path); i > 0; i -= 1) if (codeAt(path, i - 1) === 47) return i - 1;
    return null;
}

export function folderOf(path: string): string {
    const slash = lastSlash(path);
    return slash === null ? "" : slice(path, 0, slash);
}

export function lastName(path: string): string {
    const slash = lastSlash(path);
    return slash === null ? path : slice(path, slash + 1, length(path));
}

export function withoutEnding(name: string): string {
    for (let i = length(name); i > 1; i -= 1) {
        if (codeAt(name, i - 1) === 47) return name;
        if (codeAt(name, i - 1) === 46) return slice(name, 0, i - 1);
    }
    return name;
}

export function endingOf(name: string): string {
    const plain = withoutEnding(name);
    return length(plain) === length(name) ? "" : slice(name, length(plain) + 1, length(name));
}

export function firstName(path: string): string { return slice(path, 0, find(path, "/", 0) ?? length(path)); }

export function isMarkdown(name: string): boolean {
    const text = lower(name);
    return endsWith(text, ".md") || endsWith(text, ".markdown");
}

export function split(text: string, part: string): List<string> {
    let parts = createList<string>();
    let start: uint32 = 0;
    while (true) {
        const end = find(text, part, start);
        if (end === null) break;
        append<string>(parts, slice(text, start, end));
        start = end + length(part);
    }
    append<string>(parts, slice(text, start, length(text)));
    return move(parts);
}

// Follows a relative path from a folder. Null if it leads out of the root.
export function follow(folder: string, path: string): string | null {
    let names = createList<string>();
    const all = split(startsAt(path, "/", 0) ? path : joinPath(folder, path), "/");
    for (let i: uint32 = 0; i < count(all); i += 1) {
        const name = at(all, i);
        if (name === "" || name === ".") continue;
        if (name !== "..") append<string>(names, name);
        else if (count(names) === 0) return null;
        else pop<string>(names);
    }
    let output = builder();
    for (let i: uint32 = 0; i < count(names); i += 1) {
        if (i !== 0) put(output, "/");
        put(output, at(names, i));
    }
    return finish(output);
}

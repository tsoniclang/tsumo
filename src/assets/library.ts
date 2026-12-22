import { createIndex, type Index, insert, lookup } from "../native/index.js";
import { append, at, count, createList, type List } from "../native/list.js";
import { fileCount, fileName, openFolder } from "../native/files.js";
import { codeAt, find, length, lower, slice, startsAt } from "../native/text.js";
import { joinPath } from "../paths.js";

class Asset {
    readonly name: string;
    readonly path: string;
    constructor(name: string, path: string) { this.name = name; this.path = path; }
}

function matchesFrom(pattern: string, start: uint32, name: string, position: uint32): boolean {
    let i = start;
    let place = position;
    while (i < length(pattern)) {
        const code = codeAt(pattern, i);
        if (code === 42) {
            const deep = startsAt(pattern, "**", i);
            const next = deep ? (startsAt(pattern, "**/", i) ? i + 3 : i + 2) : i + 1;
            for (let end = place; end <= length(name); end += 1) {
                if (matchesFrom(pattern, next, name, end)) return true;
                if (!deep && codeAt(name, end) === 47) return false;
            }
            return false;
        }
        if (code === 123) return matchesOne(pattern, i, name, place);
        if (place >= length(name) || (code !== 63 && code !== codeAt(name, place))) return false;
        i += 1;
        place += 1;
    }
    return place === length(name);
}

// `{png,jpg}` stands for one of its parts.
function matchesOne(pattern: string, start: uint32, name: string, position: uint32): boolean {
    const close = find(pattern, "}", start);
    if (close === null) return false;
    let from = start + 1;
    while (from <= close) {
        const comma = find(pattern, ",", from);
        const end = comma === null || comma > close ? close : comma;
        const part = slice(pattern, from, end);
        if (startsAt(name, part, position) && matchesFrom(pattern, close + 1, name, position + length(part))) return true;
        from = end + 1;
    }
    return false;
}

// Whether a name fits a pattern such as `images/*.{png,jpg}` or `**.css`.
export function matchesName(pattern: string, name: string): boolean { return matchesFrom(lower(pattern), 0, lower(name), 0); }

// The files in the `assets` folders of a site and its theme.
export class Assets {
    private files: List<Asset>;
    private index: Index;

    constructor() {
        this.files = createList<Asset>();
        this.index = createIndex();
    }

    // Files that were added before keep their names.
    add(this: mut<Assets>, root: string): void {
        const folder = openFolder(root);
        for (let i: uint32 = 0; i < fileCount(folder); i += 1) {
            const name = fileName(folder, i);
            if (insert(this.index, name, count(this.files))) append<Asset>(this.files, new Asset(name, joinPath(root, name)));
        }
    }

    size(): uint32 { return count(this.files); }
    name(position: uint32): string { return at(this.files, position).name; }
    path(position: uint32): string { return at(this.files, position).path; }
    find(name: string): uint32 | null { return lookup(this.index, startsAt(name, "/", 0) ? slice(name, 1, length(name)) : name); }
}

// Files in the assets folders of a site and matching their names.

import { filesBelow } from "../files/files";
import { joinPath } from "../files/paths";

class Asset {
    readonly name: string;
    readonly path: string;

    constructor(name: string, path: string) {
        this.name = name;
        this.path = path;
    }
}

function matchesFrom(pattern: string, at: Position, name: string, place: Position): boolean {
    let p = at;
    let n = place;
    while (p < pattern.end) {
        const code = p.code;
        if (code === null) return false;
        if (code === "*".code) return matchesStar(pattern, p, name, n);
        if (code === "{".code) return matchesOne(pattern, p, name, n);
        if (n === name.end) return false;
        const nameCode = n.code;
        if (nameCode === null) return false;
        if (code !== "?".code && code !== nameCode) return false;
        const nextP = p.next();
        const nextN = n.next();
        if (nextP === null || nextN === null) return false;
        p = nextP;
        n = nextN;
    }
    return n === name.end;
}

function matchesStar(pattern: string, star: Position, name: string, place: Position): boolean {
    const deepEnd = star.after("**");
    const deep = deepEnd !== null;
    const next = star.after("**/") ?? deepEnd ?? star.after("*");
    if (next === null) return false;
    let end = place;
    while (true) {
        if (matchesFrom(pattern, next, name, end)) return true;
        if (!deep && end.after("/") !== null) return false;
        if (end === name.end) return false;
        const following = end.next();
        if (following === null) return false;
        end = following;
    }
}

// `{png,jpg}` stands for one of its parts.
function matchesOne(pattern: string, start: Position, name: string, position: Position): boolean {
    const afterBrace = start.next();
    if (afterBrace === null) return false;
    const close = pattern.find("}", afterBrace);
    if (close === null) return false;
    const afterClose = close.next();
    if (afterClose === null) return false;
    let from = afterBrace;
    while (from === close || from < close) {
        const comma = pattern.find(",", from);
        const end = comma === null || close < comma ? close : comma;
        const part = pattern.slice(from, end);
        const nextName = position.after(part);
        if (nextName !== null && matchesFrom(pattern, afterClose, name, nextName)) return true;
        const following = end.next();
        if (following === null) return false;
        from = following;
    }
    return false;
}

// Whether a name fits a pattern such as `images/*.{png,jpg}` or `**.css`.
export function matchesName(pattern: string, name: string): boolean {
    const lowerPattern = pattern.lower();
    const lowerName = name.lower();
    return matchesFrom(lowerPattern, lowerPattern.start, lowerName, lowerName.start);
}

// The files in the `assets` folders of a site and its theme.
export class Assets {
    private files: Asset[];
    private index: Map<string, uint32>;

    constructor() {
        this.files = [];
        this.index = new Map<string, uint32>();
    }

    // Files that were added before keep their names.
    add(this: mut<Assets>, root: string): void {
        const names = filesBelow(root);
        for (const name of names) {
            if (this.index.has(name)) continue;
            this.index.set(name, this.files.count);
            this.files.add(new Asset(name, joinPath(root, name)));
        }
    }

    size(): uint32 { return this.files.count; }
    name(position: uint32): string { return this.files[position].name; }
    path(position: uint32): string { return this.files[position].path; }

    find(name: string): uint32 | null {
        const after = name.start.after("/");
        const key = after === null ? name : name.slice(after);
        return this.index.get(key);
    }
}

// Paths use a slash between names on every system.

export function endsWith(text: string, part: string): boolean {
    return text.endsWith(part);
}

export function joinPath(folder: string, name: string): string {
    if (folder === "" || name.startsWith("/")) return name;
    return endsWith(folder, "/") ? folder + name : folder + "/" + name;
}

export function folderOf(path: string): string {
    const slash = path.findLast("/");
    return slash === null ? "" : path.slice(path.start, slash);
}

export function lastName(path: string): string {
    const slash = path.findLast("/");
    if (slash === null) return path;
    const after = slash.next();
    return after === null ? "" : path.slice(after);
}

function lastDot(name: string): Position | null {
    const dot = name.findLast(".");
    if (dot === null || dot === name.start) return null;
    const slash = name.findLast("/");
    if (slash !== null && dot < slash) return null;
    return dot;
}

export function withoutEnding(name: string): string {
    const dot = lastDot(name);
    return dot === null ? name : name.slice(name.start, dot);
}

export function endingOf(name: string): string {
    const dot = lastDot(name);
    if (dot === null) return "";
    const after = dot.next();
    return after === null ? "" : name.slice(after);
}

export function firstName(path: string): string {
    return path.slice(path.start, path.find("/") ?? path.end);
}

export function isMarkdown(name: string): boolean {
    const text = name.lower();
    return endsWith(text, ".md") || endsWith(text, ".markdown");
}

export function split(text: string, part: string): string[] {
    return text.split(part);
}

// A path without empty names and `.`, and with each `..` taken together with the name before it, as by `path.Clean` in Go.
export function cleanPath(path: string): string {
    const whole = path.startsWith("/");
    let names: string[] = [];
    for (const name of path.split("/")) {
        if (name === "" || name === ".") continue;
        if (name !== "..") names.add(name);
        else if (names.count !== 0 && names[names.count - 1] !== "..") names.pop();
        else if (!whole) names.add(name);
    }
    if (whole) return "/" + names.join("/");
    return names.count === 0 ? "." : names.join("/");
}

// Follows a relative path from a folder. Null if it leads out of the root.
export function follow(folder: string, path: string): string | null {
    const combined = path.startsWith("/") ? path : joinPath(folder, path);
    const all = combined.split("/");
    let names: string[] = [];
    for (const name of all) {
        if (name === "" || name === ".") continue;
        if (name !== "..") names.add(name);
        else if (names.count === 0) return null;
        else names.pop();
    }
    return names.join("/");
}

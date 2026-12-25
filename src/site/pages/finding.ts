// Finds what a template names by a path: a setting or a page.
import { endingOf, folderOf, follow, lastName, split, withoutEnding } from "../../files/paths";
import type { Table, Value } from "../../values/value";
import type { Library } from "./library";

// Finds a setting by a path such as `author.name`.
export function settingOf(table: Table, path: string): Value {
    const direct = table.get(path);
    if (direct !== null) return move(direct);
    const names = split(path, ".");
    let value = table.get(names[0]);
    for (let i: uint32 = 1; i < names.count; i += 1) {
        if (!is<Shared<Table>>(value)) return null;
        const next = value.value.get(names[i]);
        value = move(next);
    }
    return move(value);
}

// Finds the page that has a path, seen from the page or folder `from`.
export function pageAt(library: Library, path: string, from: string): uint32 | null {
    const plain = endingOf(path) === "md" ? withoutEnding(path) : path;
    if (plain.startsWith("/")) {
        const full = plain.characterCount > 1 ? "/" + (follow("", plain) ?? "") : "/";
        return library.find(full);
    }
    const near = library.find("/" + (follow(from, plain) ?? ""))
        ?? library.find("/" + (follow(folderOf(from), plain) ?? ""))
        ?? library.find("/" + (follow("", plain) ?? ""));
    return near ?? onlyNamed(library, plain);
}

// The page with a name, if no other page in the site has the same one.
function onlyNamed(library: Library, name: string): uint32 | null {
    let found: uint32 | null = null;
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        if (lastName(library.page(id).path) !== name.lower()) continue;
        if (found !== null) return null;
        found = id;
    }
    return found;
}

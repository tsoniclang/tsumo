import { append, at, count, createList, type List } from "../native/list.js";
import { fileCount, fileName, openFolder, readText } from "../native/files.js";
import { concat, length, slice, startsAt } from "../native/text.js";
import { joinPath } from "../paths.js";
import { Source } from "../source.js";
import { type Templates, View } from "../template/templates.js";
import type { Page } from "./page.js";

// Older and newer sites name the folders of partials and shortcodes differently.
function layoutName(file: string): string {
    if (startsAt(file, "_partials/", 0) || startsAt(file, "_shortcodes/", 0) || startsAt(file, "_markup/", 0)) return slice(file, 1, length(file));
    if (startsAt(file, "_default/_markup/", 0)) return slice(file, 10, length(file));
    return file;
}

// The first file with a name is used, so the site comes before its theme.
export function readLayouts(templates: mut<Templates>, root: string): void {
    const folder = openFolder(root);
    for (let i: uint32 = 0; i < fileCount(folder); i += 1) {
        const file = fileName(folder, i);
        const name = layoutName(file);
        if (templates.find(name) !== null) continue;
        const path = joinPath(root, file);
        templates.add(name, new Source(path, readText(path), 1));
    }
}

// The names of the layouts for a kind of page, best first.
function kindNames(kind: string): List<string> {
    let names = createList<string>();
    if (kind === "home") {
        append<string>(names, "index");
        append<string>(names, "home");
    } else if (kind === "404") {
        append<string>(names, "404");
        return move(names);
    } else if (kind === "page") append<string>(names, "single");
    else if (kind === "section") append<string>(names, "section");
    else if (kind === "taxonomy") {
        append<string>(names, "terms");
        append<string>(names, "taxonomy");
    } else {
        append<string>(names, "term");
        append<string>(names, "taxonomy");
    }
    append<string>(names, kind === "page" ? "page" : "list");
    append<string>(names, "all");
    return move(names);
}

function layoutFolders(page: Page): List<string> {
    let folders = createList<string>();
    if (page.type !== "page") append<string>(folders, page.type);
    if (page.section !== "" && page.section !== page.type) append<string>(folders, page.section);
    append<string>(folders, "");
    append<string>(folders, "_default");
    return move(folders);
}

function layoutFile(templates: Templates, folder: string, name: string): uint32 | null {
    return templates.find(concat(joinPath(folder, name), ".html"));
}

// The frame around a layout: `baseof`, or `<layout>-baseof`.
function frameOf(templates: Templates, page: Page, name: string): uint32 | null {
    const folders = layoutFolders(page);
    for (let i: uint32 = 0; i < count(folders); i += 1) {
        const own = layoutFile(templates, at(folders, i), concat(name, "-baseof")) ?? layoutFile(templates, at(folders, i), "baseof");
        if (own !== null) return own;
    }
    return null;
}

function framed(templates: Templates, page: Page, file: uint32, name: string): View {
    const frame = templates.fillsBlocks(file) ? frameOf(templates, page, name) : null;
    return new View(file, frame ?? file);
}

export function layoutOf(templates: Templates, page: Page): View | null {
    const folders = layoutFolders(page);
    if (page.layout !== "") {
        for (let i: uint32 = 0; i < count(folders); i += 1) {
            const file = layoutFile(templates, at(folders, i), page.layout);
            if (file !== null) return framed(templates, page, file, page.layout);
        }
    }
    const names = kindNames(page.kind);
    for (let i: uint32 = 0; i < count(folders); i += 1) {
        for (let j: uint32 = 0; j < count(names); j += 1) {
            const file = layoutFile(templates, at(folders, i), at(names, j));
            if (file !== null) return framed(templates, page, file, at(names, j));
        }
    }
    return null;
}

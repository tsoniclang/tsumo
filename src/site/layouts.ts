// The layouts of a site and which one each page uses.
import { filesBelow, readText } from "../files/files";
import { joinPath } from "../files/paths";
import { Source } from "../text/source";
import { type Templates, View } from "../template/templates";
import type { Page } from "./pages/page";

// Older and newer sites name the folders of partials and shortcodes differently.
function layoutName(file: string): string {
    if (file.startsWith("_partials/") || file.startsWith("_shortcodes/") || file.startsWith("_markup/")) {
        const after = file.start.next();
        return after === null ? "" : file.slice(after);
    }
    if (file.startsWith("_default/_markup/")) {
        const after = file.start.after("_default/_");
        return after === null ? file : file.slice(after);
    }
    return file;
}

// The first file with a name is used, so the site comes before its theme.
export function readLayouts(templates: mut<Templates>, root: string): void {
    const folder = filesBelow(root);
    for (let i: uint32 = 0; i < folder.count; i += 1) {
        const file = folder[i];
        const name = layoutName(file);
        if (templates.find(name) !== null) continue;
        const path = joinPath(root, file);
        templates.add(name, new Source(path, readText(path), 1));
    }
}

// The names of the layouts for a kind of page, best first.
function kindNames(kind: string): string[] {
    let names: string[] = [];
    if (kind === "home") {
        names.add("index");
        names.add("home");
    } else if (kind === "404") {
        names.add("404");
        return move(names);
    } else if (kind === "page") names.add("single");
    else if (kind === "section") names.add("section");
    else if (kind === "taxonomy") {
        names.add("terms");
        names.add("taxonomy");
    } else {
        names.add("term");
        names.add("taxonomy");
    }
    names.add(kind === "page" ? "page" : "list");
    names.add("all");
    return move(names);
}

function layoutFolders(page: Page): string[] {
    let folders: string[] = [];
    if (page.type !== "page") folders.add(page.type);
    if (page.section !== "" && page.section !== page.type) folders.add(page.section);
    folders.add("");
    folders.add("_default");
    return move(folders);
}

function layoutFile(templates: Templates, folder: string, name: string): uint32 | null {
    return templates.find(joinPath(folder, name) + ".html");
}

// The frame around a layout: `baseof`, or `<layout>-baseof`.
function frameOf(templates: Templates, page: Page, name: string): uint32 | null {
    const folders = layoutFolders(page);
    for (let i: uint32 = 0; i < folders.count; i += 1) {
        const own = layoutFile(templates, folders[i], name + "-baseof")
            ?? layoutFile(templates, folders[i], "baseof");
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
        for (let i: uint32 = 0; i < folders.count; i += 1) {
            const file = layoutFile(templates, folders[i], page.layout);
            if (file !== null) return framed(templates, page, file, page.layout);
        }
    }
    const names = kindNames(page.kind);
    for (let i: uint32 = 0; i < folders.count; i += 1) {
        for (let j: uint32 = 0; j < names.count; j += 1) {
            const file = layoutFile(templates, folders[i], names[j]);
            if (file !== null) return framed(templates, page, file, names[j]);
        }
    }
    return null;
}

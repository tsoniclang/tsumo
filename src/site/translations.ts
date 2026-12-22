import type { Shared } from "tsonic/resources";
import { formatOf, readData, textIn } from "../data/read.js";
import { append, at, count, createList } from "../native/list.js";
import { isFile } from "../native/files.js";
import { concat, find, length, slice } from "../native/text.js";
import { joinPath } from "../paths.js";
import { Source } from "../source.js";
import { show } from "../template/show.js";
import type { Templates } from "../template/templates.js";
import { type Items, type Table, type Value } from "../template/value.js";

function add(templates: mut<Templates>, name: string, file: string, text: string): void {
    const full = concat("i18n/", name);
    if (templates.find(full) === null) templates.add(full, new Source(file, text, 1));
}

function addText(templates: mut<Templates>, name: string, file: string, value: Value): void {
    if (!is<Shared<Table>>(value)) {
        add(templates, name, file, show(value));
        return;
    }
    const one = textIn(value.value, "one");
    if (one !== "") add(templates, concat(name, ".one"), file, one);
    add(templates, concat(name, ".other"), file, textIn(value.value, "other"));
}

function readFile(templates: mut<Templates>, path: string): void {
    const value = readData(path, formatOf(path) ?? "json");
    if (is<Shared<Table>>(value)) {
        for (let i: uint32 = 0; i < value.value.size(); i += 1) addText(templates, value.value.name(i), path, value.value.value(i));
    }
    // An older form: a list of tables with an id and a translation.
    if (!is<Shared<Items>>(value)) return;
    for (let i: uint32 = 0; i < count(value.value.values); i += 1) {
        const entry = at(value.value.values, i);
        if (is<Shared<Table>>(entry)) addText(templates, textIn(entry.value, "id"), path, entry.value.get("translation"));
    }
}

// Reads the texts of a language, such as `en-gb` and then `en`. Each is a small template.
export function readTranslations(templates: mut<Templates>, folder: string, language: string): void {
    let names = createList<string>();
    append<string>(names, language);
    const hyphen = find(language, "-", 0);
    if (hyphen !== null) append<string>(names, slice(language, 0, hyphen));
    if (language !== "en") append<string>(names, "en");
    let endings = createList<string>();
    append<string>(endings, ".toml");
    append<string>(endings, ".yaml");
    append<string>(endings, ".yml");
    append<string>(endings, ".json");
    for (let i: uint32 = 0; i < count(names); i += 1) {
        for (let j: uint32 = 0; j < count(endings); j += 1) {
            const path = joinPath(folder, concat(at(names, i), at(endings, j)));
            if (isFile(path)) readFile(templates, path);
        }
    }
}

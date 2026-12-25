// Reads a language's translations as templates.
import { formatOf, readData, textIn } from "../data/read";
import { isFile } from "../files/files";
import { joinPath } from "../files/paths";
import { Source } from "../text/source";
import { show } from "../format/show";
import type { Templates } from "../template/templates";
import { type Items, type Table, type Value } from "../values/value";

function add(templates: mut<Templates>, name: string, file: string, text: string): void {
    const full = "i18n/" + name;
    if (templates.find(full) === null) templates.add(full, new Source(file, text, 1));
}

function addText(templates: mut<Templates>, name: string, file: string, value: Value): void {
    if (!is<Shared<Table>>(value)) {
        add(templates, name, file, show(value));
        return;
    }
    const one = textIn(value.value, "one");
    if (one !== "") add(templates, name + ".one", file, one);
    add(templates, name + ".other", file, textIn(value.value, "other"));
}

function readFile(templates: mut<Templates>, path: string): void {
    const value = readData(path, formatOf(path) ?? "json");
    if (is<Shared<Table>>(value)) {
        for (const name of value.value.names()) {
            addText(templates, name, path, value.value.value(name));
        }
    }
    // An older form: a list of tables with an id and a translation.
    if (!is<Shared<Items>>(value)) return;
    for (const entry of value.value.values) {
        if (is<Shared<Table>>(entry)) {
            addText(templates, textIn(entry.value, "id"), path, entry.value.get("translation"));
        }
    }
}

// Reads the texts of a language, such as `en-gb` and then `en`. Each is a small template.
export function readTranslations(templates: mut<Templates>, folder: string, language: string): void {
    let names: string[] = [language];
    const hyphen = language.find("-");
    if (hyphen !== null) names.add(language.slice(language.start, hyphen));
    if (language !== "en") names.add("en");
    const endings: string[] = [".toml", ".yaml", ".yml", ".json"];
    for (const name of names) {
        for (const ending of endings) {
            const path = joinPath(folder, name + ending);
            if (isFile(path)) readFile(templates, path);
        }
    }
}

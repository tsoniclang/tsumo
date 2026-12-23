// Functions for the tests: data, templates, Markdown, archetypes and whole sites.
import { Assets } from "./assets/library";
import { parseJson } from "./data/json";
import { flagIn, folded, parseData, textIn } from "./data/read";
import { standardOperations } from "./functions/standard";
import { buildSite as build } from "./site/build";
import { Style } from "./markdown/writer";
import { Request } from "./site/config";
import { Source } from "./source";
import { State } from "./state";
import { jsonOf, show } from "./template/show";
import { Templates, View } from "./template/templates";
import type { Table } from "./template/value";

export { renderMarkdown } from "./markdown/writer";

export function convertData(format: string, text: string, name: string): string {
    return jsonOf(parseData(format, new Source(name, text, 1)));
}

// Renders one of the files in a JSON object of names and texts.
export function renderTemplate(files: string, page: string, base: string, data: string, address: string): string {
    const value = parseJson(new Source("data", data, 1));
    let templates = new Templates(standardOperations(), copy(value), null, 0, ".", address,
        new Assets(), new Style(true, false, true, true));
    const sources = parseJson(new Source("files", files, 1));
    if (is<Shared<Table>>(sources)) {
        const names = sources.value.names();
        for (const name of names) {
            templates.add(name, new Source(name, show(sources.value.value(name)), 1));
        }
    }
    let state = new State(3);
    return show(templates.render(new View(templates.find(page) ?? 0, templates.find(base) ?? 0), move(value), state));
}

// Writes a new page from the text of an archetype.
export function fillArchetype(text: string, name: string, data: string, now: float64): string {
    let templates = new Templates(standardOperations(), null, null, int64(now), ".", "",
        new Assets(), new Style(true, false, true, true));
    templates.add("archetype.md", new Source(name, text, 1));
    let state = new State(3);
    return show(templates.call(0, parseJson(new Source("data", data, 1)), state));
}

// Makes a site from its options in JSON and returns the number of files.
export function buildSite(options: string, now: float64): uint32 {
    const source = new Source("options", options, 1);
    const read = folded(parseJson(source));
    if (!is<Shared<Table>>(read)) source.fail(source.text.start, "The options have to be an object");
    const table: borrow<Table> = read.value;
    let request = new Request(textIn(table, "source"), textIn(table, "target"), textIn(table, "standard"), int64(now));
    request.base = textIn(table, "base");
    request.themes = textIn(table, "themes");
    const environment = textIn(table, "environment");
    if (environment !== "") request.environment = environment;
    request.server = flagIn(table, "server");
    request.drafts = flagIn(table, "drafts");
    request.future = flagIn(table, "future");
    return build(request);
}

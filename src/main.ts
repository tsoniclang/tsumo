import type { Shared } from "tsonic/resources";
import { Assets } from "./assets/library.js";
import { parseJson } from "./data/json.js";
import { folded, parseData } from "./data/read.js";
import { standardOperations } from "./functions/standard.js";
import { buildSite as build } from "./site/build.js";
import { Style } from "./markdown/writer.js";
import { Request } from "./site/config.js";
import { Source } from "./source.js";
import { State } from "./state.js";
import { jsonOf, show } from "./template/show.js";
import { Templates, View } from "./template/templates.js";
import type { Table } from "./template/value.js";

export { renderMarkdown } from "./markdown/writer.js";

export function convertData(format: string, text: string, name: string): string {
    return jsonOf(parseData(format, new Source(name, text, 1)));
}

// Renders one of the files in a JSON object of names and texts.
export function renderTemplate(files: string, page: string, base: string, data: string, address: string): string {
    const value = parseJson(new Source("data", data, 1));
    let templates = new Templates(standardOperations(), copy(value), null, 0, ".", address, new Assets(), new Style(true, false, true, true));
    const sources = parseJson(new Source("files", files, 1));
    if (is<Shared<Table>>(sources)) {
        for (let i: uint32 = 0; i < sources.value.size(); i += 1) {
            templates.add(sources.value.name(i), new Source(sources.value.name(i), show(sources.value.value(i)), 1));
        }
    }
    let state = new State(3);
    return show(templates.render(new View(templates.find(page) ?? 0, templates.find(base) ?? 0), move(value), state));
}

// Writes a new page from the text of an archetype.
export function fillArchetype(text: string, name: string, data: string, now: float64): string {
    let templates = new Templates(standardOperations(), null, null, int64(now), ".", "", new Assets(), new Style(true, false, true, true));
    templates.add("archetype.md", new Source(name, text, 1));
    let state = new State(3);
    return show(templates.call(0, parseJson(new Source("data", data, 1)), state));
}

// Makes a site from its options in JSON and returns the number of files.
export function buildSite(options: string, now: float64): uint32 {
    const source = new Source("options", options, 1);
    const read = folded(parseJson(source));
    if (!is<Shared<Table>>(read)) source.fail(0, "The options have to be an object");
    return build(new Request(read.value, int64(now)));
}

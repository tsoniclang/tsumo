import { resourceText } from "../assets/resource";
import { argumentText } from "../format/show";
// Data functions for templates: reading text or a resource as a value.
import type { Resource } from "../values/resource";
import { skipWhite } from "../text/characters";
import { formatOf, parseData } from "../data/read";
import { Source } from "../text/source";
import { Entry, type Operations } from "../values/operations";
import type { Arguments } from "../values/arguments";
import type { Value } from "../values/value";

// The first sign of a text decides its format.
function likely(text: string): string {
    const first = skipWhite(text.start).code;
    const equals = text.find("=");
    if (first !== null) {
        if (first === "{".code) return "json";
        if (first === "[".code && equals === null) return "json";
    }
    const colon = text.find(":");
    if (equals === null) return "yaml";
    if (colon === null) return "toml";
    return equals < colon ? "toml" : "yaml";
}

function unmarshal(input: mut<Arguments>): Value {
    const value = input.at(input.size() - 1);
    if (value === null) return null;
    if (is<Shared<Resource>>(value)) {
        const body = resourceText(value.value);
        return parseData(formatOf(value.value.name) ?? likely(body), new Source(value.value.name, body, 1));
    }
    const text = argumentText(input, input.size() - 1);
    return text === "" ? null : parseData(likely(text), new Source(input.name, text, 1));
}

export function addData(operations: mut<Operations>): void {
    operations.entries.add(new Entry("unmarshal transform.Unmarshal", 1, 2, unmarshal));
}

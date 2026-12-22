import type { Shared } from "tsonic/resources";
import type { Resource } from "../assets/resource.js";
import { skipWhite } from "../characters.js";
import { formatOf, parseData } from "../data/read.js";
import { codeAt, find } from "../native/text.js";
import { Source } from "../source.js";
import type { Operations } from "../template/operations.js";
import type { Arguments } from "../template/run.js";
import type { Value } from "../template/value.js";

// The format that a text looks like: its first sign decides.
function likely(text: string): string {
    const first = codeAt(text, skipWhite(text, 0));
    if (first === 123 || first === 91 && find(text, "=", 0) === null) return "json";
    const colon = find(text, ":", 0);
    const equals = find(text, "=", 0);
    if (equals === null) return "yaml";
    return colon === null || equals < colon ? "toml" : "yaml";
}

function unmarshal(input: mut<Arguments>): Value {
    const value = input.at(input.size() - 1);
    if (value === null) return null;
    if (is<Shared<Resource>>(value)) {
        const text = value.value.text();
        return parseData(formatOf(value.value.name) ?? likely(text), new Source(value.value.name, text, 1));
    }
    const text = input.text(input.size() - 1);
    return text === "" ? null : parseData(likely(text), new Source(input.name, text, 1));
}

export function addData(operations: mut<Operations>): void { operations.add("unmarshal transform.Unmarshal", 1, 2, unmarshal); }

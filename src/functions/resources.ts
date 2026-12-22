import { Shared } from "tsonic/resources";
import { matchesName } from "../assets/library.js";
import { smallCss, smallJson } from "../assets/minify.js";
import { type Content, Made, Resource, Stored } from "../assets/resource.js";
import { base64OfHex, digest, digestFile } from "../native/digests.js";
import { append, at, count, createList } from "../native/list.js";
import { builder, concat, finish, length, lastCode, put, slice } from "../native/text.js";
import { endingOf } from "../paths.js";
import { Source } from "../source.js";
import type { Operations } from "../template/operations.js";
import { parseTemplate } from "../template/parse.js";
import type { Arguments } from "../template/run.js";
import { Outside } from "../template/place.js";
import { show } from "../template/show.js";
import { itemsOf, type Value } from "../template/value.js";

function assetAt(input: Arguments, position: uint32): Value {
    const name = input.templates.assets.name(position);
    return new Shared<Resource>(new Resource(concat("/", name), name, new Stored(input.templates.assets.path(position)), ""));
}

function get(input: mut<Arguments>): Value {
    const position = input.templates.assets.find(input.text(0));
    return position === null ? null : assetAt(input, position);
}

function match(input: mut<Arguments>): Value {
    const pattern = input.text(0);
    let values = createList<Value>();
    for (let i: uint32 = 0; i < input.templates.assets.size(); i += 1) if (matchesName(pattern, input.templates.assets.name(i))) append<Value>(values, assetAt(input, i));
    return itemsOf(move(values));
}

function firstMatch(input: mut<Arguments>): Value {
    const pattern = input.text(0);
    for (let i: uint32 = 0; i < input.templates.assets.size(); i += 1) if (matchesName(pattern, input.templates.assets.name(i))) return assetAt(input, i);
    return null;
}

// Functions take their resource last, so that it can come through a pipe.
function resourceAt(input: Arguments, position: uint32): Shared<Resource> {
    const value = input.at(position);
    if (!is<Shared<Resource>>(value)) input.fail("this needs a resource");
    return copy(value);
}

function made(name: string, text: string): Value { return new Shared<Resource>(new Resource(name, name, new Made(text), "")); }

function joined(input: mut<Arguments>): Value {
    const parts = input.items(1);
    let output = builder();
    for (let i: uint32 = 0; i < count(parts.value.values); i += 1) {
        const part = at(parts.value.values, i);
        if (!is<Shared<Resource>>(part)) input.fail("only resources can be joined");
        const last = lastCode(output);
        if (last !== 0 && last !== 10) put(output, "\n");
        put(output, part.value.text());
    }
    return made(input.text(0), finish(output));
}

function renamed(input: mut<Arguments>): Value {
    const old = resourceAt(input, 1);
    const content: borrow<Content> = old.value.content;
    const name = input.text(0);
    if (is<Stored>(content)) return new Shared<Resource>(new Resource(name, name, new Stored(content.path), old.value.integrity));
    return new Shared<Resource>(new Resource(name, name, new Made(content.text), old.value.integrity));
}

// Puts a part of a name in front of its ending: `a.css` becomes `a.min.css`.
function withPart(path: string, part: string): string {
    const ending = endingOf(path);
    const end = length(path) - (ending === "" ? uint32(0) : length(ending) + 1);
    return concat(concat(concat(slice(path, 0, end), "."), part), slice(path, end, length(path)));
}

function fingerprint(input: mut<Arguments>): Value {
    const last = input.size() - 1;
    const old = resourceAt(input, last);
    const algorithm = last === 0 ? "sha256" : input.text(0);
    if (algorithm !== "md5" && algorithm !== "sha256" && algorithm !== "sha384" && algorithm !== "sha512") input.fail("this is not a known digest");
    const content: borrow<Content> = old.value.content;
    const hash = is<Stored>(content) ? digestFile(algorithm, content.path) : digest(algorithm, content.text);
    const integrity = concat(concat(algorithm, "-"), base64OfHex(hash));
    const path = withPart(old.value.path, hash);
    if (is<Stored>(content)) return new Shared<Resource>(new Resource(old.value.name, path, new Stored(content.path), integrity));
    return new Shared<Resource>(new Resource(old.value.name, path, new Made(content.text), integrity));
}

// Style sheets and JSON become shorter. Other files stay as they are.
function minify(input: mut<Arguments>): Value {
    const old = resourceAt(input, 0);
    const ending = old.value.ending();
    if (ending !== "css" && ending !== "json") return copy(input.at(0));
    const text = old.value.text();
    const small = ending === "css" ? smallCss(text) : smallJson(text);
    return new Shared<Resource>(new Resource(old.value.name, withPart(old.value.path, "min"), new Made(small), ""));
}

function executed(input: mut<Arguments>): Value {
    const old = resourceAt(input, 2);
    const source = new Source(old.value.name, old.value.text(), 1);
    const template = parseTemplate(source, input.templates.operations, new Outside());
    const result = input.templates.runLoose(template, input.value(1), input.state);
    return made(input.text(0), show(result));
}

export function addResources(operations: mut<Operations>): void {
    operations.add("resources.Get", 1, 1, get);
    operations.add("resources.Match", 1, 1, match);
    operations.add("resources.GetMatch", 1, 1, firstMatch);
    operations.add("resources.FromString", 2, 2, (input: mut<Arguments>): Value => made(input.text(0), input.text(1)));
    operations.add("resources.Concat", 2, 2, joined);
    operations.add("resources.Copy", 2, 2, renamed);
    operations.add("resources.ExecuteAsTemplate", 3, 3, executed);
    operations.add("fingerprint resources.Fingerprint", 1, 2, fingerprint);
    operations.add("minify resources.Minify", 1, 1, minify);
}

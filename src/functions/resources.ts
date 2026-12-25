import { resourceEnding, resourceText } from "../assets/resource";
// Template functions that find, combine and publish resources.

import { matchesName } from "../assets/library";
import { smallCss, smallJson } from "../assets/minify";
import { Made, Resource, Stored } from "../values/resource";
import type { Content } from "../values/resource";
import { digest, digestFile } from "../files/digests";
import { bytesOfHex, encodeBase64 } from "../text/encoding";
import { Output } from "../text/output";
import { endingOf } from "../files/paths";
import { Source } from "../text/source";
import { Entry, type Operations } from "../values/operations";
import { parseTemplate } from "../template/parse";
import { Outside } from "../format/place";
import type { Arguments } from "../values/arguments";
import { argumentText, show } from "../format/show";
import { itemsOf } from "../values/value";
import type { Value } from "../values/value";

function assetAt(input: Arguments, position: uint32): Value {
    const name = input.templates.assets.name(position);
    const path = input.templates.assets.path(position);
    return new Shared<Resource>(new Resource("/" + name, name, new Stored(path), ""));
}

function get(input: mut<Arguments>): Value {
    const position = input.templates.assets.find(argumentText(input, 0));
    return position === null ? null : assetAt(input, position);
}

function match(input: mut<Arguments>): Value {
    const pattern = argumentText(input, 0);
    let values: Value[] = [];
    for (let i: uint32 = 0; i < input.templates.assets.size(); i += 1) {
        if (matchesName(pattern, input.templates.assets.name(i))) values.add(assetAt(input, i));
    }
    return itemsOf(move(values));
}

function firstMatch(input: mut<Arguments>): Value {
    const pattern = argumentText(input, 0);
    for (let i: uint32 = 0; i < input.templates.assets.size(); i += 1) {
        if (matchesName(pattern, input.templates.assets.name(i))) return assetAt(input, i);
    }
    return null;
}

// Functions take their resource last, so that it can come through a pipe.
function resourceAt(input: Arguments, position: uint32): Shared<Resource> {
    const value = input.at(position);
    if (!is<Shared<Resource>>(value)) input.fail("this needs a resource");
    return copy(value);
}

function made(name: string, text: string): Value {
    return new Shared<Resource>(new Resource(name, name, new Made(text), ""));
}

function joined(input: mut<Arguments>): Value {
    const parts = input.items(1);
    let output = new Output();
    for (let i: uint32 = 0; i < parts.value.values.count; i += 1) {
        const part: borrow<Value> = parts.value.values[i];
        if (!is<Shared<Resource>>(part)) input.fail("only resources can be joined");
        const last = output.lastCode();
        if (last !== null && last !== "\0".code && last !== "\n".code) output.put("\n");
        output.put(resourceText(part.value));
    }
    return made(argumentText(input, 0), output.finish());
}

function renamed(input: mut<Arguments>): Value {
    const old = resourceAt(input, 1);
    const content: borrow<Content> = old.value.content;
    const name = argumentText(input, 0);
    if (is<Stored>(content)) {
        return new Shared<Resource>(new Resource(name, name, new Stored(content.path), old.value.integrity));
    }
    return new Shared<Resource>(new Resource(name, name, new Made(content.text), old.value.integrity));
}

// Puts a part of a name in front of its ending: `a.css` becomes `a.min.css`.
function withPart(path: string, part: string): string {
    const ending = endingOf(path);
    let end = path.end;
    if (ending !== "") {
        const count: uint32 = ending.characterCount + 1;
        for (let i: uint32 = 0; i < count; i += 1) {
            const before = end.previous();
            if (before === null) break;
            end = before;
        }
    }
    return path.slice(path.start, end) + "." + part + path.slice(end);
}

function fingerprint(input: mut<Arguments>): Value {
    const last = input.size() - 1;
    const old = resourceAt(input, last);
    const algorithm = last === 0 ? "sha256" : argumentText(input, 0);
    if (algorithm !== "md5" && algorithm !== "sha256"
        && algorithm !== "sha384" && algorithm !== "sha512") {
        input.fail("this is not a known digest");
    }
    const content: borrow<Content> = old.value.content;
    const hash = is<Stored>(content) ? digestFile(algorithm, content.path) : digest(algorithm, content.text);
    const integrity = algorithm + "-" + encodeBase64(bytesOfHex(hash));
    const path = withPart(old.value.path, hash);
    if (is<Stored>(content)) {
        return new Shared<Resource>(new Resource(old.value.name, path, new Stored(content.path), integrity));
    }
    return new Shared<Resource>(new Resource(old.value.name, path, new Made(content.text), integrity));
}

// Style sheets and JSON become shorter. Other files stay as they are.
function minify(input: mut<Arguments>): Value {
    const old = resourceAt(input, 0);
    const ending = resourceEnding(old.value);
    if (ending !== "css" && ending !== "json") return copy(input.at(0));
    const text = resourceText(old.value);
    const small = ending === "css" ? smallCss(text) : smallJson(text);
    return new Shared<Resource>(new Resource(old.value.name, withPart(old.value.path, "min"), new Made(small), ""));
}

function executed(input: mut<Arguments>): Value {
    const old = resourceAt(input, 2);
    const source = new Source(old.value.name, resourceText(old.value), 1);
    const template = parseTemplate(source, input.templates.operations, new Outside());
    const result = input.templates.runLoose(template, input.value(1), input.state);
    return made(argumentText(input, 0), show(result));
}

export function addResources(operations: mut<Operations>): void {
    operations.entries.add(new Entry("resources.Get", 1, 1, get));
    operations.entries.add(new Entry("resources.Match", 1, 1, match));
    operations.entries.add(new Entry("resources.GetMatch", 1, 1, firstMatch));
    operations.entries.add(new Entry("resources.FromString", 2, 2, (input: mut<Arguments>): Value => {
        return made(argumentText(input, 0), argumentText(input, 1));
    }));
    operations.entries.add(new Entry("resources.Concat", 2, 2, joined));
    operations.entries.add(new Entry("resources.Copy", 2, 2, renamed));
    operations.entries.add(new Entry("resources.ExecuteAsTemplate", 3, 3, executed));
    operations.entries.add(new Entry("fingerprint resources.Fingerprint", 1, 2, fingerprint));
    operations.entries.add(new Entry("minify resources.Minify", 1, 1, minify));
}

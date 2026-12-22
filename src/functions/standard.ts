import { Shared } from "tsonic/resources";
import { report } from "../native/files.js";
import { append, createList } from "../native/list.js";
import { builder, concat, finish, put } from "../native/text.js";
import { many, Operations } from "../template/operations.js";
import { Arguments } from "../template/run.js";
import { jsonOf, show } from "../template/show.js";
import { storeValue } from "../template/store.js";
import type { Templates } from "../template/templates.js";
import { type Subject, Table, tableOf, type Value } from "../template/value.js";
import { addAddress } from "./address.js";
import { addCollections } from "./collections.js";
import { addCompare } from "./compare.js";
import { addMarkup } from "./markup.js";
import { addMath } from "./math.js";
import { addData } from "./data.js";
import { addPaths } from "./paths.js";
import { addResources } from "./resources.js";
import { addText, format } from "./text.js";
import { addTime } from "./time.js";

function partial(input: mut<Arguments>): Value {
    const name = input.text(0);
    const plain = concat("partials/", name);
    const file = input.templates.find(plain) ?? input.templates.find(concat(plain, ".html"));
    if (file === null) input.fail(concat("there is no partial named ", name));
    return input.templates.call(file, input.size() > 1 ? input.value(1) : null, input.state);
}

// Runs a partial once for each set of the inputs after its value.
function keptPartial(input: mut<Arguments>): Value {
    let key = builder();
    put(key, input.text(0));
    for (let i: uint32 = 2; i < input.size(); i += 1) {
        put(key, "\n");
        put(key, jsonOf(input.at(i)));
    }
    const name = finish(key);
    const old = input.state.kept(0, name);
    if (old !== null) return move(old);
    const result = partial(input);
    input.state.keep(0, name, copy(result));
    return move(result);
}

// Asks a page for something, as in `relref . "about"`.
function ask(input: mut<Arguments>, member: string): Value {
    const page = input.value(0);
    if (!is<Shared<Subject>>(page)) input.fail("the first input has to be a page");
    let values = createList<Value>();
    append<Value>(values, input.value(1));
    let inner = new Arguments(input.templates, input.source, input.state, input.name, input.position, move(values));
    return page.value.member(member, inner);
}

// A text in the language of the site, from the files in `i18n`.
function translation(input: mut<Arguments>): Value {
    const name = concat("i18n/", input.text(0));
    const templates: borrow<Templates> = input.templates;
    const given = input.size() > 1 ? input.value(1) : null;
    const number = is<Shared<Table>>(given) ? given.value.get("Count") : copy(given);
    const single = is<int64>(number) && number === 1 ? templates.find(concat(name, ".one")) : null;
    const file = single ?? templates.find(concat(name, ".other")) ?? templates.find(name);
    if (file === null) return "";
    if (!is<int64>(given)) return show(templates.call(file, move(given), input.state));
    let table = new Table(false);
    table.set("Count", given);
    return show(templates.call(file, tableOf(move(table)), input.state));
}

export function standardOperations(): Operations {
    let operations = new Operations();
    addCompare(operations, many);
    addMath(operations, many);
    addText(operations, many);
    addCollections(operations, many);
    addAddress(operations);
    addMarkup(operations);
    addTime(operations);
    addResources(operations);
    addPaths(operations, many);
    addData(operations);
    operations.add("warnf fmt.Warnf", 1, many, (input: mut<Arguments>): Value => {
        report(format(input));
        return "";
    });
    operations.add("partial partials.Include", 1, 2, partial);
    operations.add("partialCached partials.IncludeCached", 2, many, keptPartial);
    operations.add("templates.Exists", 1, 1, (input: mut<Arguments>): Value => input.templates.find(input.text(0)) !== null);
    operations.add("newScratch collections.NewScratch", 0, 0, (input: mut<Arguments>): Value => storeValue(input.state.addStore()));
    operations.add("ref urls.Ref", 2, 2, (input: mut<Arguments>): Value => ask(input, "Ref"));
    operations.add("relref urls.RelRef", 2, 2, (input: mut<Arguments>): Value => ask(input, "RelRef"));
    operations.add("i18n T lang.Translate", 1, 2, translation);
    operations.add("site", 0, 0, (input: mut<Arguments>): Value => copy(input.templates.site));
    operations.add("hugo", 0, 0, (input: mut<Arguments>): Value => copy(input.templates.program));
    return move(operations);
}

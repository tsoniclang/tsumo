// Owns the standard template operations and the site's partial, reference and translation functions.
import { report } from "../files/files";
import { Entry, many, Operations } from "../values/operations";
import { Arguments } from "../values/arguments";
import { argumentText, jsonOf, show } from "../format/show";
import { storeValue } from "../template/store";
import type { Templates } from "../template/templates";
import { type Subject, Table, tableOf, type Value } from "../values/value";
import { addAddress } from "./address";
import { addCollections } from "./members/collections";
import { addCompare } from "./members/compare";
import { addMarkup } from "./markup";
import { addMath } from "./math";
import { addData } from "./data";
import { addPaths } from "./paths";
import { addResources } from "./resources";
import { addText } from "./text";
import { format } from "./format";
import { addTime } from "./members/time";

function partial(input: mut<Arguments>): Value {
    const name = argumentText(input, 0);
    const plain = "partials/" + name;
    const file = input.templates.find(plain) ?? input.templates.find(plain + ".html");
    if (file === null) input.fail("there is no partial named " + name);
    return input.templates.call(file, input.size() > 1 ? input.value(1) : null, input.state);
}

// Runs a partial once for each set of the inputs after its value.
function keptPartial(input: mut<Arguments>): Value {
    let parts: string[] = [];
    parts.add(argumentText(input, 0));
    for (let i: uint32 = 2; i < input.size(); i += 1) {
        parts.add("\n");
        parts.add(jsonOf(input.at(i)));
    }
    const name = parts.join("");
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
    let values: Value[] = [];
    values.add(input.value(1));
    let inner = new Arguments(input.templates, input.source, input.state, input.name, input.position, move(values));
    return page.value.member(member, inner);
}

// A text in the language of the site, from the files in `i18n`.
function translation(input: mut<Arguments>): Value {
    const name = "i18n/" + argumentText(input, 0);
    const templates: borrow<Templates> = input.templates;
    const given = input.size() > 1 ? input.value(1) : null;
    const number = is<Shared<Table>>(given) ? given.value.get("Count") : copy(given);
    const single = is<int64>(number) && number === 1 ? templates.find(name + ".one") : null;
    const file = single ?? templates.find(name + ".other") ?? templates.find(name);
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
    operations.entries.add(new Entry("warnf fmt.Warnf", 1, many, (input: mut<Arguments>): Value => {
        report(format(input));
        return "";
    }));
    operations.entries.add(new Entry("partial partials.Include", 1, 2, partial));
    operations.entries.add(new Entry("partialCached partials.IncludeCached", 2, many, keptPartial));
    operations.entries.add(new Entry("templates.Exists", 1, 1,
        (input: mut<Arguments>): Value => input.templates.find(argumentText(input, 0)) !== null));
    operations.entries.add(new Entry("newScratch collections.NewScratch", 0, 0,
        (input: mut<Arguments>): Value => storeValue(input.state.addStore())));
    operations.entries.add(new Entry("ref urls.Ref", 2, 2, (input: mut<Arguments>): Value => ask(input, "Ref")));
    operations.entries.add(new Entry("relref urls.RelRef", 2, 2, (input: mut<Arguments>): Value => ask(input, "RelRef")));
    operations.entries.add(new Entry("i18n T lang.Translate", 1, 2, translation));
    operations.entries.add(new Entry("site", 0, 0, (input: mut<Arguments>): Value => copy(input.templates.site)));
    operations.entries.add(new Entry("hugo", 0, 0, (input: mut<Arguments>): Value => copy(input.templates.program)));
    operations.indexNames();
    return move(operations);
}

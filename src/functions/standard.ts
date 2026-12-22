import { concat } from "../native/text.js";
import { many, Operations } from "../template/operations.js";
import type { Arguments } from "../template/run.js";
import type { Value } from "../template/value.js";
import { addAddress } from "./address.js";
import { addCollections } from "./collections.js";
import { addCompare } from "./compare.js";
import { addMarkup } from "./markup.js";
import { addMath } from "./math.js";
import { addText } from "./text.js";
import { addTime } from "./time.js";

function partial(input: Arguments): Value {
    const name = input.text(0);
    const plain = concat("partials/", name);
    const file = input.frame.templates.find(plain) ?? input.frame.templates.find(concat(plain, ".html"));
    if (file === null) input.fail(concat("there is no partial named ", name));
    return input.frame.templates.call(file, input.size() > 1 ? input.value(1) : null);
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
    operations.add("partial partials.Include", 1, 2, partial);
    operations.add("partialCached partials.IncludeCached", 2, many, partial);
    operations.add("templates.Exists", 1, 1, (input: Arguments): Value => input.frame.templates.find(input.text(0)) !== null);
    operations.add("site", 0, 0, (input: Arguments): Value => copy(input.frame.templates.site));
    operations.add("hugo", 0, 0, (input: Arguments): Value => copy(input.frame.templates.program));
    return move(operations);
}

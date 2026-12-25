import { argumentText } from "../format/show";
import { encodeAddress } from "../format/escape";
import { absoluteAddress, relativeAddress, urlize } from "../format/links";
import { Entry, type Operations } from "../values/operations";
import type { Arguments } from "../values/arguments";
import type { Value } from "../values/value";

export function addAddress(operations: mut<Operations>): void {
    operations.entries.add(new Entry("relURL urls.RelURL relLangURL urls.RelLangURL", 1, 1, (input: mut<Arguments>): Value =>
        relativeAddress(input.templates.base, argumentText(input, 0))));
    operations.entries.add(new Entry("absURL urls.AbsURL absLangURL urls.AbsLangURL", 1, 1, (input: mut<Arguments>): Value =>
        absoluteAddress(input.templates.base, argumentText(input, 0))));
    operations.entries.add(new Entry("urlize urls.URLize", 1, 1, (input: mut<Arguments>): Value => urlize(argumentText(input, 0))));
    operations.entries.add(new Entry("urls.PathEscape", 1, 1, (input: mut<Arguments>): Value =>
        encodeAddress(argumentText(input, 0), false, true)));
}

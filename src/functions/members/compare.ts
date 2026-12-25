// Equality and ordering of template values, and the comparisons that templates can call.
import type { Resource } from "../../values/resource";
import { readFloat } from "../../text/numbers";
import { Entry, type Operations } from "../../values/operations";
import { asFloat } from "../../values/arguments";
import type { Arguments } from "../../values/arguments";
import { show } from "../../format/show";
import { Named, truth } from "../../values/value";
import type { Items, SafeText, Subject, Table, Value } from "../../values/value";
import { Moment } from "../../text/time";

export function equal(left: Value, right: Value): boolean {
    if (is<Named>(left)) return equal(left.number, right);
    if (is<Named>(right)) return equal(left, right.number);
    if (left === null || right === null) return left === null && right === null;
    if (is<boolean>(left)) return is<boolean>(right) && left === right;
    if (is<int64>(left) && is<int64>(right)) return left === right;
    if (is<int64 | float64>(left)) return is<int64 | float64>(right) && asFloat(left) === asFloat(right);
    if (is<string | SafeText>(left)) return is<string | SafeText>(right) && show(left) === show(right);
    if (is<Moment>(left)) {
        if (!is<Moment>(right)) return false;
        return left.seconds === right.seconds
            && left.nanoseconds === right.nanoseconds;
    }
    if (is<Shared<Items>>(left)) {
        if (!is<Shared<Items>>(right) || left.value.values.count !== right.value.values.count) return false;
        for (let i: uint32 = 0; i < left.value.values.count; i += 1) {
            if (!equal(left.value.values[i], right.value.values[i])) return false;
        }
        return true;
    }
    if (is<Shared<Table>>(left)) {
        if (!is<Shared<Table>>(right) || left.value.size() !== right.value.size()) return false;
        const names = left.value.names();
        for (const name of names) {
            if (!right.value.has(name)) return false;
            if (!equal(left.value.value(name), right.value.value(name))) return false;
        }
        return true;
    }
    if (is<Shared<Resource>>(left)) return is<Shared<Resource>>(right) && left.value.path === right.value.path;
    return is<Shared<Subject>>(right) && left.value.label() === right.value.label();
}

// The number a value stands for next to a number. A collection counts its
// members and anything else is zero.
function weight(value: Value): float64 {
    if (is<int64 | float64>(value)) return asFloat(value);
    if (is<Named>(value)) return float64(value.number);
    if (is<boolean>(value)) return value ? 1.0 : 0.0;
    if (is<string>(value)) return readFloat(value) ?? 0.0;
    if (is<Shared<Items>>(value)) return float64(value.value.values.count);
    if (is<Shared<Table>>(value)) return float64(value.value.size());
    return 0.0;
}

// Less than zero if the first value comes first, zero if neither does.
export function order(left: Value, right: Value): int32 {
    if (is<Moment>(left) && is<Moment>(right)) return left.before(right) ? -1 : right.before(left) ? 1 : 0;
    if (is<int64>(left) && is<int64>(right)) return left < right ? -1 : left > right ? 1 : 0;
    if (is<string | SafeText>(left) && is<string | SafeText>(right)) return show(left).compare(show(right));
    const first = weight(left);
    const second = weight(right);
    return first < second ? -1 : first > second ? 1 : 0;
}

type Test = (left: Value, right: Value) => boolean;

function all(input: mut<Arguments>, test: Test): Value {
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        if (!test(input.at(0), input.at(i))) return false;
    }
    return true;
}

function isDefault(input: mut<Arguments>): Value {
    const value = input.at(input.size() - 1);
    // False is a choice somebody made, unlike an empty text.
    return is<boolean>(value) || truth(value) ? copy(value) : input.value(0);
}

function isEqual(input: mut<Arguments>): Value {
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        if (equal(input.at(0), input.at(i))) return true;
    }
    return false;
}

function isDifferent(left: Value, right: Value): boolean { return !equal(left, right); }
function isLess(left: Value, right: Value): boolean { return order(left, right) < 0; }
function isAtMost(left: Value, right: Value): boolean { return order(left, right) <= 0; }
function isGreater(left: Value, right: Value): boolean { return order(left, right) > 0; }
function isAtLeast(left: Value, right: Value): boolean { return order(left, right) >= 0; }

function notValue(input: mut<Arguments>): Value { return !truth(input.at(0)); }

function choose(input: mut<Arguments>): Value {
    return input.value(truth(input.at(0)) ? uint32(1) : uint32(2));
}

export function addCompare(operations: mut<Operations>, many: uint32): void {
    operations.entries.add(new Entry("eq compare.Eq", 2, many, isEqual));
    operations.entries.add(new Entry("ne compare.Ne", 2, many, (input: mut<Arguments>): Value => all(input, isDifferent)));
    operations.entries.add(new Entry("lt compare.Lt", 2, many, (input: mut<Arguments>): Value => all(input, isLess)));
    operations.entries.add(new Entry("le compare.Le", 2, many, (input: mut<Arguments>): Value => all(input, isAtMost)));
    operations.entries.add(new Entry("gt compare.Gt", 2, many, (input: mut<Arguments>): Value => all(input, isGreater)));
    operations.entries.add(new Entry("ge compare.Ge", 2, many, (input: mut<Arguments>): Value => all(input, isAtLeast)));
    operations.entries.add(new Entry("not", 1, 1, notValue));
    operations.entries.add(new Entry("cond compare.Conditional", 3, 3, choose));
    operations.entries.add(new Entry("default compare.Default", 1, 2, isDefault));
}

import type { Shared } from "tsonic/resources";
import type { Resource } from "../assets/resource.js";
import { at, count } from "../native/list.js";
import { compareText, length, toFloat } from "../native/text.js";
import type { Operations } from "../template/operations.js";
import { type Arguments, asFloat } from "../template/run.js";
import { show } from "../template/show.js";
import { type Items, Named, type SafeText, type Subject, type Table, truth, type Value } from "../template/value.js";
import { Moment } from "../time.js";

export function equal(left: Value, right: Value): boolean {
    if (is<Named>(left)) return equal(left.number, right);
    if (is<Named>(right)) return equal(left, right.number);
    if (left === null || right === null) return left === null && right === null;
    if (is<boolean>(left)) return is<boolean>(right) && left === right;
    if (is<int64>(left) && is<int64>(right)) return left === right;
    if (is<int64 | float64>(left)) return is<int64 | float64>(right) && asFloat(left) === asFloat(right);
    if (is<string | SafeText>(left)) return is<string | SafeText>(right) && show(left) === show(right);
    if (is<Moment>(left)) return is<Moment>(right) && left.seconds === right.seconds && left.nanoseconds === right.nanoseconds;
    if (is<Shared<Items>>(left)) {
        if (!is<Shared<Items>>(right) || count(left.value.values) !== count(right.value.values)) return false;
        for (let i: uint32 = 0; i < count(left.value.values); i += 1) {
            if (!equal(at(left.value.values, i), at(right.value.values, i))) return false;
        }
        return true;
    }
    if (is<Shared<Table>>(left)) {
        if (!is<Shared<Table>>(right) || left.value.size() !== right.value.size()) return false;
        for (let i: uint32 = 0; i < left.value.size(); i += 1) {
            const other = right.value.find(left.value.name(i));
            if (other === null || !equal(left.value.value(i), right.value.value(other))) return false;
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
    if (is<string>(value)) return toFloat(value) ?? 0.0;
    if (is<Shared<Items>>(value)) return float64(count(value.value.values));
    if (is<Shared<Table>>(value)) return float64(value.value.size());
    return 0.0;
}

// Less than zero if the first value comes first, zero if neither does.
export function order(left: Value, right: Value): int32 {
    if (is<Moment>(left) && is<Moment>(right)) return left.before(right) ? -1 : right.before(left) ? 1 : 0;
    if (is<int64>(left) && is<int64>(right)) return left < right ? -1 : left > right ? 1 : 0;
    if (is<string | SafeText>(left) && is<string | SafeText>(right)) return compareText(show(left), show(right));
    const first = weight(left);
    const second = weight(right);
    return first < second ? -1 : first > second ? 1 : 0;
}

type Test = (left: Value, right: Value) => boolean;

function all(input: mut<Arguments>, test: Test): Value {
    for (let i: uint32 = 1; i < input.size(); i += 1) if (!test(input.at(0), input.at(i))) return false;
    return true;
}

function isDefault(input: mut<Arguments>): Value {
    const value = input.at(input.size() - 1);
    // False is a choice somebody made, unlike an empty text.
    return is<boolean>(value) || truth(value) ? copy(value) : input.value(0);
}

function isEqual(input: mut<Arguments>): Value {
    for (let i: uint32 = 1; i < input.size(); i += 1) if (equal(input.at(0), input.at(i))) return true;
    return false;
}

export function addCompare(operations: mut<Operations>, many: uint32): void {
    operations.add("eq compare.Eq", 2, many, isEqual);
    operations.add("ne compare.Ne", 2, many, (input: mut<Arguments>): Value => all(input, (left: Value, right: Value): boolean => !equal(left, right)));
    operations.add("lt compare.Lt", 2, many, (input: mut<Arguments>): Value => all(input, (left: Value, right: Value): boolean => order(left, right) < 0));
    operations.add("le compare.Le", 2, many, (input: mut<Arguments>): Value => all(input, (left: Value, right: Value): boolean => order(left, right) <= 0));
    operations.add("gt compare.Gt", 2, many, (input: mut<Arguments>): Value => all(input, (left: Value, right: Value): boolean => order(left, right) > 0));
    operations.add("ge compare.Ge", 2, many, (input: mut<Arguments>): Value => all(input, (left: Value, right: Value): boolean => order(left, right) >= 0));
    operations.add("not", 1, 1, (input: mut<Arguments>): Value => !truth(input.at(0)));
    operations.add("cond compare.Conditional", 3, 3, (input: mut<Arguments>): Value => input.value(truth(input.at(0)) ? uint32(1) : uint32(2)));
    operations.add("default compare.Default", 1, 2, isDefault);
}

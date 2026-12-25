// The collection functions that templates can call.
import { compareNames, sortedPositions } from "../../text/order";
import { Entry, type Operations } from "../../values/operations";
import { Arguments } from "../../values/arguments";
import { argumentText, show, textOf } from "../../format/show";
import { Items, itemsOf, Table, tableOf } from "../../values/value";
import type { SafeText, Subject, Value } from "../../values/value";
import { equal, order } from "./compare";

function has(values: Value[], value: Value): boolean {
    for (let i: uint32 = 0; i < values.count; i += 1) {
        if (equal(values[i], value)) return true;
    }
    return false;
}

// The members of a collection from one position to another.
function part(values: Value[], start: uint32, end: uint32): Value {
    let result: Value[] = [];
    for (let i = start; i < end; i += 1) result.add(copy(values[i]));
    return itemsOf(move(result));
}

function appendAll(result: mut<Value[]>, source: Shared<Items>): void {
    for (let i: uint32 = 0; i < source.value.values.count; i += 1) {
        result.add(copy(source.value.values[i]));
    }
}

function all(input: mut<Arguments>): Value {
    let values: Value[] = [];
    for (let i: uint32 = 0; i < input.size(); i += 1) values.add(input.value(i));
    return itemsOf(move(values));
}

function table(input: mut<Arguments>): Value {
    if (input.size() % 2 !== 0) input.fail("every name needs a value");
    let result = new Table(false);
    for (let i: uint32 = 0; i < input.size(); i += 2) result.set(argumentText(input, i), input.value(i + 1));
    return tableOf(move(result));
}

function member(owner: Value, name: string, input: mut<Arguments>): Value {
    if (is<Shared<Table>>(owner)) return owner.value.get(name);
    if (is<Shared<Subject>>(owner)) {
        let values: Value[] = [];
        let inner = new Arguments(
            input.templates,
            input.source,
            input.state,
            name,
            input.position,
            move(values)
        );
        return owner.value.member(name, inner);
    }
    return null;
}

// Follows a path such as `.Params.author.name`.
export function along(owner: Value, path: string, input: mut<Arguments>): Value {
    let value = copy(owner);
    let at = path.start;
    const code = at.code;
    if (code !== null && code === ".".code) {
        const next = at.next();
        if (next !== null) at = next;
    }
    while (at < path.end) {
        const dot = path.find(".", at);
        const end = dot ?? path.end;
        const nextValue = member(value, path.slice(at, end), input);
        value = move(nextValue);
        if (dot === null) break;
        const next = dot.next();
        if (next === null) break;
        at = next;
    }
    return move(value);
}

function index(input: mut<Arguments>): Value {
    let value = input.value(0);
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        const key = input.at(i);
        if (is<Shared<Items>>(value)) {
            const position = input.integer(i);
            if (position < 0 || position >= int64(value.value.values.count)) return null;
            const next = copy(value.value.values[uint32(position)]);
            value = move(next);
        } else if (is<Shared<Table>>(value)) {
            const next = value.value.get(show(key));
            value = move(next);
        } else if (value === null) return null;
        else input.fail("only a slice or a map can be indexed");
    }
    return move(value);
}

function size(input: mut<Arguments>): Value {
    const value = input.at(0);
    if (is<Shared<Items>>(value)) return int64(value.value.values.count);
    if (is<Shared<Table>>(value)) return int64(value.value.size());
    if (is<string | SafeText>(value)) return int64(show(value).byteCount);
    if (value === null) return int64(0);
    input.fail("this value has no length");
}

function isSet(input: mut<Arguments>): Value {
    const owner = input.at(0);
    if (is<Shared<Table>>(owner)) return owner.value.has(argumentText(input, 1));
    if (is<Shared<Items>>(owner)) {
        const position = input.integer(1);
        return position >= 0 && position < int64(owner.value.values.count);
    }
    return false;
}

function inside(input: mut<Arguments>): Value {
    const owner = input.at(0);
    if (is<Shared<Items>>(owner)) return has(owner.value.values, input.at(1));
    if (is<string | SafeText>(owner)) {
        const needle = argumentText(input, 1);
        return !needle.isEmpty && show(owner).contains(needle);
    }
    return false;
}

function first(input: mut<Arguments>): Value {
    const items = input.items(1);
    const wanted = input.size32(0);
    const total = items.value.values.count;
    return part(items.value.values, 0, wanted < total ? wanted : total);
}

function last(input: mut<Arguments>): Value {
    const items = input.items(1);
    const wanted = input.size32(0);
    const total = items.value.values.count;
    return part(items.value.values, wanted < total ? total - wanted : uint32(0), total);
}

function after(input: mut<Arguments>): Value {
    const items = input.items(1);
    const start = input.size32(0);
    const total = items.value.values.count;
    return part(items.value.values, start < total ? start : total, total);
}

// The last argument is the slice to extend. One slice in front of it is joined to it.
function extended(input: mut<Arguments>): Value {
    const last = input.size() - 1;
    let result: Value[] = [];
    const target = input.at(last);
    if (is<Shared<Items>>(target)) {
        appendAll(result, target);
    } else if (target !== null) input.fail("the last argument has to be a slice");
    const only = input.at(0);
    if (last === 1 && is<Shared<Items>>(only)) {
        appendAll(result, only);
    } else {
        for (let i: uint32 = 0; i < last; i += 1) result.add(input.value(i));
    }
    return itemsOf(move(result));
}

// The members of one or two slices that pass a test, each once.
function distinct(sources: Shared<Items>[], keep: (value: Value) => boolean): Value {
    let result: Value[] = [];
    for (let i: uint32 = 0; i < sources.count; i += 1) {
        const source: borrow<Shared<Items>> = sources[i];
        for (let j: uint32 = 0; j < source.value.values.count; j += 1) {
            const value: borrow<Value> = source.value.values[j];
            if (keep(value) && !has(result, value)) result.add(copy(value));
        }
    }
    return itemsOf(move(result));
}

function itemsOrNone(input: mut<Arguments>, index: uint32): Shared<Items> {
    if (input.at(index) !== null) return input.items(index);
    return emptyItems();
}

function emptyItems(): Shared<Items> {
    let values: Value[] = [];
    return new Shared<Items>(new Items(move(values)));
}

function union(input: mut<Arguments>): Value {
    let sources: Shared<Items>[] = [];
    sources.add(itemsOrNone(input, 0));
    sources.add(itemsOrNone(input, 1));
    return distinct(sources, (value: Value): boolean => true);
}

function intersection(input: mut<Arguments>): Value {
    const second = itemsOrNone(input, 1);
    let sources: Shared<Items>[] = [];
    sources.add(itemsOrNone(input, 0));
    return distinct(sources, (value: Value): boolean => has(second.value.values, value));
}

function unique(input: mut<Arguments>): Value {
    let sources: Shared<Items>[] = [];
    sources.add(itemsOrNone(input, 0));
    return distinct(sources, (value: Value): boolean => true);
}

// The members of the last slice that are in none of the others.
function complement(input: mut<Arguments>): Value {
    const source = input.items(input.size() - 1);
    let result: Value[] = [];
    for (let i: uint32 = 0; i < source.value.values.count; i += 1) {
        const value: borrow<Value> = source.value.values[i];
        let excluded = false;
        for (let j: uint32 = 0; j < input.size() - 1; j += 1) {
            const other = input.items(j);
            if (has(other.value.values, value)) excluded = true;
        }
        if (!excluded) result.add(copy(value));
    }
    return itemsOf(move(result));
}

function reversed(input: mut<Arguments>): Value {
    const items = input.items(0);
    let result: Value[] = [];
    for (let i: uint32 = items.value.values.count; i > 0; i -= 1) {
        result.add(copy(items.value.values[i - 1]));
    }
    return itemsOf(move(result));
}

function sequence(input: mut<Arguments>): Value {
    let start: int64 = 1;
    let step: int64 = 1;
    let end = input.integer(input.size() - 1);
    if (input.size() === 1) {
        if (end === 0) {
            let empty: Value[] = [];
            return itemsOf(move(empty));
        }
        if (end < 0) start = -1;
    } else start = input.integer(0);
    if (end < start) step = -1;
    if (input.size() === 3) {
        step = input.integer(1);
        if (step === 0 || (start < end && step < 0) || (start > end && step > 0)) {
            input.fail("the step does not lead to the end");
        }
    }
    if ((end - start) / step >= 1000000) input.fail("the sequence is too long");
    let result: Value[] = [];
    for (let value = start; step > 0 ? value <= end : value >= end; value += step) result.add(value);
    return itemsOf(move(result));
}

// Hugo sorts text the way a dictionary does and everything else by value.
function comesBefore(left: Value, right: Value): boolean {
    if (is<string>(left) && is<string>(right)) return compareNames(left, right) < 0;
    return order(left, right) < 0;
}

function sort(input: mut<Arguments>): Value {
    const source = input.value(0);
    if (source === null) return null;
    const path = input.size() > 1 ? argumentText(input, 1) : "";
    const descending = input.size() > 2 && argumentText(input, 2).lower() === "desc";
    const whole = path === "" || path === "value";
    let keys: Value[] = [];
    let values: Value[] = [];
    if (is<Shared<Table>>(source)) {
        for (const name of source.value.names()) {
            const value = source.value.value(name);
            if (path === "" || path === "key") keys.add(name);
            else keys.add(whole ? copy(value) : along(value, path, input));
            values.add(copy(value));
        }
    } else {
        const items = input.items(0);
        for (let i: uint32 = 0; i < items.value.values.count; i += 1) {
            const value: borrow<Value> = items.value.values[i];
            keys.add(whole ? copy(value) : along(value, path, input));
            values.add(copy(value));
        }
    }
    const positions = sortedPositions(keys.count, (first: uint32, second: uint32): boolean =>
        descending ? comesBefore(keys[second], keys[first]) : comesBefore(keys[first], keys[second]));
    let result: Value[] = [];
    for (const position of positions) result.add(copy(values[position]));
    return itemsOf(move(result));
}

function matches(actual: Value, operator: string, wanted: Value, input: mut<Arguments>): boolean {
    if (operator === "=" || operator === "==" || operator === "eq") return equal(actual, wanted);
    if (operator === "!=" || operator === "<>" || operator === "ne") return !equal(actual, wanted);
    if (operator === "in" || operator === "not in") {
        let found = false;
        if (is<Shared<Items>>(wanted)) found = has(wanted.value.values, actual);
        else if (is<string>(wanted) && is<string>(actual)) found = wanted.contains(actual);
        return found === (operator === "in");
    }
    if (operator === "intersect") {
        if (!is<Shared<Items>>(wanted) || !is<Shared<Items>>(actual)) return false;
        for (let i: uint32 = 0; i < actual.value.values.count; i += 1) {
            if (has(wanted.value.values, actual.value.values[i])) return true;
        }
        return false;
    }
    if (actual === null || wanted === null) return false;
    if (operator === ">" || operator === "gt") return order(actual, wanted) > 0;
    if (operator === ">=" || operator === "ge") return order(actual, wanted) >= 0;
    if (operator === "<" || operator === "lt") return order(actual, wanted) < 0;
    if (operator === "<=" || operator === "le") return order(actual, wanted) <= 0;
    input.fail("there is no such operator");
}

function where(input: mut<Arguments>): Value {
    if (input.at(0) === null) return null;
    const items = input.items(0);
    const path = argumentText(input, 1);
    const operator = input.size() === 4 ? argumentText(input, 2).lower() : "=";
    const wanted = input.value(input.size() - 1);
    let result: Value[] = [];
    for (let i: uint32 = 0; i < items.value.values.count; i += 1) {
        const value: borrow<Value> = items.value.values[i];
        const actual = along(value, path, input);
        if (matches(actual, operator, wanted, input)) result.add(copy(value));
    }
    return itemsOf(move(result));
}

function delimit(input: mut<Arguments>): Value {
    const source = input.at(0);
    let values: Value[] = [];
    if (is<Shared<Table>>(source)) {
        for (const name of source.value.names()) values.add(copy(source.value.value(name)));
    } else if (source !== null) {
        const items = input.items(0);
        appendAll(values, items);
    }
    const total = values.count;
    let output: string[] = [];
    for (let i: uint32 = 0; i < total; i += 1) {
        if (i !== 0) output.add(i === total - 1 && input.size() === 3 ? argumentText(input, 2) : argumentText(input, 1));
        output.add(textOf(values[i]));
    }
    return output.join("");
}

// Later maps win. Maps inside maps are merged too.
function merged(under: Table, over: Table): Value {
    let result = new Table(false);
    for (const name of under.names()) result.set(name, copy(under.value(name)));
    for (const name of over.names()) {
        const value = copy(over.value(name));
        const lower = result.get(name);
        if (is<Shared<Table>>(value) && is<Shared<Table>>(lower)) {
            result.set(name, merged(lower.value, value.value));
        } else result.set(name, move(value));
    }
    return tableOf(move(result));
}

function merge(input: mut<Arguments>): Value {
    let result = input.table(0);
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        const over = input.table(i);
        const next = merged(result.value, over.value);
        if (is<Shared<Table>>(next)) result = move(next);
    }
    return move(result);
}

export function addCollections(operations: mut<Operations>, many: uint32): void {
    operations.entries.add(new Entry("slice collections.Slice", 0, many, all));
    operations.entries.add(new Entry("dict collections.Dictionary", 0, many, table));
    operations.entries.add(new Entry("index collections.Index", 1, many, index));
    operations.entries.add(new Entry("len", 1, 1, size));
    operations.entries.add(new Entry("isset collections.IsSet", 2, 2, isSet));
    operations.entries.add(new Entry("in collections.In", 2, 2, inside));
    operations.entries.add(new Entry("first collections.First", 2, 2, first));
    operations.entries.add(new Entry("last collections.Last", 2, 2, last));
    operations.entries.add(new Entry("after collections.After", 2, 2, after));
    operations.entries.add(new Entry("append collections.Append", 2, many, extended));
    operations.entries.add(new Entry("union collections.Union", 2, 2, union));
    operations.entries.add(new Entry("intersect collections.Intersect", 2, 2, intersection));
    operations.entries.add(new Entry("uniq collections.Uniq", 1, 1, unique));
    operations.entries.add(new Entry("complement collections.Complement", 2, many, complement));
    operations.entries.add(new Entry("collections.Reverse", 1, 1, reversed));
    operations.entries.add(new Entry("seq collections.Seq", 1, 3, sequence));
    operations.entries.add(new Entry("sort collections.Sort", 1, 3, sort));
    operations.entries.add(new Entry("where collections.Where", 3, 4, where));
    operations.entries.add(new Entry("delimit collections.Delimit", 2, 3, delimit));
    operations.entries.add(new Entry("merge collections.Merge", 1, many, merge));
    operations.entries.add(new Entry("reflect.IsMap", 1, 1, (input: mut<Arguments>): Value => is<Shared<Table>>(input.at(0))));
    operations.entries.add(new Entry("reflect.IsSlice", 1, 1, (input: mut<Arguments>): Value => is<Shared<Items>>(input.at(0))));
}

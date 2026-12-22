import { Shared } from "tsonic/resources";
import { append, at, count, createList, type List } from "../native/list.js";
import { builder, byteLength, codeAt, collate, find, finish, length, lower, put, slice } from "../native/text.js";
import { sortedPositions } from "../order.js";
import type { Operations } from "../template/operations.js";
import { Arguments } from "../template/run.js";
import { show } from "../template/show.js";
import { Items, itemsOf, type SafeText, type Subject, Table, tableOf, type Value } from "../template/value.js";
import { equal, order } from "./compare.js";

function has(values: List<Value>, value: Value): boolean {
    for (let i: uint32 = 0; i < count(values); i += 1) if (equal(at(values, i), value)) return true;
    return false;
}

// The members of a collection from one position to another.
function part(values: List<Value>, start: uint32, end: uint32): Value {
    let result = createList<Value>();
    for (let i = start; i < end; i += 1) append<Value>(result, copy(at(values, i)));
    return itemsOf(move(result));
}

function all(input: mut<Arguments>): Value {
    let values = createList<Value>();
    for (let i: uint32 = 0; i < input.size(); i += 1) append<Value>(values, input.value(i));
    return itemsOf(move(values));
}

function table(input: mut<Arguments>): Value {
    if (input.size() % 2 !== 0) input.fail("every name needs a value");
    let result = new Table(false);
    for (let i: uint32 = 0; i < input.size(); i += 2) result.set(input.text(i), input.value(i + 1));
    return tableOf(move(result));
}

function member(owner: Value, name: string, input: mut<Arguments>): Value {
    if (is<Shared<Table>>(owner)) return owner.value.get(name);
    if (is<Shared<Subject>>(owner)) {
        let inner = new Arguments(input.templates, input.source, input.state, name, input.position, createList<Value>());
        return owner.value.member(name, inner);
    }
    return null;
}

// Follows a path such as `.Params.author.name`.
export function along(owner: Value, path: string, input: mut<Arguments>): Value {
    let value = copy(owner);
    let start: uint32 = codeAt(path, 0) === 46 ? 1 : 0;
    while (start < length(path)) {
        const end = find(path, ".", start) ?? length(path);
        const next = member(value, slice(path, start, end), input);
        value = move(next);
        start = end + 1;
    }
    return move(value);
}

function index(input: mut<Arguments>): Value {
    let value = input.value(0);
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        const key = input.at(i);
        if (is<Shared<Items>>(value)) {
            const position = input.integer(i);
            if (position < 0 || position >= int64(count(value.value.values))) return null;
            const next = copy(at(value.value.values, uint32(position)));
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
    if (is<Shared<Items>>(value)) return int64(count(value.value.values));
    if (is<Shared<Table>>(value)) return int64(value.value.size());
    if (is<string | SafeText>(value)) return int64(byteLength(show(value)));
    if (value === null) return int64(0);
    input.fail("this value has no length");
}

function isSet(input: mut<Arguments>): Value {
    const owner = input.at(0);
    if (is<Shared<Table>>(owner)) return owner.value.find(input.text(1)) !== null;
    if (is<Shared<Items>>(owner)) {
        const position = input.integer(1);
        return position >= 0 && position < int64(count(owner.value.values));
    }
    return false;
}

function inside(input: mut<Arguments>): Value {
    const owner = input.at(0);
    if (is<Shared<Items>>(owner)) return has(owner.value.values, input.at(1));
    if (is<string | SafeText>(owner)) return length(input.text(1)) !== 0 && find(show(owner), input.text(1), 0) !== null;
    return false;
}

function first(input: mut<Arguments>): Value {
    const items = input.items(1);
    const wanted = input.size32(0);
    const total = count(items.value.values);
    return part(items.value.values, 0, wanted < total ? wanted : total);
}

function last(input: mut<Arguments>): Value {
    const items = input.items(1);
    const wanted = input.size32(0);
    const total = count(items.value.values);
    return part(items.value.values, wanted < total ? total - wanted : uint32(0), total);
}

function after(input: mut<Arguments>): Value {
    const items = input.items(1);
    const start = input.size32(0);
    const total = count(items.value.values);
    return part(items.value.values, start < total ? start : total, total);
}

// The last argument is the slice to extend. One slice in front of it is joined to it.
function extended(input: mut<Arguments>): Value {
    const last = input.size() - 1;
    let result = createList<Value>();
    const target = input.at(last);
    if (is<Shared<Items>>(target)) {
        for (let i: uint32 = 0; i < count(target.value.values); i += 1) append<Value>(result, copy(at(target.value.values, i)));
    } else if (target !== null) input.fail("the last argument has to be a slice");
    const only = input.at(0);
    if (last === 1 && is<Shared<Items>>(only)) {
        for (let i: uint32 = 0; i < count(only.value.values); i += 1) append<Value>(result, copy(at(only.value.values, i)));
    } else for (let i: uint32 = 0; i < last; i += 1) append<Value>(result, input.value(i));
    return itemsOf(move(result));
}

// The members of one or two slices that pass a test, each once.
function distinct(sources: List<Shared<Items>>, keep: (value: Value) => boolean): Value {
    let result = createList<Value>();
    for (let i: uint32 = 0; i < count(sources); i += 1) {
        const source = copy(at(sources, i));
        for (let j: uint32 = 0; j < count(source.value.values); j += 1) {
            const value = at(source.value.values, j);
            if (keep(value) && !has(result, value)) append<Value>(result, copy(value));
        }
    }
    return itemsOf(move(result));
}

function itemsOrNone(input: mut<Arguments>, index: uint32): Shared<Items> {
    if (input.at(index) !== null) return input.items(index);
    return emptyItems();
}

function emptyItems(): Shared<Items> { return new Shared<Items>(new Items(createList<Value>())); }

function union(input: mut<Arguments>): Value {
    let sources = createList<Shared<Items>>();
    append<Shared<Items>>(sources, itemsOrNone(input, 0));
    append<Shared<Items>>(sources, itemsOrNone(input, 1));
    return distinct(sources, (value: Value): boolean => true);
}

function intersection(input: mut<Arguments>): Value {
    const second = itemsOrNone(input, 1);
    let sources = createList<Shared<Items>>();
    append<Shared<Items>>(sources, itemsOrNone(input, 0));
    return distinct(sources, (value: Value): boolean => has(second.value.values, value));
}

function unique(input: mut<Arguments>): Value {
    let sources = createList<Shared<Items>>();
    append<Shared<Items>>(sources, itemsOrNone(input, 0));
    return distinct(sources, (value: Value): boolean => true);
}

// The members of the last slice that are in none of the others.
function complement(input: mut<Arguments>): Value {
    const source = input.items(input.size() - 1);
    let result = createList<Value>();
    for (let i: uint32 = 0; i < count(source.value.values); i += 1) {
        const value = at(source.value.values, i);
        let excluded = false;
        for (let j: uint32 = 0; j < input.size() - 1; j += 1) {
            const other = input.items(j);
            if (has(other.value.values, value)) excluded = true;
        }
        if (!excluded) append<Value>(result, copy(value));
    }
    return itemsOf(move(result));
}

function reversed(input: mut<Arguments>): Value {
    const items = input.items(0);
    let result = createList<Value>();
    for (let i = count(items.value.values); i > 0; i -= 1) append<Value>(result, copy(at(items.value.values, i - 1)));
    return itemsOf(move(result));
}

function sequence(input: mut<Arguments>): Value {
    let start: int64 = 1;
    let step: int64 = 1;
    let end = input.integer(input.size() - 1);
    if (input.size() === 1) {
        if (end === 0) return itemsOf(createList<Value>());
        if (end < 0) start = -1;
    } else start = input.integer(0);
    if (end < start) step = -1;
    if (input.size() === 3) {
        step = input.integer(1);
        if (step === 0 || (start < end && step < 0) || (start > end && step > 0)) input.fail("the step does not lead to the end");
    }
    if ((end - start) / step >= 1000000) input.fail("the sequence is too long");
    let result = createList<Value>();
    for (let value = start; step > 0 ? value <= end : value >= end; value += step) append<Value>(result, value);
    return itemsOf(move(result));
}

// Hugo sorts text the way a dictionary does and everything else by value.
function comesBefore(left: Value, right: Value): boolean {
    if (is<string>(left) && is<string>(right)) return collate(left, right) < 0;
    return order(left, right) < 0;
}

function sort(input: mut<Arguments>): Value {
    const source = input.value(0);
    if (source === null) return null;
    const path = input.size() > 1 ? input.text(1) : "";
    const descending = input.size() > 2 && lower(input.text(2)) === "desc";
    const whole = path === "" || path === "value";
    let keys = createList<Value>();
    let values = createList<Value>();
    if (is<Shared<Table>>(source)) {
        for (let i: uint32 = 0; i < source.value.size(); i += 1) {
            const value = source.value.value(i);
            if (path === "" || path === "key") append<Value>(keys, source.value.name(i));
            else append<Value>(keys, whole ? copy(value) : along(value, path, input));
            append<Value>(values, copy(value));
        }
    } else {
        const items = input.items(0);
        for (let i: uint32 = 0; i < count(items.value.values); i += 1) {
            const value = at(items.value.values, i);
            append<Value>(keys, whole ? copy(value) : along(value, path, input));
            append<Value>(values, copy(value));
        }
    }
    const order = sortedPositions(count(keys), (first: uint32, second: uint32): boolean =>
        descending ? comesBefore(at(keys, second), at(keys, first)) : comesBefore(at(keys, first), at(keys, second)));
    let result = createList<Value>();
    for (let i: uint32 = 0; i < count(order); i += 1) append<Value>(result, copy(at(values, at(order, i))));
    return itemsOf(move(result));
}

function matches(actual: Value, operator: string, wanted: Value, input: mut<Arguments>): boolean {
    if (operator === "=" || operator === "==" || operator === "eq") return equal(actual, wanted);
    if (operator === "!=" || operator === "<>" || operator === "ne") return !equal(actual, wanted);
    if (operator === "in" || operator === "not in") {
        const found = is<Shared<Items>>(wanted) ? has(wanted.value.values, actual)
            : is<string>(wanted) && is<string>(actual) && find(wanted, actual, 0) !== null;
        return found === (operator === "in");
    }
    if (operator === "intersect") {
        if (!is<Shared<Items>>(wanted) || !is<Shared<Items>>(actual)) return false;
        for (let i: uint32 = 0; i < count(actual.value.values); i += 1) if (has(wanted.value.values, at(actual.value.values, i))) return true;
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
    const path = input.text(1);
    const operator = input.size() === 4 ? lower(input.text(2)) : "=";
    const wanted = input.value(input.size() - 1);
    let result = createList<Value>();
    for (let i: uint32 = 0; i < count(items.value.values); i += 1) {
        const value = at(items.value.values, i);
        const actual = along(value, path, input);
        if (matches(actual, operator, wanted, input)) append<Value>(result, copy(value));
    }
    return itemsOf(move(result));
}

function delimit(input: mut<Arguments>): Value {
    const source = input.at(0);
    let values = createList<Value>();
    if (is<Shared<Table>>(source)) {
        const positions = source.value.order();
        for (let i: uint32 = 0; i < count(positions); i += 1) append<Value>(values, copy(source.value.value(at(positions, i))));
    } else if (source !== null) {
        const items = input.items(0);
        for (let i: uint32 = 0; i < count(items.value.values); i += 1) append<Value>(values, copy(at(items.value.values, i)));
    }
    const total = count(values);
    let output = builder();
    for (let i: uint32 = 0; i < total; i += 1) {
        if (i !== 0) put(output, i === total - 1 && input.size() === 3 ? input.text(2) : input.text(1));
        put(output, show(at(values, i)));
    }
    return finish(output);
}

// Later maps win. Maps inside maps are merged too.
function merged(under: Table, over: Table): Value {
    let result = new Table(false);
    for (let i: uint32 = 0; i < under.size(); i += 1) result.set(under.name(i), copy(under.value(i)));
    for (let i: uint32 = 0; i < over.size(); i += 1) {
        const value = over.value(i);
        const lower = result.get(over.name(i));
        if (is<Shared<Table>>(value) && is<Shared<Table>>(lower)) result.set(over.name(i), merged(lower.value, value.value));
        else result.set(over.name(i), copy(value));
    }
    return tableOf(move(result));
}

function merge(input: mut<Arguments>): Value {
    let result = input.table(0);
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        const over = input.table(i);
        const next = merged(result.value, over.value);
        if (is<Shared<Table>>(next)) result = copy(next);
    }
    return move(result);
}

export function addCollections(operations: mut<Operations>, many: uint32): void {
    operations.add("slice collections.Slice", 0, many, all);
    operations.add("dict collections.Dictionary", 0, many, table);
    operations.add("index collections.Index", 1, many, index);
    operations.add("len", 1, 1, size);
    operations.add("isset collections.IsSet", 2, 2, isSet);
    operations.add("in collections.In", 2, 2, inside);
    operations.add("first collections.First", 2, 2, first);
    operations.add("last collections.Last", 2, 2, last);
    operations.add("after collections.After", 2, 2, after);
    operations.add("append collections.Append", 2, many, extended);
    operations.add("union collections.Union", 2, 2, union);
    operations.add("intersect collections.Intersect", 2, 2, intersection);
    operations.add("uniq collections.Uniq", 1, 1, unique);
    operations.add("complement collections.Complement", 2, many, complement);
    operations.add("collections.Reverse", 1, 1, reversed);
    operations.add("seq collections.Seq", 1, 3, sequence);
    operations.add("sort collections.Sort", 1, 3, sort);
    operations.add("where collections.Where", 3, 4, where);
    operations.add("delimit collections.Delimit", 2, 3, delimit);
    operations.add("merge collections.Merge", 1, many, merge);
    operations.add("reflect.IsMap", 1, 1, (input: mut<Arguments>): Value => is<Shared<Table>>(input.at(0)));
    operations.add("reflect.IsSlice", 1, 1, (input: mut<Arguments>): Value => is<Shared<Items>>(input.at(0)));
}

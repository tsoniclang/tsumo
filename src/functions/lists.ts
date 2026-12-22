import type { Shared } from "tsonic/resources";
import { matchesName } from "../assets/library.js";
import type { Resource } from "../assets/resource.js";
import { append, at, count, createList, edit, type List } from "../native/list.js";
import { concat, length, lower, slice } from "../native/text.js";
import { sortedPositions } from "../order.js";
import type { Arguments } from "../template/run.js";
import { show } from "../template/show.js";
import { type Items, itemsOf, type Subject, Table, tableOf, truth, type Value } from "../template/value.js";
import { Moment } from "../time.js";
import { along } from "./collections.js";
import { order } from "./compare.js";

// The methods of a list of pages, such as `.Pages.ByTitle.Reverse`.

function turned(items: List<Value>): Value {
    let result = createList<Value>();
    for (let i = count(items); i > 0; i -= 1) append<Value>(result, copy(at(items, i - 1)));
    return itemsOf(move(result));
}

function keysOf(items: List<Value>, path: string, input: mut<Arguments>): List<Value> {
    let keys = createList<Value>();
    for (let i: uint32 = 0; i < count(items); i += 1) append<Value>(keys, along(at(items, i), path, input));
    return move(keys);
}

// A page without a weight comes after the ones that have one.
function weightBefore(first: Value, second: Value): boolean {
    if (!truth(first)) return false;
    return !truth(second) || order(first, second) < 0;
}

function sorted(items: List<Value>, path: string, input: mut<Arguments>): Value {
    const keys = keysOf(items, path, input);
    const weights = path === "Weight";
    const positions = sortedPositions(count(keys), (first: uint32, second: uint32): boolean =>
        weights ? weightBefore(at(keys, first), at(keys, second)) : order(at(keys, first), at(keys, second)) < 0);
    let result = createList<Value>();
    for (let i: uint32 = 0; i < count(positions); i += 1) append<Value>(result, copy(at(items, at(positions, i))));
    return itemsOf(move(result));
}

class Group {
    readonly key: Value;
    readonly name: string;
    pages: List<Value>;

    constructor(key: owned<Value>, name: string) {
        this.key = move(key);
        this.name = name;
        this.pages = createList<Value>();
    }
}

function groupsOf(items: List<Value>, keys: List<Value>, descending: boolean, sort: boolean): Value {
    let names = new Table(false);
    let groups = createList<Group>();
    for (let i: uint32 = 0; i < count(items); i += 1) {
        const name = show(at(keys, i));
        const known = names.get(name);
        let position = count(groups);
        if (is<int64>(known)) position = uint32(known);
        else {
            names.set(name, int64(position));
            append<Group>(groups, new Group(copy(at(keys, i)), name));
        }
        let group: mut<Group> = edit(groups, position);
        append<Value>(group.pages, copy(at(items, i)));
    }
    const positions = sortedPositions(count(groups), (first: uint32, second: uint32): boolean => {
        if (!sort) return first < second;
        const difference = order(at(groups, first).key, at(groups, second).key);
        return descending ? difference > 0 : difference < 0;
    });
    let result = createList<Value>();
    for (let i: uint32 = 0; i < count(positions); i += 1) {
        const group = at(groups, at(positions, i));
        let table = new Table(false);
        table.set("Key", copy(group.key));
        let pages = createList<Value>();
        for (let j: uint32 = 0; j < count(group.pages); j += 1) append<Value>(pages, copy(at(group.pages, j)));
        table.set("Pages", itemsOf(move(pages)));
        append<Value>(result, tableOf(move(table)));
    }
    return itemsOf(move(result));
}

function descends(input: mut<Arguments>, position: uint32, usual: boolean): boolean {
    if (input.size() <= position) return usual;
    const text = input.text(position);
    return text === "desc" || text === "reverse";
}

// Pages in groups by date, with the newest group first.
function byDate(items: List<Value>, path: string, input: mut<Arguments>): Value {
    const layout = input.text(0);
    const dates = sorted(items, path, input);
    if (!is<Shared<Items>>(dates)) return null;
    const descending = descends(input, 1, true);
    const pages = descending ? turned(dates.value.values) : copy(dates);
    if (!is<Shared<Items>>(pages)) return null;
    let keys = createList<Value>();
    for (let i: uint32 = 0; i < count(pages.value.values); i += 1) {
        const date = along(at(pages.value.values, i), path, input);
        append<Value>(keys, is<Moment>(date) ? date.format(layout) : "");
    }
    return groupsOf(pages.value.values, keys, false, false);
}

function neighbour(items: List<Value>, input: mut<Arguments>, later: boolean): Value {
    const wanted = input.at(0);
    const label = is<Shared<Subject>>(wanted) ? wanted.value.label() : "";
    for (let i: uint32 = 0; i < count(items); i += 1) {
        const item = at(items, i);
        if (!is<Shared<Subject>>(item) || item.value.label() !== label) continue;
        if (later) return i + 1 < count(items) ? copy(at(items, i + 1)) : null;
        return i > 0 ? copy(at(items, i - 1)) : null;
    }
    return null;
}

// The files of a page that fit a test, or the first one.
function resourcesIn(items: List<Value>, name: string, wanted: string, input: Arguments): Value {
    let values = createList<Value>();
    for (let i: uint32 = 0; i < count(items); i += 1) {
        const item = at(items, i);
        if (!is<Shared<Resource>>(item)) input.fail("this is not a list of resources");
        const fits = name === "ByType" ? item.value.kind() === wanted : name === "Get" ? lower(item.value.name) === lower(wanted)
            : matchesName(wanted, item.value.name);
        if (fits && (name === "Get" || name === "GetMatch")) return copy(item);
        if (fits) append<Value>(values, copy(item));
    }
    return name === "Get" || name === "GetMatch" ? null : itemsOf(move(values));
}

export function listMember(list: Items, name: string, input: mut<Arguments>): Value {
    const items: borrow<List<Value>> = list.values;
    if (name === "Len" || name === "Count") return int64(count(items));
    if (name === "Get" || name === "GetMatch" || name === "Match" || name === "ByType") return resourcesIn(items, name, input.text(0), input);
    if (name === "Reverse") return turned(items);
    if (name === "Pages") {
        let all = createList<Value>();
        for (let i: uint32 = 0; i < count(items); i += 1) append<Value>(all, copy(at(items, i)));
        return itemsOf(move(all));
    }
    if (name === "Limit") {
        const most = input.size32(0);
        let few = createList<Value>();
        for (let i: uint32 = 0; i < count(items) && i < most; i += 1) append<Value>(few, copy(at(items, i)));
        return itemsOf(move(few));
    }
    if (name === "Next") return neighbour(items, input, false);
    if (name === "Prev") return neighbour(items, input, true);
    if (name === "ByParam") return sorted(items, concat("Params.", input.text(0)), input);
    if (name === "ByLastmod") return sorted(items, "Lastmod", input);
    if (name === "ByTitle" || name === "ByLinkTitle" || name === "ByDate" || name === "ByWeight" || name === "ByPublishDate") {
        return sorted(items, slice(name, 2, length(name)), input);
    }
    if (name === "GroupByDate") return byDate(items, "Date", input);
    if (name === "GroupByPublishDate") return byDate(items, "PublishDate", input);
    if (name === "GroupByLastmod") return byDate(items, "Lastmod", input);
    if (name === "GroupBy") return groupsOf(items, keysOf(items, input.text(0), input), descends(input, 1, false), true);
    if (name === "GroupByParam") return groupsOf(items, keysOf(items, concat("Params.", input.text(0)), input), descends(input, 1, false), true);
    input.unknown("slice");
}

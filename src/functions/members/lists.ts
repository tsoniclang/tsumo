import { resourceKind } from "../../assets/resource";
// Template methods of lists of pages, such as `.Pages.ByTitle.Reverse`.
import { matchesName } from "../../assets/library";
import type { Resource } from "../../values/resource";
import { sortedPositions } from "../../text/order";
import type { Arguments } from "../../values/arguments";
import { argumentText, show } from "../../format/show";
import { itemsOf, Table, tableOf, truth } from "../../values/value";
import type { Items, Subject, Value } from "../../values/value";
import type { Moment } from "../../text/time";
import { along } from "./collections";
import { order } from "./compare";

function turned(items: Value[]): Value {
    let result: Value[] = [];
    for (let i = items.count; i > 0; i -= 1) result.add(copy(items[i - 1]));
    return itemsOf(move(result));
}

function keysOf(items: Value[], path: string, input: mut<Arguments>): Value[] {
    let keys: Value[] = [];
    for (let i: uint32 = 0; i < items.count; i += 1) keys.add(along(items[i], path, input));
    return move(keys);
}

// A page without a weight comes after the ones that have one.
function weightBefore(first: Value, second: Value): boolean {
    if (!truth(first)) return false;
    return !truth(second) || order(first, second) < 0;
}

function sorted(items: Value[], path: string, input: mut<Arguments>): Value {
    const keys = keysOf(items, path, input);
    const weights = path === "Weight";
    const positions = sortedPositions(keys.count, (first: uint32, second: uint32): boolean =>
        weights ? weightBefore(keys[first], keys[second])
            : order(keys[first], keys[second]) < 0);
    let result: Value[] = [];
    for (let i: uint32 = 0; i < positions.count; i += 1) {
        result.add(copy(items[positions[i]]));
    }
    return itemsOf(move(result));
}

class Group {
    readonly key: Value;
    pages: Value[];

    constructor(key: owned<Value>) {
        this.key = move(key);
        this.pages = [];
    }
}

function groupsOf(items: Value[], keys: Value[], descending: boolean, sort: boolean): Value {
    let names = new Map<string, uint32>();
    let groups: Group[] = [];
    for (let i: uint32 = 0; i < items.count; i += 1) {
        const name = show(keys[i]);
        const known = names.get(name);
        let position = groups.count;
        if (known !== null) {
            position = known;
        } else {
            names.set(name, position);
            groups.add(new Group(copy(keys[i])));
        }
        groups[position].pages.add(copy(items[i]));
    }
    const positions = sortedPositions(groups.count, (first: uint32, second: uint32): boolean => {
        if (!sort) return first < second;
        const difference = order(groups[first].key, groups[second].key);
        return descending ? difference > 0 : difference < 0;
    });
    let result: Value[] = [];
    for (let i: uint32 = 0; i < positions.count; i += 1) {
        const group: borrow<Group> = groups[positions[i]];
        let table = new Table(false);
        table.set("Key", copy(group.key));
        let pages: Value[] = [];
        for (let j: uint32 = 0; j < group.pages.count; j += 1) {
            pages.add(copy(group.pages[j]));
        }
        table.set("Pages", itemsOf(move(pages)));
        result.add(tableOf(move(table)));
    }
    return itemsOf(move(result));
}

function descends(input: mut<Arguments>, position: uint32, usual: boolean): boolean {
    if (input.size() <= position) return usual;
    const text = argumentText(input, position);
    return text === "desc" || text === "reverse";
}

// Pages in groups by date, with the newest group first.
function byDate(items: Value[], path: string, input: mut<Arguments>): Value {
    const layout = argumentText(input, 0);
    const dates = sorted(items, path, input);
    if (!is<Shared<Items>>(dates)) return null;
    const descending = descends(input, 1, true);
    const pages = descending ? turned(dates.value.values) : copy(dates);
    if (!is<Shared<Items>>(pages)) return null;
    let keys: Value[] = [];
    for (let i: uint32 = 0; i < pages.value.values.count; i += 1) {
        const date = along(pages.value.values[i], path, input);
        keys.add(is<Moment>(date) ? date.format(layout) : "");
    }
    return groupsOf(pages.value.values, keys, false, false);
}

function neighbour(items: Value[], input: mut<Arguments>, later: boolean): Value {
    const wanted = input.at(0);
    const label = is<Shared<Subject>>(wanted) ? wanted.value.label() : "";
    for (let i: uint32 = 0; i < items.count; i += 1) {
        const item: borrow<Value> = items[i];
        if (!is<Shared<Subject>>(item) || item.value.label() !== label) continue;
        if (later) return i + 1 < items.count ? copy(items[i + 1]) : null;
        return i > 0 ? copy(items[i - 1]) : null;
    }
    return null;
}

// The files of a page that fit a test, or the first one.
function resourcesIn(items: Value[], name: string, wanted: string, input: Arguments): Value {
    let values: Value[] = [];
    for (let i: uint32 = 0; i < items.count; i += 1) {
        const item: borrow<Value> = items[i];
        if (!is<Shared<Resource>>(item)) input.fail("this is not a list of resources");
        const fits = name === "ByType" ? resourceKind(item.value) === wanted
            : name === "Get" ? item.value.name.lower() === wanted.lower()
            : matchesName(wanted, item.value.name);
        if (fits && (name === "Get" || name === "GetMatch")) return copy(item);
        if (fits) values.add(copy(item));
    }
    return name === "Get" || name === "GetMatch" ? null : itemsOf(move(values));
}

export function listMember(list: Items, name: string, input: mut<Arguments>): Value {
    const items: borrow<Value[]> = list.values;
    if (name === "Len" || name === "Count") return int64(items.count);
    if (name === "Get" || name === "GetMatch" || name === "Match" || name === "ByType") {
        return resourcesIn(items, name, argumentText(input, 0), input);
    }
    if (name === "Reverse") return turned(items);
    if (name === "Pages") {
        let all: Value[] = [];
        for (let i: uint32 = 0; i < items.count; i += 1) all.add(copy(items[i]));
        return itemsOf(move(all));
    }
    if (name === "Limit") {
        const most = input.size32(0);
        let few: Value[] = [];
        for (let i: uint32 = 0; i < items.count && i < most; i += 1) few.add(copy(items[i]));
        return itemsOf(move(few));
    }
    if (name === "Next") return neighbour(items, input, false);
    if (name === "Prev") return neighbour(items, input, true);
    if (name === "ByParam") return sorted(items, "Params." + argumentText(input, 0), input);
    if (name === "ByLastmod") return sorted(items, "Lastmod", input);
    if (name === "ByTitle" || name === "ByLinkTitle" || name === "ByDate"
        || name === "ByWeight" || name === "ByPublishDate") {
        const from = name.start.after("By") ?? name.start;
        return sorted(items, name.slice(from), input);
    }
    if (name === "GroupByDate") return byDate(items, "Date", input);
    if (name === "GroupByPublishDate") return byDate(items, "PublishDate", input);
    if (name === "GroupByLastmod") return byDate(items, "Lastmod", input);
    if (name === "GroupBy" || name === "GroupByParam") {
        const path = name === "GroupByParam" ? "Params." + argumentText(input, 0) : argumentText(input, 0);
        const keys = keysOf(items, path, input);
        return groupsOf(items, keys, descends(input, 1, false), true);
    }
    input.unknown("slice");
}

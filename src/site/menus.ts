import type { Shared } from "tsonic/resources";
import { integerIn, textIn } from "../data/read.js";
import { append, at, count, createList, type List } from "../native/list.js";
import { collate, concat, length, slice, startsAt } from "../native/text.js";
import { sortedPositions } from "../order.js";
import { type Items, Table, type Value } from "../template/value.js";
import { type Library, MenuEntry } from "./library.js";
import { siteAddress } from "./links.js";

function entryFrom(library: Library, menu: string, table: Table, owner: uint32 | null): MenuEntry {
    const reference = textIn(table, "pageRef");
    const named = reference === "" ? null : library.find(startsAt(reference, "/", 0) ? reference : concat("/", reference));
    const page = owner ?? named;
    const title = page === null ? "" : library.page(page).linkTitle;
    const name = textIn(table, "name");
    const heading = textIn(table, "title");
    const url = textIn(table, "url");
    const inside = startsAt(url, "/", 0) && !startsAt(url, "//", 0);
    return new MenuEntry(menu, name === "" ? title : name, heading !== "" ? heading : title,
        inside ? siteAddress(library, slice(url, 1, length(url))) : url, textIn(table, "identifier"), textIn(table, "parent"),
        textIn(table, "pre"), textIn(table, "post"), integerIn(table, "weight"), page, table.get("params"));
}

// The menus a page joins: a name, a list of names, or a table of settings by name.
function addOwn(entries: mut<List<MenuEntry>>, library: Library, id: uint32, value: Value): void {
    if (is<string>(value)) append<MenuEntry>(entries, entryFrom(library, value, new Table(true), id));
    else if (is<Shared<Items>>(value)) {
        for (let i: uint32 = 0; i < count(value.value.values); i += 1) addOwn(entries, library, id, at(value.value.values, i));
    } else if (is<Shared<Table>>(value)) {
        for (let i: uint32 = 0; i < value.value.size(); i += 1) {
            const menu = value.value.name(i);
            const settings = value.value.value(i);
            if (is<Shared<Table>>(settings)) append<MenuEntry>(entries, entryFrom(library, menu, settings.value, id));
            else append<MenuEntry>(entries, entryFrom(library, menu, new Table(true), id));
        }
    }
}

function comesBefore(first: MenuEntry, second: MenuEntry): boolean {
    if (first.weight !== second.weight) return second.weight === 0 || (first.weight !== 0 && first.weight < second.weight);
    const names = collate(first.name, second.name);
    return names !== 0 ? names < 0 : collate(first.identifier, second.identifier) < 0;
}

export function readMenus(library: Library): List<MenuEntry> {
    let entries = createList<MenuEntry>();
    const table: borrow<Table> = library.config.table.value;
    const menus = table.get("menus") ?? table.get("menu");
    if (is<Shared<Table>>(menus)) {
        for (let i: uint32 = 0; i < menus.value.size(); i += 1) {
            const list = menus.value.value(i);
            if (!is<Shared<Items>>(list)) continue;
            for (let j: uint32 = 0; j < count(list.value.values); j += 1) {
                const settings = at(list.value.values, j);
                if (is<Shared<Table>>(settings)) append<MenuEntry>(entries, entryFrom(library, menus.value.name(i), settings.value, null));
            }
        }
    }
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        const params: borrow<Table> = library.page(id).params.value;
        addOwn(entries, library, id, params.get("menus") ?? params.get("menu"));
    }
    const order = sortedPositions(count(entries), (first: uint32, second: uint32): boolean => comesBefore(at(entries, first), at(entries, second)));
    let sorted = createList<MenuEntry>();
    for (let i: uint32 = 0; i < count(order); i += 1) append<MenuEntry>(sorted, copy(at(entries, at(order, i))));
    return move(sorted);
}

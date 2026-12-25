// Site menus: entries from the configuration and from page settings.
import { integerIn, textIn } from "../data/read";
import { compareNames, sortedPositions } from "../text/order";
import { type Items, Table, type Value } from "../values/value";
import { type Library, MenuEntry } from "./pages/library";
import { siteAddress } from "./pages/links";

function entryFrom(library: Library, menu: string, table: Table, owner: uint32 | null): MenuEntry {
    const reference = textIn(table, "pageRef");
    const named = reference === "" ? null
        : library.find(reference.start.after("/") !== null ? reference : "/" + reference);
    const page = owner ?? named;
    const title = page === null ? "" : library.page(page).linkTitle;
    const name = textIn(table, "name");
    const heading = textIn(table, "title");
    const url = textIn(table, "url");
    const afterSlash = url.start.after("/");
    let address = url;
    if (afterSlash !== null && url.start.after("//") === null) {
        address = siteAddress(library, url.slice(afterSlash));
    }
    return new MenuEntry(menu, name === "" ? title : name, heading !== "" ? heading : title,
        address, textIn(table, "identifier"), textIn(table, "parent"),
        textIn(table, "pre"), textIn(table, "post"), integerIn(table, "weight"), page, table.get("params"));
}

// The menus a page joins: a name, a list of names, or a table of settings by name.
function addOwn(entries: mut<MenuEntry[]>, library: Library, id: uint32, value: Value): void {
    if (is<string>(value)) {
        entries.add(entryFrom(library, value, new Table(true), id));
    } else if (is<Shared<Items>>(value)) {
        for (const item of value.value.values) addOwn(entries, library, id, item);
    } else if (is<Shared<Table>>(value)) {
        for (const menu of value.value.names()) {
            const settings = value.value.value(menu);
            if (is<Shared<Table>>(settings)) {
                entries.add(entryFrom(library, menu, settings.value, id));
            } else {
                entries.add(entryFrom(library, menu, new Table(true), id));
            }
        }
    }
}

function comesBefore(first: MenuEntry, second: MenuEntry): boolean {
    if (first.weight !== second.weight) {
        return second.weight === 0 || (first.weight !== 0 && first.weight < second.weight);
    }
    const names = compareNames(first.name, second.name);
    return names !== 0 ? names < 0 : compareNames(first.identifier, second.identifier) < 0;
}

export function readMenus(library: Library): MenuEntry[] {
    let entries: MenuEntry[] = [];
    const table: borrow<Table> = library.config.table.value;
    const menus = table.get("menus") ?? table.get("menu");
    if (is<Shared<Table>>(menus)) {
        for (const menu of menus.value.names()) {
            const list = menus.value.value(menu);
            if (!is<Shared<Items>>(list)) continue;
            for (const settings of list.value.values) {
                if (is<Shared<Table>>(settings)) {
                    entries.add(entryFrom(library, menu, settings.value, null));
                }
            }
        }
    }
    for (let id: uint32 = 0; id < library.size(); id += 1) {
        const params: borrow<Table> = library.page(id).params.value;
        addOwn(entries, library, id, params.get("menus") ?? params.get("menu"));
    }
    const order = sortedPositions(entries.count, (first: uint32, second: uint32): boolean => {
        return comesBefore(entries[first], entries[second]);
    });
    let sorted: MenuEntry[] = [];
    for (const position of order) sorted.add(copy(entries[position]));
    return move(sorted);
}

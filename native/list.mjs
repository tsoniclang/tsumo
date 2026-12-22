// A changeable argument arrives as a container and the key of the slot in it.
class List {
    items = [];
}
function checked(list, position) {
    if (position >= list.items.length) throw new RangeError("List position " + position + " of " + list.items.length);
    return position;
}
export const createList = () => new List();
export const count = list => list.items.length;
export const at = (list, position) => list.items[checked(list, position)];
export function edit(base, key, position, result) {
    result[0] = checked(base[key], position);
    return base[key].items;
}
export const append = (base, key, item) => { base[key].items.push(item); };
export function pop(base, key) {
    checked(base[key], 0);
    return base[key].items.pop();
}

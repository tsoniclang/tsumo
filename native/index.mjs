class Index {
    values = new Map();
}
export const createIndex = () => new Index();
export const lookup = (index, key) => index.values.get(key) ?? null;
// The first value for a key stays. The result says whether this one was added.
export function insert(base, key, name, value) {
    if (base[key].values.has(name)) return false;
    base[key].values.set(name, value);
    return true;
}

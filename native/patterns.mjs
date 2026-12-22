// The last match is kept in the pattern, so that its groups can be read.
class Pattern {
    match = null;

    constructor(expression) {
        const flags = /^\(\?([ims]+)\)/.exec(expression);
        const source = (flags ? expression.slice(flags[0].length) : expression)
            .replaceAll("(?P<", "(?<").replace(/\\A/g, "^").replace(/\\z/g, "$");
        this.expression = new RegExp(source, "dgu" + (flags ? flags[1] : ""));
        this.count = new RegExp(source + "|", "u").exec("").length;
    }
}
export const compile = expression => new Pattern(expression);
export function search(pattern, text, start) {
    pattern.expression.lastIndex = start;
    pattern.match = pattern.expression.exec(text);
    return pattern.match !== null;
}
export const groups = pattern => pattern.count;
export const groupStart = (pattern, group) => pattern.match?.indices[group]?.[0] ?? null;
export const groupEnd = (pattern, group) => pattern.match?.indices[group]?.[1] ?? null;
export const replacement = (pattern, text, template) => template.replace(/\$(?:(\$)|\{(\w+)\}|(\w+))/g, (_, dollar, braced, plain) => {
    if (dollar) return "$";
    const name = braced ?? plain;
    return (/^\d+$/.test(name) ? pattern.match[Number(name)] : pattern.match.groups?.[name]) ?? "";
});

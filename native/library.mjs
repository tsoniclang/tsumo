// Each outside module is declared once here. The build writes the Tsonic
// declaration, its contract and its provider binding from this one record.
const input = (normalWrite, retained) => ({
    normalWrite, failureWrite: "None", retained, callback: "Never", condition: "None", obligation: null,
});
const read = input("None", false);
const write = input("Contents", false);
const keep = input("None", true);

class Module {
    operations = [];

    constructor(name, header) {
        this.name = name;
        this.text = header;
    }

    add(declaration, parameters, failure = "MayFail") {
        this.operations.push({ symbol: /^\w+/.exec(declaration)[0], start: this.text.length, parameters, failure });
        this.text += "export declare function " + declaration + ";\n";
        return this;
    }
}

export const modules = [
    new Module("list", 'import type { uint32, borrow, mut, owned } from "tsonic/core";\n'
        + "export @reference class List<Value> { private constructor() {} }\n")
        .add("createList<Value>(): List<Value>", [])
        .add("count<Value>(rows: List<Value>): uint32", [read], "Never")
        .add("at<Value>(rows: List<Value>, position: uint32): borrow<Value, rows>", [read, read])
        .add("edit<Value>(rows: mut<List<Value>>, position: uint32): mut<Value, rows>", [read, read])
        .add("append<Value>(rows: mut<List<Value>>, item: owned<Value>): void", [write, keep])
        .add("pop<Value>(rows: mut<List<Value>>): Value", [write]),
    new Module("text", 'import type { uint32, int32, int64, float64, mut } from "tsonic/core";\n'
        + "export @reference class Builder { private constructor() {} }\n")
        .add("length(text: string): uint32", [read], "Never")
        .add("codeAt(text: string, offset: uint32): uint32", [read, read], "Never")
        .add("slice(text: string, start: uint32, end: uint32): string", [read, read, read])
        .add("find(text: string, part: string, start: uint32): uint32 | null", [read, read, read], "Never")
        .add("startsAt(text: string, part: string, start: uint32): boolean", [read, read, read], "Never")
        .add("lower(text: string): string", [read])
        .add("foldLabel(text: string): string", [read])
        .add("encodeUrl(text: string): string", [read])
        .add("clean(text: string): string", [read])
        .add("scalar(code: uint32): string", [read])
        .add("isUnicodeSpace(text: string, offset: uint32, before: boolean): boolean", [read, read, read], "Never")
        .add("isPunctuation(text: string, offset: uint32, before: boolean): boolean", [read, read, read], "Never")
        .add("toNumber(text: string): float64", [read], "Never")
        .add("numberText(value: float64): string", [read])
        .add("namedEntity(name: string): string | null", [read], "Never")
        .add("builder(): Builder", [])
        .add("put(output: mut<Builder>, part: string): void", [write, read])
        .add("lastCode(output: Builder): uint32", [read], "Never")
        .add("truncate(output: mut<Builder>, end: uint32): void", [write, read])
        .add("finish(output: Builder): string", [read])
        .add("concat(first: string, second: string): string", [read, read])
        .add("upper(text: string): string", [read])
        .add("percentEncode(text: string): string", [read])
        .add("byteLength(text: string): uint32", [read], "Never")
        .add("fixedText(value: float64, digits: uint32): string", [read, read])
        .add("compareText(left: string, right: string): int32", [read, read], "Never")
        .add("collate(left: string, right: string): int32", [read, read], "Never")
        .add("integerText(value: int64): string", [read])
        .add("floatText(value: float64): string", [read])
        .add("toInteger(text: string): int64 | null", [read], "Never")
        .add("toFloat(text: string): float64 | null", [read], "Never"),
    new Module("index", 'import type { uint32, mut } from "tsonic/core";\n'
        + "export @reference class Index { private constructor() {} }\n")
        .add("createIndex(): Index", [])
        .add("lookup(index: Index, key: string): uint32 | null", [read, read], "Never")
        .add("insert(index: mut<Index>, key: string, value: uint32): boolean", [write, read, read]),
    new Module("numbers", 'import type { float64 } from "tsonic/core";\n')
        .add("floor(value: float64): float64", [read], "Never")
        .add("ceiling(value: float64): float64", [read], "Never")
        .add("power(value: float64, exponent: float64): float64", [read, read], "Never")
        .add("squareRoot(value: float64): float64", [read], "Never")
        .add("remainder(value: float64, divisor: float64): float64", [read, read], "Never"),
    new Module("patterns", 'import type { uint32, mut } from "tsonic/core";\n'
        + "export @reference class Pattern { private constructor() {} }\n")
        .add("compile(expression: string): Pattern", [read])
        .add("search(pattern: Pattern, text: string, start: uint32): boolean", [read, read, read])
        .add("groups(pattern: Pattern): uint32", [read], "Never")
        .add("groupStart(pattern: Pattern, group: uint32): uint32 | null", [read, read], "Never")
        .add("groupEnd(pattern: Pattern, group: uint32): uint32 | null", [read, read], "Never")
        .add("replacement(pattern: Pattern, text: string, template: string): string", [read, read, read]),
    new Module("digests", "")
        .add("digest(algorithm: string, text: string): string", [read, read])
        .add("digestFile(algorithm: string, path: string): string", [read, read])
        .add("base64OfHex(text: string): string", [read])
        .add("encodeBase64(text: string): string", [read])
        .add("decodeBase64(text: string): string", [read]),
    new Module("clock", 'import type { int64 } from "tsonic/core";\n')
        .add("milliseconds(): int64", [], "Never"),
    new Module("files", 'import type { uint32 } from "tsonic/core";\n'
        + "export @reference class Folder { private constructor() {} }\n")
        .add("openFolder(path: string): Folder", [read])
        .add("fileCount(folder: Folder): uint32", [read], "Never")
        .add("fileName(folder: Folder, position: uint32): string", [read, read])
        .add("isFile(path: string): boolean", [read])
        .add("copyFile(source: string, target: string): void", [read, read])
        .add("report(message: string): void", [read])
        .add("readText(path: string): string", [read])
        .add("readBytes(path: string): string", [read])
        .add("writeText(path: string, text: string): void", [read, read]),
];

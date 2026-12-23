# Design of Tsumo

Tsumo makes web sites with the templates and content rules of Hugo. It is written in [Tsonic](https://github.com/tsoniclang/tsonic). This file says how the source is built since the change to the language of 2026-12-23. What Tsumo does stays the same: the tests and the sites in `test/` decide.

## 1. Rules

- All source is Tsonic. There is no folder `native`. Text, lists, maps and patterns belong to the language. Files, processes and digests come from `node:`, mathematics from `js:globals`.
- **A place in a text is a `Position`**, not a number. A function that reads takes a `Position` and gives a `Position`, or `null` if there is nothing. `p.code` is the character at a place, `null` at the end. No `uint32` stands for a place in a text. A count, a line number or a level stays a `uint32`.
- A class that reads a text keeps its place in a field of type `Position`, and reads through it.
- Characters are written as `"x".code`, not as numbers.
- **A list is `T[]`**, and it has one owner. A function that only reads takes `T[]`, one that changes it takes `mut<T[]>`, one that keeps it takes `owned<T[]>`. A list that several objects share is a field of a class that is `@reference`.
- **A map is `Map<string, T>`**. There is no table with a list beside it.
- A text that grows is a `string[]` that is joined at the end, or an `Output`.
- A name of the language, such as `uint32`, `mut`, `Shared` or `Map`, is used without an import. Files are imported with `./` and without an ending.
- Public names, the names of files and the order of functions stay, unless a rule here changes them.

## 2. Directory structure

    tsonic.json               name, target and main module
    src/
      main.ts                 the program: arguments, commands, exit status
      source.ts               a text with its name, and where a mistake is
      characters.ts           kinds of characters
      numbers.ts              reading and writing numbers as Go does
      decimal.ts              the exact decimal digits of a float64, for a fixed number of digits
      encoding.ts             Base64 and percent signs
      output.ts               Output, a growing text that can be cut
      files.ts                folders and files of a site
      digests.ts              digests of texts and files
      order.ts  paths.ts  addresses.ts  plain.ts  time.ts  state.ts
      assets/                 images, minifying, resources
      data/                   JSON, TOML, YAML
      functions/              the functions of templates
      highlight/              colours for code
      markdown/               Markdown to HTML
        entities.ts           the names of characters in HTML
        inline.ts             the tree of a line of text; inlines.ts reads it
      site/                   pages, menus, layouts, output
      template/               templates: reading and running
    layouts/                  the layouts that every site has
    examples/  test/

## 3. What replaces the native functions

| Before | Now |
| --- | --- |
| `List<T>`, `createList()`, `count(l)` | `T[]`, `[]` with its type, `l.count` |
| `at(l, i)`, `edit(l, i)` | `l[i]` |
| `append(l, x)`, `pop(l)` | `l.add(x)`, `l.pop()`, which gives `null` for an empty list |
| `Index`, `lookup`, `insert` | `Map<string, uint32>`, or a map to the value itself |
| `length(t)` as an end | `t.end` |
| `codeAt(t, i)` | `p.code`, which is `null` at the end and not 0 |
| `slice(t, a, b)`, `find(t, x, a)` | `t.slice(p, q)`, `t.find(x, p)` |
| `startsAt(t, x, i)` | `p.after(x) !== null`, and the result is the place behind it |
| `builder`, `put`, `finish` | `string[]` and `join("")`; `Output` of `output.ts` where text is cut off or the last character is asked for |
| `concat(a, b)` | `a + b` |
| `lower`, `upper` | `t.lower()`, `t.upper()` |
| `scalar(c)` | `string.fromCode(c)`, with U+FFFD for `null` and for 0 |
| `compareText(a, b)` | `a.compare(b)` |
| `collate(a, b)` | `compareNames` in `order.ts`: first without regard to capital letters and marks of accents of Latin letters, then `a.compare(b)` |
| `integerText`, `numberText` | a template |
| `toInteger`, `toFloat`, `floatText`, `fixedText` | `readInteger`, `readFloat`, `writeFloat`, `writeFixed` in `numbers.ts` |
| `isUnicodeSpace`, `isPunctuation` | `isSpace(code)`, `isPunctuation(code)` in `characters.ts`. A caller gives `p.code` or the code of `p.previous()`. |
| `encodeUrl`, `percentEncode`, Base64 | `encoding.ts` |
| `foldLabel`, `clean` | `markdown/references.ts`, `source.ts` |
| `namedEntity` | `markdown/entities.ts` |
| patterns of a template | `RegExp`. `(?P<name>` , `\A` and `\z` of Go are changed before. |
| `files`, `digests` | `files.ts`, `digests.ts` with `node:fs` and `node:crypto` |
| `floor`, `power` and others | `Math` of `js:globals` |

## 4. Differences from Hugo that this change makes

Patterns follow JavaScript, as the language does. In Go a group keeps what it matched in an earlier round of a repetition, and in JavaScript it does not. Names are sorted by the rule for `compareNames`, and not by the rules of a language.

## 5. Types that many files share

Twenty-one files import each other in a circle: the templates, their functions, the readers for data and the writer for Markdown. They keep the types and the names that they have, with these forms.

| File | Type | Form |
| --- | --- | --- |
| `template/value.ts` | `Value` | as before: `null`, `boolean`, `int64`, `float64`, `string`, `SafeText`, `Named`, `Moment`, `Shared<Items>`, `Shared<Table>`, `Shared<Resource>`, `Shared<Subject>` |
| | `Items` | `readonly values: Value[]`. `itemsOf(values: owned<Value[]>): Value` |
| | `Table` | `private entries: Map<string, Value>` and `private readonly folded: boolean`. `size(): uint32`, `has(name: string): boolean`, `value(name: string): borrow<Value, this>` for a name that is there, `get(name: string): Value`, a copy or `null`, `set(this: mut<Table>, name: string, value: owned<Value>): void`, `names(): string[]`, the names in the order that templates see. A folded table changes the name to small letters in each of these. |
| `order.ts` | `sortedNames(names: string[]): string[]` | sorted with `compare` |

- `name(position)`, `value(position)`, `find(name)` and `order()` of a table do not exist any more. A loop goes over `names()` and asks `value(name)`.
- A place inside of a template or a data file is a `Position` of the text of its `Source`. A node of a template keeps the `Position` where it begins.
- An input `mut<Arguments>` stays as it is.

# tsumo

A port of [Hugo](https://gohugo.io) to Tsonic. The engine is written in
Tsonic (strict TypeScript syntax, fixed-width numbers, explicit ownership)
and compiled to JavaScript. Everything that needs Node is in `native/`.

It covers the part of Hugo used by blogs and documentation sites. Rarely
used parts of Hugo are left out.

| Part | State |
| --- | --- |
| Markdown: CommonMark 0.31.2, tables, strikethrough | works |
| JSON, TOML and YAML | works |
| Go templates: variables, blocks, partials, functions, escaping by context | works |
| Pages, sections, taxonomies, menus, layouts | not written yet |
| Documentation sites: mounts, navigation, checked links, search index | not written yet |
| Shortcodes, assets, feeds, commands | not written yet |

## Build and test

Use Node 26.13.1. `TSONIC_JS` names the compiler: `dist/driver.js` in the
[`@tsonic/javascript`](https://www.npmjs.com/package/@tsonic/javascript) package.

```sh
TSONIC_JS=path/to/@tsonic/javascript/dist/driver.js npm test
```

The template tests compare with output recorded from Hugo 0.172.4. The
Markdown tests are the examples of the CommonMark specification.

## Layout

| Folder | Contents |
| --- | --- |
| `src/` | the engine: Markdown, `data/` readers, `template/` language, `functions/` for templates |
| `native/` | the operations provided by Node, declared in `native/library.mjs` |
| `examples/` | a blog and a documentation site |
| `test/` | tests and recorded results |

# Sites with recorded output

Each folder has a small site and the files that Hugo 0.172.4 makes from it.
The test `recorded.test.mjs` builds the site and compares every file. Tsumo names
itself as the generator. HTML and other files have to be equal in every other
byte. XML has to have the same elements and text; its indentation and escapes
may differ.

| Site | Covers |
| --- | --- |
| `pages` | pages, bundles, sections, taxonomies, menus, dates, layouts by section and type, aliases, feeds, sitemap |
| `names` | how titles and file names become paths and addresses |
| `features` | shortcodes, render hooks, assets, pagination, stores, translations, cached partials |
| `markdown` | footnotes, typography, bare links, task lists, definition lists, heading ids, table of contents |

Tsumo differs from Hugo in these cases. The sites leave them out.

- Code is highlighted with classes, never with colours in the page.
- A layout `term.html` is used for terms even if `taxonomy.html` exists.
- A path never contains `#`. For the tag `C#` Hugo has the path `/tags/c#`.
- An address in running text ends before a closing quote and at brackets that it did not open. Its text is escaped.
- `'' ""` with nothing between the quotes becomes an opening and a closing quote.

# Design of Tsumo

Tsumo makes web sites with the templates and content rules of Hugo. It is written in [Tsonic](https://github.com/tsoniclang/tsonic). This file says how the source is built. The tests and the sites in `test/` say what Tsumo does.

## 1. Rules

Node 26 is supported from 26.13.1. Each later LTS line, starting with Node 28, is added after it passes the tests. The minimum in `package.json` is `>=26.13.1`, matching the JavaScript compiler.

- All source is Tsonic. JavaScript and Mojo compile the same command and preview server. Text, lists, maps and patterns belong to the language. Files, processes and digests come from `node:`, mathematics and the current time from `js:globals`.
- **A place in a text is a `Position`**, not a number. A function that reads takes a `Position` and gives a `Position`, or `null` if there is nothing. `p.code` is the character at a place, `null` at the end. No `uint32` stands for a place in a text. A count, a line number or a level stays a `uint32`.
- A class that reads a text keeps its place in a field of type `Position`, and reads through it.
- Write each printable character as `"x".code` where its code is needed. Write a single character of text as a text literal. Control codes, numerical limits, counts and arithmetic offsets remain numbers.
- **A list is `T[]`**, and it has one owner. A function that only reads takes `T[]`, one that changes it takes `mut<T[]>`, one that keeps it takes `owned<T[]>`. For a list of template values that several objects share, `Items` owns the list and `Shared<Items>` gives access to that owner.
- **A map is `Map<string, T>`**.
- A text that grows is a `string[]` that is joined at the end, or an `Output`.
- A name of the language, such as `uint32`, `mut`, `Shared` or `Map`, is used without an import. Files are imported with `./` and without an ending.

The template function `hugo` exposes the contents of `data/` as `hugo.Data` in `src/functions/program.ts`. Hugo 0.172.4 removed `.Site.Data`, so `src/site/views.ts` rejects that lookup like any missing site member. The `Data` of a page still gives its taxonomy fields. The layout `test/sites/pages/site/layouts/partials/site.html` uses `hugo.Data`. The test in `test/sites/site.test.mjs` checks its value and the rejection of the removed site member.

## 2. Directory structure

The foundation supplies text, files and the data shared by the readers and renderers. HTML recognition and formatting work from those inputs. Assets, data files, highlighting and Markdown have their own readers. Template execution uses the supplied operations. The site assembles these services and owns the order in which pages become available. The command and the library are the two entries.

### Module map

Each module can import the listed modules, and only their public files. The graph has no cycle. One reference to a type goes upwards. Only `src/values/arguments.ts` may use `import type { Templates }` from `src/template/templates.ts` because a function that a template calls can itself run a template. It cannot import a value from there. The check requires this exact declaration.

| Module | Owns | May import | Public files | Section | Tests |
| --- | --- | --- | --- | --- | --- |
| `src/text` | Character positions, numbers, dates, source locations and stable ordering | — | `characters.ts`, `encoding.ts`, `numbers.ts`, `order.ts`, `output.ts`, `plain.ts`, `source.ts`, `time.ts` | 2 | `test/data`, `test/markdown`, `test/template` |
| `src/files` | Filesystem operations, paths and digests | `src/text` | `digests.ts`, `files.ts`, `paths.ts` | 2 | `test/sites` |
| `src/values` | The kinds of template values, their stored data, call arguments and the state shared while rendering | `src/text` | `arguments.ts`, `operations.ts`, `rendered.ts`, `resource.ts`, `state.ts`, `value.ts` | 4 | `test/data`, `test/template` |
| `src/markdown/html` | HTML elements and entities, escaped text and the recognition of markup | `src/text` | `elements.ts`, `scan.ts` | 2 | `test/markdown` |
| `src/format` | How to display, quote and escape a value and how to form an address | `src/markdown/html`, `src/text`, `src/values` | `addresses.ts`, `escape.ts`, `links.ts`, `place.ts`, `show.ts` | 2 | `test/sites`, `test/template` |
| `src/assets` | Asset lookup, content, metadata, conversions and publication requests | `src/files`, `src/format`, `src/text`, `src/values` | `library.ts`, `minify.ts`, `resource.ts` | 2 | `test/sites` |
| `src/data` | The data formats, their cursors and conversion to values | `src/files`, `src/format`, `src/text`, `src/values` | `cursor.ts`, `json.ts`, `read.ts` | 2 | `test/data` |
| `src/highlight` | The languages of code blocks, their tokens and highlighting options | `src/data`, `src/markdown/html`, `src/text`, `src/values` | `highlight.ts`, `languages.ts`, `options.ts` | 2 | `test/markdown`, `test/sites` |
| `src/markdown` | The block and inline grammar and the rendering of a Markdown document | `src/highlight`, `src/markdown/html`, `src/text` | `hooks.ts`, `lines.ts`, `writer.ts` | 2 | `test/markdown` |
| `src/functions/members` | The members of collections and times, their ordering and lookup | `src/assets`, `src/format`, `src/text`, `src/values` | `collections.ts`, `compare.ts`, `lists.ts`, `time.ts` | 2 | `test/sites`, `test/template` |
| `src/template` | Parsing templates, binding calls to the supplied operations and running definitions | `src/assets`, `src/data`, `src/files`, `src/format`, `src/functions/members`, `src/markdown`, `src/text`, `src/values` | `parse.ts`, `store.ts`, `templates.ts` | 2 | `test/template` |
| `src/functions` | The functions available to templates and their names, arities and implementations | `src/assets`, `src/data`, `src/files`, `src/format`, `src/functions/members`, `src/highlight`, `src/markdown`, `src/markdown/html`, `src/template`, `src/text`, `src/values` | `markup.ts`, `program.ts`, `standard.ts`, `text.ts` | 2 | `test/sites`, `test/template` |
| `src/site/pages` | Site settings, the page collection, page lookup and link destinations | `src/data`, `src/files`, `src/format`, `src/text`, `src/values` | `config.ts`, `finding.ts`, `library.ts`, `links.ts`, `page.ts` | 2 | `test/sites` |
| `src/site` | Collecting, rendering and writing pages, feeds, hooks, shortcodes and translations | `src/assets`, `src/data`, `src/files`, `src/format`, `src/functions`, `src/highlight`, `src/markdown`, `src/markdown/html`, `src/site/pages`, `src/template`, `src/text`, `src/values` | `build.ts`, `documents.ts` | 2 | `test/sites` |
| `src/command` | The command line, creation of a site, publication and preview | `src/assets`, `src/data`, `src/files`, `src/format`, `src/functions`, `src/markdown`, `src/site`, `src/site/pages`, `src/template`, `src/text`, `src/values` | `arguments.ts`, `build.ts`, `create.ts`, `serve.ts` | 6 | `test/sites` |
| `src` | The command entry and the callable operations of the test library | `src/assets`, `src/command`, `src/data`, `src/format`, `src/functions`, `src/markdown`, `src/site`, `src/site/pages`, `src/template`, `src/text`, `src/values` | `library.ts`, `main.ts` | 2 | `test/sites`, `test/support` |

### Files of the modules

Folders have at most 20 units directly in them, preferably no more than 15. Each file and its companions of the same name form a unit. Three files with the same first word before a hyphen become a folder of that name. The five names `render-blockquote.html`, `render-codeblock.html`, `render-heading.html`, `render-image.html` and `render-link.html` are fixed by Hugo at `test/sites/features/site/layouts/_markup`. This one folder must contain exactly those five files. Source and test code have a limit of 600 lines per file.

A folder has one subject. The names `internal`, `misc`, `common` and `helpers` cannot identify it. Only test tools use `support`. No file lies directly in `test`. The structure test reads this map and checks the paths in both directions, the file and folder limits and each import between modules, including types and paths quoted with single or double quotes. The paths of site modules are checked like all other source paths. The root file `tsonic.json` names the target and main module. The standard layouts are in `layouts` and the two demonstration sites in `examples`.

A function has at most 60 lines, including its declaration, and at most five explicit inputs, excluding the receiver. Data constructors may take the fields they initialize directly. Independent inputs may also stay separate where a group would have no meaning outside the argument list. For example, a shortcode view takes the opening, inner text, ordinal, parent, store and source position. Its parent and store have different lifetimes, and its ordinal and source position describe different orders.

| File | Responsibility |
| --- | --- |
| `src/assets/images.ts` | sizes of images in pixels, read from the first bytes of their files |
| `src/assets/library.ts` | files in the assets folders of a site and matching their names |
| `src/assets/minify.ts` | minified CSS and JSON texts |
| `src/assets/resource.ts` | Resource metadata, bytes and text, rendering properties and requests for publication |
| `src/command/arguments.ts` | the options of the command and the text of the help |
| `src/command/build.ts` | the site build beside the old output, the request and the paths |
| `src/command/create.ts` | writes new sites and pages for the command |
| `src/command/serve.ts` | the preview: which file an address means, and when a change starts a build |
| `src/command/web.ts` | ordinary HTTP responses, live reload connections, recursive watches and the timer for coalescing changes |
| `src/data/cursor.ts` | reads a text by position, with the escapes of its format, and parses numbers |
| `src/data/flow.ts` | YAML in brackets and in quotes, and the values of plain texts |
| `src/data/json.ts` | reads JSON values into template values |
| `src/data/read.ts` | reads data files and looks up their values |
| `src/data/toml.ts` | TOML documents: tables, keys and values |
| `src/data/yaml.ts` | the lines and blocks of the part of YAML that settings and data files use |
| `src/files/digests.ts` | digests of texts and files |
| `src/files/files.ts` | Files, folders and text on the disk. Check a root with `lstatSync`, then read each name and its kind together with `readdirEntriesSync`. Descend into folders and collect regular files. Refuse links and other kinds. `test/sites/site.test.mjs` checks links both at a root and below it. |
| `src/files/paths.ts` | paths, with a slash between names on every system |
| `src/format/addresses.ts` | the parts of an address, and the position where its query or fragment starts |
| `src/format/escape.ts` | escaping values for each place in a template's output |
| `src/format/links.ts` | The base, absolute and relative forms of an address and names made from titles |
| `src/format/place.ts` | the places a template writes in, and the walk that follows HTML text to know each place |
| `src/format/show.ts` | The displayed text of an argument or value, quoting and JSON |
| `src/functions/address.ts` | Registration of the template operations on addresses |
| `src/functions/data.ts` | data functions for templates: reading text or a resource as a value |
| `src/functions/expressions.ts` | regular expressions of templates: the form of Go, searching and replacing |
| `src/functions/format.ts` | reads flags, width and precision of each printf directive, then writes its value by the rules of Go |
| `src/functions/markup.ts` | template functions for Markdown, highlighting, digests and encoding |
| `src/functions/math.ts` | the math functions that templates can call |
| `src/functions/members/collections.ts` | the collection functions that templates can call |
| `src/functions/members/compare.ts` | equality and ordering of template values, and the comparisons that templates can call |
| `src/functions/members/lists.ts` | template methods of lists of pages, such as `.Pages.ByTitle.Reverse` |
| `src/functions/members/time.ts` | the time functions that templates can call |
| `src/functions/paths.ts` | template functions for paths, addresses, queries and files of the site |
| `src/functions/program.ts` | the function `hugo` and what it knows about the program and the current build |
| `src/functions/resources.ts` | template functions that find, combine and publish resources |
| `src/functions/standard.ts` | the functions of the language of templates, and those for partials, references and translations |
| `src/functions/text.ts` | registers text transformations, searches, counts and formatting for templates |
| `src/highlight/code.ts` | paints code of word-based languages, HTML and XML |
| `src/highlight/highlight.ts` | writes highlighted code as HTML styled by the site's style sheet |
| `src/highlight/languages.ts` | which languages are known, and how each one is highlighted |
| `src/highlight/options.ts` | options of code blocks: which are for the highlighter and the chosen lines |
| `src/highlight/painter.ts` | kinds of highlighted code and a painter that writes them into lines |
| `src/highlight/settings.ts` | highlights key-value settings languages and line differences |
| `src/library.ts` | functions for the tests: data, templates, Markdown and whole sites |
| `src/main.ts` | `main`: runs the command, prints a mistake, and sets the exit status |
| `src/markdown/addresses.ts` | positions where bare addresses and entities start and end in Markdown text |
| `src/markdown/blocks.ts` | the kinds of Markdown blocks and the links between them |
| `src/markdown/cursor.ts` | a cursor in the current line, where a tab reaches the next multiple of four columns |
| `src/markdown/headings.ts` | heading ids and explicit heading names |
| `src/markdown/hooks.ts` | the parts of a document that a site can write itself |
| `src/markdown/html/elements.ts` | escaping text for HTML and starting lines in an output |
| `src/markdown/html/entities.ts` | the names of characters in HTML |
| `src/markdown/html/scan.ts` | where a construct in a text ends |
| `src/markdown/inline.ts` | the tree of a line of text |
| `src/markdown/inlines.ts` | reads a line of text into this tree |
| `src/markdown/lines.ts` | splits a text into its lines without the line ends |
| `src/markdown/markup.ts` | blocks of raw HTML, in the seven forms of CommonMark |
| `src/markdown/notes.ts` | footnote labels, their definitions, and the notes a text refers to |
| `src/markdown/parser.ts` | the reading of a Markdown document, line by line, into a tree of blocks |
| `src/markdown/references.ts` | reference definitions and their folded labels |
| `src/markdown/starts.ts` | the starts of Markdown blocks: rules, headings, fences and list markers |
| `src/markdown/tables.ts` | rows and delimiters of Markdown tables |
| `src/markdown/tree.ts` | the blocks of a document |
| `src/markdown/typography.ts` | typographic quotes, dashes and dots in the way of Hugo |
| `src/markdown/writer.ts` | writes Markdown documents as HTML |
| `src/site/build.ts` | builds a site and writes its pages, feeds and files |
| `src/site/content.ts` | reads the content folder and builds the pages of a site |
| `src/site/documents.ts` | reads sites made from mounted folders of documents and their navigation |
| `src/site/feeds.ts` | the RSS feeds, sitemap and redirect pages of a site |
| `src/site/hooks.ts` | writes the parts of a document with the templates in `layouts/_markup` |
| `src/site/layouts.ts` | the layouts of a site and which one each page uses |
| `src/site/menus.ts` | site menus: entries from the configuration and from page settings |
| `src/site/output.ts` | the files of the finished site |
| `src/site/pager.ts` | the pager view of a divided list of pages |
| `src/site/pages/config.ts` | the settings of a site, from the command line and its files |
| `src/site/pages/finding.ts` | finds what a template names by a path: a setting or a page |
| `src/site/pages/library.ts` | pages, menus, mounts and the links between them |
| `src/site/pages/links.ts` | the addresses of site pages and files, the page and library for each link, and the resolution of links in mounted documents |
| `src/site/pages/page.ts` | reading page settings and the pages of a site |
| `src/site/shortcodes.ts` | pairs shortcode marks and expands each range using the positions of its enclosing marks |
| `src/site/texts.ts` | renders page texts, their summaries and tables of contents |
| `src/site/translations.ts` | reads a language's translations as templates |
| `src/site/views.ts` | the views for pages, menus and the site, including page navigation and access to page metadata |
| `src/template/literals.ts` | numbers and single characters of a template, in the forms of Go |
| `src/template/parse.ts` | reads a template text into definitions and statements |
| `src/template/run.ts` | Frames, expressions, statements and control transfers of templates |
| `src/template/store.ts` | values that templates keep under names, and the sum that Add makes |
| `src/template/templates.ts` | template files, their definitions, and running them |
| `src/text/characters.ts` | character kinds and walking over white space and runs |
| `src/text/decimal.ts` | exact decimal digits of a float64 and rounding to a fixed number of digits |
| `src/text/encoding.ts` | URL escaping, Base64, and hexadecimal bytes |
| `src/text/numbers.ts` | reading and writing numbers in the forms Tsumo uses |
| `src/text/order.ts` | orders positions and names by a caller's rule |
| `src/text/output.ts` | a growing text that can be cut off |
| `src/text/plain.ts` | HTML as plain text, without links, word counts and first paragraphs |
| `src/text/source.ts` | a text with its name, and where a mistake is |
| `src/text/time.ts` | moments, calendar dates and the reading and writing of times |
| `src/values/arguments.ts` | Call inputs, checked access by position and the place to report a bad argument |
| `src/values/operations.ts` | The names and arities available in a template and the operations to call |
| `src/values/rendered.ts` | what the text of one page became |
| `src/values/resource.ts` | The name, path, stored or generated content and integrity of a resource |
| `src/values/state.ts` | the changing state of a site while its pages are written |
| `src/values/value.ts` | the values of templates: text, named numbers, moments, items and tables |

### Tests and their inputs

`test/support/build.mjs` builds the JavaScript library in its own folder.
`test/support/engine.mjs` loads the operations for JavaScript, fixes the
time and provides temporary sites. For tests of the Mojo executable it
builds the same sites by calling the command, with no JavaScript build
or manifest. Both targets compare the same files to the recorded sites. `test/support/structure.test.mjs` enforces the module rules. The data, Markdown and template tests use the recorded answers beside them. The site tests run the command, test the page model and compare every file with the recorded Hugo result. The names below the four site inputs and their expected output are part of those examples.

| Folder | Test files |
| --- | --- |
| `test/data` | `test/data/README.md`, `test/data/values.json`, `test/data/values.test.mjs` |
| `test/markdown` | `test/markdown/commonmark-0.31.2.json`, `test/markdown/markdown.test.mjs` |
| `test/sites` | `test/sites/README.md`, `test/sites/cli.test.mjs`, `test/sites/recorded.test.mjs`, `test/sites/site.test.mjs` |
| `test/sites/features/expected` | `test/sites/features/expected/index.html` |
| `test/sites/features/expected/css` | `test/sites/features/expected/css/a.min.069f828683ed51aaf90a15f68b4c1e5aa4cd1e644d5639eee31457a1b415598f.css`, `test/sites/features/expected/css/all.css`, `test/sites/features/expected/css/home.css`, `test/sites/features/expected/css/section.css` |
| `test/sites/features/expected/img` | `test/sites/features/expected/img/i.055f095975708c32e24a4a0eb9249b0f.png`, `test/sites/features/expected/img/i.png`, `test/sites/features/expected/img/j.png` |
| `test/sites/features/expected/page/1` | `test/sites/features/expected/page/1/index.html` |
| `test/sites/features/expected/page/2` | `test/sites/features/expected/page/2/index.html` |
| `test/sites/features/expected/page/3` | `test/sites/features/expected/page/3/index.html` |
| `test/sites/features/expected/posts` | `test/sites/features/expected/posts/index.html` |
| `test/sites/features/expected/posts/p1` | `test/sites/features/expected/posts/p1/index.html` |
| `test/sites/features/expected/posts/p2` | `test/sites/features/expected/posts/p2/index.html` |
| `test/sites/features/expected/posts/p3` | `test/sites/features/expected/posts/p3/index.html` |
| `test/sites/features/expected/posts/p4` | `test/sites/features/expected/posts/p4/index.html` |
| `test/sites/features/expected/posts/p5` | `test/sites/features/expected/posts/p5/index.html` |
| `test/sites/features/expected/posts/pack` | `test/sites/features/expected/posts/pack/index.html`, `test/sites/features/expected/posts/pack/p.png` |
| `test/sites/features/expected/posts/page/1` | `test/sites/features/expected/posts/page/1/index.html` |
| `test/sites/features/expected/posts/page/2` | `test/sites/features/expected/posts/page/2/index.html` |
| `test/sites/features/expected/posts/page/3` | `test/sites/features/expected/posts/page/3/index.html` |
| `test/sites/features/site` | `test/sites/features/site/hugo.toml` |
| `test/sites/features/site/assets` | `test/sites/features/site/assets/d.json` |
| `test/sites/features/site/assets/css` | `test/sites/features/site/assets/css/a.css`, `test/sites/features/site/assets/css/t.css` |
| `test/sites/features/site/assets/img` | `test/sites/features/site/assets/img/i.png` |
| `test/sites/features/site/content/posts` | `test/sites/features/site/content/posts/p1.md`, `test/sites/features/site/content/posts/p2.md`, `test/sites/features/site/content/posts/p3.md`, `test/sites/features/site/content/posts/p4.md`, `test/sites/features/site/content/posts/p5.md` |
| `test/sites/features/site/content/posts/pack` | `test/sites/features/site/content/posts/pack/index.md`, `test/sites/features/site/content/posts/pack/p.png` |
| `test/sites/features/site/i18n` | `test/sites/features/site/i18n/en.toml` |
| `test/sites/features/site/layouts` | `test/sites/features/site/layouts/list.html`, `test/sites/features/site/layouts/single.html` |
| `test/sites/features/site/layouts/_markup` | `test/sites/features/site/layouts/_markup/render-blockquote.html`, `test/sites/features/site/layouts/_markup/render-codeblock.html`, `test/sites/features/site/layouts/_markup/render-heading.html`, `test/sites/features/site/layouts/_markup/render-image.html`, `test/sites/features/site/layouts/_markup/render-link.html` |
| `test/sites/features/site/layouts/_partials` | `test/sites/features/site/layouts/_partials/c.html` |
| `test/sites/features/site/layouts/_shortcodes` | `test/sites/features/site/layouts/_shortcodes/box.html`, `test/sites/features/site/layouts/_shortcodes/inner.html`, `test/sites/features/site/layouts/_shortcodes/md.html`, `test/sites/features/site/layouts/_shortcodes/named.html`, `test/sites/features/site/layouts/_shortcodes/outer.html`, `test/sites/features/site/layouts/_shortcodes/store.html`, `test/sites/features/site/layouts/_shortcodes/wrap.html` |
| `test/sites/markdown/expected` | `test/sites/markdown/expected/index.html` |
| `test/sites/markdown/expected/dl` | `test/sites/markdown/expected/dl/index.html` |
| `test/sites/markdown/expected/heads` | `test/sites/markdown/expected/heads/index.html` |
| `test/sites/markdown/expected/links` | `test/sites/markdown/expected/links/index.html` |
| `test/sites/markdown/expected/notes` | `test/sites/markdown/expected/notes/index.html` |
| `test/sites/markdown/expected/quotes` | `test/sites/markdown/expected/quotes/index.html` |
| `test/sites/markdown/expected/tasks` | `test/sites/markdown/expected/tasks/index.html` |
| `test/sites/markdown/expected/type` | `test/sites/markdown/expected/type/index.html` |
| `test/sites/markdown/site` | `test/sites/markdown/site/hugo.toml` |
| `test/sites/markdown/site/content` | `test/sites/markdown/site/content/dl.md`, `test/sites/markdown/site/content/heads.md`, `test/sites/markdown/site/content/links.md`, `test/sites/markdown/site/content/notes.md`, `test/sites/markdown/site/content/quotes.md`, `test/sites/markdown/site/content/tasks.md`, `test/sites/markdown/site/content/type.md` |
| `test/sites/markdown/site/layouts` | `test/sites/markdown/site/layouts/all.html` |
| `test/sites/names/expected` | `test/sites/names/expected/index.html` |
| `test/sites/names/expected/a` | `test/sites/names/expected/a/b.html` |
| `test/sites/names/expected/categories` | `test/sites/names/expected/categories/index.html` |
| `test/sites/names/expected/my-first_box` | `test/sites/names/expected/my-first_box/index.html` |
| `test/sites/names/expected/my-first_box/p` | `test/sites/names/expected/my-first_box/p/index.html` |
| `test/sites/names/expected/my-first_box/sub/n` | `test/sites/names/expected/my-first_box/sub/n/index.html` |
| `test/sites/names/expected/story` | `test/sites/names/expected/story/index.html` |
| `test/sites/names/expected/story/s` | `test/sites/names/expected/story/s/index.html` |
| `test/sites/names/expected/tags` | `test/sites/names/expected/tags/index.html` |
| `test/sites/names/expected/tags/7` | `test/sites/names/expected/tags/7/index.html` |
| `test/sites/names/expected/tags/a/b` | `test/sites/names/expected/tags/a/b/index.html` |
| `test/sites/names/expected/tags/c` | `test/sites/names/expected/tags/c/index.html` |
| `test/sites/names/expected/with-space` | `test/sites/names/expected/with-space/index.html` |
| `test/sites/names/expected/with-space/a-file` | `test/sites/names/expected/with-space/a-file/index.html` |
| `test/sites/names/site` | `test/sites/names/site/hugo.toml` |
| `test/sites/names/site/content/my-first_box` | `test/sites/names/site/content/my-first_box/Q.md`, `test/sites/names/site/content/my-first_box/p.md` |
| `test/sites/names/site/content/my-first_box/sub` | `test/sites/names/site/content/my-first_box/sub/n.md` |
| `test/sites/names/site/content/story` | `test/sites/names/site/content/story/s.md` |
| `test/sites/names/site/content/with Space` | `test/sites/names/site/content/with Space/A File.md` |
| `test/sites/names/site/layouts` | `test/sites/names/site/layouts/all.html` |
| `test/sites/pages/expected` | `test/sites/pages/expected/404.html`, `test/sites/pages/expected/file.txt`, `test/sites/pages/expected/index.html`, `test/sites/pages/expected/index.xml`, `test/sites/pages/expected/robots.txt`, `test/sites/pages/expected/s.txt`, `test/sites/pages/expected/sitemap.xml` |
| `test/sites/pages/expected/about` | `test/sites/pages/expected/about/index.html` |
| `test/sites/pages/expected/categories` | `test/sites/pages/expected/categories/index.html`, `test/sites/pages/expected/categories/index.xml` |
| `test/sites/pages/expected/categories/c-d` | `test/sites/pages/expected/categories/c-d/index.html`, `test/sites/pages/expected/categories/c-d/index.xml` |
| `test/sites/pages/expected/custom/place` | `test/sites/pages/expected/custom/place/index.html` |
| `test/sites/pages/expected/docs` | `test/sites/pages/expected/docs/index.html`, `test/sites/pages/expected/docs/index.xml` |
| `test/sites/pages/expected/docs/deep` | `test/sites/pages/expected/docs/deep/index.html`, `test/sites/pages/expected/docs/deep/index.xml` |
| `test/sites/pages/expected/docs/deep/er/three` | `test/sites/pages/expected/docs/deep/er/three/index.html` |
| `test/sites/pages/expected/docs/one` | `test/sites/pages/expected/docs/one/index.html` |
| `test/sites/pages/expected/docs/two` | `test/sites/pages/expected/docs/two/index.html` |
| `test/sites/pages/expected/old/a` | `test/sites/pages/expected/old/a/index.html` |
| `test/sites/pages/expected/posts` | `test/sites/pages/expected/posts/index.html`, `test/sites/pages/expected/posts/index.xml` |
| `test/sites/pages/expected/posts/a-first` | `test/sites/pages/expected/posts/a-first/index.html` |
| `test/sites/pages/expected/posts/bundle` | `test/sites/pages/expected/posts/bundle/index.html`, `test/sites/pages/expected/posts/bundle/pic.txt` |
| `test/sites/pages/expected/posts/other-slug` | `test/sites/pages/expected/posts/other-slug/index.html` |
| `test/sites/pages/expected/posts/rel` | `test/sites/pages/expected/posts/rel/index.html` |
| `test/sites/pages/expected/tags` | `test/sites/pages/expected/tags/index.html`, `test/sites/pages/expected/tags/index.xml` |
| `test/sites/pages/expected/tags/blue` | `test/sites/pages/expected/tags/blue/index.html`, `test/sites/pages/expected/tags/blue/index.xml` |
| `test/sites/pages/expected/tags/red-thing` | `test/sites/pages/expected/tags/red-thing/index.html`, `test/sites/pages/expected/tags/red-thing/index.xml` |
| `test/sites/pages/site` | `test/sites/pages/site/hugo.toml` |
| `test/sites/pages/site/content` | `test/sites/pages/site/content/_index.md`, `test/sites/pages/site/content/file.txt` |
| `test/sites/pages/site/content/about` | `test/sites/pages/site/content/about/index.md` |
| `test/sites/pages/site/content/docs` | `test/sites/pages/site/content/docs/one.md`, `test/sites/pages/site/content/docs/two.md` |
| `test/sites/pages/site/content/docs/deep` | `test/sites/pages/site/content/docs/deep/_index.md` |
| `test/sites/pages/site/content/docs/deep/er` | `test/sites/pages/site/content/docs/deep/er/three.md` |
| `test/sites/pages/site/content/posts` | `test/sites/pages/site/content/posts/_index.md`, `test/sites/pages/site/content/posts/a-first.md`, `test/sites/pages/site/content/posts/b-second.md`, `test/sites/pages/site/content/posts/c-draft.md`, `test/sites/pages/site/content/posts/d-future.md`, `test/sites/pages/site/content/posts/e_no-title.md` |
| `test/sites/pages/site/content/posts/bundle` | `test/sites/pages/site/content/posts/bundle/index.md`, `test/sites/pages/site/content/posts/bundle/pic.txt` |
| `test/sites/pages/site/data` | `test/sites/pages/site/data/d.json` |
| `test/sites/pages/site/layouts` | `test/sites/pages/site/layouts/404.html` |
| `test/sites/pages/site/layouts/_default` | `test/sites/pages/site/layouts/_default/baseof.html`, `test/sites/pages/site/layouts/_default/home.html`, `test/sites/pages/site/layouts/_default/list.html`, `test/sites/pages/site/layouts/_default/single.html`, `test/sites/pages/site/layouts/_default/taxonomy.html` |
| `test/sites/pages/site/layouts/docs` | `test/sites/pages/site/layouts/docs/single.html` |
| `test/sites/pages/site/layouts/partials` | `test/sites/pages/site/layouts/partials/info.html`, `test/sites/pages/site/layouts/partials/site.html` |
| `test/sites/pages/site/layouts/special` | `test/sites/pages/site/layouts/special/odd.html` |
| `test/sites/pages/site/static` | `test/sites/pages/site/static/s.txt` |
| `test/support` | `test/support/build.mjs`, `test/support/engine.mjs`, `test/support/structure.test.mjs` |
| `test/template` | `test/template/numbers.json`, `test/template/templates.json`, `test/template/templates.test.mjs` |

### Evaluation and page rendering

`src/values/value.ts` defines the full union of values. The data of a resource, call arguments and rendering state live beside the union. Display and conversions to text depend on this data. The asset operations can inspect, read or publish a resource. The template runner passes the receiver to the corresponding operation. No value module imports the runner at runtime.

The site passes the active page value into text rendering. Hooks and shortcodes use the same page for lookups and nested calls. They do not construct another view. The site builder runs the page loop and appends each result to the state in order. An earlier page can be consulted while later pages are being built.

## 3. Differences from Hugo in patterns and order

Patterns are those of the language, which follow JavaScript. `(?P<name>`, `\A` and `\z` of Go are changed before. In Go a group keeps what it matched in an earlier round of a repetition, and in JavaScript it does not. Names are sorted by `compareNames` in `src/text/order.ts`, first without regard to capital letters and the accents of Latin letters, and then by `compare`, and not by the rules of a language.

## 4. Types that many files share

The template engine, its functions, data readers and Markdown writer share the types in `src/values`. A template operation receives its arguments and the active state. Rendering a value, looking up a resource member and running a template have separate owners in the map above.

| File | Type | Form |
| --- | --- | --- |
| `src/values/value.ts` | `Value` | `null`, `boolean`, `int64`, `float64`, `string`, `SafeText`, `Named`, `Moment`, `Shared<Items>`, `Shared<Table>`, `Shared<Resource>`, `Shared<Subject>` |
| | `Items` | `readonly values: Value[]`. `itemsOf(values: owned<Value[]>): Value` |
| | `Table` | `private entries: Map<string, Value>` and `private readonly folded: boolean`. `size(): uint32`, `has(name: string): boolean`, `value(name: string): borrow<Value, this>` for a name that is there, `get(name: string): Value`, a copy or `null`, `set(this: mut<Table>, name: string, value: owned<Value>): void`, `names(): string[]`, the names in the order that templates see. A folded table changes the name to small letters in each of these. |
| `src/text/order.ts` | `sortedNames(names: string[]): string[]` | sorted with `compareNames` |

- A loop over a table goes over `names()` and asks `value(name)`.
- A `Cursor` knows the `Format` of its text: `Json`, `Toml`, `Yaml` or `Go`, the last for templates. The format says which escapes a text in quotes has. `Cursor.escape` alone decides it.
- A place inside of a template or a data file is a `Position` of the text of its `Source`. A node of a template keeps the `Position` where it begins.

## 5. Rules with one owner

| Rule | Owner |
| --- | --- |
| A text in quotes in YAML can go on in the next line. Its line ends are folded while it is read, together with its escapes, because a backslash at the end of a line removes the line end. | `quotedText` in `src/data/flow.ts` |
| Where a value in brackets ends is decided by the functions that also read it, so a comment and a plain text mean the same for both. | `closed` in `src/data/flow.ts` |
| A comment ends a plain text of YAML. The next line does not continue it. | `YamlReader.plain` |
| An underscore in a number of TOML stands between two digits of the base of the number. | `withoutSeparators` in `src/data/toml.ts` |
| The parts of an address have the borders of `net/url` in Go. The host can stand in brackets. | `Address` in `src/format/addresses.ts` |
| A path is cleaned as by `path.Clean` in Go: a `..` that has no name before it stays, or goes away behind the first slash. `follow` is for files of the site and refuses such a path. | `cleanPath` in `src/files/paths.ts` |
| The commands of a pipeline run from left to right. Each one ends before the next one starts, also if the next one is `and` or `or` and does not need the value. The value is kept in a slot of the frame, and the next command reads it as its last input. | `Pipe` in `src/template/run.ts` |
| `range` goes over a list, a map or a whole number, and nil counts as empty. The variables get the whole value first, and then the key and value of each round, so the part after `else` sees the whole value. | `Range` in `src/template/run.ts` |

## 6. The command

The command builds a typed `Request` directly. The package lists both
pairs of libraries as npm dependencies and the two compilers as optional
peers. Each test command needs only its own compiler. The project's
`pixi.toml` names the native libraries required by the two Mojo providers
on Linux x64 and macOS on Apple silicon. Both hosts run the same site
and recorded output checks.

- `npm test` uses `tsonic build js` for the program in `out/js`.
  `test/support/build.mjs` builds the functions of `src/library.ts` as
  a JavaScript library in `.temp/engine` for the rendering tests.
- `npm run test:mojo` uses `tsonic build mojo` in the Pixi environment,
  then `mojo build -I out/mojo out/mojo/start.mojo -o out/mojo/tsumo`.
  Run the command, site and recorded Hugo tests with `TSUMO_EXECUTABLE`
  set to the absolute path of this executable. Pass source and destination
  paths, the fixed build time and any draft or future selection to each build.

Both programs find the built-in layouts two levels above their directory.
The release check runs the two test commands separately.

### Preview lifetime

`main` waits for the command. `serve` creates one `node:http` server, awaits its listener, starts the initial build and watches, and awaits `server.closed()`. A failed listen reaches the command error handler. Keep the shared preview and all its `node:fs` watchers for this interval. Close each watcher and the pending timer when serving ends. All state belongs to this preview. There is no table of unanswered request numbers.

`src/command/serve.ts` selects a file, media type and status and inserts the reload script in watched HTML. The script connects to `/__tsumo/changes`. `src/command/web.ts` sets `Cache-Control: no-store` on responses. Ordinary requests accept GET and HEAD. Send no body for HEAD. Otherwise send text or await the `node:stream` pipeline from `createReadStream` to the response. A 405 response supplies `Allow: GET, HEAD`.

A change request keeps its own response alive in its handler. Write the opening newline of a `text/event-stream` and await each `data: new` record, separated by an empty line. The preview publishes a notification through `node:events` only after a successful build. Each reader waits on one stream of notifications and its own close event. Unsubscribe on close or failed write. A disconnected reader cannot end another reader's stream or cause the next rebuild to fail.

Register recursive `node:fs` watches for the site and each external document mount. Normalize the separator before applying the output and temporary directory exclusions. A watch failure is reported to standard error and does not stop the server. All watches use the same 60 ms `node:timers` timeout. Refresh a pending timeout on another change and keep only a weak reference back to the preview in its callback.

The command tests exercise the same server against both targets by selecting the compiled command with `TSUMO_EXECUTABLE`. They check file bytes, headers, HEAD, the live change stream, reader disconnects, a failed build and a later successful one.

- A build is written into a new folder beside the destination and takes its place at the end. If it fails, the last good site stays, and the new folder is removed.
- The destination cannot contain the source or be one of its folders. Paths are compared as real paths.
- The preview answers only with files below the destination.
- A change starts a build 60 milliseconds after the last change. Builds do not overlap.
- `SOURCE_DATE_EPOCH` fixes the time of a build.
- An error has a message and no text of the stack.

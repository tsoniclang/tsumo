# Design of Tsumo

Tsumo makes web sites with the templates and content rules of Hugo. It is written in [Tsonic](https://github.com/tsoniclang/tsonic). This file says how the source is built. The tests and the sites in `test/` say what Tsumo does.

## 1. Rules

Node 26 is supported from 26.13.1. Each later LTS line, starting with Node 28, is added after it passes the tests. The minimum in `package.json` is `>=26.13.1`, matching the JavaScript compiler.

- All source is Tsonic. Only `command/web.mjs` has code of a platform. Text, lists, maps and patterns belong to the language. Files, processes and digests come from `node:`, mathematics and the current time from `js:globals`.
- **A place in a text is a `Position`**, not a number. A function that reads takes a `Position` and gives a `Position`, or `null` if there is nothing. `p.code` is the character at a place, `null` at the end. No `uint32` stands for a place in a text. A count, a line number or a level stays a `uint32`.
- A class that reads a text keeps its place in a field of type `Position`, and reads through it.
- Characters are written as `"x".code`, not as numbers.
- **A list is `T[]`**, and it has one owner. A function that only reads takes `T[]`, one that changes it takes `mut<T[]>`, one that keeps it takes `owned<T[]>`. A list that several objects share is a field of a class that is `@reference`.
- **A map is `Map<string, T>`**.
- A text that grows is a `string[]` that is joined at the end, or an `Output`.
- A name of the language, such as `uint32`, `mut`, `Shared` or `Map`, is used without an import. Files are imported with `./` and without an ending.

The template function `hugo` exposes the contents of `data/` as `hugo.Data` in `src/functions/program.ts`. Hugo 0.172.4 removed `.Site.Data`, so `src/site/views.ts` rejects that lookup like any missing site member. The `Data` of a page still gives its taxonomy fields. The layout `test/sites/pages/site/layouts/partials/site.html` uses `hugo.Data`. The test in `test/site.test.mjs` checks its value and the rejection of the removed site member.

## 2. Directory structure

    tsonic.json               name, target and main module
    src/
      main.ts                 `main`: runs the command, prints a mistake, and sets the exit status
      addresses.ts            the parts of an address, and the position where its query or fragment starts
      characters.ts           character kinds and walking over white space and runs
      decimal.ts              exact decimal digits of a float64 and rounding to a fixed number of digits
      digests.ts              digests of texts and files
      encoding.ts             URL escaping, Base64, and hexadecimal bytes
      files.ts                files, folders and text on the disk
      library.ts              functions for the tests: data, templates, Markdown and whole sites
      numbers.ts              reading and writing numbers in the forms Tsumo uses
      order.ts                orders positions and names by a caller's rule
      output.ts               a growing text that can be cut off
      paths.ts                paths, with a slash between names on every system
      plain.ts                HTML as plain text, without links, word counts and first paragraphs
      source.ts               a text with its name, and where a mistake is
      state.ts                the changing state of a site while its pages are written
      time.ts                 moments, calendar dates and the reading and writing of times
      assets/                 images, minifying, resources
        images.ts             sizes of images in pixels, read from the first bytes of their files
        library.ts            files in the assets folders of a site and matching their names
        minify.ts             minified CSS and JSON texts
        resource.ts           resources that templates can read, describe and publish
      command/                the command line
        arguments.ts          the options of the command and the text of the help
        build.ts              the site build beside the old output, the request and the paths
        create.ts             writes new sites and pages for the command
        serve.ts              the preview: which file an address means, and when a change starts a build
        web.ts                declares what the preview needs from the platform
        web.mjs               the same for JavaScript, with `node:http` and `fs.watch`
        web.rules.json        how `web.mjs` calls the functions that it gets
      data/                   JSON, TOML, YAML
        cursor.ts             reads a text by position, with the escapes of its format, and parses numbers
        flow.ts               YAML in brackets and in quotes, and the values of plain texts
        json.ts               reads JSON values into template values
        read.ts               reads data files and looks up their values
        toml.ts               TOML documents: tables, keys and values
        yaml.ts               the lines and blocks of the part of YAML that settings and data files use
      functions/              the functions of templates
        address.ts            addresses in templates: base paths, relative and absolute links, and URL names
        collections.ts        the collection functions that templates can call
        compare.ts            equality and ordering of template values, and the comparisons that templates can call
        data.ts               data functions for templates: reading text or a resource as a value
        expressions.ts        regular expressions of templates: the form of Go, searching and replacing
        format.ts             values as text by the rules of printf in Go
        lists.ts              template methods of lists of pages, such as `.Pages.ByTitle.Reverse`
        markup.ts             template functions for Markdown, highlighting, digests and encoding
        math.ts               the math functions that templates can call
        paths.ts              template functions for paths, addresses, queries and files of the site
        program.ts            the function `hugo` and what it knows about the program and the current build
        resources.ts          template functions that find, combine and publish resources
        standard.ts           the functions of the language of templates, and those for partials, references and translations
        text.ts               the text functions that templates can call
        time.ts               the time functions that templates can call
      highlight/              colours for code
        code.ts               paints code of word-based languages, HTML and XML
        highlight.ts          writes highlighted code as HTML styled by the site's style sheet
        languages.ts          which languages are known, and how each one is highlighted
        options.ts            options of code blocks: which are for the highlighter and the chosen lines
        painter.ts            kinds of highlighted code and a painter that writes them into lines
        settings.ts           highlights key-value settings languages and line differences
      markdown/               Markdown to HTML
        addresses.ts          positions where bare addresses and entities start and end in Markdown text
        blocks.ts             the kinds of Markdown blocks and the links between them
        cursor.ts             a cursor in the current line, where a tab reaches the next multiple of four columns
        elements.ts           escaping text for HTML and starting lines in an output
        entities.ts           the names of characters in HTML
        headings.ts           heading ids and explicit heading names
        hooks.ts              the parts of a document that a site can write itself
        inline.ts             the tree of a line of text
        inlines.ts            reads a line of text into this tree
        lines.ts              splits a text into its lines without the line ends
        markup.ts             blocks of raw HTML, in the seven forms of CommonMark
        notes.ts              footnote labels, their definitions, and the notes a text refers to
        parser.ts             the reading of a Markdown document, line by line, into a tree of blocks
        references.ts         reference definitions and their folded labels
        scan.ts               where a construct in a text ends
        starts.ts             the starts of Markdown blocks: rules, headings, fences and list markers
        tables.ts             rows and delimiters of Markdown tables
        tree.ts               the blocks of a document
        typography.ts         typographic quotes, dashes and dots in the way of Hugo
        writer.ts             writes Markdown documents as HTML
      site/                   pages, menus, layouts, output
        build.ts              builds a site and writes its pages, feeds and files
        config.ts             the settings of a site, from the command line and its files
        content.ts            reads the content folder and builds the pages of a site
        documents.ts          reads sites made from mounted folders of documents and their navigation
        feeds.ts              the RSS feeds, sitemap and redirect pages of a site
        finding.ts            finds what a template names by a path: a setting or a page
        hooks.ts              writes the parts of a document with the templates in `layouts/_markup`
        layouts.ts            the layouts of a site and which one each page uses
        library.ts            pages, menus, mounts and the links between them
        links.ts              the addresses of site pages and files and the resolution of links
        menus.ts              site menus: entries from the configuration and from page settings
        output.ts             the files of the finished site
        page.ts               reading page settings and the pages of a site
        pager.ts              the pager view of a divided list of pages
        rendered.ts           what the text of one page became
        shortcodes.ts         shortcodes in content: reading them, running them and filling their results
        texts.ts              renders page texts, their summaries and tables of contents
        translations.ts       reads a language's translations as templates
        views.ts              the views that templates see for pages, menus and the site
      template/               templates: reading and running
        escape.ts             escaping values for each place in a template's output
        literals.ts           numbers and single characters of a template, in the forms of Go
        operations.ts         the functions that templates can call
        parse.ts              reads a template text into definitions and statements
        place.ts              the places a template writes in, and the walk that follows HTML text to know each place
        run.ts                template execution: frames, arguments, expressions and statements
        show.ts               template values as text, quoted text and JSON
        store.ts              values that templates keep under names, and the sum that Add makes
        templates.ts          template files, their definitions, and running them
        value.ts              the values of templates: text, named numbers, moments, items and tables
    layouts/                  the layouts that every site has
      partials/  shortcodes/
    examples/                 basic-blog, docs-site
    test/
      build.mjs               builds the functions of `library.ts` for the tests
      engine.mjs              loads these functions
      cli.test.mjs            the command, and the preview
      data.test.mjs  markdown.test.mjs  templates.test.mjs  site.test.mjs
      sites.test.mjs          whole sites, each file compared with that of Hugo
      data/                   the cases of CommonMark, templates and values with what Hugo gives
      sites/                  the sites with the output of Hugo

## 3. Differences from Hugo in patterns and order

Patterns are those of the language, which follow JavaScript. `(?P<name>`, `\A` and `\z` of Go are changed before. In Go a group keeps what it matched in an earlier round of a repetition, and in JavaScript it does not. Names are sorted by `compareNames` in `order.ts`, first without regard to capital letters and the accents of Latin letters, and then by `compare`, and not by the rules of a language.

## 4. Types that many files share

The templates, their functions, the readers for data and the writer for Markdown import each other in a circle. They share these types.

| File | Type | Form |
| --- | --- | --- |
| `template/value.ts` | `Value` | `null`, `boolean`, `int64`, `float64`, `string`, `SafeText`, `Named`, `Moment`, `Shared<Items>`, `Shared<Table>`, `Shared<Resource>`, `Shared<Subject>` |
| | `Items` | `readonly values: Value[]`. `itemsOf(values: owned<Value[]>): Value` |
| | `Table` | `private entries: Map<string, Value>` and `private readonly folded: boolean`. `size(): uint32`, `has(name: string): boolean`, `value(name: string): borrow<Value, this>` for a name that is there, `get(name: string): Value`, a copy or `null`, `set(this: mut<Table>, name: string, value: owned<Value>): void`, `names(): string[]`, the names in the order that templates see. A folded table changes the name to small letters in each of these. |
| `order.ts` | `sortedNames(names: string[]): string[]` | sorted with `compareNames` |

- A loop over a table goes over `names()` and asks `value(name)`.
- A `Cursor` knows the `Format` of its text: `Json`, `Toml`, `Yaml` or `Go`, the last for templates. The format says which escapes a text in quotes has. `Cursor.escape` alone decides it.
- A place inside of a template or a data file is a `Position` of the text of its `Source`. A node of a template keeps the `Position` where it begins.

## 5. Rules with one owner

| Rule | Owner |
| --- | --- |
| A text in quotes in YAML can go on in the next line. Its line ends are folded while it is read, together with its escapes, because a backslash at the end of a line removes the line end. | `quotedText` in `data/flow.ts` |
| Where a value in brackets ends is decided by the functions that also read it, so a comment and a plain text mean the same for both. | `closed` in `data/flow.ts` |
| A comment ends a plain text of YAML. The next line does not continue it. | `YamlReader.plain` |
| An underscore in a number of TOML stands between two digits of the base of the number. | `withoutSeparators` in `data/toml.ts` |
| The parts of an address have the borders of `net/url` in Go. The host can stand in brackets. | `Address` in `addresses.ts` |
| A path is cleaned as by `path.Clean` in Go: a `..` that has no name before it stays, or goes away behind the first slash. `follow` is for files of the site and refuses such a path. | `cleanPath` in `paths.ts` |
| The commands of a pipeline run from left to right. Each one ends before the next one starts, also if the next one is `and` or `or` and does not need the value. The value is kept in a slot of the frame, and the next command reads it as its last input. | `Pipe` in `template/run.ts` |
| `range` goes over a list, a map or a whole number, and nil counts as empty. The variables get the whole value first, and then the key and value of each round, so the part after `else` sees the whole value. | `Range` in `template/run.ts` |

## 6. The command

The command makes a `Request` with typed inputs, without JSON between it and the site builder. `tsonic-js build` writes the program to `out/js`, and `test/build.mjs` builds the functions of `library.ts` as a library of its own in `.temp/engine`.

**The preview.** `command/web.ts` declares six operations. `command/web.mjs` implements them on JavaScript. The preview keeps the open responses for page changes, streams files, watches the site and its mounts recursively, and resets a timer when changes arrive together.

The installed libraries offer `node:http` servers and responses, `node:fs` streams and recursive `watch`, `node:stream` pipelines and `node:timers` timeouts. The response has `onClose` and `writableEnded()` but no synchronous `destroyed` property. The bridge checks both `destroyed` and `writableEnded` before it sends a change. A preview using the libraries must remove closed readers and handle a write that fails while a reader disconnects. The lifetime of a response spans requests and rebuilds.

| Function | |
| --- | --- |
| `listen(host: string, port: uint32, ready: owned<() => void>, failed: owned<(message: string) => void>, asked: owned<(request: uint32, method: string, address: string) => void>): void` | serves. `asked` is called for every request except the one for changes, which `web.mjs` answers itself. |
| `sendText(request: uint32, status: uint32, kind: string, text: string): void` | answers a request with a text. `kind` is the content type. |
| `sendFile(request: uint32, status: uint32, kind: string, path: string): void` | answers a request with the bytes of a file |
| `announce(): void` | tells every open page that there is a new site |
| `follow(folder: string, changed: owned<(path: string) => void>): void` | calls `changed` with a path below the folder, with `/` between its parts |
| `later(milliseconds: uint32, action: owned<() => void>): void` | runs the action once. A later call replaces one that has not run. |

`serve.ts` chooses the file and its type, accepts `GET` and `HEAD` for site files, and inserts the reload script. That script opens `/__tsumo/changes`. The bridge handles this address before dispatch to `serve.ts`, keeps the event stream open until the client closes it, and sends the new-site event on `announce()`. For ordinary replies it omits the body on `HEAD` and sets `Allow: GET, HEAD` on a 405 response.

- A build is written into a new folder beside the destination and takes its place at the end. If it fails, the last good site stays, and the new folder is removed.
- The destination cannot contain the source or be one of its folders. Paths are compared as real paths.
- The preview answers only with files below the destination.
- A change starts a build 60 milliseconds after the last change. Builds do not overlap.
- `SOURCE_DATE_EPOCH` fixes the time of a build.
- An error has a message and no text of the stack.

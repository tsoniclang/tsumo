# tsumo

Tsumo makes websites from Markdown files and templates. It is a port of
[Hugo](https://gohugo.io) to Tsonic, and reads Hugo sites that use the parts
listed below. It can also make a documentation site from the Markdown folders
of other repositories.

Tsumo is written in Tsonic. JavaScript and Mojo use the same command,
including the preview server, file streams and recursive watches.
The `node:` and `js:` libraries supply the platform operations.

## Use

Tsumo is a private test project for the compiler and libraries. For JavaScript, use
Node 26 starting with 26.13.1. For the native executable use
Mojo 1.3.0 on Linux x64 with glibc 2.38 or later. [Build the project](#build-and-test) in this checkout,
then run the generated command from the repository root. The example
below uses JavaScript. On Mojo, set `tsumo="$PWD/out/mojo/tsumo"`
and run `"$tsumo"` directly in place of `node "$tsumo"`.

```sh
tsumo="$PWD/out/js/start.mjs"
node "$tsumo" new site my-site
cd my-site
node "$tsumo" new posts/first.md
node "$tsumo" build
node "$tsumo" server --buildDrafts
```

`tsumo build` writes the site to `public/`. The new files are made beside the
old ones and replace them at the end, so a mistake leaves the last site as it
was. `tsumo server` makes the site, serves it on `http://127.0.0.1:1313/` and
makes it again after a change. `tsumo help` lists the options.

A new page starts with the text of `archetypes/SECTION.md` or
`archetypes/default.md`, if there is one.

`SOURCE_DATE_EPOCH` sets the time of a build in seconds since 1970. With it,
the same input gives the same files.

## What works

| Part | Supported |
| --- | --- |
| Markdown | CommonMark 0.31.2, tables, strikethrough, task lists, bare links, footnotes, definition lists, typographic quotes and dashes, heading ids and attributes, table of contents |
| Settings of the site | `hugo` or `config` as TOML, YAML or JSON, `config/_default`, one theme |
| Settings of a page | TOML, YAML or JSON; dates, drafts, `aliases`, `url`, `slug`, `weight`, `type`, `layout`, menus |
| Content | pages, sections, leaf and branch bundles, taxonomies, menus, `data/`, `static/` |
| Templates | the template language, `baseof`, blocks, partials, `partialCached`, stores, layouts in the old and the new folders, 136 functions |
| Shortcodes | named and positional inputs, nesting, inner text, `.Parent`, `.Get`; built in: `details`, `figure`, `highlight`, `param`, `ref`, `relref`, `youtube` |
| Render hooks | links, images, headings, code blocks, quotes |
| Assets | `resources.Get`, `Match`, `FromString`, `Concat`, `Copy`, `ExecuteAsTemplate`, `Fingerprint`; `Minify` for CSS and JSON; the size of an image |
| Lists | pagination, sorting, grouping, `where` |
| Other files | RSS feeds, sitemap, `robots.txt` with its own layout, `404.html`, pages for aliases |
| Translations | the texts in `i18n/` for the language of the site |

## What is left out

- Sites in several languages.
- Sass, JavaScript bundling, PostCSS and Tailwind.
- Complex numbers in templates.
- Changes to images, and files from other servers.
- Hugo modules, content adapters, `cascade` and other output formats.

A template that uses a function that does not exist fails with the file, line
and column of the call.

## Differences from Hugo

- Highlighted code always has classes and never colours. The class names are
  those of Hugo, so a style sheet from `hugo gen chromastyles` works. Line
  numbers stand in the line and never in a table.
- A path never contains `#`. The tag `C#` has the path `/tags/c`.
- An address in running text ends before a closing quote.
- YAML follows YAML 1.2.2 where the library of Hugo 0.172.4 does not. A tab
  inside of a text without quotes stays, and Hugo leaves it out.
- Tsumo names itself in `<meta name="generator">` and in feeds.

## Documentation sites

A file `tsumo.docs.json` turns a site into a documentation site:

```json
{
  "siteName": "Example",
  "strictLinks": true,
  "search": true,
  "mounts": [
    {
      "name": "Guide",
      "source": "../project/docs",
      "prefix": "/guide/",
      "repoUrl": "https://github.com/example/project",
      "repoBranch": "main",
      "repoPath": "docs",
      "navPath": "README.md"
    }
  ]
}
```

| Setting | Meaning |
| --- | --- |
| `siteName` | the title of the site |
| `homeMount` | the mount whose first page is also the home page |
| `strictLinks` | a link to a document that does not exist is a mistake |
| `search`, `searchFile` | write the titles and texts of all pages as JSON (`search.json`) |
| `mounts` | the folders with documents |
| `source` | the folder, seen from the site |
| `prefix` | where its pages are on the site |
| `repoUrl`, `repoBranch`, `repoPath` | where the folder is in its repository, for links to files and for editing |
| `navPath` | the document whose lists of links are the navigation |

The title of a page is the `title` of its settings, or else its first heading,
or else the name of its file. Links between Markdown files become links
between pages. Shortcodes are not used in mounted documents, so that they can
show `{{ }}` as text.

## Build and test

The [release check](https://github.com/tsoniclang/tsonic-js/blob/main/docs/release.md#3-archives)
builds Tsumo with the candidate compiler and libraries. To run all the tests
with those packages, put their archives in `../archives` and run these commands
in this checkout.

```sh
npm install --no-save --no-package-lock --ignore-scripts ../archives/tsonic-node-js-0.1.0.tgz ../archives/tsonic-globals-js-0.1.0.tgz ../archives/tsonic-javascript-0.3.0.tgz
npm test
```

When the exact versions in `package.json` are on npm, `npm install` also
installs the compiler and libraries.

`npm run build` writes the program to `out/js`. The tests also build the functions
of `src/library.ts` in `.temp/engine`.

For the Mojo build, use a Pixi environment with `tsonic-mojo`,
`node-mojo`, `globals-mojo` and Mojo 1.3.0 on Linux x64. The
[Mojo compiler instructions](https://github.com/tsoniclang/tsonic-mojo)
describe how to set up the environment. Keep the executable in
`out/mojo` so it finds the built-in layouts.

```sh
pixi run tsonic-mojo build
pixi run mojo build -I out/mojo out/mojo/start.mojo -o out/mojo/tsumo
pixi run ./out/mojo/tsumo version
```

After the JavaScript test build, run the same command tests on the
native executable with `TSUMO_EXECUTABLE="$PWD/out/mojo/tsumo" node --test test/sites/cli.test.mjs`.

`test/sites` has whole sites and the files that Hugo 0.172.4 makes from them.
The tests compare every file. The Markdown tests are the examples of the
CommonMark specification.

| Folder | Contents |
| --- | --- |
| `src/text/` | characters, positions, numbers, dates and ordering |
| `src/files/` | file operations, paths and digests |
| `src/values/` | values, arguments and rendering state |
| `src/format/` | displaying and escaping values and addresses |
| `src/markdown/` | Markdown to HTML |
| `src/data/` | JSON, TOML and YAML |
| `src/template/` | the template language |
| `src/functions/` | the functions of templates |
| `src/highlight/` | classes for code |
| `src/assets/` | files that templates read, make and publish |
| `src/site/` | settings, pages, layouts, links, feeds and documentation sites |
| `src/command/` | the command line, new sites and pages, and the preview |
| `layouts/` | the built-in shortcodes and partials |
| `examples/` | a blog and a documentation site |
| `test/` | tests and recorded results |

## License

See [LICENSE](LICENSE).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { build, buildFiles, filesIn, folder, root, writeFiles } from "../support/engine.mjs";

const config = 'baseURL = "https://example.org/"\ntitle = "Site"\ndisableKinds = ["taxonomy", "term", "rss", "sitemap", "404"]\n';
const plain = { "hugo.toml": config, "layouts/all.html": "{{ .Content }}" };

// The output of one page without the line end of its layout.
function page(context, text, files = {}, options = {}) {
    return buildFiles(context, { ...plain, "content/a.md": text, ...files }, options)["a/index.html"].trimEnd();
}

test("the example blog makes these files", context => {
    const target = build(context, join(root, "examples/basic-blog"));
    assert.deepEqual(filesIn(target), [
        "categories/docs/index.html", "categories/docs/index.xml", "categories/index.html", "categories/index.xml",
        "categories/meta/index.html", "categories/meta/index.xml", "index.html", "index.xml",
        "posts/bundled-post/assets/note.txt", "posts/bundled-post/cover.txt", "posts/bundled-post/index.html", "posts/hello-world/index.html",
        "posts/index.html", "posts/index.xml", "posts/series/index.html", "posts/series/index.xml", "posts/series/part-1/index.html",
        "sitemap.xml", "style.css", "tags/bundle/index.html", "tags/bundle/index.xml", "tags/gfm/index.html", "tags/gfm/index.xml",
        "tags/hello/index.html", "tags/hello/index.xml", "tags/index.html", "tags/index.xml", "tags/series/index.html", "tags/series/index.xml",
        "tags/tsumo/index.html", "tags/tsumo/index.xml",
    ]);
});

test("settings mean the same in YAML, TOML and JSON", context => {
    const layout = "{{ .Title }}|{{ .Weight }}|{{ with .Params.deep }}{{ .list }}{{ end }}|{{ .Date.Format \"2006-01-02\" }}|{{ .Content }}";
    const files = {
        "content/y.md": "---\ntitle: T\nweight: 3\ndate: 2025-02-03\ndeep:\n  list: [1, two]\n---\nText\n",
        "content/t.md": '+++\ntitle = "T"\nweight = 3\ndate = 2025-02-03\n[deep]\nlist = [1, "two"]\n+++\nText\n',
        "content/j.md": '{"title": "T", "weight": 3, "date": "2025-02-03", "deep": {"list": [1, "two"]}}\nText\n',
    };
    const made = buildFiles(context, { ...plain, "layouts/all.html": layout, ...files });
    assert.equal(made["y/index.html"], "T|3|[1 two]|2025-02-03|<p>Text</p>\n");
    assert.equal(made["t/index.html"], made["y/index.html"]);
    assert.equal(made["j/index.html"], made["y/index.html"]);
});

test("hugo.Data gives the data files and the removed .Site.Data fails", context => {
    const files = { "data/fruit.toml": 'name = "pear"' };
    const render = layout => page(context, "text", { ...files, "layouts/all.html": layout });
    assert.equal(render("{{ hugo.Data.fruit.name }}"), "pear");
    assert.throws(() => render("{{ .Site.Data.fruit.name }}"), /Data: there is no such member of a site/);
});

test("drafts, future and expired pages need a request", context => {
    const files = { ...plain, "content/d.md": "---\ndraft: true\n---\nx", "content/f.md": "---\ndate: 2030-01-01\n---\nx", "content/n.md": "x",
        "content/e.md": "---\nexpiryDate: 2020-01-01\n---\nx" };
    assert.deepEqual(Object.keys(buildFiles(context, files)), ["index.html", "n/index.html"]);
    assert.deepEqual(Object.keys(buildFiles(context, files, { drafts: true })), ["d/index.html", "index.html", "n/index.html"]);
    assert.deepEqual(Object.keys(buildFiles(context, files, { future: true })), ["f/index.html", "index.html", "n/index.html"]);
});

test("the same input makes the same files", context => {
    const source = join(root, "test/sites/features/site");
    const first = build(context, source), second = build(context, source);
    assert.deepEqual(filesIn(first), filesIn(second));
    for (const file of filesIn(first)) assert.ok(readFileSync(join(first, file)).equals(readFileSync(join(second, file))), file);
});

test("a site can have many pages", context => {
    const files = { ...plain, "layouts/list.html": "{{ len .Pages }}" };
    for (let i = 0; i < 1500; i += 1) files[`content/many/p${i}.md`] = `---\ntitle: P${i}\n---\n# Page ${i}\n\n[next](p${(i + 1) % 1500}.md)\n`;
    const made = buildFiles(context, files);
    assert.equal(made["many/index.html"], "1500");
    assert.match(made["many/p1499/index.html"], /href="\/many\/p0\/"/);
});

test("mistakes in a site name their place", context => {
    const wrong = [
        ["---\ntitle: [\n---\n", {}, /a\.md:\d+:\d+: /],
        ["---\ntitle: x\n", {}, /a\.md:1:1: The settings of this page have no closing --- line/],
        ["x\n{{< none >}}", {}, /a\.md:2:1: There is no shortcode named none/],
        ["{{< b >}}x", { "layouts/shortcodes/b.html": "{{ .Nothing }}" }, /b\.html:1:4: Nothing: there is no such member/],
        ["{{< /b >}}", {}, /a\.md:1:1: This closes a shortcode that is not open: b/],
        ["{{< b \"x >}}", {}, /a\.md:1:7: This text has no closing quote/],
        ["{{< b 1 c=2 >}}", {}, /a\.md:1:9: Either all inputs of a shortcode have names or none/],
        ["{{< b 1", {}, /a\.md:1:8: This shortcode has no closing >\}\}/],
        ["{{< relref \"none\" >}}", {}, /there is no page none/],
    ];
    for (const [text, files, message] of wrong) assert.throws(() => page(context, text, files), message, text);
});

test("two sources cannot make one file", context => {
    assert.throws(() => page(context, "x", { "content/b.md": "---\nurl: /a/\n---\nx" }), /both make the file a\/index\.html/);
});

test("raw HTML is left out unless the site allows it", context => {
    assert.equal(page(context, "a <b>c</b>"), "<p>a <!-- raw HTML omitted -->c<!-- raw HTML omitted --></p>");
    assert.equal(page(context, "a <b>c</b>", { "hugo.toml": config + "[markup.goldmark.renderer]\nunsafe = true\n" }), "<p>a <b>c</b></p>");
});

test("values are escaped for the place where they stand", context => {
    const layout = '<a href="{{ .Params.u }}" title="{{ .Params.t }}">{{ .Params.t }}</a><script>x = {{ .Params.t }}</script>';
    assert.equal(page(context, "---\nu: 'javascript:alert(1)'\nt: '<\"&'\n---\n", { "layouts/all.html": layout }),
        '<a href="#ZgotmplZ" title="&lt;&#34;&amp;">&lt;&#34;&amp;</a><script>x = "\\u003c\\"\\u0026"</script>');
});

test("code is marked with classes", context => {
    const made = page(context, "```ts {hl_lines=[2] linenos=true linenostart=5}\nconst a = \"x\"; // n\n/* b\nc */ f(1)\n```");
    assert.equal(made, '<div class="highlight"><pre tabindex="0" class="chroma"><code class="language-ts" data-lang="ts">'
        + '<span class="line"><span class="ln">5</span><span class="cl"><span class="k">const</span> a <span class="o">=</span> '
        + '<span class="s">&quot;x&quot;</span><span class="p">;</span> <span class="c">// n</span>\n</span></span>'
        + '<span class="line hl"><span class="ln">6</span><span class="cl"><span class="c">/* b</span>\n</span></span>'
        + '<span class="line"><span class="ln">7</span><span class="cl"><span class="c">c */</span> <span class="nf">f</span>'
        + '<span class="p">(</span><span class="m">1</span><span class="p">)</span>\n</span></span></code></pre></div>');
    assert.equal(page(context, "```none\n<x>\n```"), '<pre tabindex="0"><code class="language-none" data-lang="none">&lt;x&gt;\n</code></pre>');
});

test("every known language keeps the text of its code", context => {
    const samples = {
        ts: "let `a${b}` = 'x' // y", rust: "fn f<'a>(x: &'a str) -> u8 { 1 }", cs: 'var x = $"{a}"; // c', py: "@d\ndef f(): '''a\nb'''  # c",
        go: "func f() { x := `a\nb` }", sh: "npm run x -- $HOME \"a # b\" # c", css: "/* c */ a:hover { color: #fff }", html: '<!-- c --><a href="x" b>t</a>\n<!doctype html>',
        json: '{"a": [1, true, "b:c"]}', yaml: "a: b # c\n- x: 'y'\nurl: http://x", toml: '[a.b]\nc = "d" # e', diff: "@@ 1\n+a\n-b\n c", sql: "SELECT a FROM b -- c", ini: "a=b",
    };
    for (const [language, code] of Object.entries(samples)) {
        const made = page(context, "```" + language + "\n" + code + "\n```");
        const text = made.replaceAll(/<[^>]*>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
        assert.equal(text, code + "\n", language);
        assert.match(made, /class="chroma"/, language);
    }
});

test("files that are not HTML get their values as they are", context => {
    const files = { "hugo.toml": config + "enableRobotsTXT = true\n", "layouts/robots.txt": "Sitemap: {{ \"a&b\" }} {{ .Title }}", "assets/a.css": "a { content: {{ .c }} }",
        "layouts/all.html": '{{ (resources.Get "a.css" | resources.ExecuteAsTemplate "b.css" (dict "c" "\'<\'")).RelPermalink }}' };
    const made = buildFiles(context, { ...plain, ...files, "content/a.md": "x" });
    assert.equal(made["robots.txt"], "Sitemap: a&b Site");
    assert.equal(made["b.css"], "a { content: '<' }");
});

test("only assets that a page refers to are published", context => {
    const files = { "assets/a.css": "a { b: c }", "assets/b.css": "b {}", "layouts/all.html": '{{ (resources.Get "a.css").RelPermalink }}' };
    const made = buildFiles(context, { ...plain, "content/a.md": "x", ...files });
    assert.equal(made["a/index.html"], "/a.css");
    assert.deepEqual(Object.keys(made).filter(name => name.endsWith(".css")), ["a.css"]);
});

test("the site comes before its theme and the theme before Tsumo", context => {
    const files = { "hugo.toml": config + 'theme = "t"\n', "themes/t/layouts/all.html": "theme {{ partial \"p.html\" . }}{{ .Content }}",
        "themes/t/layouts/partials/p.html": "tp", "themes/t/static/s.txt": "theme", "themes/t/layouts/shortcodes/details.html": "own" };
    assert.equal(page(context, "{{< details >}}x{{< /details >}}", { ...files, "layouts/all.html": "site {{ partial \"p.html\" . }} {{ .Content }}" }), "site tp own");
    assert.equal(buildFiles(context, { ...plain, ...files, "static/s.txt": "site" })["s.txt"], "site");
});

test("templates read files of the site and nothing else", context => {
    const layout = '{{ readFile "notes/n.txt" }}|{{ fileExists "none" }}';
    assert.equal(page(context, "x", { "layouts/all.html": layout, "notes/n.txt": "n" }), "n|false");
    assert.throws(() => page(context, "x", { "layouts/all.html": '{{ readFile "../secret" }}' }), /this path leads out of the site/);
});

test("the text of a later page is not ready while texts are made", context => {
    const files = { "content/b.md": "b", "layouts/shortcodes/s.html": "{{ range site.RegularPages }}{{ .Content }}{{ end }}" };
    assert.throws(() => page(context, "{{< s >}}", files), /the text of this page is not ready while texts are being made/);
});

const mounted = {
    "hugo.toml": 'baseURL = "https://example.org/base/"\ntitle = "Docs"\n',
    "tsumo.docs.json": JSON.stringify({ siteName: "Docs", strictLinks: true, search: true, mounts: [
        { name: "One", source: "one", prefix: "/one/", repoUrl: "https://github.com/o/r", repoBranch: "main", repoPath: "docs" }] }),
    "layouts/all.html": "{{ .Title }}|{{ .Params.editURL }}|{{ .Content }}", "one/README.md": "# Start\n\n[a](a.md#x) ![i](i.png)\n", "one/a.md": "# Page A\n\n{{< kept >}} text\n", "one/i.png": "i",
};

test("mounted documents get addresses, checked links and a search index", context => {
    const made = buildFiles(context, mounted);
    assert.match(made["one/index.html"], /href="\/base\/one\/a\/#x"/);
    assert.match(made["one/a/index.html"], /^Page A\|https:\/\/github\.com\/o\/r\/[a-z]+\/main\/docs\/a\.md\|/);
    assert.match(made["one/a/index.html"], /\{\{&lt; kept &gt;\}\}/);
    assert.equal(made["one/i.png"], "i");
    assert.deepEqual(JSON.parse(made["search.json"]).map(entry => [entry.title, entry.url]), [["Start", "/base/one/"], ["Page A", "/base/one/a/"]]);
});

test("templates can go over the contents of a mount", context => {
    const show = "{{ range .Site.Mounts }}{{ .Name }}={{ .UrlPrefix }}:{{ range .Nav }}[{{ .Title }}{{ range .Children }} {{ .Title }}>{{ .Url }}{{ end }}]{{ end }}{{ end }}";
    const settings = JSON.parse(mounted["tsumo.docs.json"]);
    settings.mounts[0].navPath = "README.md";
    const made = buildFiles(context, { ...mounted, "tsumo.docs.json": JSON.stringify(settings), "layouts/all.html": show,
        "one/README.md": "# Start\n\n## Table of Contents\n\n### First\n\n- [Page A](a.md)\n\n### Second\n\n- [Again](a.md)\n" });
    assert.equal(made["one/a/index.html"], "One=/base/one/:[First Page A>/base/one/a/][Second Again>/base/one/a/]");
});

test("a link to a document that does not exist fails a strict site", context => {
    assert.throws(() => buildFiles(context, { ...mounted, "one/a.md": "# A\n\n[b](b.md)\n" }), /a\.md:3:5: There is no document for this link: b\.md/);
});

test("folders of a site cannot have links in them", async context => {
    const { symlinkSync } = await import("node:fs");
    const source = folder(context);
    writeFiles(source, plain);
    writeFiles(source, { "content/a.md": "x" });
    symlinkSync("/etc", join(source, "static"));
    assert.throws(() => build(context, source), /has to be a folder/);
});

test("a link below a site folder is refused even when its target is a regular file", async context => {
    const { symlinkSync } = await import("node:fs");
    const source = folder(context);
    writeFiles(source, plain);
    writeFiles(source, { "content/a.md": "x", "static/example.txt": "a file" });
    symlinkSync("example.txt", join(source, "static/alias.txt"));
    assert.throws(() => build(context, source), /alias\.txt: only files and folders can be part of a site/);
});

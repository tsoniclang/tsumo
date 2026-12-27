import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { filesIn, folder, root, writeFiles } from "../support/engine.mjs";

const [program, ...prefix] = process.env.TSUMO_EXECUTABLE
    ? [process.env.TSUMO_EXECUTABLE] : [process.execPath, join(root, "out/js/start.mjs")];
const site = {
    "hugo.toml": 'baseURL = "https://example.org/"\ntitle = "Site"\ndisableKinds = ["taxonomy", "term", "rss", "sitemap", "404"]\n',
    "layouts/all.html": "<body>{{ .Title }}|{{ .RelPermalink }}|{{ .Content }}</body>", "content/a.md": "text\n",
};

function run(cwd, args, env = {}) {
    return spawnSync(program, [...prefix, ...args], { cwd, encoding: "utf8", env: { ...process.env, SOURCE_DATE_EPOCH: "1780000000", ...env } });
}

function newSite(context, files = site) {
    const path = folder(context);
    writeFiles(path, files);
    return path;
}

test("build writes public and says how many files there are", context => {
    const path = newSite(context);
    const result = run(path, []);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^2 files in \d+ ms\n$/);
    assert.deepEqual(filesIn(join(path, "public")), ["a/index.html", "index.html"]);
    assert.deepEqual(filesIn(path).filter(name => name.startsWith(".tsumo")), []);
});

test("options change the source, the destination and the address", context => {
    const path = newSite(context), elsewhere = folder(context);
    const result = run(elsewhere, ["build", "-s", path, "-d", join(elsewhere, "deep/out"), "-b", "https://b.org/x/"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(join(elsewhere, "deep/out/a/index.html"), "utf8"), /\|\/x\/a\/\|/);
});

test("a failed build leaves the last site as it was", context => {
    const path = newSite(context);
    assert.equal(run(path, []).status, 0);
    const before = readFileSync(join(path, "public/a/index.html"), "utf8");
    writeFileSync(join(path, "content/a.md"), "{{< none >}}");
    const result = run(path, []);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /content\/a\.md:1:1: There is no shortcode named none\n$/);
    assert.equal(readFileSync(join(path, "public/a/index.html"), "utf8"), before);
    assert.deepEqual(filesIn(join(path, "public")), ["a/index.html", "index.html"]);
});

test("old files go away unless they are to be kept", context => {
    const path = newSite(context);
    writeFiles(path, { "public/old.txt": "old" });
    assert.equal(run(path, ["--no-clean"]).status, 0);
    assert.ok(existsSync(join(path, "public/old.txt")));
    assert.equal(run(path, []).status, 0);
    assert.ok(!existsSync(join(path, "public/old.txt")));
});

test("a folder that is no site stays as it is", context => {
    for (const other of [{}, { "config/_default/.gitkeep": "" }, { "config/_default/README.md": "text\n" }]) {
        const files = { ...other, "public/app.js": "text" }, path = newSite(context, files);
        const result = run(path, []);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /^There is no site in .*: it has no hugo\.toml and no settings in config\/_default\n/);
        assert.deepEqual(filesIn(path), Object.keys(files));
    }
});

test("the destination cannot destroy the source", context => {
    const path = newSite(context, { ...site, "static/s.txt": "s" });
    for (const target of [".", "..", "content", "static/out", "layouts"]) {
        const result = run(path, ["-d", target]);
        assert.equal(result.status, 1, target);
        assert.match(result.stderr, /^The destination cannot /, target);
    }
    assert.deepEqual(filesIn(path), ["content/a.md", "hugo.toml", "layouts/all.html", "static/s.txt"]);
});

test("the time of a build can be fixed, and has to be a number", context => {
    const path = newSite(context, { ...site, "layouts/all.html": '{{ now.Format "2006-01-02" }}' });
    assert.equal(run(path, [], { SOURCE_DATE_EPOCH: "86400" }).status, 0);
    assert.equal(readFileSync(join(path, "public/index.html"), "utf8"), "1970-01-02");
    for (const time of ["x", "-1", "1.5"]) assert.match(run(path, [], { SOURCE_DATE_EPOCH: time }).stderr, /SOURCE_DATE_EPOCH has to be a whole number/);
});

test("new starts a site that can be built, and pages in it", context => {
    const path = folder(context);
    assert.equal(run(path, ["new", "site", "mine"]).status, 0);
    const inner = join(path, "mine");
    assert.match(run(path, ["new", "site", "mine"]).stderr, /There is a site in .+ already/);
    assert.equal(run(inner, ["new", "posts/my-first_page.md"]).status, 0);
    assert.equal(readFileSync(join(inner, "content/posts/my-first_page.md"), "utf8"),
        '---\ntitle: "My first page"\ndate: 2026-05-28T20:26:40Z\ndraft: true\n---\n');
    writeFiles(inner, { "archetypes/default.md": "{{ .Name }} & {{ .Type }}\n", "archetypes/notes.md": "---\ntitle: '{{ .Name | title }}'\n---\n{{ .File.Dir }}|{{ .Date }}\n" });
    assert.equal(run(inner, ["new", "about.md"]).status, 0);
    assert.equal(run(inner, ["new", "notes/one-two/index.md"]).status, 0);
    assert.equal(readFileSync(join(inner, "content/about.md"), "utf8"), "about & page\n");
    assert.equal(readFileSync(join(inner, "content/notes/one-two/index.md"), "utf8"), "---\ntitle: 'One-Two'\n---\nnotes/one-two/|2026-05-28T20:26:40Z\n");
    assert.match(run(inner, ["new", "posts/my-first_page.md"]).stderr, /exists already/);
    assert.match(run(inner, ["new", "../out.md"]).stderr, /has to be inside content/);
    assert.match(run(inner, ["new", "page.txt"]).stderr, /ends in \.md/);
    assert.equal(run(inner, ["-D"]).status, 0);
    assert.match(readFileSync(join(inner, "public/posts/my-first_page/index.html"), "utf8"), /<h1>My first page<\/h1>/);
});

test("a wrong command line fails and shows what is possible", context => {
    const path = newSite(context);
    for (const args of [["bild"], ["build", "more"], ["--unknown"], ["new"], ["-s"]]) {
        const result = run(path, args);
        assert.equal(result.status, 1, args.join(" "));
        assert.match(result.stderr, /Usage: tsumo/, args.join(" "));
    }
    assert.match(run(path, ["-s", "nowhere"]).stderr, /There is no folder/);
    assert.match(run(path, ["--help"]).stdout, /^Usage: tsumo/);
    assert.match(run(path, ["version"]).stdout, /^\d+\.\d+\.\d+\n$/);
});

const read = (port, path, method = "GET") => new Promise((done, fail) => {
    get({ host: "127.0.0.1", port, path, method, agent: false }, answer => {
        const parts = [];
        answer.on("data", part => parts.push(part)).on("end", () => done({ status: answer.statusCode, headers: answer.headers, body: Buffer.concat(parts) }));
    }).on("error", fail);
});

function subscribe(port) {
    return new Promise((ready, fail) => {
        get({ host: "127.0.0.1", port, path: "/__tsumo/changes", agent: false }, response => {
            let body = "";
            response.setEncoding("utf8");
            response.on("data", part => {
                body += part;
                ready({ response, text: () => body });
            });
            response.on("error", fail);
        }).on("error", fail);
    });
}

test("the server shows the site, follows changes and keeps to its folder", { timeout: 20000 }, async context => {
    const bytes = Buffer.from([0, 255, 13, 10, 128]);
    const path = newSite(context, { ...site, "static/b.png": bytes, "secret.txt": "secret" });
    const port = 20000 + process.pid % 20000;
    const server = spawn(program, [...prefix, "server", "-p", String(port)], { cwd: path });
    context.after(() => server.kill());
    let said = "";
    server.stderr.on("data", part => { said += part; });
    await new Promise((done, fail) => {
        server.stdout.on("data", part => { said += part; if (said.includes("Serving http")) done(); });
        server.on("exit", () => fail(new Error(said)));
    });
    assert.match(said, new RegExp(`Serving http://127\\.0\\.0\\.1:${port}/ from `));
    const page = await read(port, "/a/");
    assert.equal(page.status, 200);
    assert.equal(page.headers["content-type"], "text/html; charset=utf-8");
    assert.match(page.body.toString(), /<p>text<\/p>[^]*<script>new EventSource\("\/__tsumo\/changes"\)[^]*<\/body>$/);
    const image = await read(port, "/b.png");
    assert.equal(image.headers["content-type"], "image/png");
    assert.deepEqual(image.body, bytes);
    assert.equal((await read(port, "/none")).status, 404);
    assert.equal((await read(port, "/../secret.txt")).status, 404);
    assert.equal((await read(port, "/%2e%2e/secret.txt")).status, 404);
    const denied = await read(port, "/a/", "POST");
    assert.equal(denied.status, 405);
    assert.equal(denied.headers.allow, "GET, HEAD");
    for (const url of ["/a/", "/b.png", "/none"]) {
        const result = await read(port, url, "HEAD");
        assert.equal(result.status, url === "/none" ? 404 : 200);
        assert.equal(result.body.length, 0);
        assert.equal(result.headers["cache-control"], "no-store");
    }
    for (const reply of [page, image, denied]) assert.equal(reply.headers["cache-control"], "no-store");
    const left = await subscribe(port);
    context.after(() => left.response.destroy());
    const live = await subscribe(port);
    context.after(() => live.response.destroy());
    for (const { response, text } of [left, live]) {
        assert.equal(response.statusCode, 200);
        assert.equal(response.headers["content-type"], "text/event-stream");
        assert.equal(response.headers["cache-control"], "no-store");
        assert.equal(text(), "\n");
    }
    left.response.destroy();
    writeFileSync(join(path, "content/a.md"), "first edit");

    writeFileSync(join(path, "content/a.md"), "changed\n");
    while (!(await read(port, "/a/")).body.includes("changed")) await new Promise(done => setTimeout(done, 40));
    writeFileSync(join(path, "content/a.md"), "{{< none >}}");
    while (live.text().length === 1) await new Promise(done => setTimeout(done, 20));
    while (!said.includes("There is no shortcode named none")) await new Promise(done => setTimeout(done, 40));
    assert.match((await read(port, "/a/")).body.toString(), /changed/);
    assert.equal(live.text(), "\ndata: new\n\n");
    writeFileSync(join(path, "content/a.md"), "restored");
    while (live.text() === "\ndata: new\n\n") await new Promise(done => setTimeout(done, 20));
    assert.equal(live.text(), "\ndata: new\n\ndata: new\n\n");
    assert.match((await read(port, "/a/")).body.toString(), /restored/);
});

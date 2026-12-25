// The site build beside the old output, the request and the paths.
import {
    MakeDirectoryOptions,
    RmOptions,
    existsSync,
    mkdirSync,
    mkdtempSync,
    realpathSync,
    renameSync,
    rmSync
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { argv, env } from "node:process";
import { Date } from "js:globals";
import { Arguments } from "./arguments";
import { copyFile, filesBelow } from "../files/files";
import { Request } from "../site/pages/config";
import { buildSite } from "../site/build";

export function present(path: string): string {
    const full = resolve(path);
    if (!existsSync(full)) throw new Error(`There is no folder ${full}`);
    return full;
}

export function placeOf(path: string): string {
    const full = resolve(path);
    if (existsSync(full)) return realpathSync(full);
    const parent = dirname(full);
    return parent === full ? full : join(placeOf(parent), basename(full));
}

export function inside(path: string, folder: string): boolean {
    const prefix = folder.endsWith(sep()) ? folder : folder + sep();
    return path === folder || path.startsWith(prefix);
}

export function buildTime(): int64 {
    const given = env("SOURCE_DATE_EPOCH");
    if (given === null || given === "") return Date.now() / 1000;
    if (!/^\d{1,12}$/.test(given)) {
        throw new Error("SOURCE_DATE_EPOCH has to be a whole number of seconds");
    }
    const parsed = int64.parse(given);
    if (parsed === null) throw new Error("SOURCE_DATE_EPOCH has to be a whole number of seconds");
    return parsed;
}

export function layoutsFolder(): string {
    return join(dirname(realpathSync(argv()[1])), "..", "..", "layouts");
}

export function requestFrom(given: Arguments, server: boolean): Request {
    const source = present(given.source === "" ? "." : given.source);
    const destination = given.destination === "" ? join(source, "public") : given.destination;
    const target = placeOf(destination);
    const real = realpathSync(source);
    if (inside(real, target)) throw new Error("The destination cannot contain the source");
    const names: string[] = ["content", "layouts", "static", "data", "themes", "config", "docs", "assets"];
    for (let i: uint32 = 0; i < names.count; i += 1) {
        if (inside(target, join(real, names[i]))) throw new Error(`The destination cannot be in ${names[i]}`);
    }
    const environment = given.environment === "" ? (server ? "development" : "production") : given.environment;
    let request = new Request(source, target, layoutsFolder(), buildTime());
    request.base = given.base;
    request.themes = given.themes === "" ? "" : resolve(given.themes);
    request.environment = environment;
    request.server = server;
    request.drafts = given.drafts;
    request.future = given.future;
    return move(request);
}

function copySite(from: string, to: string): void {
    const names = filesBelow(from);
    for (let i: uint32 = 0; i < names.count; i += 1) {
        copyFile(join(from, names[i]), join(to, names[i]));
    }
}

function makeParents(path: string): void {
    let options = new MakeDirectoryOptions();
    options.recursive = true;
    mkdirSync(dirname(path), options);
}

function removeFolder(path: string): void {
    let options = new RmOptions();
    options.force = true;
    options.recursive = true;
    rmSync(path, options);
}

function replaceFolder(target: string, fresh: string, old: string): void {
    const replaced = existsSync(target);
    if (replaced) renameSync(target, old);
    try {
        renameSync(fresh, target);
    } catch (error) {
        if (replaced) renameSync(old, target);
        throw new Error(error.message);
    }
}

function requestFor(request: Request, target: string): Request {
    let next = new Request(request.source, target, request.standard, buildTime());
    next.base = request.base;
    next.themes = request.themes;
    next.environment = request.environment;
    next.server = request.server;
    next.drafts = request.drafts;
    next.future = request.future;
    return move(next);
}

export function buildInto(request: Request, clean: boolean): string {
    const started = Date.now();
    makeParents(request.target);
    const work = mkdtempSync(join(dirname(request.target), ".tsumo-"));
    try {
        const fresh = join(work, "new");
        mkdirSync(fresh);
        if (!clean && existsSync(request.target)) copySite(request.target, fresh);
        const next = requestFor(request, fresh);
        const files = buildSite(next);
        replaceFolder(request.target, fresh, join(work, "old"));
        return `${files} files in ${Date.now() - started} ms`;
    } finally {
        removeFolder(work);
    }
}

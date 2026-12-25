// Files, folders and text on the disk.
import {
    copyFileSync,
    existsSync,
    lstatSync,
    MakeDirectoryOptions,
    mkdirSync,
    readFileSync,
    readdirEntriesSync,
    statSync,
    writeFileSync
} from "node:fs";
import { dirname, join } from "node:path";
import { stderr } from "node:process";
import { sortedPositions } from "../text/order";

function collect(folder: string, prefix: string, files: mut<string[]>): void {
    for (const info of readdirEntriesSync(folder)) {
        const name = info.name;
        const full = join(folder, name);
        const relative = prefix === "" ? name : `${prefix}/${name}`;
        if (info.isDirectory()) {
            collect(full, relative, files);
        } else if (info.isFile()) {
            files.add(relative);
        } else {
            throw new Error(`${full}: only files and folders can be part of a site`);
        }
    }
}

function makeParent(path: string): void {
    let options = new MakeDirectoryOptions();
    options.recursive = true;
    mkdirSync(dirname(path), options);
}

export function filesBelow(path: string): string[] {
    if (!existsSync(path)) return [];
    const info = lstatSync(path);
    if (!info.isDirectory()) throw new Error(`${path}: this has to be a folder`);
    let files: string[] = [];
    collect(path, "", files);
    const positions = sortedPositions(files.count, (first: uint32, second: uint32): boolean => {
        return files[first].compare(files[second]) < 0;
    });
    let result: string[] = [];
    for (const position of positions) result.add(files[position]);
    return move(result);
}

export function isFile(path: string): boolean {
    return existsSync(path) && statSync(path).isFile();
}

export function copyFile(from: string, to: string): void {
    makeParent(to);
    copyFileSync(from, to);
}

export function readText(path: string): string {
    const bytes = readFileSync(path);
    const text = string.fromBytes(bytes);
    if (text === null) throw new Error(`${path}: the file is not valid UTF-8`);
    return text;
}

export function readBytes(path: string): uint8[] {
    return readFileSync(path);
}

export function writeText(path: string, text: string): void {
    makeParent(path);
    writeFileSync(path, text);
}

export function report(message: string): void {
    stderr().write(message + "\n");
}

import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const decoder = new TextDecoder("utf-8", { fatal: true });
export const readText = path => decoder.decode(readFileSync(path));
// Each byte is one code of the text.
export const readBytes = path => readFileSync(path, "latin1");
export function writeText(path, text) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
}
export const report = message => { process.stderr.write(message + "\n"); };

// All files below a folder by their paths in it, in the order of code units.
// A folder that does not exist has none. A link could lead out of the site.
class Folder {
    files = [];
}
function collect(root, path, files) {
    for (const entry of readdirSync(join(root, path), { withFileTypes: true })) {
        const name = path === "" ? entry.name : path + "/" + entry.name;
        if (entry.isDirectory()) collect(root, name, files);
        else if (entry.isFile()) files.push(name);
        else throw new Error(join(root, name) + ": only files and folders can be part of a site");
    }
}
export function openFolder(path) {
    const folder = new Folder();
    if (!existsSync(path)) return folder;
    if (!lstatSync(path).isDirectory()) throw new Error(path + ": this has to be a folder");
    collect(path, "", folder.files);
    folder.files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return folder;
}
export const fileCount = folder => folder.files.length;
export const fileName = (folder, position) => folder.files[position];
export const isFile = path => existsSync(path) && statSync(path).isFile();
export function copyFile(source, target) {
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
}

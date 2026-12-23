// The function `hugo` and what it knows about the program and the current build.
import { storeValue } from "../template/store";
import { Html, Safe, Table, tableOf, type Value } from "../template/value";

// The version of Hugo whose behaviour the templates can expect.
const likeHugo: string = "0.172.4";

// What the function `hugo` knows about the program and the current build.
export function programValue(environment: string, data: Value, server: boolean): Value {
    let table = new Table(false);
    table.set("Version", likeHugo);
    table.set("Generator", new Safe<Html>("<meta name=\"generator\" content=\"Tsumo\">"));
    table.set("Environment", environment);
    table.set("IsProduction", environment === "production");
    table.set("IsDevelopment", environment === "development");
    table.set("IsServer", server);
    table.set("IsExtended", false);
    table.set("IsMultilingual", false);
    table.set("IsMultihost", false);
    table.set("Data", copy(data));
    table.set("Store", storeValue(2));
    return tableOf(move(table));
}

// The pager view of a divided list of pages.
import type { Arguments } from "../values/arguments";
import { itemsOf } from "../values/value";
import type { Subject, Value } from "../values/value";
import type { Part } from "../values/state";

// Where a numbered part of a page stands, below the address of the page.
export function partFolder(number: uint32): string {
    return `page/${number}/`;
}

// One part of a page whose list of pages is divided.
export class Pager implements Subject {
    private readonly part: Part;
    private readonly address: string;       // of the first part

    constructor(part: owned<Part>, address: string) {
        this.part = move(part);
        this.address = address;
    }

    label(): string {
        return `Pager(${this.part.number})`;
    }

    private other(number: uint32): Value {
        if (number === 0 || number > this.part.total()) return null;
        return new Shared<Subject>(new Pager(this.part.with(number), this.address));
    }

    private items(): Value {
        const all = copy(this.part.items);
        let values: Value[] = [];
        const start = (this.part.number - 1) * this.part.size;
        for (let i = start; i < all.value.values.count && i < start + this.part.size; i += 1) {
            values.add(copy(all.value.values[i]));
        }
        return itemsOf(move(values));
    }

    private all(): Value {
        let values: Value[] = [];
        for (let i: uint32 = 1; i <= this.part.total(); i += 1) {
            values.add(this.other(i));
        }
        return itemsOf(move(values));
    }

    member(name: string, input: mut<Arguments>): Value {
        const number = this.part.number;
        const total = this.part.total();
        const size = this.part.items.value.values.count;
        if (name === "Pages") return this.items();
        if (name === "PageNumber") return int64(number);
        if (name === "TotalPages") return int64(total);
        if (name === "PagerSize" || name === "PageSize") return int64(this.part.size);
        if (name === "TotalNumberOfElements") return int64(size);
        if (name === "NumberOfElements") {
            return int64(number < total ? this.part.size : size - (number - 1) * this.part.size);
        }
        if (name === "HasPrev") return number > 1;
        if (name === "HasNext") return number < total;
        if (name === "Prev") return this.other(number - (number === 0 ? uint32(0) : uint32(1)));
        if (name === "Next") return this.other(number + 1);
        if (name === "First") return this.other(1);
        if (name === "Last") return this.other(total);
        if (name === "Pagers") return this.all();
        if (name === "URL") return number === 1 ? this.address : this.address + partFolder(number);
        input.unknown("pager");
    }
}

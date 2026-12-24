// A growing text that can be cut off.
export class Output {
    private parts: string[];

    constructor() {
        this.parts = [];
    }

    put(this: mut<Output>, part: string): void {
        if (part.isEmpty) return;
        this.parts.add(part);
    }

    lastCode(): uint32 | null {
        if (this.parts.count === 0) return null;
        const last = this.parts[this.parts.count - 1];
        const at = last.end.previous();
        if (at === null) return null;
        return at.code;
    }

    finish(): string {
        return this.parts.join("");
    }

    characterCount(): uint32 {
        let total: uint32 = 0;
        for (const part of this.parts) total += part.characterCount;
        return total;
    }

    cut(this: mut<Output>, count: uint32): void {
        const text = this.parts.join("");
        let at = text.start;
        for (let i: uint32 = 0; i < count; i += 1) {
            const next = at.next();
            if (next === null) break;
            at = next;
        }
        this.parts.clear();
        if (text.start < at) this.parts.add(text.slice(text.start, at));
    }
}

// Exact decimal digits of a float64 and rounding to a fixed number of digits.
export class Decimal {
    readonly negative: boolean;
    readonly whole: uint8[];
    readonly fraction: uint8[];

    constructor(negative: boolean, whole: owned<uint8[]>, fraction: owned<uint8[]>) {
        this.negative = negative;
        this.whole = move(whole);
        this.fraction = move(fraction);
    }
}

function digitsOf(value: uint64): uint8[] {
    let reversed: uint8[] = [];
    let left = value;
    while (left > 0) {
        reversed.add(uint8(left % 10));
        left = left / 10;
    }
    let digits: uint8[] = [];
    let i: uint32 = reversed.count;
    while (i > 0) {
        i -= 1;
        digits.add(reversed[i]);
    }
    return move(digits);
}

function doubleDigits(digits: mut<uint8[]>): void {
    let carry: uint32 = 0;
    let i: uint32 = digits.count;
    while (i > 0) {
        i -= 1;
        const total: uint32 = uint32(digits[i]) * 2 + carry;
        digits[i] = uint8(total % 10);
        carry = total / 10;
    }
    if (carry !== 0) {
        digits.add(0);
        i = digits.count - 1;
        while (i > 0) {
            const previous = digits[i - 1];
            digits[i] = previous;
            i -= 1;
        }
        digits[0] = uint8(carry);
    }
}

function halveDigits(whole: mut<uint8[]>, fraction: mut<uint8[]>): void {
    let remainder: uint32 = 0;
    for (let i: uint32 = 0; i < whole.count; i += 1) {
        const current: uint32 = remainder * 10 + uint32(whole[i]);
        whole[i] = uint8(current / 2);
        remainder = current % 2;
    }
    for (let i: uint32 = 0; i < fraction.count; i += 1) {
        const current: uint32 = remainder * 10 + uint32(fraction[i]);
        fraction[i] = uint8(current / 2);
        remainder = current % 2;
    }
    if (remainder !== 0) fraction.add(5);
    while (whole.count > 1 && whole[0] === 0) whole.remove(0);
}

export function decimalOf(value: float64): Decimal | null {
    if (value !== value) return null;
    if (value > 1.7976931348623157e308 || value < -1.7976931348623157e308) return null;
    const negative = value < 0.0;
    let scaled = negative ? -value : value;
    if (scaled === 0.0) {
        const whole: uint8[] = [0];
        const fraction: uint8[] = [];
        return new Decimal(false, move(whole), move(fraction));
    }
    let exponent: int32 = 0;
    while (scaled >= 2.0) {
        scaled = scaled / 2.0;
        exponent += 1;
    }
    while (scaled < 1.0) {
        scaled = scaled * 2.0;
        exponent -= 1;
    }
    const mantissa = uint64(scaled * 4503599627370496.0);
    let whole = digitsOf(mantissa);
    let fraction: uint8[] = [];
    const power: int32 = exponent - 52;
    let count: int32 = power;
    if (count >= 0) {
        while (count > 0) {
            doubleDigits(whole);
            count -= 1;
        }
    } else {
        count = -count;
        while (count > 0) {
            halveDigits(whole, fraction);
            count -= 1;
        }
    }
    return new Decimal(negative, move(whole), move(fraction));
}

function shouldRoundUp(value: Decimal, digits: uint32): boolean {
    if (value.fraction.count <= digits) return false;
    const first = value.fraction[digits];
    if (first > 5) return true;
    if (first < 5) return false;
    let i: uint32 = digits + 1;
    while (i < value.fraction.count) {
        if (value.fraction[i] !== 0) return true;
        i += 1;
    }
    if (digits > 0) return value.fraction[digits - 1] % 2 !== 0;
    return value.whole[value.whole.count - 1] % 2 !== 0;
}

function copyDigits(source: uint8[]): uint8[] {
    let result: uint8[] = [];
    for (let i: uint32 = 0; i < source.count; i += 1) {
        result.add(source[i]);
    }
    return move(result);
}

function increment(digits: mut<uint8[]>): boolean {
    let i: uint32 = digits.count;
    while (i > 0) {
        i -= 1;
        if (digits[i] < 9) {
            digits[i] = digits[i] + 1;
            return false;
        }
        digits[i] = 0;
    }
    return true;
}

function prependOne(digits: mut<uint8[]>): void {
    digits.add(0);
    let i: uint32 = digits.count - 1;
    while (i > 0) {
        const previous = digits[i - 1];
        digits[i] = previous;
        i -= 1;
    }
    digits[0] = 1;
}

function formatDecimal(negative: boolean, whole: uint8[], fraction: uint8[], digits: uint32): string {
    let parts: string[] = [];
    if (negative) parts.add('-');
    for (let i: uint32 = 0; i < whole.count; i += 1) {
        parts.add(`${whole[i]}`);
    }
    if (digits > 0) {
        parts.add('.');
        for (let i: uint32 = 0; i < digits; i += 1) {
            if (i < fraction.count) parts.add(`${fraction[i]}`);
            else parts.add('0');
        }
    }
    return parts.join('');
}

export function rounded(value: Decimal, digits: uint32): string {
    if (!shouldRoundUp(value, digits)) {
        return formatDecimal(value.negative, value.whole, value.fraction, digits);
    }
    let whole = copyDigits(value.whole);
    if (digits === 0) {
        if (increment(whole)) prependOne(whole);
        const empty: uint8[] = [];
        return formatDecimal(value.negative, whole, empty, 0);
    }
    let part: uint8[] = [];
    for (let i: uint32 = 0; i < digits; i += 1) {
        if (i < value.fraction.count) part.add(value.fraction[i]);
        else part.add(0);
    }
    if (increment(part)) {
        if (increment(whole)) prependOne(whole);
    }
    return formatDecimal(value.negative, whole, part, digits);
}

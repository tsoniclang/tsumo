// The math functions that templates can call.
import { Math } from "js:globals";
import { Entry, type Operations } from "../template/operations";
import { type Arguments, asFloat } from "../template/run";
import { joinAll } from "./format";
import type { Value } from "../template/value";

type Number = int64 | float64;
type Whole = (left: int64, right: int64) => int64;
type Real = (left: float64, right: float64) => float64;

// Applies one operator from left to right. Two integers give an integer.
function fold(input: mut<Arguments>, whole: Whole, real: Real): Value {
    let result: Number = input.number(0);
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        const next = input.number(i);
        if (is<int64>(result) && is<int64>(next)) result = whole(result, next);
        else result = real(asFloat(result), asFloat(next));
    }
    return result;
}

function divide(input: mut<Arguments>): Value {
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        if (asFloat(input.number(i)) === 0.0) input.fail("cannot divide by zero");
    }
    return fold(input, (left: int64, right: int64): int64 => left / right,
        (left: float64, right: float64): float64 => left / right);
}

function modulo(input: mut<Arguments>): Value {
    const divisor = input.integer(1);
    if (divisor === 0) input.fail("cannot divide by zero");
    return input.integer(0) % divisor;
}

// The smallest or largest number, also from inside slices, as a float.
function best(input: mut<Arguments>, better: (candidate: float64, current: float64) => boolean): Value {
    let result = asFloat(input.number(0));
    for (let i: uint32 = 1; i < input.size(); i += 1) {
        const next = asFloat(input.number(i));
        if (better(next, result)) result = next;
    }
    return result;
}

function round(value: float64): float64 { return value < 0.0 ? Math.ceil(value - 0.5) : Math.floor(value + 0.5); }

export function addMath(operations: mut<Operations>, many: uint32): void {
    operations.entries.add(new Entry("add math.Add", 2, many, (input: mut<Arguments>): Value => is<string>(input.at(0))
        ? joinAll(input)
        : fold(input, (left: int64, right: int64): int64 => left + right,
            (left: float64, right: float64): float64 => left + right)));
    operations.entries.add(new Entry("sub math.Sub", 2, many, (input: mut<Arguments>): Value => fold(input,
        (left: int64, right: int64): int64 => left - right,
        (left: float64, right: float64): float64 => left - right)));
    operations.entries.add(new Entry("mul math.Mul", 2, many, (input: mut<Arguments>): Value => fold(input,
        (left: int64, right: int64): int64 => left * right,
        (left: float64, right: float64): float64 => left * right)));
    operations.entries.add(new Entry("div math.Div", 2, many, divide));
    operations.entries.add(new Entry("mod math.Mod", 2, 2, modulo));
    operations.entries.add(new Entry("modBool math.ModBool", 2, 2, (input: mut<Arguments>): Value => {
        const rest = modulo(input);
        return is<int64>(rest) && rest === 0;
    }));
    operations.entries.add(new Entry("math.Ceil", 1, 1, (input: mut<Arguments>): Value => Math.ceil(asFloat(input.number(0)))));
    operations.entries.add(new Entry("math.Floor", 1, 1, (input: mut<Arguments>): Value => Math.floor(asFloat(input.number(0)))));
    operations.entries.add(new Entry("math.Round", 1, 1, (input: mut<Arguments>): Value => round(asFloat(input.number(0)))));
    operations.entries.add(new Entry("math.Sqrt", 1, 1, (input: mut<Arguments>): Value => Math.sqrt(asFloat(input.number(0)))));
    operations.entries.add(new Entry("math.Abs", 1, 1, (input: mut<Arguments>): Value => {
        const value = asFloat(input.number(0));
        return value < 0.0 ? -value : value;
    }));
    operations.entries.add(new Entry("pow math.Pow", 2, 2, (input: mut<Arguments>): Value =>
        Math.pow(asFloat(input.number(0)), asFloat(input.number(1)))));
    operations.entries.add(new Entry("math.Max", 1, many, (input: mut<Arguments>): Value =>
        best(input, (candidate: float64, current: float64): boolean => candidate > current)));
    operations.entries.add(new Entry("math.Min", 1, many, (input: mut<Arguments>): Value =>
        best(input, (candidate: float64, current: float64): boolean => candidate < current)));
}

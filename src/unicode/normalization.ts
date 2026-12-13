// Canonical decomposition, canonical ordering and composition as specified in Unicode Standard Annex #15
// and Chapter 3 (3.11 normalization, 3.12 Hangul syllables), using UCD 18.0.0 data.
import { compositionKey, loadNormalizationData, type NormalizationData } from './ucd-reader.js';

const S_BASE = 0xac00;
const L_BASE = 0x1100;
const V_BASE = 0x1161;
const T_BASE = 0x11a7;
const L_COUNT = 19;
const V_COUNT = 21;
const T_COUNT = 28;
const N_COUNT = V_COUNT * T_COUNT;
const S_COUNT = L_COUNT * N_COUNT;

let data: NormalizationData | undefined;

function tables(): NormalizationData {
  data ??= loadNormalizationData();
  return data;
}

function codePoints(input: string): number[] {
  const result: number[] = [];
  for (let index = 0; index < input.length;) {
    const value = input.codePointAt(index) ?? 0;
    result.push(value);
    index += value > 0xffff ? 2 : 1;
  }
  return result;
}

function fromCodePoints(values: readonly number[]): string {
  let result = '';
  for (const value of values) {
    result += String.fromCodePoint(value);
  }
  return result;
}

function decomposeHangul(syllable: number, output: number[]): void {
  const index = syllable - S_BASE;
  output.push(L_BASE + Math.floor(index / N_COUNT));
  output.push(V_BASE + Math.floor((index % N_COUNT) / T_COUNT));
  const trailing = index % T_COUNT;
  if (trailing !== 0) {
    output.push(T_BASE + trailing);
  }
}

function composeHangul(first: number, second: number): number | undefined {
  const leading = first - L_BASE;
  const vowel = second - V_BASE;
  if (leading >= 0 && leading < L_COUNT && vowel >= 0 && vowel < V_COUNT) {
    return S_BASE + (leading * V_COUNT + vowel) * T_COUNT;
  }
  const syllable = first - S_BASE;
  const trailing = second - T_BASE;
  if (
    syllable >= 0 &&
    syllable < S_COUNT &&
    syllable % T_COUNT === 0 &&
    trailing > 0 &&
    trailing < T_COUNT
  ) {
    return first + trailing;
  }
  return undefined;
}

function combiningClass(value: number, classes: Map<number, number>): number {
  return classes.get(value) ?? 0;
}

function reorder(values: number[], classes: Map<number, number>): void {
  for (let index = 1; index < values.length; index++) {
    const value = values[index] ?? 0;
    const ccc = combiningClass(value, classes);
    if (ccc === 0) {
      continue;
    }
    let position = index;
    while (position > 0) {
      const previous = values[position - 1] ?? 0;
      const previousClass = combiningClass(previous, classes);
      if (previousClass <= ccc) {
        break;
      }
      values[position] = previous;
      position -= 1;
    }
    values[position] = value;
  }
}

function decompose(input: string): number[] {
  const { decompositions, combiningClasses } = tables();
  const result: number[] = [];
  for (const value of codePoints(input)) {
    if (value >= S_BASE && value < S_BASE + S_COUNT) {
      decomposeHangul(value, result);
    } else {
      result.push(...(decompositions.get(value) ?? [value]));
    }
  }
  reorder(result, combiningClasses);
  return result;
}

function compose(values: readonly number[]): number[] {
  const { compositions, combiningClasses } = tables();
  const result: number[] = [];
  let starter = -1;
  let lastClass = 0;
  for (const value of values) {
    const ccc = combiningClass(value, combiningClasses);
    const starterValue = result[starter];
    if (starterValue !== undefined) {
      const adjacent = starter === result.length - 1;
      if (adjacent || lastClass < ccc) {
        const composite =
          composeHangul(starterValue, value) ??
          compositions.get(compositionKey(starterValue, value));
        if (composite !== undefined) {
          result[starter] = composite;
          continue;
        }
      }
    }
    if (ccc === 0) {
      starter = result.length;
    }
    result.push(value);
    lastClass = ccc;
  }
  return result;
}

export function toNFD(input: string): string {
  return fromCodePoints(decompose(input));
}

export function toNFC(input: string): string {
  return fromCodePoints(compose(decompose(input)));
}

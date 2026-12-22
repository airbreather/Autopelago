import type BitArray from '@bitarray/typedarray';
import type { Weighted } from './weighted-sampler';

export function arraysEqual<T extends readonly unknown[]>(a: T, b: T) {
  if (a === b) {
    return true;
  }

  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export function weightedArraysEqual<T>(a: readonly Weighted<T>[], b: readonly Weighted<T>[]) {
  if (a === b) {
    return true;
  }

  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i].item !== b[i].item || a[i].weight !== b[i].weight) {
      return false;
    }
  }
  return true;
}

export function bitArraysEqual(a: Readonly<BitArray>, b: Readonly<BitArray>) {
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

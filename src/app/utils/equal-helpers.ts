import type BitArray from '@bitarray/typedarray';
import type { List, Set as ImmutableSet } from 'immutable';
import type { Weighted } from './weighted-sampler';

export function arraysEqual<T extends readonly unknown[]>(a: T | null | undefined, b: T | null | undefined) {
  if (a === b) {
    return true;
  }

  if (!a || !b) {
    return false;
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

export function listsEqual<T>(a: List<T> | null | undefined, b: List<T> | null | undefined) {
  if (a === b) {
    return true;
  }

  if (!a || !b) {
    return false;
  }

  if (a.size !== b.size) {
    return false;
  }
  for (let i = 0; i < a.size; i++) {
    if (a.get(i) !== b.get(i)) {
      return false;
    }
  }
  return true;
}

export function weightedArraysEqual<T>(a: readonly Weighted<T>[] | null, b: readonly Weighted<T>[] | null) {
  if (a === b) {
    return true;
  }

  if (!a || !b) {
    return false;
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

export function setsEqual<T extends ReadonlySet<unknown>>(a: T | null | undefined, b: T | null | undefined) {
  if (a === b) {
    return true;
  }

  if (!a || !b) {
    return false;
  }

  if (a.size !== b.size) {
    return false;
  }
  for (const aVal of a) {
    if (!b.has(aVal)) {
      return false;
    }
  }
  return true;
}

export function immutableSetsEqual<T extends ImmutableSet<unknown>>(a: T | null | undefined, b: T | null | undefined) {
  if (a === b) {
    return true;
  }

  if (!a || !b) {
    return false;
  }

  if (a.size !== b.size) {
    return false;
  }
  for (const aVal of a) {
    if (!b.has(aVal)) {
      return false;
    }
  }
  return true;
}

export function lastMatchingIndex<T>(values: readonly T[], matches: (value: T) => boolean): number {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (matches(values[index])) return index;
  }
  return -1;
}

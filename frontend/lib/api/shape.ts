/**
 * Checks an answer from the server against the shape a page was built for.
 *
 * Our own response types are only a promise. When an answer is missing a part,
 * a page that trusts the type draws an empty box, or a 0. Here it fails
 * instead, so the page says "did not load". A null passes through as null.
 */
export type Shape<T> = (value: unknown, at: string) => T;
export type Of<S> = S extends Shape<infer T> ? T : never;

/** Names the part that was wrong, never its value. */
export class UnexpectedAnswer extends Error {
  constructor(at: string, wanted: string) {
    super(`Unexpected answer: ${at} is not ${wanted}`);
    this.name = 'UnexpectedAnswer';
  }
}

export const text: Shape<string> = (value, at) => {
  if (typeof value !== 'string') throw new UnexpectedAnswer(at, 'text');
  return value;
};

export const number: Shape<number> = (value, at) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new UnexpectedAnswer(at, 'a number');
  return value;
};

export const yesNo: Shape<boolean> = (value, at) => {
  if (typeof value !== 'boolean') throw new UnexpectedAnswer(at, 'true or false');
  return value;
};

export const oneOf = <const T extends string>(...allowed: readonly T[]): Shape<T> => (value, at) => {
  if (!(allowed as readonly unknown[]).includes(value)) throw new UnexpectedAnswer(at, `one of ${allowed.join(', ')}`);
  return value as T;
};

export const orNull = <T>(shape: Shape<T>): Shape<T | null> => (value, at) => value === null ? null : shape(value, at);

/** Only for a field the server leaves out for some answers. A field that is always sent must not use this. */
export const maybe = <T>(shape: Shape<T>): Shape<T | undefined> => (value, at) => value === undefined ? undefined : shape(value, at);

export const listOf = <T>(shape: Shape<T>): Shape<T[]> => (value, at) => {
  if (!Array.isArray(value)) throw new UnexpectedAnswer(at, 'a list');
  value.forEach((item, i) => shape(item, `${at}[${i}]`));
  return value as T[];
};

/** Fields that are not named here are kept and not checked, so the server can add one. */
export const object = <F extends Record<string, Shape<unknown>>>(fields: F): Shape<{ [K in keyof F]: Of<F[K]> }> => (value, at) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new UnexpectedAnswer(at, 'an object');
  for (const [name, shape] of Object.entries(fields)) shape((value as Record<string, unknown>)[name], `${at}.${name}`);
  return value as { [K in keyof F]: Of<F[K]> };
};

/** A figure that is null must say why. Without a reason, "no figure" can't be told from a fault. */
export function needsReason(what: string, figure: unknown, reason: string | null) {
  if (figure === null && !reason) throw new UnexpectedAnswer(what, 'a figure or a reason');
}

/** One meaning for each color. Pages choose a tone by what it means, never a color. */
export const TONES = {
  /** Money that is fine */
  green: { fill: 'var(--kit-green)', on: 'var(--kit-on-dark)' },
  /** The second and later parts of the same money */
  greenMid: { fill: 'var(--kit-green-mid)', on: 'var(--kit-on-dark)' },
  greenPale: { fill: 'var(--kit-green-pale)', on: 'var(--kit-on-light)' },
  greenPaler: { fill: 'var(--kit-green-paler)', on: 'var(--kit-on-light)' },
  /** A warning, or just below the mark */
  amber: { fill: 'var(--kit-amber)', on: 'var(--kit-on-light)' },
  /** Serious, or far off the mark */
  red: { fill: 'var(--kit-red)', on: 'var(--kit-on-dark)' },
  /** Owed at home */
  teal: { fill: 'var(--kit-teal)', on: 'var(--kit-on-dark)' },
  /** Owed abroad */
  gold: { fill: 'var(--kit-gold)', on: 'var(--kit-on-light)' },
  /** A note, or no figure */
  grey: { fill: 'var(--kit-grey)', on: 'rgb(var(--c-neutral-text))' },
  /** The part that was not spent, or is left */
  left: { fill: 'var(--kit-left)', on: 'rgb(var(--c-neutral-text))' },
} as const;

export type Tone = keyof typeof TONES;
/** The order for the parts of one sum when none of them is wrong. */
export const PART_TONES = ['green', 'greenMid', 'greenPale', 'greenPaler'] as const satisfies readonly Tone[];

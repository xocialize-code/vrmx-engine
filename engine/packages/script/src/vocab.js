// What a script's tags and parentheticals may ask of a performance. Gestures are VRMXA animation slots (§8.2) the
// sample's characters fill; expressions are the states of VRMX-A §6.4, and VRM's other presets, which older scripts name.
// Casting (W6) narrows both to what a persona allows.
import { STATE_WORDS } from './state-words.js';

export const GESTURES = ['greet', 'nod', 'shrug', 'point', 'laugh', 'cheer', 'sip', 'use', 'sit', 'stand'];
export const EXPRESSIONS = ['happy', 'angry', 'sad', 'confused', 'love', 'scared', 'relaxed', 'surprised', 'neutral'];

/** Tags with an argument: look (a character, a mark or "camera"), at (a mark), hold (seconds). */
export const KEYED_TAGS = ['look', 'at', 'hold'];

/** A table with no prototype: a word such as "constructor" or "valueOf" looks up nothing. */
const words = (o) => Object.assign(Object.create(null), o);

/**
 * Words in a parenthetical → what they do. Matched as whole words, lower case. The tables have no prototype, so any
 * word can be looked up safely.
 */
export const PAREN_WORDS = {
  expression: words({
    smiling: 'happy', smiles: 'happy', smile: 'happy', grinning: 'happy', grins: 'happy', happily: 'happy', cheerful: 'happy',
    cheerfully: 'happy', brightly: 'happy', beaming: 'happy', laughs: 'happy', laughing: 'happy',
    sad: 'sad', sadly: 'sad', sighs: 'sad', sighing: 'sad', tearful: 'sad',
    angry: 'angry', angrily: 'angry', annoyed: 'angry', frowning: 'angry', frowns: 'angry',
    surprised: 'surprised', startled: 'surprised', gasps: 'surprised', shocked: 'surprised',
    relaxed: 'relaxed', calm: 'relaxed', calmly: 'relaxed', warmly: 'relaxed', softly: 'relaxed', gently: 'relaxed',
  }),
  gesture: words({
    nods: 'nod', nodding: 'nod', nod: 'nod', shrugs: 'shrug', shrugging: 'shrug', shrug: 'shrug', waves: 'greet',
    waving: 'greet', wave: 'greet', points: 'point', pointing: 'point', laughs: 'laugh', laughing: 'laugh', laugh: 'laugh',
    cheers: 'cheer', sips: 'sip', sipping: 'sip',
  }),
  /** Seconds of silence. */
  pause: words({ beat: 0.5, pause: 1 }),
};

/** Words of the alias table that mean something else inside a longer phrase ("puts the cup down"): read only alone. */
const ALONE = new Set(['down', 'cross', 'fear', 'surprise']);

/**
 * The faces a parenthetical asks for. The words above keep what they have always meant, so a script builds the film it
 * built; any other word of the shared alias table (VRMX-A §6.4) is its state at its intensity: each part between commas
 * as a whole ("in love"), else word by word. A word for `default` is no face.
 * @param {string} text @returns {{ name: string, weight?: number }[]} the expression and its weight (none: a tag's)
 */
export function feelingsIn(text) {
  const out = new Map();
  const add = (w) => {
    const own = PAREN_WORDS.expression[w], x = STATE_WORDS[w];
    if (own) out.set(own, undefined); else if (x && x[0] !== 'default' && !out.has(x[0])) out.set(x[0], x[1]);
  };
  for (const part of text.toLowerCase().split(/[,;]|\band\b/)) {
    const p = part.trim().replace(/\s+/g, ' ');
    if (STATE_WORDS[p]) add(p); else for (const w of p.split(/[^a-z'-]+/)) if (!ALONE.has(w)) add(w);
  }
  return [...out].map(([name, weight]) => ({ name, ...(weight === undefined ? {} : { weight }) }));
}

/** Timing defaults, in seconds unless named frames. */
export const TIMING = {
  /** An establishing shot for a scene heading (0: a heading isn't a shot). */
  establish: 2,
  /** Reading time per word of action, and its bounds. */
  actionPerWord: 0.3, actionMin: 1.5, actionMax: 8,
  /** Speech: a lead and a time per word (M3's estimate before a line is baked), and its bounds. */
  speechLead: 0.4, speechPerWord: 0.32, speechMin: 1, speechMax: 12,
  /** Silence after each line, and after the last beat. */
  gap: 0.25, tail: 1,
  /** A gesture's length; an expression's rise and fall (frames). */
  gesture: 1.5, rise: 8, fall: 16,
  /** An expression's weight, from a tag (a parenthetical's word has its own). */
  weight: 0.7,
  /** A dissolve's blend (frames). */
  dissolve: 12,
};

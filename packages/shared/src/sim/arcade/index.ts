/**
 * Arcade match engine (ADR-034) — real-time, top-down, deterministic.
 * Shared by the browser (play + render) and the server (authoritative replay).
 */
export * from './types.js';
export * from './constants.js';
export { deriveArcadeAttrs } from './attributes.js';
export { FORMATIONS } from './formations.js';
export { createArcadeMatch, stepArcade } from './engine.js';
export { matchMinute, dirOf, attackGoalX, ownGoalX, GOAL_Y, POST_LO, POST_HI } from './core.js';
export { encodeInputLog, decodeInputLog, runArcade, resultOf, arcadeToMatchEvents, maxMatchTicks } from './replay.js';
export { createHighlightState, findGoalHighlight, HIGHLIGHT_MAX_TICKS, type HighlightContext } from './highlight.js';
export { hashSeed } from './math.js';

/**
 * The marker that tells a pre-test answer from a practice answer in the on-device adaptive record
 * (src/scripts/adaptivestore.ts). A pre-test answer is saved like any other answered question, with the practice
 * activity's name behind this prefix as its `activity` ("pretest-quiz"), so no new storage key and no new field exist.
 * Mastery, the course guide and "next for you" read answers by exact activity name, so they never count a pre-test answer.
 * Kept in its own file so both src/math/adaptive.ts and src/math/pretest.ts can use it without importing each other.
 */
export const PRETEST_PREFIX = 'pretest-';

export const pretestActivity = (activity: string): string => `${PRETEST_PREFIX}${activity}`;

export const isPretestActivity = (activity: string | undefined): boolean => typeof activity === 'string' && activity.startsWith(PRETEST_PREFIX);

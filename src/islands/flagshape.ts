/** The small, shared shape rules for a flag's page address and device details. Kept apart so checkReport stays light. */

/** Longest address we keep (the database allows the same). */
export const FLAG_PAGE_URL_MAX = 400;

/** http(s) origin, a path made of the same characters flags.page allows, and an optional plain anchor. No "?" at all. */
export const FLAG_PAGE_URL_PATTERN =
  /^https?:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?\/[A-Za-z0-9._~/%:@!$&'()*+,;=-]*(?:#[A-Za-z0-9][A-Za-z0-9_.:-]{0,79})?$/;

/** The device-detail keys, in the order they are sent and listed. */
export const FLAG_CONTEXT_KEYS = [
  'app', 'sent_at', 'browser', 'os', 'device', 'viewport', 'screen', 'dpr', 'theme',
  'reduced_motion', 'root_font_px', 'language', 'online', 'signed_in',
] as const;

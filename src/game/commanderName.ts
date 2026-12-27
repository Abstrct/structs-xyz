/* Signup only. The guild web app checks 3–20 Unicode letters/digits/_/- in JS,
 * but its PHP RegexPattern::USERNAME omits the UTF-8 flag. Use the common
 * alphabet until both ends accept Unicode. Never rewrite existing accounts. */
export const NAME_RULE = 'Use 3–20 letters (A–Z), numbers, underscores or hyphens.';
export function validCommanderName(name: string) {
  return /^[A-Za-z0-9_-]{3,20}$/.test(name);
}

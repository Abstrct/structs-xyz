export const MAX_TURN_CODE = 15990;

/** Local replay data stays in a fragment. Never navigate to untrusted chat text.
 * Only the same site's recognised game paths are returned. The destination
 * validates the replay or loads the recorded attack before allowing play. */
export function turnPath(code: string) {
  return code.startsWith('T') ? '/turn#play=' + code : '/turn/' + code;
}

export function challengePath(url: string, site: string) {
  if (!url.startsWith(site) || url.length > site.length + 'turn#play='.length + MAX_TURN_CODE) return '';
  const path = url.slice(site.length);
  return /^(?:turn\/(?:intercept|riptide|crossfire)|turn#play=T(?:[1-9]\d?|1[01]\d|120)\.R[\w-]+|combat\/[\da-fA-F]{64}\/call\/\d{1,5})$/.test(path)
    ? '/' + path : '';
}

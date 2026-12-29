/** Share the isolated screen and controller setup. Preserve the normal
 * online tests unless the studio runner explicitly requests local mode. */
import { openBrowser } from './cdp.mjs';
import { offline } from './landfall.mjs';

export async function screenBrowser(view, siteBase, init = '') {
  if (process.env.STUDIO_OFFLINE !== '1') return openBrowser(view, { siteBase, init });
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/?$/.test(siteBase))
    throw Error('Offline checks need a loopback preview.');
  const b = await openBrowser(view, {
    siteBase, init: '(' + offline + ')();\n' + init,
    flags: ['--mute-audio', '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*', 'ws://*'] });
    return b;
  } catch (e) {
    await b.close();
    throw e;
  }
}

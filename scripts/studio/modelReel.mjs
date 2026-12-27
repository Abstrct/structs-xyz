/* Silent reel of the actual inspection camera at a fixed time step.
 * STUDIO_DIST=dist node scripts/studio/modelReel.mjs [--proof]  (ffmpeg on PATH)
 * --proof saves the first, middle and last exposures for a framing check. */
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './landfall.mjs';

const proof = process.argv.includes('--proof');
const folder = 'studio/reports/models';
mkdirSync(folder, { recursive: true });
const shots = [
  // Type, opening/closing yaw, opening/closing pitch, magnification.
  [1, -.24, -1.13, .53, .26, 1.58],
  [8, -.82, .18, .32, .59, 1.17],
  [11, -.87, -.05, .19, .52, 1.66],
  [14, -.65, .35, .49, .13, 1.10],
  [17, -.72, .17, .55, .18, 1.43],
  [10, .22, -.69, .27, .51, 1.20],
  [22, -.81, .23, .36, .12, 1.11],
  [1, 2.42, 1.4, .37, .10, 1.56],
];
const rate = 30, frames = 75;
const site = await serveSite();
let browser, video, done;
try {
  browser = await openBrowser({ w: 1920, h: 1080, dpr: 1 }, { siteBase: site.base, reducedMotion: false,
    flags: ['--mute-audio', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    init: '(' + offline + ')();localStorage.setItem("structs.welcome.v1","1");localStorage.setItem("structs.muted","1");' });
  await browser.send('Network.setBlockedURLs', { urls: ['https://*','wss://*','ws://*'] });
  await browser.send('Page.navigate', { url: site.base + '/codex/1' });
  const read = code => browser.evaluate(`(async () => {
    const api = window.__structs, cx = api?.screens().codex;
    ${code}
  })()`);
  for (let i = 0; i < 300; ++i) {
    if (await read('return cx?.mesh && !document.querySelector("#boot") && cx.u.uShow.value > 1.35')) break;
    if (i === 299) throw Error('Codex did not load');
    await sleep(100);
  }
  await read(`
    document.querySelector('[data-k="cx:inspect"]').click();
    await document.fonts.ready;
    api.engine.renderer.setAnimationLoop(null);
    const out = document.createElement('canvas');
    out.width = 1920; out.height = 1080;
    const ctx = out.getContext('2d', {alpha:false});
    window.expose = (shot, time, [id, y0, y1, p0, p1, zoom]) => {
      const t = time * .62 + .38 * time * time * (3 - 2 * time);
      cx.spin = cx.rest = cx.targetRot = y0 + (y1-y0)*t;
      cx.tip.rotation.x = cx.tilt = p0 + (p1-p0)*t;
      cx.zoom = zoom;
      cx.frameInspection();
      api.engine.advance(1/${rate},${rate});
      ctx.drawImage(api.engine.canvas, 0, 0, out.width, out.height);
      ctx.fillStyle = '#7ef9e5';
      ctx.font = '900 20px "DC Text"';
      ctx.letterSpacing = '3px';
      ctx.fillText('STRUCTS   /   XYZ      +      ' + String(id).padStart(2, '0'), 76, 78);
      ctx.font = '900 54px "DC Display"';
      ctx.fillStyle = '#f1faff';
      ctx.letterSpacing = '1px';
      ctx.fillText(document.querySelector('.cx-ident').textContent.toUpperCase(), 73, 145);
      for (let j=0; j<${shots.length}; ++j) {
        ctx.fillStyle = j === shot ? '#7ef9e5' : '#6387ab';
        ctx.fillRect(76+j*42, 1004, 30, 5);
      }
      return out.toDataURL('image/jpeg',.97).split(',')[1];
    };
  `);
  if (!proof) {
    video = spawn('ffmpeg', ['-y','-loglevel','error','-f','image2pipe','-framerate', String(rate),
      '-vcodec','mjpeg','-i','pipe:0','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','16',
      '-preset','medium','-movflags','+faststart',folder + '/structs.mp4'], { stdio:['pipe','ignore','inherit'] });
    done = once(video, 'close');
  }
  for (const [index, shot] of shots.entries()) {
    await read(`await cx.show(${shot[0]},false);`);
    const samples = proof ? [0, (frames-1)/2, frames-1] : Array.from({length:frames}, (_,i) => i);
    for (const frame of samples) {
      const jpg = await read(`return window.expose(${index}, ${frame/(frames-1)}, ${JSON.stringify(shot)})`);
      if (browser.problems.length) throw Error(browser.problems.join('\n'));
      const buf = Buffer.from(jpg, 'base64');
      if (proof) writeFileSync(`${folder}/film-${index}-${frame}.jpg`, buf);
      else if (!video.stdin.write(buf)) await once(video.stdin, 'drain');
    }
    console.log('Shot', index+1, 'of', shots.length);
  }
  if (video) {
    video.stdin.end();
    if ((await done)[0] !== 0) throw Error('Video encoding failed');
  }
} finally {
  if (video && video.exitCode == null) video.kill();
  await browser?.close();
  await site.close();
}

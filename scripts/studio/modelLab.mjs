/* A contact sheet of the actual meshes under the game's portrait lighting.
 * node scripts/studio/modelLab.mjs label 1,2,3 360 0.6 0.45
 * Label, comma-separated ids, cell size, yaw and elevation (radians).
 * A local in-memory build. No game login, external assets or network. */
import { build } from 'vite';
import { createServer } from 'node:http';
import { writeFileSync, mkdirSync } from 'node:fs';
import { openBrowser, sleep } from './cdp.mjs';
import assert from 'node:assert/strict';

const [label='all', picks='', size='320', yaw='0.62', up='0.45'] = process.argv.slice(2);
const ids = picks ? picks.split(',').map(Number) : Array.from({length:22}, (_,i)=>i+1);
const tile = Number(size);
const cols = Math.min(ids.length, Number(process.env.STUDIO_COLUMNS) || (ids.length>12?5:3));
const dir = 'studio/reports/models';
assert.match(label, /^[a-zA-Z0-9_-]+$/);
mkdirSync(dir,{recursive:true});
const entry = 'scripts/studio/modelLabView.mjs';
const bundle = await build({ configFile:false, logLevel:'error',
  build:{write:false, rollupOptions:{input:entry}} });
const js = bundle.output.find(c=>c.isEntry).code;
const server = createServer((req,res)=>{
  if(req.url==='/bundle.js') {res.setHeader('Content-Type','text/javascript');res.end(js);}
  else res.end('<!doctype html><meta charset=utf-8><link rel=icon href="data:,"><script type=module src="/bundle.js"></script>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base = 'http://127.0.0.1:'+server.address().port;
try {
  const browser = await openBrowser({w:800,h:600},{siteBase:base});
  try {
    await browser.send('Page.navigate',{url:base});
    for (let i=0;i<120 && !await browser.evaluate("typeof window.sheet==='function'").catch(()=>false);i++) await sleep(75);
    assert.deepEqual(browser.problems,[]);
    const config = {ids,tile,cols,yaw:Number(yaw),up:Number(up), faction:process.env.STUDIO_SIDE||'player',
      poster:!!process.env.STUDIO_POSTER && !picks && cols===5};
    const data = await browser.evaluate('window.sheet('+JSON.stringify(config)+')',90000);
    assert.deepEqual(browser.problems,[]);
    const path = dir+'/'+label+'.png';
    writeFileSync(path,Buffer.from(data.split(',')[1],'base64'));
    console.log(path);
  } finally { await browser.close(); }
} finally { server.close(); }

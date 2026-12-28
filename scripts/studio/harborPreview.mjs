/* A local, read-only way to watch a raid without waiting for live traffic.
 * Use the built game and the studio fixtures. No changes to the served dist. */
import {readFileSync} from 'node:fs';
import {preview} from 'vite';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installBattle} from './harborFixture.mjs';

const check=process.argv.includes('--check');
// A rebuild changes the asset hashes while the local viewer is still open.
const html=()=>readFileSync('dist/index.html','utf8')
  .replace(/<link rel="preconnect"[^>]+>/g,'')
  .replace('<head>','<head><script src="/watch.js"></script><link rel="stylesheet" href="/watch.css">');
const watch=readFileSync(new URL('harborPreview.js',import.meta.url),'utf8');
const style=readFileSync(new URL('harborPreview.css',import.meta.url),'utf8');
const script='('+offline+')();\nfunction loadColony(){\n('+setup+')('+JSON.stringify(types)+',true);\n'+
  [installTactics,installLife,installBattle].map(fn=>'('+fn+')();').join('\n')+'\n}\n'+watch;

const server=await preview({
  configFile:false,logLevel:'silent',preview:{host:'127.0.0.1',port:check?0:5197,strictPort:true,cors:false},
  plugins:[{name:'harbor-watch',configurePreviewServer(vite){
    vite.middlewares.use((req,res,next)=>{
      res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'none'; form-action 'none'; frame-ancestors 'none'");
      res.setHeader('Cache-Control','no-store');
      if (req.method!=='GET' && req.method!=='HEAD') {res.statusCode=405; res.end();return;}
      const path=req.url.split('?')[0];
      const send=(mime,body)=>{res.setHeader('Content-Type',mime+'; charset=utf-8');res.end(body);};
      if (path==='/watch.js') return send('text/javascript',script);
      if (path==='/watch.css') return send('text/css',style);
      if (path==='/' || req.headers.accept?.includes('text/html')) return send('text/html',html());
      next();
    });
  }}],
});
const base=server.resolvedUrls.local[0];
if (check) {
  try {await (await import('./harborPreviewCheck.mjs')).checkPreview(base);}
  finally {await server.close();}
} else console.log('Helion · Offline harbor replay · '+base);

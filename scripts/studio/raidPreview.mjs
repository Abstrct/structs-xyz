/* Serve a private practice orbit over the built game. All changes to the
 * document and queue are confined to this loopback origin and this tab. */
import {readFileSync} from 'node:fs';
import {preview} from 'vite';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installRaid} from './raidFixture.mjs';
import {installShift} from './shiftFixture.mjs';
import {installGuardTrial} from './guardFixture.mjs';

const shift=process.argv.includes('--shift');
const frontier=process.argv.includes('--frontier');
if (shift && frontier) throw Error('Choose one practice scene.');
const port=frontier?5217:shift?5199:5198;

const html=()=>readFileSync('dist/index.html','utf8')
  .replace(/<link rel="(?:preconnect|manifest)"[^>]+>/g,'')
  .replace('<head>','<head><script src="/practice.js"></script><link rel="stylesheet" href="/practice.css">');
const style=readFileSync(new URL(shift?'shiftPreview.css':'raidPreview.css',import.meta.url),'utf8')+
  (frontier?readFileSync(new URL('frontierPreview.css',import.meta.url),'utf8'):'');
const script=(frontier?"document.documentElement.dataset.frontier='yes';\n":'')+'('+offline+')();\nfunction loadPractice(){\nconst types='+JSON.stringify(types)+';\n'+
  '('+setup+')(types);\n('+installTactics+')();\n('+installLife+')();\n('+(shift?installShift:installRaid)+')(types);\n'+
  (shift?'('+installGuardTrial+')(types);\n':'')+'}\n'+
  readFileSync(new URL(shift?'shiftPreview.js':'raidPreview.js',import.meta.url),'utf8');

const server=await preview({
  configFile:false,logLevel:'silent',preview:{host:'127.0.0.1',port,strictPort:true,cors:false},
  plugins:[{name:'offline-raid',configurePreviewServer(vite) {
    vite.middlewares.use((req,res,next)=>{
      res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
      res.setHeader('Cache-Control','no-store');
      if (req.method!=='GET' && req.method!=='HEAD') {res.statusCode=405;res.end();return;}
      const path=req.url.split('?')[0];
      const send=(mime,body)=>{res.setHeader('Content-Type',mime+'; charset=utf-8');res.end(body);};
      if (path==='/practice.js') return send('text/javascript',script);
      if (path==='/practice.css') return send('text/css',style);
      if (path==='/' || req.headers.accept?.includes('text/html')) return send('text/html',html());
      next();
    });
  }}],
});
console.log('Helion · Offline '+(frontier?'two fronts':shift?'shift':'raid')+' practice · '+server.resolvedUrls.local[0]);

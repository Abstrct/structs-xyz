import {practiceSite} from './practiceSite.mjs';

const shift=process.argv.includes('--shift');
const frontier=process.argv.includes('--frontier');
if (shift && frontier) throw Error('Choose one practice scene.');
const port=frontier?5217:shift?5199:5198;

const server=await practiceSite({port,shift,frontier});
console.log('Helion · Offline '+(frontier?'two fronts':shift?'shift':'raid')+' practice · '+server.resolvedUrls.local[0]);

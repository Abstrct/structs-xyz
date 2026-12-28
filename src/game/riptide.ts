/** A disposable rehearsal. No live actor, saved order or campaign inventory
 * crosses this boundary. Every preview starts from the same Riptide opening. */
import { AMBITS, AMBIT_NAME, COMMAND_SHIP_ID, typeOf, type Ambit } from '../data/catalogue';
import { formatPower } from '../core/util';
import { Chain } from '../sim/chain';
import { chainSetup, unitId, CPU, YOU, type Unit } from '../sim/fleets';
import { openTurn } from '../sim/turning';
import { beginHelion, type HelionBeat, type HelionChoice, type HelionState } from './helion';

const ship = typeOf(COMMAND_SHIP_ID);
const opening = openTurn('riptide')!.replay;
const sub:Unit = { id:unitId('computer',13,'water',0), side:'computer', type:13, ambit:'water', slot:0, protects:null };

/** The tank is already assigned in this variant. One opposing weapon fires,
 * even when both have range. Measure cover before the impact destroys a hull. */
export function riptide(layer:Ambit, twin=false) {
  const [flag, tank, rival, sam] = opening.units;
  const units = [flag,{...tank, protects:flag.id},rival,sam];
  if (twin) units.push(sub);
  const {setup,idMap} = chainSetup(units,opening.seed,{player:9,computer:9});
  const chain = new Chain(setup);
  const id = idMap[flag.id];
  if (layer!==flag.ambit) {
    chain.submit(YOU.id,{'@type':'/structs.structs.MsgStructMove',structId:id,locationType:'fleet',slot:0,ambit:layer});
    chain.produceBlock();
  }
  const hull=chain.structs[id], guard=chain.structs[idMap[tank.id]];
  const cover=guard.protectedStructId===id && guard.ambit===hull.ambit && chain.isOnline(guard) && chain.canDefend(guard);
  const locks=(twin?[sam,sub]:[sam]).filter(gun=>!chain.canAttack(chain.structs[idMap[gun.id]],hull,'primaryWeapon'));
  if (locks.length) {
    chain.submit(CPU.id,{'@type':'/structs.structs.MsgStructAttack',operatingStructId:idMap[locks[0].id],
      targetStructId:[id],weaponSystem:'primaryWeapon'});
    chain.produceBlock();
  }
  return {layer:hull.ambit,cover,locks:locks.map(gun=>gun.type),hp:chain.structs[id].health};
}

type Step='choose'|'preview'|'result'|'pad'|'plan'|'blueprint'|'finish';
const action=(id:string,label:string,hint:string):HelionChoice=>({id,label,hint});
const retry=action('retry','Try again','Back to Air');
const change=action('change','Change layer','Check another route');
const another=action('twin','Add Leviathan','Face two weapons');
const pad=action('pad','Flagship · Build','Select the command position');

export class Rehearsal {
  readonly state:HelionState;
  readonly beat:HelionBeat;
  readonly view:'riptide'|'berth';
  constructor(readonly step:Step='choose',readonly layer:Ambit='air',readonly twin=false) {
    const result=riptide(layer,twin);
    const fight=['choose','preview','result'].includes(step);
    const lost=!result.hp;
    const where=AMBIT_NAME[layer];
    const lock=result.locks.map(id=>id===10?'SAM':'Leviathan').join(' + ');
    const event = !fight ? 'Practice only · Mira’s ships and ore stay here.' :
      twin ? 'SAM hits Air and Space. Leviathan hits Space and Water.' : 'The SAM on Land can hit Air and Space.';
    this.view = fight?'riptide':'berth';
    this.state = {...beginHelion(),layer:(fight?where:'Space') as HelionState['layer'],visitor:fight,escortHp:0,
      hp:fight?(step==='result'?result.hp:2):step==='finish'?ship.maxHealth:0,event,
      effect:step==='result'?(lost?'hit':'move'):step==='finish'?'build':'none'};
    const scene=(title:string,line:string,choices:HelionChoice[],facts:HelionBeat['facts']=[]):HelionBeat=>({
      chapter:fight?'Riptide · Practice':'Fleet · Practice',lens:'home',speaker:'Mira',title,line,choices,facts,
    });
    switch (step) {
      case 'choose':
        this.beat=scene('Save Spearpoint','Two hull lights left. I can move before they fire. Pick a layer to check the shot.',
          AMBITS.map(a=>action(a,AMBIT_NAME[a],a==='air'?'Hold position':'Preview move')));
        break;
      case 'preview': {
        const threat=result.locks.length===2?'Both weapons have a shot.':lock==='SAM'?'The SAM still has a shot.':'Leviathan still has a shot.';
        this.beat=scene((layer==='air'?'Hold in ':'Move to ')+where,
          lock?threat+' A hit costs both hull lights.':'No weapon can reach us there. We keep both hull lights.',
          [action('move',layer==='air'?'Hold position':'Move ship · ⚡ '+ship.moveCharge,'Resolve this shot'),change],
          [['Lock',lock||'Broken'],['Tank',result.cover?'Can guard':'Out of layer']]);
        break;
      }
      case 'result':
        this.beat=scene(lost?'Spearpoint lost':'Spearpoint saved',lost?
          (result.locks[0]===10?'The SAM':'Leviathan')+' reached us in '+where+'. Try another layer, or practice rebuilding.':
          'Both lights are still on. Let’s practice replacing a flagship in a fleet that lost one.',
          [...lost?[retry]:[],action('yard',lost?'Rebuild':'Practice a build','New fleet · local only'),...lost?[]:[retry],...twin?[]:[another]],
          [['Hull',result.hp+'/'+ship.maxHealth],['Layer',where]]);
        break;
      case 'pad':
        this.beat=scene('Build your flagship','Select the command position. The flagship has its own pad in every fleet.',[pad]);
        break;
      case 'plan':
        this.beat=scene('Choose a blueprint','Preview the ship and check the power it needs.',[
          action('plan-1',ship.defaultCosmeticName,ship.type+' · '+formatPower(ship.buildDraw))]);
        break;
      case 'blueprint':
        this.beat=scene('Spearpoint','A preview costs nothing. In Command, Build Spearpoint sends a real order.',[
          action('commit-build','Build Spearpoint · ⚡ '+ship.buildCharge,'Practice only'),action('plans','Change','Back to blueprints')],
          [['To build',formatPower(ship.buildDraw)],['Online',formatPower(ship.passiveDraw)]]);
        break;
      case 'finish':
        this.beat=scene('Practice complete','Your first fleet comes with a flagship. On your planet, pick an empty pad to preview a mine. Build sends the live order.',
          [retry,...twin?[]:[another]]);
    }
  }
  order(id:string):Rehearsal {
    if (!this.beat.choices.some(c=>c.id===id)) return this;
    const layer=AMBITS.find(a=>a===id);
    if (layer) return new Rehearsal('preview',layer,this.twin);
    if (id==='twin') return new Rehearsal('choose','air',true);
    if (id==='retry'||id==='change') return new Rehearsal('choose','air',this.twin);
    const next:Record<string,Step>={move:'result',yard:'pad',pad:'plan','plan-1':'blueprint',plans:'plan','commit-build':'finish'};
    return new Rehearsal(next[id],this.layer,this.twin);
  }
}

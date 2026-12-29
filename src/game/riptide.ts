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

export class Rehearsal {
  readonly state:HelionState;
  readonly beat:HelionBeat;
  readonly view:'riptide'|'berth';
  readonly blueprint;
  constructor(readonly step:Step='choose',readonly layer:Ambit='air',readonly twin=false) {
    const result=riptide(layer,twin);
    const fight=['choose','preview','result'].includes(step);
    const lost=!result.hp;
    // Saving Spearpoint opens the same first build a recruit will see
    // at home. Only a lost hull needs its command position refilled.
    const plan=this.blueprint=lost?ship:typeOf(14);
    const name=plan.defaultCosmeticName;
    const where=AMBIT_NAME[layer];
    const lock=result.locks.map(id=>typeOf(id).defaultCosmeticName).join(' + ');
    const event = !fight ? (lost?'Fleet · Flagship berth':'Land · Mining pad') :
      twin ? 'Longshot hits Air and Space. Leviathan hits Space and Water.' : 'Longshot, a Land SAM, can hit Air and Space.';
    this.view = fight?'riptide':'berth';
    this.state = {...beginHelion(),layer:(fight?where:'Space') as HelionState['layer'],visitor:fight,escortHp:0,
      hp:fight?(step==='result'?result.hp:2):lost && step==='finish'?ship.maxHealth:result.hp,event,
      effect:step==='result'?(lost?'hit':'move'):step==='finish'?'build':'none'};
    const scene=(title:string,line:string,choices:HelionChoice[],facts:HelionBeat['facts']=[]):HelionBeat=>({
      chapter:fight?'Riptide · Practice':lost?'Fleet · Practice':'Planet · Practice',lens:'home',speaker:'Mira',title,line,choices,facts,
    });
    switch (step) {
      case 'choose':
        this.beat=scene('Save Spearpoint','Two hull lights left. I can move before they fire. Pick a layer to check the shot.',
          AMBITS.map(a=>action(a,AMBIT_NAME[a],a==='air'?'Hold position':'Preview move')));
        break;
      case 'preview': {
        const threat=result.locks.length===2?'Both weapons have a shot.':lock+' still has a shot.';
        const move=action('move',layer==='air'?'Hold position':'Move · '+ship.moveCharge+' charge',
          lock?'Take the hit':'Keep both lights');
        this.beat=scene((layer==='air'?'Hold in ':'Move to ')+where+'?',
          lock?threat+' A hit costs both hull lights.':'No weapon can reach us there. We keep both hull lights.',
          lock?[change,move]:[move,change],
          [['Lock',lock||'Broken'],['Breakaway',result.cover?'Can guard':'Out of layer']]);
        break;
      }
      case 'result':
        this.beat=scene(lost?'Spearpoint lost':'Spearpoint saved',lost?
          typeOf(result.locks[0]).defaultCosmeticName+' reached us in '+where+'. Try another layer, or practice rebuilding.':
          'Both lights are still on. Spearpoint can guard the hold while we dig for ore.',
          [...lost?[retry]:[],action('yard',lost?'Rebuild':'Build a mine',lost?'Replace Spearpoint':'Land on the pier'),...lost?[]:[retry],...twin?[]:[another]],
          [['Hull',result.hp+'/'+ship.maxHealth],['Layer',where]]);
        break;
      case 'pad':
        this.beat=lost?scene('Replace Spearpoint','Tap the empty command pad. Every fleet has one spot for its flagship.',
          [action('pad','Flagship · Build','Select the command position')]):
          scene('Break ground','Let’s fill the hold. Tap the glowing pad on the pier to choose a machine.',
            [action('pad','Land · Build','Choose the open pad')]);
        break;
      case 'plan':
        this.beat=scene('Choose a blueprint',lost?'Check what it takes to rebuild our flagship.':'Lasersword digs up ore. Check the power it needs.',[
          action('plan-'+plan.id,name,plan.type+' · '+formatPower(plan.buildDraw))]);
        break;
      case 'blueprint':
        this.beat=scene(name,lost?'Power her up to protect the hold.':'A mine takes three daily steps to lift one ore. Let’s set her down.',[
          action('commit-build','Build '+name+' · ⚡ '+plan.buildCharge,'Practice only'),action('plans','Change','Back to blueprints')],
          [['To build',formatPower(plan.buildDraw)],['Online',formatPower(plan.passiveDraw)]]);
        break;
      case 'finish':
        this.beat=scene('Practice complete','Your first fleet comes with a flagship. On your bridge, tap a pad to preview a mine. Build Lasersword starts real construction.',
          [retry,...twin?[]:[another]]);
    }
  }
  order(id:string):Rehearsal {
    if (!this.beat.choices.some(c=>c.id===id)) return this;
    const layer=AMBITS.find(a=>a===id);
    if (layer) return new Rehearsal('preview',layer,this.twin);
    if (id==='twin') return new Rehearsal('choose','air',true);
    if (id==='retry'||id==='change') return new Rehearsal('choose','air',this.twin);
    const next:Record<string,Step>={move:'result',yard:'pad',pad:'plan',['plan-'+this.blueprint.id]:'blueprint',plans:'plan','commit-build':'finish'};
    return new Rehearsal(next[id],this.layer,this.twin);
  }
}

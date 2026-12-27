/* Missions: the path from a fresh key to a raid won, read from the live game. Each one checks
 * itself against your empire and your service record, says what to do and where, and pays XP
 * once when it is met. */
import { wallet } from '../wallet/wallet';
import { empire, type PlayerState } from './empire';
import { record } from './record';
import { firstShipment, hasCommissioned } from './depot';
import { replicants } from './replicants';
import { comms } from '../chat/matrix';
import { toast, whenRewardsShow } from '../core/dom';
import { audio } from '../core/audio';
import { live } from '../chain/live';

export interface Mission { id: string; title: string; brief: string; xp: number; go?: string; done: (p: PlayerState | null) => boolean }

const built = (p: PlayerState | null, typeId: number) => !!p && [...p.structs.values()].some((s) => s.typeId === typeId && s.built && !s.destroyed);
const count = (n: string) => record.r.counts[n] || 0;

const milestones: Mission[] = [
  { id: 'enlist', title: 'Create a droid', brief: 'Build your droid and choose a callsign in the hangar.', xp: 25, go: '/lobby', done: () => !!wallet.primary?.playerId },
  { id: 'join', title: 'Join a guild', brief: 'Your guild (team) creates your commander in the game. It takes a few seconds.', xp: 50, go: '/lobby', done: p => !!p?.guildId },
  { id: 'world', title: 'Claim a planet', brief: 'Explore to get your own planet. Every commander needs one.', xp: 50, go: '/command', done: (p) => !!p?.planetId },
  { id: 'extractor', title: 'Build an Ore Extractor', brief: 'Build one on land or water. Your computer solves a puzzle to finish it.', xp: 80, go: '/command/mine', done: (p) => built(p, 14) },
  { id: 'ore', title: 'Mine ore', brief: 'Switch your extractor on each day for three days. Your computer solves each day’s puzzle, and the third brings up one ore.', xp: 80, go: '/command/mine', done: () => record.r.ore > 0 },
  { id: 'refinery', title: 'Build a refinery', brief: 'Raiders can steal ore, but not alpha. A refinery turns one into the other.', xp: 80, go: '/command/refine', done: (p) => built(p, 15) },
  { id: 'alpha', title: 'Refine alpha', brief: 'Switch your refinery on each day for six days: that turns one ore into one alpha. Miss a day and the run starts over.', xp: 120, go: '/command/refine', done: () => record.r.alpha > 0 },
  { id: 'fleet', title: 'Arm the fleet', brief: 'Build three ships for your fleet.', xp: 100, go: '/command', done: (p) => !!p && [...p.structs.values()].filter((s) => s.locationType === 'fleet' && s.built && !s.destroyed && s.typeId !== 1).length >= 3 },
  { id: 'cannon', title: 'Defend your planet', brief: 'Build a Planetary Defense Cannon. It fires back at raiders.', xp: 100, go: '/command', done: (p) => built(p, 19) },
  { id: 'comms', title: 'Say hello', brief: 'Sign in to chat with your guild.', xp: 40, go: '/comms', done: () => comms.state === 'live' },
  { id: 'sail', title: 'Set sail', brief: 'Send your fleet to another planet. Scout the defenders before you launch.', xp: 60, go: '/command/raid', done: p => p?.fleet?.status === 'away' || !!record.r.sailed },
  { id: 'strike', title: 'First strike', brief: 'Fire at an enemy ship or building.', xp: 120, go: '/command', done: () => count('StructAttack') > 0 },
  { id: 'kill', title: 'First kill', brief: 'Destroy an enemy ship or building.', xp: 200, done: () => record.r.kills > 0 },
  { id: 'raid', title: 'Win a raid', brief: 'Beat a planet’s defenders, solve the raid puzzle, and take its ore.', xp: 400, done: () => record.r.raids > 0 },
  { id: 'trials', title: 'Sea trials', brief: 'Choose a hull at a Fleet Depot and bring one of that design online. You can use your own escort even while the market is closed.', xp: 100, go: '/command/depot', done: p => !!p && hasCommissioned(p.playerId) },
  { id: 'shipment', title: 'First shipment', brief: 'Trade a ship through a Fleet Depot. A completed purchase, sale or authorized import earns this patch.', xp: 150, go: '/command/depot', done: p => !!p && firstShipment(p.playerId).stage === 'complete' },
  { id: 'replicate', title: 'Make a robot helper', brief: 'Create a replicant that mines for you.', xp: 150, go: '/ops/replicants', done: () => replicants.roster.some((a) => a.playerId) },
];

// XP and career are browser-wide. A lost hull or a change of guild must not erase a medal.
export const MISSIONS: Mission[] = milestones.map(m => ({ ...m,
  done: p => !!record.r.missions?.includes('mission:' + m.id) || m.done(p),
}));

/** The first mission not yet met, and how many are done. */
export function progress(): { next: Mission | null; done: number; total: number } {
  const p = wallet.primary?.playerId ? empire.players.get(wallet.primary.playerId) ?? null : null;
  let done = 0, next: Mission | null = null;
  for (const m of MISSIONS) { if (m.done(p)) done++; else if (!next) next = m; }
  return { next, done, total: MISSIONS.length };
}

let started = false;
/** Watch for missions being met and pay them out (once each, with a moment of ceremony). */
export function startMissions() {
  if (started) return;
  started = true;
  const check = () => {
    const p = wallet.primary?.playerId ? empire.players.get(wallet.primary.playerId) ?? null : null;
    const earned: Mission[] = [];
    for (const m of MISSIONS) {
      const id = 'mission:' + m.id;
      if (!record.r.missions?.includes(id) && m.done(p) && record.award(id, m.xp)) earned.push(m);
    }
    if (earned.length) whenRewardsShow(() => {
      const label = earned.length === 1 ? earned[0].title : earned.length + ' missions complete';
      audio.play('confirm');
      toast(`${label} · +${earned.reduce((sum, m) => sum + m.xp, 0)} XP`, 'player', 3200);
    });
  };
  wallet.onChange(check); empire.onChange(check); record.onChange(() => setTimeout(check, 0)); live.onBlock((b) => { if (b.height % 5 === 0) check(); });
}

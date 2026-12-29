/** Offered only while a commander's own guild lobby is unavailable. Joining
 * chat neither requests guild membership nor publishes the selected call. */
import { hiddenRoom } from '../chat/model';
import { comms } from '../chat/matrix';
import { confirmBox } from '../core/dom';
import { currentReading } from '../game/bridge';
import type { PlayerState } from '../game/empire';
import { displayName } from '../game/helionNames';
import { wallet } from '../wallet/wallet';

type Action={
  label:string;
  detail:string;
  terms:string;
  run:()=>Promise<unknown>;
};
type Access={text:string;action?:Action};

export function access(p:PlayerState):Access {
  const me=comms.identity,s=comms.session;
  if (!me || me.index!==p.account || me.playerId!==p.playerId || me.address!==p.address)
    return {text:'Your chat belongs to another commander. Choose this pilot in Comms to see their crew.'};
  if (!wallet.unlocked) return {text:'Unlock your commander to connect with your crew.'};
  if (!currentReading(p)) return {text:'Waiting for a fresh report from your world.'};
  if (comms.state==='connecting' || comms.signingIn) return {text:'Connecting to your guild…'};
  if (comms.state==='stalled') return {text:'Lobby updates paused. Reconnect in Comms.'};
  if (!s) {
    const route=comms.walletRoute();
    if ('block' in route) return {text:route.block==='server'?'This guild has no chat connection listed.':'Waiting for your guild’s directory.'};
    if (route.guildId!==p.guildId) return {text:'Your guild changed. Check the latest roster.'};
    return {text:'Connect to hear calls from your guild and ask for help.',action:{
      label:'Connect to crew',detail:route.homeserver+' · '+route.guildApi,
      terms:'Your commander signs in to guild chat. This can join the lobby and standard channels. No call will be sent.',
      run:()=>comms.signInWithWallet(),
    }};
  }
  if (s.account!==p.address || s.guildId!==p.guildId || comms.me!==s.user_id ||
      comms.myPlayerId!==p.playerId || comms.myGuildId()!==p.guildId)
    return {text:'Your chat and commander are in different crews. Check your pilot in Comms.'};
  if (!s.access_token || comms.state!=='live' || (s.expires_at!==null && !(s.expires_at>Date.now())))
    return {text:'Reconnect your commander in Comms to hear calls.'};
  const alias=comms.guildLobby();
  if (!alias) return {text:'Your guild’s lobby is not listed yet.'};
  const room=comms.roomByAlias(alias);
  if (room && (room.membership==='join' || room.encrypted || room.isDirect || room.tombstone || hiddenRoom(room)))
    return {text:'This channel cannot carry crew calls. Check the guild lobby in Comms.'};
  return {text:'Join your guild’s lobby to see who needs help. You can stay on this world.',action:{
    label:'Join lobby',detail:alias,
    terms:'Lobby members can see you join. This opens crew calls without posting one.',
    run:()=>comms.join(alias),
  }};
}

export async function enter(p:PlayerState,guild:string,ready:()=>PlayerState|null,progress:()=>void) {
  const action=access(p).action,session=comms.session;
  if (!action) return;
  const who=displayName(p.name,'Your commander');
  if (!await confirmBox(action.label+'?',who+' → '+guild+'. '+action.terms,action.label,'player',
    p.playerId+' → '+p.guildId+' · '+action.detail)) return;
  const current=ready(),now=current && access(current).action;
  if (!now || comms.session!==session || now.label!==action.label || now.detail!==action.detail)
    return 'Your crew changed. Check the lobby again.';
  progress();
  try { await now.run(); }
  catch { return 'Could not confirm your connection. Check the lobby before trying again.'; }
}

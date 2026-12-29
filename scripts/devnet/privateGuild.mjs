/* A separate guild, station and founder on privateWorld's single reactor.
 * The second endpoint stays on loopback. Only the original guild has a
 * signup service. The station parameter uses the chain's milliwatts. */
import assert from 'node:assert/strict';

export async function found({address,query,seed,guildUrl},rawWatts='2000000',rival=false) {
  const founder=rival?'tp1':'tp0';
  const owner=(await query('address/'+address(founder))).playerId;
  const officer=(...args)=>seed(founder,'structs',...args);
  const vault=(await query('vault/'+owner)).address;
  const first=(await query('guild/0-1')).Guild;
  await seed('bob','bank','send',address('bob'),vault,'5000000ualpha');
  await officer('allocation-create',owner,rawWatts,'--allocation-type','dynamic');
  const allocation=(await query('allocation')).Allocation.find(a=>a.sourceObjectId===owner && !a.destinationId);
  await officer('substation-create',owner,allocation.id);
  const station=(await query('allocation/'+allocation.id)).Allocation.destinationId;
  assert.ok(station && first.entrySubstationId!==station);
  await officer('substation-update-name',station,rival?'Inlet':'Harbor');
  await officer('guild-create',first.primaryReactorId,guildUrl.replace('guild.json',rival?'tide.json':'horizon.json'),station);
  const guild=(await query('player/'+owner)).Player.guildId;
  assert.ok(guild && guild!==first.id);
  await officer('guild-update-name',guild,rival?'Tide':'Horizon');
  await officer('guild-update-join-infusion-minimum-by-request',guild,'member');
  await officer('guild-update-join-infusion-minimum-by-invite',guild,'member');
  const second=(await query('guild/'+guild)).Guild;
  assert.equal(second.owner,owner);
  assert.equal(second.entrySubstationId,station);
  return {first,second,officer};
}

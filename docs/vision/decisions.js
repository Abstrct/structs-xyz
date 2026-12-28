// Authored decisions, separate from the v0.24 message inventory. An edge
// means “inspect this decision next”. It never executes another action.
const decisions = {
  shift: {
    area: 'Home', title: 'What changed while I was away?', at: 'Your Shift · Bell · Deck · Rank & Missions',
    inputs: ['Two home readings|Same commander, network and planet', 'Open work|Fleet, visitors, rig window, grid, jobs', 'Crew request|Campaign copy, origin, parent reply'],
    move: 'Inspect the condition with the most to lose. Keep the crew’s question in view.',
    gap: 'A visitor, an away fleet and a closing run compete for space. Group dependencies by the thing at risk and show which one blocks the next move.',
    next: {rig:'An exposed hold', fight:'A contested home', call:'An explicit request', receipt:'An unresolved order'}
  },
  join: {
    area: 'Home', title: 'Whose flag will I fly?', at: 'Title · Hangar · Concourse · Vault',
    inputs: ['Droid & callsign|Public profile, active address', 'Guild directory|Entry rules, API reachability, services', 'Existing player?|Resolved address, planet, pending signup'],
    move: 'Try the game first, recover an existing identity or review the guild signup.',
    gap: 'Explain what the guild will submit and what recovery protects. After a timeout, resolve the address again before offering another attempt.',
    domains: ['Identity'], related: ['GuildMembershipJoinProxy','PlanetExplore'],
    next: {guild:'Membership recorded', build:'Home confirmed', drill:'Play as a guest'}
  },
  build: {
    area: 'Home', title: 'Which slot is worth the draw?', at: 'Homeworld · Deck · Planet map · Unit Guide',
    inputs: ['Owned site|Planet or fleet, layer, reserved slots', 'Build readiness|Home fleet, online flagship, limit, charge', 'Design|Build and running draw, effect, range'],
    move: 'Compare the next two uses of this slot. Queue one design or keep it free.',
    gap: 'Price the alternative in plain terms. A 500 W refinery can secure ore. A 600 W cannon answers hits on planetary units. Show which still fits after this choice.',
    related: ['StructBuildInitiate','StructBuildCancel','StructBuildComplete','StructActivate','StructDeactivate','StructMove','StructTrash'],
    next: {receipt:'Construction sent', power:'Too little headroom', rig:'Machine ready', depot:'Compare a purchased hull'}
  },
  rig: {
    area: 'Home', title: 'Can I secure one more Alpha?', at: 'Extractor · Refinery · Production window · Proof Engine',
    inputs: ['Three quantities|Buried ore, exposed hold, vaulted Alpha', 'This run|Rig ID, progress, solved today, local reset', 'Readiness|Power, charge, activation vs submission block'],
    move: 'Choose whether to add ore or secure one. Start an eligible step and check completion.',
    gap: 'A powered machine can still be held. Show the deadline, work, submission and confirmed inventory separately. Show what remains exposed.',
    domains: ['Production'], related: ['StructActivate','StructOreMinerComplete','StructOreRefineryComplete'],
    next: {tempo:'Pace the next run', receipt:'Step underway', fight:'Raid holds submission', power:'Missing capacity', explore:'Ground exhausted'}
  },
  tempo: {
    area:'Home', title:'Should I leave the next ore buried?', at:'Landfall · Production · Practice flight',
    inputs:['Production|Two independent daily credits and payouts','Window|Time left after a rig gives back 500 W','Tomorrow|Planned flight, cover and stored ore'],
    move:'Secure the first ore, keep digging or pause after payout. Compare the hold on the day the crew needs a pilot.',
    gap:'Project both streaks. A mine pays twice as often as a refinery. Show an intentional pause separately from a failure. Keep each forecast conditional on daily credits.',
    related:['StructActivate','StructOreMinerComplete','StructOreRefineryComplete'],
    next:{rig:'Inspect the next step',sail:'Ready to fly?',power:'Stagger both rigs',rally:'Offer to help'}
  },
  rescue: {
    area:'Fleet', title:'Can I restore command in time?', at:'Planet · Battle Stations · Deck · Forge',
    inputs:['Command|Location, ship ID, power, online or destroyed','Risk|Front visitor’s raid status and first legal block','Recovery|Wreck cleared, 50 W, charge and replacement job'],
    move:'Recall an away fleet, activate an idle ship or build a replacement. Keep surviving hulls available to fight.',
    gap:'The ordinary picker excludes the Command Ship. Give type 1 a recovery path. A fresh guard check and an empty visitor queue answer two different questions.',
    related:['FleetMove','StructActivate','StructBuildInitiate','StructBuildComplete','StructDefenseSet'],
    next:{power:'Short of watts',fight:'Contest the visitor',rig:'Recheck the hold',rally:'Call for help'}
  },
  rally: {
    area:'Crew', title:'Which home can spare its fleet?', at:'War Table · Guild Watch · Proof Engine → Crew',
    inputs:['Incident|Visitor, victim, attacker home, age and source','Coverage|Caller, volunteers, watches and replies','Personal cost|My hold, command, unfinished work, grants'],
    move:'Volunteer, watch, offer work or hold. Check both homes before a separate launch decision.',
    gap:'Desktop has guild rallies. XYZ can carry this question through its campaign copies. A reply reserves no visitor slot. A pledge neither supplies permission nor proves a worker started.',
    next:{scout:'Verify their home',sail:'Compare home risk',permissions:'Offer proof work',call:'Reply or stand down'}
  },
  explore: {
    area: 'Home', title: 'Should I leave this planet?', at: 'Command Deck · Map · Robot Rules',
    inputs: ['Old planet|Active status, buried ore, machines on site', 'What travels|Held ore, fleet, commander, vault', 'Departure gate|Fleet home, pending moves, automation'],
    move: 'Keep refining here or review the loss of planetary structures before exploring.',
    gap: 'When the ground is empty the current check can skip the loss warning. Require an itemized exit, including any automated exploration authority. A failed read cannot establish zero.',
    related: ['PlanetExplore','PlanetUpdateName','StructMove','FleetMove'],
    next: {rig:'Finish one last run', build:'New world confirmed', rules:'Check automatic departure'}
  },
  call: {
    area: 'Crew', title: 'Who actually needs me?', at: 'Your Shift · War Table · Guild Watch · Chat',
    inputs: ['Request|World, question, station, source, age', 'Thread|Direct replies, copies, conflicts, credit', 'Audience|Active player, joined room, visibility'],
    move: 'Follow, answer the requested station, save privately or review a specific audience.',
    gap: 'Carry the question and parent dispatch into every tool. A post is a copy. Only a matching direct reply answers the request. No authoritative roster of who is working exists.',
    next: {scout:'Check their world', rally:'Respond together', fit:'Recommend a hull', drill:'Test an order', credit:'See a reply'}
  },
  credit: {
    area: 'Crew', title: 'Did our work change a call?', at: 'Operation debrief · Your impact · Campaigns · Chat',
    inputs: ['Authorship|Device-local origin and reply chain', 'Acknowledgement|Changed, confirmed or tested by author', 'Record boundary|Lobby copy, local save, receipt or replay'],
    move: 'Read the actual reply, compare attempts or ask a more useful question.',
    gap: 'Show the quoted decision and its source beside the original work. A similar chain event cannot prove influence. “No reply seen” covers gaps in the local history.',
    next: {call:'Raise a follow-up', watch:'Inspect the evidence', shift:'Return to my colony'}
  },
  guild: {
    area: 'Crew', title: 'Can this team support me?', at: 'All Guilds · Guild Hall · Concourse · Chat',
    inputs: ['Member record|Guild ID, rank, join route, pending invite', 'Infrastructure|Entry substation, reactor, endpoints', 'Policy|Owner, fees, rank rights, invites, request terms'],
    move: 'Join, manage membership or inspect what a change would grant and cost.',
    gap: 'Separate public guild facts from requests and presence. Preview affected people, institutions and irreversible changes before a rank purchase, kick or ownership transfer.',
    domains: ['Guild','Membership'], related: ['PlayerUpdateGuildRank','PermissionGuildRankSet','PermissionGuildRankRevoke'],
    next: {permissions:'Check actual authority', power:'Inspect shared supply', call:'Find a request'}
  },
  permissions: {
    area: 'Crew', title: 'What can I let a teammate do?', at: 'Guild Hall → Permissions · Linked addresses · Proof Engine → Crew',
    inputs: ['Identities|Owner, grantee, object or address, signer', 'Effective scope|Play, transfer, specific Hash bits, rank', 'Current need|Eligible proof type, deadline, removal path'],
    move: 'Review the narrowest grant, check it took effect and show how to revoke it.',
    gap: 'Explain that a Hash refine grant on a player can outlast one run. The helper must separately opt in. Removing a local crew row does not revoke a grant.',
    domains: ['Permissions'], related: ['AddressRegister','AddressRevoke','StructOreRefineryComplete'],
    next: {receipt:'Verify the grant', rig:'Recheck proof eligibility', rules:'Inspect delegated work'}
  },
  scout: {
    area: 'Fleet', title: 'Is the opening still there?', at: 'Galaxy · Intel · Planet · Guild Watch · War Table',
    inputs: ['Lead|Index, old sighting, target ID, observed block', 'Fresh read|Same owner, exposed ore, visitors / limit', 'Defence|Flagship state, guards, shield, cannon, layer'],
    move: 'Read the target again. Compare compatible observations or mark the missing fields.',
    gap: 'Map reserve and player-held ore answer different questions. Label both. A spiral position carries no travel cost. A visitor count cannot identify a thief.',
    next: {sail:'Evaluate the opening', call:'Report a change', fit:'Find the missing reach'}
  },
  fit: {
    area: 'Fleet', title: 'Which escort solves their problem?', at: 'Unit Guide · Guild Watch Yard · War Table · Shipyard',
    inputs: ['Threat|Target layer, visibility, weapon reach', 'Fit|Proposed ambit, free slot, build / online draw', 'Ownership|Blueprint, prototype, actual fleet, depot stock'],
    move: 'Test the fit, reply with its limits or move to an independent acquisition review.',
    gap: 'Ask for the receiving pilot’s conditions. Check cross-layer reach on visible targets and whether a concealed contact needs a same-layer solution. A crew request creates no purchase order.',
    next: {drill:'Prove range locally', call:'Send the design', depot:'Compare current offers', build:'Build for myself'}
  },
  sail: {
    area: 'Fleet', title: 'What am I leaving undefended?', at: 'Fleet · Raid planner · Guild Watch · Recall',
    inputs: ['Home|Hold, visitors, cannons, builds, power', 'My fleet|Origin, flagship, escorts in range, pending move', 'Destination|Fresh owner, queue head, room, ore, shield'],
    move: 'Hold, confirm departure after rechecking both sides, or give up the current place to return.',
    gap: 'Separate a full queue from a warning about home risk. Carry changed facts into a new review. Check evidence again before departure, even when a crew report looks recent.',
    related: ['FleetMove'],
    next: {call:'Explain a hold', fight:'Fleet present on field', scout:'Facts changed', receipt:'Movement queued'}
  },
  fight: {
    area: 'Fleet', title: 'Can the flagship survive this exchange?', at: 'Planet → Battle Stations · Command Deck',
    inputs: ['Field|Current side, origin, layers, HP, guards', 'Legal order|Weapon, charge, visibility, counters, targets', 'Protection|Eligible guard, command layer, home pressure'],
    move: 'Aim, guard, drift, take cover or break off. Verify the actor and final target.',
    gap: 'The map can send on final selection or resume on unlock. Label the commitment and restore a fresh preview after unlock. Keep practice controls visually distinct.',
    domains: ['Combat'], related: ['StructAttack','StructDefenseSet','StructDefenseClear','StructMove','StructStealthActivate','StructStealthDeactivate'],
    next: {watch:'Read the exchange', rescue:'Flagship lost', raid:'Evaluate the raid clock', sail:'Withdraw or recall', receipt:'Verify the order'}
  },
  raid: {
    area: 'Fleet', title: 'Can we actually take the ore?', at: 'Contested planet · Rank & Missions · Proof Engine',
    inputs: ['Queue|Active enemy world, current fleet first', 'Eligibility|Flagship condition, shield, opening block', 'Work & prize|Remaining held ore, puzzle state, home risk'],
    move: 'Wait for an eligible proof or leave the queue. Check the settlement and fleet location.',
    gap: 'Distinguish arrival, first place, a tactical exchange and a completed raid. Confirm the quantity from a receipt and fresh hold before showing spoils.',
    related: ['PlanetRaidComplete','FleetMove'],
    next: {receipt:'Proof submitted', rig:'Ore reached home', sail:'Give up the position'}
  },
  watch: {
    area: 'Fleet', title: 'What actually hit us?', at: 'Last engagement · Combat · Last volley · Intel',
    inputs: ['Record|Transaction, block, attack index, participants', 'Volley|Intercept, damage, counter, destruction', 'Reconstruction|Known snapshot, omitted units or defences'],
    move: 'Watch the fixed record, predict one volley, or try an approximate refight.',
    gap: 'Keep the receipt visible when switching to an invented formation. Mark missing planetary defences and unknown outcomes. Watching and predicting never broadcast an attack.',
    next: {drill:'Try the alternative', call:'Share the question', scout:'Check the world now'}
  },
  drill: {
    area: 'Practice', title: 'What would I do differently?', at: 'Practice flight · Training · Daily · Gauntlet · Turning Point · Black Sunrise',
    inputs: ['Scenario|Authored, shared seed, refight or free practice', 'Decision|Order, range, predicted cost, what could fail', 'Counterfactual|Same starting state where supported, hull delta'],
    move: 'Try a different plan, replay the exchange, or send a challenge for another pilot.',
    gap: 'Carry one lesson back to the station that prompted it. Preserve a no-account exit and direct play. A trial grants no fleet, ore or authority.',
    next: {call:'Answer a pilot request', learn:'Learn the rule', join:'Create a commander', fit:'Change the hull'}
  },
  learn: {
    area: 'Practice', title: 'What can I master while I wait?', at: 'Mastery · Academy · Glossary · Service record · Help',
    inputs: ['Context|Selected machine, unlock, active task', 'Record|Local XP, mission proof, optional guild scores', 'Next attempt|Personal best, daily ghost, relevant lesson'],
    move: 'Try the rig’s drill, race a ghost, revisit a lesson or leave after a clean stopping point.',
    gap: 'Keep production and practice clocks apart. Distinguish browser career from guild rank, and optional score submission from local play. Restore the selected station.',
    next: {rig:'Return to this machine', drill:'Try the lesson', credit:'Compare crew attempts'}
  },
  power: {
    area: 'Economy', title: 'How do I keep this machine online?', at: 'Power Grid · Power · Deck · Guild Hall',
    inputs: ['Local balance|Capacity + connection share − total load', 'Dependency|Selected rig draw, idle machines, queued work', 'Shared network|Allocations, destination, cap, player count'],
    move: 'Shed a load, inspect a shared connection, route an allocation or find new supply.',
    gap: 'Preview the chosen machine after each option, with effects on other connections. A rented allocation still needs a path to a substation. Recheck the actual share.',
    domains: ['Grid'], related: ['StructDeactivate','StructDeactivateBatch','SubstationAllocationConnect'],
    next: {rig:'Verify headroom', fuel:'Use my Alpha', market:'Compare rental cost', guild:'Ask the operator'}
  },
  fuel: {
    area: 'Economy', title: 'What do I give up for more power?', at: 'Fuel · Power · Planetary generators',
    inputs: ['Available Alpha|Owner, vault, spendable balance', 'Source|Reactor status, yield, migration or defusion', 'Risk|Generator rate, permanent burn, exposed machine'],
    move: 'Compare reactor infusion with a generator burn or a rental for the same deficit.',
    gap: 'Show the resulting usable power, which funds can return and when. Preview any collection legs and name the machine whose loss would remove generation.',
    domains: ['Fuel'], related: ['StructGeneratorInfuse','ReactorInfuse'],
    next: {power:'Recheck the grid', market:'Price another route', receipt:'Confirm settlement'}
  },
  market: {
    area: 'Economy', title: 'Will the rental cover this shift?', at: 'Energy Market · Agreements · Providers',
    inputs: ['Offer|Price unit, capacity and duration bounds', 'Contract|Payer, total, provider access, expiry', 'Route|Allocation controller, substation, effective share'],
    move: 'Inspect total cost and end block, then open, adjust or close an agreement. Providers inspect terms and revenue.',
    gap: 'Show cost per useful watt at the destination. Surface expiry beside dependent machines and explain whether the current player can actually connect the allocation.',
    domains: ['Market'], related: ['AgreementOpen','SubstationAllocationConnect'],
    next: {power:'Connect & measure', transfers:'Inspect payment funds', receipt:'Verify agreement'}
  },
  depot: {
    area: 'Economy', title: 'Build, buy or part with a ship?', at: 'Shipyard · Fleet Depot · First Shipment',
    inputs: ['Book|Powered yard, ask, funded bid, stock, read age', 'Fit|Compatible free slot, online draw, owned hull HP', 'Terms|Payer, token, max / min total, sale proof'],
    move: 'Check the price against building. Test first or review a separate purchase, import or retirement.',
    gap: 'Show the coverage lost by selling and disclose the external sale proof before starting. A listing can change before settlement. A prototype never reserves stock.',
    domains: ['Depot'], related: ['FleetDepotBuy','FleetDepotSell'],
    next: {bank:'Need guild tokens', build:'No suitable offer', fit:'Check fleet coverage', receipt:'Verify the trade'}
  },
  bank: {
    area: 'Economy', title: 'How many tokens will reach me?', at: 'Guild Banks · Send & Balances',
    inputs: ['Denominations|Source token, destination token or Alpha', 'Pricing|Reserve backing, fees, precision, minimum out', 'Purpose|Selected order, shortfall, affected vault'],
    move: 'Compare conversion, redemption and token swap with keeping the current balance.',
    gap: 'Show the post-fee shortfall against the actual hull. Refresh prices after conversion. Do not imply the depot quote remains available.',
    domains: ['Bank'],
    next: {depot:'Re-price the ship', transfers:'Verify funds', receipt:'Read converted amount'}
  },
  transfers: {
    area: 'Economy', title: 'Where will the funds land?', at: 'Send & Balances · Vault · Trade review',
    inputs: ['Recipient|Player, guild or literal address', 'Funding|Vault, linked keys, collection legs, owner', 'Units|Exact amount, denomination, remaining balance'],
    move: 'Check the recipient, final units and any preliminary movements before authorizing.',
    gap: 'Distinguish a send from an internal collection. A callsign or copied crew post cannot verify the payee. Confirm the intended owner independently.',
    domains: ['Transfers'], related: ['VaultSend','PlayerSend'],
    next: {receipt:'Check the receipt', bank:'Inspect the denomination', permissions:'Review signer access'}
  },
  rules: {
    area: 'Operations', title: 'What can run without another tap?', at: 'Robot Helpers · Robot Rules · Command Line · Code Lab',
    inputs: ['Actor|Active commander, replicants, key and grants', 'Rule|Order of evaluation, exact inputs, trigger', 'Scope|Recipients, limits, targets, enabled automation'],
    move: 'Inspect the next rule or manual message, check its actor and stop conditions, then opt in or pause.',
    gap: 'Preview the next action per robot. Expose standing transfers, exploration and controller scope alongside the ordinary confirmation model. Separate governance-only schemas.',
    domains: ['Governance'], related: ['PlanetExplore','FleetMove','StructActivate','VaultSend'],
    next: {permissions:'Check scope', receipt:'Inspect robot activity', explore:'Review relocation'}
  },
  receipt: {
    area: 'Operations', title: 'Did the change land?', at: 'Moves in Progress · Proof Engine · Bell · System Health · Code Lab',
    inputs: ['Identity|Network, signer, owner, object and source', 'Order|Waiting, signing, pending, result height or error', 'Freshness|Last advancing block, job, current object read'],
    move: 'Inspect a result, reconcile against a newer read and return to the precise object.',
    gap: 'Tie the result to the initiating choice. Show “confirmed, refreshing” between receipt and updated state. On uncertainty keep the job visible and check before retrying.',
    next: {shift:'Return to the decision', rig:'Verify inventory', watch:'Inspect an attack', rules:'Trace the actor'}
  }
};

// A domain anchors the complete protocol inventory. Named links add other
// relevant decisions without claiming a second button or a second order.
function relatedMessages(id) {
  const node = decisions[id];
  return messages.filter(m => node.domains?.includes(m.domain) ||
    node.related?.includes(m.name.slice(3)));
}

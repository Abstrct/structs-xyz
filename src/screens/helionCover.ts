/** Start on the thing at risk. The shield belongs to the ally at the
 * centre of the formation, even though the pilot is picking its guard. */
import { h } from '../core/dom';
import { AMBITS, AMBIT_NAME, typeOf, type Ambit } from '../data/catalogue';
import { formatDraw } from '../game/actions';
import { controls, currentReading } from '../game/bridge';
import { wards, yardKey } from '../game/bridgeYard';
import type { OwnedStruct, PlayerState } from '../game/empire';
import { layerPads } from '../game/fieldSlots';
import { guardDrill } from '../game/guardDrill';
import { critical } from '../game/helionLife';
import { ordersFor } from '../game/landfall';
import type { FieldPiece } from '../gfx/voyage';
import { hullName } from '../game/callsign';
import { arrivedHull, exposedWard } from '../ui/economy/depotArrival';
import { txq } from '../wallet/queue';
import { bar, check, info, key, unit } from './helionControls';
import { guardStatus, type FieldHost, type Picture } from './helionField';
import { guardLine, leaving, postGuard } from './helionTargeting';

const ready=(s:OwnedStruct)=>s.built && s.online && s.health>0;

// A comparison is a visit from a specific formation. Never rebind it to
// another ward, new arrival or vacant pad while the drawer is open.
function formation(p:PlayerState,ward:OwnedStruct,layer:Ambit,berth:string,types:number[]) {
  return JSON.stringify([p.playerId,p.account,p.address,p.planetId,p.fleetId,p.fleet?.commandStruct,p.guildId,p.day?.day,
    p.fleet && p.structs.get(p.fleet.commandStruct)?.status,p.planet?.Planet.locationListStart,
    p.planet?.Planet.locationListLast,p.planet?.Planet.locationListCount,
    ward.id,ward.typeId,ward.locationId,ward.slot,layer,ward.health,ward.status,ward.protectedStructIndex,berth,types,
    ward.defenders.map(id=>{
      const g=p.structs.get(id);
      return [id,g?.ambit,g?.locationId,g?.protectedStructIndex,g?.health,g?.status];
    })]);
}

export class HelionCover {
  private site='';
  private siteFacts='';
  private ticket={id:'',shown:''};
  private pick='';
  private page=0;
  private comparing=false;
  private drill?:{from:Ambit;test:number;facts:string;hulls:number[]};
  constructor(private host:FieldHost,private leave:()=>void,private update:()=>void,
    public idea?:{typeId:number;ward:string},private opening='') {}
  clear() {this.ticket={id:'',shown:''};this.drill=undefined;this.pick=this.site=this.siteFacts=this.opening=''; this.page=0;this.idea=undefined;this.comparing=false;}
  steer(key:string) {
    const d=this.drill;
    if (!d || !d.hulls.length || !key.startsWith('Arrow')) return false;
    const cycle=<T>(list:T[],current:T,step:number)=>list[(list.indexOf(current)+step+list.length)%list.length];
    if (key==='ArrowLeft' || key==='ArrowRight') d.test=cycle(d.hulls,d.test,key==='ArrowLeft'?-1:1);
    else d.from=cycle(AMBITS,d.from,key==='ArrowUp'?-1:1);
    this.update();
    return true;
  }
  back() {
    if (this.drill) {this.drill=undefined;return true;}
    if (this.idea && !this.comparing) return false;
    if (this.pick) this.pick='';
    else if (this.site) this.site='';
    else return false;
    return true;
  }

  frame(p:PlayerState,ward:OwnedStruct,entries:Map<string,()=>void>):Picture {
    const layer=ward.ambit as Ambit, where=AMBIT_NAME[layer], name=hullName(p,ward);
    const fleet=p.fleet!, home=fleet.locationId===p.planetId;
    const together=home || ward.locationId===fleet.id;
    const same=(s:OwnedStruct)=>s.ambit===layer;
    const posted=(s:OwnedStruct)=>'5-'+s.protectedStructIndex===ward.id && ward.defenders.includes(s.id);
    const guards=together?[...p.structs.values()].filter(s=>s.id!==ward.id && s.locationId===fleet.id &&
      s.type?.canDefend && !s.destroyed && !(s.status&(32|256)) && !this.host.lost(s.id) &&
      (posted(s) || (ready(s)?wards(p,s.id).some(w=>w.id===ward.id):same(s)))):[];
    const fresh=home && currentReading(p);
    const sale=fresh ? exposedWard(p,txq.jobs,ward.id) : undefined;
    // Returning to a sold escort's post after a reload loses the local
    // ticket. Only a later delivery receipt at that exact site can replace it.
    const match=this.ticket.id || (sale?.slot!=null && {ambit:layer,slot:sale.slot,after:sale.job.height!});
    const latest=fresh && match && arrivedHull(p,txq.jobs,match);
    const arrived=latest && !p.planet?.Planet.locationListStart &&
      Date.now()-latest.job.updatedAt<120_000 &&
      guards.find(s=>s.id===latest.id && same(s) && ready(s) && !s.protectedStructIndex);
    if (arrived && latest && this.ticket.shown!==latest.job.id) {
      this.ticket.shown=latest.job.id;
      if (!this.pick) this.page=0;
    }
    const rank=(s:OwnedStruct)=>s===arrived?-1:Number(!same(s))*8+Number(!ready(s))*4+Number(!posted(s))*2+Number(!!s.protectedStructIndex);
    guards.sort((a,b)=>rank(a)-rank(b));
    const postedHere=guards.filter(g=>same(g) && ready(g) && posted(g));
    const cover=postedHere[0], wounded=cover && postedHere.every(critical);
    const lead=unit(ward,'ally','selected');
    lead.label=name;
    if (critical(ward)) lead.label+=' · '+ward.health+' HP';
    const status=guardStatus(p);
    lead.value=status || (cover?'Covered':'Exposed');
    const pieces:FieldPiece[]=[];
    const view={kind:'guard' as const,planet:ward.locationId===fleet.id?fleet.locationId:p.planetId,lead,pieces};
    const drill=this.drill;
    const draw=(title:string,line:string,...actions:Parameters<typeof bar>):Picture=>({
      // Identical labels can conceal a changed berth or health reading.
      view,version:p.readAt+facts(),hud:h('div',{class:'hf-hud'},key('field-back','Back','back',this.leave,'hf-icon'),
        info(title,line,(drill?'Drill · ':'')+name+' / '+where),bar(...actions))
    });
    const done=()=>key('cover-done','Back to '+name,'back',()=>{this.clear();this.leave();});
    entries.set(ward.id,this.leave);
    // A local exercise owns only these projections. The original plan
    // survives a comparison with a different hull, never a changed berth.
    const pads=home?layerPads(p,'fleet',layer,txq.jobs):[];
    const facts=()=>formation(p,ward,layer,this.site,pads.find(x=>x.id===this.site)?.types || []);
    const plan=(site:string)=>{this.pick='';this.site=site;this.siteFacts=facts();};
    const practice=(test:number)=>key('cover-drill','Test cover','shield',()=>{
      this.drill={test,from:'air',facts:facts(),hulls:[]};this.update();
    });
    if (drill) {
      const {from,test}=drill, exercise=guardDrill(layer,from);
      const guard=exercise?.designs.find(t=>t.id===test);
      if (!exercise || !guard || facts()!==drill.facts || !home) {
        this.clear();
        return draw('Formation changed','Choose a guard again.',done());
      }
      const {ship,label,designs,block,counter}=exercise;
      drill.hulls=designs.map(t=>t.id);
      const change=(a:Ambit)=>{drill.from=a;this.update();};
      entries.set('drill-threat',()=>{drill.from=AMBITS[(AMBITS.indexOf(from)+1)%4];});
      lead.value='Practice';
      pieces.push({id:'drill-threat',typeId:ship.id,ambit:from,side:'target',built:false,
        label:ship.defaultCosmeticName,value:'Threat',state:'ready'});
      for (const t of designs) {
        const id='drill-'+t.id;
        entries.set(id,()=>{drill.test=t.id;});
        pieces.push({id,typeId:t.id,ambit:layer,side:'own',built:false,intercept:block,
          label:t.defaultCosmeticName,value:counter(t)?'Can reply':'No reply',state:t===guard?'locked':'ready'});
      }
      return draw(guard.defaultCosmeticName+' vs '+ship.defaultCosmeticName,
        label+' · '+(block?'Can intercept':'Bypasses cover')+(counter(guard)?' and fire back.':'. No counterfire.')+
        (document.body.classList.contains('pad') || matchMedia('(pointer:fine)').matches?
          ' ← → Escort · ↑ ↓ Threat':' Try another escort or attack layer.'),...AMBITS.map(a=>{
          const button=key('drill-'+a,AMBIT_NAME[a],a,()=>change(a),from===a?'cool':'');
          button.setAttribute('aria-pressed',String(from===a));
          if (from===a) button.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight ArrowUp ArrowDown');
          return button;
        }));
    }
    // A guildmate's idea has no position or live guard identity. The
    // ordinary guard picker starts afresh only on a deliberate request.
    const pick=this.idea?.typeId;
    if (this.idea && !this.comparing) {
      const t=typeOf(this.idea.typeId),id='escort-idea';
      pieces.push({id,typeId:t.id,ambit:layer,built:false,side:'own',intercept:true,state:'selected',
        health:t.maxHealth,label:t.defaultCosmeticName,value:'Idea'});
      entries.set(id,()=>{this.pick=this.pick?'':id;});
      return draw(t.defaultCosmeticName+' · Escort idea',this.pick?
        formatDraw(t.buildDraw)+' to build · '+formatDraw(t.passiveDraw)+' online':
        guardLine({type:t,ambit:layer},ward),
        practice(t.id),key('cover-find','Find cover','shield',()=>{this.pick='';this.comparing=true;this.update();},'cool'),done());
    }
    const lock=ordersFor(p,txq.jobs).flatMap(j=>j.msgs).find(m=>m.typeUrl.endsWith('.MsgStructDefenseSet') && m.value.protectedStructId===ward.id);
    const bind=(piece:FieldPiece,facts:string)=>{
      pieces.push(piece);
      if (!facts) {piece.state='blocked';return false;}
      entries.set(piece.id,()=>{this.pick=this.pick===facts?'':facts;});
      if (this.pick!==facts) return false;
      piece.state='locked';
      if (!cover && piece.intercept) lead.value='Preview';
      return true;
    };

    const starting=pads.find(x=>x.starting);
    const openings=pads.filter(x=>x.types.some(id=>typeOf(id).canDefend));
    const vacant=sale && !starting && !status && !lock && openings.find(x=>x.slot===sale.slot);
    // A tap in Fleet can arrive after the berth was filled. Start a
    // plan only if this is still the opening at the exposed ship.
    if (this.opening) {
      if (vacant && vacant.id===this.opening) plan(vacant.id);
      this.opening='';
    }
    // Keep the exact chosen berth through every refresh. Never silently
    // shift a build to a different position under the same action button.
    if (this.site) {
      const pad=pads.find(x=>x.id===this.site);
      const designs=pad?.types.map(typeOf).filter(t=>t?.canDefend);
      if (!pad || !designs?.length || facts()!==this.siteFacts) {
        this.clear();
        return draw(designs?.length?'Formation changed':'Berth changed','Choose a new escort.',key('cover-retry','Check fleet','refresh',this.update));
      }
      let selected;
      for (const t of designs) {
        const id='escort-'+t.id;
        if (bind({id,typeId:t.id,ambit:layer,built:false,side:'own',intercept:true,state:'preview',
          health:t.maxHealth,label:t.defaultCosmeticName,value:t.id===pick?'Crew pick':t.id===sale?.design?'Replace':'Preview'},id)) selected=t;
      }
      if (!selected) return draw('Build a guard','Choose a '+where+' ship to intercept attacks on '+name+'.');
      return draw(selected.defaultCosmeticName,guardLine({type:selected,ambit:layer},ward)+' '+formatDraw(selected.buildDraw)+' to build · '+
        formatDraw(selected.passiveDraw)+' online',practice(selected.id),check(this.host,p,{
          order:{kind:'build',ambit:layer,typeId:selected.id,slot:pad.slot},label:'Build '+selected.defaultCosmeticName}));
    }

    const count=starting || vacant ? 3 : 4;
    const pages=Math.ceil(guards.length/count);
    this.page=Math.min(this.page,Math.max(0,pages-1));
    let selected:OwnedStruct|undefined;
    if (starting?.starting) {
      pieces.push({id:starting.id,typeId:starting.starting,ambit:layer,label:typeOf(starting.starting).defaultCosmeticName,
        value:'Starting',state:'blocked',built:false});
      entries.set(starting.id,this.host.orders);
    } else if (vacant && sale) {
      pieces.push({id:vacant.id,ambit:layer,label:sale.retired,value:'Replace',state:'risk'});
      entries.set(vacant.id,()=>plan(vacant.id));
    }
    for (const s of guards.slice(this.page*count,this.page*count+count)) {
      const piece=unit(s,'own',s===cover && !this.pick?'locked':'ready');
      piece.label=hullName(p,s);
      piece.intercept=!status && ready(s) && same(s);
      if (ready(s)) {
        piece.value=posted(s)?'Assigned':status?'Standby':s===arrived?'Arrived':same(s)?'Intercept':'No block';
        if (critical(s) && piece.state!=='locked') piece.state='critical';
        piece.label+=' · '+s.health+' HP';
      }
      // A guard losing power, changing layer or getting reassigned must
      // never turn a pending tap into a different action.
      if (bind(piece,status?'':yardKey(p,{kind:'defend',id:s.id,ward:ward.id}))) selected=s;
    }
    if (status) {
      this.pick='';
      return draw(status,status==='Grid offline'?'Restore power to intercept and fire back.':'Waiting for the fleet.',done());
    }
    if (this.pick && !selected) {this.pick=''; return draw('Formation changed','Pick a guard again.');}
    const orders=key('cover-orders','Orders','queue',this.host.orders);
    if (selected) {
      const s=selected;
      if (!s.built) return draw(hullName(p,s)+' under construction','Check progress before putting this ship on guard.',orders);
      if (!s.online) return draw(hullName(p,s)+' offline',formatDraw(s.type!.passiveDraw)+' to run. Power up before standing guard.',
        check(this.host,p,{order:{kind:'on',id:s.id},label:'Power up'}));
      if (posted(s)) return draw(hullName(p,s)+' assigned',guardLine(s,ward),done());
      const {risk,text}=leaving(p,s,this.host.lost);
      if (risk) {
        // The guard and its current ward can both be in this formation.
        // Mark the loss as a preview without implying a hit or an order.
        const old=pieces.find(c=>c.id===risk);
        if (old) {old.state='risk';old.value='At risk';}
        const guard=pieces.find(c=>c.id===s.id);
        if (guard) guard.value='Last guard';
      }
      return draw(hullName(p,s),guardLine(s,ward)+text,
        check(this.host,p,postGuard(s,ward)));
    }
    const berth=vacant || openings[0];
    if (lock) return draw('Guard called','Waiting for the fleet to confirm the assignment.',orders);
    const compare=(!cover || wounded) && !starting && berth && berth.slot<4 && p.account>=0 &&
      !ordersFor(p,txq.jobs).length && formation(p,ward,layer,berth.id,berth.types);
    const yard=compare && key('cover-yard','Find escort','ship',()=>{
      let expired=false;
      this.host.escort(()=>{
        if (expired) return;
        const a=this.host.reading(), f=a?.fleet, w=a?.structs.get(ward.id);
        if (a && controls(a) && currentReading(a) && f?.status==='onStation' && f.locationId===a.planetId &&
            !ordersFor(a,txq.jobs).length && w && !w.destroyed && (w.built || w.materialized) && w.health>0 && w.ambit===layer &&
            !this.host.lost(w.id) && !w.defenders.some(this.host.lost)) {
          const site=layerPads(a,'fleet',layer,txq.jobs).find(x=>x.id===berth.id);
          const here=w.locationId===a.planetId?a.planet?.Planet:w.locationId===f.id?f:undefined;
          if (site && here?.owner===a.playerId && here.id===w.locationId &&
              (w.id===f.commandStruct || here[layer]?.[w.slot]===w.id) &&
              (!sale || exposedWard(a,txq.jobs,ward.id)?.job.id===sale.job.id) &&
              compare===formation(a,w,layer,site.id,site.types))
            return {name,layer,pick,ticket:this.ticket,slot:site.slot,types:site.types.filter(id=>typeOf(id).canDefend),
              sale:sale && {retired:sale.retired,denom:sale.denom,paid:sale.paid}};
        }
        expired=true;
      });
    });
    const more=pages>1 && key('cover-next','More '+(this.page+1)+'/'+pages,'ship',()=>{
      this.page=(this.page+1)%pages;this.update();
    });
    if (arrived && !cover && !this.page)
      return draw(hullName(p,arrived)+' arrived','Pick the new escort to guard '+name+'.',more,done());
    const hint=cover?hullName(p,cover)+' can intercept in '+where+'.':!together?'The fleet is away. Bring it home to guard '+name+'.':
      starting?.starting?'Preparing the berth for '+typeOf(starting.starting).defaultCosmeticName+'.':
      guards.some(g=>same(g) && ready(g))?'Choose a '+where+' ship to take hits for '+name+'.':
      guards.some(same)?'Check the '+where+' ships. Your guard must be online.':
      !berth?'No open berth in '+where+'. Other layers can’t intercept here.':
      guards.length?'Other layers can counter in range but can’t intercept here.':'A ship in '+where+' can take hits for '+name+'.';
    return draw(wounded?'Guard wounded':cover?'Guard on station':sale?sale.retired+' sold':'Find cover',
      pick?'Crew pick · '+typeOf(pick).defaultCosmeticName+'. '+hint:
      vacant?'Build an escort in the empty berth or find one ready for duty.':hint,
      more,
      starting?orders:(!cover || wounded) && berth && key('cover-build','Build escort','build',()=>{plan(berth.id);this.update();},'cool'),
      yard || undefined,
      (cover || !guards.length && !berth) && done());
  }
}

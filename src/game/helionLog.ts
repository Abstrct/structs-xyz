import { advanceHelion, beginHelion, helionBeat, type HelionState } from './helion';

/** The log is the save. Rebuild each checkpoint from legal orders so a
 * damaged save can't inject HTML, arbitrary numbers, or a fictional result. */
export interface Voyage {
  ids: string[];
  states: HelionState[];
}
const key = 'structs.helion.log.v1';
export function trace(ids: unknown): Voyage {
  let state = beginHelion();
  const voyage: Voyage = { ids: [], states: [state] };
  if (!Array.isArray(ids)) return voyage;
  for (const id of ids.slice(0,256)) {
    if (!helionBeat(state).choices.some(choice => choice.id === id)) break;
    state = advanceHelion(state,id);
    voyage.ids.push(id);
    voyage.states.push(state);
  }
  return voyage;
}

export const latest = (run:Voyage) => run.states[run.states.length - 1];
export class FlightLog {
  current = trace([]);
  archive: Voyage[] = [];
  saved = true;

  constructor() {
    try {
      const data = JSON.parse(localStorage.getItem(key) || '{}');
      this.current = trace(data?.orders);
      if (Array.isArray(data?.archive)) {
        this.archive = data.archive.slice(0,8).map(trace).filter((v:Voyage) => !!latest(v).ending);
      }
    } catch { this.saved = false; }
  }
  private save() {
    try {
      localStorage.setItem(key,JSON.stringify({ orders:this.current.ids, archive:this.archive.map(run => run.ids) }));
      this.saved = true;
    } catch { this.saved = false; }
  }
  order(id:string) {
    const before = latest(this.current);
    if (!helionBeat(before).choices.some(c=>c.id===id)) return false;
    const state = advanceHelion(before,id);
    this.current.states.push(state);
    this.current.ids.push(id);
    if (state.ending) this.archive = [this.current,...this.archive].slice(0,8);
    this.save();
    return true;
  }
  start(ids:string[] = []) {
    this.current = trace(ids);
    this.save();
  }
}

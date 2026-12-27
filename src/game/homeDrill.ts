import type { Track } from './landfall';

/** A fictional flight school. No clock, wallet, network or persistent rewards.
 * Each turn compresses a complete operation. */
type Beat = 'build' | 'mine' | 'forge' | 'refine' | 'escort' | 'plot' | 'launch' | 'raid' | 'recall' | 'replay';
interface Order {
  station: Track;
  title: string;
  text: string;
  action: string;
  alternate?: string;
}
export class HomeDrill {
  beat: Beat = 'build';
  sea = false;
  rival = false;
  banked = false;
  caught = false;
  abort = false;
  get rig() { return this.beat !== 'build'; }
  get forge() { return this.rig && this.beat !== 'mine' && this.beat !== 'forge'; }
  get escort() { return this.forge && this.beat !== 'refine' && this.beat !== 'escort'; }
  get out() { return this.beat === 'raid' || this.beat === 'recall'; }
  get done() { return this.beat === 'replay'; }
  get target() { return this.rival ? 'Vesper' : 'Iona'; }
  get ore() {
    const exposed = this.rig && this.beat !== 'mine' && !this.banked && !this.caught ? 1 : 0;
    return exposed + ((this.beat === 'recall' || this.done) && !this.abort ? 1 : 0);
  }
  get order(): Order {
    const turn = (station: Track, title: string, text: string, action: string, alternate?: string) =>
      ({ station, title, text, action, alternate });
    switch (this.beat) {
      case 'build': return turn('mine', 'First light', this.sea ?
        'A vein runs under the bay. Anchor an extractor in Water 1 and leave the ridge free for the forge.' :
        'Place an extractor on the ridge or offshore.',
        'Build on ' + (this.sea ? 'water' : 'land'), this.sea ? 'Try land' : 'Try water');
      case 'mine': return turn('mine', 'Strike the vein', 'Power the rig each day before midnight UTC. We’ll fast-forward three daily puzzles for one ore.', 'Mine 3 days');
      case 'forge': return turn('refine', 'Eyes on the bay', 'One ore in storage. Raiders can take it. Build a refinery on ' +
        (this.sea ? 'Land 1' : 'Water 1') + ' to start making alpha.', 'Build refinery');
      case 'refine': return turn('refine', 'The cost of speed', 'Refine for six days to secure one alpha or leave the ore exposed and sail early. A rival scout just passed overhead.', 'Refine 6 days', 'Risk the ore');
      case 'escort': return turn('depot', 'Answer the call', (this.banked ? 'Alpha secured. ' : 'Ore still exposed. ') +
        'Kestrel needs a wingmate. Fit a Starfighter to cover your Command Ship in space.', 'Fit Starfighter');
      case 'plot': return turn('raid', 'Clear for departure', 'Watch what happens to home when your fleet leaves. Check the route before you commit.', 'Preview flight');
      case 'launch': return turn('raid', this.target + ' in range', this.rival ?
        'Four ore. One fleet already in line. Waiting here leaves home open longer.' :
        'One ore. Their flagship is away and the queue is clear. A short window for a raid.', 'Launch raid', 'Scout ' + (this.rival ? 'Iona' : 'Vesper'));
      case 'raid': return turn('raid', this.rival ? 'A long wait' : 'The shield is down', this.rival ?
        'The latest scan shows just one ore. A raider approaches home. Stay in line or turn back?' :
        'No fleet ahead. Solve the raid puzzle for one ore before their flagship returns.', this.rival ? 'Hold position' : 'Raid Iona', 'Turn back');
      case 'recall': return turn('raid', this.caught ? 'A costly trade' : 'Ore secured', this.caught ?
        'You won one ore at Vesper but lost the one left at home. Your fleet is returning automatically.' :
        'One ore recovered at ' + this.target + '. A successful raid automatically brings your crew home.', 'Watch return');
      case 'replay': return turn('raid', 'Welcome home', (this.abort ? 'You turned back to defend the bay.' :
        'Raid complete at ' + this.target + '.') + ' ' + this.ore + ' ore held · ' + Number(this.banked) +
        ' alpha safe. Try a different route or take command for real.', 'Run again');
    }
  }

  advance(alternate = false) {
    switch (this.beat) {
      case 'build': if (alternate) this.sea = !this.sea; else this.beat = 'mine'; break;
      case 'mine': this.beat = 'forge'; break;
      case 'forge': this.beat = 'refine'; break;
      case 'refine': this.banked = !alternate; this.beat = 'escort'; break;
      case 'escort': this.beat = 'plot'; break;
      case 'plot': this.beat = 'launch'; break;
      case 'launch': if (alternate) this.rival = !this.rival; else this.beat = 'raid'; break;
      case 'raid':
        this.abort = alternate;
        this.caught = !alternate && this.rival && !this.banked;
        this.beat = alternate ? 'replay' : 'recall';
        break;
      case 'recall': this.beat = 'replay'; break;
      case 'replay': Object.assign(this, new HomeDrill()); break;
    }
  }
}

/** One pilot, one selected ship, one open shipyard. Preparation may
 * produce a sale draft. Only a separate review can create an order. */
import { live } from '../../chain/live';
import { pow, type HandoverWork } from '../../pow/pow';
import { challengeHex, hex16, limitFor } from '../../pow/work';
import { wallet } from '../../wallet/wallet';
import { txq } from '../../wallet/queue';
import { checkKey, saleWork, type Actor, type Sale } from './depotData';

export interface Handover {
  selected?:string;
  draft?:{
    key:string;
    control:AbortController;
    ready?:{order:Sale;expires:number};
    error?:string;
  };
}
let serial=0;

export async function prepareSale(
  actor:Actor & {account:number}, ship:string, type:number, signal:AbortSignal, current:()=>boolean,
) {
  const allowed=()=>!signal.aborted && current() && wallet.unlocked && txq.signerHere && pow.settings.enabled &&
    wallet.active?.address===actor.address && wallet.active?.playerId===actor.playerId &&
    wallet.active.index===actor.account;
  if (!allowed()) throw Error('Preparation unavailable');
  const timeout=AbortSignal.timeout(12000);
  const [info]=await Promise.all([
    saleWork(ship,actor.playerId,type,AbortSignal.any?.([timeout,signal]) ?? timeout),
    checkKey(actor,17),
  ]);
  const challenge=challengeHex(info.challenge),work=BigInt(info.work),expires=Number(info.expiresAt);
  const valid=()=>allowed() && live.height>0 && live.height<expires;
  if (!valid() || !challenge || limitFor(work)!==hex16(BigInt(info.limit))) throw Error('Check the ship again');

  const task:HandoverWork={
    id:'handover:'+(++serial),kind:'handover',challenge,work,account:actor.account,
    createdAt:Date.now(),workers:0,rate:0,hashes:0,best:null,status:'idle',start:0,range:0,deadline:0,
  };
  let off:(()=>void)|undefined;
  try {
    pow.prepare(task);
    const order=await new Promise<Sale>((resolve,reject)=>{
      const cancel=()=>reject(Error('Preparation stopped'));
      signal.addEventListener('abort',cancel,{once:true});
      const unwatch=pow.onChange(()=>{
        if (!pow.preparing(task) || !valid()) return cancel();
        if (task.best && pow.solved(task)) resolve({kind:'sell',structId:ship,
          referenceHeight:info.referenceHeight,nonce:task.best.nonce,proof:task.best.hash});
      });
      off=()=>{unwatch();signal.removeEventListener('abort',cancel);};
    });
    return {order,expires};
  } finally {
    off?.();
    pow.stopPreparing(task);
  }
}

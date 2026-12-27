import { confirmBox, toast } from '../../core/dom';
import { comms } from '../../chat/matrix';
import { wallet } from '../../wallet/wallet';
import { empire } from '../../game/empire';
import { postBrief } from '../../ui/watch/chat';

export async function sendChallenge(title: string, url: string, disclosure: string, current: () => boolean) {
  const result = await postBrief({ comms, wallet, empire }, title, url, current, dest =>
    confirmBox('Challenge your guild?', 'Post “' + title + '” as ' + dest.player + ' in ' + dest.alias + ' (' + dest.guild +
      ')? This room may be public. ' + disclosure, 'Post challenge'));
  if (typeof result !== 'string') { toast('Challenge posted to ' + result.alias, 'player'); return true; }
  if (result === 'unavailable') toast('Unlock a commander with a joined guild lobby or copy the link.', 'warn', 4800);
  if (result === 'changed') toast('The player, room or challenge changed. Nothing posted.', 'warn');
  return false;
}

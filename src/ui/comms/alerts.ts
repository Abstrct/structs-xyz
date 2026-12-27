/* Comms alerts, wherever you are in the client: a soft tick for traffic in the room on
 * screen, a ping and a feed entry when someone calls for you (mention or direct message) and
 * no panel shows that room, and a desktop notification when the tab is hidden and the
 * player opted in (Settings → alerts, shared with the raid alerts). */
import { notices, notify } from '../../core/notices';
import { audio } from '../../core/audio';
import { commander } from '../../chain/commander';
import { comms } from '../../chat/matrix';
import type { CommsPanel } from './panel';
import { goTo } from '../../core/nav';

/** The dock and alerts defer to the full screen while mounted. Keep the panel off the boot path. */
export const activeComms: { full: CommsPanel | null } = { full: null };
let opener: (roomId: string) => void = (id) => {
  if (activeComms.full) activeComms.full.openRoom(id); else goTo('/comms/' + encodeURIComponent(id));
};
let started = false;
let lastTick = 0;
let lastPing = 0;

/** The dock registers itself. The default navigates to Comms. */
export function setCommsOpener(fn: (roomId: string) => void) { opener = fn; }

// Retain just the destination, never the message or room history.
function openCall(owner: string, roomId: string) {
  return () => {
    if (comms.me === owner && comms.room(roomId)) opener(roomId);
    else goTo('/comms');
  };
}

export function startCommsAlerts() {
  if (started) return;
  started = true;
  comms.start();
  comms.onMessage((roomId, m, why) => {
    const r = comms.room(roomId);
    if (!r) return;
    const viewing = comms.isViewing(roomId);
    const now = Date.now();
    if (viewing) {
      if (!notices.quiet && now - lastTick > 1500) { lastTick = now; audio.play('tick', 0.6); }
      return;
    }
    const calls = why.mention || why.direct;
    if (comms.chat.muted.has(roomId) && !why.mention) return;
    if (!calls) {
      if (!notices.quiet && comms.anyPanelOpen && now - lastTick > 4000) { lastTick = now; audio.play('tick', 0.35); }
      return;
    }
    const who = comms.nameOf(m.sender, r);
    const text = why.direct ? 'Direct message from ' + who : who + ' mentioned you';
    const run = openCall(comms.me, roomId);
    if (!notices.quiet && now - lastPing > 1500) { lastPing = now; audio.play('ping', 0.6); }
    notify({ source: 'Comms', level: 'attention', key: roomId, text, action: { label: 'Open', run } });
    if (document.hidden && commander.desktopAlerts && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification('Structs · Comms', { body: text, tag: 'structs-comms-' + roomId });
        n.onclick = () => { window.focus(); run(); n.close(); };
      } catch { /* some browsers only notify from a service worker */ }
    }
  });
}

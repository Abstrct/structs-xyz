/* Run from the watch suite in its isolated fresh profile. Hit-test actual
 * controls throughout. The puzzles and the service record work offline. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';
import { sleep } from './cdp.mjs';

const routes = {
  scout: [['departure', 1], ['gaps', 2], ['recall', 0]],
  maker: [['air-cover', 1], ['orbital-feint', 0], ['split-escort', 2]],
  captain: [['refinery', 2], ['window', 0], ['recall', 1]],
};

async function exercise(b) {
  const read = expr => b.evaluate(`(() => {
    const root = document.querySelector('.watch-drill');
    const get = key => root?.querySelector('[data-k="'+key+'"]');
    return (${expr});
  })()`);
  const until = async expr => {
    for (const end = Date.now() + 30000; Date.now() < end; await sleep(90)) {
      const value = await read(expr);
      if (value) return value;
    }
    throw new Error('Watch drill timed out waiting for ' + expr + '\n' + await read('document.body.innerText.slice(0,650)'));
  };
  const service = () => read(`(() => {
    const r = JSON.parse(localStorage.getItem('structs.record.v1') || '{}');
    return { xp: r.xp || 0, ids: (r.missions || []).filter(id => id.startsWith('watch-drill-')),
      fields: (r.missions || []).filter(id => id.startsWith('watch-field-')) };
  })()`);
  const mobile = await read("matchMedia('(pointer: coarse)').matches");
  const press = async key => {
    const q = JSON.stringify(key);
    await until(`!!get(${q}) && !get(${q}).disabled`);
    await read(`get(${q}).scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
    const point = await until(`(() => {
      const el = get(${q});
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return el.contains(document.elementFromPoint(x, y)) && { x, y };
    })()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (const type of ['mousePressed', 'mouseReleased']) {
      await b.send('Input.dispatchMouseEvent', { ...point, type, button: 'left', clickCount: 1 });
    }
  };
  await until('!document.getElementById("boot") && !!window.__structs?.navigate');
  return { read, until, press, service };
}

export async function checkDrills(b) {
  const { read, until, press, service } = await exercise(b);
  const before = await service();
  assert.deepEqual(before.ids, [], 'start drills in a fresh profile');
  const jobs = await read('window.__structs.txq.jobs.length');
  const expected = [];
  for (const [role, deck] of Object.entries(routes)) {
    await read(`void window.__structs.navigate('/watch/${role}/drill')`);
    const field = [0, 1, 2].map(i => `watch-field-${role}-${i}`);
    const marks = field.filter(id => before.fields.includes(id)).length;
    const career = async n => {
      const next = deck[n] ? `watch-drill-${role}-${deck[n][0]}` : field.find(id => !before.fields.includes(id));
      assert.equal(await read('document.querySelector(".gw-career-xp").textContent'), (n + marks) * 40 + ' / 240 XP');
      assert.deepEqual(await read('Array.from(document.querySelectorAll(".gw-group .gw-row b"), b => b.textContent)'), [marks + ' / 3', n + ' / 3']);
      assert.equal(await read('document.querySelector(".gw-marks [aria-current=step]")?.dataset.gwMark || ""'), next || '');
      assert.equal(await read('!document.querySelector(".gw-citation").hidden'), !next);
    };
    for (const [index, [slug, answer]] of deck.entries()) {
      const id = 'watch-drill-' + role + '-' + slug;
      await until(`!!get('${id}-0')`);
      await career(index);
      assert.match(await read('root.querySelector(".wd-career .wd-credit").textContent'), /40 XP on first clear/);
      assert.match(await read('root.innerText'), /local training/i);
      assert.equal(await read('root.scrollWidth <= root.clientWidth + 1'), true, id + ' overflows');
      assert.equal(await read(`Array.from(root.querySelectorAll('button')).every(el => el.offsetHeight >= 44 && el.offsetWidth >= 44)`), true);
      if (index === 0) {
        await press(id + '-' + ((answer + 1) % 3));
        await until(`!!root.querySelector('.wd-footer.retry .wd-msg')?.textContent`);
        assert.deepEqual((await service()).ids, expected, 'a miss cannot earn credit');
        assert.equal(await read(`!!get('drill-next')`), false);
      }
      await press(id + '-' + answer);
      await until(`!!root.querySelector('.wd-footer.success .wd-msg')?.textContent`);
      expected.push(id);
      assert.deepEqual((await service()).ids, expected, id);
      await press(index < deck.length - 1 ? 'drill-next' : 'drill-replay');
    }
    const [slug, answer] = deck[0];
    await until(`!!get('watch-drill-${role}-${slug}-0')`);
    await career(deck.length);
    assert.match(await read('root.querySelector(".wd-career .wd-credit").textContent'), /Already cleared/);
    await press(`watch-drill-${role}-${slug}-${answer}`);
    await until(`!!get('drill-next')`);
    assert.deepEqual((await service()).ids, expected, 'replay must not add a second mark');
    assert.match(await read('root.querySelector(".wd-footer .wd-msg").textContent'), /no XP/);
  }
  assert.equal((await service()).xp - before.xp, expected.length * 40);
  assert.equal(await read('window.__structs.txq.jobs.length'), jobs, 'training queued an order');
  console.log('Guild Watch', expected.length, 'drills and 3 replays passed');
}

/** Requires a fresh profile without patrol progress. Only this tab's Date.now
 * moves across UTC midnight. The production clock is restored even on error. */
export async function checkPatrol(b) {
  const { dailyPatrol, DAY, PATROL_KEY } = await tsImport('../../src/game/watch/patrol.ts', import.meta.url);
  const { read, until, press, service } = await exercise(b);
  const before = await service();
  const ledger = () => read('JSON.parse(localStorage.getItem("' + PATROL_KEY + '") || "{}")');
  assert.deepEqual(await ledger(), {});
  const jobs = await read('window.__structs.txq.jobs.length');
  let total = before.xp;
  const report = async (today, fresh = false) => {
    await until('!!get("patrol-home")');
    assert.equal(await read('!!root.querySelector(".wd-team.earned")'), fresh);
    assert.equal(await read('root.querySelectorAll(".wd-team > span").length'), 3);
    assert.match(await read('root.querySelector(".wd-team").textContent'), /3 stations · 30 XP today/);
    if (fresh && process.env.STUDIO_WATCH_SHOTS) {
      await sleep(320);
      writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/crew-complete-' + await read('innerWidth') + '.jpg', await b.shot('jpeg', 90));
    }
    assert.equal(await read('root.querySelector(".wd-verdict h3").textContent'), today.debrief.verdict);
    assert.equal(await read('root.querySelector(".wd-patrol").lastElementChild.textContent'), today.debrief.assignment);
    assert.equal(await read('root.querySelector(".wd-verdict small").textContent'), today.crew + (today.hold ? ' · Hold confirmed' : ' · Checks met'));
    const lines = await read('Array.from(root.querySelectorAll(".wd-report li"), el => el.textContent)');
    assert.equal(lines.length, 3);
    for (const [i, role] of ['scout', 'maker', 'captain'].entries()) {
      assert.ok(lines[i].includes(today.debrief[role]), 'wrong dispatch for ' + role);
    }
    assert.equal(await read('root.scrollWidth <= root.clientWidth + 1'), true, 'debrief overflows');
    assert.equal(await read('Array.from(root.querySelectorAll("button")).every(el => el.offsetHeight >= 44 && el.offsetWidth >= 44)'), true);
  };
  const win = async (today, role) => {
    const question = today[role], answer = question.calls.findIndex(c => c.correct);
    const key = question.id + '-';
    await until('!!get("' + key + '0")');
    const career = await read('document.querySelector(".gw-career-xp").textContent');
    assert.ok((await read('root.textContent')).includes(today.crew));
    const prior = { scout: 'captain', maker: 'scout', captain: 'maker' }[role];
    const wire = await read('root.querySelector(".wd-signal")?.textContent || ""');
    if ((await ledger())[prior] === today.day) assert.ok(wire.endsWith(today.signal[prior]));
    else assert.equal(wire, '', 'unplayed station sent a briefing');
    assert.ok(await read('root.innerText.toLowerCase().includes("' + today.name.toLowerCase() + '")'));
    assert.equal(await read('root.scrollWidth <= root.clientWidth + 1'), true, key + ' overflows');
    await press(key + ((answer + 1) % 3));
    await until('!!root.querySelector(".wd-footer.retry")');
    assert.equal(await read('!!root.querySelector(".wd-report")'), false, 'the report revealed answers early');
    assert.equal((await service()).xp, total, 'a miss cannot earn credit');
    await press(key + answer);
    await until('!!get("patrol-replay")');
    total += 10;
    assert.equal((await service()).xp, total);
    assert.equal((await ledger())[role], today.day);
    const done = Object.values(await ledger()).filter(day => day === today.day).length;
    if (done === 3) {
      await report(today, true);
      assert.match(await read('root.querySelector(".wd-credit").textContent'), /\+10 XP/);
    } else {
      assert.equal(await read('root.querySelectorAll(".wd-route .done").length'), done);
      assert.equal(await read('!!root.querySelector(".wd-report")'), false);
    }
    await press('patrol-replay');
    await until('!get("patrol-replay")');
    await press(key + answer);
    await until('!!get("patrol-replay")');
    assert.equal((await service()).xp, total, 'a replay earned twice');
    assert.equal(await read('document.querySelector(".gw-career-xp").textContent'), career, 'daily XP inflated career progress');
    assert.equal(await read('!!root.querySelector(".wd-team.earned")'), false, 'replay repeated the award');
    assert.doesNotMatch(await read('root.querySelector(".wd-credit").textContent'), /\+10 XP/);
    assert.equal(await read('root.scrollWidth <= root.clientWidth + 1'), true, key + ' result overflows');
  };
  const midnight = (Math.floor(await read('Date.now()') / DAY) + 1) * DAY;
  const today = dailyPatrol(midnight - 1);
  const tomorrow = dailyPatrol(midnight);
  try {
    await read('window.__watchClock = Date.now, Date.now = () => ' + (midnight - 10000) + ', true');
    await read('void window.__structs.navigate("/watch/scout/patrol")');
    for (const role of ['scout', 'maker', 'captain']) {
      await win(today, role);
      if (role !== 'captain') await press('patrol-next');
    }
    await report(today);
    await press('patrol-hull');
    await until('!!document.querySelector(".gw-design h2")');
    assert.equal(await read('document.querySelector(".gw-design h2").textContent'), today.debrief.hull.label);
    assert.ok(await read('location.pathname.endsWith("/watch/maker/' + today.debrief.layer + '-' + today.debrief.hull.typeId + '")'));
    await read('void window.__structs.navigate("/watch/scout/patrol")');
    await report(today);
    assert.equal((await service()).xp, total, 'viewing the design and returning earned XP');
    await read('Date.now = () => ' + midnight + ', document.dispatchEvent(new Event("visibilitychange"))');
    await until('!get("patrol-home") && root.querySelector(".wd-meter")?.innerText.includes("0 / 3")');
    await read('void window.__structs.navigate("/watch/captain/patrol")');
    await win(tomorrow, 'captain');
    for (const role of ['scout', 'maker']) {
      await press('patrol-next');
      await win(tomorrow, role);
    }
    await report(tomorrow);
    assert.equal(Object.keys(await ledger()).length, 3);
    assert.deepEqual((await service()).ids, before.ids);
    assert.equal(await read('window.__structs.txq.jobs.length'), jobs, 'patrol queued an order');
    console.log('Guild Watch 2 daily debriefs, design review, UTC rollover and replay limits passed');
  } finally {
    await read('Date.now = window.__watchClock, delete window.__watchClock, document.dispatchEvent(new Event("visibilitychange"))');
  }
}

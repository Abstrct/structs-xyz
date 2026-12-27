/** Exercise the live table through browser events and accessible markers only.
 * Start on the exercise campaign. Leave sim-2 selected and the chart centred. */
import assert from 'node:assert/strict';
import { sleep } from './cdp.mjs';

export async function gestures(b, mobile) {
  const read = expr => b.evaluate(`(() => {
    const world = n => document.querySelector('.wt-world[data-world="sim-' + n + '"]');
    const reset = document.querySelector('.wt-recenter');
    const center = el => {
      if (!el?.offsetWidth) return null;
      const r = el.getBoundingClientRect();
      return { x:r.left + r.width / 2, y:r.top + r.height / 2 };
    };
    const hit = el => {
      const p = center(el);
      return p && el.contains(document.elementFromPoint(p.x,p.y)) && p;
    };
    const a = center(world(1)), b = center(world(2));
    const distance = a && b && Math.hypot(a.x - b.x, a.y - b.y);
    return (${expr});
  })()`);
  const wait = async expr => {
    for (const end = Date.now() + 20000; Date.now() < end; await sleep(65)) {
      const result = await read(expr);
      if (result) return result;
    }
    throw Error('War Table gesture stalled on ' + expr + '\n' + b.problems.join('\n'));
  };
  const touch = (type, ...points) => b.send('Input.dispatchTouchEvent', {
    type, touchPoints: points.map((p, id) => ({ ...p, id: id + 1 })),
  });
  const mouse = (type, point) => b.send('Input.dispatchMouseEvent', {
    type, ...point, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  });
  async function press(point, drag) {
    if (mobile) {
      await touch('touchStart', point);
      if (drag) await touch('touchMove', drag);
      await touch('touchEnd');
    } else {
      await mouse('mousePressed', point);
      if (drag) await mouse('mouseMoved', drag);
      await mouse('mouseReleased', drag || point);
    }
  }

  await wait('hit(world(1))');
  await press(await wait('hit(world(2))'));
  const selected = 'world(2)?.getAttribute("aria-pressed") === "true"';
  await wait(selected);
  const origin = await wait('hit(world(1))');
  const span = await wait('distance');
  const recenter = async () => {
    await press(await wait('hit(reset)'));
    await wait('reset?.hidden');
    const point = await wait('hit(world(1))');
    assert.ok(Math.hypot(point.x - origin.x, point.y - origin.y) <= 1, 'Return to the original map position');
    assert.ok(Math.abs(await read('distance') - span) <= 1, 'Restore the original map scale');
    assert.ok(await read(selected), 'A gesture must not activate another world');
  };

  // Start the drag on a different planet to catch accidental click-through.
  await press(origin, { x: origin.x + 37, y: origin.y + 19 });
  await wait('hit(reset)');
  const moved = await read('a');
  assert.ok(moved.x - origin.x > 25 && moved.y - origin.y > 12, 'Pan follows the pointer');
  await recenter();

  const { x, y } = await wait('center(document.querySelector(".wt-chart"))');
  if (mobile) {
    const pinch = (event, gap) => touch(event, { x: x - gap, y }, { x: x + gap, y });
    await pinch('touchStart', 35);
    await pinch('touchMove', 47);
    await pinch('touchMove', 68);
    await touch('touchEnd');
  } else {
    await b.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: -250 });
  }
  await wait('distance > ' + span * 1.25);
  await recenter();
}

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BOARD, MINI, TODAY, YESTERDAY, frameOf, heightAt, heightOf, miniOf, originOf, pageAt, promiseOf, samplesOf, storyOf } from '../welcome/line.ts';
import { pagesOf } from '../welcome/record.ts';

const ROOMS = {
  design: { width: 390, height: 844, top: 32, bottom: 0, scale: 1 },
  small: { width: 360, height: 640, top: 24, bottom: 0, scale: 1 },
  narrow: { width: 320, height: 640, top: 24, bottom: 24, scale: 1.3 },
  large: { width: 390, height: 844, top: 32, bottom: 24, scale: 1.3 },
  tall: { width: 412, height: 915, top: 48, bottom: 24, scale: 1 },
};
const EDITIONS = [true, false].flatMap((isAndroid) => [true, false].flatMap((hasAccount) => [true, false].map((isAgain) => ({ isAndroid, hasAccount, isAgain }))));
const near = (actual: number, expected: number, slack = 0.01) => assert.ok(Math.abs(actual - expected) <= slack, `${actual} is not ${expected}`);
const everywhere = (check: (story: ReturnType<typeof storyOf>, frame: ReturnType<typeof frameOf>) => void) => {
  for (const room of Object.values(ROOMS)) for (const edition of EDITIONS) { const frame = frameOf(room); check(storyOf(pagesOf(edition), frame), frame); }
};

test('the design phone has the measures of the design', () => {
  const frame = frameOf(ROOMS.design);
  assert.deepEqual([frame.bar, frame.head, frame.title, frame.note, frame.foot, frame.card, frame.next], [36, 92, 34, 17, 16, 76, 72]);
  near(frame.k, 1);
  near(frame.ribbon, 326.4, 0.1);
});

test('the board always fits between the words and the card', () => {
  for (const room of Object.values(ROOMS)) {
    const { k, art, head, titleLine, noteLine, foot, card, height, width, page, title, note } = frameOf(room);
    assert.ok(k > 0.5 && BOARD.width * k <= width + 0.01);
    assert.ok(art >= head + 2 * titleLine + noteLine && art + BOARD.height * k <= height - foot - card);
    near(page * k, width);
    assert.ok(title * 9.1 <= width - 43 && note * 15.9 <= width - 43);
  }
});

test('the line only runs to the right and never jumps', () => {
  everywhere(({ line }, { page }) => {
    for (let index = 1; index < line.length; index++) {
      const [[ax, ay], [bx, by]] = [line[index - 1], line[index]];
      assert.ok(bx >= ax - 1e-9, `back at ${index}`);
      assert.ok(Math.abs(by - ay) < 260, `a jump at ${index}`);
    }
    assert.ok(line.every(([x]) => x > 0 && x < 10 * page));
  });
});

test('the end of the line is on its own page, one page after the other', () => {
  everywhere(({ pages, spots, line }, frame) => {
    spots.forEach((spot, at) => {
      assert.ok(spot > at * frame.page && spot < (at + 1) * frame.page, `${pages[at]} at ${spot}`);
      assert.ok(at === 0 || spot > spots[at - 1]);
      const y = heightAt(line, spot);
      assert.ok(pages[at] === 'start' || (y > 0 && y < BOARD.height), `${pages[at]} at the height of ${y}`);
    });
  });
});

test('every page draws the line from edge to edge, so the pieces meet', () => {
  everywhere(({ tiles, line }, { page }) => {
    tiles.forEach(({ line: path, later, box }, at) => {
      const numbers = `${path}${later}`.match(/-?\d+(\.\d+)?/g)!.map(Number);
      const xs = numbers.filter((_, index) => index % 2 === 0);
      const last = line[line.length - 1][0];
      assert.ok(at === 0 || Math.min(...xs) <= at * page + 0.1, `page ${at} starts at ${Math.min(...xs)}`);
      assert.ok(Math.max(...xs) >= Math.min((at + 1) * page, last) - 0.1, `page ${at} ends at ${Math.max(...xs)}`);
      // Small enough to be a picture on any phone.
      assert.ok(box.height > 0 && box.height < 700, `page ${at} is ${box.height} high`);
      for (let x = box.x + 1; x < box.x + box.width; x += 3) {
        if (x < line[0][0] || x > last) continue;
        const y = heightAt(line, x);
        assert.ok(y >= box.y && y <= box.y + box.height, `the line leaves its picture at ${x}`);
      }
    });
  });
});

test('the line on the first page ends at a ticked today', () => {
  const frame = frameOf(ROOMS.design);
  const { line, spots } = storyOf(pagesOf(EDITIONS[1]), frame);
  near(spots[0], originOf(0, frame) + TODAY.x);
  near(heightAt(line, spots[0]), heightOf(TODAY.done));
  near(heightAt(line, originOf(0, frame) + YESTERDAY[0]), YESTERDAY[1]);
});

test('the samples for the dot rise and give the line back', () => {
  everywhere(({ line }, { k }) => {
    const { inputRange, outputRange } = samplesOf(line, k);
    assert.equal(inputRange.length, outputRange.length);
    assert.ok(inputRange.every((x, index) => index === 0 || x > inputRange[index - 1]));
    const at = Math.floor(inputRange.length / 2);
    near(outputRange[at], heightAt(line, inputRange[at] / k) * k, 0.01);
  });
});

test('the water follows the line, and lies level beyond its page', () => {
  const frame = frameOf(ROOMS.design);
  const { water, ground } = storyOf(pagesOf(EDITIONS[0]), frame);
  assert.ok(water && ground);
  assert.ok(water.box.height < 90, `${water.box.height}`);
  assert.ok(ground.box.width >= 2 * frame.page - 20);
  assert.equal(storyOf(['goal', 'start'], frame).water, null);
});

test('a tap on the small line finds the nearest page', () => {
  everywhere((story) => {
    const mini = miniOf(story);
    story.spots.forEach((spot, at) => assert.equal(pageAt(story, mini, mini.x(spot)), at));
    assert.equal(pageAt(story, mini, 0), 0);
    assert.equal(pageAt(story, mini, MINI.width), story.pages.length - 1);
  });
});

test('the picks climb by five each and stay on the paper', () => {
  for (const room of Object.values(ROOMS)) {
    const frame = frameOf(room);
    assert.deepEqual(promiseOf(0, frame), []);
    for (const picked of [1, 3, 6, 20]) {
      const points = promiseOf(picked, frame);
      assert.equal(points.length, picked + 1);
      const [x, y] = points[picked];
      assert.ok(x < frame.width - 60 && y > 10, `${picked} picks end at ${x}, ${y}`);
    }
  }
});

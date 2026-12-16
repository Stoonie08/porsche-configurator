import assert from "node:assert/strict";
import test from "node:test";
import { createTouchMotion } from "../src/touch_motion.js";

test("loading, taps and isolated slow frames keep full detail", () => {
  const motion = createTouchMotion();
  for (const t of [0, 60, 120]) assert.equal(motion.reduceEffects(t, true), false);
  for (const t of [200, 240, 256, 300, 316]) {
    motion.move(t);
    assert.equal(motion.reduceEffects(t, true), false);
  }
});

test("slow drags simplify after two slow frames and recover after 200 ms of rest", () => {
  const motion = createTouchMotion();
  for (const t of [0, 40, 80, 96]) {
    motion.move(t);
    assert.equal(motion.reduceEffects(t, true), t >= 80);
  }
  assert.equal(motion.reduceEffects(295, false), true);
  assert.equal(motion.reduceEffects(296, false), false);
});

test("a pause or interruption clears reduced detail for the next gesture", () => {
  const motion = createTouchMotion();
  motion.move(0);
  motion.reduceEffects(0, true);
  motion.reduceEffects(45, true);
  assert.equal(motion.reduceEffects(90, true), true);
  motion.reset();
  assert.equal(motion.reduceEffects(91, false), false);
  motion.move(100);
  motion.reduceEffects(100, true);
  motion.reduceEffects(145, true);
  assert.equal(motion.reduceEffects(190, true), true);
  motion.move(500);
  assert.equal(motion.reduceEffects(500, true), false);
});

test("a continuing pinch survives frames longer than the idle timeout", () => {
  const motion = createTouchMotion();
  for (const t of [0, 434, 868]) {
    motion.move(t);
    assert.equal(motion.reduceEffects(t, true), t === 868);
  }
  assert.equal(motion.reduceEffects(1068, false), false);
});

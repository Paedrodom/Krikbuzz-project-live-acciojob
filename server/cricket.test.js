import test from 'node:test';
import assert from 'node:assert';
import { points, nextBall } from './cricket.js';

test('10 for the right bucket, 3 for the one next to it', () => {
  assert.equal(points('6-10', 8), 10);
  assert.equal(points('0-5', 8), 3);
  assert.equal(points('0-5', 14), 0);
});

test('a wide adds a run but not a legal ball', () => {
  const ball = nextBall(null, () => 0.99);
  assert.equal(ball.total, 1);
  assert.equal(ball.legal, 0);
});

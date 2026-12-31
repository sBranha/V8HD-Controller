'use strict';
const test = require('node:test'), assert = require('node:assert');
const { createPinGate } = require('../src/pin-gate');
test('a blank PIN or the same old one over and over doesn’t lock anybody out', () => { const g = createPinGate(() => '2468'); for (let i = 0; i < 40; i++) { assert.equal(g.ok('a', ''), false); assert.equal(g.ok('a', '1111'), false); } assert.equal(g.wait('a'), 0); assert.equal(g.ok('a', '2468'), true); });
test('guessing does: five different ones, then 30 seconds, and only for that place', () => { let t = 1000; const g = createPinGate(() => '2468', () => t); for (const p of ['1', '2', '3', '4', '5']) assert.equal(g.ok('a', p), false); assert.equal(g.wait('a'), 30); assert.equal(g.ok('a', '2468'), false); assert.equal(g.ok('b', '2468'), true); t += 30001; assert.equal(g.wait('a'), 0); assert.equal(g.ok('a', '6'), false); assert.equal(g.wait('a'), 0); assert.equal(g.ok('a', '2468'), true); });
test('no PIN set: everybody’s in', () => assert.equal(createPinGate(() => '').ok('a', ''), true));

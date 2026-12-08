import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDeck, deal, evaluateHigh, evaluateLow, compare, splitHand, houseWay, settle, placeChip } from './engine.mjs';

const card = (rank, suit = 0) => ({ id: `${rank}-${suit}`, rank, suit });
const joker = { id: 'joker', rank: 15, suit: 4 };

test('53-card deck, a single joker, and two disjoint seven-card deals', () => {
  const deck = makeDeck();
  assert.equal(deck.length, 53);
  assert.equal(new Set(deck.map(c => c.id)).size, 53);
  const hands = deal(limit => limit - 1);
  assert.equal(new Set([...hands.player, ...hands.dealer].map(c => c.id)).size, 14);
});

test('five-card categories and kicker ordering', () => {
  const ranks = [
    [card(14), card(12,1), card(9,2), card(7,3), card(3)],
    [card(8), card(8,1), card(14,2), card(9,3), card(3)],
    [card(8), card(8,1), card(3,2), card(3,3), card(14)],
    [card(8), card(8,1), card(8,2), card(9,3), card(3)],
    [card(6), card(7,1), card(8,2), card(9,3), card(10)],
    [card(2), card(5), card(8), card(10), card(13)],
    [card(8), card(8,1), card(8,2), card(3,3), card(3)],
    [card(8), card(8,1), card(8,2), card(8,3), card(3)],
    [card(6), card(7), card(8), card(9), card(10)],
    [card(14), card(14,1), card(14,2), card(14,3), joker]
  ].map(evaluateHigh);
  ranks.forEach((value, i) => assert.equal(value[0], i));
  for (let i = 1; i < ranks.length; i++) assert.equal(compare(ranks[i], ranks[i - 1]), 1);
  assert.equal(compare(evaluateLow([card(14),card(13)]), evaluateLow([card(14,1),card(12)])), 1);
});

test('Pai Gow wheel is second-highest straight, behind royal and ahead of king-high', () => {
  const royal = [14,13,12,11,10].map((r,i) => card(r, i % 4));
  const wheel = [14,2,3,4,5].map((r,i) => card(r, i % 4));
  const king = [13,12,11,10,9].map((r,i) => card(r, i % 4));
  assert.equal(compare(evaluateHigh(royal), evaluateHigh(wheel)), 1);
  assert.equal(compare(evaluateHigh(wheel), evaluateHigh(king)), 1);
});

test('joker completes straights and flushes but cannot impersonate a non-ace for trips or a full house', () => {
  assert.equal(evaluateHigh([card(6),card(7,1),card(8,2),card(9,3),joker])[0], 4);
  assert.equal(evaluateHigh([card(2,1),card(5,1),card(9,1),card(12,1),joker])[0], 5);
  assert.equal(evaluateHigh([card(9),card(9,1),card(4,2),card(7,3),joker])[0], 1);
  assert.equal(evaluateHigh([card(9),card(9,1),card(4,2),card(4,3),joker])[0], 2);
  assert.deepEqual(evaluateLow([card(14), joker]), [1,14]);
});

test('fouled splits, invalid card selection, and duplicated low cards are rejected', () => {
  const cards = [card(14),card(14,1),card(12),card(11,1),card(9,2),card(7,3),card(2)];
  assert.equal(splitHand(cards, [cards[0].id,cards[1].id]).valid, false);
  assert.throws(() => splitHand(cards, [cards[0].id,cards[0].id]));
  assert.throws(() => splitHand(cards, ['wrong','other']));
});

test('ties go to dealer; split results push; win deducts exactly 5% commission', () => {
  const mk = (low, high) => ({ valid:true, lowValue:low, highValue:high });
  const dealer = mk([0,13,10], [1,8,14,9,3]);
  assert.equal(settle(dealer,dealer,100).outcome, 'loss');
  assert.deepEqual(settle(mk([0,14,10],[1,9,14,8,3]), dealer, 100), {
    outcome:'win', low:1, high:1, commission:5, credit:195, net:95
  });
  assert.equal(settle(mk([0,14,10],[1,7,14,9,3]), dealer, 2500).credit, 2500);
  assert.equal(settle(mk([0,12,10],[1,7,14,9,3]), dealer, 10000).credit, 0);
});

test('betting uses integer cents, rejects overdrafts, and preserves total funds', () => {
  assert.deepEqual(placeChip(10000,0,2500), {wallet:7500,wager:2500});
  assert.throws(() => placeChip(100,0,200));
  assert.throws(() => placeChip(100.5,0,100));
  let wallet = 10000, wager = 0;
  for (const chip of [100,200,500,1000,2500]) ({wallet,wager} = placeChip(wallet,wager,chip));
  assert.equal(wallet + wager, 10000);
});

test('House Way always finds a legal 2/5 partition; results ignore original card order', () => {
  for (let trial = 0; trial < 250; trial++) {
    const cards = deal().dealer;
    const split = houseWay(cards);
    assert.equal(split.valid, true);
    assert.equal(new Set([...split.low,...split.high].map(c => c.id)).size, 7);
    const reversed = houseWay([...cards].reverse());
    assert.deepEqual(reversed.lowValue,split.lowValue);
    assert.deepEqual(reversed.highValue,split.highValue);
  }
});

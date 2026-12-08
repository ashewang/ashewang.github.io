import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDeck, houseWay } from './engine.mjs';
import { evaluateSideBets, settleSideBets } from './side-bets.mjs';
import { createSession, addSeatBet, setSeatBet, undoSeatBet, setSideBet, startRound, selectLow, confirmSeat, finishRound, totalWager, nextRound, repeatBets, restoreSession, serializeSession } from './session.mjs';
const deck = new Map(makeDeck().map(card => [card.id, card]));
const cards = ids => ids.split(' ').map(id => { assert(deck.has(id), id); return deck.get(id); });

test('Fortune recognizes seven-card naturals, royal match, wild straight flush and five aces', () => {
  for (const [ids, odds] of [
    ['3-0 4-0 5-0 6-0 7-0 8-0 9-0', 8000],
    ['14-0 2-0 3-0 4-0 5-0 6-0 7-0', 8000],
    ['10-0 11-0 12-0 13-0 14-0 13-1 12-1', 2000],
    ['10-0 joker 12-0 13-0 14-0 13-1 12-1', 2000],
    ['2-0 3-0 4-0 5-0 6-0 7-0 joker', 1000],
    ['14-0 14-1 14-2 14-3 joker 7-1 6-3', 400],
    ['10-0 11-0 12-0 13-0 14-0 2-1 4-2', 150],
    ['2-0 3-0 4-0 5-0 6-0 12-1 13-2', 50],
    ['2-0 2-1 2-2 2-3 4-1 8-2 13-3', 25],
    ['2-0 2-1 2-2 4-0 4-1 8-2 13-3', 5],
    ['2-0 4-0 6-0 8-0 10-0 12-1 13-2', 4],
    ['2-0 2-1 2-2 3-0 4-1 5-2 6-3', 3],
    ['2-0 3-1 4-2 5-3 6-0 9-1 13-2', 2],
    ['2-0 2-1 4-2 4-3 8-0 8-1 13-2', -1]
  ]) assert.equal(evaluateSideBets(cards(ids)).fortune.odds, odds, ids);
  assert.equal(evaluateSideBets(cards('3-0 4-0 5-0 6-0 7-0 8-0 9-0')).insurance.odds, -1);
  assert.equal(evaluateSideBets(cards('10-0 11-0 12-0 13-0 14-0 13-1 12-2')).fortune.odds, 150, 'royal match must be suited');
});

test('insurance requires seven singletons with no possible five-card straight or flush', () => {
  for (const [high, odds] of [[9,100],[10,40],[11,10],[12,7],[13,6],[14,3]]) {
    const hand = cards(high === 14 ? '14-0 9-1 8-2 7-3 5-0 3-1 2-2' : `${high}-0 8-1 7-2 5-3 4-0 3-1 2-2`);
    assert.equal(evaluateSideBets(hand).insurance.odds, odds);
    assert.equal(evaluateSideBets([...hand].reverse()).insurance.odds, odds);
  }
  for (const ids of ['14-0 8-1 7-2 5-3 4-0 3-1 2-2', '9-0 9-1 7-2 5-3 4-0 3-1 2-2', '9-0 8-1 7-2 6-3 5-0 3-1 2-2', '14-0 10-0 7-0 5-0 2-0 9-1 3-2', 'joker 14-0 7-2 5-3 4-0 3-1 2-2']) assert.equal(evaluateSideBets(cards(ids)).insurance.odds, -1, ids);
  const result = settleSideBets(cards('9-0 8-1 7-2 5-3 4-0 3-1 2-2'), { fortune: 101, insurance: 101 });
  assert.equal(result.insurance.credit, 10201); assert.equal(result.insurance.net, 10100); assert.equal(result.fortune.net, -101);
});

test('side wagers reserve cents, reject overdrafts and locked rounds, and remain independent when the main wager is removed', () => {
  let s = addSeatBet(createSession(1000), 1, 500);
  assert.equal(setSideBet(s, 2, 'fortune', 100).seats[1].sideBets.fortune, 100);
  s = setSideBet(s, 1, 'fortune', 100); s = setSideBet(s, 1, 'insurance', 200);
  assert.equal(s.wallet, 200); assert.equal(totalWager(s), 800);
  const before = serializeSession(s);
  for (const [kind, amount] of [['fortune', 10001], ['insurance', 99], ['unknown', 100], ['fortune', 500]]) assert.throws(() => setSideBet(s, 1, kind, amount));
  assert.equal(serializeSession(s), before);
  assert.equal(undoSeatBet(s, 1).wallet, 700); assert.equal(totalWager(setSeatBet(s, 1, 0)), 300);
  assert.deepEqual(undoSeatBet(s, 1).seats[0].sideBets, { fortune: 100, insurance: 200 });
  const dealt = startRound(s); assert.throws(() => setSideBet(dealt, 1, 'fortune', 0));
  assert.deepEqual(restoreSession(serializeSession(dealt)), dealt);
});

test('main loss and insurance win settle independently, survive revealing/settled reload and rebet exactly once', () => {
  let s = addSeatBet(createSession(), 1, 500);
  s = setSideBet(s, 1, 'fortune', 100); s = setSideBet(s, 1, 'insurance', 100); s = startRound(s);
  s.seats[0].cards = cards('9-0 8-1 7-2 5-3 4-0 3-1 2-2');
  s.dealer = cards('14-0 13-0 12-0 11-0 10-0 14-1 13-1');
  s = selectLow(s, 1, houseWay(s.seats[0].cards).low.map(card => card.id)); s = confirmSeat(s, 1); s.phase = 'revealing';
  s = finishRound(restoreSession(serializeSession(s)));
  assert.equal(s.seats[0].result.outcome, 'loss'); assert.equal(s.result.outcome, 'win');
  assert.equal(s.result.sideNet, 9900); assert.equal(s.result.net, 9400); assert.equal(s.wallet, 109400); assert.equal(s.stats.loss, 1);
  const restored = restoreSession(serializeSession(s)); assert.equal(restored.wallet, 109400); assert.equal(finishRound(restored), restored);
  const rebet = repeatBets(nextRound(s)); assert.equal(totalWager(rebet), 700); assert.equal(rebet.wallet, 108700); assert.deepEqual(rebet.seats[0].sideBets, { fortune: 100, insurance: 100 });
  const old = JSON.parse(serializeSession(s)); for (const seat of old.seats) { delete seat.sideBets; delete seat.lastSideBets; delete seat.sideResult; delete seat.sideUndo; }
  assert.equal(restoreSession(old).wallet, s.wallet); assert.equal(restoreSession(old).seats[0].sideBets.fortune, 0);
  const corrupt = JSON.parse(serializeSession(s)); corrupt.seats[1].sideBets.fortune = 100; assert.equal(restoreSession(corrupt), null);
});

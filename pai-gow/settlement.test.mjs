import { test } from 'node:test';
import assert from 'node:assert/strict';
import { houseWay } from './engine.mjs';
import { createSession, setSeatBet, setSideBet, startRound, selectLow, allReady, finishRound, serializeSession, restoreSession } from './session.mjs';
import { REVEAL_SPEEDS, settlementSteps, settlementProgress } from './settlement.mjs';

function arranged() {
  let state = createSession();
  for (const id of [1,2,3]) {
    state = setSeatBet(state, id, id * 500); state = setSideBet(state, id, 'fortune', 100); state = setSideBet(state, id, 'insurance', 100);
  }
  state = startRound(state);
  for (const id of [1,2,3]) state = selectLow(state, id, houseWay(state.seats[id-1].cards).low.map(card => card.id));
  return state;
}

test('valid splits alone enable the whole-table reveal without individual confirmations', () => {
  let state = arranged(); assert(allReady(state));
  const legacy = JSON.parse(serializeSession(state)); for (const seat of legacy.seats) seat.ready = false;
  assert(allReady(restoreSession(legacy)), 'valid old saves do not need old confirmation flags');
  state = selectLow(state, 2, []); assert.equal(allReady(state), false); assert.throws(() => finishRound(state));
  state = selectLow(state, 2, houseWay(state.seats[1].cards).low.map(card => card.id)); assert(allReady(state));
});
test('receipts advance seat by seat and main, Fortune, insurance within each seat; net includes commission', () => {
  const state = finishRound(arranged()), steps = settlementSteps(state);
  assert.deepEqual(steps.map(step => step.key), ['1:main','1:fortune','1:insurance','2:main','2:fortune','2:insurance','3:main','3:fortune','3:insurance']);
  const completed = new Set(); let previousCredit = 0;
  for (const step of steps) {
    completed.add(step.key); const progress = settlementProgress(steps, completed);
    assert.equal(progress.credit - previousCredit, step.credit); previousCredit = progress.credit;
    assert.equal(progress.seats.get(step.seatId).net, steps.filter(item => item.seatId === step.seatId && completed.has(item.key)).reduce((sum,item) => sum + item.net,0));
    completed.add(step.key); assert.equal(settlementProgress(steps,completed).credit, progress.credit);
  }
  const total = settlementProgress(steps, completed); assert.equal(total.credit,state.result.credit); assert.equal(total.net,state.result.net);
  for (const seat of state.seats) assert.equal(total.seats.get(seat.id).net,seat.result.net);
});
test('fast and slow timing keep identical ledger receipts and make slow steps longer', () => {
  for (const key of Object.keys(REVEAL_SPEEDS.fast)) assert(REVEAL_SPEEDS.slow[key] > REVEAL_SPEEDS.fast[key]);
  const state = arranged(); const wallet = state.wallet, raw = serializeSession(state), preview = finishRound(state);
  settlementProgress(settlementSteps(preview),new Set(['1:main']));
  assert.equal(state.wallet,wallet); assert.equal(serializeSession(state),raw);
  const recovering = { ...state,phase:'revealing' }, settled = finishRound(restoreSession(serializeSession(recovering)));
  assert.equal(settled.wallet,preview.wallet); assert.equal(finishRound(settled),settled);
});

test('a $1 full-house Bonus reports 5:1 net profit and returns $6 including stake', async () => {
  const { makeDeck } = await import('./engine.mjs');
  const { settleSideBets } = await import('./side-bets.mjs');
  const deck = new Map(makeDeck().map(card => [card.id,card]));
  const sideResult = settleSideBets('2-0 2-1 2-2 4-0 4-1 8-2 13-3'.split(' ').map(id => deck.get(id)), { fortune:100,insurance:0 });
  assert.equal(sideResult.fortune.odds,5); assert.equal(sideResult.fortune.net,500); assert.equal(sideResult.fortune.credit,600);
  const steps = settlementSteps({seats:[{id:1,wager:0,result:{mainCredit:0,mainNet:0},sideResult}]});
  assert.equal(steps[0].label,'Bonus'); assert(steps[0].detail.includes('葫芦')); assert(steps[0].detail.includes('5:1'));
  assert.equal(steps[0].net,500);
});

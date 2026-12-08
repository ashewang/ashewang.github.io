import { test } from 'node:test';
import assert from 'node:assert/strict';
import { houseWay } from './engine.mjs';
import { createSession, setSeatBet, setSideBet, addSeatBet, startRound, selectLow, confirmSeat, finishRound, allReady, activeSeats, totalWager, changeTableWager, changeTableWagers, serializeSession, restoreSession } from './session.mjs';

function settledTable() {
  let state = createSession();
  for (const id of [1, 2, 3]) { state = addSeatBet(state, id, 1000); state = setSideBet(state, id, 'fortune', 100); }
  state = startRound(state);
  for (const id of [1, 2, 3]) { state = selectLow(state, id, houseWay(state.seats[id - 1].cards).low.map(card => card.id)); state = confirmSeat(state, id); }
  return finishRound(state);
}

test('adding a chip after settlement retains and re-reserves all other positions and side bets', () => {
  const state = settledTable(), before = serializeSession(state);
  const main = changeTableWager(state, 1, 'main', 1100);
  assert.equal(main.phase, 'betting'); assert.deepEqual(main.seats.map(seat => seat.wager), [1100, 1000, 1000]);
  assert.deepEqual(main.seats.map(seat => seat.sideBets.fortune), [100, 100, 100]);
  assert.deepEqual(main.seats[0].undo, [1000, 100]); assert.deepEqual(main.seats[1].undo, [1000]);
  assert.equal(main.wallet, state.wallet - 3400);
  const side = changeTableWager(state, 2, 'fortune', 200);
  assert.deepEqual(side.seats.map(seat => seat.wager), [1000, 1000, 1000]); assert.deepEqual(side.seats.map(seat => seat.sideBets.fortune), [100, 200, 100]);
  assert.deepEqual(side.seats[1].sideUndo.fortune, [100, 100]); assert.equal(side.wallet, state.wallet - 3400);
  assert.equal(serializeSession(state), before); assert.deepEqual(restoreSession(serializeSession(side)), side);
});

test('taking chips back changes only the selected wager and retains earlier physical chips', () => {
  let state = addSeatBet(createSession(), 1, 500);
  state = addSeatBet(state, 1, 100); state = setSideBet(state, 1, 'fortune', 200); state = setSideBet(state, 1, 'insurance', 300); state = addSeatBet(state, 2, 1000);
  const total = state.wallet + totalWager(state);
  state = changeTableWager(state, 1, 'main', 500); assert.deepEqual(state.seats[0].undo, [500]); assert.equal(state.seats[1].wager, 1000);
  state = changeTableWager(state, 1, 'main', 0); assert.deepEqual(state.seats[0].sideBets, { fortune: 200, insurance: 300 });
  state = changeTableWager(state, 1, 'fortune', 0); assert.equal(state.seats[0].sideBets.insurance, 300);
  assert.equal(state.wallet + totalWager(state), total); assert.deepEqual(restoreSession(serializeSession(state)), state);
});

test('unaffordable retained-table edits are atomic; one multi-field reduction can make a table affordable', () => {
  const state = settledTable(); state.wallet = 300;
  const before = serializeSession(state);
  assert.throws(() => changeTableWager(state, 1, 'main', 0)); assert.equal(serializeSession(state), before);
  const next = changeTableWagers(state, [1, 2, 3].map(seatId => ({ seatId, kind: 'main', amount: 0 })));
  assert.equal(totalWager(next), 300); assert.equal(next.wallet, 0); assert.equal(state.wallet, 300);
  assert.deepEqual(next.seats.map(seat => seat.sideBets.fortune), [100, 100, 100]);
});

test('side bets can be placed first or alone, are automatically set, and settle without inventing main-game wins', () => {
  let state = setSideBet(createSession(), 1, 'fortune', 100); state = setSideBet(state, 3, 'insurance', 200);
  assert.equal(state.wallet, 99700); state = startRound(state);
  assert.deepEqual(activeSeats(state).map(seat => seat.id), [1, 3]); assert(allReady(state));
  assert.deepEqual(state.seats.map(seat => seat.cards.length), [7, 0, 7]);
  assert.equal(new Set([...state.dealer, ...state.seats.flatMap(seat => seat.cards)].map(card => card.id)).size, 21);
  state = restoreSession(serializeSession(state)); assert(state); state = finishRound(state);
  assert.deepEqual(state.stats, { win: 0, push: 0, loss: 0 }); assert.equal(state.result.mainNet, 0);
  assert.equal(state.wallet, 99700 + state.result.sideCredit); assert.equal(state.result.net, state.result.sideNet);
  assert.equal(finishRound(state), state); assert.equal(restoreSession(serializeSession(state)).wallet, state.wallet);
});

test('mixed main and side-only positions wait for the main set and keep chip history on reload', () => {
  let state = setSideBet(createSession(), 1, 'fortune', 100); state = setSideBet(state, 1, 'fortune', 300); state = setSeatBet(state, 2, 500); state = startRound(state);
  assert.equal(state.activeSeat, 2); assert(state.seats[0].ready); assert.equal(allReady(state), false);
  state = selectLow(state, 2, houseWay(state.seats[1].cards).low.map(card => card.id)); state = confirmSeat(state, 2); state = finishRound(state);
  assert.equal(Object.values(state.stats).reduce((a, b) => a + b, 0), 1);
  const raw = JSON.parse(serializeSession(state)); delete raw.seats[0].sideUndo;
  const restored = restoreSession(raw); assert(restored); assert.deepEqual(restored.seats[0].sideUndo.fortune, [300]); assert.equal(restored.wallet, state.wallet);
  const corrupt = JSON.parse(serializeSession(state)); corrupt.seats[0].sideUndo.fortune = [100]; assert.equal(restoreSession(corrupt), null);
});

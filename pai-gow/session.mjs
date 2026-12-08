import { makeDeck, dealTable, sortCards, splitHand, houseWay, settle, placeChip } from './engine.mjs';

import { SIDE_BETS, sideWager, settleSideBets } from './side-bets.mjs';

export const SEAT_IDS = [1, 2, 3];
const phases = ['betting', 'arranging', 'revealing', 'settled'];
const deckById = new Map(makeDeck().map(card => [card.id, card]));
const isMoney = value => Number.isSafeInteger(value) && value >= 0;
const emptySides = () => ({ fortune: 0, insurance: 0 });
const blankSeat = id => ({ id, wager: 0, lastBet: id === 1 ? 500 : 0, sideBets: emptySides(), lastSideBets: emptySides(), sideUndo: { fortune: [], insurance: [] }, sideResult: null, undo: [], cards: [], lowIds: [], ready: false, result: null });

export function createSession(initial = 100000, mode = 'hidden', sound = false) {
  if (!isMoney(initial) || !initial) throw new Error('起始后手无效');
  return { version: 2, initial, wallet: initial, mode, sound, activeSeat: 1, round: 1, roundsPlayed: 0, phase: 'betting', dealer: [], seats: SEAT_IDS.map(blankSeat), result: null, history: [], stats: { win: 0, push: 0, loss: 0 } };
}

export const activeSeats = state => state.seats.filter(seat => seat.wager > 0 || sideWager(seat) > 0);
export const wagerAt = (seat, kind = 'main') => kind === 'main' ? seat.wager : seat.sideBets[kind];
export const totalWager = state => state.seats.reduce((sum, seat) => sum + seat.wager + sideWager(seat), 0);
export const seatSplit = seat => seat.cards.length === 7 && seat.lowIds.length === 2 ? splitHand(seat.cards, seat.lowIds) : null;
export const allReady = state => activeSeats(state).length > 0 && activeSeats(state).every(seat => seatSplit(seat)?.valid);

export function parseBetAmount(value) {
  const text = String(value).trim().replace(/^\$/, '');
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) throw new Error('请输入金额，最多保留两位小数');
  const [whole, fraction = ''] = text.replaceAll(',', '').split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!isMoney(cents) || (cents !== 0 && cents < 100)) throw new Error('下注至少 $1，最多保留两位小数');
  return cents;
}

function requireBetting(state) {
  if (state.phase !== 'betting') throw new Error('本轮发牌后不能更改下注');
}

function chipHistory(history, amount) {
  const next = [...history];
  const previous = next.reduce((sum, chip) => sum + chip, 0);
  if (amount > previous) next.push(amount - previous);
  let remove = Math.max(0, previous - amount);
  while (remove && next.length) {
    const chip = next.pop(), taken = Math.min(chip, remove);
    if (chip > taken) next.push(chip - taken);
    remove -= taken;
  }
  return next;
}

// An edit after settlement re-reserves the displayed table as one atomic change.
// Other seats, wager types and chip stacks retain their amounts. No paid stake
// is refunded a second time, and an unaffordable edit leaves the save unchanged.
export function changeTableWagers(state, changes) {
  if (!['betting', 'settled'].includes(state.phase)) throw new Error('本轮发牌后不能更改下注');
  const desired = state.seats.map(seat => ({ ...seat, sideBets: { ...seat.sideBets }, undo: [...seat.undo], sideUndo: { fortune: [...seat.sideUndo.fortune], insurance: [...seat.sideUndo.insurance] } }));
  for (const { seatId, kind, amount } of changes) {
    const seat = desired.find(seat => seat.id === seatId);
    if (!seat || !['main', ...SIDE_BETS.map(bet => bet.id)].includes(kind)) throw new Error('无效下注位置');
    if (!isMoney(amount) || (amount > 0 && amount < 100)) throw new Error('每注至少 $1，也可填 0 取消');
    if (kind !== 'main' && amount > 10000) throw new Error('边注每项 $1–$100，也可填 0 取消');
    if (kind === 'main') { seat.wager = amount; seat.undo = chipHistory(seat.undo, amount); }
    else { seat.sideBets[kind] = amount; seat.sideUndo[kind] = chipHistory(seat.sideUndo[kind], amount); }
  }
  const desiredTotal = totalWager({ seats: desired });
  const available = state.wallet + (state.phase === 'betting' ? totalWager(state) : 0);
  if (!isMoney(desiredTotal) || desiredTotal > available) throw new Error(state.phase === 'settled' ? '后手不足以保留整桌下注；可先减注，或选择重新摆注' : '后手不够啦，请减小下注金额');
  const base = state.phase === 'settled' ? nextRound(state) : state;
  return {
    ...base, wallet: available - desiredTotal,
    seats: base.seats.map((seat, i) => ({ ...seat, wager: desired[i].wager, sideBets: desired[i].sideBets, undo: desired[i].undo, sideUndo: desired[i].sideUndo }))
  };
}
export const changeTableWager = (state, seatId, kind, amount) => changeTableWagers(state, [{ seatId, kind, amount }]);

export function addSeatBet(state, seatId, amount) {
  requireBetting(state);
  const seat = state.seats.find(seat => seat.id === seatId);
  if (!seat) throw new Error('无效座位');
  const next = placeChip(state.wallet, seat.wager, amount);
  return changeTableWager(state, seatId, 'main', next.wager);
}
export function undoSeatBet(state, seatId, clear = false) {
  requireBetting(state);
  const seat = state.seats.find(seat => seat.id === seatId);
  if (!seat) throw new Error('无效座位');
  return changeTableWager(state, seatId, 'main', clear ? 0 : seat.wager - (seat.undo.at(-1) ?? 0));
}
export function setSeatBet(state, seatId, amount) {
  requireBetting(state);
  return changeTableWager(state, seatId, 'main', amount);
}
export function setSideBet(state, seatId, kind, amount) {
  requireBetting(state);
  return changeTableWager(state, seatId, kind, amount);
}

export function startRound(state, random) {
  requireBetting(state);
  const playing = activeSeats(state);
  if (!playing.length) throw new Error('先给至少一个座位下注');
  const dealt = dealTable(playing.map(seat => seat.id), random);
  return {
    ...state, phase: 'arranging', dealer: dealt.dealer, result: null,
    activeSeat: (playing.find(seat => seat.wager) ?? playing[0]).id,
    seats: state.seats.map(seat => {
      const cards = sortCards(dealt.seats.find(hand => hand.id === seat.id)?.cards ?? []);
      const sideOnly = cards.length > 0 && !seat.wager;
      return { ...seat, lastBet: seat.wager, lastSideBets: { ...seat.sideBets }, sideResult: null, cards, lowIds: sideOnly ? houseWay(cards).low.map(card => card.id) : [], ready: sideOnly, result: null };
    })
  };
}

export function selectLow(state, seatId, lowIds) {
  if (state.phase !== 'arranging') throw new Error('现在不能更改摆牌');
  const seat = state.seats.find(seat => seat.id === seatId);
  if (!seat?.wager || new Set(lowIds).size !== lowIds.length || lowIds.length > 2 || lowIds.some(id => !seat.cards.some(card => card.id === id))) throw new Error('上墩请选择本位的两张牌');
  const candidate = { ...seat, lowIds: [...lowIds] };
  return { ...state, seats: state.seats.map(item => item.id === seatId ? { ...candidate, ready: Boolean(seatSplit(candidate)?.valid) } : item) };
}

export function confirmSeat(state, seatId) {
  if (state.phase !== 'arranging') throw new Error('现在不能确认摆牌');
  const seat = state.seats.find(seat => seat.id === seatId);
  if (!seat || !seatSplit(seat)?.valid) throw new Error('先摆好两张上墩和五张下墩，下墩不能小于上墩');
  return { ...state, seats: state.seats.map(seat => seat.id === seatId ? { ...seat, ready: true } : seat) };
}

function resolveSeat(seat, dealer) {
  const main = seat.wager ? settle(seatSplit(seat), dealer, seat.wager) : { outcome: 'push', low: 0, high: 0, commission: 0, credit: 0, net: 0 };
  const sideResult = settleSideBets(seat.cards, seat.sideBets);
  const sideCredit = Object.values(sideResult).reduce((sum, result) => sum + result.credit, 0);
  const sideNet = sideCredit - sideWager(seat);
  return { ...seat, sideResult, result: { ...main, playedMain: seat.wager > 0, mainNet: main.net, mainCredit: main.credit, sideCredit, sideNet, credit: main.credit + sideCredit, net: main.net + sideNet } };
}

function aggregate(results) {
  const credit = results.reduce((sum, result) => sum + result.credit, 0);
  const net = results.reduce((sum, result) => sum + result.net, 0);
  const counts = { win: 0, push: 0, loss: 0 };
  for (const result of results) if (result.playedMain) counts[result.outcome]++;
  return { credit, net, counts, outcome: net > 0 ? 'win' : net < 0 ? 'loss' : 'push', hands: results.length, mainNet: results.reduce((sum, result) => sum + result.mainNet, 0), sideCredit: results.reduce((sum, result) => sum + result.sideCredit, 0), sideNet: results.reduce((sum, result) => sum + result.sideNet, 0), commission: results.reduce((sum, result) => sum + result.commission, 0) };
}

export function finishRound(state) {
  if (state.phase === 'settled') return state;
  if (!['arranging', 'revealing'].includes(state.phase) || !allReady(state)) throw new Error('每个下注座位都摆好后才可以开牌');
  const dealer = houseWay(state.dealer);
  // Calculate every result first, then commit all credits together exactly once.
  const seats = state.seats.map(seat => seat.cards.length ? resolveSeat(seat, dealer) : seat);
  const result = aggregate(seats.filter(seat => seat.cards.length).map(seat => seat.result));
  return {
    ...state, phase: 'settled', seats, result, wallet: state.wallet + result.credit, roundsPlayed: state.roundsPlayed + 1,
    stats: Object.fromEntries(Object.entries(state.stats).map(([key, value]) => [key, value + result.counts[key]])),
    history: [...state.history, { outcome: result.outcome, net: result.net, hands: result.hands }].slice(-5)
  };
}

export function nextRound(state) {
  if (state.phase !== 'settled') throw new Error('先完成当前这一轮');
  return { ...state, round: state.round + 1, phase: 'betting', dealer: [], result: null, seats: state.seats.map(seat => ({ ...blankSeat(seat.id), lastBet: seat.lastBet, lastSideBets: { ...seat.lastSideBets } })) };
}

export function repeatBets(state) {
  requireBetting(state);
  const total = state.seats.reduce((sum, seat) => sum + seat.lastBet + sideWager({ sideBets: seat.lastSideBets }), 0);
  if (!total || total > state.wallet || totalWager(state)) throw new Error('后手不够重下整桌，请重新选择筹码');
  return { ...state, wallet: state.wallet - total, seats: state.seats.map(seat => ({ ...seat, wager: seat.lastBet, sideBets: { ...seat.lastSideBets }, sideUndo: { fortune: seat.lastSideBets.fortune ? [seat.lastSideBets.fortune] : [], insurance: seat.lastSideBets.insurance ? [seat.lastSideBets.insurance] : [] }, undo: seat.lastBet ? [seat.lastBet] : [] })) };
}

export function serializeSession(state) {
  return JSON.stringify({ ...state, dealer: state.dealer.map(card => card.id), seats: state.seats.map(seat => ({ ...seat, cards: seat.cards.map(card => card.id) })) });
}

function migrateV1(saved) {
  if (!saved || saved.version !== 1) return saved;
  const state = createSession(saved.initial, saved.mode, saved.sound);
  Object.assign(state, { wallet: saved.wallet, round: saved.round, phase: saved.phase, history: saved.history, stats: saved.stats, dealer: saved.dealer, roundsPlayed: Object.values(saved.stats ?? {}).reduce((sum, value) => sum + value, 0) });
  state.seats[0] = { id: 1, wager: saved.wager, lastBet: saved.lastBet, undo: saved.undo, cards: saved.player, lowIds: saved.lowIds, ready: ['revealing', 'settled'].includes(saved.phase), result: saved.result };
  return state;
}

export function restoreSession(raw) {
  try {
    const saved = migrateV1(typeof raw === 'string' ? JSON.parse(raw) : raw);
    if (!saved || saved.version !== 2 || !phases.includes(saved.phase) || !['open', 'hidden'].includes(saved.mode)) return null;
    if (!['wallet', 'initial', 'round', 'roundsPlayed'].every(key => isMoney(saved[key])) || !saved.initial || !saved.round || !SEAT_IDS.includes(saved.activeSeat)) return null;
    if (!saved.stats || !['win', 'push', 'loss'].every(key => isMoney(saved.stats[key]))) return null;
    if (!Array.isArray(saved.history) || saved.history.some(item => !['win', 'push', 'loss'].includes(item.outcome) || !Number.isSafeInteger(item.net))) return null;
    if (!Array.isArray(saved.seats) || saved.seats.length !== 3 || saved.seats.some((seat, index) => seat.id !== SEAT_IDS[index])) return null;
    const state = { ...saved, sound: Boolean(saved.sound), dealer: [], seats: [] };
    const cardIds = [];
    for (const original of saved.seats) {
      const seat = { ...original, sideBets: original.sideBets ?? emptySides(), lastSideBets: original.lastSideBets ?? emptySides(), sideResult: original.sideResult ?? null };
      seat.sideUndo = original.sideUndo ?? { fortune: seat.sideBets.fortune ? [seat.sideBets.fortune] : [], insurance: seat.sideBets.insurance ? [seat.sideBets.insurance] : [] };
      if (SIDE_BETS.some(({ id }) => !Array.isArray(seat.sideUndo?.[id]) || seat.sideUndo[id].some(chip => !isMoney(chip) || !chip) || seat.sideUndo[id].reduce((sum, chip) => sum + chip, 0) !== seat.sideBets[id])) return null;
      for (const sides of [seat.sideBets, seat.lastSideBets]) if (!sides || SIDE_BETS.some(({ id }) => !isMoney(sides[id]) || sides[id] > 10000 || (sides[id] > 0 && sides[id] < 100))) return null;
      if (!isMoney(seat.wager) || !isMoney(seat.lastBet) || !Array.isArray(seat.undo) || seat.undo.some(amount => !isMoney(amount) || !amount)) return null;
      if (!Array.isArray(seat.cards) || !Array.isArray(seat.lowIds) || seat.lowIds.length > 2 || new Set(seat.lowIds).size !== seat.lowIds.length || seat.lowIds.some(id => !seat.cards.includes(id))) return null;
      if (saved.phase === 'betting') {
        if (seat.cards.length || seat.lowIds.length || seat.undo.reduce((sum, value) => sum + value, 0) !== seat.wager) return null;
      } else if (seat.cards.length !== (seat.wager + sideWager(seat) > 0 ? 7 : 0)) return null;
      cardIds.push(...seat.cards);
      state.seats.push({ ...seat, ready: Boolean(seat.ready), cards: seat.cards.map(id => deckById.get(id)) });
    }
    if (!Array.isArray(saved.dealer) || saved.dealer.length !== (saved.phase === 'betting' ? 0 : 7)) return null;
    cardIds.push(...saved.dealer);
    if (cardIds.some(id => !deckById.has(id)) || new Set(cardIds).size !== cardIds.length) return null;
    state.dealer = saved.dealer.map(id => deckById.get(id));
    if (saved.phase !== 'betting') {
      if (!activeSeats(state).length) return null;
      if (!activeSeats(state).some(seat => seat.id === state.activeSeat)) state.activeSeat = activeSeats(state)[0].id;
      if (activeSeats(state).some(seat => seat.ready && !seatSplit(seat)?.valid)) return null;
      if (['revealing', 'settled'].includes(saved.phase) && !allReady(state)) return null;
      if (saved.phase === 'settled') {
        const dealer = houseWay(state.dealer);
        state.seats = state.seats.map(seat => seat.cards.length ? resolveSeat(seat, dealer) : seat);
        state.result = aggregate(activeSeats(state).map(seat => seat.result));
      }
    }
    return state;
  } catch { return null; }
}

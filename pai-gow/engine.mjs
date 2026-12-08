export const SUITS = ['♠', '♥', '♣', '♦'];
export const HAND_NAMES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺', '五张 A'];
export const CHIP_VALUES = [100, 200, 500, 1000, 2500, 10000];

export function makeDeck() {
  const deck = [];
  for (let suit = 0; suit < 4; suit++) {
    for (let rank = 2; rank <= 14; rank++) deck.push({ id: `${rank}-${suit}`, rank, suit });
  }
  return [...deck, { id: 'joker', rank: 15, suit: 4 }];
}

function randomIndex(limit) {
  const buffer = new Uint32Array(1);
  const ceiling = Math.floor(0x100000000 / limit) * limit;
  do { globalThis.crypto.getRandomValues(buffer); } while (buffer[0] >= ceiling);
  return buffer[0] % limit;
}

export function deal(random = randomIndex) {
  const table = dealTable([1], random);
  return { player: table.seats[0].cards, dealer: table.dealer };
}

export function dealTable(seatIds, random = randomIndex) {
  if (!Array.isArray(seatIds) || seatIds.length < 1 || seatIds.length > 3 || new Set(seatIds).size !== seatIds.length || seatIds.some(id => ![1, 2, 3].includes(id))) {
    throw new Error('请选择一到三个不同座位');
  }
  const deck = makeDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const dealer = [];
  const seats = [...seatIds].sort((a, b) => a - b).map(id => ({ id, cards: [] }));
  let next = 0;
  for (let card = 0; card < 7; card++) {
    for (const seat of seats) seat.cards.push(deck[next++]);
    dealer.push(deck[next++]);
  }
  return { dealer, seats };
}

export function compare(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

export function rankLabel(rank) {
  return ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '✦' })[rank] ?? String(rank);
}

export function cardLabel(card) {
  return card.rank === 15 ? 'Joker' : `${rankLabel(card.rank)}${SUITS[card.suit]}`;
}

export function sortCards(cards) {
  return [...cards].sort((a, b) => b.rank - a.rank || a.suit - b.suit);
}

export function evaluateLow(cards) {
  if (cards.length !== 2) throw new Error('上墩需要两张牌');
  const ranks = cards.map(card => card.rank === 15 ? 14 : card.rank).sort((a, b) => b - a);
  return ranks[0] === ranks[1] ? [1, ranks[0]] : [0, ...ranks];
}

function evaluateNatural(cards) {
  const ranks = cards.map(card => card.rank).sort((a, b) => b - a);
  const counts = new Map();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = cards.every(card => card.suit === cards[0].suit);
  const unique = [...counts.keys()].sort((a, b) => b - a);
  // This table uses the common Pai Gow wheel rule: A2345 is second only to TJQKA.
  let straight = 0;
  if (unique.length === 5) {
    if (unique[0] - unique[4] === 4) straight = unique[0];
    if (unique.join(',') === '14,5,4,3,2') straight = 13.5;
  }
  if (straight && flush) return [8, straight];
  if (groups[0][1] === 4) return [7, groups[0][0], groups[1][0]];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, groups[0][0], groups[1][0]];
  if (flush) return [5, ...ranks];
  if (straight) return [4, straight];
  if (groups[0][1] === 3) return [3, groups[0][0], ...groups.slice(1).map(group => group[0])];
  if (groups[0][1] === 2 && groups[1][1] === 2) {
    return [2, Math.max(groups[0][0], groups[1][0]), Math.min(groups[0][0], groups[1][0]), groups[2][0]];
  }
  if (groups[0][1] === 2) return [1, groups[0][0], ...groups.slice(1).map(group => group[0])];
  return [0, ...ranks];
}

export function evaluateHigh(cards) {
  if (cards.length !== 5) throw new Error('下墩需要五张牌');
  if (!cards.some(card => card.rank === 15)) return evaluateNatural(cards);
  const natural = cards.filter(card => card.rank !== 15);
  if (natural.every(card => card.rank === 14)) return [9, 14];
  let best = [-1];
  for (let suit = 0; suit < 4; suit++) {
    for (let rank = 2; rank <= 14; rank++) {
      if (natural.some(card => card.rank === rank && card.suit === suit)) continue;
      const value = evaluateNatural([...natural, { rank, suit }]);
      // A bug joker is an ace, except when it completes a straight or a flush.
      if (rank !== 14 && ![4, 5, 8].includes(value[0])) continue;
      if (compare(value, best) > 0) best = value;
    }
  }
  return best;
}

export function splitHand(cards, lowIds) {
  if (cards.length !== 7 || new Set(cards.map(card => card.id)).size !== 7) throw new Error('需要七张不重复的牌');
  if (lowIds.length !== 2 || new Set(lowIds).size !== 2 || lowIds.some(id => !cards.some(card => card.id === id))) {
    throw new Error('请选择两张牌放在上墩');
  }
  const low = sortCards(cards.filter(card => lowIds.includes(card.id)));
  const high = sortCards(cards.filter(card => !lowIds.includes(card.id)));
  const lowValue = evaluateLow(low);
  const highValue = evaluateHigh(high);
  return { low, high, lowValue, highValue, valid: compare(highValue, lowValue) >= 0 };
}

function lowStrength(value) {
  if (value[0] === 1) return 0.94 + value[1] / 14 * 0.06;
  return Math.min(0.935, ((value[1] - 2) / 12) ** 1.7 * 0.86 + value[2] / 14 * 0.075);
}

function highStrength(value) {
  const bases = [0.10, 0.45, 0.78, 0.87, 0.91, 0.94, 0.97, 0.985, 0.997, 1];
  const spreads = [0.22, 0.32, 0.085, 0.03, 0.02, 0.025, 0.01, 0.01, 0.002, 0];
  return bases[value[0]] + spreads[value[0]] * Math.min(value[1], 14) / 14;
}

// A fixed, simplified House Way. It considers only the dealer's own seven cards.
// It is deliberately not advertised as a specific casino's or an optimal strategy.
export function houseWay(cards) {
  let best = null;
  let bestScore = -Infinity;
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 7; j++) {
      const split = splitHand(cards, [cards[i].id, cards[j].id]);
      if (!split.valid) continue;
      const low = lowStrength(split.lowValue);
      const high = highStrength(split.highValue);
      const score = low * high + 0.08 * Math.min(low, high);
      if (score > bestScore || (Math.abs(score - bestScore) < 1e-10 && compare(split.highValue, best.highValue) > 0)) {
        best = split;
        bestScore = score;
      }
    }
  }
  if (!best) throw new Error('找不到合法摆法');
  return best;
}

export function handName(value) {
  if (!value) return '等待摆牌';
  if (value[0] === 0) return `${rankLabel(value[1])} 高牌`;
  if (value[0] === 1) return `一对 ${rankLabel(value[1])}`;
  if (value[0] === 8 && value[1] === 14) return '皇家同花顺';
  return HAND_NAMES[value[0]];
}

export function settle(player, dealer, wager) {
  if (!player.valid || !dealer.valid) throw new Error('下墩必须不小于上墩');
  if (!Number.isSafeInteger(wager) || wager <= 0) throw new Error('无效下注');
  const low = compare(player.lowValue, dealer.lowValue);
  const high = compare(player.highValue, dealer.highValue);
  // Every copy / tied hand belongs to the banker.
  const wins = Number(low > 0) + Number(high > 0);
  const outcome = wins === 2 ? 'win' : wins === 1 ? 'push' : 'loss';
  const commission = outcome === 'win' ? Math.round(wager * 0.05) : 0;
  const credit = outcome === 'win' ? wager * 2 - commission : outcome === 'push' ? wager : 0;
  return { outcome, low, high, commission, credit, net: credit - wager };
}

export function placeChip(wallet, wager, amount) {
  if (![wallet, wager, amount].every(Number.isSafeInteger) || wallet < 0 || wager < 0 || amount <= 0) throw new Error('筹码金额无效');
  if (amount > wallet) throw new Error('后手不够啦，换个小一点的筹码吧');
  if (!Number.isSafeInteger(wager + amount)) throw new Error('下注金额过大');
  return { wallet: wallet - amount, wager: wager + amount };
}

import { evaluateHigh } from './engine.mjs';

// Fixed virtual-table schedules. Fortune: PA §645a.13(b), table A, own-hand
// payouts only (no Envy/progressive). Insurance: §645a.13(d), table C.
export const SIDE_BETS = [
  { id: 'fortune', short: '福', name: 'Fortune Bonus', subtitle: '按七张成牌派彩',
    paytable: [['天然七张同花顺', 8000], ['皇家同花顺 + 同花 KQ', 2000], ['含 Joker 七张同花顺', 1000], ['五张 A', 400], ['皇家同花顺', 150], ['同花顺', 50], ['四条', 25], ['葫芦', 5], ['同花', 4], ['三条', 3], ['顺子', 2]] },
  { id: 'insurance', short: '保', name: '牌差保险', subtitle: '七张全散，无顺无花',
    paytable: [['9 高', 100], ['10 高', 40], ['J 高', 10], ['Q 高', 7], ['K 高', 6], ['A 高', 3]] }
];
export const sideWager = seat => (seat.sideBets?.fortune ?? 0) + (seat.sideBets?.insurance ?? 0);
const combinations = cards => cards.flatMap((_, i) => cards.slice(i + 1).map((_, offset) => cards.filter((_, k) => k !== i && k !== i + offset + 1)));
const fortuneRows = SIDE_BETS[0].paytable;

export function evaluateSideBets(cards) {
  if (cards.length !== 7 || new Set(cards.map(card => card.id)).size !== 7) throw new Error('边注需要七张不重复的牌');
  const natural = cards.filter(card => card.rank !== 15), joker = natural.length !== 7;
  const sameSuit = natural.every(card => card.suit === natural[0].suit);
  const sequences = [[14, 2, 3, 4, 5, 6, 7], ...Array.from({ length: 7 }, (_, i) => Array.from({ length: 7 }, (_, j) => i + j + 2))];
  const sevenFlush = sameSuit && sequences.some(sequence => natural.every(card => sequence.includes(card.rank)) && new Set(natural.map(card => card.rank)).size === natural.length);
  let fortune = { label: '未中奖', odds: -1 }, bestCategory = sevenFlush ? 8 : 0;
  if (sevenFlush && !joker) fortune = { label: fortuneRows[0][0], odds: 8000 };
  else {
    for (const five of combinations(cards)) {
      const rank = evaluateHigh(five); bestCategory = Math.max(bestCategory, rank[0]);
      let row;
      if (rank[0] === 9) row = fortuneRows[3];
      else if (rank[0] === 8 && rank[1] === 14) {
        const remaining = cards.filter(card => !five.includes(card));
        const royalMatch = remaining.every(card => card.rank !== 15) && remaining[0].suit === remaining[1].suit && remaining.map(card => card.rank).sort((a, b) => a - b).join(',') === '12,13';
        row = fortuneRows[royalMatch ? 1 : 4];
      } else row = ({ 8: fortuneRows[5], 7: fortuneRows[6], 6: fortuneRows[7], 5: fortuneRows[8], 3: fortuneRows[9], 4: fortuneRows[10] })[rank[0]];
      // Select the highest posted bonus, including trips above a straight.
      if (row && row[1] > fortune.odds) fortune = { label: row[0], odds: row[1] };
    }
    if (sevenFlush && joker && fortune.odds < 1000) fortune = { label: fortuneRows[2][0], odds: 1000 };
  }
  const counts = new Set(cards.map(card => card.rank === 15 ? 14 : card.rank));
  const noPair = counts.size === 7;
  const high = Math.max(...cards.map(card => card.rank === 15 ? 14 : card.rank));
  const insuranceOdds = ({ 9: 100, 10: 40, 11: 10, 12: 7, 13: 6, 14: 3 })[high];
  const insurance = noPair && bestCategory === 0 && insuranceOdds ? { label: `${({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' })[high] ?? high} 高散牌`, odds: insuranceOdds } : { label: '未中奖', odds: -1 };
  return { fortune, insurance };
}
export function settleSideBets(cards, wagers = {}) {
  const ranks = evaluateSideBets(cards);
  return Object.fromEntries(SIDE_BETS.map(({ id }) => {
    const wager = wagers[id] ?? 0;
    if (!Number.isSafeInteger(wager) || wager < 0 || wager > 10000 || (wager > 0 && wager < 100)) throw new Error('边注每项 $1–$100，也可填 0 取消');
    const credit = wager && ranks[id].odds > 0 ? wager * (ranks[id].odds + 1) : 0;
    return [id, { ...ranks[id], wager, credit, net: credit - wager }];
  }));
}

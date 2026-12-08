// Presentation timing and receipts use the settled ledger's net and credit fields.
// Reading pauses remain meaningful with reduced motion; only movement is skipped.
export const REVEAL_SPEEDS = {
  fast: { flip: 50, flipPause: 120, compare: 80, chip: 180, rowHold: 140, seatHold: 260 },
  slow: { flip: 150, flipPause: 260, compare: 250, chip: 380, rowHold: 500, seatHold: 650 }
};
export function settlementSteps(state) {
  return state.seats.flatMap(seat => {
    if (!seat.result) return [];
    const steps = [];
    if (seat.wager) steps.push({ key: `${seat.id}:main`, seatId: seat.id, kind: 'main', label: '主注', detail: ({ win: '赢', loss: '输', push: '和 · 退回本金' })[seat.result.outcome], wager: seat.wager, credit: seat.result.mainCredit, net: seat.result.mainNet });
    for (const [kind, label] of [['fortune', 'Bonus'], ['insurance', '保']]) {
      const result = seat.sideResult?.[kind];
      if (result?.wager) steps.push({ key: `${seat.id}:${kind}`, seatId: seat.id, kind, label, detail: `${result.label}${result.odds > 0 ? ` · ${result.odds}:1` : ''}`, wager: result.wager, credit: result.credit, net: result.net });
    }
    return steps;
  });
}
export function settlementProgress(steps, completed) {
  let credit = 0, net = 0;
  const seats = new Map();
  for (const step of steps) {
    if (!completed.has(step.key)) continue;
    credit += step.credit; net += step.net;
    const seat = seats.get(step.seatId) ?? { credit: 0, net: 0, count: 0 };
    seat.credit += step.credit; seat.net += step.net; seat.count++;
    seats.set(step.seatId, seat);
  }
  return { credit, net, seats };
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEALERS, dealerLine, getDealer, resultDialogueEvent } from './dealers.mjs';

test('all dealers have distinct artwork and complete contextual nonrepeating dialogue', () => {
  assert.equal(new Set(DEALERS.map(dealer => dealer.portrait)).size, 3);
  assert.equal(getDealer('old-or-bad-id').id, 'haru');
  for (const dealer of DEALERS) for (const event of ['welcome','bet','refund','clear','deal','hidden','open','ready','reveal','win','loss','push','bonus','mixedWin','mixedLoss','mixedPush']) {
    assert(dealer.lines[event].length >= 3, `${dealer.id} ${event}`);
    const context = { seat: 2, amount: '$5', hands: 3, net: '+$10', wins: 1, losses: 1, pushes: 1 };
    const first = dealerLine(dealer.id, event, context, '', () => 0);
    const next = dealerLine(dealer.id, event, context, first, () => 0);
    assert.notEqual(first, next); assert(!first.includes('{')); assert(!next.includes('{'));
  }
});
test('dialogue follows actual table result including mixed outcomes and profitable side bets', () => {
  for (const outcome of ['win','loss','push']) assert.equal(resultDialogueEvent({ outcome, net: 0, counts: { win: 0, loss: 0 } }), outcome);
  for (const [net, expected] of [[1,'mixedWin'],[-1,'mixedLoss'],[0,'mixedPush']]) assert.equal(resultDialogueEvent({ net, counts: { win: 1, loss: 1 } }), expected);
  assert.equal(resultDialogueEvent({ mainNet: -500, sideNet: 9900, net: 9400, outcome: 'win', counts: { win: 0, loss: 1 } }), 'bonus');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealTable, houseWay } from './engine.mjs';
import { createSession, totalWager, activeSeats, allReady, addSeatBet, undoSeatBet, setSeatBet, parseBetAmount, startRound, selectLow, confirmSeat, finishRound, nextRound, repeatBets, serializeSession, restoreSession } from './session.mjs';

function table() {
  let state = createSession(100000);
  for (const [id, amount] of [[1,100],[2,200],[3,500]]) state = addSeatBet(state,id,amount);
  return state;
}
function arrange(state, id) {
  const seat = state.seats.find(seat=>seat.id===id);
  state = selectLow(state,id,houseWay(seat.cards).low.map(card=>card.id));
  return confirmSeat(state,id);
}

test('three positions share one shuffled deck without duplicate cards',()=>{
  for (let i=0;i<100;i++) {
    const dealt=dealTable([1,2,3]);
    const cards=[...dealt.dealer,...dealt.seats.flatMap(seat=>seat.cards)];
    assert.equal(cards.length,28);
    assert.equal(new Set(cards.map(card=>card.id)).size,28);
    assert(cards.filter(card=>card.id==='joker').length<=1);
  }
  assert.throws(()=>dealTable([1,1]));
  assert.throws(()=>dealTable([]));
});

test('seat wagers, undo and clear reserve and refund only that seat',()=>{
  let state=table();
  assert.equal(totalWager(state),800);
  assert.equal(state.wallet,99200);
  state=undoSeatBet(state,2);
  assert.deepEqual(state.seats.map(seat=>seat.wager),[100,0,500]);
  state=undoSeatBet(state,3,true);
  assert.equal(totalWager(state),100);
  assert.equal(state.wallet,99900);
  const before=serializeSession(state);
  assert.throws(()=>addSeatBet(state,3,100000));
  assert.equal(serializeSession(state),before);
});

test('typed wagers parse exact cents and replace only the selected position',()=>{
  assert.equal(parseBetAmount('12.50'),1250);
  assert.equal(parseBetAmount('$1,025.05'),102505);
  assert.equal(parseBetAmount('1.01'),101);
  for (const value of ['-1','NaN','1.001','1e3','0.50','1,2']) assert.throws(()=>parseBetAmount(value));
  let state=table();
  state=setSeatBet(state,2,1250);
  assert.deepEqual(state.seats.map(seat=>seat.wager),[100,1250,500]);
  assert.equal(state.wallet,98150);
  state=setSeatBet(state,2,100);
  assert.equal(state.wallet,99300);
  const before=serializeSession(state);
  assert.throws(()=>setSeatBet(state,3,100000));
  assert.equal(serializeSession(state),before);
  state=setSeatBet(state,2,0);
  assert.equal(state.wallet,99400);
});

test('only funded seats are dealt; new betting is prohibited after deal',()=>{
  let state=createSession();
  assert.throws(()=>startRound(state));
  state=addSeatBet(state,3,500);
  state=startRound(state);
  assert.equal(state.activeSeat,3);
  assert.deepEqual(state.seats.map(seat=>seat.cards.length),[0,0,7]);
  assert.throws(()=>addSeatBet(state,1,100));
});

test('all participating seats must confirm legal sets before any payout',()=>{
  let state=startRound(table());
  assert.throws(()=>finishRound(state));
  state=arrange(state,1);
  state=arrange(state,2);
  assert.equal(allReady(state),false);
  const wallet=state.wallet;
  assert.throws(()=>finishRound(state));
  assert.equal(state.wallet,wallet);
  state=arrange(state,3);
  assert.equal(allReady(state),true);
  state=selectLow(state,1,[]);
  assert.equal(state.seats[0].ready,false);
  assert.equal(state.seats[1].ready,true);
  assert.equal(allReady(state),false);
});

test('each hand settles independently; wallet credit and table stats commit once',()=>{
  let state;
  for (let i=0;i<300;i++) {
    let candidate=startRound(table());
    for (const seat of activeSeats(candidate)) candidate=arrange(candidate,seat.id);
    candidate=finishRound(candidate);
    const outcomes=candidate.seats.map(seat=>seat.result.outcome);
    if (outcomes.includes('win')&&outcomes.includes('loss')) {state=candidate;break;}
  }
  assert(state,'mixed win/loss fixture');
  const expected=state.seats.reduce((sum,seat)=>sum+(seat.result.outcome==='win'?seat.wager*1.95:seat.result.outcome==='push'?seat.wager:0),0);
  assert.equal(state.wallet,99200+expected);
  assert.equal(state.result.credit,expected);
  assert.equal(state.result.net,expected-800);
  assert.equal(Object.values(state.stats).reduce((sum,n)=>sum+n,0),3);
  assert.equal(state.roundsPlayed,1);
  assert.equal(finishRound(state),state);
  let next=nextRound(state);
  assert.equal(totalWager(next),0);
  next=repeatBets(next);
  assert.deepEqual(next.seats.map(seat=>seat.wager),[100,200,500]);
  assert.equal(next.wallet,state.wallet-800);
  assert.throws(()=>repeatBets(next));
});

test('three-hand reload preserves partial sets and rejects duplicate or corrupt cards',()=>{
  let state=startRound(table());
  state=arrange(state,1);
  const second=state.seats[1];
  state=selectLow(state,2,[second.cards[0].id]);
  state.activeSeat=2;
  const restored=restoreSession(serializeSession(state));
  assert.deepEqual(restored,state);
  const raw=JSON.parse(serializeSession(state));
  raw.seats[2].cards[0]=raw.seats[0].cards[0];
  assert.equal(restoreSession(raw),null);
  assert.equal(restoreSession('broken JSON'),null);
});

test('legacy single-seat progress and bankroll migrate without repayment',()=>{
  let state=startRound(addSeatBet(createSession(10000),1,100));
  state=arrange(state,1);
  const raw={version:1,initial:10000,wallet:9900,wager:100,lastBet:100,undo:[100],mode:'hidden',round:1,phase:'revealing',player:state.seats[0].cards.map(card=>card.id),dealer:state.dealer.map(card=>card.id),lowIds:state.seats[0].lowIds,result:null,history:[],stats:{win:0,push:0,loss:0},sound:false};
  const restored=restoreSession(raw);
  assert.equal(restored.version,2);
  assert.equal(restored.wallet,9900);
  assert.equal(restored.seats[0].wager,100);
  const completed=finishRound(restored);
  assert.equal(completed.roundsPlayed,1);
  const reloaded=restoreSession(serializeSession(completed));
  assert.equal(reloaded.wallet,completed.wallet);
  assert.equal(finishRound(reloaded).wallet,completed.wallet);
});

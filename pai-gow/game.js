import { SUITS, CHIP_VALUES, makeDeck, sortCards, rankLabel, cardLabel, houseWay, handName, compare } from './engine.mjs';
import { SEAT_IDS, createSession, activeSeats, totalWager, seatSplit, allReady, addSeatBet, undoSeatBet, setSeatBet, setSideBet, changeTableWager, changeTableWagers, wagerAt, parseBetAmount, startRound, selectLow, finishRound, nextRound, repeatBets, serializeSession, restoreSession } from './session.mjs';

import { DEALERS, getDealer, dealerLine, resultDialogueEvent } from './dealers.mjs';
import { SIDE_BETS, sideWager } from './side-bets.mjs';
import { REVEAL_SPEEDS, settlementSteps, settlementProgress } from './settlement.mjs';

const $ = selector => document.querySelector(selector);
const storageKey = 'koban-club-v2';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const mobile = matchMedia('(max-width: 600px)');
const wait = ms => new Promise(resolve => setTimeout(resolve, reducedMotion.matches ? 8 : ms));
const money = (cents, fixed = false) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: fixed || cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const signed = cents => `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${money(Math.abs(cents), true)}`;
const colors = ['#e5d6a9', '#86a57d', '#bc6a66', '#6791b3', '#a380b0', '#46475a'];
const shadows = ['#a99a73', '#4a6c45', '#7c3f40', '#3b5873', '#6b5071', '#252537'];
const inks = ['#716036', '#294e2d', '#fff1dc', '#f4e7cc', '#fff1dc', '#f4dc9a'];
const deckById = new Map(makeDeck().map(card => [card.id, card]));
const playerNodes = new Map();
const dealerNodes = new Map();
const views = new Map();
const suppressClick = new WeakMap();
let hasSession = false, busy = false, storageWarning = false, toastTimer, audio;
let dealerStage = 'empty', playerFaceUp = true;
let dealtIds = new Set(), shownDealer = new Set();
let comparisons = new Map(), settlement = null;
let revealSpeed = 'fast';
try { const savedSpeed = localStorage.getItem('koban-reveal-speed'); if (REVEAL_SPEEDS[savedSpeed]) revealSpeed = savedSpeed; } catch { /* Cosmetic preference only. */ }
const revealPause = key => new Promise(resolve => setTimeout(resolve, REVEAL_SPEEDS[revealSpeed][key]));
const netClass = net => net > 0 ? 'gain' : net < 0 ? 'loss' : 'even';

function load() {
  try {
    const restored = restoreSession(localStorage.getItem(storageKey) ?? localStorage.getItem('koban-club-v1'));
    if (restored) { hasSession = true; return restored; }
  } catch { /* Storage is optional. */ }
  return createSession();
}
let state = load();
let dealerId = 'haru', betSpeechTimer;
let activeBetKind = 'main', chipDirection = 'add', editingBet = null;
const betName = kind => kind === 'main' ? '主注' : SIDE_BETS.find(bet => bet.id === kind).name;
const betButton = (id, kind) => kind === 'main' ? views.get(id).bet : views.get(id).sides[kind];
const topChip = (seat, kind) => (kind === 'main' ? seat.undo : seat.sideUndo[kind]).at(-1) ?? 0;
try { dealerId = getDealer(localStorage.getItem('koban-dealer')).id; } catch { /* Presentation preference is optional. */ }
const previousLines = new Map();
const dealer = () => getDealer(dealerId);
function say(event, context = {}) {
  clearTimeout(betSpeechTimer);
  const key = `${dealerId}:${event}`;
  const line = dealerLine(dealerId, event, context, previousLines.get(key));
  previousLines.set(key, line); speak(line);
  $('#dealer-avatar').dataset.reaction = event;
}
function betReaction(seatId, event = 'bet') {
  clearTimeout(betSpeechTimer);
  betSpeechTimer = setTimeout(() => {
    if (state.phase !== 'betting' || busy) return;
    const seat = state.seats.find(item => item.id === seatId);
    say(event, { seat: seatId, amount: money(seat.wager + sideWager(seat)) });
  }, 180);
}
function applyDealer() {
  const profile = dealer();
  document.body.dataset.dealer = profile.id;
  document.documentElement.style.setProperty('--dealer-accent', profile.accent);
  $('#dealer-art').src = profile.portrait; $('#dealer-art').alt = `成年荷官${profile.name}，${profile.personality}`;
  $('#dealer-name-en').textContent = profile.roman; $('#dealer-name-cn').textContent = profile.name;
  $('#dealer-picker-open').setAttribute('aria-label', `更换荷官，当前${profile.name}，${profile.personality}`);
  for (const button of document.querySelectorAll('[data-dealer-choice]')) button.setAttribute('aria-pressed', String(button.dataset.dealerChoice === dealerId));
}

const currentSeat = () => state.seats.find(seat => seat.id === state.activeSeat);
function save() {
  try { localStorage.setItem(storageKey, serializeSession(state)); }
  catch { if (!storageWarning) { storageWarning = true; toast('浏览器没能保存进度，这一场先别关页面喔。'); } }
}
function toast(message) {
  $('#toast').textContent = message; $('#toast').classList.add('visible');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 3200);
}
function speak(message) {
  const node = $('#dealer-speech'); node.textContent = message; node.classList.remove('pop');
  void node.offsetWidth; node.classList.add('pop');
}
function sound(type = 'card') {
  if (!state.sound) return;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') void audio.resume();
    const tones = type === 'win' ? [523, 659, 784, 1047] : type === 'chip' ? [1320, 1760] : [470];
    tones.forEach((frequency, i) => {
      const oscillator = audio.createOscillator(), gain = audio.createGain();
      const start = audio.currentTime + i * (type === 'win' ? .12 : .025);
      oscillator.frequency.setValueAtTime(frequency, start); gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(.025, start + .009); gain.gain.exponentialRampToValueAtTime(.0001, start + .16);
      oscillator.connect(gain).connect(audio.destination); oscillator.start(start); oscillator.stop(start + .18);
    });
  } catch { /* Silent play remains available. */ }
}
function run(promise) {
  void promise.catch(error => {
    busy = false; $('#dealer-avatar').classList.remove('thinking');
    if (state.phase === 'revealing') state = finishRound(state);
    settlement = null; restoreVisuals(); save(); render(); toast(error.message || '动画已恢复，可以继续。');
  });
}
function cardHTML(card) {
  const joker = card.rank === 15, rank = rankLabel(card.rank), suit = joker ? 'JOKER' : SUITS[card.suit];
  return `<span class="card-inner"><span class="card-front${[1, 3].includes(card.suit) ? ' red' : ''}${joker ? ' joker' : ''}"><span class="card-corner">${rank}<small>${suit}</small></span><span class="card-center">${joker ? '✧' : suit}</span><span class="card-corner bottom">${rank}<small>${suit}</small></span></span><span class="card-back"></span></span>`;
}
function slot(low = false) {
  const node = document.createElement('span'); node.className = `empty-card-slot${low ? ' low-slot' : ''}`;
  node.setAttribute('aria-hidden', 'true'); if (low) node.textContent = '＋'; return node;
}
function back() {
  const node = document.createElement('div'); node.className = 'playing-card face-down'; node.setAttribute('aria-hidden', 'true');
  node.innerHTML = '<span class="card-inner"><span class="card-front"></span><span class="card-back"></span></span>'; return node;
}
function cardNode(card, seatId = 0) {
  const cache = seatId ? playerNodes : dealerNodes;
  if (cache.has(card.id)) return cache.get(card.id);
  const node = document.createElement(seatId ? 'button' : 'div');
  node.className = 'playing-card'; node.dataset.cardId = card.id; node.dataset.owner = seatId ? 'player' : 'dealer';
  node.innerHTML = cardHTML(card); node.draggable = false;
  if (seatId) {
    node.type = 'button'; node.dataset.seatId = seatId;
    node.addEventListener('click', event => {
      if (isSuppressed(node, event)) return;
      moveCard(seatId, card.id);
    });
    attachDrag(node, { kind: 'card', seatId, cardId: card.id });
  }
  cache.set(card.id, node); return node;
}
function setFace(node, up) {
  node.classList.toggle('face-down', !up);
  node.querySelector('.card-front').setAttribute('aria-hidden', String(!up));
  if (node.dataset.owner === 'dealer') node.setAttribute('aria-label', up ? `庄家 ${cardLabel(deckById.get(node.dataset.cardId))}` : '庄家盖牌');
}
function positions(cache) {
  return new Map([...cache].filter(([, node]) => node.isConnected).map(([id, node]) => [id, node.getBoundingClientRect()]));
}
function animateMove(cache, before) {
  if (reducedMotion.matches) return;
  for (const [id, node] of cache) {
    if (!before.has(id) || !node.isConnected || getComputedStyle(node).visibility === 'hidden') continue;
    const old = before.get(id), next = node.getBoundingClientRect();
    const dx = old.left - next.left, dy = old.top - next.top;
    if (Math.abs(dx) + Math.abs(dy) < 2) continue;
    const base = getComputedStyle(node).transform;
    const end = base === 'none' ? '' : base;
    node.animate([{ transform: `translate(${dx}px,${dy}px) ${end}` }, { transform: end || 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}
function chipStyle(amount) {
  const index = Math.max(0, CHIP_VALUES.findLastIndex(value => value <= amount));
  return `--chip-color:${colors[index]};--chip-shadow:${shadows[index]};--chip-ink:${inks[index]}`;
}
function makeChip(amount) {
  const node = document.createElement('button'); node.type = 'button'; node.className = 'chip';
  node.dataset.value = amount; node.style.cssText = chipStyle(amount); node.innerHTML = `<span>${amount / 100}</span>`; return node;
}
function renderSeats() {
  const dealer = state.dealer.length ? houseWay(state.dealer) : null;
  for (const seat of state.seats) {
    const view = views.get(seat.id), split = seatSplit(seat);
    view.root.classList.toggle('active', seat.id === state.activeSeat);
    view.root.classList.toggle('empty', !seat.wager && !sideWager(seat));
    view.select.setAttribute('aria-pressed', String(seat.id === state.activeSeat));
    view.bet.setAttribute('aria-pressed', String(seat.id === state.activeSeat && activeBetKind === 'main'));
    view.bet.classList.toggle('selected-bet', seat.id === state.activeSeat && activeBetKind === 'main');
    view.bet.classList.toggle('occupied', seat.wager > 0);
    view.bet.classList.toggle('settling-wager', settlement?.currentKey === `${seat.id}:main`);
    const inactive = ['arranging', 'revealing'].includes(state.phase) && !seat.wager && !sideWager(seat);
    view.bet.disabled = busy || inactive; view.select.disabled = busy || inactive;
    view.bet.querySelector(':scope > span:last-child').textContent = seat.wager ? money(seat.wager) : '＋';
    view.bet.setAttribute('aria-label', `${seat.id} 号位，下注 ${money(seat.wager)}，点击输入金额，拖筹码加注，拖回筹码盘取回 ${money(topChip(seat, 'main'))}`);
    const stack = view.bet.querySelector('.seat-chip-stack');
    const chipList = seat.undo.length ? seat.undo.slice(-7) : seat.wager ? [seat.wager] : [];
    const keys = new Set();
    chipList.forEach((amount, i) => {
      const key = `${i}:${amount}`; keys.add(key);
      let chip = [...stack.children].find(node => node.dataset.chipKey === key);
      if (!chip) { chip = document.createElement('i'); chip.className = 'table-chip'; chip.dataset.chipKey = key; stack.append(chip); }
      chip.style.cssText = `${chipStyle(amount)};--stack-y:${9 + i * 3}px;--stack-x:${(i % 3 - 1) * 2}px`;
    });
    for (const chip of [...stack.children]) if (!keys.has(chip.dataset.chipKey)) chip.remove();
    if (seat.cards.length) {
      const low = seat.lowIds.map(id => seat.cards.find(card => card.id === id));
      const high = sortCards(seat.cards.filter(card => !seat.lowIds.includes(card.id)));
      const make = (card, isLow, i, count) => {
        const node = cardNode(card, seat.id); node.disabled = busy || state.phase !== 'arranging' || !seat.wager;
        node.classList.toggle('interactive', !node.disabled); node.classList.toggle('undealt', !dealtIds.has(card.id));
        node.setAttribute('aria-pressed', String(isLow));
        node.setAttribute('aria-label', playerFaceUp ? `${seat.id} 号位 ${cardLabel(card)}，${isLow ? '上墩，点击换回' : '点击放入上墩'}` : `${seat.id} 号位盖牌`);
        node.style.setProperty('--tilt', `${isLow ? 0 : (i - (count - 1) / 2) * (count > 5 ? 1.7 : .7)}deg`);
        node.style.setProperty('--lift', `${isLow ? 0 : Math.abs(i - (count - 1) / 2) * 1.2}px`);
        setFace(node, playerFaceUp); return node;
      };
      view.low.replaceChildren(...low.map((card, i) => make(card, true, i, 2)), ...Array.from({ length: 2 - low.length }, () => slot(true)));
      view.high.replaceChildren(...high.map((card, i) => make(card, false, i, high.length)));
      view.high.classList.toggle('seven', high.length === 7); view.high.classList.toggle('six', high.length === 6);
    } else {
      view.low.replaceChildren(slot(true), slot(true)); view.high.replaceChildren(...Array.from({ length: 5 }, () => slot()));
      view.high.classList.remove('seven', 'six');
    }
    for (const hand of ['low', 'high']) {
      const zone = view[`${hand}Zone`], label = zone.querySelector('b');
      let labelText = split ? handName(split[`${hand}Value`]) : hand === 'low' ? `${seat.lowIds.length} / 2` : seat.cards.length ? `${7 - seat.lowIds.length} 张` : 'HIGH';
      const compared = comparisons.get(seat.id)?.[hand] && !!split && seat.wager > 0;
      const value = compared ? compare(split[`${hand}Value`], dealer[`${hand}Value`]) : null;
      zone.classList.toggle('win', compared && value > 0); zone.classList.toggle('loss', compared && value <= 0);
      if (compared) labelText += value > 0 ? ' · 你赢 ✓' : value === 0 ? ' · 同点庄赢' : ' · 庄赢';
      label.textContent = labelText; label.classList.toggle('comparison', compared);
    }
    let status = seat.wager ? '已下注' : sideWager(seat) ? '仅边注' : '点击入座';
    if (seat.cards.length && state.phase === 'arranging') status = busy ? '正在发牌…' : !split ? '选两张上墩' : split.valid ? '可开牌 ✓' : '下墩不能小于上墩';
    const progress = settlement ? settlementProgress(settlement.steps, settlement.completed) : null;
    const partial = progress?.seats.get(seat.id);
    const seatNet = state.phase === 'settled' ? seat.result?.net : partial?.net;
    if (state.phase === 'revealing' && seat.cards.length) status = settlement?.activeSeatId === seat.id ? '正在结算…' : partial ? '本位已结算' : '等待结算';
    const showingNet = seatNet !== undefined;
    if (showingNet) view.status.innerHTML = `<span class="net-caption">净额</span><strong class="seat-net">${signed(seatNet)}</strong>`;
    else view.status.textContent = status;
    view.status.className = `seat-status${showingNet ? ` has-net ${netClass(seatNet)}` : split && !split.valid ? ' invalid' : ''}`;
    view.status.setAttribute('aria-label', showingNet ? `${seat.id}号位${seatNet > 0 ? '净赚' : seatNet < 0 ? '净亏' : '打平'} ${signed(seatNet)}` : status);
    view.root.classList.toggle('settling', settlement?.activeSeatId === seat.id);
    for (const { id, name } of SIDE_BETS) {
      const button = view.sides[id];
      const result = state.phase === 'settled' ? seat.sideResult?.[id] : settlement?.completed.has(`${seat.id}:${id}`) ? settlement.preview.seats.find(item => item.id === seat.id).sideResult[id] : null;
      button.querySelector('b').textContent = seat.sideBets[id] ? money(seat.sideBets[id]) : '+';
      button.disabled = busy || !['betting', 'settled'].includes(state.phase);
      button.classList.toggle('occupied', seat.sideBets[id] > 0);
      button.classList.toggle('selected-bet', seat.id === state.activeSeat && activeBetKind === id);
      button.setAttribute('aria-pressed', String(seat.id === state.activeSeat && activeBetKind === id));
      button.classList.toggle('paid', !!result?.wager && result.net > 0);
      button.classList.toggle('lost', !!result?.wager && result.net < 0);
      button.classList.toggle('settling-wager', settlement?.currentKey === `${seat.id}:${id}`);
      button.setAttribute('aria-label', `${seat.id}号位 ${name} ${money(seat.sideBets[id])}${result?.wager ? `，${result.label}，净${signed(result.net)}` : '，点击输入金额，拖入加注，拖回筹码盘取回'}`);
      button.title = button.getAttribute('aria-label');
      button.querySelector('small').textContent = result?.wager ? signed(result.net) : '';
    }
  }
}
function renderDealer() {
  const low = $('#dealer-low'), high = $('#dealer-high');
  $('#dealer-hands').classList.toggle('setting', dealerStage === 'dealt');
  if (!state.dealer.length) {
    low.replaceChildren(back(), back()); high.replaceChildren(...Array.from({ length: 5 }, back));
    $('#dealer-low-name').textContent = 'LOW'; $('#dealer-high-name').textContent = 'HIGH'; return;
  }
  const dealer = houseWay(state.dealer);
  const make = card => {
    const node = cardNode(card); node.classList.toggle('undealt', !dealtIds.has(card.id));
    setFace(node, shownDealer.has(card.id)); return node;
  };
  if (dealerStage === 'dealt') { low.replaceChildren(); high.replaceChildren(...state.dealer.map(make)); }
  else { low.replaceChildren(...dealer.low.map(make)); high.replaceChildren(...dealer.high.map(make)); }
  $('#dealer-low-name').textContent = dealer.low.every(card => shownDealer.has(card.id)) ? handName(dealer.lowValue) : '盖牌';
  $('#dealer-high-name').textContent = dealer.high.every(card => shownDealer.has(card.id)) ? handName(dealer.highValue) : '盖牌';
}
function renderControls() {
  const seat = currentSeat(), split = seatSplit(seat), playing = activeSeats(state);
  const betting = state.phase === 'betting', arranging = state.phase === 'arranging', settled = state.phase === 'settled';
  const editable = !busy && (betting || settled);
  const total = totalWager(state), previous = previousWager();
  document.body.dataset.phase = state.phase;
  $('#arena').classList.toggle('settled', settled); $('#arena').classList.toggle('comparing', state.phase === 'revealing');
  const presentationProgress = settlement ? settlementProgress(settlement.steps, settlement.completed) : null;
  const visibleWallet = state.wallet + (presentationProgress?.credit ?? 0);
  const wallet = (visibleWallet / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).split('.');
  $('#wallet').innerHTML = `${wallet[0]}<span>.${wallet[1]}</span>`;
  const net = state.wallet + (settled ? 0 : total) - state.initial + (presentationProgress?.net ?? 0);
  $('#session-net').textContent = signed(net); $('#session-net').classList.toggle('negative', net < 0);
  $('#table-wager').textContent = money(total); $('#seat-count').textContent = playing.length;
  $('#bet-seat-label').textContent = `${seat.id}号位 · ${activeBetKind === 'main' ? '主注' : activeBetKind === 'fortune' ? 'Bonus' : '保'}`;
  const input = $('#bet-amount');
  if (document.activeElement !== input || input.dataset.seatId !== `${seat.id}:${activeBetKind}`) input.value = String(wagerAt(seat, activeBetKind) / 100);
  input.dataset.seatId = `${seat.id}:${activeBetKind}`; input.disabled = !editable; $('#set-bet').disabled = !editable;
  for (const button of $('#chip-rack').children) {
    button.disabled = !editable || (chipDirection === 'add' && Number(button.dataset.value) > state.wallet);
    button.setAttribute('aria-label', `${chipDirection === 'add' ? '加注' : '减注'} ${money(Number(button.dataset.value))}，可拖到主注、福或保`);
  }
  for (const button of document.querySelectorAll('button[data-chip-direction]')) { button.disabled = !editable; button.setAttribute('aria-pressed', String(button.dataset.chipDirection === chipDirection)); }
  document.body.dataset.chipDirection = chipDirection;
  $('#undo-bet').disabled = !editable || !wagerAt(seat, activeBetKind); $('#clear-bet').disabled = !editable || !wagerAt(seat, activeBetKind);
  $('#new-session').disabled = !editable;
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.disabled = !editable; button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
  }
  $('#round-badge').textContent = `第 ${String(state.round).padStart(2, '0')} 轮`;
  $('#wins').textContent = state.stats.win; $('#pushes').textContent = state.stats.push; $('#losses').textContent = state.stats.loss;
  $('#hands-played').textContent = `${Object.values(state.stats).reduce((a, b) => a + b, 0)} 手`;
  $('#sound-toggle').setAttribute('aria-pressed', String(state.sound));
  $('#sound-toggle').setAttribute('aria-label', state.sound ? '关闭音效' : '开启音效');
  $('#sound-toggle use').setAttribute('href', state.sound ? '#icon-sound' : '#icon-mute');
  const ready = playing.filter(item => seatSplit(item)?.valid).length;
  $('#seats-progress').textContent = arranging ? `${ready} / ${playing.length} 手已就位 · ${allReady(state) ? '可点击荷官旁的开牌' : `${seat.id}号位正在摆牌`}` : settled ? `本轮 ${playing.length} 手，分别结算` : state.phase === 'revealing' ? `逐注结算 · ${settlement?.activeSeatId ?? seat.id}号位 · ${presentationProgress ? settlement.completed.size : 0}/${settlement?.steps.length ?? 0}` : total ? `${playing.length} 个位置已入座 · 全桌 ${money(total)}` : '拖筹码入座，今晚的好运从这里开始';
  let note = `拖上桌${chipDirection === 'add' ? '加注' : '减注'}，拖回筹码盘撤注；点击主注、福、保可输入金额。`;
  if (busy) note = settled ? '筹码归位，好运入袋。' : state.phase === 'revealing' ? '先比上墩，再比下墩。平手归庄。' : '同一副牌，从牌靴依次发到各个位置。';
  else if (arranging) note = !split ? '点两张牌放上墩，也可以直接拖牌。' : !split.valid ? '上墩比下墩大了，点上墩的牌换回来。' : allReady(state) ? '全部就位，点击荷官旁的开牌；开牌前仍可调整。' : '本手已就位，可切换其他座位继续摆牌。';
  else if (settled) note = `${playing.length} 手已结算 · 总佣金 ${money(state.result.commission, true)} · 可原注再来或调整下注。`;
  $('#action-note').textContent = note;
  const main = $('#main-action');
  main.hidden = arranging || state.phase === 'revealing';
  $('#dock-arranging-note').hidden = !arranging && state.phase !== 'revealing';
  $('#dock-arranging-note').textContent = state.phase === 'revealing' ? `正在结算 ${settlement?.activeSeatId ?? seat.id}号位` : '在荷官旁开牌 ↑';
  $('#side-bet-open').disabled = !editable;
  $('#dealer-picker-open').disabled = busy;
  let label = betting && total ? `发牌 · ${playing.length} 手 · ${money(total)}` : '下注，开始游戏';
  if (settled) label = state.wallet < 100 ? '添个后手，再来' : previous <= state.wallet ? `原注再来 · ${money(previous)}` : '重新下注';
  main.firstElementChild.textContent = label; main.setAttribute('aria-label', label);
  main.disabled = busy || (betting && !total);
  const revealButton = $('#dealer-reveal');
  revealButton.disabled = busy || !arranging || !allReady(state);
  revealButton.textContent = state.phase === 'revealing' ? '结算中…' : settled ? '本轮已开' : '开牌';
  $('#dealer-reveal-note').textContent = arranging ? `${ready}/${playing.length} 手就位${allReady(state) ? ' · 可开牌' : ''}` : state.phase === 'revealing' ? `正在结算 ${settlement?.activeSeatId ?? seat.id}号位` : settled ? '点座位看明细' : '先下注发牌';
  for (const button of document.querySelectorAll('button[data-reveal-speed]')) button.setAttribute('aria-pressed', String(button.dataset.revealSpeed === revealSpeed));
  document.body.dataset.revealSpeed = revealSpeed;
  $('#repeat-bet').hidden = !settled || busy; $('#repeat-bet').textContent = '清桌重摆';
  const result = $('#round-result'); result.hidden = !settled;
  if (settled) {
    result.className = `round-result ${state.result.outcome}`;
    result.innerHTML = `<span class="verdict-title">${({ win: 'YOU WIN', push: 'PUSH', loss: 'HOUSE WINS' })[state.result.outcome]}</span><strong class="verdict-net">${signed(state.result.net)}</strong><span class="verdict-detail">${activeSeats(state).some(seat => sideWager(seat)) ? '主注 ' : ''}${state.result.counts.win} 赢 · ${state.result.counts.push} 和 · ${state.result.counts.loss} 输${activeSeats(state).some(seat => sideWager(seat)) ? ` · 边注 ${signed(state.result.sideNet)}` : ''}</span>`;
  }
}
function renderReceipt() {
  const panel = $('#settlement-panel');
  panel.hidden = !settlement && state.phase !== 'settled';
  document.body.classList.toggle('showing-receipt', !panel.hidden);
  if (panel.hidden) return;
  const preview = settlement?.preview ?? state;
  const steps = settlement?.steps ?? settlementSteps(state);
  const id = settlement?.activeSeatId ?? state.activeSeat;
  const rows = steps.filter(step => step.seatId === id);
  if (!rows.length) { panel.hidden = true; return; }
  const completed = settlement?.completed ?? new Set(steps.map(step => step.key));
  const total = settlementProgress(rows, completed).net;
  const index = activeSeats(preview).findIndex(seat => seat.id === id);
  $('#receipt-seat').textContent = `${id}号位${settlement ? ' · 结算中' : ' · 明细'}`;
  $('#receipt-progress').textContent = settlement ? `${index + 1}/${activeSeats(preview).length}` : '净额已扣佣金';
  const amount = $('#receipt-total'); amount.textContent = signed(total); amount.className = `receipt-total-value ${netClass(total)}`;
  $('#receipt-lines').innerHTML = rows.map(step => {
    const done = completed.has(step.key), current = settlement?.currentKey === step.key;
    return `<div class="receipt-row${done ? ` done ${netClass(step.net)}` : current ? ' current' : ' pending'}" data-receipt-key="${step.key}" data-complete="${done}"><span class="receipt-label">${step.label}<small>${done ? step.detail : ''}</small></span><strong>${done ? signed(step.net) : current ? '结算中…' : '待结算'}</strong></div>`;
  }).join('');
}
function render() { renderSeats(); renderDealer(); renderControls(); renderReceipt(); }
function resetVisuals() {
  playerNodes.clear(); dealerNodes.clear(); dealtIds.clear(); shownDealer.clear();
  dealerStage = 'empty'; playerFaceUp = true; comparisons = new Map(); settlement = null;
  $('#celebration').replaceChildren();
}
function restoreVisuals() {
  dealerStage = state.phase === 'betting' ? 'empty' : 'set'; playerFaceUp = true;
  dealtIds = new Set([...state.dealer, ...state.seats.flatMap(seat => seat.cards)].map(card => card.id));
  shownDealer = new Set(state.phase === 'settled' || state.mode === 'open' ? state.dealer.map(card => card.id) : []);
  comparisons = new Map(activeSeats(state).map(seat => [seat.id, { low: state.phase === 'settled', high: state.phase === 'settled' }])); settlement = null;
}
const previousWager = () => state.seats.reduce((sum, seat) => sum + seat.lastBet + sideWager({ sideBets: seat.lastSideBets }), 0);
function nextHand() {
  if (state.phase !== 'settled') return;
  state = nextRound(state); resetVisuals(); save(); render(); say('welcome');
}
function chooseSeat(id) {
  if (busy) return;
  const seat = state.seats.find(item => item.id === id);
  if (!seat || (['arranging', 'revealing'].includes(state.phase) && !seat.wager && !sideWager(seat))) return;
  state.activeSeat = id; save(); render();
}
function applyWager(seatId, kind, amount, source) {
  const previous = state.seats.find(seat => seat.id === seatId);
  const old = wagerAt(previous, kind), from = betButton(seatId, kind).getBoundingClientRect();
  const carried = state.phase === 'settled';
  const next = changeTableWager(state, seatId, kind, amount);
  if (carried) resetVisuals();
  state = { ...next, activeSeat: seatId }; activeBetKind = kind;
  save(); render(); sound('chip');
  if (carried) toast(`整桌筹码已保留，用于下一轮 · ${money(totalWager(state))}`);
  betReaction(seatId, !amount && !currentSeat().wager && !sideWager(currentSeat()) ? 'clear' : amount < old ? 'refund' : 'bet');
  if (amount > old && source) void chipFlight(source, betButton(seatId, kind).getBoundingClientRect(), amount - old);
  else if (amount < old) void chipFlight(from, $('#chip-rack').getBoundingClientRect(), old - amount);
}
function placeChipAt(amount, seatId, kind, source, direction = chipDirection) {
  if (busy || !['betting', 'settled'].includes(state.phase)) return;
  const seat = state.seats.find(seat => seat.id === seatId), old = wagerAt(seat, kind);
  if (direction === 'remove' && !old) { toast('这个下注圈还没有筹码。'); return; }
  const next = direction === 'remove' ? Math.max(0, old - amount) : old + amount;
  try { applyWager(seatId, kind, next, source); } catch (error) { toast(error.message); }
}
function openWagerEditor(seatId, kind) {
  if (busy || !['betting', 'settled'].includes(state.phase)) { chooseSeat(seatId); return; }
  activeBetKind = kind; chooseSeat(seatId); editingBet = { seatId, kind };
  const seat = currentSeat(), result = kind === 'main' ? seat.result : seat.sideResult?.[kind];
  $('#wager-edit-title').textContent = `${seatId}号位 · ${betName(kind)}`;
  $('#wager-edit-amount').value = String(wagerAt(seat, kind) / 100);
  $('#wager-edit-help').textContent = `${kind === 'fortune' ? '按原始七张成牌派彩，与主注输赢无关。' : kind === 'insurance' ? '七张散牌、无对子／顺子／同花才派奖。' : ''}${kind === 'main' ? '至少 $1' : '每项 $1–$100'}，填 0 取回这一注；其他筹码保留。${state.phase === 'settled' ? '调整后按桌上金额开始下一轮下注。' : ''}`;
  const odds = SIDE_BETS.find(bet => bet.id === kind), paytable = $('#wager-edit-paytable');
  paytable.hidden = !odds; paytable.open = false;
  if (odds) paytable.querySelector('dl').innerHTML = odds.paytable.map(([label, ratio]) => `<div><dt>${label}</dt><dd>${ratio.toLocaleString()}:1</dd></div>`).join('');
  $('#wager-edit-result').textContent = state.phase === 'settled' && result ? `上一轮：${kind === 'main' ? signed(result.mainNet) : `${result.label} · ${signed(result.net)}`}` : '';
  $('#wager-edit-error').textContent = ''; $('#wager-edit-dialog').showModal(); $('#wager-edit-amount').select();
}
function moveCard(seatId, id, destination, droppedRect) {
  if (busy || state.phase !== 'arranging') return;
  const seat = state.seats.find(item => item.id === seatId);
  if (!seat?.cards.some(card => card.id === id)) return;
  const selected = seat.lowIds.includes(id);
  if ((destination === 'low' && selected) || (destination === 'high' && !selected)) return;
  if (!selected && seat.lowIds.length >= 2) { toast('上墩住满啦，先点一张换回来。'); return; }
  const before = positions(playerNodes); if (droppedRect) before.set(id, droppedRect);
  state = selectLow(state, seatId, selected ? seat.lowIds.filter(value => value !== id) : [...seat.lowIds, id]);
  state.activeSeat = seatId; save(); render(); animateMove(playerNodes, before); sound();
}
async function animate(node, frames, options) {
  if (reducedMotion.matches) return;
  await node.animate(frames, { fill: 'both', ...options }).finished.catch(() => {});
}
async function chipFlight(from, to, amount, delay = 0, duration = 440) {
  if (reducedMotion.matches) return;
  const chip = makeChip(amount); chip.classList.add('flying-chip'); chip.tabIndex = -1;
  chip.removeAttribute('data-value'); chip.setAttribute('aria-hidden', 'true');
  const size = 38;
  chip.style.cssText += `;left:${from.left + from.width / 2 - size / 2}px;top:${from.top + from.height / 2 - size / 2}px;width:${size}px;height:${size}px`;
  $('#fx-layer').append(chip);
  const dx = to.left + to.width / 2 - from.left - from.width / 2, dy = to.top + to.height / 2 - from.top - from.height / 2;
  await animate(chip, [{ transform: 'translate(0,0) scale(.9)', opacity: 0 }, { transform: `translate(${dx * .5}px,${dy * .5 - 40}px) rotate(120deg) scale(1.1)`, opacity: 1, offset: .5 }, { transform: `translate(${dx}px,${dy}px) rotate(240deg) scale(.75)`, opacity: 1 }], { duration, delay, easing: 'ease-in-out' });
  chip.remove();
}
async function flyCard(node) {
  const origin = $('#shoe').getBoundingClientRect(), target = node.getBoundingClientRect();
  // Hidden mobile hands receive their cards at the corresponding seat marker.
  const seatId = Number(node.dataset.seatId);
  const destination = mobile.matches && seatId && seatId !== state.activeSeat ? views.get(seatId).bet.getBoundingClientRect() : target;
  const clone = back(); clone.classList.add('flying-card');
  clone.style.cssText = `left:${origin.left}px;top:${origin.top}px;width:${target.width}px;height:${target.height}px;--card-w:${target.width}px;--card-h:${target.height}px`;
  $('#fx-layer').append(clone);
  await animate(clone, [{ transform: 'translate(0,0) rotate(-18deg) scale(.9)' }, { transform: `translate(${destination.left - origin.left}px,${destination.top - origin.top}px) rotate(0deg)` }], { duration: 320, easing: 'cubic-bezier(.2,.6,.25,1)' });
  clone.remove(); dealtIds.add(node.dataset.cardId); node.classList.remove('undealt'); sound();
}
async function startDeal() {
  if (busy || state.phase !== 'betting' || !totalWager(state)) return;
  state = startRound(state); busy = true; resetVisuals();
  dealerStage = 'dealt'; playerFaceUp = false; save(); render();
  $('#dealer-avatar').classList.add('thinking'); say('deal', { hands: activeSeats(state).length });
  const flights = [], playing = activeSeats(state);
  for (let i = 0; i < 7; i++) {
    for (const seat of playing) { flights.push(flyCard(playerNodes.get(seat.cards[i].id))); await wait(52); }
    flights.push(flyCard(dealerNodes.get(state.dealer[i].id))); await wait(52);
  }
  await Promise.all(flights);
  const before = positions(dealerNodes); dealerStage = 'set'; renderDealer(); animateMove(dealerNodes, before); await wait(420);
  if (state.mode === 'open') {
    for (const card of [...houseWay(state.dealer).low, ...houseWay(state.dealer).high]) { shownDealer.add(card.id); setFace(dealerNodes.get(card.id), true); sound(); await wait(55); }
  }
  for (const node of playerNodes.values()) { setFace(node, true); await wait(30); }
  playerFaceUp = true; await wait(300); busy = false;
  $('#dealer-avatar').classList.remove('thinking'); render();
  say(state.mode === 'open' ? 'open' : 'hidden');
}
function highlight(seatId, hand) {
  comparisons.set(seatId, { ...comparisons.get(seatId), [hand]: true }); renderSeats();
  const zone = views.get(seatId)[`${hand}Zone`]; zone.classList.remove('compare-flash'); void zone.offsetWidth; zone.classList.add('compare-flash');
}
async function payWager(step) {
  const spot = betButton(step.seatId, step.kind).getBoundingClientRect();
  const bank = $('#banker-chips').getBoundingClientRect();
  if (step.net !== 0) await chipFlight(step.net > 0 ? bank : spot, step.net > 0 ? spot : bank, step.wager, 0, REVEAL_SPEEDS[revealSpeed].chip);
  settlement.completed.add(step.key); render(); sound('chip');
  const node = document.createElement('span'); node.className = `floating-verdict ${netClass(step.net)}`; node.textContent = `${step.label} ${signed(step.net)}`;
  node.style.cssText = `left:${spot.left + spot.width / 2}px;top:${spot.top - 14}px`; $('#fx-layer').append(node);
  // Keep only this wager's movement in flight before advancing to the next.
  await Promise.all([animate(node, [{ opacity: 0, transform: 'translate(-50%,0) scale(.9)' }, { opacity: 1, transform: 'translate(-50%,-16px)', offset: .25 }, { opacity: 0, transform: 'translate(-50%,-34px)' }], { duration: REVEAL_SPEEDS[revealSpeed].rowHold, easing: 'ease-out' }), revealPause('rowHold')]);
  node.remove();
}
function celebrate() {
  if (state.result.net <= 0) return;
  sound('win'); if (reducedMotion.matches) return;
  $('#celebration').replaceChildren(...Array.from({ length: 28 }, (_, i) => {
    const node = document.createElement('i'); node.className = 'confetti';
    node.style.cssText = `--x:${i * 37 % 100}%;--delay:${i % 7 * .08}s;--confetti-color:${['#edd49b', '#c2a267', '#e8d7b7', '#9cab7a'][i % 4]}`; return node;
  }));
}
async function reveal() {
  if (busy || state.phase !== 'arranging' || !allReady(state)) return;
  busy = true; state = { ...state, phase: 'revealing' }; save();
  // Preview the immutable ledger once; saved money commits once at the end.
  // A reload while revealing completes that same ledger without replaying credit.
  const preview = finishRound(state);
  const playing = activeSeats(preview);
  settlement = { preview, steps: settlementSteps(preview), completed: new Set(), activeSeatId: playing[0].id, currentKey: null };
  state.activeSeat = playing[0].id; render(); say('reveal');
  const dealerHand = houseWay(state.dealer);
  for (const card of [...dealerHand.low, ...dealerHand.high]) {
    if (!shownDealer.has(card.id)) { shownDealer.add(card.id); setFace(dealerNodes.get(card.id), true); sound(); await revealPause('flip'); }
  }
  renderDealer(); await revealPause('flipPause');
  for (const seat of playing) {
    settlement.activeSeatId = seat.id; state.activeSeat = seat.id; render();
    if (seat.wager) {
      highlight(seat.id, 'low'); await revealPause('compare');
      highlight(seat.id, 'high'); await revealPause('compare');
    }
    for (const step of settlement.steps.filter(step => step.seatId === seat.id)) {
      settlement.currentKey = step.key; render(); await payWager(step);
    }
    settlement.currentKey = null; render(); await revealPause('seatHold');
  }
  const lastSeat = state.activeSeat;
  state = { ...preview, activeSeat: lastSeat }; settlement = null; busy = false;
  save(); render(); celebrate();
  say(resultDialogueEvent(state.result), { net: signed(state.result.net), wins: state.result.counts.win, losses: state.result.counts.loss, pushes: state.result.counts.push });
}
function isSuppressed(node, event) {
  if ((suppressClick.get(node) || 0) <= performance.now()) return false;
  event.preventDefault(); event.stopPropagation(); return true;
}
function dragTarget(event, data) {
  const hit = document.elementFromPoint(event.clientX, event.clientY);
  if (data.kind === 'card') {
    const zone = hit?.closest('.hand-zone');
    return zone && Number(zone.dataset.seatId) === data.seatId ? zone : null;
  }
  if (data.kind === 'wager') {
    const tray = $('.chip-tray'), rect = tray.getBoundingClientRect();
    return event.clientX >= rect.left - 12 && event.clientX <= rect.right + 12 && event.clientY >= rect.top - 14 && event.clientY <= rect.bottom + 14 ? tray : null;
  }
  const padding = event.pointerType === 'touch' ? 18 : 12;
  return [...document.querySelectorAll('.bet-circle, .side-bet-circle')].filter(node => !node.disabled).map(node => {
    const rect = node.getBoundingClientRect();
    const distance = Math.hypot(event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2);
    return { node, score: distance / (Math.max(rect.width, rect.height) / 2 + padding) };
  }).filter(item => item.score <= 1).sort((a, b) => a.score - b.score)[0]?.node ?? null;
}
function attachDrag(node, data) {
  let drag;
  node.addEventListener('pointerdown', event => {
    if (event.button !== 0 || busy || node.disabled) return;
    if (data.kind === 'card' && state.phase !== 'arranging') return;
    if (data.kind !== 'card' && !['betting', 'settled'].includes(state.phase)) return;
    const amount = data.kind === 'wager' ? topChip(state.seats.find(seat => seat.id === data.seatId), data.betKind) : data.amount;
    if (data.kind === 'wager' && !amount) return;
    drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, rect: node.getBoundingClientRect(), amount, direction: chipDirection, ghost: null, target: null };
    node.setPointerCapture(event.pointerId);
  });
  const clearTarget = () => { drag?.target?.classList.remove('drop-target'); if (drag) drag.target = null; };
  node.addEventListener('pointermove', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.ghost && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
    event.preventDefault();
    if (!drag.ghost) {
      const clone = data.kind === 'wager' ? makeChip(drag.amount) : node.cloneNode(true);
      for (const attribute of ['id', 'data-card-id', 'data-owner', 'data-seat-id', 'data-value']) clone.removeAttribute(attribute);
      clone.classList.remove('interactive'); clone.disabled = false; clone.tabIndex = -1;
      const ghost = document.createElement('div'); ghost.className = data.kind === 'card' ? 'card-drag-ghost' : 'chip-drag-ghost';
      drag.width = data.kind === 'wager' ? 40 : drag.rect.width; drag.height = data.kind === 'wager' ? 40 : drag.rect.height;
      ghost.style.cssText = `position:fixed;left:0;top:0;width:${drag.width}px;height:${drag.height}px;pointer-events:none;z-index:100;--card-w:${drag.width}px;--card-h:${drag.height}px`;
      clone.style.width = '100%'; clone.style.height = '100%'; ghost.append(clone); $('#fx-layer').append(ghost);
      drag.ghost = ghost; node.classList.add('dragging');
      if (data.kind === 'wager') document.body.classList.add('returning-chip');
    }
    drag.ghost.style.transform = `translate(${event.clientX - drag.width / 2}px,${event.clientY - drag.height / 2}px) rotate(-5deg)`;
    clearTarget(); drag.target = dragTarget(event, data); drag.target?.classList.add('drop-target');
  });
  const end = (event, canceled = false) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const current = drag, target = dragTarget(event, data);
    clearTarget(); drag = null; node.classList.remove('dragging'); document.body.classList.remove('returning-chip');
    if (node.hasPointerCapture(event.pointerId)) node.releasePointerCapture(event.pointerId);
    if (!current.ghost) return;
    suppressClick.set(node, performance.now() + 450);
    const rect = current.ghost.getBoundingClientRect(); current.ghost.remove();
    if (canceled || !target) return;
    if (data.kind === 'chip') placeChipAt(current.amount, Number(target.dataset.sideSeat ?? target.dataset.betSeat), target.dataset.sideKind ?? 'main', rect, current.direction);
    else if (data.kind === 'wager') placeChipAt(current.amount, data.seatId, data.betKind, null, 'remove');
    else moveCard(data.seatId, data.cardId, target.dataset.hand, rect);
  };
  node.addEventListener('pointerup', event => end(event));
  node.addEventListener('pointercancel', event => end(event, true));
  node.addEventListener('lostpointercapture', event => { if (drag) end(event, true); });
}

for (const id of SEAT_IDS) {
  const root = document.createElement('section'); root.className = 'seat-station'; root.dataset.seatId = id; root.setAttribute('aria-label', `${id} 号位手牌`);
  root.innerHTML = `<div class="seat-hands"><div class="hand-zone" data-seat-id="${id}" data-hand="low"><div class="hand-meta"><span>上墩 · 2 张</span><b>LOW</b></div><div class="hand-row low" data-seat-low="${id}"></div></div><div class="hand-zone" data-seat-id="${id}" data-hand="high"><div class="hand-meta"><span>下墩 · 5 张</span><b>HIGH</b></div><div class="hand-row high" data-seat-high="${id}"></div></div></div><div class="seat-foot"><button type="button" class="seat-name" data-select-seat="${id}"><b>0${id}</b>${id} 号位</button><div class="bet-cluster"><button type="button" class="bet-circle" data-bet-seat="${id}"><span class="seat-chip-stack" aria-hidden="true"></span><span>＋</span></button>${SIDE_BETS.map(bet => `<button type="button" class="side-bet-circle ${bet.id}" data-side-seat="${id}" data-side-kind="${bet.id}"><span>${bet.id === 'fortune' ? 'BONUS' : bet.short}</span><b>+</b><small></small></button>`).join('')}</div><div class="seat-status"></div></div>`;
  $('#table-seats').append(root);
  const view = { root, low: root.querySelector('.hand-row.low'), high: root.querySelector('.hand-row.high'), lowZone: root.querySelector('[data-hand=low]'), highZone: root.querySelector('[data-hand=high]'), select: root.querySelector('.seat-name'), bet: root.querySelector('.bet-circle'), status: root.querySelector('.seat-status'), sides: Object.fromEntries(SIDE_BETS.map(bet => [bet.id, root.querySelector(`[data-side-kind=${bet.id}]`)])) };
  views.set(id, view); view.select.addEventListener('click', () => chooseSeat(id)); view.bet.addEventListener('click', event => { if (!isSuppressed(view.bet, event)) openWagerEditor(id, 'main'); });
  attachDrag(view.bet, { kind: 'wager', seatId: id, betKind: 'main' });
  for (const bet of SIDE_BETS) {
    const button = view.sides[bet.id];
    button.addEventListener('click', event => { if (!isSuppressed(button, event)) openWagerEditor(id, bet.id); });
    attachDrag(button, { kind: 'wager', seatId: id, betKind: bet.id });
  }
}
for (const amount of CHIP_VALUES) {
  const node = makeChip(amount); node.setAttribute('aria-label', `下注 ${money(amount)}，可拖到任意座位`);
  node.addEventListener('click', event => { if (!isSuppressed(node, event)) placeChipAt(amount, state.activeSeat, activeBetKind, node.getBoundingClientRect()); });
  attachDrag(node, { kind: 'chip', amount }); $('#chip-rack').append(node);
}
// Printed felt odds are always present before betting; share the real payout data.
const compactFortuneNames = {
  '天然七张同花顺': '7张同花顺(无鬼)',
  '皇家同花顺 + 同花 KQ': '皇家＋同花KQ',
  '含 Joker 七张同花顺': '7张同花顺(有鬼)'
};
const feltFortuneRows = rows => rows.map(([label, odds]) => `<div data-fortune-hand="${label}" data-fortune-odds="${odds}"><dt><span class="fortune-hand-full">${label}</span><span class="fortune-hand-compact">${compactFortuneNames[label] ?? label}</span></dt><dd>${odds.toLocaleString('en-US')}:1</dd></div>`).join('');
const fortuneSchedule = SIDE_BETS.find(bet => bet.id === 'fortune').paytable;
$('#fortune-felt-paytable').innerHTML = `<div class="fortune-felt-column common"><h3>FORTUNE BONUS <small>成牌净赢赔率</small></h3><dl>${feltFortuneRows(fortuneSchedule.slice(5))}</dl><p>原始7张牌 · 只付最高奖 · 本金另退</p></div><div class="fortune-felt-column premium"><h3>FORTUNE BONUS <small>特别成牌</small></h3><dl>${feltFortuneRows(fortuneSchedule.slice(0, 5))}</dl><p>仅三对／两对／一对／高牌不中奖</p></div>`;

for (const bet of SIDE_BETS) {
  const section = document.createElement('section'); section.className = `side-option ${bet.id}`;
  section.innerHTML = `<div class="side-option-header"><span class="side-seal">${bet.short}</span><div><h3>${bet.name}</h3><p>${bet.subtitle}</p></div></div><label for="side-${bet.id}">下注金额 $</label><input id="side-${bet.id}" type="text" inputmode="decimal" autocomplete="off" value="0"><div class="side-presets">${[0, 1, 5, 10, 25].map(amount => `<button type="button" data-side-preset="${bet.id}" data-amount="${amount}">${amount ? `$${amount}` : '取消'}</button>`).join('')}</div><p id="side-${bet.id}-result" class="side-settlement"></p><details><summary>查看赔率</summary><dl>${bet.paytable.map(([label, odds]) => `<div><dt>${label}</dt><dd>${odds.toLocaleString()}:1</dd></div>`).join('')}</dl></details>`;
  $('#side-bet-options').append(section);
}
function openSideBets(id = state.activeSeat) {
  if (busy || !['betting', 'settled'].includes(state.phase)) return;
  const seat = state.seats.find(item => item.id === id);
  chooseSeat(id);
  const settled = state.phase === 'settled';
  $('#side-bet-error').textContent = '';
  $('#side-bet-title').textContent = `${id}号位 · 边注与赔率`;
  for (const { id: kind } of SIDE_BETS) {
    const input = $(`#side-${kind}`); input.value = String(seat.sideBets[kind] / 100); input.disabled = false;
    const result = seat.sideResult?.[kind];
    $(`#side-${kind}-result`).textContent = settled && result?.wager ? `${result.label}${result.odds > 0 ? ` · ${result.odds}:1` : ''} · 净${signed(result.net)}` : '';
  }
  for (const button of document.querySelectorAll('[data-side-preset]')) button.disabled = false;
  $('#side-bet-submit').hidden = false;
  $('#side-bet-dialog').showModal();
}
$('#side-bet-open').addEventListener('click', () => openSideBets());
$('#side-bet-close').addEventListener('click', () => $('#side-bet-dialog').close());
$('#side-bet-form').addEventListener('submit', event => {
  event.preventDefault(); if (busy || !['betting', 'settled'].includes(state.phase)) return;
  try {
    const amounts = SIDE_BETS.map(bet => [bet.id, parseBetAmount($(`#side-${bet.id}`).value)]);
    const before = sideWager(currentSeat());
    const next = changeTableWagers(state, amounts.map(([kind, amount]) => ({ seatId: state.activeSeat, kind, amount })));
    if (state.phase === 'settled') resetVisuals();
    state = next; save(); render(); $('#side-bet-dialog').close(); sound('chip');
    betReaction(state.activeSeat, sideWager(currentSeat()) < before ? 'refund' : 'bet');
  } catch (error) { $('#side-bet-error').textContent = error.message; }
});
for (const button of document.querySelectorAll('[data-side-preset]')) button.addEventListener('click', () => { $(`#side-${button.dataset.sidePreset}`).value = button.dataset.amount; });
for (const profile of DEALERS) {
  const button = document.createElement('button'); button.type = 'button'; button.className = 'dealer-choice'; button.dataset.dealerChoice = profile.id;
  button.innerHTML = `<span class="dealer-choice-art"><img src="${profile.portrait}" alt="${profile.name}" width="180" height="220"></span><strong>${profile.name}<small>${profile.roman}</small></strong><span class="dealer-trait">${profile.personality}</span><p>${profile.description}</p><span class="dealer-choice-check">当班中 ✓</span>`;
  button.addEventListener('click', () => {
    if (busy) return;
    dealerId = profile.id; try { localStorage.setItem('koban-dealer', dealerId); } catch { /* Cosmetic preference only. */ }
    applyDealer(); $('#dealer-picker-dialog').close(); say('welcome');
  });
  $('#dealer-roster').append(button);
}
$('#dealer-picker-open').addEventListener('click', () => { if (!busy) $('#dealer-picker-dialog').showModal(); });
$('#dealer-picker-close').addEventListener('click', () => $('#dealer-picker-dialog').close());

$('#bet-form').addEventListener('submit', event => {
  event.preventDefault(); if (busy || !['betting', 'settled'].includes(state.phase)) return;
  try {
    const amount = parseBetAmount($('#bet-amount').value);
    applyWager(state.activeSeat, activeBetKind, amount, $('#bet-amount').getBoundingClientRect()); $('#bet-amount').value = String(amount / 100);
  } catch (error) { toast(error.message); }
});
for (const [selector, clear] of [['#undo-bet', false], ['#clear-bet', true]]) $(selector).addEventListener('click', () => {
  if (busy || !['betting', 'settled'].includes(state.phase)) return;
  try { applyWager(state.activeSeat, activeBetKind, clear ? 0 : wagerAt(currentSeat(), activeBetKind) - topChip(currentSeat(), activeBetKind)); }
  catch (error) { toast(error.message); }
});
for (const button of document.querySelectorAll('button[data-chip-direction]')) button.addEventListener('click', () => { chipDirection = button.dataset.chipDirection; renderControls(); });
$('#wager-edit-close').addEventListener('click', () => $('#wager-edit-dialog').close());
$('#wager-edit-form').addEventListener('submit', event => {
  event.preventDefault(); if (!editingBet || busy) return;
  try {
    applyWager(editingBet.seatId, editingBet.kind, parseBetAmount($('#wager-edit-amount').value), $('#wager-edit-amount').getBoundingClientRect());
    $('#wager-edit-dialog').close();
  } catch (error) { $('#wager-edit-error').textContent = error.message; }
});
for (const button of document.querySelectorAll('[data-wager-add]')) button.addEventListener('click', () => {
  try { $('#wager-edit-amount').value = String((parseBetAmount($('#wager-edit-amount').value) + Number(button.dataset.wagerAdd)) / 100); }
  catch (error) { $('#wager-edit-error').textContent = error.message; }
});
$('#wager-edit-clear').addEventListener('click', () => { $('#wager-edit-amount').value = '0'; });
$('#dealer-reveal').addEventListener('click', () => { if (!busy && state.phase === 'arranging' && allReady(state)) run(reveal()); });
for (const button of document.querySelectorAll('button[data-reveal-speed]')) button.addEventListener('click', () => {
  revealSpeed = button.dataset.revealSpeed;
  try { localStorage.setItem('koban-reveal-speed', revealSpeed); } catch { /* Cosmetic preference only. */ }
  renderControls();
});
$('#main-action').addEventListener('click', () => {
  if (busy) return;
  if (state.phase === 'betting') run(startDeal());
  else if (state.phase === 'settled') {
    if (state.wallet < 100) { openSetup(); return; }
    const previous = previousWager();
    nextHand();
    if (previous && previous <= state.wallet) { state = repeatBets(state); save(); run(startDeal()); }
  }
});
$('#repeat-bet').addEventListener('click', () => { if (!busy) nextHand(); });
for (const node of document.querySelectorAll('[data-mode]')) node.addEventListener('click', () => {
  if (busy || !['betting', 'settled'].includes(state.phase)) return;
  state.mode = node.dataset.mode; save(); renderControls(); say(state.mode === 'open' ? 'open' : 'hidden');
});
function openSetup() {
  $('#setup-cancel').hidden = !hasSession; $('#starting-bankroll').value = String(state.initial / 100); $('#setup-dialog').showModal();
}
$('#new-session').addEventListener('click', () => { if (!busy && ['betting', 'settled'].includes(state.phase)) openSetup(); });
$('#setup-cancel').addEventListener('click', () => $('#setup-dialog').close());
$('#setup-dialog').addEventListener('cancel', event => { if (!hasSession) event.preventDefault(); });
for (const node of document.querySelectorAll('[data-bankroll]')) node.addEventListener('click', () => { $('#starting-bankroll').value = node.dataset.bankroll; });
$('#setup-form').addEventListener('submit', event => {
  event.preventDefault(); const input = $('#starting-bankroll'); if (!input.reportValidity()) return;
  const dollars = Number(input.value); if (!Number.isInteger(dollars) || dollars < 1 || dollars > 1000000) return;
  state = createSession(dollars * 100, state.mode, state.sound); hasSession = true; resetVisuals(); save(); render();
  $('#setup-dialog').close(); say('welcome');
});
$('#rules-open').addEventListener('click', () => $('#rules-dialog').showModal());
for (const selector of ['#rules-close', '#rules-done']) $(selector).addEventListener('click', () => $('#rules-dialog').close());
$('#sound-toggle').addEventListener('click', () => { state.sound = !state.sound; save(); renderControls(); sound('chip'); });
$('#fullscreen-toggle').addEventListener('click', async () => {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
  catch { toast('这个浏览器暂时不支持全屏。'); }
});
mobile.addEventListener('change', () => renderControls());
if (state.phase === 'revealing') { state = finishRound(state); save(); }
applyDealer(); restoreVisuals(); render(); say('welcome'); if (hasSession) save(); else openSetup();

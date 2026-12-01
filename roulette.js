import {
  observeSharedAccount, signInToSharedAccount, observeSharedBalance,
  recordSharedAward,
} from './shared-wallet.js';

const $ = (id) => document.getElementById(id);
const RED = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const yen = (amount) => `${Math.round(amount).toLocaleString('ja-JP')}円`;
let balance = null, account = null, selectedAmount = 10, bets = [], spinning = false;
let stopBalance;
let wheelAngle = 0;
let audioEnabled = true, audioContext = null, lastTick = -1, lastTickAt = -Infinity;
let pendingRound = null;
const recentResults = [];
const pocketHighlights = new Map();
const POCKET_ORDER = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];

function polar(radius, angle) {
  const radians = (angle - 90) * Math.PI / 180;
  return [200 + radius * Math.cos(radians), 200 + radius * Math.sin(radians)];
}

function buildWheel() {
  const group = $('pockets');
  const highlightGroup = $('bet-highlights');
  const board = $('bets');
  const step = 360 / 37;
  POCKET_ORDER.forEach((number, index) => {
    const start = index * step, end = (index + 1) * step;
    const [x1,y1] = polar(194,start), [x2,y2] = polar(194,end);
    const [x3,y3] = polar(148,end), [x4,y4] = polar(148,start);
    const color = number === 0 ? '#176642' : RED.has(number) ? '#8e2028' : '#151817';
    const path = document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('d',`M ${x1} ${y1} A 194 194 0 0 1 ${x2} ${y2} L ${x3} ${y3} A 148 148 0 0 0 ${x4} ${y4} Z`);
    path.setAttribute('fill',color);path.setAttribute('stroke','#d6b36a');path.setAttribute('stroke-width','1.4');
    group.append(path);
    const highlight = path.cloneNode();
    highlight.setAttribute('fill', '#f6d77a55');
    highlight.setAttribute('stroke', '#fff0a8');
    highlight.setAttribute('stroke-width', '4');
    highlight.setAttribute('filter', 'drop-shadow(0 0 4px #ffe8a0)');
    highlight.setAttribute('display', 'none');
    highlightGroup.append(highlight);
    pocketHighlights.set(number, highlight);
    const [tx,ty]=polar(171,start+step/2);
    const label=document.createElementNS('http://www.w3.org/2000/svg','text');
    label.setAttribute('x',tx);label.setAttribute('y',ty);label.setAttribute('fill','#f1e6ca');label.setAttribute('font-size','12');label.setAttribute('font-family','Cinzel,serif');label.setAttribute('font-weight','700');label.setAttribute('text-anchor','middle');label.setAttribute('dominant-baseline','middle');label.setAttribute('transform',`rotate(${start+step/2} ${tx} ${ty})`);label.textContent=String(number);group.append(label);
  });
  // European table layout: 3, 2, 1 descend vertically in each of twelve columns.
  for (let row = 1; row <= 3; row++) {
    for (let column = 0; column < 12; column++) {
      const number = column * 3 + (4 - row);
      const cell = document.createElement('button');
      cell.type = 'button'; cell.className = `number-cell ${RED.has(number) ? 'red' : 'black'}`;
      cell.dataset.bet = 'number'; cell.dataset.number = String(number);
      cell.setAttribute('aria-pressed', 'false'); cell.setAttribute('aria-label', `数字 ${number} にベット`);
      cell.textContent = String(number); board.append(cell);
    }
  }
}

function renderWheelHighlights() {
  for (const [number, element] of pocketHighlights) {
    const selected = bets.some((bet) => bet.type === 'number' && bet.number === number);
    element.setAttribute('display', selected ? 'inline' : 'none');
  }
}

function renderBets() {
  const sum = bets.reduce((total, bet) => total + bet.amount, 0);
  document.querySelectorAll('[data-bet]').forEach((button) => {
    const matches=bets.filter((bet)=>bet.type===button.dataset.bet&&(bet.number===null||bet.number===undefined||bet.number===Number(button.dataset.number)));
    button.setAttribute('aria-pressed',String(matches.length>0));
    button.querySelector('.bet-marker')?.remove();
    if(matches.length){const marker=document.createElement('span');marker.className='bet-marker';marker.textContent=String(matches.length);button.append(marker);}
  });
  $('bet-list').textContent = bets.length
    ? `${bets.map((bet) => `${bet.label} ${yen(bet.amount)}`).join(' ／ ')}　<strong>BET TOTAL ${yen(sum)}</strong>`
    : '賭けはまだありません';
  renderWheelHighlights();
  $('spin').disabled = spinning || !account || balance === null || (!pendingRound && (!bets.length || sum > balance));
  $('spin').textContent = spinning ? 'THE WHEEL IS TURNING…' : pendingRound ? 'RETRY SETTLEMENT' : 'SPIN THE WHEEL';
  $('clear').disabled = spinning || Boolean(pendingRound);
}

function playTick(strength = 1) {
  if (!audioEnabled) return;
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === 'suspended') audioContext.resume();
    const oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
    oscillator.type = 'sine'; oscillator.frequency.value = 1150 + Math.random() * 260;
    gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.035 * strength, audioContext.currentTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.045);
    oscillator.connect(gain).connect(audioContext.destination); oscillator.start(); oscillator.stop(audioContext.currentTime + 0.05);
  } catch { /* Audio is an optional enhancement. */ }
}

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function animateWheel(number) {
  return new Promise((resolve) => {
    const wheel = $('wheel'), orbit = $('ball-orbit');
    const step = 360 / 37;
    const target = ((360 - (POCKET_ORDER.indexOf(number) + 0.5) * step) % 360 + 360) % 360;
    const delta = (target - ((wheelAngle % 360 + 360) % 360) + 360) % 360;
    const startWheel = wheelAngle, endWheel = wheelAngle + 360 * 7 + delta;
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1200 : 14000;
    const start = performance.now(), orbitTurns = 4, ballStartAngle = -35;
    const ballTravel = 360 * orbitTurns + ballStartAngle;
    orbit.style.transition = 'none'; orbit.style.inset = '11%'; orbit.style.transform = `rotate(${ballStartAngle}deg)`;
    wheel.style.transition = 'none'; wheel.style.transform = `rotate(${startWheel}deg)`;
    void wheel.offsetWidth;
    lastTick = -1; lastTickAt = -Infinity;
    const frame = (now) => {
      const t = Math.min(1, (now - start) / duration);
      // Quintic easing gives a long, visible coast and a decisive final settle.
      const eased = 1 - Math.pow(1 - t, 4.2);
      const angle = startWheel + (endWheel - startWheel) * eased;
      wheel.style.transform = `rotate(${angle}deg)`;
      // Start beside the pointer so the ball is visible immediately, then travel back to the pocket.
      const ballT = t;
      const ballEased = eased;
      orbit.style.transform = `rotate(${ballStartAngle - ballTravel * ballEased}deg)`;
      orbit.style.inset = `${11 + Math.max(0, (ballT - 0.68) / 0.32) * 6}%`;
      const tick = Math.floor((angle - startWheel) / step);
      if (tick !== lastTick && t < 0.985 && now - lastTickAt >= 65) {
        lastTick = tick;
        lastTickAt = now;
        const slow = Math.max(0.2, 1 - t * 0.8);
        playTick(slow);
      }
      if (t < 1) requestAnimationFrame(frame);
      else {
        wheelAngle = endWheel;
        wheel.style.transform = `rotate(${wheelAngle}deg)`;
        orbit.style.inset = '17%'; orbit.style.transform = `rotate(${-360 * orbitTurns}deg)`;
        resolve();
      }
    };
    requestAnimationFrame(frame);
  });
}

async function settlePendingRound() {
  const round = pendingRound;
  if (!round) return;
  try {
    await recordSharedAward(account.uid, round.roundId, round.net, 'roulette', round.transaction);
    if (!round.net) $('status').textContent = '±0円　残高は変わりません。';
    else $('status').textContent = `${round.net > 0 ? '払戻し' : '今回の収支'} ${round.net > 0 ? '+' : ''}${yen(round.net)}　（賭け ${yen(round.stake)} / 払戻し ${yen(round.payout)}）`;
    $('result-line').textContent = round.winningLabels.length ? `${round.winningLabels.join('・')} 的中！` : '今回は外れです';
    recentResults.unshift({ number: round.number, color: round.color }); recentResults.splice(10); renderHistory();
    bets = []; pendingRound = null;
  } catch (error) {
    $('status').textContent = `決済を記録できませんでした。同じ結果のまま再試行できます: ${error.message}`;
    $('result-line').textContent = `${round.number} ${round.color === 'red' ? '赤' : round.color === 'black' ? '黒' : '緑'} · 決済待ち`;
  }
}

function addBet(type, label, number = null) {
  if (spinning || pendingRound) return;
  const total = bets.reduce((sum, bet) => sum + bet.amount, 0);
  if (total + selectedAmount > 5000) { $('status').textContent = '1回の合計ベット上限は5,000円です。'; return; }
  if (balance !== null && total + selectedAmount > balance) { $('status').textContent = '共通残高が足りません。'; return; }
  bets.push({ type, label, number, amount: selectedAmount });
  $('status').textContent = '';
  renderBets();
}

function wins(bet, number) {
  if (bet.type === 'number') return number === bet.number;
  if (number === 0) return false;
  if (bet.type === 'red') return RED.has(number);
  if (bet.type === 'black') return !RED.has(number);
  if (bet.type === 'odd') return number % 2 === 1;
  if (bet.type === 'even') return number % 2 === 0;
  if (bet.type === 'low') return number >= 1 && number <= 18;
  if (bet.type === 'high') return number >= 19 && number <= 36;
  if (bet.type === 'dozen1') return number >= 1 && number <= 12;
  if (bet.type === 'dozen2') return number >= 13 && number <= 24;
  if (bet.type === 'dozen3') return number >= 25 && number <= 36;
  return false;
}

function payoutFor(bet) {
  if (bet.type === 'number') return bet.amount * 36;
  if (bet.type.startsWith('dozen')) return bet.amount * 3;
  return bet.amount * 2;
}

async function spin() {
  if (spinning || !account || balance === null) return;
  if (pendingRound) {
    spinning = true; renderBets();
    await settlePendingRound();
    spinning = false; renderBets();
    return;
  }
  if (!bets.length) return;
  const stake = bets.reduce((sum, bet) => sum + bet.amount, 0);
  if (stake > balance) { $('status').textContent = '共通残高が足りません。'; return; }
  spinning = true;
  renderBets();
  $('status').textContent = 'ボールが回転中です。結果が出るまでお待ちください。';
  $('result-line').textContent = 'ボールの行方を見届けてください…';
  $('wheel-result').classList.remove('show');
  $('wheel-result').setAttribute('aria-hidden', 'true');
  $('result').textContent = '?';
  $('result-color').textContent = 'THE BALL IS IN MOTION';
  const result = new Uint32Array(1);
  const rejectionLimit = Math.floor(0x100000000 / 37) * 37;
  do { crypto.getRandomValues(result); } while (result[0] >= rejectionLimit);
  const number = result[0] % 37;
  const landedColor = number === 0 ? 'green' : RED.has(number) ? 'red' : 'black';
  const winning = bets.filter((bet) => wins(bet, number));
  const payout = winning.reduce((sum, bet) => sum + payoutFor(bet), 0);
  const net = payout - stake;
  const roundId = `roulette_${Date.now()}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  await animateWheel(number);
  playTick(1.8);
  await wait(450);
  $('result').textContent = String(number);
  $('result-color').textContent = landedColor === 'red' ? 'RED · 赤' : landedColor === 'black' ? 'BLACK · 黒' : 'ZERO · 緑';
  $('result-plaque').className = `result-plaque ${landedColor}`;
  $('wheel-result').classList.add('show');
  $('wheel-result').setAttribute('aria-hidden', 'false');
  pendingRound = {
    roundId, number, color: landedColor, stake, payout, net,
    winningLabels: winning.map((bet) => bet.label),
    transaction: {
      action: 'spin', number, color: landedColor, stake, payout, net,
      bets: bets.map(({ type, number: betNumber, amount }) => ({ type, number: betNumber, amount })),
    },
  };
  await settlePendingRound();
  spinning = false;
  renderBets();
}

function renderHistory(){ $('history').replaceChildren(...recentResults.map(({number,color})=>{const item=document.createElement('span');item.className=`last-number ${color}`;item.textContent=String(number);return item;})); }

buildWheel();
observeSharedAccount((current) => {
  account = current;
  if (stopBalance) stopBalance();
  if (!account) { $('balance').textContent = '未接続'; $('login').textContent = 'Googleでログイン'; renderBets(); return; }
  $('login').textContent = `接続中：${account.displayName}`;
  stopBalance = observeSharedBalance(account.uid, (value) => {
    balance = value;
    $('balance').textContent = value === null ? '読み込み中…' : yen(value);
    renderBets();
  }, (error) => { balance = null; $('status').textContent = error.message; renderBets(); });
});
$('login').addEventListener('click', async () => {
  try { await signInToSharedAccount(); }
  catch (error) { $('status').textContent = error.message || 'ログインできませんでした。'; }
});
document.querySelectorAll('[data-amount]').forEach((button) => button.addEventListener('click', () => {
  selectedAmount = Number(button.dataset.amount);
  document.querySelectorAll('[data-amount]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
  $('selected-amount').textContent = yen(selectedAmount);
}));
$('sound-toggle').addEventListener('click', () => {
  audioEnabled = !audioEnabled;
  $('sound-toggle').setAttribute('aria-pressed', String(audioEnabled));
  $('sound-toggle').setAttribute('aria-label', audioEnabled ? 'サウンドをミュート' : 'サウンドを有効化');
  $('sound-toggle').textContent = audioEnabled ? '♫' : '♪̸';
});
document.querySelectorAll('[data-bet]').forEach((button) => button.addEventListener('click', () => addBet(button.dataset.bet, button.dataset.number === undefined ? button.textContent.trim() : `数字 ${button.dataset.number}`, button.dataset.number === undefined ? null : Number(button.dataset.number))));
$('clear').addEventListener('click', () => { if (!spinning && !pendingRound) { bets = []; renderBets(); } });
$('spin').addEventListener('click', spin);
renderBets();

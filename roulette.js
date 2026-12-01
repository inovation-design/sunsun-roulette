import {
  observeSharedAccount, signInToSharedAccount, observeSharedBalance,
  recordSharedAward, mountEmailAuthControls,
} from './shared-wallet.js';

const $ = (id) => document.getElementById(id);
const RED = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const yen = (amount) => `${Math.round(amount).toLocaleString('ja-JP')}円`;
let balance = null, account = null, selectedAmount = 10, bets = [], spinning = false;
let stopBalance;
let wheelAngle = 0;
const recentResults = [];
const POCKET_ORDER = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];

function polar(radius, angle) {
  const radians = (angle - 90) * Math.PI / 180;
  return [200 + radius * Math.cos(radians), 200 + radius * Math.sin(radians)];
}

function buildWheel() {
  const group = $('pockets');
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
    const [tx,ty]=polar(171,start+step/2);
    const label=document.createElementNS('http://www.w3.org/2000/svg','text');
    label.setAttribute('x',tx);label.setAttribute('y',ty);label.setAttribute('fill','#f1e6ca');label.setAttribute('font-size','12');label.setAttribute('font-family','Cinzel,serif');label.setAttribute('font-weight','700');label.setAttribute('text-anchor','middle');label.setAttribute('dominant-baseline','middle');label.setAttribute('transform',`rotate(${start+step/2} ${tx} ${ty})`);label.textContent=String(number);group.append(label);
    if(number!==0){const cell=document.createElement('button');cell.type='button';cell.className=`bet-cell ${RED.has(number)?'redpick':'blackpick'}`;cell.dataset.bet='number';cell.dataset.number=String(number);cell.setAttribute('aria-pressed','false');cell.setAttribute('aria-label',`数字 ${number} にベット`);cell.textContent=String(number);board.append(cell);}
  });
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
  $('spin').disabled = spinning || !account || balance === null || !bets.length || sum > balance;
}

function addBet(type, label, number = null) {
  if (spinning) return;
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
  if (spinning || !account || balance === null || !bets.length) return;
  const stake = bets.reduce((sum, bet) => sum + bet.amount, 0);
  if (stake > balance) { $('status').textContent = '共通残高が足りません。'; return; }
  spinning = true;
  renderBets();
  $('status').textContent = 'スピン中…';
  $('result-line').textContent = 'ルーレットが回っています';
  const result = new Uint32Array(1);
  const rejectionLimit = Math.floor(0x100000000 / 37) * 37;
  do { crypto.getRandomValues(result); } while (result[0] >= rejectionLimit);
  const number = result[0] % 37;
  const landedColor = number === 0 ? 'green' : RED.has(number) ? 'red' : 'black';
  const winning = bets.filter((bet) => wins(bet, number));
  const payout = winning.reduce((sum, bet) => sum + payoutFor(bet), 0);
  const net = payout - stake;
  const roundId = `roulette_${Date.now()}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const wheel=$('wheel'),step=360/37,current=((wheelAngle%360)+360)%360,target=((360-(POCKET_ORDER.indexOf(number)+.5)*step)%360+360)%360;
  const delta=(target-current+360)%360;wheel.style.transition='none';wheel.style.transform=`rotate(${wheelAngle}deg)`;void wheel.offsetWidth;
  wheel.style.transition='transform 4.2s cubic-bezier(.11,.68,.14,1)';wheelAngle+=360*5+delta;wheel.style.transform=`rotate(${wheelAngle}deg)`;
  await new Promise((resolve) => setTimeout(resolve, 4250));
  $('result').textContent = String(number);
  $('result').className = `result ${landedColor}`;
  try {
    await recordSharedAward(account.uid, roundId, net, 'roulette', {
      action: 'spin', number, color: landedColor, stake, payout, net,
      bets: bets.map(({ type, number: betNumber, amount }) => ({ type, number: betNumber, amount })),
    });
    if (!net) $('status').textContent = '±0円　残高は変わりません。';
    else $('status').textContent = `${net > 0 ? '払戻し' : '今回の収支'} ${net > 0 ? '+' : ''}${yen(net)}　（賭け ${yen(stake)} / 払戻し ${yen(payout)}）`;
    $('result-line').textContent = winning.length ? `${winning.map((bet) => bet.label).join('・')} 的中！` : '今回は外れです';
    recentResults.unshift({number,color:landedColor});recentResults.splice(10);renderHistory();
    bets = [];
  } catch (error) {
    $('status').textContent = `結果を共通残高に記録できませんでした: ${error.message}`;
    $('result-line').textContent = `${number} ${landedColor === 'red' ? '赤' : landedColor === 'black' ? '黒' : '0'}`;
  } finally {
    spinning = false;
    renderBets();
  }
}

function renderHistory(){ $('history').replaceChildren(...recentResults.map(({number,color})=>{const item=document.createElement('span');item.className=`history-chip ${color}`;item.textContent=String(number);return item;})); }

buildWheel();
mountEmailAuthControls($('login'), $('status'));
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
document.querySelectorAll('[data-bet]').forEach((button) => button.addEventListener('click', () => addBet(button.dataset.bet, button.textContent.trim(), button.dataset.number === undefined ? null : Number(button.dataset.number))));
$('add-number').addEventListener('click', () => {
  const number = Number($('number-input').value);
  if (!Number.isInteger(number) || number < 0 || number > 36) { $('status').textContent = '0〜36の数字を指定してください。'; return; }
  addBet('number', `数字 ${number}`, number);
});
$('clear').addEventListener('click', () => { if (!spinning) { bets = []; renderBets(); } });
$('spin').addEventListener('click', spin);
renderBets();

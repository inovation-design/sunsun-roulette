import {
  observeSharedAccount, signInToSharedAccount, observeSharedBalance,
  recordSharedAward, mountEmailAuthControls,
} from './shared-wallet.js';

const $ = (id) => document.getElementById(id);
const RED = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const yen = (amount) => `${Math.round(amount).toLocaleString('ja-JP')}円`;
let balance = null, account = null, selectedAmount = 10, bets = [], spinning = false;
let stopBalance;

function renderBets() {
  const sum = bets.reduce((total, bet) => total + bet.amount, 0);
  $('bet-list').textContent = bets.length
    ? `${bets.map((bet) => `${bet.label} ${yen(bet.amount)}`).join(' ／ ')}　合計 ${yen(sum)}`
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
  $('wheel').classList.remove('spin');
  void $('wheel').offsetWidth;
  $('wheel').classList.add('spin');
  await new Promise((resolve) => setTimeout(resolve, 2100));
  $('wheel').classList.remove('spin');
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
    bets = [];
  } catch (error) {
    $('status').textContent = `結果を共通残高に記録できませんでした: ${error.message}`;
    $('result-line').textContent = `${number} ${landedColor === 'red' ? '赤' : landedColor === 'black' ? '黒' : '0'}`;
  } finally {
    spinning = false;
    renderBets();
  }
}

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

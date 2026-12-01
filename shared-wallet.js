// Shared account and wallet reader for all SUNSUN games (Firebase Spark).
// Include this module from each game and call connectSharedWallet(). The
// wallet remains read-only until that game's settlement flow is migrated.
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, EmailAuthProvider, signInWithPopup, createUserWithEmailAndPassword, signInWithEmailAndPassword, linkWithCredential, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getDatabase, ref, get, onValue, runTransaction } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

export const sharedFirebaseConfig = Object.freeze({
  apiKey: 'AIzaSyBzfBe_pa-GRb3tjnxO0C7T0VQraPBJt5c',
  authDomain: 'ueno-f54d8.firebaseapp.com',
  databaseURL: 'https://ueno-f54d8-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'ueno-f54d8',
  appId: '1:613667467705:web:f20d20f06cfd3769f50668',
  messagingSenderId: '613667467705',
});

const app = getApps().find((candidate) => candidate.name === 'sunsun-shared-wallet')
  || initializeApp(sharedFirebaseConfig, 'sunsun-shared-wallet');
const auth = getAuth(app);
const db = getDatabase(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

export function observeSharedAccount(onChange) {
  return onAuthStateChanged(auth, (user) => {
    if (user) localStorage.setItem('sunsunSharedUid', user.uid);
    else localStorage.removeItem('sunsunSharedUid');
    onChange(user ? {
    uid: user.uid,
    displayName: user.displayName || 'プレイヤー',
    email: user.email || '',
    } : null);
  });
}

export async function signInToSharedAccount() {
  const credential = await signInWithPopup(auth, provider);
  return { uid: credential.user.uid, displayName: credential.user.displayName || 'プレイヤー' };
}

export async function createEmailAccount(email, password) {
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
  return { uid: result.user.uid, displayName: result.user.displayName || email.trim() };
}

export async function signInWithEmailAccount(email, password) {
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return { uid: result.user.uid, displayName: result.user.displayName || email.trim() };
}

export async function linkEmailPasswordToCurrentAccount(email, password) {
  if (!auth.currentUser) throw new Error('先にGoogleログインしてください。');
  const credential = EmailAuthProvider.credential(email.trim(), password);
  const result = await linkWithCredential(auth.currentUser, credential);
  return { uid: result.user.uid, displayName: result.user.displayName || email.trim() };
}

export function mountEmailAuthControls(googleButton, statusEl) {
  if (!googleButton || googleButton.parentElement.querySelector('[data-email-auth]')) return;
  if (!document.getElementById('sunsun-auth-style')) {
    const style = document.createElement('style');
    style.id = 'sunsun-auth-style';
    style.textContent = `.sunsun-auth{margin-top:14px;padding:16px;border:1px solid rgba(210,184,122,.25);border-radius:14px;background:rgba(5,12,9,.34);color:inherit}.sunsun-auth__title{margin:0 0 4px;font-size:14px;font-weight:750}.sunsun-auth__hint{margin:0 0 14px;opacity:.72;font-size:11px;line-height:1.6}.sunsun-auth__tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;margin-bottom:14px;border:1px solid rgba(255,255,255,.1);border-radius:10px;background:rgba(0,0,0,.22)}.sunsun-auth__tab{padding:8px;border:0;border-radius:7px;background:transparent;color:inherit;opacity:.68;font:inherit;font-size:12px;cursor:pointer}.sunsun-auth__tab[aria-selected=true]{background:rgba(220,190,120,.18);opacity:1;font-weight:700}.sunsun-auth__label{display:block;margin:10px 0 5px;font-size:11px;font-weight:650}.sunsun-auth__input{width:100%;min-height:42px;padding:9px 11px;border:1px solid rgba(255,255,255,.16);border-radius:9px;background:rgba(0,0,0,.27);color:inherit;font:inherit;font-size:13px;box-sizing:border-box}.sunsun-auth__input:focus{outline:2px solid rgba(225,197,127,.6);outline-offset:1px}.sunsun-auth__password{display:flex;gap:7px}.sunsun-auth__password .sunsun-auth__input{flex:1;min-width:0}.sunsun-auth__show,.sunsun-auth__link{border:1px solid rgba(255,255,255,.16);border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:11px;cursor:pointer}.sunsun-auth__show{padding:0 10px}.sunsun-auth__submit{width:100%;min-height:42px;margin-top:14px;border:0;border-radius:9px;background:linear-gradient(180deg,#e6cf91,#c3a75f);color:#1a1710;font:inherit;font-size:13px;font-weight:750;cursor:pointer}.sunsun-auth__submit:disabled{opacity:.55;cursor:wait}.sunsun-auth__links{margin-top:14px;padding-top:10px;border-top:1px solid rgba(255,255,255,.1)}.sunsun-auth__links summary{cursor:pointer;font-size:11px;opacity:.8}.sunsun-auth__link{margin:9px 5px 0 0;padding:7px 9px}.sunsun-auth__error{min-height:1em;margin:10px 0 0;color:#f0b8a9;font-size:11px;line-height:1.5}`;
    document.head.append(style);
  }
  const box = document.createElement('div');
  box.dataset.emailAuth = 'true';
  box.className = 'sunsun-auth';
  box.innerHTML = '<h3 class="sunsun-auth__title">メールアドレスで続ける</h3><p class="sunsun-auth__hint">メールとパスワードで共通アカウントを作成・利用できます。</p><div class="sunsun-auth__tabs" role="tablist"><button type="button" class="sunsun-auth__tab" role="tab" data-mode="create" aria-selected="true">新規登録</button><button type="button" class="sunsun-auth__tab" role="tab" data-mode="login" aria-selected="false">ログイン</button></div><label class="sunsun-auth__label" for="sunsun-auth-email">メールアドレス</label><input id="sunsun-auth-email" class="sunsun-auth__input" type="email" autocomplete="email" placeholder="name@example.com"><label class="sunsun-auth__label" for="sunsun-auth-password">パスワード</label><div class="sunsun-auth__password"><input id="sunsun-auth-password" class="sunsun-auth__input" type="password" autocomplete="new-password" minlength="6" placeholder="6文字以上"><button class="sunsun-auth__show" type="button" data-action="show-password" aria-pressed="false">表示</button></div><button class="sunsun-auth__submit" type="button" data-action="submit">アカウントを作成</button><details class="sunsun-auth__links"><summary>Googleとメールのログインを連携</summary><button class="sunsun-auth__link" type="button" data-action="link-email">Googleにパスワードを追加</button><button class="sunsun-auth__link" type="button" data-action="link-google">メールアカウントにGoogleを連携</button></details><p class="sunsun-auth__error" data-auth-error role="status" aria-live="polite"></p>';
  googleButton.insertAdjacentElement('afterend', box);
  const emailInput = box.querySelector('#sunsun-auth-email');
  const passwordInput = box.querySelector('#sunsun-auth-password');
  const submitButton = box.querySelector('[data-action="submit"]');
  const errorEl = box.querySelector('[data-auth-error]');
  let mode = 'create';
  box.querySelectorAll('[data-mode]').forEach((tab) => tab.addEventListener('click', () => {
    mode = tab.dataset.mode;
    box.querySelectorAll('[data-mode]').forEach((item) => item.setAttribute('aria-selected', String(item === tab)));
    submitButton.textContent = mode === 'create' ? 'アカウントを作成' : 'ログイン';
    passwordInput.autocomplete = mode === 'create' ? 'new-password' : 'current-password';
    errorEl.textContent = '';
  }));
  const run = async (action) => {
    const email = emailInput.value.trim(), password = passwordInput.value;
    errorEl.textContent = '';
    try {
      if (action !== 'link-google' && (!email || !password)) throw new Error('メールアドレスとパスワードを入力してください。');
      if (action === 'login' || (action === 'submit' && mode === 'login')) await signInWithEmailAccount(email, password);
      else if (action === 'create' || (action === 'submit' && mode === 'create')) await createEmailAccount(email, password);
      else if (action === 'link-email') await linkEmailPasswordToCurrentAccount(email, password);
      else await linkGoogleToCurrentAccount();
      statusEl.textContent = 'アカウントを接続しました。共通残高を更新しています。';
    } catch (error) {
      const messages = { 'auth/operation-not-allowed': 'Firebase Consoleでメール／パスワード認証を有効にしてください。', 'auth/email-already-in-use': 'このメールは登録済みです。ログインするか、既存アカウントへ連携してください。', 'auth/weak-password': 'パスワードは6文字以上にしてください。', 'auth/credential-already-in-use': 'この認証情報は別のアカウントに登録済みです。' };
      errorEl.textContent = messages[error.code] || error.message || '認証できませんでした。';
    }
  };
  submitButton.addEventListener('click', () => run('submit'));
  [emailInput, passwordInput].forEach((input) => input.addEventListener('keydown', (event) => { if (event.key === 'Enter') run('submit'); }));
  box.querySelector('[data-action="show-password"]').addEventListener('click', (event) => {
    const visible = passwordInput.type === 'password';
    passwordInput.type = visible ? 'text' : 'password';
    event.currentTarget.textContent = visible ? '隠す' : '表示';
    event.currentTarget.setAttribute('aria-pressed', String(visible));
  });
  box.querySelector('[data-action="link-email"]').addEventListener('click', () => run('link-email'));
  box.querySelector('[data-action="link-google"]').addEventListener('click', () => run('link-google'));
}

export async function linkGoogleToCurrentAccount() {
  if (!auth.currentUser) throw new Error('先にメールでログインしてください。');
  const result = await (await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js')).linkWithPopup(auth.currentUser, provider);
  return { uid: result.user.uid, displayName: result.user.displayName || 'プレイヤー' };
}

export function observeSharedBalance(uid, onChange, onError = () => {}) {
  if (!uid) throw new Error('共通アカウントにログインしてください。');
  let opening = 0, ledger = null;
  const emit = () => {
    if (ledger === null) return;
    const total = Object.values(ledger).reduce((sum, entry) => sum + (Number(entry?.amount) || 0), opening);
    onChange(Number.isSafeInteger(total) ? total : null);
  };
  const stopWallet = onValue(ref(db, `wallets/${uid}`), (snapshot) => { opening = Number(snapshot.val()?.balance) || 0; emit(); }, onError);
  const stopLedger = onValue(ref(db, `walletTransactions/${uid}`), (snapshot) => { ledger = snapshot.val() || {}; emit(); }, onError);
  return () => { stopWallet(); stopLedger(); };
}

export async function readSharedBalanceOnce(uid) {
  if (!uid) throw new Error('共通アカウントにログインしてください。');
  const [walletSnapshot, ledgerSnapshot] = await Promise.all([
    get(ref(db, `wallets/${uid}`)),
    get(ref(db, `walletTransactions/${uid}`)),
  ]);
  let total = Number(walletSnapshot.val()?.balance) || 0;
  ledgerSnapshot.forEach((entry) => { total += Number(entry.child('amount').val()) || 0; });
  if (!Number.isSafeInteger(total)) throw new Error('共通残高を読み取れませんでした。');
  return total;
}

export function observeSharedTransactions(uid, onChange, onError = () => {}) {
  if (!uid) throw new Error('共通アカウントにログインしてください。');
  return onValue(ref(db, `walletTransactions/${uid}`), (snapshot) => {
    const transactions = [];
    snapshot.forEach((child) => transactions.push({ id: child.key, ...child.val() }));
    transactions.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    onChange(transactions);
  }, onError);
}

export function recordSharedAward(uid, transactionId, amount, game, details = {}) {
  if (!uid || !/^[A-Za-z0-9_-]{1,180}$/.test(transactionId)) throw new Error('ポイント取引情報が不正です。');
  if (!Number.isSafeInteger(amount) || (amount === 0 && game !== 'roulette')) throw new Error('ポイント額が不正です。');
  return runTransaction(ref(db, `walletTransactions/${uid}/${transactionId}`), (current) => current || {
    amount, game, details, currency: 'JPY', createdAt: Date.now(),
  }, undefined, false);
}

export async function migrateLegacyBalance(uid, migrationId, legacyTotal, game) {
  if (!Number.isSafeInteger(legacyTotal) || legacyTotal < 0) throw new Error('旧残高が不正です。');
  const snapshot = await get(ref(db, `walletTransactions/${uid}`));
  let currentGameTotal = 0;
  snapshot.forEach((child) => { if (child.child('game').val() === game) currentGameTotal += Number(child.child('amount').val()) || 0; });
  const delta = legacyTotal - currentGameTotal;
  if (delta === 0) return null;
  return recordSharedAward(uid, migrationId, delta, game, { action: 'legacy_migration', source: 'legacy_balance' });
}

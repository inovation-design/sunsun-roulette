import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, signInAnonymously } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getDatabase, ref, get, set, update, runTransaction, onValue, onDisconnect,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

const firebaseConfig = {
  apiKey: 'AIzaSyCd65IHsAhw3vEAx87ESAR0sD3YaAZ-Tbk',
  authDomain: 'sunsun-roulette-online.firebaseapp.com',
  databaseURL: 'https://sunsun-roulette-online-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'sunsun-roulette-online',
  appId: '1:819081618444:web:040e45f75c6b3399d37a29',
};
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createRoomCode() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => CODE_CHARS[value & 31]).join('');
}

function roomRef(db, code) {
  return ref(db, `rouletteRooms/${code}`);
}

export async function connectRouletteOnline() {
  const app = initializeApp(firebaseConfig, 'sunsun-roulette-multiplayer');
  const auth = getAuth(app);
  const user = auth.currentUser || (await signInAnonymously(auth)).user;
  const db = getDatabase(app);
  let active = null;
  let latest = null;
  let stopRoom = null;
  let stopConnection = null;

  function detach() {
    stopRoom?.(); stopRoom = null;
    stopConnection?.(); stopConnection = null;
    active = null; latest = null;
  }

  async function watchRoom(code, onChange, onError) {
    detach();
    active = code;
    const path = roomRef(db, code);
    const memberOnline = ref(db, `rouletteRooms/${code}/members/${user.uid}/online`);
    await onDisconnect(memberOnline).set(false);
    stopConnection = onValue(ref(db, '.info/connected'), (snapshot) => {
      if (snapshot.val() === true) set(memberOnline, true).catch(onError);
    }, onError);
    stopRoom = onValue(path, (snapshot) => {
      latest = snapshot.val();
      if (!latest) { onError(new Error('ルームが閉じられました。')); return; }
      onChange(latest);
    }, onError);
  }

  async function createRoom(displayName, onChange, onError) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = createRoomCode();
      const initialRoom = {
        hostUid: user.uid,
        phase: 'waiting',
        createdAt: Date.now(),
        members: { [user.uid]: { name: displayName, joinedAt: Date.now(), online: true } },
      };
      const result = await runTransaction(roomRef(db, code), (current) => current == null ? initialRoom : undefined, { applyLocally: false });
      if (!result.committed) continue;
      await watchRoom(code, onChange, onError);
      return code;
    }
    throw new Error('ルームコードを発行できませんでした。もう一度お試しください。');
  }

  async function joinRoom(inputCode, displayName, onChange, onError) {
    const code = inputCode.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) throw new Error('8文字のルームコードを入力してください。');
    const target = roomRef(db, code);
    const snapshot = await get(target);
    const room = snapshot.val();
    if (!room) throw new Error('ルームが見つかりません。コードを確認してください。');
    if (room.phase !== 'waiting') throw new Error('このルームは現在参加を受け付けていません。');
    if (!room.members?.[user.uid] && Object.keys(room.members || {}).length >= 8) throw new Error('このルームは満員です（最大8人）。');
    const member = { name: displayName, joinedAt: Date.now(), online: true };
    const joined = await runTransaction(ref(db, `rouletteRooms/${code}/members/${user.uid}`), (current) => current || member, { applyLocally: false });
    if (!joined.committed) throw new Error('ルームに参加できませんでした。');
    await watchRoom(code, onChange, onError);
    return code;
  }

  async function setBets(bets) {
    if (!active || !latest || latest.phase !== 'waiting') throw new Error('ベット受付中のルームではありません。');
    const total = bets.reduce((sum, bet) => sum + bet.amount, 0);
    if (total > 5000) throw new Error('1人あたりの合計ベット上限は5,000円です。');
    const items = bets.map(({ type, number, amount, label }) => ({ type, number, amount, label }));
    const roundId = Number(latest.round?.id) || 0;
    await set(ref(db, `rouletteRooms/${active}/bets/${user.uid}`), items.length ? { total, roundId, items } : { total, roundId });
  }

  async function startSpin({ number, color, startAngle, duration }) {
    if (!active || !latest || latest.hostUid !== user.uid || latest.phase !== 'waiting') {
      throw new Error('ルーム作成者が受付中のときに開始できます。');
    }
    const id = (Number(latest.round?.id) || 0) + 1;
    const round = { id, number, color, startAngle, duration, startedAt: Date.now(), status: 'spinning' };
    await update(roomRef(db, active), { phase: 'spinning', round });
    return round;
  }

  async function finishSpin(roundId) {
    if (!active || !latest || latest.hostUid !== user.uid || latest.round?.id !== roundId) return;
    await update(roomRef(db, active), {
      phase: 'waiting',
      round: { ...latest.round, status: 'settled' },
    });
  }

  async function leaveRoom() {
    if (!active || !latest) return;
    if (latest.phase === 'spinning') throw new Error('スピンが終わってから退出してください。');
    const code = active;
    const onlineRef = ref(db, `rouletteRooms/${code}/members/${user.uid}/online`);
    await onDisconnect(onlineRef).cancel();
    const changes = {};
    if (latest.hostUid === user.uid) {
      changes.phase = 'closed';
      changes[`members/${user.uid}/online`] = false;
    } else {
      changes[`members/${user.uid}`] = null;
      changes[`bets/${user.uid}`] = null;
    }
    await update(roomRef(db, code), changes);
    detach();
  }

  return {
    uid: user.uid,
    get roomCode() { return active; },
    createRoom,
    joinRoom,
    setBets,
    startSpin,
    finishSpin,
    leaveRoom,
  };
}

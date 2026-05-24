/* ════════════════════════════════════════════════════════
   Firebase 실시간 동기화 모듈
   app.js보다 먼저 로드됩니다.
   전역변수 (HINFO, HTARGETS, HENTRIES, WEDDING, WEDDING_ORDER)는
   app.js가 정의하고, 여기서는 함수 호출 시점에 참조합니다.
════════════════════════════════════════════════════════ */
const FB_CONFIG_KEY = 'firebaseConfig';

let fbDb        = null;
let fbListening = false;
let fbLastWrite = 0;   // 자신이 쓴 업데이트를 무시하기 위한 타임스탬프

/* ── Firebase 초기화 ── */
function initFirebase() {
  const raw = localStorage.getItem(FB_CONFIG_KEY);
  if (!raw) return false;
  try {
    const config = JSON.parse(raw);
    if (!config.databaseURL) return false;
    if (!firebase.apps.length) firebase.initializeApp(config);
    fbDb = firebase.database();
    return true;
  } catch (e) {
    console.error('[Firebase] 초기화 실패:', e);
    return false;
  }
}

/* ── 전체 데이터 Firebase에 저장 ── */
function fbSaveAll() {
  if (!fbDb) return;
  fbLastWrite = Date.now();
  const state = {
    houseInfo: { name: HINFO.name, price: HINFO.price, contractDate: HINFO.contractDate },
    htargets:  { gyeyak: HTARGETS.gyeyak, jungdo: HTARGETS.jungdo, jangeum: HTARGETS.jangeum },
    hentries: {
      gyeyak:  [...HENTRIES.gyeyak],
      jungdo:  [...HENTRIES.jungdo],
      jangeum: [...HENTRIES.jangeum],
    },
    wedding:      [...WEDDING],
    weddingOrder: {
      income:  [...(WEDDING_ORDER.income  || [])],
      expense: [...(WEDDING_ORDER.expense || [])],
    },
    ts: fbLastWrite,
  };
  updateFirebaseStatus('⏳ 저장 중...');
  fbDb.ref('gaegyebu').set(state)
    .then(() => updateFirebaseStatus('🟢 실시간 연결됨'))
    .catch(e => {
      console.error('[Firebase] 저장 실패:', e);
      updateFirebaseStatus('🔴 저장 실패');
    });
}

/* ── 실시간 리스너 등록 ── */
function fbListen() {
  if (!fbDb || fbListening) return;
  fbListening = true;

  fbDb.ref('gaegyebu').on('value', snap => {
    const data = snap.val();
    if (!data) {
      updateFirebaseStatus('🟢 연결됨');
      return;
    }
    // 직전에 내가 쓴 데이터면 무시 (2초 이내)
    if (data.ts && Math.abs(data.ts - fbLastWrite) < 2000) {
      updateFirebaseStatus('🟢 실시간 연결됨');
      return;
    }
    // 외부(상대방)에서 온 데이터 반영
    applyFirebaseData(data);
    if (typeof renderAll === 'function') renderAll();
    updateFirebaseStatus('🟢 실시간 연결됨');
  }, err => {
    console.error('[Firebase] 리스닝 오류:', err);
    updateFirebaseStatus('🔴 연결 오류');
  });
}

/* ── Firebase 데이터 → 글로벌 변수 반영 ── */
function applyFirebaseData(data) {
  if (data.houseInfo) {
    Object.assign(HINFO, data.houseInfo);
    localStorage.setItem('houseInfo', JSON.stringify(HINFO));
    const n = document.getElementById('h-name');
    const p = document.getElementById('h-price');
    const d = document.getElementById('h-contract-date');
    if (n) n.value = HINFO.name         || '';
    if (p) p.value = HINFO.price        || '';
    if (d) d.value = HINFO.contractDate || '';
  }
  if (data.htargets) {
    Object.assign(HTARGETS, data.htargets);
    ['gyeyak', 'jungdo', 'jangeum'].forEach(s =>
      localStorage.setItem('htarget_' + s, HTARGETS[s]));
  }
  if (data.hentries) {
    ['gyeyak', 'jungdo', 'jangeum'].forEach(s => {
      if (Array.isArray(data.hentries[s])) {
        HENTRIES[s].length = 0;
        data.hentries[s].forEach(e => HENTRIES[s].push(e));
        localStorage.setItem('hentries_' + s, JSON.stringify(HENTRIES[s]));
      }
    });
  }
  if (data.wedding) {
    WEDDING.length = 0;
    data.wedding.forEach(e => WEDDING.push(e));
    localStorage.setItem('ledger_wedding', JSON.stringify(WEDDING));
  }
  if (data.weddingOrder) {
    Object.assign(WEDDING_ORDER, data.weddingOrder);
    localStorage.setItem('wedding_order', JSON.stringify(WEDDING_ORDER));
  }
}

/* ── 상태 표시 업데이트 ── */
function updateFirebaseStatus(msg) {
  const el = document.getElementById('firebase-status');
  if (el) el.textContent = msg;
}

/* ── 설정 UI (prompt 기반) ── */
function setFirebaseConfig() {
  const cur = localStorage.getItem(FB_CONFIG_KEY) || '';
  const input = prompt(
    '🔥 Firebase 설정 JSON을 붙여넣으세요.\n' +
    '(Firebase 콘솔 → 프로젝트 설정 → 내 앱 → firebaseConfig 복사)\n\n' +
    '비워서 제출하면 Firebase 연동이 해제됩니다.',
    cur
  );
  if (input === null) return;
  if (!input.trim()) {
    localStorage.removeItem(FB_CONFIG_KEY);
    location.reload();
    return;
  }
  try {
    const cfg = JSON.parse(input.trim());
    if (!cfg.databaseURL) {
      alert('⚠️ databaseURL이 없습니다.\nFirebase → Realtime Database를 먼저 활성화하세요.');
      return;
    }
    localStorage.setItem(FB_CONFIG_KEY, JSON.stringify(cfg));
    alert('✅ Firebase 설정 저장! 페이지를 새로고침합니다.');
    location.reload();
  } catch (e) {
    alert('❌ 올바른 JSON 형식이 아닙니다:\n' + e.message);
  }
}

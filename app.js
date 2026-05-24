/* ════════════════════════════════════════════════════════
   데이터
════════════════════════════════════════════════════════ */
const SECTIONS = ['gyeyak', 'jungdo', 'jangeum'];
let editingPayEntry  = { sec: null, id: null };
let editingWeddingId = null;

const GSHEET_API_URL = localStorage.getItem('gsheetApiUrl') || '';
let UNIT_FORMAT = localStorage.getItem('unitFormat') || 'number';

const HINFO = JSON.parse(localStorage.getItem('houseInfo') || '{"name":"","price":0,"contractDate":""}');

const HTARGETS = {
  gyeyak:  Number(localStorage.getItem('htarget_gyeyak')  || 0),
  jungdo:  Number(localStorage.getItem('htarget_jungdo')  || 0),
  jangeum: Number(localStorage.getItem('htarget_jangeum') || 0),
};

const HENTRIES = {
  gyeyak:  JSON.parse(localStorage.getItem('hentries_gyeyak')  || '[]'),
  jungdo:  JSON.parse(localStorage.getItem('hentries_jungdo')  || '[]'),
  jangeum: JSON.parse(localStorage.getItem('hentries_jangeum') || '[]'),
};

const WEDDING = JSON.parse(localStorage.getItem('ledger_wedding') || '[]');
const SECTION_LABEL = { gyeyak: '계약금', jungdo: '중도금', jangeum: '잔금' };

// 수동 정렬 순서 저장 { income: [id, id, ...], expense: [id, id, ...] }
let WEDDING_ORDER = JSON.parse(localStorage.getItem('wedding_order') || '{"income":[],"expense":[]}');
let sortableInstances = { income: null, expense: null };

function getOrderedEntries(type, entries) {
  const order = WEDDING_ORDER[type] || [];
  if (order.length === 0) {
    return [...entries].sort((a, b) => b.date.localeCompare(a.date));
  }
  // 저장된 순서대로 나열, 순서에 없는 새 항목은 맨 앞에 날짜 내림차순
  const ordered    = order.map(id => entries.find(e => e.id === id)).filter(Boolean);
  const newEntries = entries
    .filter(e => !order.includes(e.id))
    .sort((a, b) => b.date.localeCompare(a.date));
  return [...newEntries, ...ordered];
}

function saveWeddingOrder(type, orderedIds) {
  WEDDING_ORDER[type] = orderedIds;
  localStorage.setItem('wedding_order', JSON.stringify(WEDDING_ORDER));
  if (fbDb) fbSaveAll();
}

/* ════════════════════════════════════════════════════════
   초기화
════════════════════════════════════════════════════════ */
function init() {
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('header-date').textContent =
    new Date().toLocaleDateString('ko-KR', { year:'numeric', month:'long', day:'numeric', weekday:'long' });

  if (GSHEET_API_URL) {
    document.getElementById('api-status').textContent = '✅ 구글 시트 연동됨';
    document.getElementById('api-status').style.color = '#90EE90';
  } else {
    document.getElementById('api-status').textContent = '⚠️ 아직 연동 안 됨';
    document.getElementById('api-status').style.color = '#FFB347';
  }

  const btnNumber = document.getElementById('unit-btn-number');
  const btnKorean = document.getElementById('unit-btn-korean');
  btnNumber.classList.toggle('active', UNIT_FORMAT !== 'korean');
  btnKorean.classList.toggle('active', UNIT_FORMAT === 'korean');

  document.getElementById('h-name').value          = HINFO.name || '';
  document.getElementById('h-price').value         = HINFO.price || '';
  document.getElementById('h-contract-date').value = HINFO.contractDate || '';

  initPaymentTable(today);
  convertAmountInputs(UNIT_FORMAT);

  renderHouseOverview();
  SECTIONS.forEach(renderSection);
  renderWeddingSummary();
  renderWeddingTable();

  if (GSHEET_API_URL) syncFromGoogle();

  // Firebase 실시간 연동 초기화
  if (typeof initFirebase !== 'undefined') {
    if (initFirebase()) {
      updateFirebaseStatus('🟡 연결 중...');
      fbListen();
    } else {
      updateFirebaseStatus('⚙️ Firebase 미연결');
    }
  }
}

/* ════════════════════════════════════════════════════════
   납부 단계 테이블 초기화 (DOM 생성 — init에서 1회 호출)
════════════════════════════════════════════════════════ */
function initPaymentTable(today) {
  const tbody = document.getElementById('payment-overview-tbody');
  tbody.innerHTML = SECTIONS.map(sec => {
    const target = HTARGETS[sec];
    const paid   = HENTRIES[sec].reduce((s, e) => s + e.amount, 0);
    const pct    = target > 0 ? Math.min(100, Math.round(paid / target * 100)) : 0;
    const count  = HENTRIES[sec].length;
    return `
      <tr id="${sec}-overview-row">
        <td>
          <span class="payment-badge-inline badge-${sec}">${SECTION_LABEL[sec]}</span>
          <span id="${sec}-count-label" style="font-size:0.75rem;color:#8a8580;margin-left:8px;">${count ? count + '건' : ''}</span>
        </td>
        <td class="td-amount" id="${sec}-target-disp">${target ? fmt(target) : '—'}</td>
        <td class="td-amount" id="${sec}-paid-disp">${fmt(paid)}</td>
        <td class="td-progress">
          <div class="progress-bar-small">
            <div class="bar-wrap"><div class="bar-fill" id="${sec}-prog-bar" style="width:${pct}%"></div></div>
            <span class="pct" id="${sec}-prog-pct">${pct}%</span>
          </div>
        </td>
        <td class="td-expand-btn">
          <button class="expand-toggle" id="${sec}-expand-btn" onclick="togglePaymentDetail('${sec}')" title="상세 보기">▼</button>
        </td>
      </tr>
      <tr class="payment-detail-row" id="${sec}-detail-row">
        <td colspan="5" style="padding:0;">
          <div style="padding:24px;background:#f0f9eb;border-top:1px solid #e5ddd5;">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap;">
              <label style="font-size:0.82rem;color:#8a8580;white-space:nowrap;">목표금액</label>
              <input type="number" id="${sec}-target" class="amount-input"
                     value="${target || ''}" placeholder="목표 금액 입력" step="1000000"
                     data-ph-number="목표 금액 입력" data-ph-korean="예: 5천만"
                     style="width:180px;border:1px solid #e5ddd5;border-radius:4px;padding:7px 10px;font-size:0.92rem;outline:none;background:white;"
                     oninput="saveTarget('${sec}')" />
              <span id="${sec}-pct" style="font-size:0.82rem;color:#3a3a3a;font-weight:600;"></span>
            </div>
            <div class="entry-form" id="${sec}-form">
              <input type="date" class="ef-date" id="${sec}-date" value="${today}" />
              <input type="number" class="ef-amount amount-input" id="${sec}-amount"
                     placeholder="납부금액" data-ph-number="납부금액" data-ph-korean="예: 5천만" step="100000" />
              <select class="ef-source" id="${sec}-source">
                <option value="자기자금">자기자금</option>
                <option value="부모님지원">부모님지원</option>
                <option value="주택담보대출">주택담보대출</option>
                <option value="신용대출">신용대출</option>
                <option value="기타">기타</option>
              </select>
              <input type="text" class="ef-memo" id="${sec}-memo" placeholder="메모 (선택)" />
              <button class="btn-entry-add" id="${sec}-add-btn" onclick="addPayEntry('${sec}')">추가</button>
            </div>
            <div class="entry-list" style="margin-top:12px;">
              <table>
                <thead>
                  <tr>
                    <th>날짜</th><th>자금출처</th>
                    <th style="text-align:right;">금액</th><th>메모</th><th></th>
                  </tr>
                </thead>
                <tbody id="${sec}-tbody"></tbody>
              </table>
            </div>
          </div>
        </td>
      </tr>`;
  }).join('');
}

function togglePaymentDetail(sec) {
  const detailRow = document.getElementById(sec + '-detail-row');
  const expandBtn = document.getElementById(sec + '-expand-btn');
  const isOpen    = detailRow.classList.toggle('open');
  expandBtn.classList.toggle('open', isOpen);
}

/* ════════════════════════════════════════════════════════
   주택구입 — 저장
════════════════════════════════════════════════════════ */
function saveHouseInfo() {
  HINFO.name         = document.getElementById('h-name').value;
  HINFO.price        = parseAmountInput(document.getElementById('h-price').value);
  HINFO.contractDate = document.getElementById('h-contract-date').value;
  localStorage.setItem('houseInfo', JSON.stringify(HINFO));
  if (GSHEET_API_URL) syncToGoogle();
  if (fbDb) fbSaveAll();
}

function saveTarget(sec) {
  const val = parseAmountInput(document.getElementById(sec + '-target').value);
  HTARGETS[sec] = val;
  localStorage.setItem('htarget_' + sec, val);
  renderSection(sec);
  renderHouseOverview();
  if (GSHEET_API_URL) syncToGoogle();
  if (fbDb) fbSaveAll();
}

function saveEntries(sec) {
  localStorage.setItem('hentries_' + sec, JSON.stringify(HENTRIES[sec]));
  if (GSHEET_API_URL) syncToGoogle();
  if (fbDb) fbSaveAll();
}

/* ════════════════════════════════════════════════════════
   주택구입 — 납부 내역 CRUD
════════════════════════════════════════════════════════ */
function addPayEntry(sec) {
  const date   = document.getElementById(sec + '-date').value;
  const amount = parseAmountInput(document.getElementById(sec + '-amount').value);
  const source = document.getElementById(sec + '-source').value;
  const memo   = document.getElementById(sec + '-memo').value.trim();

  if (!date || !amount || amount <= 0) { alert('날짜와 납부금액을 입력해 주세요.'); return; }

  HENTRIES[sec].push({ id: Date.now(), date, amount, source, memo });
  saveEntries(sec);
  renderSection(sec);
  renderHouseOverview();

  document.getElementById(sec + '-amount').value = '';
  document.getElementById(sec + '-memo').value   = '';
}

function editPayEntry(sec, id) {
  const entry = HENTRIES[sec].find(e => e.id === id);
  if (!entry) return;

  const detailRow = document.getElementById(sec + '-detail-row');
  if (!detailRow.classList.contains('open')) togglePaymentDetail(sec);

  document.getElementById(sec + '-date').value   = entry.date;
  document.getElementById(sec + '-amount').value = UNIT_FORMAT === 'korean'
    ? toKoreanNumber(entry.amount) : entry.amount;
  document.getElementById(sec + '-source').value = entry.source;
  document.getElementById(sec + '-memo').value   = entry.memo;

  document.getElementById(sec + '-form').classList.add('editing');

  const btn = document.getElementById(sec + '-add-btn');
  btn.textContent      = '수정 완료';
  btn.style.background = '#7a8a40';
  btn.onclick          = () => savePayEntry(sec, id);

  editingPayEntry = { sec, id };
  detailRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function savePayEntry(sec, id) {
  const date   = document.getElementById(sec + '-date').value;
  const amount = parseAmountInput(document.getElementById(sec + '-amount').value);
  const source = document.getElementById(sec + '-source').value;
  const memo   = document.getElementById(sec + '-memo').value.trim();

  if (!date || !amount || amount <= 0) { alert('날짜와 납부금액을 입력해 주세요.'); return; }

  const idx = HENTRIES[sec].findIndex(e => e.id === id);
  if (idx !== -1) {
    HENTRIES[sec][idx] = { id, date, amount, source, memo };
    saveEntries(sec);
    renderSection(sec);
    renderHouseOverview();
  }

  document.getElementById(sec + '-amount').value = '';
  document.getElementById(sec + '-memo').value   = '';
  document.getElementById(sec + '-form').classList.remove('editing');
  const btn = document.getElementById(sec + '-add-btn');
  btn.textContent      = '추가';
  btn.style.background = '';
  btn.onclick          = () => addPayEntry(sec);
  editingPayEntry = { sec: null, id: null };
}

function deletePayEntry(sec, id) {
  if (!confirm('이 내역을 삭제하시겠습니까?')) return;
  HENTRIES[sec] = HENTRIES[sec].filter(e => e.id !== id);
  saveEntries(sec);
  renderSection(sec);
  renderHouseOverview();
}

/* ════════════════════════════════════════════════════════
   주택구입 — 렌더
════════════════════════════════════════════════════════ */
function renderHouseOverview() {
  const price     = HINFO.price || parseAmountInput(document.getElementById('h-price').value) || 0;
  const totalPaid = SECTIONS.reduce((sum, s) => sum + HENTRIES[s].reduce((ss, e) => ss + e.amount, 0), 0);
  const remain    = price - totalPaid;
  const pct       = price > 0 ? Math.min(100, Math.round(totalPaid / price * 100)) : 0;

  document.getElementById('h-summary-price').textContent  = price ? fmt(price) : '—';
  document.getElementById('h-summary-paid').textContent   = fmt(totalPaid);
  document.getElementById('h-summary-remain').textContent = price ? (remain >= 0 ? fmt(remain) : '초과 ' + fmt(-remain)) : '—';
  document.getElementById('h-summary-pct').textContent    = pct + '%';
  const barEl = document.getElementById('h-summary-pct-bar');
  if (barEl) barEl.style.width = pct + '%';

  SECTIONS.forEach(renderSectionSummaryRow);
}

function renderSectionSummaryRow(sec) {
  const paid   = HENTRIES[sec].reduce((s, e) => s + e.amount, 0);
  const target = HTARGETS[sec];
  const count  = HENTRIES[sec].length;
  const pct    = target > 0 ? Math.min(100, Math.round(paid / target * 100)) : 0;

  const el = id => document.getElementById(id);
  if (el(sec + '-target-disp'))  el(sec + '-target-disp').textContent = target ? fmt(target) : '—';
  if (el(sec + '-paid-disp'))    el(sec + '-paid-disp').textContent   = fmt(paid);
  if (el(sec + '-prog-bar'))     el(sec + '-prog-bar').style.width    = pct + '%';
  if (el(sec + '-prog-pct'))     el(sec + '-prog-pct').textContent    = pct + '%';
  if (el(sec + '-count-label'))  el(sec + '-count-label').textContent = count ? count + '건' : '';
}

function renderSectionEntryList(sec) {
  const entries = [...HENTRIES[sec]].sort((a, b) => b.date.localeCompare(a.date));
  const paid    = entries.reduce((s, e) => s + e.amount, 0);
  const target  = HTARGETS[sec];
  const pct     = target > 0 ? Math.min(100, Math.round(paid / target * 100)) : 0;

  const pctEl = document.getElementById(sec + '-pct');
  if (pctEl) pctEl.textContent = target > 0
    ? `납부 ${fmt(paid)} / 목표 ${fmt(target)} (${pct}%)`
    : paid > 0 ? `납부 ${fmt(paid)}` : '';

  const tbody = document.getElementById(sec + '-tbody');
  if (!tbody) return;

  if (entries.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-list">납부 내역이 없습니다.</td></tr>`;
    return;
  }

  tbody.innerHTML = entries.map(e => `
    <tr>
      <td>${e.date}</td>
      <td><span class="source-tag ${sourceClass(e.source)}">${esc(e.source)}</span></td>
      <td style="text-align:right" class="entry-amount">${fmt(e.amount)}</td>
      <td class="entry-memo">${esc(e.memo)}</td>
      <td style="white-space:nowrap">
        <button class="btn-edit" onclick="editPayEntry('${sec}', ${e.id})" title="수정">✎</button>
        <button class="btn-del"  onclick="deletePayEntry('${sec}', ${e.id})" title="삭제">✕</button>
      </td>
    </tr>
  `).join('');
}

function renderSection(sec) {
  renderSectionSummaryRow(sec);
  renderSectionEntryList(sec);
}

function sourceClass(src) {
  return { '자기자금':'src-self', '부모님지원':'src-parents', '주택담보대출':'src-loan',
           '신용대출':'src-loan', '기타':'src-other' }[src] || 'src-other';
}

/* ════════════════════════════════════════════════════════
   결혼준비자금 — 모달
════════════════════════════════════════════════════════ */
function openWeddingModal(type) {
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('modal-wi-date').value = today;
  document.getElementById('modal-we-date').value = today;
  switchWeddingModalTab(type || 'income');
  editingWeddingId = null;
  document.getElementById('modal-submit-btn').textContent = '추가';
  document.getElementById('wedding-modal').style.display = 'block';
  document.getElementById('wedding-modal-overlay').classList.add('open');
}

function closeWeddingModal() {
  document.getElementById('wedding-modal').style.display = 'none';
  document.getElementById('wedding-modal-overlay').classList.remove('open');
  editingWeddingId = null;
  ['modal-wi-desc','modal-wi-amount','modal-wi-memo',
   'modal-we-desc','modal-we-amount','modal-we-memo'].forEach(id => {
    document.getElementById(id).value = '';
  });
}

function switchWeddingModalTab(tab) {
  document.querySelectorAll('.modal-tab-btn').forEach(btn => {
    const isIncome  = btn.textContent.includes('수입');
    const isExpense = btn.textContent.includes('지출');
    btn.classList.toggle('active', (tab === 'income' && isIncome) || (tab === 'expense' && isExpense));
  });
  document.getElementById('modal-income-tab').classList.toggle('active',  tab === 'income');
  document.getElementById('modal-expense-tab').classList.toggle('active', tab === 'expense');
}

function submitWeddingModalForm() {
  const isIncome = document.getElementById('modal-income-tab').classList.contains('active');
  const type     = isIncome ? 'income' : 'expense';
  const p        = isIncome ? 'modal-wi' : 'modal-we';
  const date     = document.getElementById(p + '-date').value;
  const cat      = document.getElementById(p + '-cat').value;
  const desc     = document.getElementById(p + '-desc').value.trim();
  const amount   = parseAmountInput(document.getElementById(p + '-amount').value);
  const memo     = document.getElementById(p + '-memo').value.trim();

  if (!date || !desc || !amount || amount <= 0) {
    alert('날짜, 항목명, 금액을 입력해 주세요.');
    return;
  }

  if (editingWeddingId !== null) {
    const idx = WEDDING.findIndex(e => e.id === editingWeddingId);
    if (idx !== -1) WEDDING[idx] = { id: editingWeddingId, type, date, cat, desc, amount, memo };
  } else {
    WEDDING.push({ id: Date.now(), type, date, cat, desc, amount, memo });
  }
  localStorage.setItem('ledger_wedding', JSON.stringify(WEDDING));
  renderWeddingSummary();
  renderWeddingTable();
  if (GSHEET_API_URL) syncToGoogle();
  if (fbDb) fbSaveAll();
  closeWeddingModal();
}

function editWeddingEntry(id) {
  const entry = WEDDING.find(e => e.id === id);
  if (!entry) return;
  openWeddingModal(entry.type);
  const p = entry.type === 'income' ? 'modal-wi' : 'modal-we';
  document.getElementById(p + '-date').value   = entry.date;
  document.getElementById(p + '-cat').value    = entry.cat;
  document.getElementById(p + '-desc').value   = entry.desc;
  document.getElementById(p + '-amount').value = UNIT_FORMAT === 'korean'
    ? toKoreanNumber(entry.amount) : entry.amount;
  document.getElementById(p + '-memo').value   = entry.memo;
  editingWeddingId = id;
  document.getElementById('modal-submit-btn').textContent = '수정 완료';
}

function deleteWeddingEntry(id) {
  if (!confirm('이 내역을 삭제하시겠습니까?')) return;
  const idx = WEDDING.findIndex(e => e.id === id);
  if (idx !== -1) {
    const type = WEDDING[idx].type;
    WEDDING.splice(idx, 1);
    // 순서 목록에서도 제거
    WEDDING_ORDER[type] = (WEDDING_ORDER[type] || []).filter(oid => oid !== id);
    localStorage.setItem('wedding_order', JSON.stringify(WEDDING_ORDER));
  }
  localStorage.setItem('ledger_wedding', JSON.stringify(WEDDING));
  renderWeddingSummary();
  renderWeddingTable();
  if (GSHEET_API_URL) syncToGoogle();
  if (fbDb) fbSaveAll();
}

/* ════════════════════════════════════════════════════════
   결혼준비자금 — 렌더
════════════════════════════════════════════════════════ */
function renderWeddingSummary() {
  const income  = WEDDING.filter(e => e.type === 'income').reduce((s, e) => s + e.amount, 0);
  const expense = WEDDING.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0);
  const balance = income - expense;
  document.getElementById('w-total-income').textContent  = fmt(income);
  document.getElementById('w-total-expense').textContent = fmt(expense);
  const balEl = document.getElementById('w-balance-card');
  balEl.textContent = fmt(Math.abs(balance));
  balEl.className   = 'value ' + (balance >= 0 ? 'highlight-primary' : 'highlight-accent');
}


function renderWeddingTable() {
  const search = (document.getElementById('w-search')?.value || '').trim().toLowerCase();
  const hasSearch = search.length > 0;

  const incomeAll  = getOrderedEntries('income',  WEDDING.filter(e => e.type === 'income'));
  const expenseAll = getOrderedEntries('expense', WEDDING.filter(e => e.type === 'expense'));

  const match = e => !hasSearch
    || e.desc.toLowerCase().includes(search)
    || e.cat.toLowerCase().includes(search)
    || (e.memo || '').toLowerCase().includes(search);

  const incomeRows  = incomeAll.filter(match);
  const expenseRows = expenseAll.filter(match);

  const incomeTbody  = document.getElementById('w-income-tbody');
  const expenseTbody = document.getElementById('w-expense-tbody');

  incomeTbody.innerHTML = incomeRows.length === 0
    ? '<tr class="empty-row"><td colspan="7">내역이 없습니다.</td></tr>'
    : incomeRows.map(e => renderWeddingRow(e, 'income')).join('');

  expenseTbody.innerHTML = expenseRows.length === 0
    ? '<tr class="empty-row"><td colspan="7">내역이 없습니다.</td></tr>'
    : expenseRows.map(e => renderWeddingRow(e, 'expense')).join('');

  // 검색 중일 때 드래그 비활성화, 아닐 때 활성화
  [incomeTbody, expenseTbody].forEach(tb => {
    tb.classList.toggle('no-drag', hasSearch);
  });
  initSortable(hasSearch);
}

function renderWeddingRow(e, type) {
  const hasMemo   = e.memo && e.memo.trim().length > 0;
  const memoShort = hasMemo
    ? esc(e.memo).replace(/\n/g, ' ').replace(/\s+/g, ' ')
    : '—';

  const mainRow = `
    <tr id="wedding-row-${e.id}" class="wedding-main-row">
      <td style="padding:8px 4px; text-align:center;">
        <span class="drag-handle" title="드래그하여 순서 변경">⠿</span>
      </td>
      <td style="white-space:nowrap;">${e.date}</td>
      <td><span class="cat-tag">${esc(e.cat)}</span></td>
      <td>${esc(e.desc)}</td>
      <td class="amount-cell ${type === 'income' ? 'inc' : 'exp'}" style="text-align:right; white-space:nowrap;">
        ${type === 'income' ? '+' : '-'}${fmt(e.amount)}
      </td>
      <td class="memo-cell">${memoShort}</td>
      <td style="text-align:center; white-space:nowrap;">
        <button class="btn-edit" onclick="editWeddingEntry(${e.id})" title="수정">✎</button>
        <button class="btn-del"  onclick="deleteWeddingEntry(${e.id})" title="삭제">✕</button>
        ${hasMemo
          ? `<button class="expand-toggle-wedding" id="wedding-toggle-${e.id}"
               onclick="toggleWeddingDetail(${e.id})" title="메모 펼치기">▼</button>`
          : ''}
      </td>
    </tr>`;

  const detailRow = hasMemo ? `
    <tr class="wedding-detail-row type-${type}" id="wedding-detail-${e.id}">
      <td colspan="7" class="wedding-detail-content">
        <div class="wedding-detail-inner">
          <span class="wedding-detail-label">메모</span>
          <div class="wedding-detail-memo-section">${esc(e.memo)}</div>
        </div>
      </td>
    </tr>` : '';

  return mainRow + detailRow;
}

function toggleWeddingDetail(id) {
  const detailRow = document.getElementById('wedding-detail-' + id);
  const toggleBtn = document.getElementById('wedding-toggle-' + id);
  if (!detailRow) return;
  const isOpen = detailRow.classList.toggle('open');
  if (toggleBtn) toggleBtn.classList.toggle('open', isOpen);
}

function initSortable(disabled) {
  if (typeof Sortable === 'undefined') return;

  [
    { tbodyId: 'w-income-tbody',  type: 'income'  },
    { tbodyId: 'w-expense-tbody', type: 'expense' }
  ].forEach(({ tbodyId, type }) => {
    // 기존 인스턴스 제거
    if (sortableInstances[type]) {
      sortableInstances[type].destroy();
      sortableInstances[type] = null;
    }
    if (disabled) return;

    const tbody = document.getElementById(tbodyId);
    if (!tbody) return;

    sortableInstances[type] = Sortable.create(tbody, {
      handle:      '.drag-handle',
      draggable:   'tr.wedding-main-row',
      animation:   160,
      ghostClass:  'sortable-ghost',
      chosenClass: 'sortable-chosen',
      dragClass:   'sortable-drag',

      onStart(evt) {
        // 드래그 시작 시 열린 아코디언 모두 닫기 (detail row 위치 혼란 방지)
        evt.from.querySelectorAll('.wedding-detail-row.open').forEach(row => {
          row.classList.remove('open');
          const rid = row.id.replace('wedding-detail-', '');
          const btn = document.getElementById('wedding-toggle-' + rid);
          if (btn) btn.classList.remove('open');
        });
      },

      onEnd(evt) {
        // DOM에서 main row 순서 읽어 저장
        const mainRows   = [...evt.from.querySelectorAll('tr.wedding-main-row')];
        const newOrderIds = mainRows.map(tr => parseInt(tr.id.replace('wedding-row-', ''), 10));
        saveWeddingOrder(type, newOrderIds);
        // 재렌더링으로 detail row 위치 정상화
        renderWeddingTable();
      }
    });
  });
}

function openMemoPopup(memo) {
  document.getElementById('memo-popup-content').textContent = memo;
  document.getElementById('memo-popup-dialog').style.display = 'block';
  document.getElementById('memo-popup-overlay').classList.add('open');
}

function closeMemoPopup() {
  document.getElementById('memo-popup-dialog').style.display = 'none';
  document.getElementById('memo-popup-overlay').classList.remove('open');
}

function exportWeddingCSV() {
  const rows   = [...WEDDING].sort((a, b) => a.date.localeCompare(b.date));
  const header = ['구분','날짜','카테고리','항목','금액','메모'];
  const lines  = [
    header.join(','),
    ...rows.map(e => [
      e.type === 'income' ? '수입' : '지출',
      e.date, e.cat, `"${e.desc}"`, e.amount, `"${e.memo}"`
    ].join(','))
  ];
  download('결혼준비자금_가계부', lines);
}

/* ════════════════════════════════════════════════════════
   탭 전환
════════════════════════════════════════════════════════ */
function switchTab(tab) {
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.getElementById('panel-' + tab).classList.add('active');
  document.querySelectorAll('.nav-tab').forEach(btn => btn.classList.remove('active'));
  document.getElementById('nav-' + tab).classList.add('active');
}

/* ════════════════════════════════════════════════════════
   유틸
════════════════════════════════════════════════════════ */
function fmt(n) {
  const abs = Math.abs(n);
  if (UNIT_FORMAT === 'korean') return toKoreanNumber(abs) + '원';
  return abs.toLocaleString('ko-KR') + '원';
}

function esc(str) {
  if (!str) return '';
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function download(name, lines) {
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a    = document.createElement('a');
  a.href     = URL.createObjectURL(blob);
  a.download = `${name}_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
}

/* ════════════════════════════════════════════════════════
   숫자 단위 변환
════════════════════════════════════════════════════════ */
function toKoreanNumber(n) {
  if (n === 0) return '0';
  let result = '';
  const units = ['', '만', '억', '조'];
  let unitIndex = 0;
  while (n > 0 && unitIndex < units.length) {
    const part = n % 10000;
    if (part > 0) {
      let partStr = '';
      const thousands = Math.floor(part / 1000);
      const hundreds  = Math.floor((part % 1000) / 100);
      const tens      = Math.floor((part % 100) / 10);
      const ones      = part % 10;
      if (thousands > 0) partStr += thousands + '천';
      if (hundreds  > 0) partStr += hundreds  + '백';
      if (tens      > 0) partStr += tens      + '십';
      if (ones      > 0) partStr += ones;
      result = partStr + units[unitIndex] + result;
    }
    n = Math.floor(n / 10000);
    unitIndex++;
  }
  return result;
}

function parseKoreanBlock(s) {
  if (!s || !s.trim()) return 0;
  s = s.trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  let n = 0, tmp = '';
  for (const c of s) {
    if (/\d/.test(c))   { tmp += c; }
    else if (c === '천') { n += (tmp ? parseInt(tmp, 10) : 1) * 1000; tmp = ''; }
    else if (c === '백') { n += (tmp ? parseInt(tmp, 10) : 1) * 100;  tmp = ''; }
    else if (c === '십') { n += (tmp ? parseInt(tmp, 10) : 1) * 10;   tmp = ''; }
  }
  if (tmp) n += parseInt(tmp, 10);
  return n;
}

function fromKoreanNumber(str) {
  if (!str) return 0;
  str = String(str).trim().replace(/원$/, '').replace(/,/g, '').replace(/\s/g, '');
  if (!str) return 0;
  if (/^\d+$/.test(str)) return parseInt(str, 10);
  let n = 0;
  const jo  = str.indexOf('조');
  if (jo  >= 0) { n += parseKoreanBlock(str.slice(0, jo))  * 1000000000000; str = str.slice(jo  + 1); }
  const eok = str.indexOf('억');
  if (eok >= 0) { n += parseKoreanBlock(str.slice(0, eok)) * 100000000;     str = str.slice(eok + 1); }
  const man = str.indexOf('만');
  if (man >= 0) { n += parseKoreanBlock(str.slice(0, man)) * 10000;         str = str.slice(man + 1); }
  n += parseKoreanBlock(str);
  return n;
}

function parseAmountInput(val) {
  const s = String(val || '').trim().replace(/원$/, '').replace(/,/g, '');
  if (!s) return 0;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  return fromKoreanNumber(s);
}

function convertAmountInputs(format) {
  document.querySelectorAll('.amount-input').forEach(input => {
    const num = parseAmountInput(input.value);
    if (format === 'korean') {
      input.type        = 'text';
      input.value       = num > 0 ? toKoreanNumber(num) : '';
      input.placeholder = input.dataset.phKorean || '금액 입력 (예: 5억)';
    } else {
      input.type        = 'number';
      input.value       = num > 0 ? num : '';
      input.placeholder = input.dataset.phNumber || '금액 입력';
    }
  });
  const lbl = document.getElementById('label-h-price');
  if (lbl) lbl.textContent = format === 'korean' ? '총 매매가 (한글)' : '총 매매가 (원)';
}

function toggleUnitFormat(format) {
  UNIT_FORMAT = format;
  localStorage.setItem('unitFormat', format);

  const btnNumber = document.getElementById('unit-btn-number');
  const btnKorean = document.getElementById('unit-btn-korean');
  btnNumber.classList.toggle('active', format === 'number');
  btnKorean.classList.toggle('active', format === 'korean');

  convertAmountInputs(format);
  renderAll();
}

/* ════════════════════════════════════════════════════════
   구글 시트 동기화
════════════════════════════════════════════════════════ */
function setGoogleSheetAPI() {
  const url = prompt('Google Apps Script 배포 URL을 입력하세요:\n(https://script.google.com/macros/s/...)\n\n(비우려면 빈 칸으로 제출)');
  if (url !== null) {
    if (url.trim() === '') {
      localStorage.removeItem('gsheetApiUrl');
      location.reload();
    } else {
      localStorage.setItem('gsheetApiUrl', url.trim());
      alert('API URL 저장 완료!\n페이지를 새로고침합니다.');
      location.reload();
    }
  }
}

async function syncFromGoogle() {
  if (!GSHEET_API_URL) return;
  try {
    const response = await fetch(GSHEET_API_URL + '?action=read_all');
    const result   = await response.json();
    if (result.ok && result.data) {
      const data = result.data;
      if (data.wedding && Array.isArray(data.wedding)) {
        data.wedding.forEach(entry => {
          if (!WEDDING.find(e => e.id === entry.id)) WEDDING.push(entry);
        });
        localStorage.setItem('ledger_wedding', JSON.stringify(WEDDING));
      }
      if (data.config) {
        if (data.config['주택명'])     HINFO.name         = data.config['주택명'];
        if (data.config['총매매가'])   HINFO.price        = Number(data.config['총매매가'])   || 0;
        if (data.config['계약일'])     HINFO.contractDate = data.config['계약일'];
        if (data.config['계약금목표']) HTARGETS.gyeyak    = Number(data.config['계약금목표']) || 0;
        if (data.config['중도금목표']) HTARGETS.jungdo    = Number(data.config['중도금목표']) || 0;
        if (data.config['잔금목표'])   HTARGETS.jangeum   = Number(data.config['잔금목표'])   || 0;
        localStorage.setItem('houseInfo',         JSON.stringify(HINFO));
        localStorage.setItem('htarget_gyeyak',  HTARGETS.gyeyak);
        localStorage.setItem('htarget_jungdo',  HTARGETS.jungdo);
        localStorage.setItem('htarget_jangeum', HTARGETS.jangeum);
      }
      renderAll();
    }
  } catch (err) {
    console.error('구글 시트 동기화 실패:', err);
  }
}

async function syncToGoogle() {
  if (!GSHEET_API_URL) return;
  try {
    const configData = {
      '주택명': HINFO.name, '총매매가': HINFO.price, '계약일': HINFO.contractDate,
      '계약금목표': HTARGETS.gyeyak, '중도금목표': HTARGETS.jungdo, '잔금목표': HTARGETS.jangeum
    };
    await fetch(GSHEET_API_URL + '?action=write_config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(configData)
    });
    for (const entry of WEDDING) {
      if (!entry.synced) {
        await fetch(GSHEET_API_URL + '?action=write_wedding', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: entry.type, date: entry.date, category: entry.cat,
            item: entry.desc, amount: entry.amount, memo: entry.memo
          })
        });
        entry.synced = true;
      }
    }
    localStorage.setItem('ledger_wedding', JSON.stringify(WEDDING));
  } catch (err) {
    console.error('구글 시트 전송 실패:', err);
  }
}

function renderAll() {
  renderHouseOverview();
  SECTIONS.forEach(renderSection);
  renderWeddingSummary();
  renderWeddingTable();
}

init();

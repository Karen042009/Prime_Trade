import {DAYS, DAGON_STEPS, roundMoney, validMoney, validPlan, calculate, buildDagonLadder} from './ledger.js';
import {LANGUAGES, TRANSLATIONS} from './i18n.js';

const el = id => document.getElementById(id);
const format = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD'});
const money = value => format.format(value);
const signedMoney = value => {
  const n = roundMoney(value);
  if (n > 0) return '+' + money(n);
  if (n < 0) return '−' + money(Math.abs(n));
  return money(0);
};

const draftKey = 'primeTradeJournal.v1';
const dagonKey = 'primeTradeDagon.v1';
const langKey = 'primeTradeLang.v1';
const cookieName = 'pt_state_v1';

// Compact Cookie + URL-hash encoding (safe across all browsers, <400 bytes)
function encodeCompact(p, d, lang) {
  const vals = {};
  p.actual.forEach((v, i) => { if (v !== null) vals[i + 1] = v; });
  const payload = {
    a: p.amount,
    r: p.rate,
    c: p.completed,
    v: vals,
    bs: d.baseStake,
    po: d.payout,
    m: d.mult,
    ad: d.activeDay,
    st: d.step,
    l: lang
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeCompact(token) {
  if (!token || typeof token !== 'string' || token.length > 3600) return null;
  try {
    const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const bin = atob(b64 + pad);
    const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!data || typeof data !== 'object') return null;

    const actual = Array(DAYS).fill(null);
    if (data.v && typeof data.v === 'object') {
      for (let i = 1; i <= DAYS; i++) {
        const val = data.v[i] ?? data.v[String(i)];
        if (typeof val === 'number' && validMoney(val)) actual[i - 1] = val;
      }
    }
    const completed = Array.isArray(data.c)
      ? [...new Set(data.c.filter(n => Number.isInteger(n) && n >= 1 && n <= DAYS))]
      : [];
    const candidatePlan = {
      name: '',
      amount: Number(data.a),
      rate: Number(data.r),
      actual,
      completed
    };
    if (!validPlan(candidatePlan)) return null;

    return {
      plan: candidatePlan,
      dagon: {
        baseStake: validMoney(Number(data.bs)) && Number(data.bs) > 0 ? Number(data.bs) : 2,
        payout: Number.isFinite(Number(data.po)) && Number(data.po) >= 1 && Number(data.po) <= 100 ? Number(data.po) : 92,
        mult: Number.isFinite(Number(data.m)) && Number(data.m) >= 1.1 && Number(data.m) <= 10 ? Number(data.m) : 2.1,
        activeDay: Number.isInteger(data.ad) && data.ad >= 1 && data.ad <= DAYS ? data.ad : 1,
        step: Number.isInteger(data.st) && data.st >= 0 && data.st <= DAGON_STEPS ? data.st : 0,
        trades: Array.from({length: DAYS}, () => [])
      },
      lang: typeof data.l === 'string' && TRANSLATIONS[data.l] ? data.l : null
    };
  } catch {
    return null;
  }
}

function writeCookie(token) {
  try {
    if (!token || token.length > 3500) return;
    document.cookie = `${cookieName}=${token}; path=/; max-age=31536000; SameSite=Lax`;
  } catch { /* Ignore cookie errors */ }
}

function readCookie() {
  try {
    const prefix = cookieName + '=';
    const part = document.cookie.split('; ').find(row => row.startsWith(prefix));
    return part ? part.slice(prefix.length) : null;
  } catch {
    return null;
  }
}

let currentLang = 'ru';
try {
  const savedLang = localStorage.getItem(langKey);
  if (savedLang && TRANSLATIONS[savedLang]) currentLang = savedLang;
} catch { /* Default to ru */ }

const T = () => TRANSLATIONS[currentLang] || TRANSLATIONS.ru;
const langMeta = () => LANGUAGES.find(l => l.code === currentLang) || LANGUAGES[0];

let plan = {name:'', amount:100, rate:3, actual:Array(DAYS).fill(null), completed:[]};
let dagon = {
  baseStake: 2,
  payout: 92,
  mult: 2.1,
  activeDay: 1,
  step: 0,
  trades: Array.from({length:DAYS}, () => [])
};

let restoredFromHash = false;

// 1. Check personal link hash (#p=...) first
if (location.hash.startsWith('#p=')) {
  const decoded = decodeCompact(location.hash.slice(3));
  if (decoded) {
    plan = decoded.plan;
    dagon = decoded.dagon;
    if (decoded.lang) currentLang = decoded.lang;
    restoredFromHash = true;
    try { history.replaceState(null, '', location.pathname + location.search); } catch { /* Ignore */ }
  }
}

// 2. Otherwise load from localStorage, falling back to Cookie backup
if (!restoredFromHash) {
  let loadedLocal = false;
  try {
    const stored = JSON.parse(localStorage.getItem(draftKey));
    if (validPlan(stored)) {
      plan = stored;
      loadedLocal = true;
    } else {
      const legacy = JSON.parse(localStorage.getItem('primeCalculatorCompleted') || '[]');
      if (Array.isArray(legacy) && legacy.length) {
        plan.completed = [...new Set(legacy.filter(n => Number.isInteger(n) && n >= 1 && n <= DAYS))];
      }
    }
  } catch { /* Ignore */ }

  try {
    const storedD = JSON.parse(localStorage.getItem(dagonKey));
    if (storedD && typeof storedD === 'object') {
      if (validMoney(storedD.baseStake) && storedD.baseStake > 0) dagon.baseStake = storedD.baseStake;
      if (Number.isFinite(storedD.payout) && storedD.payout >= 1 && storedD.payout <= 100) dagon.payout = storedD.payout;
      if (Number.isFinite(storedD.mult) && storedD.mult >= 1.1 && storedD.mult <= 10) dagon.mult = storedD.mult;
      if (Number.isInteger(storedD.activeDay) && storedD.activeDay >= 1 && storedD.activeDay <= DAYS) dagon.activeDay = storedD.activeDay;
      if (Number.isInteger(storedD.step) && storedD.step >= 0 && storedD.step <= DAGON_STEPS) dagon.step = storedD.step;
      if (Array.isArray(storedD.trades) && storedD.trades.length === DAYS) {
        dagon.trades = storedD.trades.map(list => Array.isArray(list) ? list.filter(t => t && (t.type === 'win' || t.type === 'loss') && Number.isFinite(t.delta)) : []);
      }
    }
  } catch { /* Ignore */ }

  if (!loadedLocal) {
    const fromCookie = decodeCompact(readCookie());
    if (fromCookie) {
      plan = fromCookie.plan;
      dagon = fromCookie.dagon;
      if (fromCookie.lang) currentLang = fromCookie.lang;
    }
  }
}

function persistAll() {
  try {
    localStorage.setItem(draftKey, JSON.stringify(plan));
    localStorage.setItem(dagonKey, JSON.stringify(dagon));
    localStorage.setItem(langKey, currentLang);
  } catch { /* Continue to cookie backup */ }
  writeCookie(encodeCompact(plan, dagon, currentLang));
}

const langBtn = el('langBtn');
const langMenu = el('langMenu');
const langWrap = el('langWrap');
const daySelect = el('daySelect');

function renderDaySelect() {
  const t = T();
  daySelect.replaceChildren();
  for (let d = 1; d <= DAYS; d++) {
    const opt = document.createElement('option');
    opt.value = String(d);
    opt.textContent = t.day(d);
    daySelect.append(opt);
  }
  daySelect.value = String(dagon.activeDay);
}

function renderLangMenu() {
  langMenu.replaceChildren();
  LANGUAGES.forEach(item => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'option';
    btn.className = 'lang-opt' + (item.code === currentLang ? ' is-selected' : '');
    btn.setAttribute('aria-selected', String(item.code === currentLang));
    btn.textContent = item.label;
    btn.onclick = () => {
      setLanguage(item.code);
      closeLangMenu();
    };
    langMenu.append(btn);
  });
}

function closeLangMenu() {
  langMenu.hidden = true;
  langBtn.setAttribute('aria-expanded', 'false');
}

langBtn.onclick = e => {
  e.stopPropagation();
  const willOpen = langMenu.hidden;
  langMenu.hidden = !willOpen;
  langBtn.setAttribute('aria-expanded', String(willOpen));
};

document.addEventListener('click', e => {
  if (!langWrap.contains(e.target)) closeLangMenu();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeLangMenu();
});

function applyStaticTranslations() {
  const t = T();
  const meta = langMeta();
  document.documentElement.lang = meta.code;
  document.documentElement.dir = meta.dir;
  document.title = t.title;
  el('langCurrent').textContent = meta.label;
  el('subtitleText').textContent = t.subtitle;
  el('fitStake').title = t.fitStakeTitle;

  document.querySelectorAll('[data-i18n]').forEach(node => {
    const key = node.dataset.i18n;
    if (typeof t[key] === 'string') node.textContent = t[key];
  });

  fields.forEach(({check, dayBtn, input, sign, clearBtn}, i) => {
    const day = i + 1;
    dayBtn.textContent = t.day(day);
    check.setAttribute('aria-label', t.ariaCheckDay(day));
    input.setAttribute('aria-label', t.ariaResultDay(day));
    sign.setAttribute('aria-label', t.ariaSignDay(day));
    sign.title = t.ariaSignDay(day);
    clearBtn.setAttribute('aria-label', t.ariaClearDay(day));
    clearBtn.title = t.ariaClearDay(day);
  });

  renderDaySelect();
  renderLangMenu();
}

function setLanguage(code) {
  if (!TRANSLATIONS[code]) return;
  currentLang = code;
  stopNotice = '';
  applyStaticTranslations();
  update();
}

function nextUncompletedAfter(fromDay, completedSet) {
  for (let d = fromDay + 1; d <= DAYS; d++) {
    if (!completedSet.has(d)) return d;
  }
  for (let d = 1; d < fromDay; d++) {
    if (!completedSet.has(d)) return d;
  }
  return fromDay;
}

const fields = Array.from({length:DAYS}, (_, i) => {
  const day = i + 1;
  const row = el('rows').insertRow();
  row.innerHTML =
    '<td><span class="day-cell"><input type="checkbox"><button type="button" class="day-btn"></button></span></td>' +
    '<td></td>' +
    '<td><button type="button" class="sign">±</button> <input type="text" inputmode="decimal" placeholder="—"><button type="button" class="row-clear">✕</button></td>' +
    '<td></td>';
  const check = row.querySelector('input[type=checkbox]');
  const dayBtn = row.querySelector('.day-btn');
  const input = row.querySelector('input[type=text]');
  const sign = row.querySelector('.sign');
  const clearBtn = row.querySelector('.row-clear');

  dayBtn.onclick = () => {
    setActiveDay(day, false);
  };

  row.addEventListener('click', e => {
    if (e.target.closest('input, button')) return;
    setActiveDay(day, false);
  });

  clearBtn.onclick = () => {
    check.checked = false;
    input.value = '';
    dagon.trades[i] = [];
    dagon.step = 0;
    stopNotice = '';
    dagon.activeDay = day;
    update();
  };

  input.addEventListener('focus', () => {
    if (dagon.activeDay !== day) {
      dagon.activeDay = day;
      dagon.step = 0;
      update();
    }
  });

  check.addEventListener('change', () => {
    const doneSet = new Set(fields.flatMap(({check: c}, idx) => c.checked ? [idx + 1] : []));
    if (check.checked) {
      const nextDay = nextUncompletedAfter(day, doneSet);
      dagon.activeDay = nextDay;
      dagon.step = 0;
      stopNotice = '';
      update();
      if (nextDay !== day) {
        fields[nextDay - 1].row.scrollIntoView({block:'nearest', behavior:'smooth'});
      }
    } else {
      dagon.activeDay = day;
      dagon.step = 0;
      stopNotice = '';
      update();
      fields[day - 1].row.scrollIntoView({block:'nearest', behavior:'smooth'});
    }
  });

  sign.onclick = () => {
    const raw = input.value.trim();
    if (raw === '' || raw === '+') input.value = '-';
    else if (raw === '-' || raw === '−') input.value = '';
    else if (raw.startsWith('-') || raw.startsWith('−')) input.value = raw.slice(1);
    else input.value = '-' + raw.replace(/^\+/, '');
    dagon.activeDay = day;
    input.focus();
    update();
  };

  return {row, check, dayBtn, input, sign, clearBtn, target:row.cells[1], balance:row.cells[3]};
});

function setActiveDay(day, scrollAndFocus) {
  dagon.activeDay = day;
  dagon.step = 0;
  update();
  if (scrollAndFocus) {
    const targetRow = fields[day - 1];
    targetRow.row.scrollIntoView({block:'nearest', behavior:'smooth'});
    targetRow.input.focus({preventScroll:true});
  }
}

function getDagonParams() {
  const baseStake = el('baseStake').valueAsNumber;
  const payout = el('payout').valueAsNumber;
  const mult = el('mult').valueAsNumber;
  const baseOk = validMoney(baseStake) && baseStake > 0;
  const payoutOk = Number.isFinite(payout) && payout >= 1 && payout <= 100;
  const multOk = Number.isFinite(mult) && mult >= 1.1 && mult <= 10;
  el('baseStake').setAttribute('aria-invalid', String(!baseOk));
  el('payout').setAttribute('aria-invalid', String(!payoutOk));
  el('mult').setAttribute('aria-invalid', String(!multOk));
  return {
    baseStake: baseOk ? baseStake : 2,
    payout: payoutOk ? payout : 92,
    mult: multOk ? mult : 2.1,
    valid: baseOk && payoutOk && multOk
  };
}

let lastValues = [];
let lastValid = true;
let lastActual = Array(DAYS).fill(null);
let lastCurrentBalance = 100;
let lastLadder = [];
let stopNotice = '';

function renderDagonPanel() {
  const t = T();
  const params = getDagonParams();
  const ladder = buildDagonLadder(params.baseStake, params.mult, params.payout, DAGON_STEPS).map(s => ({
    ...s,
    label: s.index === 0 ? t.stepEntry : t.stepDagon(s.index)
  }));
  lastLadder = ladder;

  const idx = dagon.activeDay - 1;
  const curStep = ladder[dagon.step] || ladder[0];
  const nextStep = ladder[dagon.step + 1];
  const fullChainCost = ladder.at(-1).totalIfLose;

  daySelect.value = String(dagon.activeDay);
  el('navPrevDay').disabled = dagon.activeDay <= 1;
  el('navNextDay').disabled = dagon.activeDay >= DAYS;
  el('dagonHeading').textContent = t.dagonHeading(dagon.activeDay);
  el('dagonSub').innerHTML = t.dagonSub(params.mult, params.payout);
  el('goalDayLabel').textContent = t.kpiGoal(dagon.activeDay);

  const ladderEl = el('ladder');
  ladderEl.replaceChildren();
  ladder.forEach(s => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'step-card' +
      (s.index === dagon.step ? ' is-current' : '') +
      (s.index < dagon.step ? ' is-lost' : '');
    card.innerHTML =
      `<div class="step-name">${s.label}</div>` +
      `<div class="step-stake">${money(s.stake)}</div>` +
      `<div class="step-gain">+${money(s.winProfit)}</div>` +
      `<div class="step-net">${t.netShort} ${signedMoney(s.netIfWin)}</div>`;
    card.onclick = () => {
      dagon.step = s.index;
      stopNotice = '';
      persistAll();
      renderDagonPanel();
    };
    ladderEl.append(card);
  });

  const enoughBalance = lastCurrentBalance >= fullChainCost;
  el('chainTotal').innerHTML =
    `${t.chainTotal} <strong class="${enoughBalance ? '' : 'warn-text'}">${money(fullChainCost)}</strong>` +
    (enoughBalance ? '' : ` <span class="warn-text">${t.overBalance}</span>`);

  el('seriesStatus').innerHTML = stopNotice
    ? `<span class="warn-text">${stopNotice}</span>`
    : `${t.currentStep} <strong>${curStep.label} (${money(curStep.stake)})</strong>`;

  el('winAmount').textContent = t.winHint(money(curStep.winProfit), params.payout);
  el('lossAmount').textContent = nextStep
    ? t.lossNextHint(money(curStep.stake), nextStep.label, money(nextStep.stake))
    : t.lossEndHint(money(curStep.stake));

  el('btnWin').disabled = !params.valid || !lastValid;
  el('btnLoss').disabled = !params.valid || !lastValid;

  const dayTrades = dagon.trades[idx] || [];
  const wins = dayTrades.filter(tr => tr.type === 'win').length;
  const losses = dayTrades.filter(tr => tr.type === 'loss').length;
  el('btnUndo').disabled = dayTrades.length === 0;
  el('dayWL').textContent = `${wins} + / ${losses} −`;

  const dayAct = lastActual[idx];
  const dayTotal = dayAct ?? 0;
  const resEl = el('dayResult');
  resEl.textContent = dayAct === null ? '$0.00' : signedMoney(dayTotal);
  resEl.className = dayTotal > 0 ? 'pos' : dayTotal < 0 ? 'neg' : '';

  const isDone = fields[idx].check.checked;
  const nextDayNum = dagon.activeDay < DAYS ? dagon.activeDay + 1 : DAYS;
  el('btnPrevDay').disabled = dagon.activeDay <= 1;
  el('btnFinishDay').textContent = isDone
    ? t.btnUncheckDay(dagon.activeDay)
    : (dagon.activeDay < DAYS
      ? t.btnFinishDay(dagon.activeDay, nextDayNum)
      : t.btnFinishLast(DAYS));

  const target = lastValid && lastValues[idx] ? lastValues[idx].target : 0;
  const remaining = roundMoney(target - dayTotal);
  el('dayTarget').textContent = lastValid ? '+' + money(target) : '—';

  const baseWin = ladder[0].winProfit;
  if (!lastValid) {
    el('dayTargetLeft').textContent = '—';
    el('dayAdvice').textContent = t.adviceCheck;
  } else if (remaining <= 0) {
    const extra = roundMoney(dayTotal - target);
    el('dayTargetLeft').textContent = extra > 0 ? t.goalDoneExtra(money(extra)) : t.goalDone;
    el('dayTargetLeft').className = 'pos';
    el('dayAdvice').textContent = t.goalDoneAdvice;
    el('dayAdvice').className = 'advice pos';
  } else {
    const winsNeeded = baseWin > 0 ? Math.ceil(remaining / baseWin) : 0;
    el('dayTargetLeft').textContent = t.goalLeft(money(remaining));
    el('dayTargetLeft').className = dayTotal < 0 ? 'neg' : '';
    el('dayAdvice').textContent = winsNeeded > 0
      ? t.adviceNeedWins(money(remaining), winsNeeded, money(baseWin))
      : t.goalLeft(money(remaining));
    el('dayAdvice').className = 'advice' + (dayTotal < 0 ? ' neg' : '');
  }
}

function displayPlan() {
  el('amount').value = plan.amount;
  el('rate').value = plan.rate;
  el('baseStake').value = dagon.baseStake;
  el('payout').value = dagon.payout;
  el('mult').value = dagon.mult;
  fields.forEach(({check, input}, i) => {
    check.checked = plan.completed.includes(i + 1);
    input.value = plan.actual[i] ?? '';
  });
  const doneSet = new Set(plan.completed);
  if (doneSet.has(dagon.activeDay) && doneSet.size < DAYS) {
    dagon.activeDay = nextUncompletedAfter(dagon.activeDay, doneSet);
  }
  applyStaticTranslations();
  update();
}

function update() {
  const t = T();
  const actual = fields.map(({input}) => {
    const raw = input.value.trim().replace('−', '-').replace(',', '.');
    const isPendingSign = raw === '' || raw === '-' || raw === '+';
    const value = isPendingSign ? null : Number(raw);
    const valid = value === null || (/^[+-]?(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw) && validMoney(value));
    input.setCustomValidity(valid ? '' : t.invalidMoney);
    input.setAttribute('aria-invalid', String(!valid));
    input.classList.toggle('val-pos', valid && value !== null && value > 0);
    input.classList.toggle('val-neg', valid && value !== null && value < 0);
    return value;
  });

  const completed = fields.flatMap(({check}, i) => check.checked ? [i + 1] : []);
  const next = {
    name: '',
    amount: el('amount').valueAsNumber,
    rate: el('rate').valueAsNumber,
    actual,
    completed
  };

  const dParams = getDagonParams();
  if (dParams.valid) {
    dagon.baseStake = dParams.baseStake;
    dagon.payout = dParams.payout;
    dagon.mult = dParams.mult;
  }

  const valid = validPlan(next) && !document.querySelector('main input:invalid');
  const values = valid ? calculate(next) : [];
  lastValid = valid;
  lastValues = values;
  lastActual = actual;

  fields.forEach(({row, check, target, balance}, i) => {
    row.classList.toggle('is-active', i + 1 === dagon.activeDay);
    row.classList.toggle('is-done', check.checked);
    target.textContent = valid ? '+' + money(values[i].target) : '—';
    balance.textContent = valid ? money(values[i].balance) : '—';
  });

  let plusSum = 0, minusSum = 0;
  actual.forEach(n => {
    if (n !== null && Number.isFinite(n)) {
      if (n > 0) plusSum = roundMoney(plusSum + n);
      else if (n < 0) minusSum = roundMoney(minusSum + Math.abs(n));
    }
  });
  const profit = roundMoney(plusSum - minusSum);
  const currentBalance = valid ? roundMoney(next.amount + profit) : 0;
  lastCurrentBalance = currentBalance;

  const profitEl = el('profit');
  profitEl.textContent = valid ? signedMoney(profit) : '—';
  profitEl.className = !valid ? '' : profit > 0 ? 'pos' : profit < 0 ? 'neg' : '';
  el('plusMinusSub').textContent = valid ? `+${money(plusSum)} / −${money(minusSum)}` : '—';

  el('current').textContent = valid ? money(currentBalance) : '—';
  const pct = valid && next.amount > 0 ? profit / next.amount * 100 : 0;
  const pctEl = el('currentPct');
  const pctStr = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}`;
  pctEl.textContent = valid ? t.fromStart(pctStr) : '—';
  pctEl.className = !valid ? '' : pct > 0 ? 'pos' : pct < 0 ? 'neg' : '';

  const finishBal = valid ? values.at(-1).balance : 0;
  el('finish').textContent = valid ? money(finishBal) : '—';
  el('finishSub').textContent = valid ? signedMoney(finishBal - next.amount) : '—';
  el('progress').textContent = t.progressText(completed.length, DAYS);

  el('download').disabled = !valid;
  el('btnCopyLink').disabled = !valid;

  renderDagonPanel();

  if (!valid) {
    el('local').textContent = t.draftError;
    return;
  }
  plan = next;
  el('local').textContent = '';
  persistAll();
}

function recordDagonTrade(type) {
  const params = getDagonParams();
  if (!params.valid || !lastValid) return;
  const idx = dagon.activeDay - 1;
  const curStep = lastLadder[dagon.step] || lastLadder[0];
  const prevStep = dagon.step;
  const delta = type === 'win' ? curStep.winProfit : roundMoney(-curStep.stake);

  const curVal = lastActual[idx] ?? 0;
  const nextVal = roundMoney(curVal + delta);
  fields[idx].input.value = nextVal.toFixed(2);

  dagon.trades[idx].push({type, delta, prevStep});

  if (type === 'win') {
    dagon.step = 0;
    stopNotice = '';
  } else if (dagon.step < DAGON_STEPS) {
    dagon.step += 1;
    stopNotice = '';
  } else {
    dagon.step = 0;
    stopNotice = T().stopSeries;
  }
  update();
}

el('btnWin').onclick = () => recordDagonTrade('win');
el('btnLoss').onclick = () => recordDagonTrade('loss');

el('btnUndo').onclick = () => {
  const idx = dagon.activeDay - 1;
  const last = dagon.trades[idx].pop();
  if (!last) return;
  const curVal = lastActual[idx] ?? 0;
  const nextVal = roundMoney(curVal - last.delta);
  fields[idx].input.value = dagon.trades[idx].length === 0 && nextVal === 0 ? '' : nextVal.toFixed(2);
  dagon.step = Number.isInteger(last.prevStep) ? last.prevStep : 0;
  stopNotice = '';
  update();
};

el('btnResetStep').onclick = () => {
  dagon.step = 0;
  stopNotice = '';
  persistAll();
  renderDagonPanel();
};

el('navPrevDay').onclick = () => {
  if (dagon.activeDay <= 1) return;
  stopNotice = '';
  setActiveDay(dagon.activeDay - 1, false);
  fields[dagon.activeDay - 1].row.scrollIntoView({block:'nearest', behavior:'smooth'});
};

el('navNextDay').onclick = () => {
  if (dagon.activeDay >= DAYS) return;
  stopNotice = '';
  setActiveDay(dagon.activeDay + 1, false);
  fields[dagon.activeDay - 1].row.scrollIntoView({block:'nearest', behavior:'smooth'});
};

daySelect.onchange = () => {
  const chosen = Number(daySelect.value) || 1;
  stopNotice = '';
  setActiveDay(chosen, false);
  fields[chosen - 1].row.scrollIntoView({block:'nearest', behavior:'smooth'});
};

el('btnPrevDay').onclick = () => {
  if (dagon.activeDay <= 1) return;
  const prevDay = dagon.activeDay - 1;
  stopNotice = '';
  setActiveDay(prevDay, false);
  fields[prevDay - 1].row.scrollIntoView({block:'nearest', behavior:'smooth'});
};

el('btnClearDay').onclick = () => {
  const idx = dagon.activeDay - 1;
  dagon.trades[idx] = [];
  dagon.step = 0;
  stopNotice = '';
  fields[idx].input.value = '';
  fields[idx].check.checked = false;
  update();
};

el('btnFinishDay').onclick = () => {
  const idx = dagon.activeDay - 1;
  if (fields[idx].check.checked) {
    fields[idx].check.checked = false;
    stopNotice = '';
    update();
    return;
  }
  fields[idx].check.checked = true;
  const doneSet = new Set(fields.flatMap(({check}, i) => check.checked ? [i + 1] : []));
  const nextDay = nextUncompletedAfter(dagon.activeDay, doneSet);
  stopNotice = '';
  setActiveDay(nextDay, false);
  fields[nextDay - 1].row.scrollIntoView({block:'nearest', behavior:'smooth'});
};

el('fitStake').onclick = () => {
  const params = getDagonParams();
  let sumFactor = 0, factor = 1;
  for (let i = 0; i <= DAGON_STEPS; i++) {
    sumFactor += factor;
    factor *= params.mult;
  }
  const bal = Math.max(0.01, lastCurrentBalance || el('amount').valueAsNumber || 100);
  const safe = Math.max(0.01, Math.floor((bal / sumFactor) * 100) / 100);
  el('baseStake').value = safe.toFixed(2);
  stopNotice = '';
  update();
};

displayPlan();
if (restoredFromHash) {
  el('status').textContent = T().linkRestored;
}

el('rows').addEventListener('input', e => {
  if (e.target.type === 'checkbox') return;
  el('status').textContent = '';
  update();
});
for (const id of ['amount', 'rate', 'baseStake', 'payout', 'mult']) {
  el(id).addEventListener('input', () => {
    el('status').textContent = '';
    update();
  });
}

// Copy personal link (encodes exact progress into #p= hash)
el('btnCopyLink').onclick = async () => {
  if (!lastValid) return;
  const token = encodeCompact(plan, dagon, currentLang);
  const url = `${location.origin}${location.pathname}#p=${token}`;
  try {
    await navigator.clipboard.writeText(url);
    el('status').textContent = T().linkCopied;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      el('status').textContent = T().linkCopied;
    } catch {
      el('status').textContent = T().copyFailed;
    }
  }
};

// JSON backup/restore
function download(data, filename) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type:'application/json'}));
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

el('download').onclick = () => download({version:1, ...plan}, 'prime-trade.json');

el('import').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 20000) throw Error();
    const data = JSON.parse(await file.text());
    if (data.version !== 1 || !validPlan(data)) throw Error();
    plan = data;
    dagon.trades = Array.from({length:DAYS}, () => []);
    dagon.step = 0;
    displayPlan();
    el('status').textContent = T().restored;
  } catch {
    el('status').textContent = T().invalidJson;
  }
  event.target.value = '';
};

'use strict';
/* ===================== Утилиты ===================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const dkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dkey(d); };
const today = () => dkey(new Date());
const wd = k => (parseKey(k).getDay() + 6) % 7; // 0 = Пн
const mondayOf = k => addDays(k, -wd(k));
const weekIndex = mon => Math.round(parseKey(mon).getTime() / 6048e5);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r0 = n => Math.round(n);
const fmt = (n, d = 0) => Number(n).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const DAYS_FULL = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const MON_G = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const dayLabel = k => { const d = parseKey(k); return `${d.getDate()} ${MON_G[d.getMonth()]}`; };
const relDay = k => k === today() ? 'Сегодня' : k === addDays(today(), -1) ? 'Вчера' : k === addDays(today(), 1) ? 'Завтра' : `${DAYS[wd(k)]}, ${dayLabel(k)}`;
const toMin = t => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + m; };
const fromMin = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
const hm = min => { min = Math.round(min); const h = Math.floor(min / 60), m = min % 60; return h ? `${h} ч ${m ? m + ' м' : ''}`.trim() : `${m} мин`; };
const mmss = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
const plural = (n, a, b, c) => { n = Math.abs(n) % 100; const n1 = n % 10; return n > 10 && n < 20 ? c : n1 > 1 && n1 < 5 ? b : n1 === 1 ? a : c; };
const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const plugin = name => isNative() && window.Capacitor.Plugins ? window.Capacitor.Plugins[name] : null;

/* ===================== Состояние ===================== */
const KEY = 'zdorovoe-telo-v1';
const DEFAULT = () => ({
  v: 1, profile: null,
  schedule: { days: [0, 2, 4], times: { 0: '19:00', 2: '19:00', 4: '19:00' }, minutes: 15, morning: false, evening: true, reminders: true, level: 0 },
  overrides: {}, sessions: [], activities: [], food: [], customFoods: [], water: {}, sleep: [], weights: [],
  steps: { enabled: false, goal: 8000, days: {}, manual: {}, last: null }, measures: [], barcodes: {},
  prefs: { voice: true, remWater: false, remWeigh: true, remSleepLog: false }
});
let state;
try { state = Object.assign(DEFAULT(), JSON.parse(localStorage.getItem(KEY) || 'null') || {}); } catch (e) { state = DEFAULT(); }
// миграции и вложенные значения по умолчанию
(() => { const d = DEFAULT(); ['steps', 'prefs'].forEach(k => state[k] = Object.assign({}, d[k], state[k] || {}));
  if (!state.measures.length) state.weights.filter(w => w.waist).forEach(w => state.measures.push({ date: w.date, waist: w.waist })); })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast('Не удалось сохранить данные'); } };

const ui = { tab: 'today', wTab: 'programs', planWeek: 0, foodDate: null, sleepTab: 'week' };

/* ===================== Расчёты: тело и энергия ===================== */
const prof = () => state.profile || { sex: 'f', age: 30, height: 165, weight: 70, goalWeight: 65, neat: 1.2, goal: 'lose', wake: '07:00', sleepGoal: 8, name: '' };
const curWeight = () => { const w = state.weights.slice().sort((a, b) => a.date < b.date ? -1 : 1); return w.length ? w[w.length - 1].kg : prof().weight; };
function bmr() { const p = prof(); return 10 * curWeight() + 6.25 * p.height - 5 * p.age + (p.sex === 'm' ? 5 : -161); } // Миффлин — Сан Жеор
const baseline = () => bmr() * prof().neat; // расход без тренировок
function targetKcal() {
  const p = prof(), base = baseline();
  if (p.goal !== 'lose') return r0(base / 10) * 10;
  const deficit = Math.min(500, base * 0.2);
  const floor = Math.max(p.sex === 'm' ? 1500 : 1200, bmr());
  return r0(Math.max(base - deficit, floor) / 10) * 10;
}
const proteinTarget = () => r0((prof().goal === 'keep' ? 1.2 : 1.6) * Math.min(curWeight(), (prof().goalWeight || curWeight()) + 10));
const fatTarget = () => r0(targetKcal() * 0.28 / 9);
const carbTarget = () => r0(Math.max(0, targetKcal() - proteinTarget() * 4 - fatTarget() * 9) / 4);
const waterTarget = () => r0(curWeight() * 30 / 250) * 250;
const kcalMET = (met, min) => Math.max(0, (met - 1)) * 3.5 * curWeight() / 200 * min; // активные (сверх покоя) ккал
const bmi = () => curWeight() / Math.pow(prof().height / 100, 2);
const bmiCat = b => b < 18.5 ? ['Недостаток веса', 'var(--blue)'] : b < 25 ? ['Норма', 'var(--green)'] : b < 30 ? ['Избыточный вес', 'var(--yellow)'] : ['Ожирение', 'var(--red)'];

const foodOn = k => state.food.filter(f => f.date === k);
const eatenOn = k => foodOn(k).reduce((s, f) => s + f.kcal, 0);
const stepsOn = k => (state.steps.manual[k] != null ? state.steps.manual[k] : state.steps.days[k] || 0);
const stepsKcal = n => n * curWeight() * 0.0005;           // ≈ 0,035 ккал на шаг при 70 кг (сверх покоя)
const stepsMin = n => Math.max(0, n - 3000) / 100;          // «активные» минуты ходьбы сверх бытовых 3000 шагов
const stepKm = n => n * prof().height * 0.00414 / 1000;     // длина шага ≈ 41% роста
const DRINK_RE = /чай|кофе|сок|молоко|кефир|айран|компот|какао|латте|капучино|кумыс|максым|квас|газиров|кола|энергетик|йогурт питьевой|вода/i;
function drinkMl(f) {
  if (!f.g || !DRINK_RE.test(f.name) || /пиво|вино/i.test(f.name)) return 0;
  return f.pn === 'пакетик' ? f.g / (f.pg || 18) * 200 : f.g;
}
const drinksOn = k => foodOn(k).reduce((a, f) => a + drinkMl(f), 0);
const waterOn = k => (state.water[k] || 0) + drinksOn(k);
const burnedOn = k => r0(stepsKcal(stepsOn(k))) + state.sessions.filter(s => s.date === k).reduce((s, x) => s + x.kcal, 0) + state.activities.filter(a => a.date === k).reduce((s, a) => s + a.kcal, 0);
const activeMinOn = k => stepsMin(stepsOn(k)) + state.sessions.filter(s => s.date === k).reduce((s, x) => s + x.sec / 60, 0) + state.activities.filter(a => a.date === k).reduce((s, a) => s + a.min, 0);

/* ===================== Сон ===================== */
const sleepDur = s => { let d = toMin(s.wake) - toMin(s.bed); if (d <= 0) d += 1440; return d; };
const sleepSorted = () => state.sleep.slice().sort((a, b) => a.date < b.date ? 1 : -1);
const lastSleep = () => { const s = sleepSorted()[0]; return s && s.date >= addDays(today(), -1) ? s : null; };
const bedNorm = t => { const m = toMin(t); return m < 720 ? m + 1440 : m; }; // время отбоя относительно полудня
const recBedtime = () => fromMin(toMin(prof().wake) - prof().sleepGoal * 60 - 15);

/* ===================== Тренировки: шаги, уровень, план ===================== */
function buildSteps(pid, rounds) {
  const p = PROGRAMS[pid], st = [];
  const add = (item, phase) => {
    const [id, reps, sec] = item, ex = EXERCISES[id];
    if (reps) st.push({ id, reps, phase, side: !!ex.side });
    else { const s = sec || ex.sec; st.push({ id, sec: ex.side ? s * 2 : s, side: !!ex.side, phase }); }
  };
  p.warmup.forEach(i => add(i, 'Разминка'));
  if (p.warmup.length) st.push({ rest: true, sec: 10, phase: 'Переход к основной части' });
  for (let r = 1; r <= rounds; r++) p.main.forEach((i, j) => {
    add(i, rounds > 1 ? `Круг ${r} из ${rounds}` : 'Основная часть');
    if (j < p.main.length - 1) st.push({ rest: true, sec: p.restEx, phase: 'Отдых' });
    else if (r < rounds) st.push({ rest: true, sec: p.restRound, phase: 'Отдых между кругами' });
  });
  if (p.cooldown.length) { st.push({ rest: true, sec: 8, phase: 'Переход к заминке' }); p.cooldown.forEach(i => add(i, 'Заминка')); }
  return st;
}
const stepEst = s => s.sec || (parseInt(s.reps) * 3.2 * (s.side ? 2 : 1) + 6);
const progMinutes = (pid, rounds) => Math.max(1, r0(buildSteps(pid, rounds).reduce((a, s) => a + stepEst(s), 0) / 60));
function levelInfo() {
  let pts = 0;
  state.sessions.forEach(s => { if (PROGRAMS[s.pid] && PROGRAMS[s.pid].kind === 'strength' && s.full !== false) pts += s.feel === 'easy' ? 2 : s.feel === 'hard' ? 0.5 : 1; });
  const auto = pts < 6 ? 1 : pts < 14 ? 2 : 3;
  const level = state.schedule.level || auto;
  return { pts, auto, level, next: auto === 1 ? 6 : auto === 2 ? 14 : null };
}
function roundsFor(pid) {
  const lv = levelInfo().level; let r = PROGRAMS[pid].rounds[lv - 1];
  while (r > 1 && progMinutes(pid, r) > state.schedule.minutes + 2) r--;
  return r;
}
const weekCache = {};
function weekPlan(mon) {
  const s = state.schedule, free = [...s.days].map(Number).sort((a, b) => a - b);
  const plan = Array.from({ length: 7 }, () => ({ pid: null, time: null }));
  if (!free.length) return plan;
  const lv = levelInfo().level, target = Math.min(3, free.length), strength = [];
  for (const d of free) { if (strength.length >= target) break; if (!strength.length || d - strength[strength.length - 1] > 1) strength.push(d); }
  const wk = weekIndex(mon);
  // уровень 3 (или мужчина с уровня 2): вместо «Ног» — более тяжёлая «Сила»
  const big = lv >= 3 || (lv >= 2 && prof().sex === 'm') ? 'power' : 'legs';
  const rot = lv === 1 ? ['start'] : strength.length >= 3 ? ['start', big, 'core'] : (wk % 2 ? ['start', 'core'] : ['start', big]);
  strength.forEach((d, i) => plan[d].pid = rot[i % rot.length]);
  const restDay = free.length === 7 ? 6 : -1;
  const pref = prof().goal === 'lose' ? ['cardio', 'posture'] : ['posture', 'cardio'];
  let k = 0;
  free.filter(d => !strength.includes(d) && d !== restDay).forEach(d => plan[d].pid = pref[k++ % 2]);
  free.forEach(d => plan[d].time = s.times[d] || '19:00');
  return plan;
}
function planFor(k) {
  const base = weekPlan(mondayOf(k))[wd(k)];
  const ov = state.overrides[k];
  const pid = ov === 'rest' ? null : ov || base.pid;
  return { pid, time: base.time || state.schedule.times[wd(k)] || null, overridden: !!ov, auto: base.pid };
}
const doneOn = (k, pid) => state.sessions.some(s => s.date === k && (!pid || s.pid === pid));

/* ===================== Фигурка-аниматор ===================== */
function poseParts(p, view) {
  const pt = i => `${p[i].toFixed(1)} ${p[i + 1].toFixed(1)}`;
  const toe = i => view === 'side' && p[i + 1] >= 98 ? ` L ${(p[i] + 7).toFixed(1)} 110` : '';
  return {
    back: `M ${pt(2)} L ${pt(6)} L ${pt(8)} M ${pt(4)} L ${pt(14)} L ${pt(16)}${toe(16)}`,
    torso: `M ${pt(2)} L ${pt(4)}`,
    front: `M ${pt(2)} L ${pt(10)} L ${pt(12)} M ${pt(4)} L ${pt(18)} L ${pt(20)}${toe(20)}`,
    hx: p[0], hy: p[1]
  };
}
function figureSVG(id, opts = {}) {
  const ex = EXERCISES[id]; if (!ex) return '';
  const pose = opts.pose === 'A' ? ex.A : ex.B;
  const pp = poseParts(pose, ex.view);
  const col = opts.color || 'var(--fig)';
  const back = ex.view === 'side' ? 'var(--fig-back)' : col;
  const wall = ex.wall ? `<rect x="${ex.wall}" y="-6" width="6" height="116" rx="1" fill="var(--line)"/>` : '';
  const table = ex.table ? `<rect x="84" y="${ex.table}" width="22" height="4" rx="1" fill="var(--line)"/><rect x="99" y="${ex.table}" width="4" height="${110 - ex.table}" fill="var(--line)"/>` : '';
  return `<svg class="fig" viewBox="-4 -8 108 124" data-ex="${id}"${opts.anim ? ' data-anim="1"' : ''} aria-hidden="true">
    ${wall}${table}<rect x="-4" y="110" width="108" height="4" rx="2" fill="var(--line)"/>
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path class="fb" d="${pp.back}" stroke="${back}" stroke-width="6"/>
      <path class="ft" d="${pp.torso}" stroke="${col}" stroke-width="8"/>
      <path class="ff" d="${pp.front}" stroke="${col}" stroke-width="6"/>
    </g><circle class="fh" cx="${pp.hx}" cy="${pp.hy}" r="8" fill="${col}"/></svg>`;
}
(function animLoop() {
  const now = performance.now() / 1000;
  $$('svg.fig[data-anim]').forEach(svg => {
    if (svg.dataset.paused) return;
    const ex = EXERCISES[svg.dataset.ex]; if (!ex) return;
    const ph = (1 - Math.cos(2 * Math.PI * now / ex.period)) / 2;
    const p = ex.A.map((a, i) => a + (ex.B[i] - a) * ph);
    const pp = poseParts(p, ex.view);
    svg.querySelector('.fb').setAttribute('d', pp.back);
    svg.querySelector('.ft').setAttribute('d', pp.torso);
    svg.querySelector('.ff').setAttribute('d', pp.front);
    const h = svg.querySelector('.fh'); h.setAttribute('cx', pp.hx); h.setAttribute('cy', pp.hy);
  });
  requestAnimationFrame(animLoop);
})();

/* ===================== Общие элементы ===================== */
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2400); }
function ring(pct, color, size = 112, stroke = 11) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, off = c * (1 - clamp(pct, 0, 1));
  return `<svg viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--card2)" stroke-width="${stroke}"/>
  <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}"/></svg>`;
}
const bar = (pct, color = 'var(--green)') => `<div class="bar"><i style="width:${clamp(pct * 100, 0, 100)}%;background:${color}"></i></div>`;
const progColorSoft = pid => `color-mix(in srgb, ${PROGRAMS[pid].color} 16%, var(--card))`;

/* ===================== Индекс здоровья ===================== */
function healthScore() {
  const t = today(), days = Array.from({ length: 7 }, (_, i) => addDays(t, -i));
  const mins = days.reduce((a, k) => a + activeMinOn(k), 0);
  const move = clamp(mins / 150, 0, 1) * 30;
  const tgt = targetKcal();
  const foodDays = days.filter(k => k !== t && foodOn(k).length);
  const food = foodDays.length ? foodDays.reduce((a, k) => { const dev = Math.abs(eatenOn(k) - tgt) / tgt; return a + clamp(1 - Math.max(0, dev - 0.1) * 3, 0, 1); }, 0) / foodDays.length * 25 : 0;
  const sl = sleepSorted().filter(s => s.date >= addDays(t, -6));
  const sleep = sl.length ? sl.reduce((a, s) => a + clamp((sleepDur(s) / 60 - 4) / (prof().sleepGoal - 0.5 - 4), 0, 1), 0) / sl.length * 25 : 0;
  const wDays = days.filter(k => waterOn(k) > 0);
  const water = wDays.length ? wDays.reduce((a, k) => a + clamp(waterOn(k) / waterTarget(), 0, 1), 0) / wDays.length * 20 : 0;
  return { total: r0(move + food + sleep + water), move, food, sleep, water, mins, hasFood: foodDays.length, hasSleep: sl.length, hasWater: wDays.length };
}

/* ===================== Экран: Сегодня ===================== */
function workoutCard(k) {
  const p = planFor(k);
  if (!p.pid) {
    return `<div class="card"><div class="row"><div class="prog-icon" style="background:var(--violet-soft)">🛋️</div><div class="grow">
      <h3>День восстановления</h3><div class="muted small">Мышцы растут именно в отдыхе. Хорошо бы прогулка 20–30 минут и растяжка перед сном.</div></div></div>
      <div class="row" style="margin-top:12px"><button class="btn soft sm" data-act="start" data-id="evening">🌙 Растяжка</button><button class="btn ghost sm" data-act="add-activity" data-date="${k}">🚶 Записать прогулку</button><button class="btn ghost sm" data-act="day" data-date="${k}">Изменить</button></div></div>`;
  }
  const pr = PROGRAMS[p.pid], rounds = roundsFor(p.pid), done = doneOn(k, p.pid);
  const firstEx = pr.main[0][0];
  return `<div class="workout-card" style="background:linear-gradient(135deg, ${pr.color}, color-mix(in srgb, ${pr.color} 70%, #000))">
    <div class="wc-fig">${figureSVG(firstEx, { anim: true, color: '#fff' }).replace(/var\(--line\)/g, 'rgba(255,255,255,.25)').replace('var(--fig-back)', 'rgba(255,255,255,.55)')}</div>
    <div class="wc-body">
      <div class="wc-top">${p.time ? 'В ' + p.time + ' · ' : ''}~${progMinutes(p.pid, rounds)} мин · ${rounds} ${plural(rounds, 'круг', 'круга', 'кругов')}</div>
      <h3>${pr.icon} ${esc(pr.name)}</h3>
      <p>${pr.main.length} ${plural(pr.main.length, 'упражнение', 'упражнения', 'упражнений')}, всё стоя</p>
      ${done ? `<span class="done-badge">✓ Выполнено</span> <button class="btn sm ghost2" data-act="prog" data-id="${p.pid}">Ещё раз</button>`
        : `<div class="row"><button class="btn" data-act="start" data-id="${p.pid}" data-rounds="${rounds}">▶ Начать</button><button class="btn sm ghost2" data-act="prog" data-id="${p.pid}">Подробнее</button></div>`}
    </div></div>`;
}
function viewToday() {
  const k = today(), p = planFor(k), s = state.schedule, sc = healthScore(), ls = lastSleep();
  let html = '';
  if (ls && sleepDur(ls) < 360 && p.pid && PROGRAMS[p.pid].kind !== 'mobility' && !doneOn(k)) {
    html += `<div class="banner warn"><div class="e">😴</div><div>Ты спал(а) всего ${hm(sleepDur(ls))}. После недосыпа сила и координация ниже, а риск травмы выше. Можно заменить сегодняшнюю тренировку на лёгкую «Осанку».
      <div><button class="btn sm" data-act="swap-light">Заменить на лёгкую</button></div></div></div>`;
  }
  html += workoutCard(k);
  const extras = [];
  if (s.morning) extras.push(['morning', 'Утренняя зарядка', prof().wake]);
  if (s.evening) extras.push(['evening', 'Растяжка перед сном', fromMin(toMin(recBedtime()) - 40)]);
  if (extras.length) html += `<div class="card">${extras.map(([id, n, t]) => `<div class="list-item"><div class="prog-icon" style="background:${progColorSoft(id)}">${PROGRAMS[id].icon}</div>
    <div class="grow"><div class="li-title">${n}</div><div class="li-sub">${t ? 'около ' + t + ' · ' : ''}~${progMinutes(id, 1)} мин</div></div>
    ${doneOn(k, id) ? '<span class="check on">✓</span>' : `<button class="btn soft sm" data-act="start" data-id="${id}">▶</button>`}</div>`).join('')}</div>`;

  const tgt = targetKcal(), eaten = eatenOn(k);
  html += `<div class="card"><div class="card-head"><h3>Индекс здоровья</h3><span class="muted tiny">за 7 дней</span></div>
    <div class="hero"><div class="ring">${ring(sc.total / 100, sc.total >= 70 ? 'var(--green)' : sc.total >= 40 ? 'var(--yellow)' : 'var(--orange)')}<div class="val"><div><b>${sc.total}</b><span>из 100</span></div></div></div>
    <div class="score-list">
      <div class="score-item"><span>🏃</span>${bar(sc.move / 30, 'var(--green)')}<span class="tiny muted num">${r0(sc.mins)}/150 мин</span></div>
      <div class="score-item"><span>🍎</span>${bar(sc.food / 25, 'var(--orange)')}<span class="tiny muted">${sc.hasFood ? r0(sc.food / 25 * 100) + '%' : 'нет данных'}</span></div>
      <div class="score-item"><span>🌙</span>${bar(sc.sleep / 25, 'var(--violet)')}<span class="tiny muted">${sc.hasSleep ? r0(sc.sleep / 25 * 100) + '%' : 'нет данных'}</span></div>
      <div class="score-item"><span>💧</span>${bar(sc.water / 20, 'var(--blue)')}<span class="tiny muted">${sc.hasWater ? r0(sc.water / 20 * 100) + '%' : 'нет данных'}</span></div>
    </div></div>
    <div class="tiny muted" style="margin-top:8px">Движение (ВОЗ: 150 мин в неделю), питание в пределах цели, сон ${prof().sleepGoal} ч и вода — всё вместе.</div></div>`;

  html += `<div class="grid3" style="margin-bottom:12px">
    <button class="stat-tile" data-tab="food"><span class="ico">🔥</span><b class="num">${fmt(eaten)}</b><span>из ${fmt(tgt)} ккал</span></button>
    <button class="stat-tile" data-tab="sleep"><span class="ico">🌙</span><b>${ls ? hm(sleepDur(ls)).replace(' м', 'м') : '—'}</b><span>${ls ? 'сон ночью' : 'записать сон'}</span></button>
    <button class="stat-tile" data-act="go-profile"><span class="ico">⚖️</span><b class="num">${fmt(curWeight(), 1)}</b><span>кг · цель ${fmt(prof().goalWeight || curWeight(), 0)}</span></button></div>`;

  html += stepsCard(k);
  html += waterCard(k);

  const mon = mondayOf(k);
  html += `<div class="card"><div class="card-head"><h3>Эта неделя</h3><button class="link" data-tab="plan">План ›</button></div><div class="week-strip">${Array.from({ length: 7 }, (_, i) => {
    const dk = addDays(mon, i), pp = planFor(dk), done = doneOn(dk);
    const cls = done ? 'done' : (pp.pid && dk < k ? 'miss' : '');
    return `<div><div class="d">${DAYS[i]}</div><div class="dot ${cls} ${dk === k ? 'today' : ''}">${done ? '✓' : pp.pid ? PROGRAMS[pp.pid].icon : '·'}</div></div>`;
  }).join('')}</div></div>`;

  const tip = TIPS[(parseKey(k).getTime() / 864e5 | 0) % TIPS.length];
  html += `<div class="banner info"><div class="e">💡</div><div><b>Совет дня.</b> ${tip}</div></div>`;
  return html;
}
function waterCard(k) {
  const ml = waterOn(k), dr = drinksOn(k), tgt = waterTarget(), n = Math.ceil(tgt / 250), have = Math.round(ml / 250);
  let g = '';
  for (let i = 0; i < Math.max(n, have); i++) g += `<button class="glass ${i < have ? 'full' : ''}" data-act="water" data-date="${k}" data-n="${i < have ? i : i + 1}" aria-label="Стакан ${i + 1}"></button>`;
  return `<div class="card"><div class="card-head"><h3>💧 Вода</h3><span class="num b" style="color:var(--blue)">${fmt(ml / 1000, 2)} / ${fmt(tgt / 1000, 1)} л</span></div>
    <div class="water-row">${g}<button class="glass add" data-act="water" data-date="${k}" data-n="${have + 1}">+</button></div>
    <div class="tiny muted" style="margin-top:8px">${dr ? `Из них напитки из «Питания»: ${fmt(dr)} мл (добавлены сами). ` : ''}Стакан = 250 мл. Норма ≈ 30 мл на кг веса. Чай, кофе, сок, молоко из «Питания» засчитываются автоматически.</div></div>`;
}

/* ===================== Экран: Тренировки ===================== */
function viewWorkouts() {
  let html = `<div class="seg">${[['programs', 'Программы'], ['library', 'Упражнения'], ['history', 'История']].map(([k, n]) => `<button class="${ui.wTab === k ? 'on' : ''}" data-act="wtab" data-id="${k}">${n}</button>`).join('')}</div>`;
  if (ui.wTab === 'programs') {
    const lv = levelInfo();
    html += `<div class="card"><div class="card-head"><h3>Уровень ${lv.level} из 3</h3><span class="tag" style="background:var(--green-soft);color:var(--green)">${['', 'Новичок', 'Уверенно', 'Продвинутый'][lv.level]}</span></div>
      ${lv.next ? `${bar(lv.pts / lv.next)}<div class="tiny muted" style="margin-top:6px">${fmt(lv.pts, lv.pts % 1 ? 1 : 0)} из ${lv.next} очков до следующего уровня. Очки за силовые тренировки: «легко» = 2, «нормально» = 1, «тяжело» = 0,5. С уровнем растёт число кругов.</div>`
        : '<div class="small muted">Максимальный уровень — можно усложнять упражнения (подсказки «Сложнее» в описании).</div>'}</div>`;
    html += `<div class="section-title">Основа — комплекс стоя</div>`;
    html += progCard('start');
    html += `<div class="section-title">Дополнительно</div>`;
    ['power', 'legs', 'core', 'cardio', 'posture'].forEach(id => html += progCard(id));
    html += `<div class="section-title">Каждый день</div>`;
    ['morning', 'evening'].forEach(id => html += progCard(id));
    html += `<div class="card"><h3>Как устроен баланс</h3><div class="stack small" style="margin-top:8px">
      <div>💪 <b>Силовые</b> (Старт, Сила, Ноги, Корпус) — 2–3 раза в неделю, не подряд: мышцам нужно ~48 часов на восстановление.</div>
      <div>❤️ <b>Кардио</b> — между силовыми днями: тренирует сердце и добавляет расход калорий.</div>
      <div>🧍 <b>Осанка и растяжка</b> — в любой день, даже в день отдыха: это не нагрузка, а восстановление.</div>
      <div>⚖️ В каждой силовой есть «толкающие» (грудь), «тянущие» (спина) движения, ноги и корпус — так тело развивается равномерно, без перекосов осанки.</div>
      <div>📈 Начинай с 1 круга. Когда становится легко — уровень растёт, и план сам добавляет круги.</div></div></div>`;
  } else if (ui.wTab === 'library') {
    const byZone = {};
    Object.entries(EXERCISES).forEach(([id, e]) => (byZone[e.zone] = byZone[e.zone] || []).push(id));
    Object.keys(ZONES).forEach(z => {
      if (!byZone[z]) return;
      html += `<div class="section-title">${ZONES[z]}</div><div class="card">${byZone[z].map(id => {
        const e = EXERCISES[id];
        return `<button class="list-item" data-act="ex" data-id="${id}"><div class="thumb">${figureSVG(id)}</div><div class="grow"><div class="li-title">${esc(e.name)}</div><div class="li-sub">${esc(e.muscles)}</div></div><span class="muted">›</span></button>`;
      }).join('')}</div>`;
    });
  } else {
    const list = state.sessions.slice().sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
    if (!list.length) html += `<div class="card empty">Здесь появятся выполненные тренировки.<br>Начни со стартового комплекса — это 8–10 минут.</div>`;
    else {
      const total = list.reduce((a, s) => a + s.sec, 0), kc = list.reduce((a, s) => a + s.kcal, 0);
      html += `<div class="grid3" style="margin-bottom:12px"><div class="stat-tile"><span class="ico">🏁</span><b>${list.length}</b><span>${plural(list.length, 'тренировка', 'тренировки', 'тренировок')}</span></div>
        <div class="stat-tile"><span class="ico">⏱</span><b>${hm(total / 60)}</b><span>всего</span></div><div class="stat-tile"><span class="ico">🔥</span><b>${fmt(kc)}</b><span>ккал</span></div></div>`;
      html += `<div class="card">${list.slice(0, 60).map(s => {
        const pr = PROGRAMS[s.pid] || { name: s.pid, icon: '🏃', color: '#888' };
        return `<div class="list-item"><div class="prog-icon" style="background:${PROGRAMS[s.pid] ? progColorSoft(s.pid) : 'var(--card2)'}">${pr.icon}</div>
        <div class="grow"><div class="li-title">${esc(pr.name)}</div><div class="li-sub">${relDay(s.date)}${s.time ? ' · ' + s.time : ''} · ${mmss(s.sec)} · ${fmt(s.kcal)} ккал ${s.feel ? { easy: '😌', ok: '🙂', hard: '🥵' }[s.feel] : ''}${s.full === false ? ' · не до конца' : ''}</div></div>
        <button class="icon-btn" data-act="del-session" data-id="${s.id}" aria-label="Удалить">✕</button></div>`;
      }).join('')}</div>`;
    }
  }
  return html;
}
function progCard(id) {
  const p = PROGRAMS[id], r = roundsFor(id), lv = levelInfo().level;
  return `<button class="card prog-card" data-act="prog" data-id="${id}"><div class="prog-icon" style="background:${progColorSoft(id)}">${p.icon}</div>
    <div class="grow"><div class="li-title">${esc(p.name)}</div><div class="li-sub">~${progMinutes(id, r)} мин · ${r} ${plural(r, 'круг', 'круга', 'кругов')} · ${esc(p.freq)}</div>
    ${p.level && lv < p.level ? '<span class="tag" style="background:var(--yellow-soft);color:var(--yellow);margin-top:4px">рекомендуется с уровня 2</span>' : ''}</div><span class="muted">›</span></button>`;
}
function openProgram(id, rounds) {
  const p = PROGRAMS[id]; rounds = rounds || roundsFor(id); ui.lastRounds = rounds;
  const exRow = ([eid, reps, sec]) => {
    const e = EXERCISES[eid];
    const tgt = reps ? `${e.side ? 'по ' : ''}${reps} ${plural(+reps, 'повторение', 'повторения', 'повторений')}${e.side ? ' на сторону' : ''}` : `${sec || e.sec} сек${e.side ? ' на сторону' : ''}`;
    return `<button class="list-item" data-act="ex" data-id="${eid}" data-back="${id}"><div class="thumb">${figureSVG(eid)}</div><div class="grow"><div class="li-title">${esc(e.name)}</div><div class="li-sub">${tgt}</div></div><span class="muted">ⓘ</span></button>`;
  };
  openSheet(`${p.icon} ${p.name}`, `
    <p style="margin-top:0">${esc(p.desc)}</p>
    <div class="chips" style="margin-bottom:12px"><span class="chip">⏱ ~${progMinutes(id, rounds)} мин</span><span class="chip">📅 ${esc(p.freq)}</span><span class="chip">${p.kind === 'strength' ? '💪 Силовая' : p.kind === 'cardio' ? '❤️ Кардио' : '🧘 Мягкая'}</span></div>
    ${p.rounds[2] > 1 ? `<div class="small muted b" style="margin-bottom:6px">Сколько кругов?</div><div class="chips" style="margin-bottom:6px">${[1, 2, 3].map(n => `<button class="chip ${n === rounds ? 'on' : ''}" data-act="prog" data-id="${id}" data-rounds="${n}">${n} ${plural(n, 'круг', 'круга', 'кругов')} · ${progMinutes(id, n)} мин</button>`).join('')}</div>
    <div class="tiny muted" style="margin-bottom:12px">Отдых между упражнениями ${p.restEx} сек, между кругами ${p.restRound} сек.</div>` : ''}
    ${p.warmup.length ? `<div class="section-title" style="margin-top:4px">Разминка</div>${p.warmup.map(exRow).join('')}` : ''}
    <div class="section-title">${rounds > 1 ? `Основная часть × ${rounds}` : 'Основная часть'}</div>${p.main.map(exRow).join('')}
    ${p.cooldown.length ? `<div class="section-title">Заминка</div>${p.cooldown.map(exRow).join('')}` : ''}
    <button class="btn block" style="margin-top:16px" data-act="start" data-id="${id}" data-rounds="${rounds}">▶ Начать тренировку</button>`);
}
function openExercise(id, backTo) {
  const e = EXERCISES[id], scroll = $('#sheetBody').scrollTop, rounds = ui.lastRounds;
  const inProgs = Object.entries(PROGRAMS).filter(([, p]) => [...p.warmup, ...p.main, ...p.cooldown].some(x => x[0] === id)).map(([, p]) => p.short);
  openSheet(e.name, `
    ${backTo ? `<button class="link" data-act="sheet-back" style="margin-bottom:8px">‹ Назад к программе</button>` : ''}
    <div class="ex-big">${figureSVG(id, { anim: true })}</div>
    <div class="chips" style="margin-bottom:10px"><span class="chip">${ZONES[e.zone]}</span><span class="chip">${e.type === 'reps' ? e.reps + ' повт.' : e.sec + ' сек'}${e.side ? ' на сторону' : ''}</span></div>
    <dl class="kv"><dt>Мышцы</dt><dd>${esc(e.muscles)}</dd>${inProgs.length ? `<dt>В программах</dt><dd>${inProgs.join(', ')}</dd>` : ''}</dl>
    <div class="info-block"><b>Зачем это делать</b>${esc(e.why)}</div>
    <div class="info-block"><b>Как выполнять</b><ol class="steps">${e.how.map(s => `<li>${esc(s)}</li>`).join('')}</ol></div>
    <div class="info-block"><b>⚠️ Частые ошибки</b>${esc(e.mistakes)}</div>
    <div class="grid2" style="margin-top:10px"><div class="info-block" style="margin:0"><b>🟢 Проще</b>${esc(e.easier)}</div><div class="info-block" style="margin:0"><b>🔴 Сложнее</b>${esc(e.harder)}</div></div>`);
  if (backTo) ui.sheetBack = () => { openProgram(backTo, rounds); $('#sheetBody').scrollTop = scroll; };
}

/* ===================== Экран: План ===================== */
function viewPlan() {
  const s = state.schedule, mon = addDays(mondayOf(today()), ui.planWeek * 7), t = today();
  let html = `<div class="date-switch"><button class="icon-btn" data-act="pweek" data-n="-1">‹</button><b>${dayLabel(mon)} — ${dayLabel(addDays(mon, 6))}</b><button class="icon-btn" data-act="pweek" data-n="1">›</button></div>`;
  html += `<div class="card" style="padding-top:6px;padding-bottom:6px">${Array.from({ length: 7 }, (_, i) => {
    const k = addDays(mon, i), p = planFor(k), done = doneOn(k), sess = state.sessions.filter(x => x.date === k);
    const pr = p.pid && PROGRAMS[p.pid];
    return `<button class="day-row ${k === t ? 'today' : ''}" data-act="day" data-date="${k}"><div class="dname"><span>${DAYS[i]}</span><b>${parseKey(k).getDate()}</b></div>
      <div class="grow">${pr ? `<span class="pill" style="background:${progColorSoft(p.pid)};color:${pr.color}">${pr.icon} ${pr.short}</span>` : '<span class="pill muted" style="background:var(--card2)">Отдых</span>'}
      <div class="tiny muted" style="margin-top:3px">${pr ? `${p.time ? p.time + ' · ' : ''}~${progMinutes(p.pid, roundsFor(p.pid))} мин` : (s.days.includes(i) ? 'восстановление' : 'нет свободного времени')}${p.overridden ? ' · изменено' : ''}${sess.length ? ' · ' + sess.map(x => PROGRAMS[x.pid] ? PROGRAMS[x.pid].short : '').join(', ') : ''}</div></div>
      <span class="check ${done ? 'on' : ''}">${done ? '✓' : k < t && pr ? '–' : ''}</span></button>`;
  }).join('')}</div>`;

  // Итоги недели
  const keys = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const mins = keys.reduce((a, k) => a + activeMinOn(k), 0);
  const sess = state.sessions.filter(x => keys.includes(x.date));
  const strengthDone = sess.filter(x => PROGRAMS[x.pid] && PROGRAMS[x.pid].kind === 'strength').length;
  const strengthPlan = keys.filter(k => { const p = planFor(k); return p.pid && PROGRAMS[p.pid].kind === 'strength'; }).length;
  const zonesDone = new Set();
  sess.forEach(x => { const p = PROGRAMS[x.pid]; if (p) [...p.warmup, ...p.main, ...p.cooldown].forEach(e => zonesDone.add(EXERCISES[e[0]].zone)); });
  state.activities.filter(a => keys.includes(a.date)).forEach(() => zonesDone.add('cardio'));
  html += `<div class="card"><h3>Баланс недели</h3>
    <div class="macro"><span>Движение</span>${bar(mins / 150)}<span class="tiny num">${r0(mins)}/150 мин</span></div>
    <div class="macro"><span>Силовые</span>${bar(strengthPlan ? strengthDone / strengthPlan : 0, 'var(--orange)')}<span class="tiny num">${strengthDone}/${strengthPlan}</span></div>
    <div class="small muted b" style="margin:12px 0 6px">Что проработано</div>
    <div class="chips">${Object.entries(ZONES).map(([z, n]) => `<span class="chip ${zonesDone.has(z) ? 'on' : ''}">${zonesDone.has(z) ? '✓ ' : ''}${n.split(' (')[0]}</span>`).join('')}</div></div>`;

  // Настройки расписания
  const lv = levelInfo();
  html += `<div class="section-title">Моё свободное время</div><div class="card">
    <div class="small muted b" style="margin-bottom:6px">В какие дни можешь заниматься?</div>
    <div class="daypick">${DAYS.map((d, i) => `<button class="${s.days.includes(i) ? 'on' : ''}" data-act="sday" data-n="${i}">${d}</button>`).join('')}</div>
    ${s.days.length ? `<div class="time-grid">${[...s.days].sort().map(i => `<label>${DAYS[i]}, время<input type="time" value="${s.times[i] || '19:00'}" data-act="stime" data-n="${i}"></label>`).join('')}</div>` : '<div class="tiny muted" style="margin-top:8px">Выбери хотя бы один день — составлю план.</div>'}
    <div class="small muted b" style="margin:14px 0 6px">Сколько минут есть на тренировку?</div>
    <div class="chips">${[10, 15, 20, 30, 45].map(m => `<button class="chip ${s.minutes === m ? 'on' : ''}" data-act="smin" data-n="${m}">${m} мин</button>`).join('')}</div>
    <div class="small muted b" style="margin:14px 0 6px">Уровень нагрузки</div>
    <div class="chips"><button class="chip ${!s.level ? 'on' : ''}" data-act="slevel" data-n="0">Авто (сейчас ${lv.auto})</button>${[1, 2, 3].map(n => `<button class="chip ${s.level === n ? 'on' : ''}" data-act="slevel" data-n="${n}">${n}</button>`).join('')}</div>
    <div class="divider"></div>
    <label class="switch"><span>☀️ Утренняя зарядка каждый день<br><span class="tiny muted">5 минут после подъёма</span></span><input type="checkbox" data-act="stoggle" data-k="morning" ${s.morning ? 'checked' : ''}></label>
    <label class="switch"><span>🌙 Растяжка перед сном<br><span class="tiny muted">помогает быстрее уснуть</span></span><input type="checkbox" data-act="stoggle" data-k="evening" ${s.evening ? 'checked' : ''}></label>
    <label class="switch"><span>🔔 Напоминания<br><span class="tiny muted">в выбранное время тренировки${s.evening ? ' и перед сном' : ''}</span></span><input type="checkbox" data-act="stoggle" data-k="reminders" ${s.reminders ? 'checked' : ''}></label>
  </div>`;
  html += `<div class="card"><h3>Почему план такой</h3><div class="stack small" style="margin-top:8px">
    <div>• Силовые — максимум 3 в неделю и никогда два дня подряд.</div>
    <div>• «Стартовый комплекс» есть в плане всегда — это основа. С уровня 2 к нему добавляются «Ноги» и «Корпус».</div>
    <div>• В остальные свободные дни — ${prof().goal === 'lose' ? 'кардио (цель — похудение) и осанка' : 'осанка и кардио'} по очереди.</div>
    <div>• Если свободны все 7 дней — воскресенье остаётся днём отдыха.</div>
    <div>• Число кругов подстраивается под уровень и под время, которое у тебя есть.</div>
    <div>• Любой день можно изменить — нажми на него.</div></div></div>`;
  return html;
}
function openDay(k) {
  const p = planFor(k), auto = planFor(k).auto;
  const opts = Object.keys(PROGRAMS).filter(id => !['morning', 'evening'].includes(id));
  openSheet(`${DAYS_FULL[wd(k)]}, ${dayLabel(k)}`, `
    <div class="small muted" style="margin-bottom:10px">По плану: <b>${auto ? PROGRAMS[auto].name : 'отдых'}</b>. Выбери, чем заниматься в этот день:</div>
    <div class="option-cards">
      <button class="${!state.overrides[k] ? 'on' : ''}" data-act="set-day" data-date="${k}" data-id=""><b>Как в плане</b><span>${auto ? PROGRAMS[auto].name : 'Отдых'}</span></button>
      ${opts.map(id => `<button class="${state.overrides[k] === id ? 'on' : ''}" data-act="set-day" data-date="${k}" data-id="${id}"><b>${PROGRAMS[id].icon} ${PROGRAMS[id].name}</b><span>~${progMinutes(id, roundsFor(id))} мин</span></button>`).join('')}
      <button class="${state.overrides[k] === 'rest' ? 'on' : ''}" data-act="set-day" data-date="${k}" data-id="rest"><b>🛋️ Отдых</b><span>день восстановления</span></button>
    </div>
    ${p.pid && k === today() && !doneOn(k, p.pid) ? `<button class="btn block" data-act="start" data-id="${p.pid}">▶ Начать сейчас</button>` : ''}`);
}

/* ===================== Экран: Питание ===================== */
const MEALS = { b: ['🍳', 'Завтрак'], l: ['🍲', 'Обед'], d: ['🍽️', 'Ужин'], s: ['🍏', 'Перекусы'] };
function viewFood() {
  const k = ui.foodDate || today(), list = foodOn(k);
  const tgt = targetKcal(), eaten = eatenOn(k), burned = burnedOn(k), bonus = r0(burned * 0.5), left = tgt + bonus - eaten;
  const P = list.reduce((a, f) => a + (f.p || 0), 0), F = list.reduce((a, f) => a + (f.f || 0), 0), C = list.reduce((a, f) => a + (f.c || 0), 0);
  let html = `<div class="date-switch"><button class="icon-btn" data-act="fday" data-n="-1">‹</button><b>${relDay(k)}</b><button class="icon-btn" data-act="fday" data-n="1" ${k >= today() ? 'disabled style="opacity:.3"' : ''}>›</button></div>`;
  html += `<div class="card"><div class="big-remaining"><span class="small muted">${left >= 0 ? 'Можно ещё съесть' : 'Перебор'}</span><b class="num" style="color:${left >= 0 ? 'var(--green)' : 'var(--red)'}">${fmt(Math.abs(left))}</b><span class="small muted">ккал</span></div>
    <div class="divider"></div>
    <div class="energy"><div><b class="num">${fmt(tgt)}</b><span>цель</span></div><div class="op">−</div><div><b class="num">${fmt(eaten)}</b><span>съедено</span></div><div class="op">+</div><div><b class="num">${fmt(bonus)}</b><span>½ активности</span></div></div>
    <div class="divider"></div>
    <div class="macro"><span>Белки</span>${bar(P / proteinTarget(), 'var(--red)')}<span class="tiny num">${r0(P)}/${proteinTarget()} г</span></div>
    <div class="macro"><span>Жиры</span>${bar(F / fatTarget(), 'var(--yellow)')}<span class="tiny num">${r0(F)}/${fatTarget()} г</span></div>
    <div class="macro"><span>Углеводы</span>${bar(C / carbTarget(), 'var(--blue)')}<span class="tiny num">${r0(C)}/${carbTarget()} г</span></div>
    <div class="tiny muted" style="margin-top:8px">Потрачено на тренировки и активность: ${fmt(burned)} ккал. К лимиту добавляется половина — фитнес-расчёты обычно завышают расход.</div></div>`;
  html += `<div class="grid2" style="margin-bottom:12px"><button class="btn ghost" data-act="menu-ideas">💡 Идеи меню</button><button class="btn ghost" data-act="scan" data-meal="${autoMeal()}">▦ Сканер штрихкода</button></div>`;
  const ins = foodInsights(k, { tgt, eaten, burned, left, P });
  if (ins.length) html += `<div class="card"><h3>🧠 Анализ</h3>${ins.map(([e, t]) => `<div class="insight"><span class="e">${e}</span><div>${t}</div></div>`).join('')}</div>`;
  Object.entries(MEALS).forEach(([m, [ic, n]]) => {
    const items = list.filter(f => f.meal === m), sum = items.reduce((a, f) => a + f.kcal, 0);
    html += `<div class="card"><div class="meal-head"><div><h3>${ic} ${n}</h3><span class="tiny muted">${sum ? fmt(sum) + ' ккал' : 'пусто'}</span></div><button class="add-btn" data-act="add-food" data-meal="${m}" aria-label="Добавить">+</button></div>
      ${items.map(f => `<button class="food-line" data-act="edit-food" data-id="${f.id}"><span>${esc(f.name)}${f.g ? ` <span class="muted">· ${fmt(f.g)} г</span>` : ''}</span><b class="num">${fmt(f.kcal)}</b></button>`).join('')}</div>`;
  });
  html += waterCard(k);
  const sess = state.sessions.filter(s => s.date === k), acts = state.activities.filter(a => a.date === k);
  html += `<div class="card"><div class="meal-head"><div><h3>🏃 Активность</h3><span class="tiny muted">${fmt(burned)} ккал</span></div><button class="add-btn" data-act="add-activity" data-date="${k}">+</button></div>
    ${stepsOn(k) ? `<div class="food-line"><span>👣 Шаги <span class="muted">· ${fmt(stepsOn(k))}</span></span><b class="num">${fmt(stepsKcal(stepsOn(k)))}</b></div>` : ''}
    ${sess.map(s => `<div class="food-line"><span>${PROGRAMS[s.pid] ? PROGRAMS[s.pid].icon + ' ' + esc(PROGRAMS[s.pid].name) : 'Тренировка'} <span class="muted">· ${mmss(s.sec)}</span></span><b class="num">${fmt(s.kcal)}</b></div>`).join('')}
    ${acts.map(a => `<button class="food-line" data-act="del-activity" data-id="${a.id}"><span>${esc(a.name)} <span class="muted">· ${a.min} мин</span></span><b class="num">${fmt(a.kcal)} ✕</b></button>`).join('')}
    ${!sess.length && !acts.length && !stepsOn(k) ? '<div class="tiny muted">Тренировки и шаги добавляются сами. Велосипед, уборку, плавание — добавь кнопкой «+».</div>' : ''}</div>`;
  return html;
}
function foodInsights(k, d) {
  const out = [], p = prof();
  if (!d.eaten) { out.push(['📝', 'Добавь, что ты ел(а) сегодня — посчитаю баланс калорий с учётом тренировок и подскажу, как идти к цели.']); }
  else {
    if (d.left < -150) out.push(['⚠️', `Перебор на ${fmt(-d.left)} ккал. Не страшно — важна неделя в целом. Прогулка 30 мин сожжёт ~${fmt(r0(kcalMET(4.3, 30)))} ккал, или сделай завтра порции чуть меньше.`]);
    else if (d.left >= 0 && d.left < 250 && k === today()) out.push(['👍', 'Ты почти у цели. Если голоден(на) — лучший выбор: овощи, кефир, яйцо или творог.']);
    if (d.eaten > d.tgt * 0.5 && d.P < proteinTarget() * 0.6) out.push(['🥚', `Мало белка: ${r0(d.P)} из ${proteinTarget()} г. Белок дольше держит сытость и сохраняет мышцы при похудении — добавь курицу, рыбу, яйца, творог или бобовые.`]);
    if (k < today() && p.goal === 'lose' && d.eaten > 0 && d.eaten < bmr() * 0.8) out.push(['🛑', `Слишком мало (${fmt(d.eaten)} ккал) — меньше базового обмена. Сильный дефицит замедляет обмен веществ и сжигает мышцы. Безопасный минимум — около ${fmt(targetKcal())} ккал.`]);
    const sweet = foodOn(k).filter(f => /сахар|конфет|шоколад|торт|печень|газиров|сок|варенье|мёд|мороже/i.test(f.name)).reduce((a, f) => a + f.kcal, 0);
    if (sweet > 300) out.push(['🍬', `Сладкое сегодня: ${fmt(sweet)} ккал. ВОЗ советует ограничить добавленный сахар ~50 г в день (≈200 ккал).`]);
  }
  const ls = state.sleep.find(s => s.date === k);
  if (ls && sleepDur(ls) < 390) out.push(['😴', `Ночью было ${hm(sleepDur(ls))} сна. После недосыпа повышается гормон голода (грелин) — заранее запланируй белковый перекус, чтобы не сорваться на сладкое.`]);
  // прогноз по неделе
  const days = Array.from({ length: 7 }, (_, i) => addDays(today(), -i - 1)).filter(x => foodOn(x).length);
  if (days.length >= 3) {
    const bal = days.reduce((a, x) => a + eatenOn(x) - baseline() - burnedOn(x), 0) / days.length;
    const kg = bal * 7 / 7700;
    out.push([kg < 0 ? '📉' : '📈', `По последним ${days.length} ${plural(days.length, 'дню', 'дням', 'дням')}: средний баланс ${bal > 0 ? '+' : ''}${fmt(bal)} ккал в день. Прогноз: ${kg > 0 ? '+' : '−'}${fmt(Math.abs(kg), 2)} кг в неделю${p.goal === 'lose' && kg < -1 ? ' — это слишком быстро, лучше 0,5–1 кг.' : '.'}`]);
  }
  return out;
}
function foodIndex() {
  const recent = [], seen = new Set();
  state.food.slice().reverse().forEach(f => { if (f.k100 != null && !seen.has(f.name)) { seen.add(f.name); recent.push([f.name, f.k100, f.p100, f.f100, f.c100, f.pg || 100, f.pn || 'порция', 'recent']); } });
  state.customFoods.forEach(f => { if (!seen.has(f[0])) { seen.add(f[0]); recent.push([...f.slice(0, 7), 'custom']); } });
  return [...recent.slice(0, 15), ...FOODS.filter(f => !seen.has(f[0]))];
}
function openFoodAdd(meal) {
  openSheet(`${MEALS[meal][0]} ${MEALS[meal][1]}`, `
    <input class="search" id="foodSearch" placeholder="Поиск: гречка, плов, яблоко…" autocomplete="off">
    <div class="row" style="margin:10px 0"><button class="btn ghost sm" data-act="food-quick" data-meal="${meal}">✏️ Ввести калории вручную</button><button class="btn ghost sm" data-act="food-custom" data-meal="${meal}">＋ Своё блюдо</button><button class="btn ghost sm" data-act="scan" data-meal="${meal}">▦ Штрихкод</button></div>
    <div id="foodList"></div>`);
  const list = () => {
    const q = ($('#foodSearch').value || '').trim().toLowerCase();
    const items = foodIndex().filter(f => !q || f[0].toLowerCase().includes(q)).slice(0, 60);
    $('#foodList').innerHTML = items.map(f => `<button class="food-pick" data-act="food-pick" data-meal="${meal}" data-food="${esc(JSON.stringify(f.slice(0, 7)))}">
      <span>${f[7] === 'recent' ? '🕘 ' : f[7] === 'custom' ? '⭐ ' : ''}${esc(f[0])}<br><span class="tiny muted">${f[1]} ккал/100 г · Б${f[2]} Ж${f[3]} У${f[4]}</span></span>
      <span class="tiny muted" style="text-align:right">${f[6]}<br>${r0(f[1] * f[5] / 100)} ккал</span></button>`).join('') || '<div class="empty">Не нашлось. Добавь «Своё блюдо» или введи калории вручную.</div>';
  };
  $('#foodSearch').addEventListener('input', list); list();
}
function openFoodAmount(meal, f, edit) {
  const [name, k100, p100, f100, c100, pg, pn] = f;
  let grams = edit ? edit.g : pg;
  openSheet(esc(name), `
    <div class="small muted" style="margin-bottom:8px">${k100} ккал на 100 г · 1 ${esc(pn)} ≈ ${pg} г</div>
    <div class="chips" style="margin-bottom:12px">${[0.5, 1, 1.5, 2, 3].map(n => `<button class="chip" data-portion="${n}">${fmt(n, n % 1 ? 1 : 0)} ${esc(pn)}</button>`).join('')}</div>
    <label class="field"><span>Граммы</span><input type="number" inputmode="decimal" id="fGrams" value="${grams}"></label>
    <div class="card" style="background:var(--card2);box-shadow:none;text-align:center"><b style="font-size:30px" id="fKcal"></b> ккал<div class="tiny muted" id="fMacro"></div></div>
    <label class="field"><span>Приём пищи</span><select id="fMeal">${Object.entries(MEALS).map(([m, [, n]]) => `<option value="${m}" ${m === meal ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <button class="btn block" id="fSave">${edit ? 'Сохранить' : 'Добавить'}</button>
    ${edit ? `<button class="btn danger block" style="margin-top:8px" data-act="del-food" data-id="${edit.id}">Удалить</button>` : ''}
    ${!edit && state.customFoods.some(x => x[0] === name) ? `<button class="btn ghost block" style="margin-top:8px" data-act="del-custom" data-name="${esc(name)}">Убрать из «Моих блюд» ⭐</button>` : ''}`);
  const upd = () => {
    grams = parseFloat(String($('#fGrams').value).replace(',', '.')) || 0;
    $('#fKcal').textContent = fmt(k100 * grams / 100);
    $('#fMacro').textContent = `Б ${fmt(p100 * grams / 100, 1)} · Ж ${fmt(f100 * grams / 100, 1)} · У ${fmt(c100 * grams / 100, 1)} г`;
  };
  $('#fGrams').addEventListener('input', upd);
  $$('[data-portion]').forEach(b => b.addEventListener('click', () => { $('#fGrams').value = r0(pg * +b.dataset.portion); upd(); }));
  upd();
  $('#fSave').addEventListener('click', () => {
    if (!grams) return toast('Укажи количество');
    const rec = { id: edit ? edit.id : uid(), date: edit ? edit.date : (ui.foodDate || today()), meal: $('#fMeal').value, name, g: grams,
      k100, p100, f100, c100, pg, pn, kcal: r0(k100 * grams / 100), p: p100 * grams / 100, f: f100 * grams / 100, c: c100 * grams / 100 };
    if (edit) state.food[state.food.findIndex(x => x.id === edit.id)] = rec; else state.food.push(rec);
    save(); closeSheet(); render(); toast(`${name}: ${fmt(rec.kcal)} ккал`);
  });
}
function openFoodQuick(meal, edit) {
  openSheet('Калории вручную', `
    <label class="field"><span>Что ели</span><input id="qName" value="${esc(edit ? edit.name : '')}" placeholder="Например: обед в кафе"></label>
    <label class="field"><span>Калории</span><input id="qKcal" type="number" inputmode="numeric" value="${edit ? edit.kcal : ''}"></label>
    <div class="field-row"><label class="field"><span>Белки, г (необяз.)</span><input id="qP" type="number" inputmode="decimal" value="${edit && edit.p ? r0(edit.p) : ''}"></label>
    <label class="field"><span>Углеводы, г</span><input id="qC" type="number" inputmode="decimal" value="${edit && edit.c ? r0(edit.c) : ''}"></label></div>
    <label class="field"><span>Жиры, г</span><input id="qF" type="number" inputmode="decimal" value="${edit && edit.f ? r0(edit.f) : ''}"></label>
    <button class="btn block" id="qSave">${edit ? 'Сохранить' : 'Добавить'}</button>
    ${edit ? `<button class="btn danger block" style="margin-top:8px" data-act="del-food" data-id="${edit.id}">Удалить</button>` : ''}`);
  $('#qSave').addEventListener('click', () => {
    const kc = +$('#qKcal').value; if (!kc) return toast('Укажи калории');
    const rec = { id: edit ? edit.id : uid(), date: edit ? edit.date : (ui.foodDate || today()), meal: edit ? edit.meal : meal, name: $('#qName').value.trim() || 'Без названия', kcal: r0(kc), p: +$('#qP').value || 0, f: +$('#qF').value || 0, c: +$('#qC').value || 0 };
    if (edit) state.food[state.food.findIndex(x => x.id === edit.id)] = rec; else state.food.push(rec);
    save(); closeSheet(); render();
  });
}
function openFoodCustom(meal, barcode) {
  let mode = '100';
  openSheet('Своё блюдо', `
    ${barcode ? `<div class="banner info" style="margin-bottom:10px"><div class="e">▦</div><div>Штрихкод <b>${esc(barcode)}</b> не найден в базе. Перепиши этикетку один раз — в следующий раз продукт найдётся по коду сразу.</div></div>` : ''}<div class="small muted" style="margin-bottom:10px">Перепиши цифры с этикетки. Блюдо сохранится в списке со звёздочкой ⭐ — дальше выбирай его, как обычный продукт.</div>
    <label class="field"><span>Название</span><input id="cName" placeholder="Например: наггетсы «Петелинка»"></label>
    <div class="field"><span>На этикетке значения указаны</span><div class="seg" style="margin:0" id="cMode"><button type="button" class="on" data-m="100">на 100 г</button><button type="button" data-m="portion">на порцию / штуку</button></div></div>
    <div class="field-row"><label class="field"><span id="cKl">Ккал на 100 г</span><input id="cK" type="number" inputmode="decimal"></label><label class="field"><span>Белки, г</span><input id="cP" type="number" inputmode="decimal"></label></div>
    <div class="field-row"><label class="field"><span>Жиры, г</span><input id="cF" type="number" inputmode="decimal"></label><label class="field"><span>Углеводы, г</span><input id="cC" type="number" inputmode="decimal"></label></div>
    <div class="field-row"><label class="field"><span id="cGl">Вес 1 порции/штуки, г</span><input id="cG" type="number" inputmode="decimal" value="100"></label><label class="field"><span>Как называть порцию</span><input id="cN" value="шт" placeholder="шт, порция, пачка"></label></div>
    <div class="tiny muted" style="margin:-4px 0 12px">Вес штуки: вес упаковки ÷ количество штук. Например, 300 г ÷ 15 наггетсов = 20 г.</div>
    <button class="btn block" id="cSave">Сохранить и выбрать</button>`);
  $$('#cMode button').forEach(b => b.addEventListener('click', () => {
    mode = b.dataset.m; $$('#cMode button').forEach(x => x.classList.toggle('on', x === b));
    $('#cKl').textContent = mode === '100' ? 'Ккал на 100 г' : 'Ккал в 1 порции';
    $('#cGl').textContent = mode === '100' ? 'Вес 1 порции/штуки, г' : 'Вес 1 порции, г (с этикетки)';
  }));
  $('#cSave').addEventListener('click', () => {
    const n = $('#cName').value.trim(), num = id => parseFloat(String($(id).value).replace(',', '.')) || 0;
    const g = num('#cG') || 100, k = (mode === '100' ? 1 : 100 / g);
    if (!n || !num('#cK')) return toast('Нужны название и калории');
    const r1 = v => Math.round(v * k * 10) / 10;
    const f = [n, r1(num('#cK')), r1(num('#cP')), r1(num('#cF')), r1(num('#cC')), g, $('#cN').value.trim() || 'порция'];
    state.customFoods = state.customFoods.filter(x => x[0] !== n); state.customFoods.push(f);
    if (barcode) state.barcodes[barcode] = f;
    save(); openFoodAmount(meal, f);
  });
}
function openActivity(k) {
  openSheet('Другая активность', `
    <div class="small muted" style="margin-bottom:10px">Спорт и дела, которых нет в приложении. Расход считается по твоему весу.${state.steps.enabled ? ' <b>Шагомер включён — обычную ходьбу добавлять не нужно</b>, иначе она посчитается дважды.' : ''}</div>
    <label class="field"><span>Вид активности</span><select id="aType">${ACTIVITIES.map((a, i) => `<option value="${i}">${a[0]}</option>`).join('')}</select></label>
    <label class="field"><span>Минут</span><input id="aMin" type="number" inputmode="numeric" value="30"></label>
    <div class="card" style="background:var(--card2);box-shadow:none;text-align:center">≈ <b style="font-size:26px" id="aKcal"></b> ккал</div>
    <button class="btn block" id="aSave">Добавить</button>`);
  const upd = () => { const a = ACTIVITIES[+$('#aType').value]; $('#aKcal').textContent = fmt(kcalMET(a[1], +$('#aMin').value || 0)); };
  $('#aType').addEventListener('change', upd); $('#aMin').addEventListener('input', upd); upd();
  $('#aSave').addEventListener('click', () => {
    const a = ACTIVITIES[+$('#aType').value], min = +$('#aMin').value; if (!min) return toast('Укажи минуты');
    state.activities.push({ id: uid(), date: k, name: a[0], min, met: a[1], kcal: r0(kcalMET(a[1], min)) });
    save(); closeSheet(); render(); toast('Активность добавлена');
  });
}

/* ===================== Экран: Сон ===================== */
function viewSleep() {
  const list = sleepSorted(), ls = list[0], goal = prof().sleepGoal * 60;
  let html = '';
  html += `<div class="card"><div class="sleep-hero"><div><div class="small muted">${ls ? relDay(ls.date) + ', ночь' : 'Последний сон'}</div><b>${ls ? hm(sleepDur(ls)) : '—'}</b>
    <div class="small muted">${ls ? `${ls.bed} → ${ls.wake} · ${'★'.repeat(ls.q || 0)}${'☆'.repeat(5 - (ls.q || 0))}` : 'пока нет записей'}</div></div>
    <button class="btn" data-act="add-sleep">＋ Записать</button></div></div>`;
  html += `<div class="banner good"><div class="e">🛏️</div><div>Чтобы спать <b>${prof().sleepGoal} ч</b> и вставать в <b>${prof().wake}</b>, ложись около <b>${recBedtime()}</b> (≈15 минут на засыпание).<br><button class="link" data-act="edit-profile">Изменить подъём и цель сна</button></div></div>`;

  // график 7 дней
  const t = today(), days = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  const W = 320, H = 150, maxH = 11 * 60, bw = 28;
  const y = m => H - 20 - (m / maxH) * (H - 34);
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}">`;
  svg += `<line x1="0" x2="${W}" y1="${y(goal)}" y2="${y(goal)}" stroke="var(--violet)" stroke-dasharray="4 4" stroke-width="1.5"/><text x="${W - 2}" y="${y(goal) - 4}" text-anchor="end">цель ${prof().sleepGoal} ч</text>`;
  days.forEach((k, i) => {
    const s = state.sleep.find(x => x.date === k), x = 12 + i * ((W - 24) / 7) + ((W - 24) / 7 - bw) / 2;
    if (s) { const d = sleepDur(s), col = d >= goal - 30 ? 'var(--violet)' : d >= 360 ? 'var(--yellow)' : 'var(--red)';
      svg += `<rect x="${x}" y="${y(d)}" width="${bw}" height="${H - 20 - y(d)}" rx="7" fill="${col}"/><text x="${x + bw / 2}" y="${y(d) - 4}" text-anchor="middle">${fmt(d / 60, 1)}</text>`; }
    svg += `<text x="${x + bw / 2}" y="${H - 5}" text-anchor="middle">${DAYS[wd(k)]}</text>`;
  });
  svg += '</svg>';
  html += `<div class="card"><h3>Последние 7 дней</h3>${svg}</div>`;

  const recent = list.filter(s => s.date >= addDays(t, -13));
  if (recent.length) {
    const avg = recent.reduce((a, s) => a + sleepDur(s), 0) / recent.length;
    const beds = recent.map(s => bedNorm(s.bed)), mb = beds.reduce((a, b) => a + b, 0) / beds.length;
    const sd = Math.sqrt(beds.reduce((a, b) => a + (b - mb) ** 2, 0) / beds.length);
    const debt = recent.slice(0, 7).reduce((a, s) => a + Math.max(0, goal - sleepDur(s)), 0);
    html += `<div class="grid3" style="margin-bottom:12px"><div class="stat-tile"><span class="ico">⏱</span><b>${hm(avg).replace(' м', 'м')}</b><span>в среднем</span></div>
      <div class="stat-tile"><span class="ico">🌙</span><b>${fromMin(mb)}</b><span>средний отбой</span></div>
      <div class="stat-tile"><span class="ico">📏</span><b>±${r0(sd)} м</b><span>разброс отбоя</span></div></div>`;
    html += `<div class="card"><h3>🧠 Что это значит для тела</h3>${sleepInsights({ avg, mb, sd, debt, recent }).map(([e, x]) => `<div class="insight"><span class="e">${e}</span><div>${x}</div></div>`).join('')}</div>`;
  }
  html += `<div class="card"><h3>Как сон влияет на здоровье</h3><div class="stack small" style="margin-top:8px">
    <div>🍩 <b>Аппетит.</b> При недосыпе растёт гормон голода грелин и падает лептин (сытость). Люди в среднем съедают на 250–400 ккал больше.</div>
    <div>💪 <b>Мышцы.</b> Гормон роста выделяется в глубоком сне — именно ночью мышцы восстанавливаются после тренировок.</div>
    <div>⚖️ <b>Похудение.</b> При одинаковой диете невыспавшиеся теряют больше мышц и меньше жира.</div>
    <div>❤️ <b>Сердце и сахар.</b> Хронический сон меньше 6 ч повышает давление и риск диабета 2 типа.</div>
    <div>🧠 <b>Настроение и мозг.</b> Сон очищает мозг от продуктов обмена, улучшает память и снижает тревожность.</div>
    <div>🛡️ <b>Иммунитет.</b> При сне меньше 6 ч риск простудиться заметно выше.</div></div></div>`;
  if (list.length) html += `<div class="section-title">История</div><div class="card">${list.slice(0, 21).map(s => `<button class="list-item" data-act="edit-sleep" data-id="${s.id}"><div class="grow"><div class="li-title">${relDay(s.date)}</div><div class="li-sub">${s.bed} → ${s.wake} · ${'★'.repeat(s.q || 0)}</div></div><b>${hm(sleepDur(s))}</b></button>`).join('')}</div>`;
  return html;
}
function sleepInsights({ avg, mb, sd, debt, recent }) {
  const out = [], goal = prof().sleepGoal * 60;
  if (avg < 360) out.push(['🚨', `В среднем меньше 6 часов. Это хронический недосып: выше аппетит, хуже восстановление после тренировок, медленнее уходит жир. Попробуй ложиться на 30 минут раньше каждую неделю.`]);
  else if (avg < goal - 30) out.push(['⚠️', `Сна немного не хватает: в среднем ${hm(avg)} при цели ${prof().sleepGoal} ч. Даже +30 минут сна заметно снижают тягу к сладкому.`]);
  else out.push(['✅', `Отлично: в среднем ${hm(avg)}. Это лучший фон для похудения и роста мышц.`]);
  if (debt > 120) out.push(['💳', `Недосып за неделю: ${hm(debt)}. Его не нужно «отсыпать» за один выходной — лучше ложиться раньше на 20–30 минут несколько дней.`]);
  if (mb > 24 * 60 + 30) out.push(['🦉', `Средний отбой — ${fromMin(mb)}. Поздний сон сдвигает биоритмы, а поздние перекусы чаще бывают лишними. Цель — около ${recBedtime()}.`]);
  if (sd > 60) out.push(['🎢', `Время отбоя «гуляет» больше чем на час. Нерегулярный сон работает как постоянный джетлаг: хуже засыпание и обмен веществ. Старайся ложиться в одно время ±30 минут — и в выходные тоже.`]);
  else if (recent.length >= 4) out.push(['🎯', 'Режим стабильный — организм засыпает и просыпается легче.']);
  const lowQ = recent.filter(s => s.q && s.q <= 2).length;
  if (lowQ >= 2) out.push(['☕', 'Несколько ночей с плохим качеством сна. Проверь: кофе после 15:00, экран перед сном, тяжёлый ужин, жарко в комнате (лучше 18–20 °C). Помогает «Растяжка перед сном».']);
  // связь сна и еды по данным пользователя
  const short = [], good = [];
  state.sleep.forEach(s => { if (!foodOn(s.date).length || s.date === today()) return; (sleepDur(s) < 390 ? short : sleepDur(s) >= 420 ? good : []).push(eatenOn(s.date)); });
  if (short.length >= 2 && good.length >= 2) {
    const a = short.reduce((x, y) => x + y, 0) / short.length, b = good.reduce((x, y) => x + y, 0) / good.length;
    if (a - b > 80) out.push(['🔎', `По твоим данным: после короткой ночи ты съедаешь в среднем на <b>${fmt(a - b)} ккал больше</b>, чем после нормального сна. Сон — часть похудения.`]);
    else out.push(['🔎', 'По твоим данным аппетит после короткого сна почти не меняется — хороший самоконтроль!']);
  }
  const hardAfterShort = state.sessions.filter(x => { const s = state.sleep.find(y => y.date === x.date); return s && sleepDur(s) < 390 && x.feel === 'hard'; }).length;
  if (hardAfterShort >= 2) out.push(['🏋️', 'Тренировки после недосыпа ты чаще отмечаешь как «тяжело». В такие дни лучше выбирать «Осанку» или растяжку.']);
  return out;
}
function openSleep(edit) {
  const t = today(), s = edit || { date: t, bed: recBedtime(), wake: prof().wake, q: 3 };
  let q = s.q || 3;
  openSheet(edit ? 'Сон' : 'Записать сон', `
    <label class="field"><span>Дата пробуждения</span><input type="date" id="sDate" value="${s.date}" max="${t}"></label>
    <div class="field-row"><label class="field"><span>Лёг(ла) спать</span><input type="time" id="sBed" value="${s.bed}"></label><label class="field"><span>Проснулся(ась)</span><input type="time" id="sWake" value="${s.wake}"></label></div>
    <div class="card" style="background:var(--card2);box-shadow:none;text-align:center">Сон: <b id="sDur" style="font-size:22px"></b></div>
    <div class="field"><span>Как выспался(ась)?</span><div class="stars" id="sStars">${[1, 2, 3, 4, 5].map(n => `<button data-q="${n}" class="${n <= q ? 'on' : ''}">⭐</button>`).join('')}</div></div>
    <button class="btn block" id="sSave">Сохранить</button>
    ${edit ? `<button class="btn danger block" style="margin-top:8px" data-act="del-sleep" data-id="${edit.id}">Удалить</button>` : ''}`);
  const upd = () => { $('#sDur').textContent = hm(sleepDur({ bed: $('#sBed').value, wake: $('#sWake').value })); };
  $('#sBed').addEventListener('input', upd); $('#sWake').addEventListener('input', upd); upd();
  $$('#sStars button').forEach(b => b.addEventListener('click', () => { q = +b.dataset.q; $$('#sStars button').forEach(x => x.classList.toggle('on', +x.dataset.q <= q)); }));
  $('#sSave').addEventListener('click', () => {
    const rec = { id: edit ? edit.id : uid(), date: $('#sDate').value || t, bed: $('#sBed').value, wake: $('#sWake').value, q };
    state.sleep = state.sleep.filter(x => x.id !== rec.id && x.date !== rec.date); state.sleep.push(rec);
    save(); closeSheet(); render(); toast(`Сон: ${hm(sleepDur(rec))}`);
  });
}

/* ===================== Экран: Профиль ===================== */
function viewProfile() {
  const p = prof(), w = curWeight(), b = bmi(), [cat, col] = bmiCat(b);
  const ws = state.weights.slice().sort((a, c) => a.date < c.date ? -1 : 1);
  const start = ws.length ? ws[0].kg : w, diff = w - start;
  let html = `<div class="card"><div class="row between"><div><h3>${esc(p.name || 'Профиль')}</h3><div class="small muted">${p.sex === 'm' ? 'Мужчина' : 'Женщина'}, ${p.age} ${plural(p.age, 'год', 'года', 'лет')}, ${p.height} см</div>
    <div class="small muted">Цель: ${{ lose: 'похудеть', keep: 'поддерживать форму', tone: 'укрепить тело' }[p.goal]}</div></div><button class="btn ghost sm" data-act="edit-profile">Изменить</button></div></div>`;
  html += `<div class="card"><div class="card-head"><h3>⚖️ Вес</h3><button class="btn sm" data-act="add-weight">＋ Записать</button></div>
    <div class="grid3"><div><div class="tiny muted">Сейчас</div><b style="font-size:22px">${fmt(w, 1)}</b> кг</div><div><div class="tiny muted">Цель</div><b style="font-size:22px">${fmt(p.goalWeight || w, 1)}</b> кг</div>
    <div><div class="tiny muted">С начала</div><b style="font-size:22px;color:${diff <= 0 ? 'var(--green)' : 'var(--orange)'}">${diff > 0 ? '+' : diff < 0 ? '−' : ''}${fmt(Math.abs(diff), 1)}</b> кг</div></div>
    ${weightChart(ws)}
    <div class="row between" style="margin-top:6px"><span class="small">ИМТ <b>${fmt(b, 1)}</b></span><span class="tag" style="background:color-mix(in srgb, ${col} 18%, transparent);color:${col}">${cat}</span></div>
    <div class="tiny muted" style="margin-top:6px">Взвешивайся утром натощак 1–2 раза в неделю. Вес «скачет» на 1–2 кг из-за воды — важен тренд.</div></div>`;
  html += measuresCard();
  html += remindersCard();
  html += `<div class="card"><h3>🧮 Мои расчёты</h3><dl class="kv" style="margin-top:8px">
    <dt>Базовый обмен</dt><dd>${fmt(bmr())} ккал — энергия на жизнь в покое</dd>
    <dt>Расход без тренировок</dt><dd>${fmt(baseline())} ккал</dd>
    <dt>Цель по калориям</dt><dd>${fmt(targetKcal())} ккал/день${p.goal === 'lose' ? ` (дефицит ${fmt(baseline() - targetKcal())})` : ''}</dd>
    <dt>Белок</dt><dd>${proteinTarget()} г/день</dd><dt>Вода</dt><dd>${fmt(waterTarget() / 1000, 1)} л/день</dd>
    ${p.goal === 'lose' && p.goalWeight && p.goalWeight < w ? `<dt>До цели</dt><dd>${fmt(w - p.goalWeight, 1)} кг ≈ ${r0((w - p.goalWeight) * 7700 / Math.max(200, baseline() - targetKcal()) / 7)} нед.</dd>` : ''}
    </dl><div class="tiny muted" style="margin-top:8px">Формула Миффлина — Сан Жеора. Дефицит не больше 20% и не ниже базового обмена — так худеют жир, а не мышцы.</div></div>`;
  html += `<div class="card"><h3>💾 Данные</h3><div class="small muted" style="margin:4px 0 10px">Всё хранится только на этом телефоне. Сохраняй копию, чтобы не потерять при смене телефона.</div>
    <div class="grid2"><button class="btn ghost" data-act="export">⬆️ Сохранить копию</button><button class="btn ghost" data-act="import">⬇️ Загрузить</button></div>
    <button class="btn danger block" style="margin-top:8px" data-act="reset">Удалить все данные</button></div>`;
  html += `<p class="disclaimer">Приложение не заменяет врача. При болезнях сердца, суставов, давлении, беременности — посоветуйся с врачом перед началом тренировок и диеты. Если во время упражнения боль — остановись.</p>`;
  return html;
}
function weightChart(ws) {
  if (ws.length < 2) return '<div class="empty small">Записывай вес — здесь появится график.</div>';
  const pts = ws.slice(-30), W = 320, H = 150, vals = pts.map(x => x.kg), goal = prof().goalWeight;
  let lo = Math.min(...vals, goal || Infinity) - 1, hi = Math.max(...vals) + 1;
  const x = i => 10 + i * (W - 20) / (pts.length - 1), y = v => 10 + (hi - v) / (hi - lo) * (H - 30);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.kg).toFixed(1)}`).join(' ');
  return `<svg class="weight-chart" viewBox="0 0 ${W} ${H}">
    ${goal ? `<line x1="0" x2="${W}" y1="${y(goal)}" y2="${y(goal)}" stroke="var(--green)" stroke-dasharray="4 4"/><text x="${W - 2}" y="${y(goal) - 4}" text-anchor="end">цель ${fmt(goal, 1)}</text>` : ''}
    <path d="${d}" fill="none" stroke="var(--orange)" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.kg)}" r="3" fill="var(--orange)"/>`).join('')}
    <text x="10" y="${H - 4}">${dayLabel(pts[0].date)}</text><text x="${W - 10}" y="${H - 4}" text-anchor="end">${dayLabel(pts[pts.length - 1].date)}</text></svg>`;
}
function openWeight() {
  const last = state.weights.slice().sort((a, b) => a.date < b.date ? 1 : -1)[0];
  openSheet('Записать вес', `
    <label class="field"><span>Дата</span><input type="date" id="wDate" value="${today()}" max="${today()}"></label>
    <label class="field"><span>Вес, кг</span><input id="wKg" type="number" inputmode="decimal" step="0.1" value="${curWeight()}"></label>
    <div class="tiny muted" style="margin-bottom:12px">Талию, бёдра и другие обхваты записывай в «Замерах тела» — ниже в профиле.</div>
    <button class="btn block" id="wSave">Сохранить</button>`);
  $('#wSave').addEventListener('click', () => {
    const kg = parseFloat(String($('#wKg').value).replace(',', '.')); if (!(kg > 25 && kg < 350)) return toast('Проверь вес');
    const date = $('#wDate').value || today();
    state.weights = state.weights.filter(x => x.date !== date); state.weights.push({ date, kg });
    save(); closeSheet(); render(); toast('Вес записан');
  });
}

/* ===================== Профиль / онбординг ===================== */
function profileForm(p) {
  return `
    <label class="field"><span>Как тебя зовут?</span><input id="pName" value="${esc(p.name || '')}" placeholder="Имя"></label>
    <div class="field"><span>Пол (нужен для расчёта обмена веществ)</span><div class="seg" style="margin:0"><button type="button" class="${p.sex !== 'm' ? 'on' : ''}" data-sex="f">Женщина</button><button type="button" class="${p.sex === 'm' ? 'on' : ''}" data-sex="m">Мужчина</button></div></div>
    <div class="field-row"><label class="field"><span>Возраст</span><input id="pAge" type="number" inputmode="numeric" value="${p.age || ''}"></label><label class="field"><span>Рост, см</span><input id="pHeight" type="number" inputmode="numeric" value="${p.height || ''}"></label></div>
    <div class="field-row"><label class="field"><span>Вес, кг</span><input id="pWeight" type="number" inputmode="decimal" step="0.1" value="${p.weight || ''}"></label><label class="field"><span>Желаемый вес, кг</span><input id="pGoalW" type="number" inputmode="decimal" step="0.1" value="${p.goalWeight || ''}"></label></div>
    <div class="field"><span>Цель</span><div class="option-cards" id="pGoal">
      ${[['lose', '🔥 Похудеть', 'дефицит калорий + тренировки'], ['tone', '💪 Укрепить тело', 'сила, осанка, выносливость'], ['keep', '⚖️ Поддерживать форму', 'здоровье и энергия']].map(([v, n, d]) => `<button type="button" data-v="${v}" class="${p.goal === v ? 'on' : ''}"><b>${n}</b><span>${d}</span></button>`).join('')}</div></div>
    <div class="field"><span>Обычный день (без тренировок)</span><div class="option-cards" id="pNeat">
      ${[[1.2, '🪑 Сидячий', 'офис, учёба, мало хожу'], [1.3, '🚶 Немного хожу', 'дела по дому, 5–8 тыс. шагов'], [1.45, '🏃 Весь день на ногах', 'работа в движении']].map(([v, n, d]) => `<button type="button" data-v="${v}" class="${+p.neat === v ? 'on' : ''}"><b>${n}</b><span>${d}</span></button>`).join('')}</div></div>
    <div class="field-row"><label class="field"><span>Обычно встаю в</span><input id="pWake" type="time" value="${p.wake || '07:00'}"></label><label class="field"><span>Цель сна, ч</span><select id="pSleep">${[7, 7.5, 8, 8.5, 9].map(h => `<option ${+p.sleepGoal === h ? 'selected' : ''}>${h}</option>`).join('')}</select></label></div>`;
}
function bindProfileForm(root, p) {
  $$('[data-sex]', root).forEach(b => b.addEventListener('click', () => { p.sex = b.dataset.sex; $$('[data-sex]', root).forEach(x => x.classList.toggle('on', x === b)); }));
  [['#pGoal', 'goal'], ['#pNeat', 'neat']].forEach(([sel, key]) => $$(sel + ' button', root).forEach(b => b.addEventListener('click', () => {
    p[key] = key === 'neat' ? +b.dataset.v : b.dataset.v; $$(sel + ' button', root).forEach(x => x.classList.toggle('on', x === b));
  })));
}
function readProfileForm(root, p) {
  const num = id => parseFloat(String($(id, root).value).replace(',', '.'));
  const out = { ...p, name: $('#pName', root).value.trim(), age: num('#pAge'), height: num('#pHeight'), weight: num('#pWeight'), goalWeight: num('#pGoalW') || num('#pWeight'), wake: $('#pWake', root).value || '07:00', sleepGoal: +$('#pSleep', root).value };
  if (!(out.age >= 12 && out.age <= 100)) return toast('Проверь возраст'), null;
  if (!(out.height >= 120 && out.height <= 230)) return toast('Проверь рост'), null;
  if (!(out.weight >= 30 && out.weight <= 300)) return toast('Проверь вес'), null;
  return out;
}
function openProfileEdit() {
  const p = { ...prof() };
  openSheet('Профиль', profileForm(p) + '<button class="btn block" id="pSave">Сохранить</button>');
  const body = $('#sheetBody'); bindProfileForm(body, p);
  $('#pSave').addEventListener('click', () => {
    const out = readProfileForm(body, p); if (!out) return;
    if (out.weight !== curWeight()) { state.weights = state.weights.filter(x => x.date !== today()); state.weights.push({ date: today(), kg: out.weight }); }
    state.profile = out; save(); closeSheet(); render(); syncReminders(); toast('Сохранено');
  });
}
function showOnboarding(step = 1, draft = { sex: 'f', goal: 'lose', neat: 1.2, wake: '07:00', sleepGoal: 8 }) {
  const ob = $('#onboard'); ob.hidden = false;
  const steps = `<div class="ob-steps">${[1, 2].map(i => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div>`;
  if (step === 1) {
    ob.innerHTML = `<div class="ob-inner">${steps}<div style="font-size:44px">🌿</div><h2>Здоровое тело</h2>
      <p class="muted" style="margin-top:0">Тренировки стоя для маленькой комнаты, питание, сон и вес — в одном месте. Расскажи о себе, чтобы я посчитал калории и составил план.</p>
      ${profileForm(draft)}<button class="btn block" id="obNext">Дальше</button><p class="disclaimer">Данные хранятся только на этом телефоне.</p></div>`;
    bindProfileForm(ob, draft);
    $('#obNext').addEventListener('click', () => { const out = readProfileForm(ob, draft); if (out) showOnboarding(2, out); });
  } else {
    const s = state.schedule;
    ob.innerHTML = `<div class="ob-inner">${steps}<h2>Когда удобно заниматься?</h2>
      <p class="muted" style="margin-top:0">Отметь дни, когда есть 10–20 свободных минут. Я распределю нагрузку так, чтобы силовые не шли подряд, а мышцы успевали восстановиться.</p>
      <div class="daypick" id="obDays">${DAYS.map((d, i) => `<button class="${s.days.includes(i) ? 'on' : ''}" data-n="${i}">${d}</button>`).join('')}</div>
      <label class="field" style="margin-top:14px"><span>Обычное время тренировки</span><input type="time" id="obTime" value="19:00"></label>
      <div class="field"><span>Сколько минут есть?</span><div class="chips" id="obMin">${[10, 15, 20, 30].map(m => `<button class="chip ${s.minutes === m ? 'on' : ''}" data-n="${m}">${m} мин</button>`).join('')}</div></div>
      <label class="switch"><span>🔔 Напоминать о тренировках</span><input type="checkbox" id="obRem" checked></label>
      <label class="switch"><span>🌙 Растяжка перед сном</span><input type="checkbox" id="obEve" checked></label>
      <button class="btn block" id="obDone" style="margin-top:12px">Готово — составить план</button>
      <button class="btn ghost block" id="obBack" style="margin-top:8px">Назад</button></div>`;
    $$('#obDays button').forEach(b => b.addEventListener('click', () => b.classList.toggle('on')));
    $$('#obMin button').forEach(b => b.addEventListener('click', () => { $$('#obMin button').forEach(x => x.classList.toggle('on', x === b)); }));
    $('#obBack').addEventListener('click', () => showOnboarding(1, draft));
    $('#obDone').addEventListener('click', () => {
      const days = $$('#obDays button.on').map(b => +b.dataset.n), time = $('#obTime').value || '19:00';
      state.profile = draft;
      state.weights = [{ date: today(), kg: draft.weight }];
      state.schedule = { ...s, days, times: Object.fromEntries(days.map(d => [d, time])), minutes: +($('#obMin .on') || { dataset: { n: 15 } }).dataset.n,
        reminders: $('#obRem').checked, evening: $('#obEve').checked };
      save(); ob.hidden = true; ob.innerHTML = ''; ui.tab = 'today'; render(); syncReminders();
      toast('План готов! Начни со стартового комплекса 💪');
    });
  }
  ob.scrollTop = 0;
}

/* ===================== Плеер тренировки ===================== */
let PL = null, audioCtx = null, wakeLock = null;
function beep(freq = 880, dur = 0.12, vol = 0.25) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = freq; o.type = 'sine'; g.gain.value = vol;
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) {}
}
function buzz(ms = 120) { const H = plugin('Haptics'); if (H) H.vibrate({ duration: ms }).catch(() => {}); else if (navigator.vibrate) navigator.vibrate(ms); }
async function keepAwake(on) {
  try { if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; } } catch (e) {}
}
function startWorkout(pid, rounds) {
  rounds = rounds || roundsFor(pid);
  closeSheet();
  PL = { pid, rounds, steps: [{ rest: true, sec: 5, phase: 'Приготовься', ready: true }, ...buildSteps(pid, rounds)], i: 0, el: 0, total: 0, kcal: 0, paused: false, last: performance.now(), lastBeep: -1, started: new Date() };
  beep(660, 0.01, 0.01); keepAwake(true);
  $('#player').hidden = false; renderPlayer();
  PL.timer = setInterval(tickPlayer, 200);
}
function tickPlayer() {
  if (!PL || PL.finished) return;
  const now = performance.now(), dt = Math.min(5, (now - PL.last) / 1000); PL.last = now;
  if (PL.paused) return;
  const st = PL.steps[PL.i];
  PL.el += dt; PL.total += dt;
  const met = st.rest ? 1.3 : EXERCISES[st.id].met;
  PL.kcal += kcalMET(met, dt / 60);
  if (st.sec) {
    const left = st.sec - PL.el, sec = Math.ceil(left);
    if (!st.rest && !st.side && st.sec >= 40 && PL.el >= st.sec / 2 && !PL.half) { PL.half = true; say('Половина.'); }
    if (st.side && !st.rest && PL.el >= st.sec / 2 && !PL.switched) { PL.switched = true; beep(520, 0.25); buzz(250); say('Смени сторону.'); const h = $('#plHint'); if (h) h.textContent = '↔ Смени сторону!'; }
    if (sec <= 3 && sec >= 1 && sec !== PL.lastBeep) { PL.lastBeep = sec; beep(sec === 1 ? 990 : 740, 0.1); }
    if (left <= 0) { beep(1200, 0.3); buzz(200); nextStep(); return; }
  }
  updatePlayerTime();
}
function updatePlayerTime() {
  const st = PL.steps[PL.i], t = $('#plTime');
  if (t) t.textContent = st.sec ? mmss(st.sec - PL.el) : mmss(PL.el);
  const tot = $('#plTotal'); if (tot) tot.textContent = `⏱ ${mmss(PL.total)} · 🔥 ${fmt(PL.kcal)} ккал`;
}
function nextStep(dir = 1) {
  PL.i = clamp(PL.i + dir, 0, PL.steps.length);
  PL.el = 0; PL.lastBeep = -1; PL.switched = false; PL.half = false;
  if (PL.i >= PL.steps.length) return finishWorkout(true);
  renderPlayer();
}
function stepTarget(st) {
  const e = EXERCISES[st.id];
  if (st.reps) return `${st.side ? 'по ' : ''}${st.reps} ${plural(+st.reps, 'повторение', 'повторения', 'повторений')}${st.side ? ' на каждую сторону' : ''}`;
  return st.side ? `${st.sec / 2} сек на каждую сторону` : `${st.sec} секунд`;
}
function renderPlayer() {
  const st = PL.steps[PL.i], pr = PROGRAMS[PL.pid];
  const nextEx = PL.steps.slice(PL.i + 1).find(s => !s.rest);
  const work = PL.steps.filter(s => !s.rest).length, doneWork = PL.steps.slice(0, PL.i).filter(s => !s.rest).length;
  let mid;
  if (st.rest) {
    mid = `<div class="pl-phase">${esc(st.phase)}</div>
      <div class="pl-fig">${nextEx ? figureSVG(nextEx.id, { anim: true, color: 'var(--blue)' }) : ''}</div>
      <div class="pl-name">${st.ready ? 'Приготовься!' : 'Отдых'}</div>
      <div class="pl-target">${nextEx ? `Далее: <b>${esc(EXERCISES[nextEx.id].name)}</b> — ${stepTarget(nextEx)}` : ''}</div>
      <div class="pl-time rest num" id="plTime">${mmss(st.sec)}</div>
      <div class="pl-controls"><button class="round" data-act="pl-prev" aria-label="Назад">⏮</button><button class="btn ghost" data-act="pl-next">Пропустить ›</button><button class="round" data-act="pl-add" aria-label="Добавить 10 секунд">+10</button></div>`;
  } else {
    const e = EXERCISES[st.id];
    mid = `<div class="pl-phase">${esc(st.phase)}</div>
      <div class="pl-fig">${figureSVG(st.id, { anim: true, color: pr.color })}</div>
      <div class="pl-name">${esc(e.name)}</div>
      <div class="pl-target">${stepTarget(st)}</div>
      <div class="pl-time num" id="plTime">${st.sec ? mmss(st.sec) : '0:00'}</div>
      <div class="pl-hint" id="plHint">${st.reps ? 'Выполни в своём темпе и нажми «Готово»' : st.side ? 'На половине времени — сигнал смены стороны' : ''}</div>
      <div class="pl-controls"><button class="round" data-act="pl-prev" aria-label="Назад">⏮</button>
      ${st.reps ? '<button class="btn" data-act="pl-next">✓ Готово</button>' : `<button class="btn ${PL.paused ? '' : 'ghost'}" data-act="pl-pause">${PL.paused ? '▶ Продолжить' : '⏸ Пауза'}</button>`}
      <button class="round" data-act="pl-info" aria-label="Техника">ⓘ</button></div>`;
  }
  $('#player').innerHTML = `<div class="pl-top"><div class="row" style="gap:0"><button class="icon-btn" data-act="pl-exit" aria-label="Завершить">✕</button><button class="icon-btn" data-act="pl-voice" aria-label="Голос">${state.prefs.voice ? '🔊' : '🔇'}</button></div><div class="pl-total num" id="plTotal"></div>
    <div class="row" style="gap:0;width:76px;justify-content:flex-end"><button class="icon-btn" data-act="pl-pause" aria-label="Пауза">${PL.paused ? '▶' : '⏸'}</button></div></div>
    <div class="pl-progress"><i style="width:${doneWork / work * 100}%"></i></div>
    <div class="tiny muted" style="text-align:center">${pr.icon} ${esc(pr.name)} · упражнение ${Math.min(doneWork + 1, work)} из ${work}</div>
    ${mid}${PL.paused ? '<div class="pl-next b">Пауза</div>' : '<div class="pl-next"></div>'}`;
  $$('#player svg.fig').forEach(s => { if (PL.paused) s.dataset.paused = '1'; });
  updatePlayerTime();
  if (PL.spoken !== PL.i) { PL.spoken = PL.i; announceStep(); }
}
function announceStep() {
  const st = PL.steps[PL.i], nextEx = PL.steps.slice(PL.i + 1).find(s => !s.rest);
  if (st.ready) say(`Приготовься. ${nextEx ? 'Первое упражнение: ' + EXERCISES[nextEx.id].name + '.' : ''}`);
  else if (st.rest) say(`${st.phase === 'Отдых между кругами' ? 'Круг закончен. Отдых' : 'Отдых'} ${st.sec} ${plural(st.sec, 'секунда', 'секунды', 'секунд')}.${nextEx ? ' Далее: ' + EXERCISES[nextEx.id].name + '.' : ''}`);
  else say(`${EXERCISES[st.id].name}. ${stepTarget(st).replace('сек ', 'секунд ')}.`);
}
function finishWorkout(complete) {
  clearInterval(PL.timer); PL.finished = true; keepAwake(false);
  const pr = PROGRAMS[PL.pid];
  if (!complete && PL.total < 60) { closePlayer(); return; }
  if (complete) { beep(880, 0.15); setTimeout(() => beep(1175, 0.3), 180); buzz(400); say('Тренировка завершена. Отличная работа!'); }
  PL.feel = 'ok';
  $('#player').innerHTML = `<div style="flex:1;display:flex;flex-direction:column;justify-content:center;max-width:480px;margin:0 auto;width:100%">
    <div style="text-align:center;font-size:56px">${complete ? '🎉' : '👏'}</div>
    <h2 style="text-align:center;font-size:26px">${complete ? 'Тренировка завершена!' : 'Хорошая работа!'}</h2>
    <p class="muted" style="text-align:center;margin-top:4px">${esc(pr.name)}${complete ? '' : ' — частично'}</p>
    <div class="grid3" style="margin:12px 0"><div class="stat-tile"><span class="ico">⏱</span><b>${mmss(PL.total)}</b><span>время</span></div>
      <div class="stat-tile"><span class="ico">🔥</span><b>${fmt(PL.kcal)}</b><span>ккал</span></div><div class="stat-tile"><span class="ico">🔁</span><b>${PL.rounds}</b><span>${plural(PL.rounds, 'круг', 'круга', 'кругов')}</span></div></div>
    <div class="b" style="text-align:center">Как ощущения?</div>
    <div class="feel">${[['easy', '😌', 'Легко'], ['ok', '🙂', 'Нормально'], ['hard', '🥵', 'Тяжело']].map(([v, e, n]) => `<button class="${v === 'ok' ? 'on' : ''}" data-feel="${v}"><span>${e}</span>${n}</button>`).join('')}</div>
    <div class="tiny muted" style="text-align:center;margin-bottom:12px">От оценки зависит, как быстро вырастет нагрузка.</div>
    <button class="btn block" data-act="pl-save" data-full="${complete ? 1 : 0}">Сохранить</button></div>`;
  $$('[data-feel]').forEach(b => b.addEventListener('click', () => { PL.feel = b.dataset.feel; $$('[data-feel]').forEach(x => x.classList.toggle('on', x === b)); }));
}
function saveWorkout(full) {
  const before = levelInfo().auto;
  const d = PL.started;
  state.sessions.push({ id: uid(), date: dkey(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, pid: PL.pid, rounds: PL.rounds, sec: r0(PL.total), kcal: r0(PL.kcal), feel: PL.feel, full });
  save(); closePlayer(); render();
  const after = levelInfo().auto;
  toast(after > before ? `🏆 Новый уровень: ${after}! Добавлю круги в план.` : 'Тренировка сохранена 💪');
}
function closePlayer() { stopVoice(); if (PL) clearInterval(PL.timer); PL = null; keepAwake(false); $('#player').hidden = true; $('#player').innerHTML = ''; }

/* ===================== Шторка ===================== */
function openSheet(title, html) {
  ui.sheetBack = null; stopScanner();
  $('#sheetTitle').innerHTML = title; $('#sheetBody').innerHTML = html; $('#sheetBody').scrollTop = 0;
  $('#sheet').classList.add('on'); $('#backdrop').classList.add('on');
}
function closeSheet() { stopScanner(); $('#sheet').classList.remove('on'); $('#backdrop').classList.remove('on'); setTimeout(() => { if (!$('#sheet').classList.contains('on')) $('#sheetBody').innerHTML = ''; }, 300); }
function backSheet() { const f = ui.sheetBack; if (f) f(); else closeSheet(); }
const sheetOpen = () => $('#sheet').classList.contains('on');

/* ===================== Напоминания ===================== */
let remTimer;
function syncReminders() { clearTimeout(remTimer); remTimer = setTimeout(doSyncReminders, 600); }
async function doSyncReminders() {
  const LN = plugin('LocalNotifications'); if (!LN || !state.profile) return;
  try {
    const pend = await LN.getPending();
    if (pend.notifications && pend.notifications.length) await LN.cancel({ notifications: pend.notifications.map(n => ({ id: n.id })) });
    const s = state.schedule, pr = state.prefs;
    if (!s.reminders && !s.evening && !s.morning && !pr.remWater && !pr.remWeigh && !pr.remSleepLog) return;
    let perm = await LN.checkPermissions();
    if (perm.display !== 'granted') perm = await LN.requestPermissions();
    if (perm.display !== 'granted') { toast('Разреши уведомления в настройках телефона'); return; }
    const list = [];
    if (s.reminders) s.days.forEach(d => {
      const [h, m] = (s.times[d] || '19:00').split(':').map(Number);
      list.push({ id: 100 + d, title: 'Время тренировки 💪', body: `По плану ~${s.minutes} мин. Всё стоя — нужен только кусок стены.`, schedule: { on: { weekday: ((d + 1) % 7) + 1, hour: h, minute: m }, allowWhileIdle: true } });
    });
    if (s.evening && s.reminders) { const t = toMin(recBedtime()) - 40; list.push({ id: 200, title: 'Скоро сон 🌙', body: `Отложи телефон, сделай растяжку 5 минут и ложись около ${recBedtime()}.`, schedule: { on: { hour: Math.floor(((t + 1440) % 1440) / 60), minute: ((t % 60) + 60) % 60 }, allowWhileIdle: true } }); }
    if (s.morning) { const t = toMin(prof().wake) + 15; list.push({ id: 201, title: 'Доброе утро ☀️', body: 'Стакан воды и 5 минут зарядки — и день начнётся бодрее.', schedule: { on: { hour: Math.floor((t % 1440) / 60), minute: t % 60 }, allowWhileIdle: true } }); }
    const at = m => ({ hour: Math.floor((((m % 1440) + 1440) % 1440) / 60), minute: ((m % 60) + 60) % 60 });
    const wake = toMin(prof().wake), bed = toMin(recBedtime()) + (toMin(recBedtime()) < wake ? 1440 : 0);
    if (pr.remWater) for (let t = wake + 120, i = 0; t <= bed - 90 && i < 8; t += 150, i++)
      list.push({ id: 300 + i, title: 'Время попить воды 💧', body: 'Стакан воды сейчас — и отметь его в приложении.', schedule: { on: at(t), allowWhileIdle: true } });
    if (pr.remWeigh) list.push({ id: 320, title: 'Пора взвеситься ⚖️', body: 'Утром натощак, после туалета. Запиши вес — график покажет тренд.', schedule: { on: { weekday: 2, ...at(wake + 10) }, allowWhileIdle: true } });
    if (pr.remSleepLog) list.push({ id: 321, title: 'Как спалось? 🌙', body: 'Запиши, во сколько лёг(ла) и встал(а) — это 10 секунд.', schedule: { on: at(wake + 40), allowWhileIdle: true } });
    if (list.length) await LN.schedule({ notifications: list });
  } catch (e) { console.warn('reminders', e); }
}

/* ===================== Резервная копия ===================== */
async function exportData() {
  const name = `zdorovoe-telo-${today()}.json`, text = JSON.stringify(state);
  const FS = plugin('Filesystem'), SH = plugin('Share');
  if (FS && SH) {
    try { const r = await FS.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' }); await SH.share({ title: name, url: r.uri, dialogTitle: 'Сохранить или отправить копию' }); return; }
    catch (e) { try { await FS.writeFile({ path: name, data: text, directory: 'DOCUMENTS', encoding: 'utf8' }); toast('Сохранено в «Документы»'); return; } catch (e2) {} }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click();
}
$('#fileInput').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || !('sessions' in data)) throw new Error('bad');
    if (!confirm('Заменить текущие данные данными из файла?')) return;
    state = Object.assign(DEFAULT(), data); save(); render(); syncReminders(); toast('Данные загружены');
  } catch (err) { toast('Это не файл копии «Здоровое тело»'); }
});

/* ===================== Отрисовка ===================== */
const TITLES = { today: 'Сегодня', workouts: 'Тренировки', plan: 'План', food: 'Питание', sleep: 'Сон', profile: 'Профиль' };
function render() {
  if (!state.profile) { showOnboarding(); return; }
  const d = new Date(), h = d.getHours(), name = prof().name;
  const greet = h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
  $('#viewTitle').textContent = ui.tab === 'today' ? `${greet}${name ? ', ' + name : ''}` : TITLES[ui.tab];
  $('#topSub').textContent = `${DAYS_FULL[wd(today())]}, ${dayLabel(today())}`;
  $('#avatarBtn').textContent = name ? name[0].toUpperCase() : '🙂';
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
  const v = { today: viewToday, workouts: viewWorkouts, plan: viewPlan, food: viewFood, sleep: viewSleep, profile: viewProfile }[ui.tab];
  $('#view').innerHTML = v();
}
function go(tab) { ui.tab = tab; if (tab === 'food') ui.foodDate = ui.foodDate || today(); render(); window.scrollTo(0, 0); }

/* ===================== События ===================== */
document.addEventListener('click', e => {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn && !e.target.closest('[data-act]')) { closeSheet(); go(tabBtn.dataset.tab); return; }
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act, id = el.dataset.id;
  switch (a) {
    case 'close-sheet': case 'sheet-back': backSheet(); break;
    case 'go-profile': closeSheet(); go('profile'); break;
    case 'wtab': ui.wTab = id; render(); break;
    case 'prog': openProgram(id, +el.dataset.rounds || 0); break;
    case 'ex': openExercise(id, el.dataset.back); break;
    case 'start': startWorkout(id, +el.dataset.rounds || 0); break;
    case 'swap-light': state.overrides[today()] = 'posture'; save(); render(); toast('Сегодня — «Осанка и спина»'); break;
    case 'day': openDay(el.dataset.date); break;
    case 'set-day': { const k = el.dataset.date; if (id) state.overrides[k] = id; else delete state.overrides[k]; save(); closeSheet(); render(); break; }
    case 'pweek': ui.planWeek += +el.dataset.n; render(); break;
    case 'sday': { const n = +el.dataset.n, s = state.schedule; if (s.days.includes(n)) s.days = s.days.filter(x => x !== n); else { s.days.push(n); s.times[n] = s.times[n] || Object.values(s.times)[0] || '19:00'; } save(); render(); syncReminders(); break; }
    case 'smin': state.schedule.minutes = +el.dataset.n; save(); render(); break;
    case 'slevel': state.schedule.level = +el.dataset.n; save(); render(); break;
    case 'water': { const k = el.dataset.date, n = +el.dataset.n, dr = drinksOn(k); const cur = Math.round(waterOn(k) / 250); state.water[k] = Math.max(0, (n === cur ? n - 1 : n) * 250 - dr); save(); render(); if (n > cur) buzz(30); break; }
    case 'fday': { const k = addDays(ui.foodDate || today(), +el.dataset.n); if (k <= today()) { ui.foodDate = k; render(); } break; }
    case 'add-food': openFoodAdd(el.dataset.meal); break;
    case 'food-pick': openFoodAmount(el.dataset.meal, JSON.parse(el.dataset.food)); break;
    case 'food-quick': openFoodQuick(el.dataset.meal); break;
    case 'food-custom': openFoodCustom(el.dataset.meal); break;
    case 'edit-food': { const f = state.food.find(x => x.id === id); if (!f) break; if (f.k100 != null) openFoodAmount(f.meal, [f.name, f.k100, f.p100, f.f100, f.c100, f.pg || 100, f.pn || 'порция'], f); else openFoodQuick(f.meal, f); break; }
    case 'del-custom': if (confirm('Убрать блюдо из «Моих блюд»? Уже записанная еда останется.')) { state.customFoods = state.customFoods.filter(x => x[0] !== el.dataset.name); save(); closeSheet(); } break;
    case 'del-food': state.food = state.food.filter(x => x.id !== id); save(); closeSheet(); render(); break;
    case 'add-activity': openActivity(el.dataset.date || ui.foodDate || today()); break;
    case 'del-activity': if (confirm('Удалить эту активность?')) { state.activities = state.activities.filter(x => x.id !== id); save(); render(); } break;
    case 'del-session': if (confirm('Удалить тренировку из истории?')) { state.sessions = state.sessions.filter(x => x.id !== id); save(); render(); } break;
    case 'add-sleep': openSleep(); break;
    case 'edit-sleep': openSleep(state.sleep.find(x => x.id === id)); break;
    case 'del-sleep': state.sleep = state.sleep.filter(x => x.id !== id); save(); closeSheet(); render(); break;
    case 'add-weight': openWeight(); break;
    case 'edit-profile': openProfileEdit(); break;
    case 'export': exportData(); break;
    case 'import': $('#fileInput').click(); break;
    case 'reset': if (confirm('Удалить ВСЕ данные: профиль, тренировки, питание, сон? Это нельзя отменить.')) { localStorage.removeItem(KEY); state = DEFAULT(); render(); } break;
    // плеер
    case 'pl-next': nextStep(1); break;
    case 'pl-prev': nextStep(-1); break;
    case 'pl-add': PL.steps[PL.i].sec += 10; updatePlayerTime(); break;
    case 'pl-pause': PL.paused = !PL.paused; PL.last = performance.now(); renderPlayer(); break;
    case 'pl-info': { PL.paused = true; renderPlayer(); openExercise(PL.steps[PL.i].id); break; }
    case 'pl-exit': if (confirm('Завершить тренировку? Выполненная часть сохранится.')) finishWorkout(false); break;
    case 'pl-voice': state.prefs.voice = !state.prefs.voice; save(); if (!state.prefs.voice) stopVoice(); else say('Голос включён.'); renderPlayer(); break;
    case 'steps': openSteps(); break;
    case 'steps-enable': enableSteps(); break;
    case 'steps-off': if (confirm('Выключить шагомер? Уже подсчитанные шаги останутся.')) disableSteps(); break;
    case 'steps-battery': { const S = plugin('Steps'); if (S) S.openBatterySettings(); break; }
    case 'measure': openMeasures(); break;
    case 'mchart': ui.mKey = el.dataset.k; render(); break;
    case 'pref': break;
    case 'menu-ideas': openMenu(el.dataset.meal); break;
    case 'menu-add': addMenu(+el.dataset.i, el.dataset.meal); break;
    case 'scan': openScanner(el.dataset.meal || autoMeal()); break;
    case 'pl-save': saveWorkout(el.dataset.full === '1'); break;
  }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.act === 'stime') { state.schedule.times[+el.dataset.n] = el.value; save(); syncReminders(); }
  if (el.dataset.act === 'ptoggle') { state.prefs[el.dataset.k] = el.checked; save(); syncReminders(); if (el.checked) toast('Напоминание включено'); }
  if (el.dataset.act === 'stoggle') { state.schedule[el.dataset.k] = el.checked; save(); render(); syncReminders(); }
});
$('#backdrop').addEventListener('click', backSheet);
document.addEventListener('visibilitychange', () => { syncSteps(); if (!document.hidden && PL && !PL.finished) { keepAwake(true); } if (!document.hidden && !PL) render(); });

const AppP = plugin('App');
if (AppP) AppP.addListener('backButton', () => {
  if (sheetOpen()) return backSheet();
  if (PL) { if (PL.finished) return closePlayer(); if (confirm('Завершить тренировку? Выполненная часть сохранится.')) finishWorkout(false); return; }
  if (!$('#onboard').hidden) return;
  if (ui.tab !== 'today') return go('today');
  AppP.exitApp();
});

render();
if (state.profile) { syncReminders(); syncSteps(); }
setInterval(() => { if (!document.hidden) syncSteps(); }, 15000);

/* Веб-версия (iPhone через Safari): офлайн-режим и защита данных от автоочистки */
if (!isNative() && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (!isNative() && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

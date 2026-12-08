'use strict';
/* Дополнительные функции: голос, шагомер, замеры тела, напоминания, идеи меню, сканер штрихкода.
   Подключается до app.js; функции вызываются уже после его загрузки. */

/* ===================== Голосовые подсказки ===================== */
function say(text) {
  if (!state.prefs.voice || !text) return;
  const V = plugin('Voice');
  if (V) { V.speak({ text, flush: true }).catch(() => {}); return; }
  try {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); u.lang = 'ru-RU'; u.rate = 1.05;
    const ru = speechSynthesis.getVoices().find(v => /^ru/i.test(v.lang)); if (ru) u.voice = ru;
    speechSynthesis.speak(u);
  } catch (e) {}
}
function stopVoice() { const V = plugin('Voice'); if (V) V.stop().catch(() => {}); else try { speechSynthesis.cancel(); } catch (e) {} }

/* ===================== Шагомер ===================== */
let stepsBusy = false, stepsDiag = null, stepsAutoStarted = false;
// Шаги считает фоновая служба Android (StepService) и раскладывает по дням сама; здесь только забираем итоги.
async function syncSteps() {
  const S = plugin('Steps'); if (!S || !state.steps.enabled || stepsBusy || !state.profile) return;
  stepsBusy = true;
  try {
    let r = await S.getDays();
    if (!r.enabled && r.granted && r.sensor && !stepsAutoStarted) { // включали в версии 2.0 — запускаем службу
      stepsAutoStarted = true; await S.start({ goal: state.steps.goal }); r = await S.getDays();
    }
    if (!r.granted) { state.steps.enabled = false; save(); }
    stepsDiag = r;
    let changed = false;
    for (const [d, n] of Object.entries(r.days || {})) if (state.steps.days[d] !== n) { state.steps.days[d] = n; changed = true; }
    if (changed) {
      save();
      if (!sheetOpen() && (ui.tab === 'today' || ui.tab === 'food')) { const y = window.scrollY; render(); window.scrollTo(0, y); }
    }
  } catch (e) {}
  stepsBusy = false;
}
async function enableSteps() {
  const S = plugin('Steps');
  if (!S) { openSteps(); return; }
  try {
    const a = await S.isAvailable();
    if (!a.available) { toast('В этом телефоне нет датчика шагов — вводи шаги вручную'); openSteps(); return; }
    const p = await S.requestPermission();
    if (!p.granted) { toast('Нужно разрешение «Физическая активность» в настройках'); return; }
    const LN = plugin('LocalNotifications'); if (LN) { try { await LN.requestPermissions(); } catch (e) {} }
    await S.start({ goal: state.steps.goal });
    state.steps.enabled = true; save();
    await syncSteps(); render();
    toast('Шагомер включён. В шторке уведомлений появится «Шаги сегодня»');
  } catch (e) { toast('Не удалось включить шагомер: ' + (e && e.message || e)); }
}
async function disableSteps() {
  const S = plugin('Steps'); if (S) { try { await S.stop(); } catch (e) {} }
  state.steps.enabled = false; save(); closeSheet(); render(); toast('Шагомер выключен');
}
function stepsStatus() {
  if (!plugin('Steps')) return '';
  if (!state.steps.enabled) return '<button class="btn soft block" data-act="steps-enable">Включить шагомер</button>';
  const d = stepsDiag;
  if (!d) return '<div class="tiny muted">Проверяю шагомер…</div>';
  const last = d.lastTime ? new Date(d.lastTime) : null;
  const lastTxt = !last ? 'датчик пока не присылал шаги — пройдись немного' : `последние шаги получены ${dkey(last) === today() ? 'сегодня' : dayLabel(dkey(last))} в ${pad(last.getHours())}:${pad(last.getMinutes())}`;
  return `<div class="info-block" style="margin-top:12px"><b>Состояние шагомера</b>
    ${d.running ? '✅ Считает в фоне' : '⚠️ Служба не запущена'} · ${lastTxt}
    ${!d.batteryFree ? `<div style="margin-top:8px">Если шаги не считаются, когда приложение закрыто, — разреши ему работать в фоне без ограничений батареи.</div><button class="btn ghost sm" style="margin-top:8px" data-act="steps-battery">🔋 Разрешить работу в фоне</button>` : '<div style="margin-top:4px">🔋 Ограничения батареи сняты</div>'}
    <button class="btn ghost sm" style="margin-top:8px" data-act="steps-off">Выключить шагомер</button></div>`;
}
function stepsCard(k) {
  const n = stepsOn(k), goal = state.steps.goal, native = !!plugin('Steps');
  if (native && !state.steps.enabled && !n) {
    return `<div class="card"><div class="row"><div class="prog-icon" style="background:var(--green-soft)">👣</div><div class="grow"><h3>Шагомер</h3>
      <div class="small muted">Телефон сам считает шаги, а приложение добавит их в калории и в движение за неделю.</div></div></div>
      <button class="btn block" style="margin-top:10px" data-act="steps-enable">Включить шагомер</button></div>`;
  }
  return `<button class="card" data-act="steps" style="display:block;width:100%;text-align:left"><div class="row">
    <div class="ring" style="width:70px;height:70px">${ring(n / goal, n >= goal ? 'var(--green)' : 'var(--orange)', 70, 8)}<div class="val"><div style="font-size:22px">👣</div></div></div>
    <div class="grow"><div class="row between"><h3>Шаги</h3><span class="tiny muted">цель ${fmt(goal)}</span></div>
      <b style="font-size:26px" class="num">${fmt(n)}</b>
      <div class="small muted">${fmt(stepKm(n), 1)} км · ${fmt(stepsKcal(n))} ккал${n >= goal ? ' · цель выполнена 🎉' : ''}${!native ? ' · нажми, чтобы ввести' : ''}</div></div></div></button>`;
}
function openSteps(refreshed) {
  if (!refreshed && plugin('Steps') && state.steps.enabled) { syncSteps().then(() => openSteps(true)); return; }
  const t = today(), days = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6)), goal = state.steps.goal;
  const vals = days.map(stepsOn), max = Math.max(goal, ...vals) * 1.1;
  const W = 320, H = 140, bw = 28, y = v => H - 20 - v / max * (H - 30);
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}"><line x1="0" x2="${W}" y1="${y(goal)}" y2="${y(goal)}" stroke="var(--green)" stroke-dasharray="4 4"/>`;
  days.forEach((k, i) => {
    const x = 12 + i * ((W - 24) / 7) + ((W - 24) / 7 - bw) / 2, v = vals[i];
    if (v) svg += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${H - 20 - y(v)}" rx="7" fill="${v >= goal ? 'var(--green)' : 'var(--orange)'}"/><text x="${x + bw / 2}" y="${y(v) - 4}" text-anchor="middle">${v >= 1000 ? fmt(v / 1000, 1) + 'к' : v}</text>`;
    svg += `<text x="${x + bw / 2}" y="${H - 5}" text-anchor="middle">${DAYS[wd(k)]}</text>`;
  });
  svg += '</svg>';
  const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.filter(Boolean).length);
  openSheet('👣 Шаги', `${svg}
    <div class="small muted" style="margin:6px 0 12px">В среднем ${fmt(avg)} шагов в день. ${avg < 5000 ? 'Меньше 5000 — это сидячий образ жизни. Добавляй по 1000 шагов каждую неделю.' : avg < 8000 ? 'Неплохо! 7–8 тысяч шагов в день уже заметно снижают риски для сердца.' : 'Отлично — это активный образ жизни.'}</div>
    <div class="small muted b" style="margin-bottom:6px">Цель на день</div>
    <div class="chips" style="margin-bottom:14px">${[5000, 6000, 8000, 10000, 12000].map(g => `<button class="chip ${goal === g ? 'on' : ''}" data-goal="${g}">${fmt(g)}</button>`).join('')}</div>
    <label class="field"><span>Шаги сегодня вручную${plugin('Steps') ? ' (если шагомер ошибся или телефон был не с тобой)' : ' (например, из «Здоровья» на iPhone или из часов)'}</span><input id="stManual" type="number" inputmode="numeric" value="${state.steps.manual[t] != null ? state.steps.manual[t] : ''}" placeholder="${fmt(stepsOn(t))}"></label>
    <div class="grid2"><button class="btn" id="stSave">Сохранить</button>${state.steps.manual[t] != null ? '<button class="btn ghost" id="stAuto">Вернуть авто</button>' : '<span></span>'}</div>
    ${stepsStatus()}`);
  $$('[data-goal]').forEach(b => b.addEventListener('click', () => { state.steps.goal = +b.dataset.goal; save(); const S = plugin('Steps'); if (S) S.setGoal({ goal: state.steps.goal }).catch(() => {}); render(); openSteps(true); }));
  $('#stSave').addEventListener('click', () => { const v = $('#stManual').value; if (v === '') delete state.steps.manual[t]; else state.steps.manual[t] = Math.max(0, +v); save(); closeSheet(); render(); });
  const a = $('#stAuto'); if (a) a.addEventListener('click', () => { delete state.steps.manual[t]; save(); closeSheet(); render(); });
}

/* ===================== Замеры тела ===================== */
const MEASURES = [['waist', 'Талия'], ['hips', 'Бёдра (ягодицы)'], ['chest', 'Грудь'], ['arm', 'Рука (бицепс)'], ['thigh', 'Бедро']];
function measuresCard() {
  const ms = state.measures.slice().sort((a, b) => a.date < b.date ? -1 : 1), p = prof();
  const key = ui.mKey || 'waist';
  const latest = k => { for (let i = ms.length - 1; i >= 0; i--) if (ms[i][k]) return ms[i][k]; return null; };
  const first = k => { const m = ms.find(x => x[k]); return m ? m[k] : null; };
  let html = `<div class="card"><div class="card-head"><h3>📏 Замеры тела</h3><button class="btn sm" data-act="measure">＋ Записать</button></div>`;
  if (!ms.length) return html + `<div class="small muted">Обхваты показывают результат, даже когда вес стоит на месте: мышцы тяжелее жира, а объём уходит. Измеряй раз в 2 недели утром, сантиметром, не затягивая.</div></div>`;
  html += `<div class="stack">${MEASURES.map(([k, n]) => { const l = latest(k), f = first(k); if (!l) return ''; const d = l - f;
    return `<div class="row between small"><span>${n}</span><span><b>${fmt(l, 1)} см</b> ${d ? `<span style="color:${d < 0 ? 'var(--green)' : 'var(--orange)'}">${d > 0 ? '+' : '−'}${fmt(Math.abs(d), 1)}</span>` : ''}</span></div>`; }).join('')}</div>`;
  const w = latest('waist');
  if (w) { const lim = p.sex === 'm' ? 94 : 80, hi = p.sex === 'm' ? 102 : 88;
    html += `<div class="tiny muted" style="margin-top:8px">Талия ${w <= lim ? '✅ в норме' : w <= hi ? '⚠️ немного выше нормы' : '❗ выше нормы'} (норма ВОЗ: до ${lim} см). Жир на животе — главный риск для сердца и сахара в крови, поэтому талия важнее веса.</div>`; }
  const pts = ms.filter(x => x[key]);
  html += `<div class="chips" style="margin:12px 0 4px">${MEASURES.filter(([k]) => ms.some(x => x[k])).map(([k, n]) => `<button class="chip ${k === key ? 'on' : ''}" data-act="mchart" data-k="${k}">${n.split(' ')[0]}</button>`).join('')}</div>`;
  if (pts.length >= 2) {
    const W = 320, H = 120, vals = pts.map(x => x[key]), lo = Math.min(...vals) - 1, hi = Math.max(...vals) + 1;
    const x = i => 10 + i * (W - 20) / (pts.length - 1), y = v => 10 + (hi - v) / (hi - lo) * (H - 30);
    html += `<svg class="weight-chart" viewBox="0 0 ${W} ${H}" style="height:120px"><path d="${pts.map((m, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(m[key]).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--violet)" stroke-width="2.5"/>
      ${pts.map((m, i) => `<circle cx="${x(i)}" cy="${y(m[key])}" r="3" fill="var(--violet)"/>`).join('')}<text x="10" y="${H - 4}">${dayLabel(pts[0].date)}</text><text x="${W - 10}" y="${H - 4}" text-anchor="end">${dayLabel(pts[pts.length - 1].date)}</text></svg>`;
  } else html += `<div class="tiny muted">После второго замера здесь появится график.</div>`;
  return html + '</div>';
}
function openMeasures() {
  const ms = state.measures.slice().sort((a, b) => a.date < b.date ? 1 : -1);
  const last = k => (ms.find(x => x[k]) || {})[k] || '';
  openSheet('📏 Замеры тела', `
    <label class="field"><span>Дата</span><input type="date" id="mDate" value="${today()}" max="${today()}"></label>
    ${MEASURES.map(([k, n]) => `<label class="field"><span>${n}, см</span><input type="number" inputmode="decimal" step="0.5" id="m_${k}" placeholder="${last(k) || ''}"></label>`).join('')}
    <div class="info-block" style="margin:0 0 12px"><b>Как измерять</b>Утром, до еды, сантиметровой лентой, не втягивая живот. <b style="display:inline">Талия</b> — по самому узкому месту (или на уровне пупка), <b style="display:inline">бёдра</b> — по самой выступающей точке ягодиц, <b style="display:inline">грудь</b> — по самой широкой части, <b style="display:inline">рука и бедро</b> — в самом широком месте. Заполни только то, что хочешь отслеживать.</div>
    <button class="btn block" id="mSave">Сохранить</button>`);
  $('#mSave').addEventListener('click', () => {
    const date = $('#mDate').value || today(), rec = { date };
    let any = false;
    MEASURES.forEach(([k]) => { const v = parseFloat(String($('#m_' + k).value).replace(',', '.')); if (v > 10 && v < 250) { rec[k] = v; any = true; } });
    if (!any) return toast('Заполни хотя бы один замер');
    const old = state.measures.find(x => x.date === date);
    if (old) Object.assign(old, rec); else state.measures.push(rec);
    save(); closeSheet(); render(); toast('Замеры сохранены');
  });
}

/* ===================== Напоминания (карточка в профиле) ===================== */
function remindersCard() {
  const native = !!plugin('LocalNotifications'), pr = state.prefs, s = state.schedule;
  const sw = (k, title, sub, on, act = 'ptoggle') => `<label class="switch"><span>${title}<br><span class="tiny muted">${sub}</span></span><input type="checkbox" data-act="${act}" data-k="${k}" ${on ? 'checked' : ''}></label>`;
  return `<div class="card"><h3>${native ? '🔔 Напоминания' : '🗣️ Подсказки'}</h3>${native ? '' : '<div class="small muted" style="margin-top:4px">В веб-версии (iPhone) уведомления недоступны — поставь будильники в «Часах».</div>'}
    ${native ? `${sw('reminders', '💪 Тренировки', 'в выбранное время в свободные дни', s.reminders, 'stoggle')}
    ${sw('evening', '🌙 Перед сном', 'за 40 минут до отбоя — растяжка и без телефона', s.evening, 'stoggle')}
    ${sw('remWater', '💧 Пить воду', 'каждые 2,5 часа с утра до вечера', pr.remWater)}
    ${sw('remWeigh', '⚖️ Взвеситься', 'по понедельникам утром', pr.remWeigh)}
    ${sw('remSleepLog', '📝 Записать сон', 'каждое утро после подъёма', pr.remSleepLog)}
    <div class="divider"></div>` : ''}
    ${sw('voice', '🗣️ Голосовые подсказки', 'в тренировке: название упражнения, отдых, смена стороны', pr.voice)}</div>`;
}

/* ===================== Идеи меню ===================== */
const MEAL_SHARE = { b: 0.25, l: 0.35, d: 0.25, s: 0.15 };
function autoMeal() { const h = new Date().getHours(); return h < 11 ? 'b' : h < 16 ? 'l' : h < 21 ? 'd' : 's'; }
const foodByName = n => FOODS.find(f => f[0] === n);
function menuTotals(m) {
  return m.items.reduce((a, [n, g]) => { const f = foodByName(n); if (!f) return a; a.k += f[1] * g / 100; a.p += f[2] * g / 100; a.f += f[3] * g / 100; a.c += f[4] * g / 100; return a; }, { k: 0, p: 0, f: 0, c: 0 });
}
function openMenu(meal) {
  meal = meal || ui.menuMeal || autoMeal(); ui.menuMeal = meal;
  const k = ui.foodDate || today(), budget = r0(targetKcal() * MEAL_SHARE[meal]);
  const left = targetKcal() + r0(burnedOn(k) * 0.5) - eatenOn(k);
  const list = MENU.map((m, i) => ({ m, i, t: menuTotals(m) })).filter(x => x.m.meal === meal).sort((a, b) => Math.abs(a.t.k - budget) - Math.abs(b.t.k - budget));
  openSheet('💡 Идеи меню', `
    <div class="seg">${Object.entries(MEALS).map(([m, [ic, n]]) => `<button class="${m === meal ? 'on' : ''}" data-act="menu-ideas" data-meal="${m}">${ic} ${n}</button>`).join('')}</div>
    <div class="small muted" style="margin-bottom:10px">Ориентир на ${MEALS[meal][1].toLowerCase()}: ~${fmt(budget)} ккал (${r0(MEAL_SHARE[meal] * 100)}% дневной цели). Сегодня осталось ${fmt(Math.max(0, left))} ккал. Сверху — варианты ближе всего к ориентиру.</div>
    ${list.map(({ m, i, t }) => `<div class="card" style="background:var(--card2);box-shadow:none">
      <div class="row between"><b>${esc(m.name)}</b><b class="num" style="color:${t.k > left && k === today() ? 'var(--orange)' : 'var(--green)'}">${fmt(t.k)} ккал</b></div>
      <div class="small muted" style="margin:4px 0">${m.items.map(([n, g]) => `${esc(n)} — ${g} г`).join(' · ')}</div>
      <div class="tiny muted">Б ${r0(t.p)} · Ж ${r0(t.f)} · У ${r0(t.c)} г${m.tip ? ' · ' + esc(m.tip) : ''}</div>
      <button class="btn soft sm" style="margin-top:8px" data-act="menu-add" data-i="${i}" data-meal="${meal}">＋ Добавить в «${MEALS[meal][1]}»</button></div>`).join('')}`);
}
function addMenu(i, meal) {
  const m = MENU[i], date = ui.foodDate || today();
  m.items.forEach(([n, g]) => { const f = foodByName(n); if (!f) return;
    state.food.push({ id: uid(), date, meal, name: f[0], g, k100: f[1], p100: f[2], f100: f[3], c100: f[4], pg: f[5], pn: f[6], kcal: r0(f[1] * g / 100), p: f[2] * g / 100, f: f[3] * g / 100, c: f[4] * g / 100 }); });
  save(); closeSheet(); if (ui.tab !== 'food') go('food'); else render(); toast(`${m.name}: добавлено`);
}

/* ===================== Сканер штрихкода ===================== */
let SC = null;
function loadZxing() {
  if (window.ZXing) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/zxing.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
function stopScanner() {
  if (!SC) return;
  SC.stop = true; clearTimeout(SC.t);
  if (SC.stream) SC.stream.getTracks().forEach(t => t.stop());
  SC = null;
}
async function openScanner(meal) {
  openSheet('▦ Штрихкод', `
    <div style="position:relative;border-radius:18px;overflow:hidden;background:#000;aspect-ratio:4/3;margin-bottom:10px">
      <video id="scVideo" playsinline muted style="width:100%;height:100%;object-fit:cover"></video>
      <div style="position:absolute;left:10%;right:10%;top:38%;height:24%;border:3px solid rgba(255,255,255,.85);border-radius:12px;box-shadow:0 0 0 999px rgba(0,0,0,.35)"></div>
    </div>
    <div class="small muted" id="scStatus" style="margin-bottom:12px;text-align:center">Запускаю камеру…</div>
    <div class="row"><input class="search grow" id="scCode" inputmode="numeric" placeholder="или введи цифры под штрихкодом"><button class="btn" id="scFind">Найти</button></div>
    <div class="tiny muted" style="margin-top:10px">Данные о продуктах — из открытой базы Open Food Facts (нужен интернет). Отправляется только номер штрихкода. Найденный продукт сохраняется в «Мои блюда» ⭐ и дальше ищется без интернета.</div>`);
  $('#scFind').addEventListener('click', () => { const c = $('#scCode').value.replace(/\D/g, ''); if (c.length >= 6) { stopScanner(); lookupBarcode(c, meal); } else toast('Введи цифры штрихкода'); });
  const status = t => { const e = $('#scStatus'); if (e) e.textContent = t; };
  const sc = SC = { stop: false };
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nocam');
    sc.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (sc.stop) { sc.stream.getTracks().forEach(t => t.stop()); return; }
    const v = $('#scVideo'); v.srcObject = sc.stream; await v.play();
    status('Наведи камеру на штрихкод упаковки');
    let detect;
    if ('BarcodeDetector' in window) {
      try { const bd = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] }); detect = async () => { const r = await bd.detect(v); return r[0] && r[0].rawValue; }; } catch (e) {}
    }
    if (!detect) {
      await loadZxing();
      const Z = window.ZXing, hints = new Map();
      hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.CODE_128]);
      hints.set(Z.DecodeHintType.TRY_HARDER, true);
      const reader = new Z.MultiFormatReader(); reader.setHints(hints);
      const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true });
      detect = async () => {
        const w = v.videoWidth, h = v.videoHeight; if (!w) return null;
        const cw = Math.min(w, 960), ch = Math.round(h * 0.4 * cw / w); cv.width = cw; cv.height = ch;
        ctx.drawImage(v, 0, h * 0.3, w, h * 0.4, 0, 0, cw, ch);
        try { return reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)))).getText(); } catch (e) { return null; }
      };
    }
    const loop = async () => {
      if (sc.stop) return;
      let code = null; try { code = await detect(); } catch (e) {}
      if (code && /^\d{6,14}$/.test(code)) { buzz(80); beep(1200, 0.08); stopScanner(); lookupBarcode(code, meal); return; }
      sc.t = setTimeout(loop, 200);
    };
    loop();
  } catch (e) {
    status('Камера недоступна. Разреши доступ к камере или введи цифры штрихкода вручную.');
  }
}
async function lookupBarcode(code, meal) {
  if (/^2\d{12}$/.test(code)) { // весовой ценник из магазина: товар + вес; в интернет-базах таких нет
    const key = code.slice(0, 7), g = +code.slice(7, 12);
    const f = state.barcodes[key] || (WEIGHT_CODES[key] && FOODS.find(x => x[0] === WEIGHT_CODES[key]));
    if (f) { openFoodAmount(meal, g > 0 && g < 5000 ? [...f.slice(0, 5), g, 'упаковка'] : f); return; }
    toast('Это весовой ценник магазина — введи данные один раз, дальше он будет узнаваться');
    openFoodCustom(meal, key); return;
  }
  if (state.barcodes[code]) { openFoodAmount(meal, state.barcodes[code]); return; }
  openSheet('▦ Ищу продукт…', `<div class="empty">Штрихкод ${esc(code)}<br>Ищу в базе Open Food Facts…</div>`);
  try {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 10000);
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_ru,generic_name,brands,nutriments,serving_quantity`, { signal: ctl.signal });
    clearTimeout(tm);
    const d = await r.json(), p = d && d.product, n = p && p.nutriments;
    const kcal = n && (n['energy-kcal_100g'] != null ? n['energy-kcal_100g'] : n.energy_100g != null ? n.energy_100g / 4.184 : null);
    if (!p || kcal == null) throw new Error('notfound');
    const name = [(p.product_name_ru || p.product_name || p.generic_name || 'Продукт').trim(), p.brands ? `(${String(p.brands).split(',')[0].trim()})` : ''].join(' ').trim();
    const r1 = v => Math.round((+v || 0) * 10) / 10;
    const serv = +p.serving_quantity > 0 && +p.serving_quantity < 2000 ? r1(p.serving_quantity) : 100;
    const f = [name, r1(kcal), r1(n.proteins_100g), r1(n.fat_100g), r1(n.carbohydrates_100g), serv, serv === 100 ? '100 г' : 'порция'];
    state.barcodes[code] = f;
    state.customFoods = state.customFoods.filter(x => x[0] !== name); state.customFoods.push(f); save();
    toast('Найдено: ' + name);
    openFoodAmount(meal, f);
  } catch (e) {
    if (e && e.name === 'AbortError' || !navigator.onLine) toast('Нет интернета — введи данные с этикетки');
    openFoodCustom(meal, code);
  }
}

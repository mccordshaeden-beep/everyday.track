// health.js — a private place for your health information, behind a 4-digit PIN.
//
//   Today    how you feel (a five-step scale + symptoms), today's medications to check off,
//            an open sick spell, refills and appointments coming up.
//   Trends   a day-by-day ribbon of how you felt, the symptoms that come up most,
//            how often meds were taken, sick history and measurements.
//   My info  a Medical ID card plus conditions, medications, allergies, appointments,
//            vaccines and your care team.
//
// The PIN (salted PBKDF2 hash, synced so it works on every device you sign in on) keeps the
// tab closed until you enter it; it locks again whenever you leave the tab or the app.
// Everything else here syncs like the rest of the app, private to your account.
// Nothing from Health shows up in Search, on Today, or by name in notifications.
import * as store from '../store.js';
import { h, pageHead, card, empty, addBtn, btn, icon, iconBtn, seg, openForm, openSheet, toast, ymd, addDays, parseYmd, relDay, fmtDay, fmtTime, daysBetween } from '../ui.js';
import { getStatus, signIn } from '../sync.js';

export const id = 'health';
export const title = 'Health';
export const glyph = 'health';

const PIN_ID = 'settings:healthpin';     // { salt, hash, iter }
const PROFILE_ID = 'settings:healthid';  // Medical ID fields
const FAILS = 'everyday-health-fails';   // this device only: { n, until }
const C = { cond: 'h_conditions', meds: 'h_meds', dose: 'h_doses', allergy: 'h_allergies', day: 'h_days', sick: 'h_sick', appt: 'h_appts', vax: 'h_vaccines', team: 'h_team', measure: 'h_measures' };

let tab = 'today';
let day = ymd();
let range = 30;
let unlocked = false;
export function setTab(t) { if (['today', 'trends', 'info'].includes(t)) tab = t; }

// ---- the five-step scale --------------------------------------------------------------------
export const FEEL = [
  { v: 1, word: 'Rough' }, { v: 2, word: 'Low' }, { v: 3, word: 'Okay' }, { v: 4, word: 'Good' }, { v: 5, word: 'Great' },
];
const SYMPTOMS = ['Headache', 'Tired', 'Stuffy nose', 'Sore throat', 'Cough', 'Fever', 'Nausea', 'Stomach ache', 'Body aches', 'Dizzy', 'Anxious', 'Low mood', 'Trouble sleeping', 'Back pain', 'Cramps', 'Allergies acting up'];
const SLOTS = [['morning', 'Morning', '08:00'], ['midday', 'Midday', '12:00'], ['evening', 'Evening', '18:00'], ['bedtime', 'Bedtime', '21:00']];
const MEASURES = [['weight', 'Weight', 'lb'], ['bp', 'Blood pressure', 'mmHg'], ['hr', 'Resting heart rate', 'bpm'], ['temp', 'Temperature', '°F'], ['sugar', 'Blood sugar', 'mg/dL'], ['sleep', 'Sleep', 'hours'], ['other', 'Other', '']];

const dayRec = d => store.get(`hd:${d}`) || null;
const meds = () => store.list(C.meds).sort((a, b) => a.name.localeCompare(b.name));
const activeMeds = () => meds().filter(m => m.active !== false);
const profile = () => store.get(PROFILE_ID) || {};
const openSick = () => store.list(C.sick).find(s => !s.end);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---- PIN --------------------------------------------------------------------------------------
const te = new TextEncoder();
const b64 = u8 => btoa(String.fromCharCode(...u8));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function pinHash(pin, salt, iter) {
  const base = await crypto.subtle.importKey('raw', te.encode(`everyday-health:${pin}`), 'PBKDF2', false, ['deriveBits']);
  return b64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, 256)));
}
const hasPin = () => !!store.get(PIN_ID)?.hash;
async function setPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iter = 310000;
  store.save('settings', { salt: b64(salt), iter, hash: await pinHash(pin, salt, iter) }, PIN_ID);
}
async function checkPin(pin) {
  const p = store.get(PIN_ID);
  return !!p && (await pinHash(pin, unb64(p.salt), p.iter)) === p.hash;
}
const fails = () => { try { return JSON.parse(localStorage.getItem(FAILS)) || { n: 0, until: 0 }; } catch { return { n: 0, until: 0 }; } };
const setFails = f => { try { localStorage.setItem(FAILS, JSON.stringify(f)); } catch {} };
const WEAK = ['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '1212', '0123', '2580', '1004', '6969', '1122'];

export function lockHealth() { unlocked = false; }
// Lock again as soon as you leave the tab or the app.
addEventListener('hashchange', () => { if (!location.hash.startsWith('#/health')) unlocked = false; });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') unlocked = false; });

/** A calm keypad with four rings. onDone(pin) resolves to true (accept) or a message string. */
function pinPad({ heading, sub, onDone, footer, message = '' }) {
  let pin = '';
  let busy = false;
  const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' }, [0, 1, 2, 3].map(() => h('i', {})));
  const msg = h('p', { class: 'pin-msg', role: 'status', 'aria-live': 'polite' }, message);
  const live = h('span', { class: 'sr-only', 'aria-live': 'polite' });
  const paint = () => { [...dots.children].forEach((d, i) => d.classList.toggle('on', i < pin.length)); live.textContent = `${pin.length} of 4 digits`; };
  const press = async k => {
    if (busy) return;
    if (k === 'del') { pin = pin.slice(0, -1); paint(); return; }
    if (pin.length >= 4) return;
    pin += k; paint(); msg.textContent = '';
    if (pin.length === 4) {
      busy = true;
      const res = await onDone(pin);
      busy = false;
      if (res !== true) {
        msg.textContent = res || '';
        wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake');
        pin = ''; paint();
      }
    }
  };
  const key = (k, label, aria) => h('button', { type: 'button', class: 'pin-key' + (k === 'del' ? ' del' : ''), 'aria-label': aria || label, onclick: () => press(k) }, label);
  const wrap = h('div', { class: 'pin-wrap', tabindex: '-1',
    onkeydown: e => { if (/^\d$/.test(e.key)) { e.preventDefault(); press(e.key); } else if (e.key === 'Backspace') { e.preventDefault(); press('del'); } } },
    h('div', { class: 'pin-mark' }, icon('lock', 26)),
    h('h2', { class: 'pin-head' }, heading),
    sub ? h('p', { class: 'pin-sub' }, sub) : null,
    dots, live, msg,
    h('div', { class: 'pin-keys' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(n => key(n, n)), h('span', {}), key('0', '0'), key('del', icon('back', 22), 'Delete last digit')),
    footer || null);
  setTimeout(() => wrap.focus({ preventScroll: true }), 30);
  return wrap;
}

function renderLock(root, ctx) {
  if (!hasPin()) {
    let first = null;
    const step = (message = '') => {
      root.replaceChildren(pageHead('Health'), pinPad(first === null
        ? { heading: 'Choose a 4-digit PIN', sub: 'Health stays closed until you enter it. It locks again whenever you leave this tab.', message,
          onDone: async p => { if (WEAK.includes(p)) return 'That one is easy to guess. Try another.'; first = p; step(); return true; } }
        : { heading: 'Enter it again', sub: 'Just to make sure.',
          footer: h('button', { type: 'button', class: 'mini-link pin-alt', onclick: () => { first = null; step(); } }, 'Start over'),
          onDone: async p => {
            if (p !== first) { first = null; setTimeout(() => step('Those didn\'t match. Choose your PIN again.'), 450); return 'Those didn\'t match.'; }
            await setPin(p); unlocked = true; toast('PIN set'); ctx.rerender(); return true;
          } }));
    };
    step();
    return;
  }
  const f = fails();
  const waitMsg = () => (f.until > Date.now() ? `Too many tries. Wait ${Math.ceil((f.until - Date.now()) / 1000)} seconds.` : '');
  root.append(pageHead('Health'), pinPad({
    heading: 'Enter your PIN',
    sub: waitMsg() || null,
    footer: h('button', { type: 'button', class: 'mini-link pin-alt', onclick: () => forgotPin(ctx) }, 'Forgot PIN?'),
    onDone: async p => {
      const now = fails();
      if (now.until > Date.now()) return `Too many tries. Wait ${Math.ceil((now.until - Date.now()) / 1000)} seconds.`;
      if (await checkPin(p)) { setFails({ n: 0, until: 0 }); unlocked = true; ctx.rerender(); return true; }
      const n = now.n + 1;
      const until = n >= 5 ? Date.now() + 30000 * 2 ** (n - 5) : 0;
      setFails({ n, until });
      return until ? `Wrong PIN. Wait ${Math.round((until - Date.now()) / 1000)} seconds before trying again.` : `Wrong PIN. ${5 - n} more ${5 - n === 1 ? 'try' : 'tries'} before a short wait.`;
    },
  }));
}

function forgotPin(ctx) {
  const s = getStatus();
  if (s.user?.email) {
    const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Account password', 'aria-label': 'Account password' });
    const msg = h('p', { class: 'small bad', role: 'status' });
    const dlg = openSheet({ title: 'Reset your Health PIN', body: [
      h('p', {}, `Enter the password for ${s.user.email}. Your health information stays as it is; you'll choose a new PIN next.`),
      h('form', { class: 'stack-sm', onsubmit: async e => {
        e.preventDefault(); msg.textContent = 'Checking…';
        try { await signIn(s.user.email, pw.value); store.remove(PIN_ID); setFails({ n: 0, until: 0 }); dlg.close(); toast('Choose a new PIN'); ctx.rerender(); }
        catch { msg.textContent = 'That password isn\'t right.'; }
      } }, pw, msg, h('button', { type: 'submit', class: 'btn primary' }, 'Reset PIN'))] });
    setTimeout(() => pw.focus(), 50);
    return;
  }
  openSheet({ title: 'Reset your Health PIN', body: [
    h('p', {}, 'You aren\'t signed in, so there\'s no account password to prove it\'s you. Resetting the PIN also erases everything in Health on this device.'),
    h('div', { class: 'btn-row' }, btn('Erase Health and reset PIN', () => {
      if (!confirm('Erase all Health information and the PIN? This can\'t be undone.')) return;
      for (const col of Object.values(C)) for (const r of store.list(col)) store.remove(r.id);
      for (const r of store.list('h_days')) store.remove(r.id);
      store.remove(PIN_ID); store.remove(PROFILE_ID); setFails({ n: 0, until: 0 });
      document.querySelector('dialog[open]')?.close(); ctx.rerender();
    }, 'ghost danger'))] });
}

// ---- Today ------------------------------------------------------------------------------------
function feelScale(rec, d) {
  const cur = rec?.feel || 0;
  return h('div', { class: 'feel-scale', role: 'radiogroup', 'aria-label': 'How you feel' },
    FEEL.map(f => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(cur === f.v), class: `feel-step f${f.v}` + (cur === f.v ? ' on' : '') + (cur && cur !== f.v ? ' dim' : ''),
      onclick: () => store.save(C.day, { date: d, feel: cur === f.v ? 0 : f.v }, `hd:${d}`),
    }, h('span', { class: 'feel-bar', style: { height: `${10 + f.v * 9}px` } }), h('span', { class: 'feel-word' }, f.word))));
}

function symptomPicker(rec, d) {
  const chosen = new Set(rec?.symptoms || []);
  const used = new Set(store.list(C.day).flatMap(x => x.symptoms || []));
  const all = [...new Set([...SYMPTOMS, ...used])];
  const toggle = s => { chosen.has(s) ? chosen.delete(s) : chosen.add(s); store.save(C.day, { date: d, symptoms: [...chosen] }, `hd:${d}`); };
  const add = h('input', { type: 'text', placeholder: 'Something else…', 'aria-label': 'Add a symptom', class: 'sym-add', enterkeyhint: 'done',
    onkeydown: e => { if (e.key === 'Enter' && e.target.value.trim()) { e.preventDefault(); const v = e.target.value.trim(); e.target.value = ''; chosen.add(v[0].toUpperCase() + v.slice(1)); store.save(C.day, { date: d, symptoms: [...chosen] }, `hd:${d}`); } } });
  return h('div', { class: 'sym' },
    h('div', { class: 'chip-row sym-chips' }, all.map(s => h('button', { type: 'button', class: 'chip' + (chosen.has(s) ? ' on' : ''), 'aria-pressed': String(chosen.has(s)), onclick: () => toggle(s) }, s))),
    add);
}

function doseId(m, d, slot) { return `hdose:${m.id}:${d}:${slot}`; }
const takenAt = (m, d, slot) => !!store.get(doseId(m, d, slot));
const prnCount = (m, d) => store.list(C.dose).filter(x => x.med === m.id && x.date === d && x.slot === 'prn').length;
const scheduledOn = (m, d) => {
  if (m.active === false || m.asNeeded) return false;
  if (m.start && d < m.start) return false;
  if (m.end && d > m.end) return false;
  return !(m.days?.length) || m.days.includes(parseYmd(d).getDay());
};

function medsToday(d) {
  const list = activeMeds();
  if (!list.length) return card('Medications', { action: addBtn('Add', () => editMed(null)) }, empty('Add your medications to check them off each day.'));
  const sched = list.filter(m => scheduledOn(m, d));
  const prn = list.filter(m => m.asNeeded);
  const total = sched.reduce((a, m) => a + (m.when || []).length, 0);
  const done = sched.reduce((a, m) => a + (m.when || []).filter(s => takenAt(m, d, s)).length, 0);
  const groups = SLOTS.map(([slot, label, time]) => {
    const due = sched.filter(m => (m.when || []).includes(slot));
    if (!due.length) return null;
    return h('div', { class: 'dose-group' },
      h('div', { class: 'dose-when' }, h('b', {}, label), h('span', { class: 'muted' }, fmtTime(time))),
      due.map(m => {
        const on = takenAt(m, d, slot);
        return h('button', { type: 'button', class: 'dose' + (on ? ' on' : ''), 'aria-pressed': String(on),
          onclick: () => (on ? store.remove(doseId(m, d, slot)) : store.save(C.dose, { med: m.id, date: d, slot, at: new Date().toISOString() }, doseId(m, d, slot))) },
          h('span', { class: 'dose-ring', 'aria-hidden': 'true' }),
          h('span', { class: 'dose-text' }, h('span', { class: 'dose-name' }, m.name), m.dose ? h('span', { class: 'muted' }, ` ${m.dose}`) : null),
          on ? h('span', { class: 'dose-state' }, 'Taken') : null);
      }));
  }).filter(Boolean);
  return card('Medications', { action: total ? h('span', { class: 'muted small' }, `${done} of ${total} taken`) : null },
    groups,
    prn.length ? h('div', { class: 'dose-group' }, h('div', { class: 'dose-when' }, h('b', {}, 'As needed')),
      prn.map(m => {
        const n = prnCount(m, d);
        return h('div', { class: 'dose prn' },
          h('span', { class: 'dose-text' }, h('span', { class: 'dose-name' }, m.name), m.dose ? h('span', { class: 'muted' }, ` ${m.dose}`) : null, n ? h('span', { class: 'muted' }, ` · ${n}× today`) : null),
          btn('Log a dose', () => store.save(C.dose, { med: m.id, date: d, slot: 'prn', at: new Date().toISOString() }), 'ghost sm'));
      })) : null,
    !groups.length && !prn.length ? empty('Nothing scheduled today.') : null);
}

function comingUp() {
  const rows = [];
  for (const m of activeMeds()) if (m.refill && daysBetween(ymd(), m.refill) <= 7) rows.push([m.refill, `Refill ${m.name}`, m.refill < ymd() ? 'overdue' : relDay(m.refill), m.refill <= addDays(ymd(), 2)]);
  for (const a of store.list(C.appt)) if (a.date >= ymd() && daysBetween(ymd(), a.date) <= 21) rows.push([a.date + (a.time || ''), a.with || a.kind || 'Appointment', `${relDay(a.date)}${a.time ? ', ' + fmtTime(a.time) : ''}`, false]);
  for (const v of store.list(C.vax)) if (v.next && v.next >= ymd() && daysBetween(ymd(), v.next) <= 30) rows.push([v.next, `${v.name} due`, relDay(v.next), false]);
  if (!rows.length) return null;
  rows.sort((a, b) => a[0].localeCompare(b[0]));
  return card('Coming up', {}, rows.map(([, what, when, urgent]) => h('div', { class: 'row compact' }, h('div', { class: 'row-main' }, what), h('span', { class: urgent ? 'when urgent' : 'when muted' }, when))));
}

function renderToday(root, ctx) {
  root.append(h('div', { class: 'health-day' }, dayNavCompact(ctx)));
  const rec = dayRec(day);
  const sick = openSick();
  if (sick) root.append(h('div', { class: 'sick-band' },
    h('div', {}, h('b', {}, sick.name || 'Sick'), h('span', { class: 'muted' }, ` · day ${daysBetween(sick.start, ymd()) + 1}`)),
    h('span', { class: 'btn-row tight' }, btn('Edit', () => editSick(sick), 'ghost sm'), btn('I\'m better', () => { store.save(C.sick, { end: ymd() }, sick.id); toast('Glad you\'re feeling better'); }, 'ghost sm'))));
  root.append(h('section', { class: 'card feel-card' },
    h('h2', { class: 'feel-q' }, day === ymd() ? 'How are you feeling today?' : `How did you feel on ${fmtDay(day, { weekday: 'long' })}?`),
    feelScale(rec, day),
    rec?.feel ? [
      h('p', { class: 'field-label' }, 'Anything bothering you?'),
      symptomPicker(rec, day),
      h('div', { class: 'feel-extra' },
        h('label', {}, h('span', { class: 'field-label' }, 'Temperature °F'), h('input', { type: 'number', step: '0.1', inputmode: 'decimal', placeholder: '98.6', value: rec.temp || '', onchange: e => store.save(C.day, { temp: e.target.value }, `hd:${day}`) })),
        h('label', { class: 'grow' }, h('span', { class: 'field-label' }, 'Note'), h('input', { type: 'text', placeholder: 'Slept badly, new medicine…', value: rec.note || '', onchange: e => store.save(C.day, { note: e.target.value.trim() }, `hd:${day}`) }))),
      !sick && rec.feel <= 2 ? h('button', { type: 'button', class: 'mini-link', onclick: () => editSick(null, { start: day, symptoms: (rec.symptoms || []).join(', ') }) }, 'Coming down with something? Start a sick log') : null,
    ] : null));
  const grid = h('div', { class: 'grid' });
  grid.append(medsToday(day));
  const cu = comingUp();
  if (cu) grid.append(cu);
  root.append(grid);
}
function dayNavCompact(ctx) {
  return h('div', { class: 'daynav' },
    iconBtn('left', () => { day = addDays(day, -1); ctx.rerender(); }, 'Previous day'),
    h('button', { type: 'button', class: 'daynav-label', onclick: () => { day = ymd(); ctx.rerender(); } }, relDay(day)),
    day < ymd() ? iconBtn('right', () => { day = addDays(day, 1); ctx.rerender(); }, 'Next day') : h('span', { class: 'icon-btn ghosted' }));
}

// ---- Trends ---------------------------------------------------------------------------------
function ribbon(days) {
  const sick = store.list(C.sick);
  const isSick = d => sick.some(s => s.start <= d && (!s.end || s.end >= d));
  const W = 320, H = 120, base = 92, gap = days.length > 45 ? 1 : 2;
  const bw = (W - gap * (days.length - 1)) / days.length;
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ribbon', role: 'img', 'aria-label': `How you felt over ${days.length} days` });
  const readout = h('p', { class: 'chart-readout', role: 'status' }, 'Tap a day to see it.');
  days.forEach((d, i) => {
    const r = dayRec(d);
    const x = i * (bw + gap);
    const f = r?.feel || 0;
    const hgt = f ? 12 + f * 15 : 4;
    const rect = el('rect', { x, y: base - hgt, width: bw, height: hgt, rx: Math.min(3, bw / 2), class: f ? `rb f${f}` : 'rb none' });
    svg.append(rect);
    if (isSick(d)) svg.append(el('rect', { x, y: base + 6, width: bw + gap, height: 4, class: 'rb-sick' }));
    const hit = el('rect', { x, y: 0, width: bw + gap, height: H, fill: 'transparent' });
    hit.addEventListener('pointerdown', () => {
      svg.querySelectorAll('.rb.sel').forEach(n => n.classList.remove('sel'));
      rect.classList.add('sel');
      readout.textContent = `${fmtDay(d)}: ${f ? FEEL[f - 1].word : 'not logged'}${r?.symptoms?.length ? ' · ' + r.symptoms.join(', ') : ''}${isSick(d) ? ' · sick' : ''}`;
    });
    svg.append(hit);
  });
  const lbl = (x, t, anchor) => { const e = el('text', { x, y: H - 4, 'text-anchor': anchor, class: 'rb-lbl' }); e.textContent = t; svg.append(e); };
  lbl(0, fmtDay(days[0], { month: 'short', day: 'numeric' }), 'start');
  lbl(W, 'Today', 'end');
  return h('div', {}, svg,
    h('div', { class: 'ribbon-key' }, FEEL.map(f => h('span', {}, h('i', { class: `f${f.v}` }), f.word)), sick.length ? h('span', {}, h('i', { class: 'sickkey' }), 'Sick') : null),
    readout);
}

function renderTrends(root, ctx) {
  root.append(seg([[30, '30 days'], [90, '90 days']], range, v => { range = Number(v); ctx.rerender(); }));
  const days = Array.from({ length: range }, (_, i) => addDays(ymd(), i - range + 1));
  const recs = days.map(dayRec).filter(r => r?.feel);
  const good = recs.filter(r => r.feel >= 4).length;
  const avg = recs.length ? recs.reduce((a, r) => a + r.feel, 0) / recs.length : 0;
  root.append(h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, 'How you\'ve felt')),
    recs.length ? h('p', { class: 'trend-line' }, `Mostly ${FEEL[Math.round(avg) - 1].word.toLowerCase()}. Good or great on ${good} of ${recs.length} days you logged.`) : h('p', { class: 'muted' }, 'Log how you feel on the Today tab and your days fill in here.'),
    ribbon(days)));

  const grid = h('div', { class: 'grid' });
  // symptoms
  const counts = {};
  for (const r of days.map(dayRec)) for (const s of r?.symptoms || []) counts[s] = (counts[s] || 0) + 1;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8);
  grid.append(card('Symptoms', {}, top.length ? h('div', { class: 'hbars' }, top.map(([s, n]) => h('div', { class: 'hbar' },
    h('span', { class: 'hbar-name' }, s), h('span', { class: 'hbar-track' }, h('span', { style: { width: `${(n / top[0][1]) * 100}%` } })), h('span', { class: 'hbar-n' }, plural(n, 'day')))))
    : empty('No symptoms logged in this stretch.')));
  // adherence
  const sched = activeMeds().filter(m => !m.asNeeded && (m.when || []).length);
  if (sched.length) grid.append(card('Medications taken', {}, sched.map(m => {
    let due = 0, took = 0;
    for (const d of days) if (d >= (m.start || '0000') && d <= ymd() && scheduledOn(m, d)) for (const s of m.when) { due++; if (takenAt(m, d, s)) took++; }
    const pct = due ? Math.round((took / due) * 100) : 0;
    return h('div', { class: 'hbar' }, h('span', { class: 'hbar-name' }, m.name), h('span', { class: 'hbar-track adh' }, h('span', { style: { width: `${pct}%` } })), h('span', { class: 'hbar-n' }, due ? `${pct}%` : '—'));
  }), h('p', { class: 'hint' }, 'Share of scheduled doses you checked off.')));
  // sick history
  const sick = store.list(C.sick).sort((a, b) => b.start.localeCompare(a.start));
  grid.append(card('Sick history', { action: addBtn('Log', () => editSick(null)) },
    sick.length ? sick.slice(0, 12).map(s => h('button', { type: 'button', class: 'row sick-row', onclick: () => editSick(s) },
      h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, s.name || 'Sick'), h('div', { class: 'row-sub' }, `${fmtDay(s.start, { month: 'short', day: 'numeric', year: 'numeric' })}${s.end ? ` – ${fmtDay(s.end, { month: 'short', day: 'numeric' })}` : ' – now'}${s.symptoms ? ' · ' + s.symptoms : ''}`)),
      h('span', { class: 'when muted' }, plural(daysBetween(s.start, s.end || ymd()) + 1, 'day'))))
      : empty('When you\'re sick, log it here to remember how long it lasted and what helped.')));
  // measurements
  const ms = store.list(C.measure);
  const kinds = MEASURES.filter(([k]) => ms.some(m => m.kind === k));
  grid.append(card('Measurements', { action: addBtn('Add', () => editMeasure(null)) },
    kinds.length ? kinds.map(([k, label, unit]) => {
      const list = ms.filter(m => m.kind === k).sort((a, b) => a.date.localeCompare(b.date));
      const last = list[list.length - 1];
      return h('button', { type: 'button', class: 'row measure-row', onclick: () => measureSheet(k) },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, label), h('div', { class: 'row-sub' }, `${relDay(last.date)} · ${list.length} reading${list.length === 1 ? '' : 's'}`)),
        spark(list.map(m => parseFloat(m.value)).filter(v => !isNaN(v))),
        h('b', { class: 'measure-val' }, `${last.value}${unit ? ' ' + unit : ''}`));
    }) : empty('Track weight, blood pressure, heart rate, sleep or anything else your doctor asks about.')));
  root.append(grid);
}
function spark(vals) {
  if (vals.length < 2) return h('span', { class: 'spark' });
  const ns = 'http://www.w3.org/2000/svg';
  const W = 64, H = 22, min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'spark'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'polyline');
  p.setAttribute('points', vals.slice(-12).map((v, i, a) => `${(i / (a.length - 1)) * W},${H - 2 - ((v - min) / span) * (H - 4)}`).join(' '));
  svg.append(p);
  return svg;
}
function measureSheet(kind) {
  const [, label, unit] = MEASURES.find(m => m[0] === kind);
  const list = store.list(C.measure).filter(m => m.kind === kind).sort((a, b) => b.date.localeCompare(a.date));
  const dlg = openSheet({ title: label, body: [
    btn('Add a reading', () => { dlg.close(); editMeasure(null, { kind }); }, 'primary sm'),
    ...list.map(m => h('button', { type: 'button', class: 'row', onclick: () => { dlg.close(); editMeasure(m); } },
      h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, `${m.value}${unit ? ' ' + unit : ''}`), m.note ? h('div', { class: 'row-sub' }, m.note) : null),
      h('span', { class: 'when muted' }, fmtDay(m.date, { month: 'short', day: 'numeric', year: 'numeric' }))))] });
}

// ---- My info --------------------------------------------------------------------------------
function idCard() {
  const p = profile();
  const allergies = store.list(C.allergy);
  const conds = store.list(C.cond).filter(c => c.status !== 'resolved');
  const ms = activeMeds();
  const contacts = store.list(C.team).filter(t => t.emergency);
  const line = (k, v, cls = '') => v ? [h('dt', {}, k), h('dd', { class: cls }, v)] : null;
  const age = p.dob ? Math.floor(daysBetween(p.dob, ymd()) / 365.25) : null;
  return h('section', { class: 'med-id' },
    h('div', { class: 'med-id-top' },
      h('div', {}, h('p', { class: 'med-id-kind' }, 'Medical ID'), h('h2', { class: 'med-id-name' }, p.name || 'Add your name')),
      btn('Edit', editProfile, 'ghost sm')),
    h('dl', { class: 'med-id-grid' },
      line('Born', p.dob ? `${fmtDay(p.dob, { month: 'short', day: 'numeric', year: 'numeric' })}${age != null ? ` (${age})` : ''}` : ''),
      line('Blood type', p.blood),
      line('Height', p.height),
      line('Weight', p.weight),
      line('Allergies', allergies.length ? allergies.map(a => a.name + (a.severity === 'severe' ? ' (severe)' : '')).join(', ') : 'None listed', allergies.some(a => a.severity === 'severe') ? 'alert' : ''),
      line('Conditions', conds.map(c => c.name).join(', ')),
      line('Medications', ms.map(m => m.name + (m.dose ? ' ' + m.dose : '')).join(', ')),
      line('Emergency contact', contacts.map(c => `${c.name}${c.phone ? ' · ' + c.phone : ''}`).join('; ')),
      line('Insurance', [p.insurer, p.memberId && `ID ${p.memberId}`].filter(Boolean).join(', ')),
      line('Notes', p.notes)),
    !p.name && !p.blood ? h('p', { class: 'hint' }, 'Fill this in so it\'s ready to show a doctor or pharmacist. For emergencies, also set up Medical ID in the iPhone Health app; paramedics can open that from the lock screen.') : null);
}

function listCard(title, rows, addLabel, onAdd, emptyText) {
  return card(title, { action: addBtn(addLabel, onAdd) }, rows.length ? rows : empty(emptyText));
}
const rowBtn = (onclick, main, sub, side, cls = '') => h('button', { type: 'button', class: 'row ' + cls, onclick },
  h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, main), sub ? h('div', { class: 'row-sub' }, sub) : null), side || null);

function renderInfo(root, ctx) {
  root.append(idCard());
  const grid = h('div', { class: 'grid' });
  const conds = store.list(C.cond).sort((a, b) => (a.status === 'resolved') - (b.status === 'resolved') || a.name.localeCompare(b.name));
  grid.append(listCard('Conditions', conds.map(c => rowBtn(() => editCond(c), c.name,
    [c.since && `Since ${fmtDay(c.since, { month: 'short', year: 'numeric' })}`, c.notes].filter(Boolean).join(' · '),
    h('span', { class: `status s-${c.status || 'active'}` }, { active: 'Active', managed: 'Managed', resolved: 'Resolved' }[c.status || 'active']))),
  'Add', () => editCond(null), 'Diagnoses, ongoing ailments, injuries. Anything a new doctor should know.'));
  grid.append(listCard('Medications', meds().map(m => rowBtn(() => editMed(m), m.name + (m.dose ? ` ${m.dose}` : ''),
    [m.asNeeded ? 'As needed' : (m.when || []).map(w => SLOTS.find(s => s[0] === w)?.[1]).join(', '), m.purpose, m.refill && `refill ${relDay(m.refill)}`].filter(Boolean).join(' · '),
    m.active === false ? h('span', { class: 'status s-resolved' }, 'Stopped') : null)),
  'Add', () => editMed(null), 'Prescriptions, vitamins, anything you take regularly.'));
  grid.append(listCard('Allergies', store.list(C.allergy).map(a => rowBtn(() => editAllergy(a), a.name, a.reaction,
    h('span', { class: `status sev-${a.severity || 'mild'}` }, { mild: 'Mild', moderate: 'Moderate', severe: 'Severe' }[a.severity || 'mild']))),
  'Add', () => editAllergy(null), 'Medicines, foods, insects, latex…'));
  const appts = store.list(C.appt).sort((a, b) => (b.date >= ymd()) - (a.date >= ymd()) || (a.date >= ymd() ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
  grid.append(listCard('Appointments', appts.slice(0, 10).map(a => rowBtn(() => editAppt(a), a.with || a.kind || 'Appointment',
    [a.kind, a.where].filter(Boolean).join(' · '), h('span', { class: 'when ' + (a.date >= ymd() ? '' : 'muted') }, `${a.date >= ymd() ? relDay(a.date) : fmtDay(a.date, { month: 'short', day: 'numeric' })}${a.time && a.date >= ymd() ? ', ' + fmtTime(a.time) : ''}`))),
  'Add', () => editAppt(null), 'Check-ups, dentist, eye doctor, follow-ups.'));
  grid.append(listCard('Vaccines', store.list(C.vax).sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(v => rowBtn(() => editVax(v), v.name,
    v.next ? `Next due ${relDay(v.next)}` : '', h('span', { class: 'when muted' }, v.date ? fmtDay(v.date, { month: 'short', year: 'numeric' }) : ''))),
  'Add', () => editVax(null), 'Flu shot, tetanus, COVID… and when the next one is due.'));
  grid.append(listCard('Care team & contacts', store.list(C.team).sort((a, b) => (b.emergency === true) - (a.emergency === true) || a.name.localeCompare(b.name)).map(t => h('div', { class: 'row' },
    h('div', { class: 'row-main', onclick: () => editTeam(t) }, h('div', { class: 'row-title' }, t.name), h('div', { class: 'row-sub' }, [t.role, t.emergency && 'Emergency contact'].filter(Boolean).join(' · '))),
    t.phone ? h('a', { class: 'btn ghost sm', href: `tel:${t.phone.replace(/[^\d+]/g, '')}` }, 'Call') : null)),
  'Add', () => editTeam(null), 'Doctors, pharmacy, therapist, and who to call in an emergency.'));
  root.append(grid);
  root.append(h('section', { class: 'card health-privacy' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, 'Privacy')),
    h('p', { class: 'muted small' }, 'Health locks whenever you leave the tab or the app, and never appears in Search, on Today or by name in notifications. It syncs to your account like the rest of Everyday.'),
    h('div', { class: 'btn-row' }, btn('Change PIN', () => changePin(ctx), 'ghost sm'), btn('Lock now', () => { unlocked = false; ctx.rerender(); }, 'ghost sm'))));
}

function changePin(ctx) {
  let stage = 'old', first = '';
  const holder = h('div', {});
  const dlg = openSheet({ title: 'Change PIN', body: [holder] });
  const draw = () => holder.replaceChildren(pinPad(stage === 'old'
    ? { heading: 'Current PIN', onDone: async p => (await checkPin(p) ? (stage = 'new', setTimeout(draw), true) : 'That\'s not your current PIN.') }
    : stage === 'new'
      ? { heading: 'New PIN', onDone: async p => (WEAK.includes(p) ? 'That one is easy to guess. Try another.' : (first = p, stage = 'again', setTimeout(draw), true)) }
      : { heading: 'New PIN again', onDone: async p => { if (p !== first) { stage = 'new'; setTimeout(draw, 700); return 'Those didn\'t match.'; } await setPin(p); dlg.close(); toast('PIN changed'); return true; } }));
  draw();
}

// ---- forms ------------------------------------------------------------------------------------
function editProfile() {
  openForm({
    title: 'Medical ID', values: profile(),
    fields: [
      { name: 'name', label: 'Full name' },
      { name: 'dob', label: 'Date of birth', type: 'date' },
      { name: 'blood', label: 'Blood type', type: 'select', options: [['', 'Not sure'], 'A+', 'A−', 'B+', 'B−', 'AB+', 'AB−', 'O+', 'O−'] },
      { name: 'height', label: 'Height', placeholder: '5′ 10″' },
      { name: 'weight', label: 'Weight', placeholder: '165 lb' },
      { name: 'insurer', label: 'Insurance', placeholder: 'Provider / plan' },
      { name: 'memberId', label: 'Member ID' },
      { name: 'notes', label: 'Other notes for a doctor', type: 'textarea', rows: 2, placeholder: 'Organ donor, implants, past surgeries…' },
    ],
    onSubmit: v => { store.save('settings', v, PROFILE_ID); },
  });
}
function editCond(c) {
  openForm({
    title: c ? c.name : 'Add a condition', values: c || { status: 'active' },
    fields: [
      { name: 'name', label: 'Condition or ailment', required: true, autofocus: true, placeholder: 'Asthma, migraines, ADHD, sprained ankle…' },
      { name: 'status', label: 'Status', type: 'select', options: [['active', 'Active'], ['managed', 'Managed / under control'], ['resolved', 'Resolved']] },
      { name: 'since', label: 'Since', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 3, placeholder: 'Triggers, what helps, who treats it…' },
    ],
    onSubmit: v => { store.save(C.cond, v, c?.id); },
    onDelete: c ? () => store.remove(c.id) : null,
  });
}
function editMed(m) {
  openForm({
    title: m ? m.name : 'Add a medication', values: m || { when: ['morning'], active: true, start: ymd() },
    fields: [
      { name: 'name', label: 'Name', required: true, autofocus: true, placeholder: 'Ibuprofen, Vitamin D, Zyrtec…' },
      { name: 'dose', label: 'Dose', placeholder: '200 mg, 1 tablet, 2 puffs' },
      { name: 'when', label: 'When you take it', type: 'chips', options: SLOTS.map(([v, l]) => [v, l]) },
      { name: 'asNeeded', label: 'Only as needed (not on a schedule)', type: 'checkbox' },
      { name: 'days', label: 'Only on these days (leave empty for every day)', type: 'weekdays' },
      { name: 'purpose', label: 'What it\'s for', placeholder: 'Allergies, headaches…' },
      { name: 'prescriber', label: 'Prescribed by' },
      { name: 'refill', label: 'Refill by', type: 'date', hint: 'You\'ll see a reminder a week before.' },
      { name: 'start', label: 'Started', type: 'date' },
      { name: 'active', label: 'Still taking it', type: 'checkbox' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 2, placeholder: 'Take with food, side effects…' },
    ],
    onSubmit: v => { if (!v.asNeeded && !v.when.length) v.when = ['morning']; store.save(C.meds, v, m?.id); },
    onDelete: m ? () => store.remove(m.id) : null,
  });
}
function editAllergy(a) {
  openForm({
    title: a ? a.name : 'Add an allergy', values: a || { severity: 'mild' },
    fields: [
      { name: 'name', label: 'Allergic to', required: true, autofocus: true, placeholder: 'Penicillin, peanuts, bees…' },
      { name: 'severity', label: 'How bad', type: 'select', options: [['mild', 'Mild'], ['moderate', 'Moderate'], ['severe', 'Severe (anaphylaxis)']] },
      { name: 'reaction', label: 'Reaction', placeholder: 'Hives, swelling, trouble breathing…' },
    ],
    onSubmit: v => { store.save(C.allergy, v, a?.id); },
    onDelete: a ? () => store.remove(a.id) : null,
  });
}
function editSick(s, defaults = {}) {
  openForm({
    title: s ? s.name || 'Sick' : 'Log being sick', values: s || { start: ymd(), ...defaults },
    fields: [
      { name: 'name', label: 'What is it?', autofocus: !s, placeholder: 'Cold, flu, strep, migraine…', suggestions: ['Cold', 'Flu', 'COVID', 'Strep throat', 'Stomach bug', 'Sinus infection', 'Migraine', 'Allergies'] },
      { name: 'start', label: 'Started', type: 'date', required: true },
      { name: 'end', label: 'Better on (leave empty if still sick)', type: 'date' },
      { name: 'symptoms', label: 'Symptoms', placeholder: 'Fever, cough, sore throat' },
      { name: 'doctor', label: 'Saw a doctor', type: 'checkbox' },
      { name: 'treatment', label: 'What helped', type: 'textarea', rows: 2, placeholder: 'Rest, antibiotics, DayQuil…' },
    ],
    onSubmit: v => { store.save(C.sick, v, s?.id); },
    onDelete: s ? () => store.remove(s.id) : null,
  });
}
function editAppt(a) {
  openForm({
    title: a ? (a.with || 'Appointment') : 'Add an appointment', values: a || { date: addDays(ymd(), 7) },
    fields: [
      { name: 'with', label: 'With', autofocus: !a, placeholder: 'Dr. Patel, dentist, Health & Wellness Center…' },
      { name: 'kind', label: 'Type', suggestions: ['Check-up', 'Dentist', 'Eye doctor', 'Follow-up', 'Specialist', 'Therapy', 'Lab work', 'Physical therapy'] },
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'time', label: 'Time', type: 'time' },
      { name: 'where', label: 'Where' },
      { name: 'notes', label: 'Questions to ask / notes after', type: 'textarea', rows: 3 },
    ],
    onSubmit: v => { store.save(C.appt, v, a?.id); },
    onDelete: a ? () => store.remove(a.id) : null,
  });
}
function editVax(v0) {
  openForm({
    title: v0 ? v0.name : 'Add a vaccine', values: v0 || { date: ymd() },
    fields: [
      { name: 'name', label: 'Vaccine', required: true, autofocus: true, suggestions: ['Flu', 'COVID-19', 'Tetanus (Tdap)', 'Hepatitis B', 'HPV', 'Meningitis', 'MMR', 'Shingles'] },
      { name: 'date', label: 'Got it on', type: 'date' },
      { name: 'next', label: 'Next one due', type: 'date' },
      { name: 'where', label: 'Where' },
    ],
    onSubmit: v => { store.save(C.vax, v, v0?.id); },
    onDelete: v0 ? () => store.remove(v0.id) : null,
  });
}
function editTeam(t) {
  openForm({
    title: t ? t.name : 'Add a contact', values: t || {},
    fields: [
      { name: 'name', label: 'Name', required: true, autofocus: true },
      { name: 'role', label: 'Who they are', suggestions: ['Primary doctor', 'Dentist', 'Pharmacy', 'Therapist', 'Specialist', 'Parent', 'Partner', 'Roommate'] },
      { name: 'phone', label: 'Phone', type: 'tel', inputmode: 'tel' },
      { name: 'emergency', label: 'Emergency contact (shows on your Medical ID)', type: 'checkbox' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 2, placeholder: 'Address, hours, portal login hint…' },
    ],
    onSubmit: v => { store.save(C.team, v, t?.id); },
    onDelete: t ? () => store.remove(t.id) : null,
  });
}
function editMeasure(m, defaults = {}) {
  openForm({
    title: m ? 'Edit reading' : 'Add a reading', values: m || { date: ymd(), kind: 'weight', ...defaults },
    fields: [
      { name: 'kind', label: 'What', type: 'select', options: MEASURES.map(([k, l, u]) => [k, u ? `${l} (${u})` : l]) },
      { name: 'value', label: 'Reading', required: true, autofocus: true, placeholder: '165, 118/76, 7.5…' },
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'note', label: 'Note' },
    ],
    onSubmit: v => { store.save(C.measure, v, m?.id); },
    onDelete: m ? () => store.remove(m.id) : null,
  });
}

/** For the daily reminder: generic lines only, so nothing personal shows on the lock screen. */
export function healthReminderLines(d) {
  const out = [];
  const n = activeMeds().filter(m => scheduledOn(m, d)).reduce((a, m) => a + (m.when || []).length, 0);
  if (n) out.push(`${plural(n, 'medication dose')} to take`);
  if (activeMeds().some(m => m.refill && m.refill >= d && daysBetween(d, m.refill) <= 2)) out.push('A prescription needs refilling soon');
  for (const a of store.list(C.appt)) if (a.date === d) out.push(`Appointment${a.time ? ' at ' + fmtTime(a.time) : ''}`);
  return out;
}

export function render(root, ctx) {
  if (!unlocked) { renderLock(root, ctx); return; }
  root.append(pageHead('Health', { actions: [iconBtn('lock', () => { unlocked = false; ctx.rerender(); }, 'Lock Health')] }));
  root.append(seg([['today', 'Today'], ['trends', 'Trends'], ['info', 'My info']], tab, v => { tab = v; ctx.rerender(); }));
  if (tab === 'trends') renderTrends(root, ctx);
  else if (tab === 'info') renderInfo(root, ctx);
  else renderToday(root, ctx);
  root.append(h('p', { class: 'hint health-foot' }, 'For keeping track, not medical advice. If something feels serious, call your doctor or 911.'));
}

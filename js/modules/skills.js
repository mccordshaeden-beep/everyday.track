// skills.js — a skill tree for real life.
//
// Nodes are abilities you can actually prove ("root a box with no walkthrough"),
// not XP totals. Your Everyday data can push progress along (cyber assignments
// finished in School), but you decide when something is mastered.
// Skills you stop practicing go rusty; a short refresh quest polishes them again.
// Your habit and cleaning badges show up here too, so all progress lives in one place.

import * as store from '../store.js';
import { h, pageHead, card, empty, btn, addBtn, bar, toast, openForm, openSheet, ymd, daysBetween, relDay } from '../ui.js';
import { BRANCHES, NODES } from '../data/skilltree.js';
import { BADGES as HABIT_BADGES } from './habits.js';
import { BADGES as CHORE_BADGES } from './chores.js';

export const id = 'skills';
export const title = 'Skills';
export const glyph = 'skills';

const STATE = 'skills';       // id "skill:<nodeId>" → { node, count, steps: {i: true}, mastered: date, proof, practice: [dates] }
const CUSTOM = 'skillnodes';  // your own nodes: { branch, name, proof, steps (one per line), target, unit, needs, rust }

let branch = 'cyber';

// ---- data -----------------------------------------------------------------------------------

function customNodes() {
  return store.list(CUSTOM).map(c => {
    const steps = String(c.steps || '').split('\n').map(s => s.trim()).filter(Boolean);
    const target = Number(c.target) || 0;
    return {
      id: c.id, custom: true, branch: c.branch || 'cyber', name: c.name, proof: c.proof || '',
      needs: c.needs ? [c.needs] : [],
      goal: steps.length ? { type: 'steps', items: steps } : target ? { type: 'count', target, unit: c.unit || 'times' } : { type: 'once' },
      rust: Number(c.rust) || undefined, refresh: c.rust ? 'Practice it once to polish it up.' : '',
    };
  });
}

function allNodes() {
  const list = [...NODES, ...customNodes()];
  const byId = Object.fromEntries(list.map(n => [n.id, n]));
  const tierOf = (n, seen = new Set()) => {
    if (n.tier) return n.tier;
    if (seen.has(n.id)) return 1;
    seen.add(n.id);
    const ups = (n.needs || []).map(x => byId[x]).filter(Boolean);
    return ups.length ? Math.max(...ups.map(u => tierOf(u, seen))) + 1 : 1;
  };
  for (const n of list) n.tierN = tierOf(n);
  return list;
}

const stateOf = nodeId => store.get('skill:' + nodeId) || {};
const saveState = (nodeId, fields) => store.save(STATE, { node: nodeId, ...fields }, 'skill:' + nodeId);

/** Cyber assignments finished in School (classes whose code or name looks like cyber/security). */
function cyberAssignmentsDone() {
  const ids = new Set(store.list('classes').filter(c => /cybr|cyber|secur|crypt|forens/i.test(`${c.code || ''} ${c.name || ''}`)).map(c => c.id));
  return store.list('tasks').filter(t => t.classId && ids.has(t.classId) && t.done).length;
}

/** { done, total, label } for a node's goal. */
function progress(n) {
  const s = stateOf(n.id);
  const g = n.goal;
  if (g.type === 'steps') {
    const done = g.items.filter((_, i) => s.steps?.[i]).length;
    return { done, total: g.items.length, label: `${done}/${g.items.length} steps` };
  }
  if (g.type === 'count') {
    const done = Math.min(g.target, Number(s.count) || 0);
    return { done, total: g.target, label: `${done}/${g.target} ${g.unit}` };
  }
  if (g.type === 'auto') {
    const done = Math.min(g.target, cyberAssignmentsDone());
    return { done, total: g.target, label: `${done}/${g.target} ${g.unit}` };
  }
  return { done: s.mastered ? 1 : 0, total: 1, label: s.mastered ? 'Done' : 'Milestone' };
}

const lastPractice = s => [s.mastered, ...(s.practice || [])].filter(Boolean).sort().pop() || '';

/** 'mastered' | 'rusty' | 'ready' (recommended steps done) | 'locked' (do the earlier ones first) */
function status(n, byId) {
  const s = stateOf(n.id);
  if (s.mastered) {
    const last = lastPractice(s);
    return n.rust && last && daysBetween(last, ymd()) > n.rust ? 'rusty' : 'mastered';
  }
  const ups = (n.needs || []).filter(x => byId[x]);
  return ups.every(x => stateOf(x).mastered) ? 'ready' : 'locked';
}

const STATUS_WORD = { mastered: 'Mastered', rusty: 'Rusty', ready: 'Ready', locked: 'Do earlier skills first' };

// ---- actions --------------------------------------------------------------------------------

function master(n) {
  openForm({
    title: `Master: ${n.name}`,
    note: n.proof,
    submitLabel: 'Mark mastered',
    fields: [{ name: 'proof', label: 'Proof (optional)', type: 'textarea', rows: 2, placeholder: 'Link to a write-up, score, cert ID, or a note to future you' }],
    values: { proof: stateOf(n.id).proof || '' },
    onSubmit: v => {
      saveState(n.id, { mastered: ymd(), proof: v.proof || '' });
      setTimeout(() => { celebrate(); toast(`Skill mastered: ${n.name}`); }, 300);
    },
  });
}

function practice(n) {
  const s = stateOf(n.id);
  const today = ymd();
  if ((s.practice || []).includes(today)) { toast('Already logged practice today'); return; }
  saveState(n.id, { practice: [...(s.practice || []), today].slice(-60) });
  toast(s.mastered ? `${n.name} polished up` : 'Practice logged');
}

function editCustom(c) {
  const nodes = allNodes().filter(n => n.branch === branch && n.id !== c?.id);
  openForm({
    title: c ? 'Edit skill' : 'Add your own skill',
    values: c || { branch },
    note: c ? null : 'Make it something you can prove you can do, not just "learn X".',
    fields: [
      { name: 'name', label: 'Skill', required: true, autofocus: true, placeholder: 'e.g. Pass a Bash scripting challenge' },
      { name: 'proof', label: 'What counts as mastered?', type: 'textarea', rows: 2 },
      { name: 'needs', label: 'Do this first', type: 'select', options: [['', 'Nothing'], ...nodes.map(n => [n.id, n.name])] },
      { name: 'steps', label: 'Steps (one per line)', type: 'textarea', rows: 4, hint: 'Leave empty to use a counter instead' },
      { name: 'target', label: 'Or count to', type: 'number', inputmode: 'numeric', placeholder: 'e.g. 10' },
      { name: 'unit', label: 'Counting what?', placeholder: 'labs, sessions, flags…' },
      { name: 'rust', label: 'Goes rusty after (days)', type: 'number', inputmode: 'numeric', placeholder: 'Leave empty if it never rusts' },
    ],
    onSubmit: v => { store.save(CUSTOM, { ...v, branch: c?.branch || branch }, c?.id); },
    onDelete: c ? () => { store.remove(c.id); const st = store.get('skill:' + c.id); if (st) store.remove('skill:' + c.id); } : null,
  });
}

// ---- node sheet -----------------------------------------------------------------------------

function openNode(n) {
  let dlg;
  const refresh = () => dlg?.querySelector('.sheet-body')?.replaceChildren(...nodeBody(n, refresh, () => dlg.close()));
  dlg = openSheet({ title: n.name, body: [] });
  refresh();
}

function nodeBody(n, refresh, close) {
  const byId = Object.fromEntries(allNodes().map(x => [x.id, x]));
  const s = stateOf(n.id);
  const st = status(n, byId);
  const p = progress(n);
  const out = [];
  const act = fn => () => { fn(); refresh(); };

  out.push(h('div', { class: `skill-status st-${st}` }, STATUS_WORD[st]));
  out.push(h('p', { class: 'skill-proof' }, n.proof));

  const ups = (n.needs || []).map(x => byId[x]).filter(Boolean);
  if (ups.length) {
    out.push(h('p', { class: 'hint' }, 'Builds on: ', ups.map((u, i) => [i ? ', ' : '', h('b', {}, u.name), stateOf(u.id).mastered ? ' ✓' : ''])));
  }

  // progress
  const g = n.goal;
  if (g.type === 'steps') {
    out.push(h('div', { class: 'checklist skill-steps' }, g.items.map((txt, i) => {
      const on = !!s.steps?.[i];
      return h('button', { type: 'button', class: 'step' + (on ? ' on' : ''), onclick: act(() => saveState(n.id, { steps: { ...(s.steps || {}), [i]: !on } })) },
        h('span', { class: 'step-box' }), h('span', {}, txt));
    })));
  } else if (g.type === 'count') {
    const c = Number(s.count) || 0;
    out.push(h('div', { class: 'skill-counter' },
      h('button', { type: 'button', class: 'btn', 'aria-label': 'Minus one', disabled: c <= 0, onclick: act(() => saveState(n.id, { count: Math.max(0, c - 1) })) }, '−'),
      h('div', {}, h('b', {}, c), h('span', {}, ` / ${g.target} ${g.unit}`)),
      h('button', { type: 'button', class: 'btn primary', 'aria-label': 'Plus one', onclick: act(() => saveState(n.id, { count: c + 1, practice: [...new Set([...(s.practice || []), ymd()])].slice(-60) })) }, '+')));
  } else if (g.type === 'auto') {
    out.push(bar(p.done, p.total), h('p', { class: 'hint' }, `${p.label}. Counted from School: check off assignments in your cyber classes and this moves by itself.`));
  }

  // rust / practice
  if (s.mastered) {
    const last = lastPractice(s);
    out.push(h('p', { class: 'hint' }, `Mastered ${relDay(s.mastered)}${last && last !== s.mastered ? ` · last practiced ${relDay(last)}` : ''}${n.rust ? ` · rusts after ${n.rust} days without practice` : ''}`));
    if (s.proof) out.push(h('p', { class: 'skill-proofnote' }, s.proof));
    if (st === 'rusty' && n.refresh) out.push(h('div', { class: 'skill-refresh' }, h('b', {}, 'Refresh quest: '), n.refresh));
  }

  // buttons
  const done = p.done >= p.total;
  const actions = [];
  if (!s.mastered) {
    if (g.type === 'once' || done) actions.push(btn(g.type === 'once' ? 'I did it' : 'Mark mastered', () => { close(); master(n); }, 'primary'));
    else actions.push(h('p', { class: 'hint' }, `Finish the ${g.type === 'steps' ? 'steps' : 'count'} above to master it.`));
    if (g.type === 'steps' || g.type === 'once') actions.push(btn('Log practice', act(() => practice(n))));
  } else {
    if (n.rust) actions.push(btn(st === 'rusty' ? 'I did the refresh' : 'Log practice', act(() => practice(n)), st === 'rusty' ? 'primary' : ''));
    actions.push(btn('Not mastered', act(() => saveState(n.id, { mastered: '' })), 'ghost'));
  }
  if (n.custom) actions.push(btn('Edit', () => { close(); editCustom(store.get(n.id)); }, 'ghost'));
  out.push(h('div', { class: 'btn-row' }, actions));
  return out;
}

// ---- tree -----------------------------------------------------------------------------------

function tile(n, byId) {
  const st = status(n, byId);
  const p = progress(n);
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return h('button', { type: 'button', class: `skill-node st-${st}`, 'data-node': n.id, onclick: () => openNode(n) },
    h('span', { class: 'skill-name' }, n.name),
    st === 'mastered' || st === 'rusty'
      ? h('span', { class: 'skill-sub' }, STATUS_WORD[st])
      : [h('span', { class: 'skill-mini' }, h('span', { style: { width: pct + '%' } })), h('span', { class: 'skill-sub' }, n.goal.type === 'once' ? 'Milestone' : `${pct}%`)]);
}

function treeView(nodes, byId) {
  const tiers = [...new Set(nodes.map(n => n.tierN))].sort((a, b) => a - b);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'skill-lines');
  svg.setAttribute('aria-hidden', 'true');
  const wrap = h('div', { class: 'skill-tree' }, svg,
    tiers.map(t => h('div', { class: 'skill-tier' }, nodes.filter(n => n.tierN === t).map(n => tile(n, byId)))));

  // Lines from each skill up to the ones it builds on. Drawn after layout, redrawn on resize.
  const draw = () => {
    if (!wrap.isConnected) return;
    const box = wrap.getBoundingClientRect();
    svg.setAttribute('width', box.width); svg.setAttribute('height', box.height);
    svg.replaceChildren();
    for (const n of nodes) {
      const el = wrap.querySelector(`[data-node="${n.id}"]`);
      for (const up of n.needs || []) {
        const from = wrap.querySelector(`[data-node="${up}"]`);
        if (!el || !from) continue;
        const a = from.getBoundingClientRect(), b = el.getBoundingClientRect();
        const x1 = a.left + a.width / 2 - box.left, y1 = a.bottom - box.top;
        const x2 = b.left + b.width / 2 - box.left, y2 = b.top - box.top;
        const my = (y1 + y2) / 2;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`);
        path.setAttribute('class', stateOf(up).mastered ? 'lit' : '');
        svg.append(path);
      }
    }
  };
  requestAnimationFrame(() => requestAnimationFrame(draw));
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => { if (!wrap.isConnected) ro.disconnect(); else draw(); });
    ro.observe(wrap);
  }
  return wrap;
}

// ---- trophy shelf ---------------------------------------------------------------------------

function trophies(nodes) {
  const habitGot = store.get('settings:habitstats')?.unlocked || {};
  const choreGot = store.get('settings:chorestats')?.unlocked || {};
  const items = [
    ...nodes.map(n => ({ key: 's' + n.id, emoji: '◆', skill: true, name: n.name, got: stateOf(n.id).mastered, how: n.proof, from: 'Skills' })),
    ...HABIT_BADGES.map(b => ({ key: 'h' + b.id, emoji: b.emoji, name: b.name, got: habitGot[b.id], how: b.how, from: 'Habits' })),
    ...CHORE_BADGES.map(b => ({ key: 'c' + b.id, emoji: b.emoji, name: b.name, got: choreGot[b.id], how: b.how, from: 'Cleaning' })),
  ];
  const got = items.filter(i => i.got).sort((a, b) => String(b.got).localeCompare(String(a.got)));
  const left = items.filter(i => !i.got);
  const shelf = list => h('div', { class: 'badges' }, list.map(i =>
    h('button', { type: 'button', class: 'badge' + (i.got ? ' got' : ''), onclick: () => toast(i.got ? `${i.name} (${i.from}): earned ${relDay(i.got)}` : `${i.from}: ${i.how}`) },
      h('span', { class: 'badge-emoji' + (i.skill ? ' skill-gem' : '') }, i.got || i.skill ? i.emoji : '🔒'), h('span', { class: 'badge-name' }, i.name))));
  return card(`Trophy shelf · ${got.length}/${items.length}`, {},
    got.length ? shelf(got) : empty('Master a skill or earn a habit or cleaning badge and it lands here.'),
    left.length ? h('details', { class: 'more-ideas' }, h('summary', {}, `Still to earn (${left.length})`), shelf(left)) : null);
}

// ---- page -----------------------------------------------------------------------------------

export function render(root) {
  const all = allNodes();
  const byId = Object.fromEntries(all.map(n => [n.id, n]));
  const nodes = all.filter(n => n.branch === branch);
  const b = BRANCHES.find(x => x.id === branch) || BRANCHES[0];
  const sts = Object.fromEntries(nodes.map(n => [n.id, status(n, byId)]));
  const mastered = nodes.filter(n => ['mastered', 'rusty'].includes(sts[n.id])).length;
  const rusty = nodes.filter(n => sts[n.id] === 'rusty');

  root.append(pageHead(title, { eyebrow: b.name, actions: [addBtn('Skill', () => editCustom(null))] }));

  // summary ring
  const pct = nodes.length ? mastered / nodes.length : 0;
  const C = 2 * Math.PI * 40;
  const ring = h('div', { class: 'ring-wrap' });
  ring.innerHTML = `<svg class="ring" viewBox="0 0 92 92"><circle class="ring-bg" cx="46" cy="46" r="40"/><circle class="ring-fg" cx="46" cy="46" r="40" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}"/></svg>`;
  ring.append(h('div', { class: 'ring-num' }, h('b', {}, mastered), h('span', {}, `/${nodes.length}`)));
  root.append(h('section', { class: 'card skill-hero' }, ring,
    h('div', {}, h('h2', {}, b.name), h('p', { class: 'hint' }, b.blurb),
      h('p', { class: 'hint' }, rusty.length ? `${rusty.length} skill${rusty.length > 1 ? 's are' : ' is'} getting rusty.` : mastered ? 'Nothing rusty. Nice.' : 'Tap a skill to see what mastering it means.'))));

  // what to do next
  const next = nodes.filter(n => sts[n.id] === 'ready')
    .map(n => ({ n, p: progress(n) }))
    .sort((a, b) => (b.p.done / b.p.total) - (a.p.done / a.p.total) || a.n.tierN - b.n.tierN)
    .slice(0, 3);
  const row = (n, sub, cls = '') => h('div', { class: 'row', onclick: () => openNode(n) },
    h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, n.name), h('div', { class: `row-sub ${cls}` }, sub)));
  const nextCard = card('Up next', {},
    rusty.map(n => row(n, `Rusty: ${n.refresh || 'practice it once'}`, 'skill-rusty-text')),
    next.map(({ n, p }) => row(n, p.label)),
    !rusty.length && !next.length ? empty(mastered === nodes.length ? 'Whole branch mastered.' : 'Finish the skills above these first.') : null);

  root.append(h('div', { class: 'grid' }, nextCard));
  root.append(card('Skill tree', {}, h('p', { class: 'hint skill-legend' },
    h('span', { class: 'sk-lg st-mastered' }), 'Mastered ', h('span', { class: 'sk-lg st-ready' }), 'Ready ', h('span', { class: 'sk-lg st-rusty' }), 'Rusty ', h('span', { class: 'sk-lg st-locked' }), 'Later'),
    treeView(nodes, byId)));
  root.append(trophies(nodes));
}

// ---- celebrate ------------------------------------------------------------------------------
function celebrate() {
  const layer = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  const bits = ['◆', '✦', '★', '✧'];
  for (let i = 0; i < 24; i++) {
    layer.append(h('span', { style: { left: Math.random() * 100 + '%', animationDelay: Math.random() * 0.4 + 's', fontSize: 14 + Math.random() * 14 + 'px', color: 'var(--accent)' } }, bits[i % bits.length]));
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 2200);
}

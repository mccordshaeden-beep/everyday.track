// buylater.js — things you want to buy someday, kept apart from the grocery list.
//
// Each item: { item, link, price, category, status, added, notes }
//   price is free text so a range like "$9.90–$39.90 each" fits.
//   status: Want (default) → Bought / Skipped.
// Quick add: paste a link and it saves straight away; if you're signed in, the page's
// name and price are filled in a moment later (from the recipes function's 'link' action).
import * as store from '../store.js';
import { h, pageHead, empty, addBtn, btn, seg, openForm, toast, ymd, relDay } from '../ui.js';
import { callFunction, getStatus } from '../sync.js';

export const id = 'buylater';
export const title = 'Buy later';
export const glyph = 'cart';

const COL = 'buylater';
export const CATEGORIES = ['Tech', 'Kitchen', 'Clothes', 'Home', 'Fun', 'Gifts', 'Other'];
export const STATUSES = ['Want', 'Bought', 'Skipped'];

let status = 'Want';
let category = 'All';
export function setTab(t) { if (STATUSES.includes(t) || t === 'All') status = t; }

const items = () => store.list(COL);
const siteOf = link => { try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return ''; } };
const isLink = s => /^https?:\/\/\S+$/i.test(s.trim()) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(s.trim());
const withScheme = s => (/^https?:\/\//i.test(s.trim()) ? s.trim() : `https://${s.trim()}`);
const nameFromSite = site => site.split('.').slice(-2, -1)[0]?.replace(/[-_]/g, ' ').replace(/(^|\s)\S/g, c => c.toUpperCase()) || site;
/** Lowest number in a price like "$9.90–$39.90 each" (for totals). */
const lowPrice = p => { const m = String(p || '').replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : 0; };
const usd = n => n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: n % 1 ? 2 : 0 });

const GUESS = [
  ['Tech', /cable|charger|charging|usb|phone|laptop|keyboard|mouse|monitor|headphone|earbud|airpod|speaker|ipad|tablet|camera|ssd|router|watch|gpu|console/i],
  ['Kitchen', /pan|pot|knife|kitchen|blender|mug|cup|plate|bowl|skillet|air fryer|coffee|kettle|spatula|cookware/i],
  ['Clothes', /shirt|hoodie|jacket|pants|jeans|shoe|sneaker|boot|sock|hat|dress|coat|sweater|shorts/i],
  ['Home', /lamp|rug|chair|desk|shelf|pillow|blanket|sheet|towel|curtain|mattress|plant|organizer|storage/i],
  ['Fun', /game|lego|puzzle|book|ticket|board game|toy|figure|card/i],
  ['Gifts', /gift|for mom|for dad|present/i],
];
const guessCategory = text => GUESS.find(([, re]) => re.test(text))?.[0] || 'Other';

export function edit(it, defaults = {}) {
  openForm({
    title: it ? it.item : 'Add to Buy later',
    values: it || { status: 'Want', category: 'Other', added: ymd(), ...defaults },
    fields: [
      { name: 'item', label: 'Item', required: true, autofocus: !it, placeholder: 'What is it?' },
      { name: 'link', label: 'Link', type: 'url', placeholder: 'https://…' },
      { name: 'price', label: 'Price', placeholder: '$25, or $9.90–$39.90 each' },
      { name: 'category', label: 'Category', type: 'select', options: CATEGORIES },
      { name: 'status', label: 'Status', type: 'select', options: STATUSES },
      { name: 'added', label: 'Date added', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 2, placeholder: 'Size, color, why you want it…' },
    ],
    onSubmit: v => {
      if (v.link) v.link = withScheme(v.link);
      if (it && v.status !== it.status) v.statusOn = ymd();
      store.save(COL, v, it?.id);
    },
    onDelete: it ? () => store.remove(it.id) : null,
  });
}

/** Paste a link (or type a name) → saved right away. Name and price fill in when the page can be read. */
export function quickAdd(text) {
  text = text.trim();
  if (!text) return null;
  if (!isLink(text)) {
    const nid = store.save(COL, { item: text, status: 'Want', category: guessCategory(text), added: ymd() });
    toast('Saved to Buy later');
    return nid;
  }
  const link = withScheme(text);
  const site = siteOf(link);
  const placeholder = nameFromSite(site);
  const nid = store.save(COL, { item: placeholder, link, status: 'Want', category: 'Other', added: ymd(), auto: true });
  if (!getStatus().user) { toast('Saved. Tap it to add a name and price.'); return nid; }
  toast('Saved. Getting the name and price…');
  callFunction('recipes', { action: 'link', url: link })
    .then(({ info }) => {
      const cur = store.get(nid);
      if (!cur || !cur.auto) return; // you already edited it
      store.save(COL, {
        item: info.title || placeholder,
        price: cur.price || info.price || '',
        category: guessCategory(`${info.title} ${site}`),
        image: info.image || '',
        auto: false,
      }, nid);
    })
    .catch(() => { if (store.get(nid)?.auto) store.save(COL, { auto: false }, nid); });
  return nid;
}

function row(it) {
  const site = siteOf(it.link);
  const setStatus = s => () => { store.save(COL, { status: s, statusOn: ymd() }, it.id); toast(s === 'Bought' ? 'Marked bought' : s === 'Skipped' ? 'Skipped' : 'Back on the list'); };
  return h('div', { class: 'row bl-row' },
    h('div', { class: 'row-main', onclick: () => edit(it) },
      h('div', { class: 'row-title' }, it.item),
      h('div', { class: 'row-meta' },
        h('span', { class: 'tag' }, it.category || 'Other'),
        h('span', { class: 'row-sub' }, [site, it.added && `added ${relDay(it.added).toLowerCase()}`].filter(Boolean).join(' · '))),
      it.notes ? h('div', { class: 'row-sub bl-note' }, it.notes) : null),
    h('div', { class: 'bl-side' },
      it.price ? h('span', { class: 'bl-price' }, it.price) : null,
      h('span', { class: 'bl-actions' },
        it.link ? h('a', { class: 'btn ghost sm', href: it.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open') : null,
        it.status === 'Want'
          ? [btn('Bought', setStatus('Bought'), 'ghost sm'), btn('Skip', setStatus('Skipped'), 'ghost sm')]
          : btn('Want again', setStatus('Want'), 'ghost sm'))));
}

export function render(root, ctx) {
  root.append(pageHead(title, { actions: [addBtn('Add', () => edit(null))] }));
  const input = h('input', { type: 'text', inputmode: 'url', placeholder: 'Paste a link to save it', 'aria-label': 'Paste a link or type an item', 'data-fk': 'bl-quick', enterkeyhint: 'done', autocomplete: 'off' });
  root.append(h('form', { class: 'quick', onsubmit: e => { e.preventDefault(); if (quickAdd(input.value)) { input.value = ''; status = 'Want'; ctx.rerender(); } } },
    input, h('button', { type: 'submit', class: 'btn primary' }, 'Save')));

  const all = items();
  root.append(seg([...STATUSES, 'All'].map(s => [s, s === 'All' ? 'All' : `${s}${all.filter(x => (x.status || 'Want') === s).length ? ` (${all.filter(x => (x.status || 'Want') === s).length})` : ''}`]), status, v => { status = v; ctx.rerender(); }));
  const usedCats = CATEGORIES.filter(c => all.some(x => (x.category || 'Other') === c));
  if (usedCats.length > 1) root.append(h('div', { class: 'chip-row' }, ['All', ...usedCats].map(c =>
    h('button', { type: 'button', class: 'chip' + (category === c ? ' on' : ''), 'aria-pressed': String(category === c), onclick: () => { category = c; ctx.rerender(); } }, c))));

  const list = all
    .filter(x => status === 'All' || (x.status || 'Want') === status)
    .filter(x => category === 'All' || (x.category || 'Other') === category)
    .sort((a, b) => (b.added || '').localeCompare(a.added || '') || (b.created || '').localeCompare(a.created || ''));
  if (status === 'Want' && list.length) {
    const total = list.reduce((s, x) => s + lowPrice(x.price), 0);
    root.append(h('p', { class: 'muted small bl-sum' }, `${list.length} item${list.length === 1 ? '' : 's'}${total ? ` · at least ${usd(total)} in all` : ''}`));
  }
  root.append(h('section', { class: 'card bl-list' },
    list.length ? list.map(row)
      : empty(status === 'Want' ? 'Nothing here yet. Paste a link above to save something for later.' : `Nothing marked ${status.toLowerCase()} yet.`)));
  root.append(h('p', { class: 'hint' }, 'Groceries live in Food → Shopping. This list is for everything else.'));
}

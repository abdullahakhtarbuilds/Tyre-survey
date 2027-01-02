const $ = id => document.getElementById(id);
let db, records = [], cat = 'TBR', coords = '', editing = null, forms = [];
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; } };
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} };
let custom = { TBR: [], PCR: [], ...load('types', {}) };
let layouts = load('layouts', {});
let formNames = load('formNames', {});
let saved = { areas: [], transporters: {}, ...load('lists', {}) };

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const today = () => new Date().toLocaleDateString('en-CA');
const low = v => String(v || '').trim().toLowerCase();

function open() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('tyreSurvey', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('v', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
function tx(mode, fn, base = db, store = 'v') {
  return new Promise((ok, no) => {
    const t = base.transaction(store, mode), req = fn(t.objectStore(store));
    t.oncomplete = () => ok(req && req.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}

// Same naam chhote bare harf mein ek hi gina jata hai
const names = a => {
  const m = new Map();
  for (const v of a.filter(Boolean)) if (!m.has(String(v).toLowerCase())) m.set(String(v).toLowerCase(), String(v));
  return [...m.values()];
};
const options = a => a.map(v => `<option value="${esc(v)}">`).join('');

function addChip(box, label, action) {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = label; b.onclick = action;
  $(box).append(b);
}
// Purane button wahi rehte hain, taake tap karte waqt button ghayab na ho
function chips(box, values, current, action) {
  const el = typeof box === 'string' ? $(box) : box;
  const old = new Map([...el.children].map(b => [b.dataset.v, b]));
  for (const v of values) {
    const b = old.get(v) || Object.assign(document.createElement('button'), { type: 'button', textContent: v || 'Koi nahi' });
    old.delete(v);
    b.dataset.v = v;
    b.setAttribute('translate', v ? 'no' : 'yes');
    b.className = low(v) === low(current) ? 'on' : '';
    b.onclick = () => action(v);
    el.append(b);
  }
  old.forEach(b => b.remove());
}

// ---- Tyre forms ----
const DEFAULT = { TBR: { wheels: 6, front: 2, ff: 1, rf: 2 }, PCR: { wheels: 4, front: 2, ff: 1, rf: 1 } };
const FIELDS = [['size', 'Size'], ['brand', 'Brand'], ['pattern', 'Pattern'], ['li', 'Load index']];
const EXTRA = [['ply', 'Ply rating'], ['ss', 'Speed symbol'], ['cond', 'Condition'], ['tread', 'Tread depth (mm)'], ['price', 'Price (Rs)']];
const EXTRA_KEYS = EXTRA.map(x => x[0]);
const CONDITIONS = ['New', 'Good', 'Average', 'Worn', 'Damaged'];
// Brand ki spelling ek hi rahe: "ling long" bhi Linglong gina jata hai
const BRANDS = ['Linglong', 'Roadone', 'Aeolus', 'Jinaxin'];
const plain = v => String(v || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const brandList = a => {
  const m = new Map();
  for (const v of a.filter(Boolean)) if (!m.has(plain(v) || v)) m.set(plain(v) || v, String(v));
  return [...m.values()];
};
function brandName(v) {
  const text = String(v || '').trim(), key = plain(text);
  if (!key) return text;
  return BRANDS.find(b => plain(b) === key) || records.flatMap(formsOf).map(f => f.brand).find(b => plain(b) === key) || text;
}
let layout = { ...DEFAULT.TBR };
const typeKey = (c, type) => c + '|' + low(type);

// Purane record (front/rear/right) bhi naye form ki tarah parhe jate hain
function formsOf(r) {
  if (r.forms) return r.forms;
  const split = Boolean(r.right);
  return [['front', 'Front'], ['rear', split ? 'Rear Left' : 'Rear'], ['right', 'Rear Right']]
    .filter(([side]) => r[side]).map(([side, def]) => ({
      ...r[side], pos: side === 'front' ? 'front' : 'rear', def,
      name: r.cat === 'TBR' && side === 'rear' && !split ? def : formNames[r.cat + side] || def
    }));
}
function fix(l) {
  const wheels = Math.max(1, l.wheels), front = Math.min(l.front, wheels), rear = wheels - front;
  return { wheels, front, ff: front ? Math.min(Math.max(l.ff, 1), front) : 0, rf: rear ? Math.min(Math.max(l.rf, 1), rear) : 0 };
}
const lastOf = (c, type) => records.filter(r => r.cat === c && low(r.type) === low(type)).pop();
function layoutOf(c, type) {
  if (layouts[typeKey(c, type)]) return fix(layouts[typeKey(c, type)]);
  const last = lastOf(c, type);
  if (!last) return { ...DEFAULT[c] };
  const all = formsOf(last), sum = list => list.reduce((s, f) => s + (Number(f.qty) || 0), 0);
  const front = all.filter(f => f.pos === 'front');
  return fix({ wheels: sum(all), front: sum(front), ff: front.length, rf: all.length - front.length });
}
// Har form ka naam aur tyre quantity
function specs(l) {
  const part = (pos, base, tyres, n) => Array.from({ length: n }, (_, i) => ({
    pos,
    def: n === 1 ? base : n === 2 ? base + [' Left', ' Right'][i]
      : n % 2 === 0 ? `${base} Axle ${(i >> 1) + 1} ${i % 2 ? 'Right' : 'Left'}` : `${base} ${i + 1}`,
    qty: String(Math.floor(tyres / n) + (i < tyres % n ? 1 : 0))
  }));
  return [...part('front', 'Front', l.front, l.ff), ...part('rear', 'Rear', l.wheels - l.front, l.rf)];
}
function nameFor(c, type, def) {
  const old = { Front: 'front', 'Rear Left': 'rear', 'Rear Right': 'right', Rear: c === 'PCR' ? 'rear' : '' }[def];
  return formNames[typeKey(c, type) + '|' + def] || (old && formNames[c + old]) || def;
}
function positions(f, n) {
  const side = f.pos === 'rear' && /(Left|Right)$/.exec(f.def)?.[1];
  if (side && n > 1) {
    const pair = side === 'Left' ? ['Bahar', 'Andar'] : ['Andar', 'Bahar'];
    return Array.from({ length: n }, (_, i) => (n > 2 ? `Axle ${(i >> 1) + 1} ` : '') + pair[i % 2]);
  }
  if (n === 2) return ['Left', 'Right'];
  if (f.pos === 'rear' && n && n % 4 === 0) return Array.from({ length: n }, (_, i) =>
    (n > 4 ? `Axle ${(i >> 2) + 1} ` : '') + ['Left bahar', 'Left andar', 'Right andar', 'Right bahar'][i % 4]);
  return Array.from({ length: n }, (_, i) => 'Tyre ' + (i + 1));
}

const box = i => $('forms').children[i];
const inp = (i, k) => box(i).querySelector(`[data-f="${k}"]`);
const act = (i, name) => box(i).querySelector(`[data-act="${name}"]`);
const mixEl = i => box(i).querySelector('[data-mix]');
const qtyOf = i => Math.min(40, Math.max(0, parseInt(inp(i, 'qty').value, 10) || 0));
const readMix = i => [...mixEl(i).querySelectorAll('input')].map(x => x.value.trim());
function drawMix(i, values = readMix(i)) {
  mixEl(i).innerHTML = positions(forms[i], qtyOf(i)).map((p, k) =>
    `<label>${p}</label><input list="dlBrand" placeholder="Upar wala brand" value="${esc(values[k] || '')}">`).join('');
}
function setInput(i, k, value) {
  const el = inp(i, k);
  if (!el) return;
  el.value = el.dataset.done = value ?? '';
  if (k === 'size') el.dataset.prev = el.value;
}
function buildForms(list) {
  forms = list;
  $('forms').innerHTML = list.map((f, i) => `<fieldset data-i="${i}">
    <legend><span class="fName"></span> <button type="button" data-act="rename">✏️ Naam</button></legend>
    ${i ? '<button type="button" data-act="copyPrev" style="margin-top:8px"></button>' : ''}
    <label>Tyre Quantity</label><input data-f="qty" type="number" min="0" max="40" inputmode="numeric">
    ${FIELDS.map(([k, label]) => `<label>${label}</label><input data-f="${k}"><div class="chips" data-chips="${k}"></div>`).join('')}
    <details${EXTRA_KEYS.some(k => f[k]) ? ' open' : ''}><summary>Aur detail (ply, condition, tread...)</summary>
    ${EXTRA.filter(([k]) => k !== 'price' || cat === 'PCR' || f.price).map(([k, label]) => `<label>${label}</label>` + (k === 'cond'
      ? `<select data-f="cond"><option value="">Nahi likha</option>${CONDITIONS.map(c => `<option value="${c}">${c}</option>`).join('')}</select>`
      : `<input data-f="${k}"${k === 'tread' || k === 'price' ? ' type="number" min="0" step="any" inputmode="decimal"' : ''}>`) +
      (k === 'ply' || k === 'ss' ? `<div class="chips" data-chips="${k}"></div>` : '')).join('')}
    </details>
    <button type="button" data-act="mix" style="margin-top:10px"></button><div data-mix hidden></div>
    ${!i && list.length > 1 ? '<button type="button" data-act="copyAll" style="margin-top:8px"></button>' : ''}
  </fieldset>`).join('');
  list.forEach((f, i) => {
    for (const k of ['qty', 'size', 'brand', 'pattern', 'li', ...EXTRA_KEYS]) setInput(i, k, f[k]);
    if (f.mix) { mixEl(i).hidden = false; drawMix(i, f.mix); }
  });
  drawTitles();
}
function readForm(i) {
  const { pos, def, name } = forms[i];
  const t = {
    pos, def, name,
    qty: inp(i, 'qty').value,
    size: inp(i, 'size').value.trim().toUpperCase(),
    brand: brandName(inp(i, 'brand').value),
    pattern: inp(i, 'pattern').value.trim().toUpperCase(),
    li: inp(i, 'li').value.trim()
  };
  for (const k of EXTRA_KEYS) {
    const v = inp(i, k)?.value.trim();
    if (v) t[k] = k === 'ply' || k === 'ss' ? v.toUpperCase() : v;
  }
  const mix = readMix(i).map(brandName);
  if (mix.some(Boolean)) t.mix = mix;
  return t;
}
const current = () => Object.fromEntries(forms.map((f, i) => [f.def, readForm(i)]));
// Shift ki setting ke hisaab se form banana. Size pichli gaari se aa jata hai.
function setForms(typed = {}) {
  const type = $('type').value, last = type && lastOf(cat, type), before = last ? formsOf(last) : [];
  buildForms(type ? specs(layout).map(s => {
    const same = before.find(f => f.def === s.def) || before.find(f => f.pos === s.pos);
    const t = typed[s.def];
    return { ...s, name: nameFor(cat, type, s.def), size: same?.size || '',
      ...(t && Object.fromEntries(['size', 'brand', 'pattern', 'li', 'mix', ...EXTRA_KEYS].map(k => [k, t[k]]))) };
  }) : []);
}
function drawDiagram() {
  const sum = pos => forms.reduce((s, f, i) => f.pos === pos ? s + qtyOf(i) : s, 0);
  const front = sum('front'), rear = sum('rear');
  const rearForms = forms.map((f, i) => f.pos === 'rear' ? qtyOf(i) : null).filter(q => q !== null);
  const per = rear <= 2 || (rearForms.length > 1 && rearForms.every(q => q === 1)) ? 1 : 2;
  const axle = n => `<div class="axle"><span>${'<i></i>'.repeat(Math.ceil(n / 2))}</span><b></b><span>${'<i></i>'.repeat(Math.floor(n / 2))}</span></div>`;
  let html = '';
  for (let i = 0; i < front; i += 2) html += axle(Math.min(2, front - i));
  for (let i = 0; i < rear; i += 2 * per) html += axle(Math.min(2 * per, rear - i));
  $('diagram').innerHTML = forms.length
    ? html + forms.map((f, i) => esc(f.name) + ' ' + qtyOf(i)).join(' · ') + ' · Kul ' + (front + rear) + ' tyre' : '';
}
function drawTitles() {
  forms.forEach((f, i) => {
    box(i).querySelector('.fName').textContent = `${f.name} — ${qtyOf(i)} tyre`;
    if (i) act(i, 'copyPrev').textContent = `⬆️ ${forms[i - 1].name} wali detail yahan copy karein`;
    const mixOpen = !mixEl(i).hidden;
    act(i, 'mix').textContent = mixOpen ? 'Sab ek hi brand' : 'Koi tyre alag brand ka hai?';
    act(i, 'mix').hidden = !mixOpen && qtyOf(i) < 2;
  });
  if (forms.length > 1) act(0, 'copyAll').textContent = `⬇️ ${forms[0].name} wali detail sab mein copy karein`;
  drawDiagram();
}
// Pehle form ka size likhein to agle forms mein bhi wahi aa jata hai
function follow(i) {
  const el = inp(i, 'size'), next = i + 1 < forms.length ? inp(i + 1, 'size') : null;
  if (next && (!next.value || next.value === el.dataset.prev)) { next.value = el.value; follow(i + 1); }
  el.dataset.prev = el.value;
}
function copyForm(from, to) {
  for (const k of [...FIELDS.map(x => x[0]), ...EXTRA_KEYS]) if (inp(from, k)) setInput(to, k, inp(from, k).value);
}
$('forms').addEventListener('input', e => {
  const k = e.target.dataset.f;
  if (!k) return;
  const i = Number(e.target.closest('fieldset').dataset.i);
  if (k === 'size') follow(i);
  if (k === 'qty') { if (!mixEl(i).hidden) drawMix(i); drawTitles(); }
});
// Likhna mukammal ho to woh button ban jata hai (thori der baad, taake tap zaya na ho)
$('forms').addEventListener('change', e => {
  if (!e.target.dataset.f) return;
  if (e.target.dataset.f === 'brand') e.target.value = brandName(e.target.value);
  for (const el of $('forms').querySelectorAll('input[data-f]')) el.dataset.done = el.value;
  setTimeout(paint, 300);
});
$('forms').onclick = e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const i = Number(b.closest('fieldset').dataset.i), f = forms[i];
  if (b.dataset.act === 'rename') {
    const name = prompt('Is form ka naam likhein', f.name);
    if (name === null) return;
    const key = typeKey(cat, $('type').value) + '|' + f.def;
    if (name.trim()) formNames[key] = name.trim(); else delete formNames[key];
    keep('formNames', formNames);
    f.name = name.trim() || f.def;
  } else if (b.dataset.act === 'copyPrev') copyForm(i - 1, i);
  else if (b.dataset.act === 'copyAll') forms.forEach((_, k) => { if (k) copyForm(0, k); });
  else {
    mixEl(i).hidden = !mixEl(i).hidden;
    if (mixEl(i).hidden) mixEl(i).textContent = ''; else drawMix(i);
  }
  drawTitles(); paint();
};

// ---- Type, buttons ----
function paint() {
  const type = $('type').value;
  const mine = records.filter(r => r.cat === cat);
  const all = mine.flatMap(formsOf);
  const typed = k => forms.map((_, i) => inp(i, k).dataset.done);
  const upper = a => names(a.map(v => v && String(v).toUpperCase()));

  chips('types', names([...custom[cat], editing ? type : '']), type, pickType);
  addChip('types', '+ Add', addType);
  $('removeType').hidden = Boolean(editing) || !custom[cat].some(t => low(t) === low(type));
  $('removeType').textContent = `✕ "${type}" ko list se hatayen`;
  $('vehicleTitle').textContent = type + ' · ' + cat;

  const sizes = upper([...mine.filter(r => low(r.type) === low(type)).flatMap(r => formsOf(r).map(f => f.size)), ...all.map(f => f.size), ...typed('size')]);
  const brands = brandList([...BRANDS, ...all.flatMap(f => [f.brand, ...(f.mix || [])]), ...typed('brand')]);
  forms.forEach((_, i) => {
    const size = low(inp(i, 'size').value), brand = low(inp(i, 'brand').value);
    // Chuna hua brand ho to sirf us ke pattern
    const patterns = upper([...all.filter(f => !brand || low(f.brand) === brand)
      .sort((a, b) => (low(a.size) === size ? 0 : 1) - (low(b.size) === size ? 0 : 1)).map(f => f.pattern),
      ...forms.map((_, k) => !brand || low(inp(k, 'brand').dataset.done) === brand ? inp(k, 'pattern').dataset.done : '')]);
    const lis = names([...all.filter(f => !size || low(f.size) === size).map(f => f.li), ...typed('li')]);
    const plies = upper([...all.filter(f => !size || low(f.size) === size).map(f => f.ply), ...forms.map((_, k) => inp(k, 'ply').dataset.done)]);
    const speeds = upper([...all.map(f => f.ss), ...forms.map((_, k) => inp(k, 'ss').dataset.done)]);
    for (const [k, values] of [['size', sizes], ['brand', brands], ['pattern', patterns], ['li', lis], ['ply', plies], ['ss', speeds]])
      chips(box(i).querySelector(`[data-chips="${k}"]`), values, inp(i, k).value, v => {
        const before = inp(i, k).value;
        setInput(i, k, v);
        if (k === 'size') { inp(i, k).dataset.prev = before; follow(i); }
        paint();
      });
  });
  chips('shops', ['', ...shopNames()], $('shop').value, v => { $('shop').value = v; paint(); });
  for (const [id, key, list] of [['route', 'route', 'routes'], ['loading', 'loading', 'loadings'], ['model', 'model', 'models']])
    chips(list, names(records.map(r => r[key])), $(id).value, v => { $(id).value = v; paint(); });

  $('dlBrand').innerHTML = options(brands);
  $('dlSurv').innerHTML = options(names(records.map(r => r.surveyor)));
  $('dlCity').innerHTML = options(names(['Karachi', 'Lahore', 'Faisalabad', 'Multan', 'Hyderabad', ...records.map(r => r.city)]));
}
$('route').onchange = $('loading').onchange = $('model').onchange = $('shop').onchange = () => setTimeout(paint, 300);

function chooseType(name) {
  $('type').value = name;
  layout = layoutOf(cat, name);
  setForms();
  paint();
}
function setCat(c) {
  cat = c;
  $('TBR').classList.toggle('on', c === 'TBR');
  $('PCR').classList.toggle('on', c === 'PCR');
  $('type').value = '';
  layout = { ...DEFAULT[c] };
  buildForms([]);
  paint();
}
const wrongForPcr = (type, sizes) => /truck|trailer|bus|coach|coaster|mazda|dumper|bowser|tanker/i.test(type) ||
  sizes.some(s => /R\s*(17\.5|19\.5|22\.5|24\.5)$|^\d{1,2}(\.\d\d)?\s*R\s*(20|24)$/i.test(s));
function addType() {
  const name = (prompt('Nayi Vehicle Type ka naam') || '').trim();
  if (!name) return;
  if (cat === 'PCR' && wrongForPcr(name, [])) return alert('Yeh TBR ki gaari hai, PCR mein add nahi hogi.');
  custom[cat] = names([...custom[cat], name]);
  keep('types', custom);
  pickType(custom[cat].find(t => low(t) === low(name)));
}
// Edit mein sirf type ka naam badalta hai, tyre detail waisi hi rehti hai
function pickType(name) {
  if (editing) { $('type').value = name; return paint(); }
  if (name !== $('type').value) chooseType(name);
  openShift(true);
}
$('removeType').onclick = () => {
  const type = $('type').value;
  if (!confirm(`"${type}" ko list se hatayen? Save kiye hue record waise hi rahenge.`)) return;
  custom[cat] = custom[cat].filter(t => low(t) !== low(type));
  delete layouts[typeKey(cat, type)];
  keep('types', custom); keep('layouts', layouts);
  setCat(cat); openShift(true);
};
for (const c of ['TBR', 'PCR']) $(c).onclick = () => {
  if (pickedCat === c) return;
  pickedCat = c; setCat(c); openShift(true);
};

// Wheeler aur form ki tadaad
function select(id, list, value) {
  $(id).innerHTML = list.map(n => `<option>${n}</option>`).join('');
  $(id).value = value;
}
const sorted = a => [...new Set(a)].sort((x, y) => x - y);
const upto = n => n ? Array.from({ length: n }, (_, i) => i + 1) : [0];
function drawLayoutSet() {
  const { wheels, front, ff, rf } = layout;
  select('sWheels', sorted([2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, wheels]), wheels);
  select('sFront', sorted([0, 1, 2, 4, 6, front]).filter(n => n <= wheels), front);
  select('sFf', upto(front), ff);
  select('sRf', upto(wheels - front), rf);
  const list = specs(layout);
  $('layoutHint').textContent = `${list.length} form banenge: ` +
    list.map(s => `${nameFor(cat, $('type').value, s.def)} (${s.qty} tyre)`).join(', ');
}
for (const id of ['sWheels', 'sFront', 'sFf', 'sRf']) $(id).onchange = () => {
  const typed = current();
  layout = fix({ wheels: Number($('sWheels').value), front: Number($('sFront').value), ff: Number($('sFf').value), rf: Number($('sRf').value) });
  layouts[typeKey(cat, $('type').value)] = layout;
  keep('layouts', layouts);
  setForms(typed); drawLayoutSet(); paint();
};

// ---- Shift lock ----
const SHIFT = ['surveyor', 'city', 'place'];
let shift = load('day', {}), pickedCat = '', useTrans = false;
// on = jis din lock kiya. Agle din dobara lock karna hota hai.
const locked = () => Boolean(shift.locked && shift.on === today() && custom[shift.cat]?.some(t => low(t) === low(shift.type)));
const saveShift = () => keep('day', shift);
const showDate = d => String(d).split('-').reverse().join('-');
const areaNames = () => names(['Yousuf Goth', 'Sohrab Goth', ...saved.areas, ...records.map(r => r.place)]);
const transportersOf = area => names([...(saved.transporters[low(area)] || []),
  ...records.filter(r => low(r.place) === low(area)).map(r => r.transporter),
  ...people.filter(p => p.kind === 't' && (!p.area || low(p.area) === low(area))).map(p => p.name)]);
const shopNames = () => names([...people.filter(p => p.kind === 's').map(p => p.name), ...records.map(r => r.shop)]);

function setArea(area) {
  if (!editing && area !== $('place').value) { coords = ''; $('coords').textContent = ''; }
  $('place').value = area;
  drawShiftChips();
}
function drawShiftChips() {
  chips('areas', areaNames(), $('place').value, setArea);
  addChip('areas', '+ Naya area', () => {
    const name = (prompt('Naye area ka naam') || '').trim();
    if (!name) return;
    saved.areas = names([...saved.areas, name]); keep('lists', saved);
    setArea(areaNames().find(a => low(a) === low(name)));
  });
  for (const c of ['TBR', 'PCR']) $(c).classList.toggle('on', pickedCat === c);
  $('transOn').classList.toggle('on', useTrans);
  $('transOff').classList.toggle('on', !useTrans);
  if (!editing && $('type').value) drawLayoutSet();
}
$('transOn').onclick = () => { useTrans = true; drawShiftChips(); };
$('transOff').onclick = () => { useTrans = false; drawShiftChips(); };

function drawTransporters() {
  const list = transportersOf($('place').value);
  chips('transporters', ['', ...list], $('transporter').value, t => { $('transporter').value = t; drawTransporters(); });
  $('dlTrans').innerHTML = options(list);
}
$('transporter').addEventListener('input', drawTransporters);
// Pichli gaari wala transporter khud aa jata hai
function fillTransporter() {
  const last = records.filter(r => low(r.place) === low(shift.place) && r.transporter).pop();
  $('transporter').value = shift.useTrans ? shift.transporter ?? last?.transporter ?? '' : '';
  $('shop').value = cat === 'PCR' ? shift.shop || '' : '';
  drawTransporters();
}
function openShift(open) {
  $('shiftBox').hidden = !open; $('shiftBar').hidden = open;
  $('vehicle').hidden = open && !editing;
  for (const id of ['lock', 'catBox', 'transToggle']) $(id).hidden = !!editing;
  $('typeBox').hidden = !editing && !pickedCat;
  $('layoutSet').hidden = Boolean(editing) || !$('type').value;
  $('transBox').hidden = !editing && !shift.useTrans;
  $('shopBox').hidden = cat !== 'PCR';
  $('shiftLegend').textContent = editing ? 'Is record ki detail' : 'Shift';
  $('shiftText').textContent = ['🔒 ' + showDate(shift.date || today()), shift.surveyor, shift.city, shift.place, shift.cat, shift.type,
    layout.wheels + ' wheeler', shift.useTrans && 'Transporter ON', shift.coords && '📍'].filter(Boolean).join(' · ');
  $('coords').textContent = coords;
  if (open) drawShiftChips();
}
function fillShift() {
  const sameDay = shift.on === today();
  $('date').value = sameDay ? shift.date : today();
  $('surveyor').value = shift.surveyor || readAuth()?.user || '';
  $('city').value = shift.city || '';
  $('place').value = shift.place || '';
  coords = sameDay ? shift.coords || '' : '';
  useTrans = Boolean(shift.useTrans);
  pickedCat = shift.cat || '';
  setCat(shift.cat || 'TBR');
  const type = custom[cat].find(t => low(t) === low(shift.type));
  if (type) chooseType(type);
  openShift(!locked());
  if (locked()) fillTransporter();
}
const locate = (done, fail) => navigator.geolocation.getCurrentPosition(
  p => done(p.coords.latitude.toFixed(6) + ',' + p.coords.longitude.toFixed(6)), fail, { enableHighAccuracy: true, timeout: 60000 });
$('gps').onclick = () => {
  $('coords').textContent = 'Location li ja rahi hai...';
  locate(c => { coords = c; $('coords').textContent = c; },
    () => { $('coords').textContent = 'Location nahi mili. GPS on karein aur dobara try karein.'; });
};
$('lock').onclick = () => {
  const missing = [['date', 'Date'], ['surveyor', 'Surveyor Name'], ['city', 'City'], ['place', 'Area']]
    .filter(([id]) => !$(id).value.trim()).map(x => x[1]);
  if (!pickedCat) missing.push('Vehicle Category');
  else if (!$('type').value) missing.push('Vehicle Type (+ Add se banayen)');
  if (missing.length) return alert('Yeh baqi hai: ' + missing.join(', '));
  const sameArea = shift.place === $('place').value;
  layouts[typeKey(cat, $('type').value)] = layout;
  keep('layouts', layouts);
  shift = { locked: true, on: today(), date: $('date').value, cat, type: $('type').value, useTrans, coords,
    transporter: sameArea ? shift.transporter : undefined };
  for (const k of SHIFT) shift[k] = $(k).value.trim();
  saveShift(); openShift(false); fillTransporter(); paint(); scrollTo(0, 0);
  const mine = shift;
  if (!coords) locate(c => {
    if (shift !== mine) return;
    shift.coords = c; saveShift();
    if (!editing && $('shiftBox').hidden) { coords = c; openShift(false); }
  }, () => {});
};
$('shiftEdit').onclick = () => { pickedCat = shift.cat; useTrans = Boolean(shift.useTrans); openShift(true); };

function resetForm() {
  editing = null;
  $('form').reset();
  $('cancel').hidden = true;
  pics = []; drawPics();
  $('history').hidden = true;
  fillShift();
}
$('cancel').onclick = resetForm;

function typedTransporter() {
  const typed = $('transporter').value.trim();
  return transportersOf($('place').value).find(t => low(t) === low(typed)) || typed;
}
$('form').onsubmit = async e => {
  e.preventDefault();
  if (!editing && !locked() && $('shiftBox').hidden) fillShift();
  if (!editing && !$('shiftBox').hidden) return alert('Pehle shift lock karein.');
  const list = forms.map((_, i) => readForm(i)), type = $('type').value;
  const number = $('number').value.trim().toUpperCase();
  if (!type) return alert('Vehicle Type chunein.');
  if (!number) return alert('Vehicle Number likhein.');
  if (!list.length || list.some(f => f.qty === '')) return alert('Tyre Quantity likhein.');
  if (cat === 'PCR' && wrongForPcr(type, list.map(f => f.size))) return alert('PCR mein truck/bus ki type ya size nahi ho sakti.');
  const date = editing ? $('date').value || editing.date : shift.date;
  if (records.some(r => r.id !== editing?.id && r.date === date && plain(r.number) === plain(number)) &&
    !confirm(number + ' isi tareekh mein pehle save ho chuki hai. Phir bhi save karein?')) return;
  $('save').disabled = true;
  try {
    const rec = {
      id: editing ? editing.id : Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      date, cat, type, number, forms: list, pax: $('pax').value,
      shop: cat === 'PCR' ? $('shop').value.trim() : '',
      ...(editing?.load && { load: editing.load }),
      coords: editing ? coords : shift.coords || coords,
      ...Object.fromEntries([...SHIFT, 'route', 'contact', 'speed', 'loading', 'note', 'model', 'driver'].map(k => [k, $(k).value.trim()])),
      transporter: editing || shift.useTrans ? typedTransporter() : '',
      photos: [...pics]
    };
    await tx('readwrite', s => s.put(rec));
    if (!editing) { if (shift.useTrans) shift.transporter = rec.transporter; shift.shop = rec.shop; saveShift(); }
    records = await tx('readonly', s => s.getAll());
    resetForm(); scrollTo(0, 0);
    alert('Save ho gaya: ' + rec.number);
  } catch (err) {
    alert('Save nahi hua: ' + (err && err.message || err));
  }
  $('save').disabled = false;
};

function shrink(file) {
  return new Promise((ok, no) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => no(new Error('Tasveer nahi khul saki'));
    img.src = url;
  });
}

// ---- Record ----
const found = (r, text) => !text || [r.transporter, r.shop, r.driver].some(v => low(v).includes(low(text))) ||
  (plain(text) !== '' && plain(r.number).includes(plain(text)));
const filtered = () => records.filter(r => found(r, $('fSearch').value.trim()) &&
  (!$('fDate').value || r.date === $('fDate').value) &&
  (!$('fTrans').value || r.transporter === $('fTrans').value)
).sort((a, b) => b.date.localeCompare(a.date) || String(a.transporter || '').localeCompare(String(b.transporter || '')));
const mixText = f => f.mix ? positions(f, f.mix.length).map((p, i) => f.mix[i] && p + ': ' + f.mix[i]).filter(Boolean).join(', ') : '';

function render() {
  const sel = $('fTrans').value;
  $('fTrans').innerHTML = '<option value="">Sab</option>' + names(records.map(r => r.transporter)).sort().map(t => `<option>${esc(t)}</option>`).join('');
  $('fTrans').value = sel;
  const rows = filtered();
  $('count').textContent = rows.length + ' gaarian';
  const join = (...a) => esc(a.filter(Boolean).join(' · '));
  const line = t => esc([t.qty + ' tyre', t.size, t.brand, t.pattern, t.li, t.ply, t.ss, t.cond, t.tread && t.tread + ' mm', t.price && 'Rs ' + t.price].filter(Boolean).join(' · '));
  $('cards').innerHTML = rows.map(r => `<div class="card">
    <b>${esc(r.number)}</b> — ${esc(r.type)} (${r.cat})<br>${join(r.date, r.surveyor, r.transporter, r.shop, r.city, r.place)}<br>
    ${r.model || r.driver ? join(r.model, r.driver) + '<br>' : ''}
    ${formsOf(r).map(f => esc(f.name + ': ') + line(f) + (f.mix ? esc(' (alag — ' + mixText(f) + ')') : '')).join('<br>')}
    ${r.route || r.contact || r.speed || r.loading ? '<br>' + join(r.route, r.contact, r.speed && r.speed + ' km/h', r.loading) : ''}
    ${r.note ? '<br>Note: ' + esc(r.note) : ''}
    ${photosOf(r).map(p => `<img src="${esc(p)}" alt="">`).join('')}
    <button data-edit="${esc(r.id)}">Edit</button><button data-del="${esc(r.id)}">Delete</button></div>`).join('');
}
$('cards').onclick = async e => {
  const { edit, del } = e.target.dataset;
  if (del && confirm('Yeh record delete karein?')) {
    await tx('readwrite', s => s.delete(del));
    records = await tx('readonly', s => s.getAll());
    render();
  }
  if (edit) {
    const r = records.find(x => x.id === edit);
    show('form'); editing = r; setCat(r.cat);
    $('type').value = r.type;
    $('date').value = r.date;
    for (const k of [...SHIFT, 'transporter', 'number', 'pax', 'route', 'contact', 'speed', 'loading', 'note', 'model', 'driver', 'shop']) $(k).value = r[k] || '';
    pics = [...photosOf(r)]; drawPics(); $('history').hidden = true;
    coords = r.coords || '';
    buildForms(formsOf(r).map(f => ({ ...f })));
    $('cancel').hidden = false;
    openShift(true); paint(); drawTransporters(); scrollTo(0, 0);
  }
};
function show(tab) {
  for (const [section, button] of [['form', 'tabForm'], ['list', 'tabList'], ['report', 'tabReport']]) {
    $(section).hidden = section !== tab;
    $(button).classList.toggle('on', section === tab);
  }
  if (tab === 'form' && !editing && !locked() && $('shiftBox').hidden) fillShift();
  if (tab === 'list') render();
  if (tab === 'report') renderReport();
  markNav(tab === 'report' ? 'tabReport' : 'tabList');
}
function markNav(page) {
  for (const b of document.querySelectorAll('#nav button')) b.classList.toggle('on', b.dataset.page === page);
}
$('tabForm').onclick = () => show('form');
$('tabList').onclick = () => show('list');
$('tabReport').onclick = () => show('report');
$('fDate').onchange = $('fTrans').onchange = render;
$('fSearch').oninput = render;

function download(name, text, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const cell = v => {
  let s = String(v ?? '');
  if (/^[=+\-@]/.test(s) && isNaN(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};
$('csv').onclick = () => {
  const list = filtered(), most = Math.max(1, ...list.map(r => formsOf(r).length));
  const each = fn => Array.from({ length: most }, (_, i) => fn(i)).flat();
  const head = ['Date','Surveyor','City','Area','Transporter','Shop','Vehicle Number','Category','Vehicle Type','Model','Driver','Route','Contact','Speed','Loading',
    ...each(i => ['', ' qty', ' size', ' brand', ' pattern', ' LI', ' alag brand', ' ply', ' speed symbol', ' condition', ' tread mm', ' price'].map(k => `Form ${i + 1}${k}`)),
    'Passengers','Note','GPS'];
  const phone = v => /^0\d{10}$/.test(v || '') ? v.slice(0, 4) + '-' + v.slice(4) : v;
  const rows = list.map(r => {
    const all = formsOf(r);
    return [r.date, r.surveyor, r.city, r.place, r.transporter, r.shop, r.number, r.cat, r.type, r.model, r.driver, r.route, phone(r.contact), r.speed, r.loading,
      ...each(i => { const t = all[i]; return t ? [t.name, t.qty, t.size, t.brand, t.pattern, t.li, mixText(t), ...EXTRA_KEYS.map(k => t[k])] : Array(12).fill(''); }),
      r.pax, r.note, r.coords];
  });
  download('tyre-survey-' + today() + '.csv', '\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv');
};
$('backup').onclick = () => download('tyre-backup-' + today() + '.json',
  JSON.stringify({ records, custom, lists: saved, formNames, layouts, profiles: people }), 'application/json');
$('restoreBtn').onclick = () => $('restore').click();
$('restore').onchange = async () => {
  try {
    const data = JSON.parse(await $('restore').files[0].text());
    const good = data.records.filter(r => r.id && r.date && (Array.isArray(r.forms) || r.front && r.rear) && (r.cat === 'TBR' || r.cat === 'PCR'));
    await tx('readwrite', s => { good.forEach(r => s.put(r)); });
    for (const c of ['TBR', 'PCR']) custom[c] = names([...custom[c], ...(data.custom?.[c] || [])]);
    saved.areas = names([...saved.areas, ...(data.lists?.areas || [])]);
    for (const [k, v] of Object.entries(data.lists?.transporters || {})) saved.transporters[k] = names([...(saved.transporters[k] || []), ...v]);
    formNames = { ...data.formNames, ...formNames };
    layouts = { ...data.layouts, ...layouts };
    keep('lists', saved); keep('formNames', formNames); keep('layouts', layouts); keep('types', custom);
    records = await tx('readonly', s => s.getAll());
    for (const p of data.profiles || []) if (p.id && p.name && !profileOf(p.kind, p.name)) {
      await tx('readwrite', s => s.put(p), dirDb, 'p');
      people.push(p);
    }
    if (!editing && !locked()) fillShift();
    render(); alert(good.length + ' record wapas aa gaye.');
  } catch (e) { alert('Yeh backup file theek nahi hai.'); }
  $('restore').value = '';
};

// ---- Front page: sab numbers apne records se ----
const tyresOf = r => formsOf(r).reduce((sum, f) => sum + (Number(f.qty) || 0), 0);
const niceDate = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
function renderHome() {
  const user = readAuth()?.user;
  $('hi').textContent = user ? 'Welcome back, ' + user : 'Welcome back,';
  $('pName').textContent = user || 'Profile';
  const month = records.filter(r => String(r.date).startsWith(today().slice(0, 7)));
  const total = list => list.reduce((sum, r) => sum + tyresOf(r), 0);
  $('stTotal').textContent = records.length.toLocaleString('en');
  $('stTotalSub').textContent = `+${month.length} this month`;
  $('stTyres').textContent = total(records).toLocaleString('en');
  $('stTyresSub').textContent = `+${total(month)} this month`;
  $('stToday').textContent = records.filter(r => r.date === today()).length;
  const last = [...records].sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id))).slice(0, 3);
  for (const [id, kind] of [['nTrans', 't'], ['nShops', 's']]) $(id).textContent = directoryNames(kind).length;
  $('recent').innerHTML = last.length ? last.map(r => `<button type="button" class="rec" data-go="tabList">
    <i class="thumb${r.cat === 'PCR' ? ' gold' : ''}">${photosOf(r)[0] ? `<img src="${esc(photosOf(r)[0])}" alt="">` : '<span class="tyre"></span>'}</i>
    <span class="info"><b>${esc(r.number)}</b><small>${esc(r.route || [r.type, r.place, r.city].filter(Boolean).join(' · '))}</small>
    <small>${esc(niceDate(r.date))} • ${tyresOf(r)} Tyres</small></span><em class="${esc(r.cat)}">${esc(r.cat)}</em></button>`).join('')
    : '<p class="empty">No surveys yet. Tap “Start New Survey”.</p>';
}

(async () => {
  try {
    db = await open();
    records = await tx('readonly', s => s.getAll());
    dirDb = await openDirDb();
    people = await tx('readonly', s => s.getAll(), dirDb, 'p');
  } catch (e) { alert('Phone ka storage nahi khul raha. Chrome mein (incognito ke baghair) kholein.'); }
  fillShift();
  renderHome();
  if (navigator.storage?.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();

// ---- Login: sirf is phone par app ka taala. Password public code mein nahi hota. ----
const readAuth = () => load('auth', null);
let resetting = false;
async function hashPassword(password, salt) {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(salt), iterations: 100000 }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
async function secret(value) {
  const salt = crypto.getRandomValues(new Uint8Array(16)).join('-');
  return { salt, hash: await hashPassword(value, salt) };
}
// 03XXXXXXXXX ya +92 3XX... dono chalte hain
function mobile(v) {
  let d = String(v).replace(/\D/g, '');
  if (/^(0092|92)3\d{9}$/.test(d)) d = '0' + d.slice(-10);
  return /^03\d{9}$/.test(d) ? d : '';
}
// Ek dafa login ho jaye to Logout dabane tak login rehta hai
function showLogin() {
  const auth = readAuth();
  let inside = false;
  try { inside = Boolean(auth) && localStorage.getItem('in') === '1'; } catch (e) {}
  $('login').hidden = inside && !resetting;
  $('loginTitle').textContent = !auth ? 'Apna login banayen' : resetting ? 'Naya password banayen' : 'Login';
  $('loginBtn').textContent = !auth ? 'Login banayen' : resetting ? 'Password badlein' : 'Login';
  $('pass2Box').hidden = Boolean(auth) && !resetting;
  $('phoneBox').hidden = Boolean(auth);
  $('forgot').hidden = !auth || resetting;
  $('user').readOnly = resetting;
  if (resetting) $('user').value = auth.user;
  $('loginHint').textContent = auth ? '' : 'Username aur password khud rakhein aur kahin likh lein.';
}
$('showPass').onchange = () => { $('pass').type = $('pass2').type = $('showPass').checked ? 'text' : 'password'; };
$('loginForm').onsubmit = async e => {
  e.preventDefault();
  const user = $('user').value.trim(), pass = $('pass').value;
  let auth = readAuth();
  try {
    if (!auth || resetting) {
      if (!user || pass.length < 4) return alert('Username aur kam az kam 4 harf ka password likhein.');
      if (pass !== $('pass2').value) return alert('Dono password ek jaise nahi hain.');
      const phone = $('phone').value.trim();
      if (!auth && phone && !mobile(phone)) return alert('Mobile number 03 se shuru ho aur 11 hindson ka ho. Ya khali chhor dein.');
      auth = { ...auth, user, ...await secret(pass), ...(!auth && phone && { phone: await secret(mobile(phone)) }) };
      localStorage.setItem('auth', JSON.stringify(auth));
    } else if (low(user) !== low(auth.user) || await hashPassword(pass, auth.salt) !== auth.hash) {
      return alert('Username ya password ghalat hai.');
    }
    localStorage.setItem('in', '1');
  } catch (err) {
    return alert('Login nahi ho saka: ' + (err && err.message || err));
  }
  resetting = false;
  $('loginForm').reset(); $('pass').type = $('pass2').type = 'password';
  showLogin();
  if (db && !editing && !locked()) fillShift();
  renderHome();
};
$('forgot').onclick = async () => {
  const auth = readAuth();
  if (!auth.phone) return alert('Is phone par recovery number save nahi hai, is liye number se password nahi badal sakta.');
  const number = prompt('Apna save kiya hua mobile number likhein');
  if (number === null) return;
  if (!mobile(number) || await hashPassword(mobile(number), auth.phone.salt) !== auth.phone.hash)
    return alert('Yeh number save kiye hue number se nahi milta.');
  resetting = true;
  $('loginForm').reset();
  showLogin();
};
$('recovery').onclick = async () => {
  const number = prompt('Mobile number likhein (03XXXXXXXXX). Password bhoolne par yahi poochha jayega.');
  if (number === null) return;
  if (!mobile(number)) return alert('Number 03 se shuru ho aur 11 hindson ka ho.');
  keep('auth', { ...readAuth(), phone: await secret(mobile(number)) });
  alert('Recovery number save ho gaya.');
};
$('logout').onclick = () => {
  try { localStorage.removeItem('in'); } catch (e) {}
  showLogin();
};
// Version 8 mein jo login tha usay dobara password nahi dena parta
try { if (sessionStorage.getItem('in') === '1') { localStorage.setItem('in', '1'); sessionStorage.removeItem('in'); } } catch (e) {}
showLogin();

// ---- Report ----
const NONE = 'Nahi likha';
const LABEL = { shop: 'Shop', cond: 'Condition', brand: 'Brand', size: 'Size', city: 'City', area: 'Area', transporter: 'Transporter', route: 'Route', type: 'Vehicle Type', pattern: 'Pattern', position: 'Form' };
const GROUPS = [['brand'], ['size'], ['city'], ['route'], ['brand', 'size', 'city'], ['city', 'brand', 'size'],
  ['route', 'brand', 'size'], ['type', 'brand', 'size'], ['brand', 'pattern'], ['area', 'brand', 'size'], ['transporter', 'brand', 'size'], ['position', 'brand', 'size'], ['cond'], ['brand', 'cond'], ['shop', 'brand', 'size']];
const FILTERS = [['rCity', 'city'], ['rRoute', 'route'], ['rBrand', 'brand'], ['rSize', 'size'], ['rArea', 'area'], ['rTrans', 'transporter']];
$('rGroup').innerHTML = GROUPS.map((g, i) => `<option value="${i}">${g.map(d => LABEL[d]).join(' + ')}</option>`).join('');

// Har tyre apne brand mein gina jata hai
const tyreRows = () => records.flatMap(r => formsOf(r).flatMap(t => {
  const main = String(t.brand || NONE), count = new Map();
  for (let i = 0; i < Math.min(40, Number(t.qty) || 0); i++) {
    const brand = String(t.mix?.[i] || main);
    count.set(brand, (count.get(brand) || 0) + 1);
  }
  return [...count].map(([brand, qty]) => ({
    id: r.id, date: r.date, cat: r.cat, qty, brand, position: String(t.name),
    shop: String(r.shop || NONE), cond: String(t.cond || NONE),
    type: String(r.type || NONE), city: String(r.city || r.place || NONE), route: String(r.route || NONE),
    area: String(r.place || NONE), transporter: String(r.transporter || NONE), size: String(t.size || NONE),
    pattern: brand.toLowerCase() === main.toLowerCase() ? String(t.pattern || NONE) : NONE
  }));
}));

// "linglong" aur "Linglong" ek hi ginte hain
function pick(id, list) {
  const names = new Map();
  list.forEach(v => { if (!names.has(v.toLowerCase())) names.set(v.toLowerCase(), v); });
  const current = $(id).value;
  $(id).innerHTML = '<option value="">Sab</option>' + [...names].sort((a, b) => a[1].localeCompare(b[1]))
    .map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
  $(id).value = names.has(current) ? current : '';
}

let summary = [], picked = [];
function renderReport() {
  const all = tyreRows();
  const seen = new Map();
  for (const x of all) for (const d of Object.keys(LABEL)) {
    const k = d + '|' + x[d].toLowerCase();
    if (!seen.has(k)) seen.set(k, x[d]);
    x[d] = seen.get(k);
  }
  for (const [id, key] of FILTERS) pick(id, all.map(x => x[key]));
  const rows = all.filter(x =>
    (!$('rFrom').value || x.date >= $('rFrom').value) &&
    (!$('rTo').value || x.date <= $('rTo').value) &&
    (!$('rCat').value || x.cat === $('rCat').value) &&
    FILTERS.every(([id, key]) => !$(id).value || x[key].toLowerCase() === $(id).value));
  picked = rows;
  const dims = GROUPS[$('rGroup').value];
  const total = rows.reduce((sum, x) => sum + x.qty, 0);
  const groups = new Map();
  for (const x of rows) {
    const key = JSON.stringify(dims.map(d => x[d].toLowerCase()));
    if (!groups.has(key)) groups.set(key, { names: dims.map(d => x[d]), qty: 0, ids: new Set() });
    const g = groups.get(key);
    g.qty += x.qty; g.ids.add(x.id);
  }
  summary = [...groups.values()].sort((a, b) => b.qty - a.qty)
    .map(g => [...g.names, g.qty, g.ids.size, Math.round(g.qty * 100 / total)]);
  const count = key => new Set(rows.filter(x => x[key] !== NONE).map(x => x[key].toLowerCase())).size;
  $('kpis').innerHTML = [['Tyre', total], ['Gaarian', new Set(rows.map(x => x.id)).size], ['Brands', count('brand')], ['Sizes', count('size')]]
    .map(([name, v]) => `<div>${name}<b>${v}</b></div>`).join('');
  $('rRows').innerHTML = summary.length ? summary.map(row => {
    const [qty, vehicles, pct] = row.slice(-3);
    return `<div class="card"><div class="line"><b>${esc(row.slice(0, -3).join(' · '))}</b><b>${qty}</b></div>
      <small>${vehicles} gaarian · ${pct}%</small><div class="bar"><i style="width:${pct}%"></i></div></div>`;
  }).join('') : '<p>Is filter mein koi record nahi.</p>';
}
for (const id of ['rFrom', 'rTo', 'rCat', 'rGroup', ...FILTERS.map(f => f[0])]) $(id).onchange = renderReport;
$('rCsv').onclick = () => {
  const head = [...GROUPS[$('rGroup').value].map(d => LABEL[d]), 'Tyres', 'Gaarian', 'Percent'];
  download('tyre-report-' + today() + '.csv', '\ufeff' + [head, ...summary].map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv');
};

// ---- Tasveerein (4 tak) ----
var pics = [], fromProfile = false;
const photosOf = r => r.photos || (r.photo ? [r.photo] : []);
function drawPics() {
  $('thumbs').innerHTML = pics.map((p, i) => `<span><img src="${esc(p)}" alt=""><button type="button" data-i="${i}">✕</button></span>`).join('');
  $('photo').hidden = pics.length >= 4;
}
$('thumbs').onclick = e => {
  const i = e.target.dataset.i;
  if (i === undefined) return;
  pics.splice(Number(i), 1); drawPics();
};
$('photo').onchange = async () => {
  const file = $('photo').files[0];
  $('photo').value = '';
  if (!file || pics.length >= 4) return;
  $('save').disabled = true;
  try { pics.push(await shrink(file)); drawPics(); } catch (e) { alert(e.message); }
  $('save').disabled = false;
};

// ---- Gaari ki purani history ----
const newest = (a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id));
const historyOf = number => plain(number).length < 3 ? [] :
  records.filter(r => r.id !== editing?.id && plain(r.number) === plain(number)).sort(newest);
function drawHistory() {
  const old = historyOf($('number').value);
  $('history').hidden = !old.length;
  $('history').innerHTML = !old.length ? '' : `<b>Yeh gaari pehle ${old.length} dafa survey ho chuki hai</b>` +
    old.slice(0, 3).map(r => `<div>${esc([niceDate(r.date), r.type, r.transporter || r.shop].filter(Boolean).join(' · '))}<br>
      <small>${esc(formsOf(r).map(f => [f.name + ':', f.brand, f.size, f.cond].filter(Boolean).join(' ')).join(' | '))}</small></div>`).join('') +
    (editing ? '' : '<button type="button" id="copyLast">⬇️ Aakhri detail copy karein</button>');
}
$('number').addEventListener('input', drawHistory);
$('history').onclick = e => {
  if (e.target.id !== 'copyLast') return;
  const last = historyOf($('number').value)[0];
  for (const k of ['route', 'contact', 'model', 'driver', 'pax', 'loading']) if (last[k]) $(k).value = last[k];
  if (last.transporter && shift.useTrans) $('transporter').value = last.transporter;
  const before = formsOf(last);
  // Condition, tread aur price har dafa naye dekhne hote hain, woh copy nahi hote
  forms.forEach((f, i) => {
    const old = before.find(x => x.def === f.def);
    if (!old) return;
    for (const k of ['size', 'brand', 'pattern', 'li', 'ply', 'ss']) setInput(i, k, old[k]);
    if (old.mix) { mixEl(i).hidden = false; drawMix(i, old.mix); }
  });
  drawTitles(); drawTransporters(); paint();
};

// ---- Directory: transporters aur shops ----
var people = [], dirDb;
var dKind = 't', dName = '', dDraft = null;
function openDirDb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('tyreDir', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('p', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
const FIELD_OF = { t: 'transporter', s: 'shop' };
const profileOf = (kind, name) => people.find(p => p.kind === kind && low(p.name) === low(name));
const directoryNames = kind => names([...people.filter(p => p.kind === kind).map(p => p.name),
  ...records.map(r => r[FIELD_OF[kind]]),
  ...(kind === 't' ? Object.values(saved.transporters).flat() : [])]);
const recordsOf = (kind, name) => records.filter(r => low(r[FIELD_OF[kind]]) === low(name)).sort(newest);
const P_TEXT = ['person', 'phone', 'person2', 'phone2', 'city', 'area', 'address', 'brands', 'sizes', 'note'];
const cap = k => 'd' + k[0].toUpperCase() + k.slice(1);

function openDirKind(kind) { dKind = kind; dName = ''; dDraft = null; $('dSearch').value = ''; }
function renderDir() {
  $('dList').hidden = Boolean(dName || dDraft);
  $('dView').hidden = !dName || Boolean(dDraft);
  $('dForm').hidden = !dDraft;
  $('dT').classList.toggle('on', dKind === 't');
  $('dS').classList.toggle('on', dKind === 's');
  $('dNew').textContent = dKind === 't' ? '+ Naya Transporter' : '+ Nayi Shop';
  if (dDraft) return;
  if (dName) return drawProfile();
  const q = low($('dSearch').value);
  const list = directoryNames(dKind).sort((a, b) => a.localeCompare(b))
    .filter(n => !q || [n, profileOf(dKind, n)?.area, profileOf(dKind, n)?.city].some(v => low(v).includes(q)));
  $('dItems').innerHTML = list.length ? list.map(n => {
    const p = profileOf(dKind, n), count = new Set(recordsOf(dKind, n).map(r => plain(r.number))).size;
    return `<button type="button" class="item" data-name="${esc(n)}"><b translate="no">${esc(n)}</b>
      <small translate="no">${esc([p?.area, p?.phone].filter(Boolean).join(' · '))}</small>
      <small>${count} gaarian</small> <small>${p ? '' : '· Profile nahi bana'}</small></button>`;
  }).join('') : '<p class="empty" style="margin-top:8px">Abhi koi naam nahi.</p>';
}
function drawProfile() {
  const p = profileOf(dKind, dName), mine = recordsOf(dKind, dName);
  const plates = new Map();
  for (const r of mine) if (!plates.has(plain(r.number))) plates.set(plain(r.number), r);
  const brands = new Map();
  let tyres = 0;
  for (const t of mine.flatMap(formsOf)) for (let i = 0; i < Math.min(40, Number(t.qty) || 0); i++) {
    const b = t.mix?.[i] || t.brand || 'Nahi likha';
    const item = brands.get(plain(b)) || { name: b, n: 0 };
    item.n++; tyres++; brands.set(plain(b), item);
  }
  const call = (person, phone) => (person || phone) ? `<div>${esc(person || '')} ${phone ? `<a href="tel:${esc(String(phone).replace(/[^\d+]/g, ''))}" translate="no">${esc(phone)}</a>` : ''}</div>` : '';
  const row = (label, value) => value ? `<div><span>${label}</span>: <span translate="no">${esc(value)}</span></div>` : '';
  $('dView').innerHTML = `<button type="button" data-act="back">‹ Wapas</button>
    <h2 translate="no">${esc(dName)}</h2>
    ${p ? `<div class="card">${call(p.person, p.phone)}${call(p.person2, p.phone2)}
      ${row('City', p.city)}${row('Area', p.area)}${row('Address', p.address)}${row('Brand', p.brands)}${row('Size', p.sizes)}${row('Note', p.note)}
      ${p.coords ? `<a class="linkBtn" href="https://maps.google.com/?q=${esc(p.coords)}" target="_blank" rel="noopener">📍 Map par dekhein</a>` : ''}
      ${[p.officePhoto, p.cardPhoto].filter(Boolean).map(x => `<img src="${esc(x)}" alt="">`).join('')}</div>` : ''}
    <button type="button" class="primary" data-act="edit">${p ? 'Profile edit karein' : 'Profile banayen'}</button>
    <div class="kpis"><div><span>Gaarian</span><b>${plates.size}</b></div><div><span>Tyre</span><b>${tyres}</b></div></div>
    ${[...brands.values()].sort((a, b) => b.n - a.n).map(b => `<div class="card"><div class="line"><b translate="no">${esc(b.name)}</b><b>${b.n}</b></div>
      <div class="bar"><i style="width:${Math.round(b.n * 100 / tyres)}%"></i></div></div>`).join('')}
    ${plates.size ? '<h2>Gaarian</h2>' : ''}
    ${[...plates.values()].map(r => `<button type="button" class="item" data-plate="${esc(r.number)}"><b translate="no">${esc(r.number)}</b>
      <small translate="no">${esc([r.type, niceDate(r.date)].filter(Boolean).join(' · '))}</small></button>`).join('')}
    ${mine.length && dKind === 't' ? '<button type="button" class="linkBtn" data-act="report">📊 Report dekhein</button>' : ''}
    ${p ? '<button type="button" class="linkBtn" data-act="delete">Profile delete karein</button>' : ''}`;
}
function drawProfilePhotos() {
  for (const [box, key] of [['dOffice', 'officePhoto'], ['dCard', 'cardPhoto']])
    $(box).innerHTML = dDraft[key] ? `<span><img src="${esc(dDraft[key])}" alt=""><button type="button" data-key="${key}">✕</button></span>` : '';
}
function editProfile(name) {
  const p = name && profileOf(dKind, name);
  dDraft = { ...p, kind: dKind };
  $('dForm').reset();
  $('dName').value = name || '';
  for (const k of P_TEXT) $(cap(k)).value = dDraft[k] || '';
  $('dCoords').textContent = dDraft.coords || '';
  $('dTitle').textContent = dKind === 't' ? 'Transporter profile' : 'Shop profile';
  $('dNameLabel').textContent = dKind === 't' ? 'Company ka naam' : 'Shop ka naam';
  $('dOfficeLabel').textContent = dKind === 't' ? 'Office ki tasveer' : 'Shop ki tasveer';
  $('dShopOnly').hidden = dKind !== 's';
  $('dlArea').innerHTML = options(areaNames());
  drawProfilePhotos(); renderDir(); scrollTo(0, 0);
}
$('dT').onclick = () => { openDirKind('t'); renderDir(); };
$('dS').onclick = () => { openDirKind('s'); renderDir(); };
$('dSearch').oninput = renderDir;
$('dNew').onclick = () => { dName = ''; editProfile(''); };
$('dItems').onclick = e => {
  const b = e.target.closest('[data-name]');
  if (!b) return;
  dName = b.dataset.name; renderDir(); scrollTo(0, 0);
};
$('dView').onclick = async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const act = b.dataset.act;
  if (b.dataset.plate) { $('fSearch').value = b.dataset.plate; $('fDate').value = $('fTrans').value = ''; view('tabList'); }
  else if (act === 'back') { dName = ''; renderDir(); }
  else if (act === 'edit') editProfile(dName);
  else if (act === 'report') {
    // Sirf is transporter ki poori report: purane filter saaf
    const n = low(dName);
    for (const id of ['rFrom', 'rTo', 'rCat', ...FILTERS.map(f => f[0])]) $(id).value = '';
    view('tabReport'); $('rTrans').value = n; renderReport(); fromProfile = true;
  }
  else if (act === 'delete' && confirm('Sirf yeh profile delete hogi, survey record rahenge. Delete karein?')) {
    const p = profileOf(dKind, dName);
    await tx('readwrite', s => s.delete(p.id), dirDb, 'p');
    people = people.filter(x => x !== p);
    renderDir();
  }
};
$('dCancel').onclick = () => { dDraft = null; renderDir(); };
$('dGps').onclick = () => {
  const draft = dDraft;
  $('dCoords').textContent = 'Location li ja rahi hai...';
  locate(c => { draft.coords = c; if (dDraft === draft) $('dCoords').textContent = c; },
    () => { $('dCoords').textContent = 'Location nahi mili. GPS on karein aur dobara try karein.'; });
};
for (const [input, key] of [['dOfficeFile', 'officePhoto'], ['dCardFile', 'cardPhoto']]) $(input).onchange = async () => {
  const file = $(input).files[0], draft = dDraft;
  $(input).value = '';
  if (!file) return;
  $('dSave').disabled = true;
  try { draft[key] = await shrink(file); if (dDraft === draft) drawProfilePhotos(); } catch (e) { alert(e.message); }
  $('dSave').disabled = false;
};
$('dForm').addEventListener('click', e => {
  const key = e.target.dataset.key;
  if (key) { delete dDraft[key]; drawProfilePhotos(); }
});
// Naam badalne par purane record bhi naye naam par aa jate hain
async function renameEverywhere(kind, from, to) {
  const changed = recordsOf(kind, from).map(r => ({ ...r, [FIELD_OF[kind]]: to }));
  if (changed.length) await tx('readwrite', s => { changed.forEach(r => s.put(r)); });
  records = await tx('readonly', s => s.getAll());
  if (kind === 't') {
    for (const k of Object.keys(saved.transporters)) saved.transporters[k] = names(saved.transporters[k].map(v => low(v) === low(from) ? to : v));
    keep('lists', saved);
  }
  if (low(shift[FIELD_OF[kind]]) === low(from)) { shift[FIELD_OF[kind]] = to; saveShift(); }
  if (!editing && low($(FIELD_OF[kind]).value) === low(from)) $(FIELD_OF[kind]).value = to;
}
$('dForm').onsubmit = async e => {
  e.preventDefault();
  const name = $('dName').value.trim(), old = dName;
  if (!name) return alert('Naam likhein.');
  if (low(name) !== low(old) && directoryNames(dKind).some(n => low(n) === low(name)))
    return alert('Is naam ka profile pehle se hai. List mein se usay kholein.');
  const p = { ...dDraft, id: dDraft.id || Date.now() + '-' + Math.random().toString(36).slice(2, 7), kind: dKind, name };
  for (const k of P_TEXT) p[k] = $(cap(k)).value.trim();
  const digits = v => String(v || '').replace(/\D/g, '').slice(-10);
  const mine = [p.phone, p.phone2].map(digits).filter(Boolean);
  const same = people.find(x => x.id !== p.id && x.kind === dKind && [x.phone, x.phone2].map(digits).some(n => mine.includes(n)));
  if (same && !confirm(same.name + ' ka phone number bhi yahi hai. Phir bhi save karein?')) return;
  try {
    await tx('readwrite', s => s.put(p), dirDb, 'p');
    people = [...people.filter(x => x.id !== p.id), p];
    if (old && old !== name) await renameEverywhere(dKind, old, name);
    dName = name; dDraft = null; renderDir(); scrollTo(0, 0);
  } catch (err) { alert('Save nahi hua: ' + (err && err.message || err)); }
};

// ---- PDF report: har page tasveer ki tarah banta hai, is liye bina net ke bhi chalta hai ----
function makePdf(pages) {
  const parts = [], offsets = [], enc = new TextEncoder();
  let length = 0;
  const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); length += b.length; };
  const obj = (n, head, stream) => {
    offsets[n] = length; push(`${n} 0 obj\n${head}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => 3 + i * 3 + ' 0 R').join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3, draw = 'q 595 0 0 842 0 0 cm /I Do Q';
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /I ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>`, draw);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>`, p.jpg);
  });
  const count = 2 + pages.length * 3, xref = length;
  push(`xref\n0 ${count + 1}\n0000000000 65535 f \n`);
  for (let n = 1; n <= count; n++) push(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
function groupRows(rows, dims) {
  const total = rows.reduce((sum, x) => sum + x.qty, 0), groups = new Map();
  for (const x of rows) {
    const key = JSON.stringify(dims.map(d => x[d].toLowerCase()));
    if (!groups.has(key)) groups.set(key, { name: dims.map(d => x[d]).join(' · '), qty: 0, ids: new Set() });
    const g = groups.get(key);
    g.qty += x.qty; g.ids.add(x.id);
  }
  return [...groups.values()].sort((a, b) => b.qty - a.qty).map(g => ({ ...g, pct: Math.round(g.qty * 100 / total) }));
}
async function reportPages() {
  const logo = await new Promise(ok => {
    const img = new Image();
    img.onload = () => ok(img); img.onerror = () => ok(null);
    img.src = 'logo.png';
  });
  const W = 1240, H = 1754, pages = [];
  let canvas, c, y;
  const text = (value, x, top, size = 26, weight = 400, color = '#111', align = 'left', width = 0) => {
    c.font = `${weight} ${size}px system-ui, sans-serif`; c.fillStyle = color; c.textAlign = align; c.textBaseline = 'top';
    let v = String(value);
    if (width && c.measureText(v).width > width) {
      while (v.length > 1 && c.measureText(v + '…').width > width) v = v.slice(0, -1);
      v += '…';
    }
    c.fillText(v, x, top);
  };
  const newPage = () => {
    canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    c = canvas.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    y = 70; pages.push(canvas);
  };
  const room = height => { if (y + height > H - 130) { newPage(); return true; } return false; };

  newPage();
  if (logo) c.drawImage(logo, 70, 60, 190, 190 * logo.height / logo.width);
  text("MIAN SHAFIQ BUSINESS INT'L", W - 70, 80, 34, 800, '#0a2a6b', 'right');
  text('Tyre Survey Report', W - 70, 130, 30, 400, '#b8912c', 'right');
  text('Prepared: ' + showDate(today()) + (readAuth()?.user ? ' · ' + readAuth().user : ''), W - 70, 175, 22, 400, '#555', 'right');
  c.fillStyle = '#d4a92a'; c.fillRect(70, 260, W - 140, 5);
  y = 290;
  const used = [['From', $('rFrom').value && showDate($('rFrom').value)], ['To', $('rTo').value && showDate($('rTo').value)],
    ['Category', $('rCat').value],
    ...FILTERS.map(([id]) => [$(id).previousElementSibling.dataset.name, $(id).value && $(id).selectedOptions[0].textContent])]
    .filter(x => x[1]).map(x => x.join(': '));
  text('Filters: ' + (used.join(' | ') || 'All records'), 70, y, 22, 400, '#555', 'left', W - 140);
  y += 55;
  const count = key => new Set(picked.filter(x => x[key] !== NONE).map(x => x[key].toLowerCase())).size;
  const total = picked.reduce((sum, x) => sum + x.qty, 0);
  [['Vehicles', new Set(picked.map(x => x.id)).size], ['Tyres', total], ['Brands', count('brand')], ['Sizes', count('size')]].forEach(([label, value], i) => {
    const x = 70 + i * 280;
    c.fillStyle = '#eef2fb'; c.fillRect(x, y, 260, 120);
    text(value, x + 130, y + 18, 48, 800, '#0a2a6b', 'center');
    text(label, x + 130, y + 78, 22, 400, '#555', 'center');
  });
  y += 160;

  const table = (title, rows) => {
    const header = () => {
      text(title, 70, y, 30, 800, '#0a2a6b'); y += 46;
      c.fillStyle = '#0a2a6b'; c.fillRect(70, y, W - 140, 42);
      for (const [label, x, align] of [['Name', 85, 'left'], ['Tyres', 760, 'right'], ['Vehicles', 900, 'right'], ['Share', 1010, 'right']])
        text(label, x, y + 9, 22, 700, '#fff', align);
      y += 48;
    };
    room(180); header();
    for (const r of rows) {
      if (room(44)) header();
      text(r.name.replaceAll(NONE, 'Not recorded'), 85, y + 8, 23, 400, '#111', 'left', 570);
      text(r.qty, 760, y + 8, 23, 700, '#111', 'right');
      text(r.ids.size, 900, y + 8, 23, 400, '#111', 'right');
      text(r.pct + '%', 1010, y + 8, 23, 400, '#111', 'right');
      c.fillStyle = '#d4a92a'; c.fillRect(1030, y + 12, 130 * r.pct / 100, 18);
      c.fillStyle = '#e5e7eb'; c.fillRect(70, y + 43, W - 140, 1);
      y += 44;
    }
    y += 36;
  };
  table('Brand share', groupRows(picked, ['brand']));
  table('Size wise', groupRows(picked, ['size']));
  const dims = GROUPS[$('rGroup').value];
  if (!['brand', 'size'].includes(dims.join())) table(dims.map(d => LABEL[d]).join(' + '), groupRows(picked, dims));
  pages.forEach((page, i) => {
    c = page.getContext('2d');
    text('Based only on surveyed vehicles. This is not the market share of the whole country.', 70, H - 90, 20, 400, '#777');
    text(`Page ${i + 1} of ${pages.length}`, W - 70, H - 90, 20, 400, '#777', 'right');
  });
  return pages.map(page => ({ w: W, h: H, jpg: Uint8Array.from(atob(page.toDataURL('image/jpeg', 0.85).split(',')[1]), ch => ch.charCodeAt(0)) }));
}
// Filter ke English naam PDF ke liye (Urdu mode mein label badal jate hain)
for (const [id] of FILTERS) $(id).previousElementSibling.dataset.name = $(id).previousElementSibling.textContent;
$('rPdf').onclick = async () => {
  renderReport();
  if (!picked.length) return alert('Is filter mein koi record nahi.');
  $('rPdf').disabled = true;
  try { download('msb-report-' + today() + '.pdf', makePdf(await reportPages()), 'application/pdf'); }
  catch (e) { alert('PDF nahi bani: ' + (e && e.message || e)); }
  $('rPdf').disabled = false;
};

// ---- Urdu / English: sirf screen ke lafz badalte hain, save data wahi rehta hai ----
const UR = {
  'Username': 'یوزر نیم', 'Password': 'پاس ورڈ', 'Password dobara likhein': 'پاس ورڈ دوبارہ لکھیں',
  'Mobile number (password bhool jayen to, marzi hai)': 'موبائل نمبر (پاس ورڈ بھولنے کی صورت میں، اختیاری)',
  'Password dikhayen': 'پاس ورڈ دکھائیں', 'Login': 'لاگ اِن', 'Password bhool gaye?': 'پاس ورڈ بھول گئے؟',
  'Apna login banayen': 'اپنا لاگ اِن بنائیں', 'Naya password banayen': 'نیا پاس ورڈ بنائیں', 'Login banayen': 'لاگ اِن بنائیں', 'Password badlein': 'پاس ورڈ بدلیں',
  'Username aur password khud rakhein aur kahin likh lein.': 'یوزر نیم اور پاس ورڈ خود رکھیں اور کہیں لکھ لیں۔',
  'Welcome back,': 'خوش آمدید،', 'Let’s Start Your Survey': 'اپنا سروے شروع کریں', 'Track tyres. Drive smarter business.': 'ٹائروں پر نظر رکھیں، کاروبار بہتر بنائیں۔',
  'TYRE SURVEY APP': 'ٹائر سروے ایپ', 'Survey Smarter.': 'بہتر سروے کریں۔', 'Grow Faster.': 'تیزی سے ترقی کریں۔', 'Complete your tyre survey in minutes.': 'چند منٹ میں ٹائر سروے مکمل کریں۔',
  'Start New Survey': 'نیا سروے شروع کریں', 'New Survey': 'نیا سروے', 'Start fresh': 'نیا شروع کریں', 'My Surveys': 'میرے سروے', 'View all': 'سب دیکھیں',
  'Reports': 'رپورٹس', 'Analytics': 'تجزیہ', 'Backup': 'بیک اپ', 'Save data': 'ڈیٹا محفوظ', 'Transporters': 'ٹرانسپورٹرز', 'Shops': 'دکانیں',
  'Total Surveys': 'کل سروے', 'Tyres Covered': 'کل ٹائر', 'Today': 'آج', 'Vehicles': 'گاڑیاں', 'Recent Surveys': 'حالیہ سروے', 'View All ›': 'سب دیکھیں ‹',
  'No surveys yet. Tap “Start New Survey”.': 'ابھی کوئی سروے نہیں۔ "نیا سروے شروع کریں" دبائیں۔',
  'Home': 'ہوم', 'Surveys': 'سروے', 'Profile': 'پروفائل', 'Directory': 'ڈائریکٹری',
  '🔄 App update karein': '🔄 ایپ اپڈیٹ کریں', '💾 Backup lein': '💾 بیک اپ لیں', '📂 Backup wapas laayen': '📂 بیک اپ واپس لائیں', '📱 Recovery number': '📱 ریکوری نمبر', 'Logout': 'لاگ آؤٹ',
  'Naam ya area dhoondein': 'نام یا علاقہ تلاش کریں', '+ Naya Transporter': '+ نیا ٹرانسپورٹر', '+ Nayi Shop': '+ نئی دکان',
  'Company ka naam': 'کمپنی کا نام', 'Shop ka naam': 'دکان کا نام', 'Malik / Contact person': 'مالک / رابطہ شخص', 'Phone': 'فون', 'Doosra contact person': 'دوسرا رابطہ شخص', 'Doosra phone': 'دوسرا فون',
  'City': 'شہر', 'Area': 'علاقہ', 'Address': 'پتہ', 'Location': 'لوکیشن', '📍 Location lein': '📍 لوکیشن لیں',
  'Kaun se brand rakhte hain': 'کون سے برانڈ رکھتے ہیں', 'Kaun se size rakhte hain': 'کون سے سائز رکھتے ہیں', 'Note': 'نوٹ',
  'Office ki tasveer': 'دفتر کی تصویر', 'Shop ki tasveer': 'دکان کی تصویر', 'Visiting card': 'وزٹنگ کارڈ', 'Profile save karein': 'پروفائل محفوظ کریں', 'Cancel': 'منسوخ',
  'Transporter profile': 'ٹرانسپورٹر پروفائل', 'Shop profile': 'دکان کا پروفائل', '‹ Wapas': 'واپس ›', '📍 Map par dekhein': '📍 نقشے پر دیکھیں',
  'Profile edit karein': 'پروفائل میں تبدیلی', 'Profile banayen': 'پروفائل بنائیں', 'Gaarian': 'گاڑیاں', 'Tyre': 'ٹائر', '📊 Report dekhein': '📊 رپورٹ دیکھیں', 'Profile delete karein': 'پروفائل حذف کریں',
  'Abhi koi naam nahi.': 'ابھی کوئی نام نہیں۔', '· Profile nahi bana': '· پروفائل نہیں بنا',
  'Nayi Visit': 'نیا وزٹ', 'Record': 'ریکارڈ', 'Report': 'رپورٹ', 'Badlein': 'بدلیں', 'Shift': 'شفٹ', 'Is record ki detail': 'اس ریکارڈ کی تفصیل',
  'Date': 'تاریخ', 'Surveyor Name': 'سرویئر کا نام', 'Vehicle Category': 'گاڑی کی کیٹیگری', 'Vehicle Type': 'گاڑی کی قسم', '+ Add': '+ شامل کریں', '+ Naya area': '+ نیا علاقہ',
  'Kitne wheeler (kul tyre)': 'کتنے وہیلر (کل ٹائر)', 'Front mein kitne tyre': 'آگے کتنے ٹائر', 'Front ke form': 'آگے کے فارم', 'Rear ke form': 'پیچھے کے فارم',
  'Transporter': 'ٹرانسپورٹر', 'OFF': 'بند', 'ON': 'چالو', '🔒 Shift lock karein': '🔒 شفٹ لاک کریں',
  'Vehicle Number': 'گاڑی نمبر', 'Gaari ki company / model': 'گاڑی کی کمپنی / ماڈل', 'Naam likhein ya neeche se chunein': 'نام لکھیں یا نیچے سے چنیں', 'Koi nahi': 'کوئی نہیں',
  'Route': 'روٹ', 'Driver ka naam': 'ڈرائیور کا نام', 'Contact number': 'رابطہ نمبر', 'Shop': 'دکان',
  'Tyre Quantity': 'ٹائروں کی تعداد', 'Size': 'سائز', 'Brand': 'برانڈ', 'Pattern': 'پیٹرن', 'Load index': 'لوڈ انڈیکس',
  'Aur detail (ply, condition, tread...)': 'مزید تفصیل (پلائی، حالت، ٹریڈ)', 'Ply rating': 'پلائی ریٹنگ', 'Speed symbol': 'اسپیڈ سمبل', 'Condition': 'حالت',
  'Tread depth (mm)': 'ٹریڈ کی گہرائی (mm)', 'Price (Rs)': 'قیمت (روپے)', 'Nahi likha': 'نہیں لکھا',
  'New': 'نیا', 'Good': 'اچھا', 'Average': 'درمیانہ', 'Worn': 'گھسا ہوا', 'Damaged': 'خراب',
  '✏️ Naam': '✏️ نام', 'Koi tyre alag brand ka hai?': 'کوئی ٹائر الگ برانڈ کا ہے؟', 'Sab ek hi brand': 'سب ایک ہی برانڈ', 'Upar wala brand': 'اوپر والا برانڈ',
  'Passenger capacity': 'مسافروں کی گنجائش', 'Loading': 'لوڈنگ', 'Speed (km/h)': 'رفتار (km/h)', 'Tasveerein (4 tak, ek ek kar ke)': 'تصویریں (4 تک، ایک ایک کر کے)',
  'Driver ki baat (note)': 'ڈرائیور کی بات (نوٹ)', 'Dealer rate, stock ki kami, shikayat...': 'ڈیلر ریٹ، اسٹاک کی کمی، شکایت...',
  'Save karein': 'محفوظ کریں', 'Edit cancel karein': 'تبدیلی منسوخ کریں', '⬇️ Aakhri detail copy karein': '⬇️ پچھلی تفصیل کاپی کریں',
  'Location li ja rahi hai...': 'لوکیشن لی جا رہی ہے...', 'Location nahi mili. GPS on karein aur dobara try karein.': 'لوکیشن نہیں ملی۔ GPS آن کریں اور دوبارہ کوشش کریں۔',
  'Vehicle Number ya naam dhoondein': 'گاڑی نمبر یا نام تلاش کریں', 'Sab': 'سب', 'Excel (CSV) nikalein': 'ایکسل (CSV) نکالیں', 'Backup wapas laayen': 'بیک اپ واپس لائیں', 'Edit': 'تبدیلی', 'Delete': 'حذف',
  'Tareekh se': 'تاریخ سے', 'Tareekh tak': 'تاریخ تک', 'Dono': 'دونوں', 'Kis hisaab se': 'کس حساب سے', 'Form': 'فارم',
  '📄 Report PDF nikalein': '📄 رپورٹ PDF نکالیں', 'Report Excel (CSV) nikalein': 'رپورٹ ایکسل (CSV) نکالیں', 'Brands': 'برانڈ', 'Sizes': 'سائز',
  'Is filter mein koi record nahi.': 'اس فلٹر میں کوئی ریکارڈ نہیں۔',
  'Yeh record delete karein?': 'یہ ریکارڈ حذف کریں؟', 'Yeh TBR ki gaari hai, PCR mein add nahi hogi.': 'یہ TBR کی گاڑی ہے، PCR میں شامل نہیں ہوگی۔',
  'Nayi Vehicle Type ka naam': 'گاڑی کی نئی قسم کا نام', 'Naye area ka naam': 'نئے علاقے کا نام', 'Is form ka naam likhein': 'اس فارم کا نام لکھیں',
  'Pehle shift lock karein.': 'پہلے شفٹ لاک کریں۔', 'Vehicle Type chunein.': 'گاڑی کی قسم چنیں۔', 'Vehicle Number likhein.': 'گاڑی نمبر لکھیں۔', 'Tyre Quantity likhein.': 'ٹائروں کی تعداد لکھیں۔',
  'PCR mein truck/bus ki type ya size nahi ho sakti.': 'PCR میں ٹرک یا بس کی قسم یا سائز نہیں ہو سکتا۔',
  'Naam likhein.': 'نام لکھیں۔', 'Is naam ka profile pehle se hai. List mein se usay kholein.': 'اس نام کا پروفائل پہلے سے ہے۔ فہرست میں سے اسے کھولیں۔',
  'Sirf yeh profile delete hogi, survey record rahenge. Delete karein?': 'صرف یہ پروفائل حذف ہوگا، سروے ریکارڈ رہیں گے۔ حذف کریں؟',
  'Yeh backup file theek nahi hai.': 'یہ بیک اپ فائل ٹھیک نہیں ہے۔', 'Backup file Downloads mein save karein?': 'بیک اپ فائل Downloads میں محفوظ کریں؟',
  'App update ho gayi.': 'ایپ اپڈیٹ ہو گئی۔', 'Update ho rahi hai...': 'اپڈیٹ ہو رہی ہے...',
  'Update nahi hui: internet nahi mil raha. Net check kar ke dobara try karein.': 'اپڈیٹ نہیں ہوئی: انٹرنیٹ نہیں مل رہا۔ نیٹ چیک کر کے دوبارہ کوشش کریں۔',
  'Update nahi hui. Internet check karein aur dobara try karein.': 'اپڈیٹ نہیں ہوئی۔ انٹرنیٹ چیک کریں اور دوبارہ کوشش کریں۔',
  'Username aur kam az kam 4 harf ka password likhein.': 'یوزر نیم اور کم از کم 4 حرف کا پاس ورڈ لکھیں۔', 'Dono password ek jaise nahi hain.': 'دونوں پاس ورڈ ایک جیسے نہیں ہیں۔',
  'Mobile number 03 se shuru ho aur 11 hindson ka ho. Ya khali chhor dein.': 'موبائل نمبر 03 سے شروع ہو اور 11 ہندسوں کا ہو، یا خالی چھوڑ دیں۔',
  'Username ya password ghalat hai.': 'یوزر نیم یا پاس ورڈ غلط ہے۔',
  'Is phone par recovery number save nahi hai, is liye number se password nahi badal sakta.': 'اس فون پر ریکوری نمبر محفوظ نہیں، اس لیے نمبر سے پاس ورڈ نہیں بدل سکتا۔',
  'Apna save kiya hua mobile number likhein': 'اپنا محفوظ کیا ہوا موبائل نمبر لکھیں', 'Yeh number save kiye hue number se nahi milta.': 'یہ نمبر محفوظ نمبر سے نہیں ملتا۔',
  'Mobile number likhein (03XXXXXXXXX). Password bhoolne par yahi poochha jayega.': 'موبائل نمبر لکھیں (03XXXXXXXXX)۔ پاس ورڈ بھولنے پر یہی پوچھا جائے گا۔',
  'Number 03 se shuru ho aur 11 hindson ka ho.': 'نمبر 03 سے شروع ہو اور 11 ہندسوں کا ہو۔', 'Recovery number save ho gaya.': 'ریکوری نمبر محفوظ ہو گیا۔',
  'Tasveer nahi khul saki': 'تصویر نہیں کھل سکی',
  'Phone ka storage nahi khul raha. Chrome mein (incognito ke baghair) kholein.': 'فون کی اسٹوریج نہیں کھل رہی۔ Chrome میں (incognito کے بغیر) کھولیں۔'
};
const UR_RULES = [
  [/^Welcome back, (.*)$/, 'خوش آمدید، $1'], [/^\+(\d+) this month$/, '+$1 اس مہینے'],
  [/^(\d+) gaarian$/, '$1 گاڑیاں'], [/^(\d+) gaarian · (\d+)%$/, '$1 گاڑیاں · $2%'],
  [/^(.*) — (\d+) tyre$/, '$1 — $2 ٹائر'], [/· Kul (\d+) tyre$/, '· کل $1 ٹائر'],
  [/(\d+) wheeler(.*?)Transporter ON/, '$1 وہیلر$2ٹرانسپورٹر چالو'], [/(\d+) wheeler/, '$1 وہیلر'],
  [/^(\d+) form banenge: (.*)$/, '$1 فارم بنیں گے: $2'],
  [/^⬆️ (.*) wali detail yahan copy karein$/, '⬆️ $1 والی تفصیل یہاں کاپی کریں'],
  [/^⬇️ (.*) wali detail sab mein copy karein$/, '⬇️ $1 والی تفصیل سب میں کاپی کریں'],
  [/^✕ "(.*)" ko list se hatayen$/, '✕ "$1" کو فہرست سے ہٹائیں'],
  [/^"(.*)" ko list se hatayen\? Save kiye hue record waise hi rahenge\.$/, '"$1" کو فہرست سے ہٹائیں؟ محفوظ ریکارڈ ویسے ہی رہیں گے۔'],
  [/^Yeh gaari pehle (\d+) dafa survey ho chuki hai$/, 'یہ گاڑی پہلے $1 دفعہ سروے ہو چکی ہے'],
  [/^Note: /, 'نوٹ: '], [/^Save ho gaya: (.*)$/, 'محفوظ ہو گیا: $1'], [/^Save nahi hua: (.*)$/, 'محفوظ نہیں ہوا: $1'],
  [/^Yeh baqi hai: (.*)$/, 'یہ باقی ہے: $1'], [/^(.*) isi tareekh mein pehle save ho chuki hai\. Phir bhi save karein\?$/, '$1 اسی تاریخ میں پہلے محفوظ ہو چکی ہے۔ پھر بھی محفوظ کریں؟'],
  [/^(.*) ka phone number bhi yahi hai\. Phir bhi save karein\?$/, '$1 کا فون نمبر بھی یہی ہے۔ پھر بھی محفوظ کریں؟'],
  [/^(\d+) record wapas aa gaye\.$/, '$1 ریکارڈ واپس آ گئے۔'],
  [/^Update nahi hui: is link par app nahi mili \((\d+)\)\. App ka link check karein\.$/, 'اپڈیٹ نہیں ہوئی: اس لنک پر ایپ نہیں ملی ($1)۔ ایپ کا لنک چیک کریں۔']
];
const urduOn = () => { try { return localStorage.getItem('lang') === 'ur'; } catch (e) { return false; } };
function tr(value) {
  const all = String(value), t = all.trim();
  if (!t) return all;
  if (Object.hasOwn(UR, t)) return all.replace(t, () => UR[t]);
  const parts = t.split(' + ');
  if (parts.length > 1 && parts.every(p => Object.hasOwn(UR, p))) return parts.map(p => UR[p]).join(' + ');
  for (const [re, out] of UR_RULES) if (re.test(t)) return all.replace(t, () => t.replace(re, out));
  return all;
}
function translate(node) {
  if (node.nodeType === 3) {
    const el = node.parentElement;
    // Apne likhe hue naam aur select ki values nahi badalti
    if (!el || el.closest('[translate="no"],script,style,textarea') || (el.tagName === 'OPTION' && !el.hasAttribute('value'))) return;
    const next = tr(node.nodeValue);
    if (next !== node.nodeValue) node.nodeValue = next;
  } else if (node.nodeType === 1) {
    if (node.placeholder) { const next = tr(node.placeholder); if (next !== node.placeholder) node.placeholder = next; }
    node.childNodes.forEach(translate);
  }
}
for (const b of document.querySelectorAll('[data-lang]')) {
  b.textContent = urduOn() ? 'English / Roman' : 'اردو';
  b.onclick = () => {
    try { localStorage.setItem('lang', urduOn() ? '' : 'ur'); } catch (e) {}
    location.reload();
  };
}
if (urduOn()) {
  const { alert: say, confirm: ask, prompt: input } = window;
  window.alert = m => say.call(window, tr(m));
  window.confirm = m => ask.call(window, tr(m));
  window.prompt = (m, d) => input.call(window, tr(m), d);
  document.documentElement.dir = 'rtl';
  document.documentElement.lang = 'ur';
  translate(document.body);
  new MutationObserver(list => {
    for (const m of list) if (m.type === 'childList') m.addedNodes.forEach(translate); else translate(m.target);
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder'] });
}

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
function tx(mode, fn) {
  return new Promise((ok, no) => {
    const t = db.transaction('v', mode), req = fn(t.objectStore('v'));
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
    b.className = low(v) === low(current) ? 'on' : '';
    b.onclick = () => action(v);
    el.append(b);
  }
  old.forEach(b => b.remove());
}

// ---- Tyre forms ----
const DEFAULT = { TBR: { wheels: 6, front: 2, ff: 1, rf: 2 }, PCR: { wheels: 4, front: 2, ff: 1, rf: 1 } };
const FIELDS = [['size', 'Size'], ['brand', 'Brand'], ['pattern', 'Pattern'], ['li', 'Load index']];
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
    <button type="button" data-act="mix" style="margin-top:10px"></button><div data-mix hidden></div>
    ${!i && list.length > 1 ? '<button type="button" data-act="copyAll" style="margin-top:8px"></button>' : ''}
  </fieldset>`).join('');
  list.forEach((f, i) => {
    for (const k of ['qty', 'size', 'brand', 'pattern', 'li']) setInput(i, k, f[k]);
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
    brand: inp(i, 'brand').value.trim(),
    pattern: inp(i, 'pattern').value.trim().toUpperCase(),
    li: inp(i, 'li').value.trim()
  };
  const mix = readMix(i);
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
      ...(t && { size: t.size, brand: t.brand, pattern: t.pattern, li: t.li, mix: t.mix }) };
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
  for (const [k] of FIELDS) setInput(to, k, inp(from, k).value);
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
  const brands = names([...all.flatMap(f => [f.brand, ...(f.mix || [])]), ...typed('brand')]);
  forms.forEach((_, i) => {
    const size = low(inp(i, 'size').value), brand = low(inp(i, 'brand').value);
    // Chuna hua brand ho to sirf us ke pattern
    const patterns = upper([...all.filter(f => !brand || low(f.brand) === brand)
      .sort((a, b) => (low(a.size) === size ? 0 : 1) - (low(b.size) === size ? 0 : 1)).map(f => f.pattern),
      ...forms.map((_, k) => !brand || low(inp(k, 'brand').dataset.done) === brand ? inp(k, 'pattern').dataset.done : '')]);
    const lis = names([...all.filter(f => !size || low(f.size) === size).map(f => f.li), ...typed('li')]);
    for (const [k, values] of [['size', sizes], ['brand', brands], ['pattern', patterns], ['li', lis]])
      chips(box(i).querySelector(`[data-chips="${k}"]`), values, inp(i, k).value, v => {
        const before = inp(i, k).value;
        setInput(i, k, v);
        if (k === 'size') { inp(i, k).dataset.prev = before; follow(i); }
        paint();
      });
  });
  for (const [id, key, list] of [['route', 'route', 'routes'], ['loading', 'loading', 'loadings']])
    chips(list, names(records.map(r => r[key])), $(id).value, v => { $(id).value = v; paint(); });

  $('dlBrand').innerHTML = options(brands);
  $('dlSurv').innerHTML = options(names(records.map(r => r.surveyor)));
  $('dlCity').innerHTML = options(names(['Karachi', 'Lahore', 'Faisalabad', 'Multan', 'Hyderabad', ...records.map(r => r.city)]));
}
$('route').onchange = $('loading').onchange = () => setTimeout(paint, 300);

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
  ...records.filter(r => low(r.place) === low(area)).map(r => r.transporter)]);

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
  drawTransporters();
}
function openShift(open) {
  $('shiftBox').hidden = !open; $('shiftBar').hidden = open;
  $('vehicle').hidden = open && !editing;
  for (const id of ['lock', 'catBox', 'transToggle']) $(id).hidden = !!editing;
  $('typeBox').hidden = !editing && !pickedCat;
  $('layoutSet').hidden = Boolean(editing) || !$('type').value;
  $('transBox').hidden = !editing && !shift.useTrans;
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
  $('save').disabled = true;
  try {
    const file = $('photo').files[0];
    const rec = {
      id: editing ? editing.id : Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      date: editing ? $('date').value || editing.date : shift.date,
      cat, type, number, forms: list, pax: $('pax').value,
      ...(editing?.load && { load: editing.load }),
      coords: editing ? coords : shift.coords || coords,
      ...Object.fromEntries([...SHIFT, 'route', 'contact', 'speed', 'loading', 'note'].map(k => [k, $(k).value.trim()])),
      transporter: editing || shift.useTrans ? typedTransporter() : '',
      photo: file ? await shrink(file) : (editing ? editing.photo : '')
    };
    await tx('readwrite', s => s.put(rec));
    if (!editing && shift.useTrans) { shift.transporter = rec.transporter; saveShift(); }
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
const filtered = () => records.filter(r =>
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
  const line = t => esc([t.qty + ' tyre', t.size, t.brand, t.pattern, t.li].filter(Boolean).join(' · '));
  $('cards').innerHTML = rows.map(r => `<div class="card">
    <b>${esc(r.number)}</b> — ${esc(r.type)} (${r.cat})<br>${join(r.date, r.surveyor, r.transporter, r.city, r.place)}<br>
    ${formsOf(r).map(f => esc(f.name + ': ') + line(f) + (f.mix ? esc(' (alag — ' + mixText(f) + ')') : '')).join('<br>')}
    ${r.route || r.contact || r.speed || r.loading ? '<br>' + join(r.route, r.contact, r.speed && r.speed + ' km/h', r.loading) : ''}
    ${r.note ? '<br>Note: ' + esc(r.note) : ''}
    ${r.photo ? `<img src="${esc(r.photo)}" alt="">` : ''}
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
    for (const k of [...SHIFT, 'transporter', 'number', 'pax', 'route', 'contact', 'speed', 'loading', 'note']) $(k).value = r[k] || '';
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
  const head = ['Date','Surveyor','City','Area','Transporter','Vehicle Number','Category','Vehicle Type','Route','Contact','Speed','Loading',
    ...each(i => ['', ' qty', ' size', ' brand', ' pattern', ' LI', ' alag brand'].map(k => `Form ${i + 1}${k}`)),
    'Passengers','Note','GPS'];
  const phone = v => /^0\d{10}$/.test(v || '') ? v.slice(0, 4) + '-' + v.slice(4) : v;
  const rows = list.map(r => {
    const all = formsOf(r);
    return [r.date, r.surveyor, r.city, r.place, r.transporter, r.number, r.cat, r.type, r.route, phone(r.contact), r.speed, r.loading,
      ...each(i => { const t = all[i]; return t ? [t.name, t.qty, t.size, t.brand, t.pattern, t.li, mixText(t)] : Array(7).fill(''); }),
      r.pax, r.note, r.coords];
  });
  download('tyre-survey-' + today() + '.csv', '\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv');
};
$('backup').onclick = () => download('tyre-backup-' + today() + '.json',
  JSON.stringify({ records, custom, lists: saved, formNames, layouts }), 'application/json');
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
  $('recent').innerHTML = last.length ? last.map(r => `<button type="button" class="rec" data-go="tabList">
    <i class="thumb${r.cat === 'PCR' ? ' gold' : ''}">${r.photo ? `<img src="${esc(r.photo)}" alt="">` : '<span class="tyre"></span>'}</i>
    <span class="info"><b>${esc(r.number)}</b><small>${esc(r.route || [r.type, r.place, r.city].filter(Boolean).join(' · '))}</small>
    <small>${esc(niceDate(r.date))} • ${tyresOf(r)} Tyres</small></span><em class="${esc(r.cat)}">${esc(r.cat)}</em></button>`).join('')
    : '<p class="empty">No surveys yet. Tap “Start New Survey”.</p>';
}

(async () => {
  try {
    db = await open();
    records = await tx('readonly', s => s.getAll());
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
const LABEL = { brand: 'Brand', size: 'Size', city: 'City', area: 'Area', transporter: 'Transporter', route: 'Route', type: 'Vehicle Type', pattern: 'Pattern', position: 'Form' };
const GROUPS = [['brand'], ['size'], ['city'], ['route'], ['brand', 'size', 'city'], ['city', 'brand', 'size'],
  ['route', 'brand', 'size'], ['type', 'brand', 'size'], ['brand', 'pattern'], ['area', 'brand', 'size'], ['transporter', 'brand', 'size'], ['position', 'brand', 'size']];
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

let summary = [];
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

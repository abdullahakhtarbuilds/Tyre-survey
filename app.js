const $ = id => document.getElementById(id);
// Har type: [kul tyre, size ke button]
const TYPES = {
  TBR: {
    'Bus': [6, ['295/80R22.5', '315/80R22.5', '11R22.5', '10.00R20']],
    'Coaster': [6, ['7.00R16', '7.50R16']],
    'Mazda': [6, ['7.50R16', '8.25R16']],
    'Truck': [6, ['8.25R16', '10.00R20', '11.00R20']],
    'Dumper': [10, ['11.00R20', '12.00R20']],
    'Oil Bowser': [10, ['11.00R20', '12R22.5']],
    'Trailer': [22, ['11.00R20', '12R22.5', '315/80R22.5']]
  },
  PCR: { 'Car': [4, []], 'Jeep / SUV': [4, []], 'Hiace': [4, ['195R15']], 'Suzuki': [4, []], 'Pickup': [4, []] }
};
let db, records = [], cat = 'TBR', coords = '', editing = null;
const SIDES = ['front', 'rear', 'right'];
const lastSize = { front: '', rear: '' };
// TBR: Front, Rear Left (rear), Rear Right (right). PCR: Front, Rear.
const NAMES = { TBR: { front: 'Front', rear: 'Rear Left', right: 'Rear Right' }, PCR: { front: 'Front', rear: 'Rear' } };
let formNames = {};
try { formNames = JSON.parse(localStorage.getItem('formNames')) || {}; } catch (e) {}
const keepFormNames = () => { try { localStorage.setItem('formNames', JSON.stringify(formNames)); } catch (e) {} };
function formName(c, side, split = c === 'TBR') {
  if (c === 'TBR' && side === 'rear' && !split) return 'Rear';
  return formNames[c + side] || NAMES[c][side];
}
const sidesOf = r => SIDES.filter(side => r[side]).map(side => [side, r[side]]);
// Purane record mein peechay ek hi form tha: usay Left aur Right mein baant dete hain
function splitRear(t) {
  const n = Number(t.qty) || 0, half = Math.ceil(n / 2);
  const isLeft = i => n % 4 === 0 ? i % 4 < 2 : i < half;
  return [true, false].map(left => {
    const part = { ...t, qty: String(left ? half : n - half) };
    delete part.mix;
    const mix = (t.mix || []).filter((_, i) => isLeft(i) === left);
    if (mix.some(Boolean)) part.mix = mix;
    return part;
  });
}
let custom = { TBR: [], PCR: [] };
try { custom = JSON.parse(localStorage.getItem('types')) || custom; } catch (e) {}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const today = () => new Date().toLocaleDateString('en-CA');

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
const qty = side => Math.min(40, Math.max(0, parseInt($(side + 'Qty').value, 10) || 0));
let saved = { areas: [], transporters: {} };
try { saved = { ...saved, ...JSON.parse(localStorage.getItem('lists')) }; } catch (e) {}
const keepLists = () => { try { localStorage.setItem('lists', JSON.stringify(saved)); } catch (e) {} };

function chip(box, label, on, action) {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = label; b.onclick = action;
  if (on) b.className = 'on';
  $(box).append(b);
}
function chips(box, values, current, action) {
  $(box).textContent = '';
  for (const v of values) chip(box, v || 'Koi nahi', v.toLowerCase() === current.toLowerCase(), () => action(v));
}

// Tyre blocks
for (const side of SIDES) {
  $(side).insertAdjacentHTML('beforeend', `
    <label>Tyre Quantity</label><input id="${side}Qty" type="number" min="0" max="40" inputmode="numeric">
    <label>Size</label><input id="${side}Size" list="${side}DlSize"><div id="${side}Sizes" class="chips"></div>
    <label>Brand</label><input id="${side}Brand" list="${side}DlBrand"><div id="${side}Brands" class="chips"></div>
    <label>Pattern</label><input id="${side}Pattern" list="${side}DlPattern">
    <label>Load index</label><input id="${side}Li" list="${side}DlLi">
    <button type="button" id="${side}MixBtn" style="margin-top:10px">Koi tyre alag brand ka hai?</button>
    <div id="${side}Mix" hidden></div>
    <datalist id="${side}DlSize"></datalist><datalist id="${side}DlBrand"></datalist>
    <datalist id="${side}DlPattern"></datalist><datalist id="${side}DlLi"></datalist>`);
  $(side + 'Size').addEventListener('input', () => { follow(side); paint(); });
  $(side + 'Rename').onclick = () => {
    const name = prompt('Is form ka naam likhein', formName(cat, side));
    if (name === null) return;
    if (name.trim()) formNames[cat + side] = name.trim(); else delete formNames[cat + side];
    keepFormNames(); drawLayout();
  };
  $(side + 'Brand').addEventListener('input', paint);
  $(side + 'Qty').addEventListener('input', () => { if (!$(side + 'Mix').hidden) drawMix(side); drawLayout(); });
  $(side + 'MixBtn').onclick = () => {
    if ($(side + 'Mix').hidden) { $(side + 'Mix').hidden = false; $(side + 'MixBtn').textContent = 'Sab ek hi brand'; drawMix(side); }
    else closeMix(side);
  };
}
// Front ka size likhein to Rear Left aur Rear Right mein bhi wahi aa jata hai
function follow(side) {
  if (side === 'right') return;
  const next = side === 'front' ? 'rear' : 'right';
  if (!$(next + 'Size').value || $(next + 'Size').value === lastSize[side]) { $(next + 'Size').value = $(side + 'Size').value; follow(next); }
  lastSize[side] = $(side + 'Size').value;
}
function positions(side, n, split) {
  if (split && side !== 'front') {
    const pair = side === 'rear' ? ['Bahar', 'Andar'] : ['Andar', 'Bahar'];
    return Array.from({ length: n }, (_, i) => (n > 2 ? `Axle ${Math.floor(i / 2) + 1} ` : '') + pair[i % 2]);
  }
  if (n === 2) return ['Left', 'Right'];
  if (side === 'rear' && n % 4 === 0) return Array.from({ length: n }, (_, i) =>
    (n > 4 ? `Axle ${Math.floor(i / 4) + 1} ` : '') + ['Left bahar', 'Left andar', 'Right andar', 'Right bahar'][i % 4]);
  return Array.from({ length: n }, (_, i) => 'Tyre ' + (i + 1));
}
const readMix = side => [...$(side + 'Mix').querySelectorAll('input')].map(i => i.value.trim());
function drawMix(side, values = readMix(side)) {
  $(side + 'Mix').innerHTML = positions(side, qty(side), cat === 'TBR').map((p, i) =>
    `<label>${p}</label><input list="${side}DlBrand" placeholder="Upar wala brand" value="${esc(values[i] || '')}">`).join('');
}
function closeMix(side) {
  $(side + 'Mix').hidden = true; $(side + 'Mix').textContent = '';
  $(side + 'MixBtn').textContent = 'Koi tyre alag brand ka hai?';
}
function drawDiagram() {
  const split = cat === 'TBR';
  const f = qty('front'), left = split ? qty('rear') : Math.floor(qty('rear') / 2), right = split ? qty('right') : Math.ceil(qty('rear') / 2);
  const axle = (a, b) => `<div class="axle"><span>${'<i></i>'.repeat(a)}</span><b></b><span>${'<i></i>'.repeat(b)}</span></div>`;
  let html = f ? axle(Math.floor(f / 2), Math.ceil(f / 2)) : '';
  const rear = Math.max(left, right), per = rear > 1 ? 2 : 1;
  for (let i = 0; i < rear; i += per) html += axle(Math.max(0, Math.min(per, left - i)), Math.max(0, Math.min(per, right - i)));
  const used = split ? SIDES : ['front', 'rear'];
  $('diagram').innerHTML = html + used.map(side => esc(formName(cat, side)) + ' ' + qty(side)).join(' · ') +
    ' · Kul ' + used.reduce((sum, side) => sum + qty(side), 0) + ' tyre';
}
function drawLayout() {
  const split = cat === 'TBR';
  $('layoutBox').hidden = !split;
  $('right').hidden = !split;
  for (const side of SIDES) if (NAMES[cat][side]) $(side + 'Name').textContent = `${formName(cat, side)} — ${qty(side)} tyre`;
  $('copy').textContent = `${formName(cat, 'front')} wali detail sab mein copy karein`;
  if (split) $('copyRight').textContent = `${formName(cat, 'rear')} wali detail yahan copy karein`;
  const total = qty('front') + qty('rear') + (split ? qty('right') : 0);
  $('layouts').textContent = '';
  for (const n of [6, 10, 14, 18, 22]) chip('layouts', n + ' wheeler', total === n, () => setQty(2, n - 2));
  drawDiagram();
}
function setQty(front, rear) {
  const split = cat === 'TBR';
  $('frontQty').value = front;
  $('rearQty').value = split ? Math.ceil(rear / 2) : rear;
  $('rightQty').value = split ? Math.floor(rear / 2) : 0;
  for (const side of SIDES) if (!$(side + 'Mix').hidden) drawMix(side);
  drawLayout();
}

const typeNames = () => names([...Object.keys(TYPES[cat]), ...custom[cat], ...records.filter(r => r.cat === cat).map(r => r.type)]);
function paint() {
  const mine = records.filter(r => r.cat === cat);
  const tyres = mine.flatMap(r => sidesOf(r).map(x => x[1]));
  const type = $('type').value;
  chips('types', typeNames(), type, pickType);
  $('vehicleTitle').textContent = type + ' · ' + cat;
  chip('types', '+ Aur', false, addType);
  const used = mine.filter(r => r.type === type).flatMap(r => sidesOf(r).map(x => x[1].size));
  const sizes = type ? names([...used, ...(TYPES[cat][type]?.[1] || [])]) : [];
  const brands = names(tyres.flatMap(t => [t.brand, ...(t.mix || [])]));
  for (const side of SIDES) {
    const size = $(side + 'Size').value.trim().toUpperCase();
    chips(side + 'Sizes', sizes, $(side + 'Size').value, v => {
      $(side + 'Size').value = v; follow(side); paint();
    });
    chips(side + 'Brands', brands, $(side + 'Brand').value, v => { $(side + 'Brand').value = v; paint(); });
    $(side + 'DlSize').innerHTML = options(sizes);
    $(side + 'DlBrand').innerHTML = options(brands);
    $(side + 'DlPattern').innerHTML = options(names(tyres.filter(t => t.size === size).map(t => t.pattern)));
    $(side + 'DlLi').innerHTML = options(names(tyres.filter(t => t.size === size).map(t => t.li)));
  }
  $('dlSurv').innerHTML = options(names(records.map(r => r.surveyor)));
  $('dlCity').innerHTML = options(names(['Karachi', 'Lahore', 'Faisalabad', 'Multan', 'Hyderabad', ...records.map(r => r.city)]));
  $('dlRoute').innerHTML = options(names(records.map(r => r.route)));
  $('dlLoading').innerHTML = options(names(['Passenger', 'Intercity Cargo', 'Light Load', 'Heavy Load', ...records.map(r => r.loading)]));
}
// Pichli entry wali tadaad aur size khud aa jate hain
function chooseType(name) {
  $('type').value = name;
  const last = records.filter(r => r.cat === cat && r.type === name).pop();
  const total = TYPES[cat][name]?.[0] || (cat === 'TBR' ? 6 : 4);
  setQty(last ? Number(last.front.qty) : 2,
    last ? Number(last.rear.qty) + Number(last.right?.qty || 0) : total - 2);
  $('frontSize').value = lastSize.front = last?.front.size || '';
  $('rearSize').value = lastSize.rear = last?.rear.size || '';
  $('rightSize').value = (last?.right || last?.rear)?.size || '';
  paint();
}
function setCat(c) {
  cat = c;
  $('TBR').classList.toggle('on', c === 'TBR');
  $('PCR').classList.toggle('on', c === 'PCR');
  $('type').value = '';
  $('frontSize').value = $('rearSize').value = $('rightSize').value = lastSize.front = lastSize.rear = '';
  setQty(2, c === 'TBR' ? 4 : 2);
  paint();
}
const wrongForPcr = (type, sizes) => /truck|trailer|bus|coach|coaster|mazda|dumper|bowser|tanker/i.test(type) ||
  sizes.some(s => /R\s*(17\.5|19\.5|22\.5|24\.5)$|^\d{1,2}(\.\d\d)?\s*R\s*(20|24)$/i.test(s));
function addType() {
  const name = (prompt('Nayi Vehicle Type ka naam') || '').trim();
  if (!name) return;
  if (cat === 'PCR' && wrongForPcr(name, [])) return alert('Yeh TBR ki gaari hai, PCR mein add nahi hogi.');
  custom[cat] = names([...custom[cat], name]);
  try { localStorage.setItem('types', JSON.stringify(custom)); } catch (e) {}
  pickType(typeNames().find(t => t.toLowerCase() === name.toLowerCase()));
}
// Edit mein sirf type ka naam badalta hai, tyre detail waisi hi rehti hai
function pickType(name) {
  if (!editing) return chooseType(name);
  $('type').value = name; paint();
}
for (const c of ['TBR', 'PCR']) $(c).onclick = () => {
  if (pickedCat === c) return;
  pickedCat = c; setCat(c); openShift(true);
};
function copyForm(from, to) {
  for (const k of ['Size', 'Brand', 'Pattern', 'Li']) $(to + k).value = $(from + k).value;
}
$('copy').onclick = () => {
  copyForm('front', 'rear'); copyForm('front', 'right');
  lastSize.front = lastSize.rear = $('frontSize').value;
  paint();
};
$('copyRight').onclick = () => { copyForm('rear', 'right'); paint(); };

function tyre(side) {
  const t = {
    qty: $(side + 'Qty').value,
    size: $(side + 'Size').value.trim().toUpperCase(),
    brand: $(side + 'Brand').value.trim(),
    pattern: $(side + 'Pattern').value.trim().toUpperCase(),
    li: $(side + 'Li').value.trim()
  };
  const mix = readMix(side);
  if (mix.some(Boolean)) t.mix = mix;
  return t;
}

// Shift lock
const SHIFT = ['surveyor', 'city', 'place'];
let shift = {}, pickedCat = '', useTrans = false;
try { shift = JSON.parse(localStorage.getItem('day')) || {}; } catch (e) {}
// on = jis din lock kiya. Agle din dobara lock karna hota hai.
const locked = () => Boolean(shift.locked && shift.on === today() && shift.type);
const saveShift = () => { try { localStorage.setItem('day', JSON.stringify(shift)); } catch (e) {} };
const showDate = d => String(d).split('-').reverse().join('-');
const low = v => String(v || '').toLowerCase();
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
  chip('areas', '+ Naya area', false, () => {
    const name = (prompt('Naye area ka naam') || '').trim();
    if (!name) return;
    saved.areas = names([...saved.areas, name]); keepLists();
    setArea(areaNames().find(a => low(a) === low(name)));
  });
  for (const c of ['TBR', 'PCR']) $(c).classList.toggle('on', pickedCat === c);
  $('transOn').classList.toggle('on', useTrans);
  $('transOff').classList.toggle('on', !useTrans);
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
  $('transBox').hidden = !editing && !shift.useTrans;
  $('shiftLegend').textContent = editing ? 'Is record ki detail' : 'Shift';
  $('shiftText').textContent = ['🔒 ' + showDate(shift.date || today()), shift.surveyor, shift.city, shift.place, shift.cat, shift.type,
    shift.useTrans && 'Transporter ON', shift.coords && '📍'].filter(Boolean).join(' · ');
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
  if (shift.type) chooseType(shift.type);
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
  else if (!$('type').value) missing.push('Vehicle Type');
  if (missing.length) return alert('Yeh baqi hai: ' + missing.join(', '));
  const sameArea = shift.place === $('place').value;
  shift = { locked: true, on: today(), date: $('date').value, cat, type: $('type').value, useTrans, coords,
    transporter: sameArea ? shift.transporter : undefined };
  for (const k of SHIFT) shift[k] = $(k).value.trim();
  saveShift(); openShift(false); fillTransporter(); scrollTo(0, 0);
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
  SIDES.forEach(closeMix);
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
  const front = tyre('front'), rear = tyre('rear'), right = cat === 'TBR' ? tyre('right') : null, type = $('type').value;
  const number = $('number').value.trim().toUpperCase();
  if (!type) return alert('Vehicle Type chunein.');
  if (!number) return alert('Vehicle Number likhein.');
  if (front.qty === '' || rear.qty === '' || right?.qty === '') return alert('Tyre Quantity likhein.');
  if (cat === 'PCR' && wrongForPcr(type, [front.size, rear.size])) return alert('PCR mein truck/bus ki type ya size nahi ho sakti.');
  $('save').disabled = true;
  try {
    const file = $('photo').files[0];
    const rec = {
      id: editing ? editing.id : Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      date: editing ? $('date').value || editing.date : shift.date,
      cat, type, number,
      front, rear, ...(right && { right }), load: $('load').value, pax: $('pax').value,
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

// Record
const filtered = () => records.filter(r =>
  (!$('fDate').value || r.date === $('fDate').value) &&
  (!$('fTrans').value || r.transporter === $('fTrans').value)
).sort((a, b) => b.date.localeCompare(a.date) || String(a.transporter || '').localeCompare(String(b.transporter || '')));
const mixText = (side, t, split) => t?.mix ? positions(side, t.mix.length, split).map((p, i) => t.mix[i] && p + ': ' + t.mix[i]).filter(Boolean).join(', ') : '';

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
    ${sidesOf(r).map(([side, t]) => esc(formName(r.cat, side, !!r.right) + ': ') + line(t) + (t.mix ? esc(' (alag — ' + mixText(side, t, !!r.right) + ')') : '')).join('<br>')}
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
    for (const k of [...SHIFT, 'transporter', 'number', 'load', 'pax', 'route', 'contact', 'speed', 'loading', 'note']) $(k).value = r[k] || '';
    coords = r.coords || '';
    const forms = { front: r.front, rear: r.rear, right: r.right };
    if (r.cat === 'TBR' && !r.right) [forms.rear, forms.right] = splitRear(r.rear);
    SIDES.forEach(closeMix);
    for (const side of SIDES) {
      const t = forms[side] || {};
      $(side + 'Qty').value = t.qty || 0;
      for (const [k, v] of [['Size', 'size'], ['Brand', 'brand'], ['Pattern', 'pattern'], ['Li', 'li']]) $(side + k).value = t[v] || '';
      if (t.mix) { $(side + 'Mix').hidden = false; $(side + 'MixBtn').textContent = 'Sab ek hi brand'; drawMix(side, t.mix); }
    }
    lastSize.front = $('frontSize').value; lastSize.rear = $('rearSize').value;
    drawLayout();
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
  const forms = [['front', formName('TBR', 'front')], ['rear', formName('TBR', 'rear') + ' / PCR Rear'], ['right', formName('TBR', 'right')]];
  const head = ['Date','Surveyor','City','Area','Transporter','Vehicle Number','Category','Vehicle Type','Route','Contact','Speed','Loading',
    ...forms.flatMap(([, name]) => ['qty', 'size', 'brand', 'pattern', 'LI'].map(k => name + ' ' + k)),
    'Load kg','Passengers','Note','GPS', ...forms.map(([, name]) => name + ' alag brand')];
  const phone = v => /^0\d{10}$/.test(v || '') ? v.slice(0, 4) + '-' + v.slice(4) : v;
  const t = x => [x.qty, x.size, x.brand, x.pattern, x.li];
  const rows = filtered().map(r => [r.date, r.surveyor, r.city, r.place, r.transporter, r.number, r.cat, r.type, r.route, phone(r.contact), r.speed, r.loading, ...SIDES.flatMap(side => t(r[side] || {})), r.load, r.pax, r.note, r.coords, ...SIDES.map(side => mixText(side, r[side], !!r.right))]);
  download('tyre-survey-' + today() + '.csv', '\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv');
};
$('backup').onclick = () => download('tyre-backup-' + today() + '.json', JSON.stringify({ records, custom, lists: saved, formNames }), 'application/json');
$('restoreBtn').onclick = () => $('restore').click();
$('restore').onchange = async () => {
  try {
    const data = JSON.parse(await $('restore').files[0].text());
    const good = data.records.filter(r => r.id && r.date && r.front && r.rear && (r.cat === 'TBR' || r.cat === 'PCR'));
    await tx('readwrite', s => { good.forEach(r => s.put(r)); });
    for (const c of ['TBR', 'PCR']) custom[c] = names([...custom[c], ...(data.custom?.[c] || [])]);
    saved.areas = names([...saved.areas, ...(data.lists?.areas || [])]);
    for (const [k, v] of Object.entries(data.lists?.transporters || {})) saved.transporters[k] = names([...(saved.transporters[k] || []), ...v]);
    keepLists();
    formNames = { ...data.formNames, ...formNames }; keepFormNames();
    localStorage.setItem('types', JSON.stringify(custom));
    records = await tx('readonly', s => s.getAll());
    render(); alert(good.length + ' record wapas aa gaye.');
  } catch (e) { alert('Yeh backup file theek nahi hai.'); }
  $('restore').value = '';
};

(async () => {
  try {
    db = await open();
    records = await tx('readonly', s => s.getAll());
  } catch (e) { alert('Phone ka storage nahi khul raha. Chrome mein (incognito ke baghair) kholein.'); }
  fillShift();
  if (navigator.storage?.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();

// Login: sirf is phone par app ka taala. Password public code mein nahi hota.
function readAuth() {
  try { return JSON.parse(localStorage.getItem('auth')); } catch (e) { return null; }
}
async function hashPassword(password, salt) {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(salt), iterations: 100000 }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
function showLogin() {
  const auth = readAuth();
  let inside = false;
  try { inside = Boolean(auth) && sessionStorage.getItem('in') === '1'; } catch (e) {}
  $('login').hidden = inside;
  $('loginTitle').textContent = auth ? 'Login' : 'Apna login banayen';
  $('loginBtn').textContent = auth ? 'Login' : 'Login banayen';
  $('pass2Box').hidden = Boolean(auth);
  $('loginHint').textContent = auth ? '' : 'Username aur password khud rakhein aur kahin likh lein.';
}
$('showPass').onchange = () => { $('pass').type = $('pass2').type = $('showPass').checked ? 'text' : 'password'; };
$('loginForm').onsubmit = async e => {
  e.preventDefault();
  const user = $('user').value.trim(), pass = $('pass').value;
  let auth = readAuth();
  try {
    if (!auth) {
      if (!user || pass.length < 4) return alert('Username aur kam az kam 4 harf ka password likhein.');
      if (pass !== $('pass2').value) return alert('Dono password ek jaise nahi hain.');
      const salt = crypto.getRandomValues(new Uint8Array(16)).join('-');
      auth = { user, salt, hash: await hashPassword(pass, salt) };
      localStorage.setItem('auth', JSON.stringify(auth));
    } else if (low(user) !== low(auth.user) || await hashPassword(pass, auth.salt) !== auth.hash) {
      return alert('Username ya password ghalat hai.');
    }
    sessionStorage.setItem('in', '1');
  } catch (err) {
    return alert('Login nahi ho saka: ' + (err && err.message || err));
  }
  $('loginForm').reset(); $('pass').type = $('pass2').type = 'password';
  showLogin();
  if (db && !editing && !locked()) fillShift();
};
$('logout').onclick = () => {
  try { sessionStorage.removeItem('in'); } catch (e) {}
  showLogin();
};
showLogin();

// Report
const NONE = 'Nahi likha';
const LABEL = { brand: 'Brand', size: 'Size', city: 'City', area: 'Area', transporter: 'Transporter', route: 'Route', type: 'Vehicle Type', pattern: 'Pattern', position: 'Form' };
const GROUPS = [['brand'], ['size'], ['city'], ['route'], ['brand', 'size', 'city'], ['city', 'brand', 'size'],
  ['route', 'brand', 'size'], ['type', 'brand', 'size'], ['brand', 'pattern'], ['area', 'brand', 'size'], ['transporter', 'brand', 'size'], ['position', 'brand', 'size']];
const FILTERS = [['rCity', 'city'], ['rRoute', 'route'], ['rBrand', 'brand'], ['rSize', 'size'], ['rArea', 'area'], ['rTrans', 'transporter']];
$('rGroup').innerHTML = GROUPS.map((g, i) => `<option value="${i}">${g.map(d => LABEL[d]).join(' + ')}</option>`).join('');

// Har tyre apne brand mein gina jata hai
const tyreRows = () => records.flatMap(r => sidesOf(r).flatMap(([side, t]) => {
  const main = String(t.brand || NONE), count = new Map();
  for (let i = 0; i < Math.min(40, Number(t.qty) || 0); i++) {
    const brand = String(t.mix?.[i] || main);
    count.set(brand, (count.get(brand) || 0) + 1);
  }
  return [...count].map(([brand, qty]) => ({
    id: r.id, date: r.date, cat: r.cat, qty, brand, position: formName(r.cat, side, !!r.right),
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

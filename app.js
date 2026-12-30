const $ = id => document.getElementById(id);
const DEFAULTS = {
  TBR: { types: ['Bus', 'Truck', 'Trailer'], sizes: ['295/80R22.5', '315/80R22.5'] },
  PCR: { types: ['Van', 'Car', 'Pickup'], sizes: [] }
};
let db, records = [], cat = 'TBR', coords = '', editing = null;
let custom = { TBR: [], PCR: [] };
try { custom = JSON.parse(localStorage.getItem('types')) || custom; } catch (e) {}

const uniq = a => [...new Set(a.filter(Boolean))].sort();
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

// Tyre blocks
for (const side of ['front', 'rear']) {
  $(side).insertAdjacentHTML('beforeend', `
    <label>Tyre ki tadaad</label><input id="${side}Qty" type="number" min="0" inputmode="numeric" required>
    <label>Size</label><input id="${side}Size" list="${side}DlSize">
    <label>Brand</label><input id="${side}Brand" list="${side}DlBrand">
    <label>Pattern</label><input id="${side}Pattern" list="${side}DlPattern">
    <label>Load index</label><input id="${side}Li" list="${side}DlLi">
    <datalist id="${side}DlSize"></datalist><datalist id="${side}DlBrand"></datalist>
    <datalist id="${side}DlPattern"></datalist><datalist id="${side}DlLi"></datalist>`);
  $(side + 'Size').addEventListener('input', suggest);
}

const options = a => a.map(v => `<option value="${esc(v)}">`).join('');
const types = () => uniq([...DEFAULTS[cat].types, ...custom[cat], ...records.filter(r => r.cat === cat).map(r => r.type)]);
const isBus = () => /bus|coach|coaster/i.test($('type').value);

function suggest() {
  const mine = records.filter(r => r.cat === cat);
  const tyres = mine.flatMap(r => [r.front, r.rear]);
  const type = $('type').value;
  const sizes = mine.filter(r => r.type === type).flatMap(r => [r.front.size, r.rear.size]);
  if (cat === 'TBR' && isBus()) sizes.push(...DEFAULTS.TBR.sizes);
  for (const side of ['front', 'rear']) {
    const size = $(side + 'Size').value.trim().toUpperCase();
    $(side + 'DlSize').innerHTML = options(uniq(sizes));
    $(side + 'DlBrand').innerHTML = options(uniq(tyres.map(t => t.brand)));
    $(side + 'DlPattern').innerHTML = options(uniq(tyres.filter(t => t.size === size).map(t => t.pattern)));
    $(side + 'DlLi').innerHTML = options(uniq(tyres.filter(t => t.size === size).map(t => t.li)));
  }
  $('transBox').hidden = !isBus();
  $('dlTrans').innerHTML = options(uniq(records.map(r => r.transporter)));
  $('dlPlace').innerHTML = options(uniq(records.map(r => r.place)));
}
function fillTypes(selected) {
  $('type').innerHTML = '<option value="">Chunein</option>' + types().map(t => `<option>${esc(t)}</option>`).join('');
  $('type').value = selected || '';
}
function setCat(c) {
  cat = c;
  $('TBR').classList.toggle('on', c === 'TBR');
  $('PCR').classList.toggle('on', c === 'PCR');
  fillTypes(); suggest();
}
const wrongForPcr = (type, sizes) =>
  /truck|trailer|bus|coach/i.test(type) || sizes.some(s => /R\s*(19\.5|20|22\.5|24|24\.5)$/i.test(s));

$('TBR').onclick = () => setCat('TBR');
$('PCR').onclick = () => setCat('PCR');
$('type').onchange = suggest;
$('addType').onclick = () => {
  const name = (prompt('Nayi vehicle type ka naam') || '').trim();
  if (!name) return;
  if (cat === 'PCR' && wrongForPcr(name, [])) return alert('Yeh TBR ki gaari hai, PCR mein add nahi hogi.');
  custom[cat] = uniq([...custom[cat], name]);
  try { localStorage.setItem('types', JSON.stringify(custom)); } catch (e) {}
  fillTypes(name); suggest();
};
$('copy').onclick = () => {
  for (const k of ['Size', 'Brand', 'Pattern', 'Li']) $('rear' + k).value = $('front' + k).value;
  suggest();
};
$('gps').onclick = () => {
  $('coords').textContent = 'Location li ja rahi hai...';
  navigator.geolocation.getCurrentPosition(
    p => { coords = p.coords.latitude.toFixed(6) + ',' + p.coords.longitude.toFixed(6); $('coords').textContent = coords; },
    () => { $('coords').textContent = 'Location nahi mili. GPS on karein aur dobara try karein.'; },
    { enableHighAccuracy: true, timeout: 60000 });
};

// Picture ko chota kar ke save karte hain
async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = img.width * k; c.height = img.height * k;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}
const tyre = s => ({
  qty: $(s + 'Qty').value,
  size: $(s + 'Size').value.trim().toUpperCase(),
  brand: $(s + 'Brand').value.trim(),
  pattern: $(s + 'Pattern').value.trim().toUpperCase(),
  li: $(s + 'Li').value.trim()
});
function resetForm() {
  const place = $('place').value;
  $('form').reset(); $('place').value = place;
  coords = ''; editing = null; $('coords').textContent = '';
  $('cancel').hidden = true;
  setCat(cat);
}
$('cancel').onclick = resetForm;

$('form').onsubmit = async e => {
  e.preventDefault();
  const front = tyre('front'), rear = tyre('rear'), type = $('type').value;
  if (cat === 'PCR' && wrongForPcr(type, [front.size, rear.size])) return alert('PCR mein truck/bus ki type ya size nahi ho sakti.');
  $('save').disabled = true;
  try {
    const file = $('photo').files[0];
    const rec = {
      id: editing ? editing.id : Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      date: editing ? editing.date : today(),
      cat, type, number: $('number').value.trim().toUpperCase(),
      transporter: isBus() ? $('transporter').value.trim() : '',
      front, rear, load: $('load').value, pax: $('pax').value,
      place: $('place').value.trim(), coords,
      photo: file ? await shrink(file) : (editing ? editing.photo : '')
    };
    await tx('readwrite', s => s.put(rec));
    records = await tx('readonly', s => s.getAll());
    resetForm();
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
).sort((a, b) => b.date.localeCompare(a.date) || a.transporter.localeCompare(b.transporter));

function render() {
  const sel = $('fTrans').value;
  $('fTrans').innerHTML = '<option value="">Sab</option>' + uniq(records.map(r => r.transporter)).map(t => `<option>${esc(t)}</option>`).join('');
  $('fTrans').value = sel;
  const rows = filtered();
  $('count').textContent = rows.length + ' gaarian';
  const line = t => esc([t.qty + ' tyre', t.size, t.brand, t.pattern, t.li].filter(Boolean).join(' · '));
  $('cards').innerHTML = rows.map(r => `<div class="card">
    <b>${esc(r.number)}</b> — ${esc(r.type)} (${r.cat})<br>${esc(r.date)} · ${esc(r.transporter)} · ${esc(r.place)}<br>
    Aagay: ${line(r.front)}<br>Peechay: ${line(r.rear)}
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
    show(false); setCat(r.cat); editing = r;
    $('type').value = r.type;
    for (const k of ['number', 'transporter', 'load', 'pax', 'place']) $(k).value = r[k];
    for (const s of ['front', 'rear'])
      for (const [k, v] of [['Qty', 'qty'], ['Size', 'size'], ['Brand', 'brand'], ['Pattern', 'pattern'], ['Li', 'li']]) $(s + k).value = r[s][v];
    coords = r.coords; $('coords').textContent = coords;
    $('cancel').hidden = false; suggest(); scrollTo(0, 0);
  }
};
function show(list) {
  $('list').hidden = !list; $('form').hidden = list;
  $('tabList').classList.toggle('on', list); $('tabForm').classList.toggle('on', !list);
  if (list) render();
}
$('tabForm').onclick = () => show(false);
$('tabList').onclick = () => show(true);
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
  const head = ['Date','Transporter','Gaari number','Category','Type','Front qty','Front size','Front brand','Front pattern','Front LI','Rear qty','Rear size','Rear brand','Rear pattern','Rear LI','Load kg','Passengers','Location','GPS'];
  const t = x => [x.qty, x.size, x.brand, x.pattern, x.li];
  const rows = filtered().map(r => [r.date, r.transporter, r.number, r.cat, r.type, ...t(r.front), ...t(r.rear), r.load, r.pax, r.place, r.coords]);
  download('tyre-survey-' + today() + '.csv', '\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv');
};
$('backup').onclick = () => download('tyre-backup-' + today() + '.json', JSON.stringify({ records, custom }), 'application/json');
$('restoreBtn').onclick = () => $('restore').click();
$('restore').onchange = async () => {
  try {
    const data = JSON.parse(await $('restore').files[0].text());
    const good = data.records.filter(r => r.id && r.date && r.front && r.rear && (r.cat === 'TBR' || r.cat === 'PCR'));
    await tx('readwrite', s => { good.forEach(r => s.put(r)); });
    for (const c of ['TBR', 'PCR']) custom[c] = uniq([...custom[c], ...(data.custom?.[c] || [])]);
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
  setCat('TBR');
  if (navigator.storage?.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();

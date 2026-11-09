/**
 * RiadDesk <-> Google Sheet — synchronisation du planning
 * À coller dans la feuille : Extensions > Apps Script. Puis menu « RiadDesk > Installer la synchronisation ».
 *
 * Feuille attendue : un onglet par mois nommé « NOVEMBRE 26 », « DECEMBRE 26 »… ;
 * une ligne « Nom de la chambre » avec les chambres en colonnes ; une ligne par jour (date en colonne A) ;
 * dans les cases : le nom du client, la couleur = la source (vert Booking, jaune Direct, or Agence, rouge annulée).
 */
const RIADDESK_URL = '__RIADDESK_URL__';
const RIADDESK_TOKEN = '__RIADDESK_TOKEN__';

const MONTHS = { JANVIER: 1, FEVRIER: 2, MARS: 3, AVRIL: 4, MAI: 5, JUIN: 6, JUILLET: 7, AOUT: 8, SEPTEMBRE: 9, OCTOBRE: 10, NOVEMBRE: 11, DECEMBRE: 12 };
const COLORS = { booking: '#00ff00', direct: '#ffff00', agency: '#f1c232', expedia: '#ff9900', other: '#cfe2f3', blocked: '#b7b7b7' };

// ---------- Menu ----------
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('RiadDesk')
    .addItem('Synchroniser maintenant', 'syncNow')
    .addItem('Envoyer cet onglet vers RiadDesk', 'pushActiveSheet')
    .addSeparator()
    .addItem('Installer la synchronisation', 'setup')
    .addToUi();
}

/** À lancer une fois : autorise le script, installe les déclencheurs */
function setup() {
  const res = call_({ action: 'config' });
  const props = PropertiesService.getScriptProperties();
  props.setProperty('cursor', String(res.cursor || 0));
  props.setProperty('rooms', JSON.stringify(res.rooms || []));
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('onEditSync').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  ScriptApp.newTrigger('pullFromRiadDesk').timeBased().everyMinutes(1).create();
  // notification non bloquante (une alerte attendrait un clic dans la feuille et ferait expirer le script lancé depuis l'éditeur)
  const msg = 'Synchronisation installée avec « ' + res.property + ' » (' + res.rooms.length + ' chambres).';
  Logger.log(msg);
  SpreadsheetApp.getActive().toast(msg, 'RiadDesk', 10);
}

function syncNow() {
  pushSheet_(SpreadsheetApp.getActiveSheet());
  pullFromRiadDesk();
}

function pushActiveSheet() {
  const r = pushSheet_(SpreadsheetApp.getActiveSheet());
  if (r) SpreadsheetApp.getActive().toast(summary_(r), 'RiadDesk', 8);
}

// ---------- Feuille -> RiadDesk ----------
function onEditSync(e) {
  const sheet = e.range.getSheet();
  if (!parseMonth_(sheet.getName())) return;
  const lay = layout_(sheet);
  if (!lay) return;
  const r1 = e.range.getRow(), r2 = e.range.getLastRow(), c1 = e.range.getColumn(), c2 = e.range.getLastColumn();
  const touchesRoom = lay.columns.some(function (c) { return c.col >= c1 && c.col <= c2; });
  const touchesDay = Object.keys(lay.rowByDay).some(function (d) { const r = lay.rowByDay[d]; return r >= r1 && r <= r2; });
  if (!touchesRoom || !touchesDay) return;
  const res = pushSheet_(sheet);
  if (res && (res.conflicts.length || res.created || res.updated || res.cancelled)) SpreadsheetApp.getActive().toast(summary_(res), 'RiadDesk', 8);
}

function pushSheet_(sheet) {
  const m = parseMonth_(sheet.getName());
  if (!m) return null;
  const lay = layout_(sheet);
  if (!lay) return null;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const range = sheet.getDataRange();
    const display = range.getDisplayValues();
    const colors = range.getBackgrounds();
    const columns = lay.columns.map(function (c) {
      const cells = [];
      Object.keys(lay.rowByDay).forEach(function (day) {
        const r = lay.rowByDay[day] - 1;
        cells.push({ day: Number(day), value: display[r][c.col - 1], color: colors[r][c.col - 1] });
      });
      return { header: c.header, cells: cells };
    });
    // légende de l'onglet (cases « Booking », « Agences », « Direct », « No show »… et leur couleur)
    const legend = [];
    const roomCols = lay.columns.map(function (c) { return c.col - 1; });
    for (let r = 0; r < Math.min(display.length, 20); r++) {
      for (let c = 0; c < display[r].length; c++) {
        const t = fold_(display[r][c]);
        if (roomCols.indexOf(c) < 0 && t && /booking|agen|direct|expedia|no ?show|annul/.test(t)) legend.push({ label: display[r][c], color: colors[r][c] });
      }
    }
    PropertiesService.getScriptProperties().setProperty('hash_' + sheet.getSheetId(), hashSheet_(sheet, lay));
    return call_({ action: 'push_month', year: m.year, month: m.month, sheet: sheet.getName(), columns: columns, legend: legend });
  } finally {
    lock.releaseLock();
  }
}

// ---------- RiadDesk -> feuille ----------
function pullFromRiadDesk() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const cache = {};
    for (let page = 0; page < 5; page++) {
      const res = call_({ action: 'pull', cursor: Number(props.getProperty('cursor') || 0) });
      const ids = [], errors = [];
      res.changes.forEach(function (ch) { apply_(ch, cache, ids, errors); });
      // les cases écrites par RiadDesk ne doivent pas être renvoyées comme « changement de la feuille »
      Object.keys(cache).forEach(function (k) { if (cache[k]) props.setProperty('hash_' + cache[k].sheet.getSheetId(), hashSheet_(cache[k].sheet, cache[k].lay)); });
      if (res.changes.length || errors.length) call_({ action: 'ack', ids: ids, errors: errors });
      props.setProperty('cursor', String(res.cursor));
      if (!res.more) break;
    }
  } finally {
    lock.releaseLock();
  }
  pushChangedTabs_();
}

/**
 * Changer seulement la couleur d'une case ne déclenche pas onEdit.
 * Chaque minute, on compare donc le contenu ET les couleurs des onglets du mois en cours et des 2 suivants,
 * et on renvoie ceux qui ont changé.
 */
function pushChangedTabs_() {
  const props = PropertiesService.getScriptProperties();
  const now = new Date();
  const cache = {};
  for (let i = 0; i < 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const tab = tabFor_(d.getFullYear(), d.getMonth() + 1, cache);
    if (!tab) continue;
    const key = 'hash_' + tab.sheet.getSheetId();
    const h = hashSheet_(tab.sheet, tab.lay);
    const previous = props.getProperty(key);
    if (previous === null) { props.setProperty(key, h); continue; } // première fois : simple mémorisation
    if (previous !== h) {
      const res = pushSheet_(tab.sheet);
      if (res && (res.created || res.updated || res.cancelled || res.conflicts.length)) SpreadsheetApp.getActive().toast(summary_(res), 'RiadDesk', 8);
    }
  }
}

function hashSheet_(sheet, lay) {
  const range = sheet.getDataRange();
  const display = range.getDisplayValues();
  const colors = range.getBackgrounds();
  const parts = [];
  lay.columns.forEach(function (c) {
    Object.keys(lay.rowByDay).forEach(function (day) {
      const r = lay.rowByDay[day] - 1;
      parts.push(display[r][c.col - 1] + '|' + colors[r][c.col - 1]);
    });
  });
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, parts.join('~'), Utilities.Charset.UTF_8);
  return Utilities.base64Encode(digest);
}

function apply_(ch, cache, ids, errors) {
  if (ch.old && ch.old.room) eachNight_(ch.old.room, ch.old.check_in, ch.old.check_out, cache, errors, function (cell) {
    const v = cell.getDisplayValue();
    if (v && guestKey_(v) === guestKey_(ch.old.guest || 'Fermé')) cell.clearContent().setBackground(null);
  });
  const c = ch.current;
  if (c && c.status !== 'cancelled' && c.room) {
    const label = c.status === 'blocked' ? 'Fermé' : c.guest || '—';
    const color = c.status === 'blocked' ? COLORS.blocked : COLORS[c.source] || COLORS.other;
    let ok = true;
    eachNight_(c.room, c.check_in, c.check_out, cache, errors, function (cell, isoDay) {
      const v = cell.getDisplayValue();
      if (v && guestKey_(v) !== guestKey_(label)) {
        ok = false;
        errors.push(c.room + ' ' + isoDay + ' : déjà « ' + v + ' » dans la feuille');
        cell.setNote('RiadDesk : ' + label + ' voulait cette nuit (conflit)');
        return;
      }
      cell.setValue(label).setBackground(color);
    });
    if (ok) ids.push(ch.reservation_id);
  } else if (c) {
    ids.push(ch.reservation_id);
  }
}

/** Appelle fn(cell, 'yyyy-mm-dd') pour chaque nuit [check_in, check_out[ de la chambre */
function eachNight_(room, checkIn, checkOut, cache, errors, fn) {
  let d = new Date(checkIn + 'T00:00:00Z');
  const end = new Date(checkOut + 'T00:00:00Z');
  for (let i = 0; d < end && i < 400; i++) {
    const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
    const isoDay = Utilities.formatString('%04d-%02d-%02d', y, m, day);
    const tab = tabFor_(y, m, cache);
    if (!tab) {
      if (errors.indexOf('onglet ' + m + '/' + y + ' absent') < 0) errors.push('onglet ' + m + '/' + y + ' absent');
    } else {
      const col = tab.lay.columns.filter(function (c) { return roomKey_(c.header) === roomKey_(room); })[0];
      const row = tab.lay.rowByDay[day];
      if (col && row) fn(tab.sheet.getRange(row, col.col), isoDay);
      else if (!col && errors.indexOf('chambre ' + room + ' absente') < 0) errors.push('chambre ' + room + ' absente de la feuille');
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
}

function tabFor_(year, month, cache) {
  const key = year + '-' + month;
  if (key in cache) return cache[key];
  cache[key] = null;
  SpreadsheetApp.getActive().getSheets().forEach(function (s) {
    const m = parseMonth_(s.getName());
    if (m && m.year === year && m.month === month && !cache[key]) {
      const lay = layout_(s);
      if (lay) cache[key] = { sheet: s, lay: lay };
    }
  });
  return cache[key];
}

// ---------- Lecture de la structure d'un onglet ----------
function parseMonth_(name) {
  const n = fold_(name).toUpperCase().match(/([A-Z]+)\s+(\d{2,4})/);
  if (!n || !MONTHS[n[1]]) return null;
  const y = Number(n[2]);
  return { month: MONTHS[n[1]], year: y < 100 ? 2000 + y : y };
}

function layout_(sheet) {
  const m = parseMonth_(sheet.getName());
  const values = sheet.getDataRange().getValues();
  const rooms = JSON.parse(PropertiesService.getScriptProperties().getProperty('rooms') || '[]');
  const known = rooms.map(roomKey_);
  let headerRow = -1;
  for (let r = 0; r < Math.min(values.length, 15); r++) {
    if (fold_(String(values[r][0])).indexOf('nom de la chambre') === 0) { headerRow = r; break; }
  }
  // repli : première ligne qui contient au moins 3 chambres connues
  for (let r = 0; headerRow < 0 && r < Math.min(values.length, 15); r++) {
    const hits = values[r].filter(function (v) { return v && known.indexOf(roomKey_(v)) >= 0; }).length;
    if (hits >= 3) headerRow = r;
  }
  if (headerRow < 0) return null;
  const columns = [];
  for (let c = 1; c < values[headerRow].length; c++) {
    const h = String(values[headerRow][c] || '').trim();
    if (h && known.indexOf(roomKey_(h)) >= 0) columns.push({ col: c + 1, header: h });
  }
  const rowByDay = {};
  // Les dates sont lues dans le fuseau de la FEUILLE (pas celui du projet de script), sinon décalage d'un jour
  const tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  for (let r = headerRow + 1; r < values.length; r++) {
    const v = values[r][0];
    if (v instanceof Date) {
      const ym = Utilities.formatDate(v, tz, 'yyyy-M-d').split('-').map(Number);
      if (ym[1] === m.month) rowByDay[ym[2]] = r + 1;
    } else {
      // date en texte : « Sunday 1 », « Lundi 2 »…
      const t = String(v).match(/^[A-Za-zÀ-ÿ]+\s+(\d{1,2})\s*$/);
      if (t && !rowByDay[Number(t[1])]) rowByDay[Number(t[1])] = r + 1;
    }
  }
  return columns.length ? { columns: columns, rowByDay: rowByDay } : null;
}

// ---------- Utilitaires (mêmes règles que le serveur) ----------
function fold_(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
function roomKey_(s) {
  const w = fold_(s).replace(/[^a-z ]/g, ' ').split(/\s+/).filter(String);
  return (w[w.length - 1] || '').replace(/(.)\1+/g, '$1').slice(0, 5);
}
function guestKey_(s) { return fold_(String(s).split(':')[0]).replace(/\s+\d.*$/, '').replace(/\s+/g, ' ').trim(); }
function summary_(r) {
  let s = r.created + ' créée(s), ' + r.updated + ' modifiée(s), ' + r.cancelled + ' annulée(s)';
  if (r.conflicts.length) s += ' — conflits : ' + r.conflicts.join(' · ');
  return s;
}

function call_(payload) {
  payload.token = RIADDESK_TOKEN;
  const res = UrlFetchApp.fetch(RIADDESK_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true });
  const body = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() >= 300) throw new Error('RiadDesk : ' + (body.error || res.getResponseCode()));
  return body;
}

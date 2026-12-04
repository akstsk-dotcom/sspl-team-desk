// SSPL Task Tracker - web app for the HTML update form (header-driven: finds columns by their names).
// Add this file to the SAME Apps Script project as Code.gs (the one bound to the Sheet).
// Passwords live in Script Properties, never in the HTML file.
// 1) Edit the two passwords below, run setPasswords ONCE, then delete the values from the code.
// 2) Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone.
//    To update later: Deploy > Manage deployments > pencil > Version: New version (the URL stays the same).

function setPasswords() {
  // Prefer: set ADMIN_PW in Project Settings > Script Properties, and never run this.
  // If you do use it: type the new password below, run once, then delete it from the code.
  const pw = 'TYPE-NEW-PASSWORD-HERE';
  if (pw === 'TYPE-NEW-PASSWORD-HERE') throw new Error('No password typed. Nothing was changed.');
  PropertiesService.getScriptProperties().setProperties({ ADMIN_PW: pw });
}
// Employee login = Staff tab "Name" (user name) + "Mobile" (password). Admin login = ankit + ADMIN_PW.

// ---------- shared helpers (also used by Code.gs) ----------
function tab_(ss, names) {
  names = [].concat(names);
  for (const n of names) { const t = ss.getSheetByName(n); if (t) return t; }
  throw new Error("Tab '" + names.join("' or '") + "' not found. Tabs here: " + ss.getSheets().map(x => x.getName()).join(', '));
}
function table_(sheet) {
  const v = sheet.getDataRange().getValues();
  return { sheet: sheet, h: v[0].map(x => String(x).trim().toLowerCase()), rows: v.slice(1) };
}
function col_(T, names, required) {
  for (const n of names) { const i = T.h.indexOf(n); if (i >= 0) return i; }
  for (const n of names) { const i = T.h.findIndex(x => x.indexOf(n) >= 0); if (i >= 0) return i; }
  if (required) throw new Error("Column like '" + names[0] + "' not found in tab '" + T.sheet.getName() + "'. Columns here: " + T.h.join(', '));
  return -1;
}
function appendBy_(sheet, spec) {
  const T = { sheet: sheet, h: sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(x => String(x).trim().toLowerCase()) };
  const row = new Array(T.h.length).fill('');
  spec.forEach(s => { const i = col_(T, s[0], false); if (i >= 0) row[i] = s[1]; });
  sheet.appendRow(row);
}
function getOrCreate_(ss, name, head) {
  let t = ss.getSheetByName(name);
  if (!t) { t = ss.insertSheet(name); t.appendRow(head); }
  return t;
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function norm_(v) { return String(v || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function digits_(v) { return String(v || '').replace(/\D/g, '').slice(-10); }
// returns { role:'admin'|'team', name } or null
function auth_(ss, user, pw) {
  const u = norm_(user), p = String(pw || '');
  if (!u || !p) return null;
  if (u === 'ankit' && p === PropertiesService.getScriptProperties().getProperty('ADMIN_PW')) return { role: 'admin', name: 'Ankit' };
  const S = table_(tab_(ss, 'Staff')), n = col_(S, ['name', 'employee', 'staff'], true), m = col_(S, ['mobile', 'phone', 'whatsapp', 'contact'], true), pc = col_(S, ['pin'], false);
  const hit = S.rows.filter(r => r[n] && (norm_(r[n]) === u || norm_(r[n]).split(' ')[0] === u));
  if (hit.length !== 1) return null;   // unknown, or first name ambiguous: use full name
  const pin = pc >= 0 ? String(hit[0][pc] || '').replace(/\D/g, '') : '';
  if (pin.length >= 4) {
    // a PIN has been issued for this person: it replaces the mobile number as the password
    if (p.replace(/\D/g, '') === pin) return { role: 'team', name: String(hit[0][n]) };
    return null;
  }
  const mob = digits_(hit[0][m]);
  if (mob.length === 10 && digits_(p) === mob && p.replace(/\D/g, '').length >= 10) return { role: 'team', name: String(hit[0][n]) };
  return null;
}
// Admin-only: issue a random 4-digit PIN for every Staff row that doesn't already have one.
// Never overwrites an existing PIN. Creates the 'PIN' column on the Staff tab if it's missing.
function issuePins_(ss) {
  const sheet = tab_(ss, 'Staff');
  const head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(x => String(x).trim().toLowerCase());
  let pinCol = head.indexOf('pin');
  if (pinCol < 0) { pinCol = head.length; sheet.getRange(1, pinCol + 1).setValue('PIN'); }
  const T = table_(sheet), n = col_(T, ['name', 'employee', 'staff'], true);
  const used = {}; T.rows.forEach(r => { const v = String(r[pinCol] || '').replace(/\D/g, ''); if (v) used[v] = true; });
  const issued = [];
  T.rows.forEach((r, i) => {
    if (!r[n]) return;
    const existing = String(r[pinCol] || '').replace(/\D/g, '');
    if (existing.length >= 4) return;   // already has a PIN: never touch it
    let pin;
    do { pin = String(Math.floor(1000 + Math.random() * 9000)); } while (used[pin]);
    used[pin] = true;
    sheet.getRange(i + 2, pinCol + 1).setValue("'" + pin);
    issued.push({ name: String(r[n]), pin: pin });
  });
  return { ok: true, issued: issued };
}
function clean_(v, max) {
  let s = String(v == null ? '' : v).slice(0, max || 200);
  if (/^[=+\-@]/.test(s)) s = "'" + s;   // stop spreadsheet formula injection
  return s;
}

// ---------- web app ----------
function doGet() { return json_({ ok: true, app: 'SSPL Task Tracker' }); }

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents), ss = SpreadsheetApp.getActive(), cache = CacheService.getScriptCache();
    if (/^wb(Activate|Ping|Upload|Withdraw)$/.test(String(req.action))) return json_(wbHandle_(ss, req));   // screen-time app: own PIN login (Wellbeing.gs)
    const key = 'f_' + norm_(req.user).replace(/[^a-z0-9]/g, '').slice(0, 40), fails = Number(cache.get(key) || 0);
    if (fails >= 6) return json_({ ok: false, error: 'Too many wrong attempts. Try again in 15 minutes.' });
    const who = auth_(ss, req.user, req.pw);
    if (!who) { cache.put(key, String(fails + 1), 900); return json_({ ok: false, error: 'Wrong user name or password' }); }
    if (req.action === 'login') out = bootstrap_(ss, who);
    else if (req.action === 'submit') out = submit_(ss, req, who);
    else if (req.action === 'mydesk') out = mydesk_(ss, who);
    else if (req.action === 'admin' && who.role === 'admin') out = adminData_(ss, req.date);
    else if (req.action === 'wbAdmin' && who.role === 'admin') out = wbAdmin_(ss, req);
    else if (req.action === 'reminders' && who.role === 'admin') out = reminders_(ss, Number(req.days) || 14);
    else if (req.action === 'markSent' && who.role === 'admin') out = markSent_(ss, req.row);
    else if (req.action === 'issuePins' && who.role === 'admin') out = issuePins_(ss);
    else if (req.action === 'forDay') out = dayLog_(ss, who, req.employee, req.forDate);
    else out = { ok: false, error: 'Not allowed' };
  } catch (err) { out = { ok: false, error: String(err) }; }
  return json_(out);
}

function staffNames_(ss) {
  const S = table_(tab_(ss, 'Staff')), n = col_(S, ['name', 'employee', 'staff'], true);
  return S.rows.map(r => r[n]).filter(String);
}

function bootstrap_(ss, who) {
  const T = table_(tab_(ss, ['Tasks Master', 'Tasks']));
  const id = col_(T, ['task id', 'id', 'code'], false), emp = col_(T, ['employee', 'owner', 'assigned to', 'person', 'name'], true),
    task = col_(T, ['task name', 'task description', 'task', 'work'], true), fq = col_(T, ['frequency', 'freq', 'when', 'rule'], false);
  let tasks = T.rows.filter(r => r[emp] && r[task]).map((r, i) => ({
    id: id >= 0 && r[id] ? String(r[id]) : 'T' + (i + 2), emp: r[emp], task: r[task], freq: fq >= 0 ? r[fq] : '' }));
  if (who.role !== 'admin') tasks = tasks.filter(t => norm_(t.emp) === norm_(who.name));
  return { ok: true, role: who.role, me: who.name, staff: who.role === 'admin' ? staffNames_(ss) : [who.name], tasks: tasks };
}

// Daily Log needs these headers (row 1): Timestamp, Employee, Task ID, Status, Count, Note, Details
function submit_(ss, req, who) {
  const emp = who.role === 'admin' ? String(req.employee || '') : who.name;
  if (staffNames_(ss).indexOf(emp) < 0) return { ok: false, error: 'Unknown employee' };
  if (who.role === 'admin' && (req.rows || []).some(r => r && r.status === 'Absent')) return { ok: false, error: 'Only the employee can mark absent. Admin can only view.' };
  const rows = (req.rows || []).slice(0, 80), okStatus = ['Done', 'Pending', 'Not applicable', 'Absent'];
  const log = tab_(ss, 'Daily Log');
  const hdr = log.getRange(1, 1, 1, log.getLastColumn()).getValues()[0].map(x => String(x).trim().toLowerCase());
  if (hdr.indexOf('details') < 0) log.getRange(1, log.getLastColumn() + 1).setValue('Details');
  if (hdr.indexOf('report date') < 0) log.getRange(1, log.getLastColumn() + 1).setValue('Report Date');
  const tz = 'Asia/Kolkata', todayS = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  let rdate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.forDate || '')) ? String(req.forDate) : todayS;
  const ageDays = (new Date(todayS) - new Date(rdate)) / 86400000;
  if (ageDays < 0) return { ok: false, error: 'Report date cannot be in the future' };
  if (who.role === 'admin') { if (ageDays > 60) return { ok: false, error: 'Report date must be within the last 60 days' }; }
  else if (ageDays > 2) return { ok: false, error: 'You can only report for today or the last 2 days. Ask Ankit to enter this for you.' };
  let n = 0;
  rows.forEach(r => {
    if (okStatus.indexOf(r.status) < 0) return;
    const f = {}; let total = 0;
    Object.keys(r.fields || {}).slice(0, 20).forEach(k => {
      const v = r.fields[k], lab = clean_(k, 60);
      if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v))) { f[lab] = Number(v); total += Number(v); } else f[lab] = clean_(v, 100);
    });
    appendBy_(log, [[['timestamp', 'date', 'time'], new Date()], [['employee', 'name'], emp],
      [['task id', 'id'], clean_(r.taskId, 40)], [['status'], r.status], [['count', 'qty'], total || Number(r.count) || 0],
      [['note', 'remark'], clean_(r.note, 300)], [['details'], JSON.stringify(f)], [['report date'], rdate]]);
    n++;
  });
  return { ok: true, saved: n };
}

function dayLog_(ss, who, employee, date) {
  const emp = String(employee || '');
  if (who.role !== 'admin' && norm_(emp) !== norm_(who.name)) return { ok: false, error: 'Not allowed' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return { ok: false, error: 'Bad date' };
  const tz = 'Asia/Kolkata';
  const L = table_(tab_(ss, 'Daily Log')), lt = col_(L, ['timestamp', 'date', 'time'], true), le = col_(L, ['employee', 'name'], true),
    ls = col_(L, ['status'], true), li = col_(L, ['task id', 'id'], false), ld = col_(L, ['details'], false),
    ln = col_(L, ['note', 'remark'], false), lr = col_(L, ['report date'], false);
  const dayOf = r => (lr >= 0 && r[lr]) ? (r[lr] instanceof Date ? Utilities.formatDate(r[lr], tz, 'yyyy-MM-dd') : String(r[lr]).slice(0, 10)) : Utilities.formatDate(new Date(r[lt]), tz, 'yyyy-MM-dd');
  // keep only the latest row per Task ID for this employee+date, so an earlier edit doesn't win
  const byTask = {};
  L.rows.forEach(r => { if (!r[lt] || norm_(r[le]) !== norm_(emp) || dayOf(r) !== String(date)) return;
    byTask[li >= 0 ? String(r[li]) : ''] = r; });
  const entries = Object.keys(byTask).map(id => { const r = byTask[id]; let f = {};
    try { f = ld >= 0 && r[ld] ? JSON.parse(r[ld]) : {}; } catch (e) {}
    return { taskId: id, status: String(r[ls] || ''), fields: f, note: ln >= 0 ? String(r[ln] || '') : '' }; });
  return { ok: true, entries: entries };
}

function adminData_(ss, date) {
  const tz = 'Asia/Kolkata', now = new Date(), today = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : Utilities.formatDate(now, tz, 'yyyy-MM-dd'), month = today.slice(0, 7);
  const L = table_(tab_(ss, 'Daily Log')), lt = col_(L, ['timestamp', 'date', 'time'], true), le = col_(L, ['employee', 'name'], true),
    ls = col_(L, ['status'], true), li = col_(L, ['task id', 'id'], false), ld = col_(L, ['details'], false), lr = col_(L, ['report date'], false);
  const dayOf = r => (lr >= 0 && r[lr]) ? (r[lr] instanceof Date ? Utilities.formatDate(r[lr], tz, 'yyyy-MM-dd') : String(r[lr]).slice(0, 10)) : Utilities.formatDate(new Date(r[lt]), tz, 'yyyy-MM-dd');
  const logAll = L.rows.filter(r => r[lt] && dayOf(r) === today);
  // dedupe: if a task was resubmitted (edited and saved again) the same day, keep only the latest
  // row per employee+task so counts/reports aren't inflated by the earlier draft.
  const dedupMap = {}; logAll.forEach(r => { dedupMap[norm_(r[le]) + '|' + (li >= 0 ? String(r[li]) : '')] = r; });
  const log = Object.values(dedupMap);
  const parse = r => { try { return ld >= 0 && r[ld] ? JSON.parse(r[ld]) : {}; } catch (x) { return {}; } };
  // scorecard: % of the last SCORE_DAYS days (excluding today, which is still in progress) that each person
  // logged at least one entry. Also their mobile number, for the "didn't submit" WhatsApp reminder below.
  const SCORE_DAYS = 14, tz2 = tz;
  const scoreDates = []; for (let i = 1; i <= SCORE_DAYS; i++) { const d = new Date(now); d.setDate(d.getDate() - i); scoreDates.push(Utilities.formatDate(d, tz2, 'yyyy-MM-dd')); }
  const byDay = {}; L.rows.forEach(r => { if (!r[lt]) return; const dy = dayOf(r); if (scoreDates.indexOf(dy) < 0) return; (byDay[dy] = byDay[dy] || {})[r[le]] = true; });
  let staffMobile = {}; try { const S = table_(tab_(ss, 'Staff')), sn = col_(S, ['name', 'employee', 'staff'], true), sm = col_(S, ['mobile', 'phone', 'whatsapp', 'contact'], false);
    if (sm >= 0) S.rows.forEach(r => { if (r[sn]) staffMobile[String(r[sn])] = digits_(r[sm]); }); } catch (e) { }
  const people = staffNames_(ss).map(n => {
    const all = log.filter(r => r[le] === n), absRow = all.filter(r => r[ls] === 'Absent'), mine = all.filter(r => r[ls] !== 'Absent'), absent = absRow.length > 0 && mine.length === 0;
    const daysUpdated = scoreDates.filter(dy => byDay[dy] && byDay[dy][n]).length;
    const score = Math.round(100 * daysUpdated / SCORE_DAYS);
    const mob = staffMobile[n] || '';
    const first = String(n).split(' ')[0];
    const waMsg = 'Hi ' + first + ', your Team Desk report for ' + today + ' has not been submitted yet. ' +
      'Please submit it today - this will hamper your salary and your reporting scorecard if it keeps happening. ' +
      'Link: https://akstsk-dotcom.github.io/sspl-team-desk/';
    const wa = (mine.length === 0 && !absent && mob.length === 10) ? 'https://wa.me/91' + mob + '?text=' + encodeURIComponent(waMsg) : '';
    return { name: n, updated: mine.length > 0, done: mine.filter(r => r[ls] === 'Done').length, pending: mine.filter(r => r[ls] === 'Pending').length, score: score, scoreDays: SCORE_DAYS, wa: wa, absent: absent, absentWhy: absent ? String(absRow[absRow.length - 1][col_(L, ['note', 'remark'], false)] || '') : '' };
  });
  // every entry of the day (for employee-wise and task-wise reports) + master task list
  const entries = log.map(r => ({ emp: r[le], id: li >= 0 ? String(r[li]) : '', status: r[ls], details: parse(r),
    note: String(r[col_(L, ['note', 'remark'], false)] || ''), time: Utilities.formatDate(new Date(r[lt]), tz, 'HH:mm') }));
  const M = table_(tab_(ss, ['Tasks Master', 'Tasks'])), mi = col_(M, ['task id', 'id', 'code'], false), me = col_(M, ['employee', 'owner', 'assigned to', 'person', 'name'], true),
    mt = col_(M, ['task name', 'task description', 'task', 'work'], true);
  const master = M.rows.filter(r => r[me] && r[mt]).map((r, i) => ({ id: mi >= 0 && r[mi] ? String(r[mi]) : 'T' + (i + 2), emp: r[me], task: r[mt] }));
  // billing / output report: per person, per counted field, today (numbers only)
  const rep = {}, labels = {};
  log.forEach(r => { const d = parse(r); Object.keys(d).forEach(k => { if (typeof d[k] !== 'number') return;
    if (!/(lp|gate pass|invoice|quotation|e-way|e-invoice|entries|pi |purchase|credit note)/i.test(k)) return;
    labels[k] = 1; rep[r[le]] = rep[r[le]] || {}; rep[r[le]][k] = (rep[r[le]][k] || 0) + d[k]; }); });
  // receiving copies: latest NSH-06 entry this month
  let recv = null;
  if (li >= 0) for (let i = L.rows.length - 1; i >= 0; i--) { const r = L.rows[i];
    if (r[lt] && String(r[li]).indexOf('NSH-06') === 0 && dayOf(r).slice(0, 7) === month) { recv = Object.assign({ by: r[le], on: dayOf(r) }, parse(r)); break; } }
  const Q = table_(tab_(ss, 'Approval Queue')), qs = col_(Q, ['status'], true), qe = col_(Q, ['employee', 'name', 'to'], true),
    qm = col_(Q, ['message', 'text', 'draft'], true), ql = col_(Q, ['link', 'whatsapp'], true), queue = [];
  for (let i = Q.rows.length - 1; i >= 0 && queue.length < 60; i--) {
    if (String(Q.rows[i][qs]) === 'WAITING FOR ANKIT') queue.push({ row: i + 2, emp: Q.rows[i][qe], msg: Q.rows[i][qm], link: Q.rows[i][ql] });
  }
  return { ok: true, today: today, people: people, entries: entries, master: master, report: rep, labels: Object.keys(labels), receiving: recv, queue: queue };
}

function markSent_(ss, row) {
  const q = tab_(ss, 'Approval Queue'), r = Number(row), Q = table_(q), c = col_(Q, ['status'], true);
  if (!(r >= 2 && r <= q.getLastRow())) return { ok: false, error: 'Bad row' };
  q.getRange(r, c + 1).setValue('SENT');
  return { ok: true };
}

// Reminders / follow-ups: reads the Calendar tab (Employee, Task, Rule, Checker). Self-contained rule reader (dueRule_).
function reminders_(ss, days) {
  const tz = 'Asia/Kolkata', C = table_(tab_(ss, 'Calendar'));
  const emp = col_(C, ['employee', 'owner', 'assigned to', 'person', 'name'], true), task = col_(C, ['task name', 'task description', 'task', 'work'], true),
    rule = col_(C, ['rule', 'frequency', 'due', 'when'], true), chk = col_(C, ['checker', 'checked by'], false), id = col_(C, ['task id', 'id'], false);
  const items = [], daily = [], base = new Date();
  C.rows.forEach(r => { if (r[emp] && r[task] && /^daily|every ?day|^daily:?$/i.test(String(r[rule]).trim()))
    daily.push({ emp: r[emp], task: r[task], checker: chk >= 0 ? r[chk] : '' }); });
  for (let k = 0; k <= Math.min(days, 31); k++) {
    const d = new Date(base); d.setDate(d.getDate() + k);
    const rem = new Date(d); rem.setDate(rem.getDate() - 2);
    C.rows.forEach(r => {
      if (!r[emp] || !r[task] || /^daily|every ?day/i.test(String(r[rule]).trim())) return;
      if (dueRule_(r[rule], d)) items.push({ due: Utilities.formatDate(d, tz, 'yyyy-MM-dd'), dayName: Utilities.formatDate(d, tz, 'EEE dd-MMM'),
        remind: k >= 2 ? Utilities.formatDate(rem, tz, 'EEE dd-MMM') : 'now', in: k, emp: r[emp], task: r[task], checker: chk >= 0 ? r[chk] : '', id: id >= 0 ? r[id] : '' });
    });
  }
  return { ok: true, today: Utilities.formatDate(base, tz, 'yyyy-MM-dd'), items: items, daily: daily };
}

// Understands: DAILY, WEEKDAY:5, DOM:4, and plain words like "Daily", "Every Friday", "4th monthly", "15th".
function domHit_(d, n) {
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return d.getDate() === Math.min(n, last);
}
function dueRule_(rule, d) {
  const s = String(rule).trim().toLowerCase();
  if (!s) return false;
  let m = s.match(/^(daily|weekday|dom):?(\d*)$/);
  if (m) {
    if (m[1] === 'daily') return d.getDay() !== 0;
    if (m[1] === 'weekday') return d.getDay() === Number(m[2]);
    return domHit_(d, Number(m[2]));
  }
  if (/^daily|every ?day/.test(s)) return d.getDay() !== 0;
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (let i = 0; i < 7; i++) if (s.indexOf(days[i]) >= 0 || s.indexOf(days[i].slice(0, 3)) === 0) return d.getDay() === i;
  m = s.match(/\b(\d{1,2})(st|nd|rd|th)\b/);
  if (m) return domHit_(d, Number(m[1]));
  return false;
}



// ---------- My Desk: own tasks, checker follow-ups, missing-report alerts (works for every login, admin included) ----------
// Optional: add an "Alias" column in the Staff tab for names used in the Calendar "Checker" column, e.g. Das Da, Sorvesh Ji. Separate several with commas.
function aliases_(ss, who) {
  const full = norm_(who.name), a = [full, full.split(' ')[0]];
  try {
    const S = table_(tab_(ss, 'Staff')), n = col_(S, ['name', 'employee', 'staff'], true), al = col_(S, ['alias', 'also called', 'nickname'], false);
    if (al >= 0) S.rows.forEach(r => { if (norm_(r[n]) === full) String(r[al] || '').split(',').forEach(x => { x = norm_(x); if (x) a.push(x); }); });
  } catch (e) {}
  return a.filter((x, i) => x && a.indexOf(x) === i);
}
function mentions_(text, al) {
  const s = ' ' + norm_(text).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ') + ' ';
  return al.some(a => s.indexOf(' ' + a.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim() + ' ') >= 0);
}
function mydesk_(ss, who) {
  const tz = 'Asia/Kolkata', now = new Date(), f = (d, p) => Utilities.formatDate(d, tz, p), todayS = f(now, 'yyyy-MM-dd');
  const full = norm_(who.name), first = full.split(' ')[0], al = aliases_(ss, who);
  const isMe = v => { const x = norm_(v); return x === full || x === first; };
  const C = table_(tab_(ss, 'Calendar')), emp = col_(C, ['employee', 'owner', 'assigned to', 'person', 'name'], true),
    task = col_(C, ['task name', 'task description', 'task', 'work'], true), rule = col_(C, ['rule', 'frequency', 'due', 'when'], true),
    chk = col_(C, ['checker', 'checked by'], false), cid = col_(C, ['task id', 'id'], false);
  // owner mobiles (for the checker's one-tap WhatsApp nudge)
  const phone = {}; try { const S = table_(tab_(ss, 'Staff')), n = col_(S, ['name', 'employee', 'staff'], true), m = col_(S, ['mobile', 'phone', 'whatsapp', 'contact'], false);
    S.rows.forEach(r => { if (r[n]) phone[norm_(r[n])] = m >= 0 ? digits_(r[m]) : ''; }); } catch (e) {}
  // Daily Log: who reported on which day, which tasks are done today
  const L = table_(tab_(ss, 'Daily Log')), lt = col_(L, ['timestamp', 'date', 'time'], true), le = col_(L, ['employee', 'name'], true),
    ls = col_(L, ['status'], true), li = col_(L, ['task id', 'id'], false), lr = col_(L, ['report date'], false);
  const dayOf = r => (lr >= 0 && r[lr]) ? (r[lr] instanceof Date ? f(r[lr], 'yyyy-MM-dd') : String(r[lr]).slice(0, 10)) : f(new Date(r[lt]), 'yyyy-MM-dd');
  const reported = {}, doneToday = {};
  L.rows.forEach(r => { if (!r[lt] || !r[le]) return; const d = dayOf(r), e = norm_(r[le]);
    reported[e + '|' + d] = 1;
    if (d === todayS && r[ls] === 'Done' && li >= 0) doneToday[e + '|' + String(r[li]).split('#')[0]] = 1; });
  const own = { today: [], upcoming: [], daily: [] }, check = { today: [], ask: [], upcoming: [], daily: [] };
  const mk = (r, d, k) => { const rem = new Date(d); rem.setDate(rem.getDate() - 2); const ow = String(r[emp]), id = cid >= 0 ? String(r[cid] || '') : '';
    const first_ = ow.split(' ')[0], p = phone[norm_(ow)] || '', due = f(d, 'EEE dd-MMM');
    return { id: id, owner: ow, task: String(r[task]), checker: chk >= 0 ? String(r[chk] || '') : '', due: f(d, 'yyyy-MM-dd'), dueName: due, in: k,
      askOn: k >= 2 ? f(rem, 'EEE dd-MMM') : 'now', done: id ? !!doneToday[norm_(ow) + '|' + id] : null,
      wa: p.length === 10 ? 'https://wa.me/91' + p + '?text=' + encodeURIComponent('Hi ' + first_ + ', reminder from ' + who.name + ': "' + r[task] + '" is due ' + (k === 0 ? 'today' : 'on ' + due) + '. Please update it in Team Desk.') : '' }; };
  const isDaily = r => /^daily|every ?day/i.test(String(r[rule]).trim());
  C.rows.forEach(r => {
    if (!r[emp] || !r[task] || !isDaily(r)) return;
    const mine = isMe(r[emp]), chkMe = chk >= 0 && mentions_(r[chk], al) && !mine;
    const it = mk(r, now, 0);
    if (mine) own.daily.push(it);
    if (chkMe) check.daily.push(it);
  });
  for (let k = 0; k <= 14; k++) {
    const d = new Date(now); d.setDate(d.getDate() + k);
    C.rows.forEach(r => {
      if (!r[emp] || !r[task] || isDaily(r) || !dueRule_(r[rule], d)) return;
      const mine = isMe(r[emp]), chkMe = chk >= 0 && mentions_(r[chk], al) && !mine;
      if (!mine && !chkMe) return;
      const it = mk(r, d, k);
      if (mine) (k === 0 ? own.today : own.upcoming).push(it);
      if (chkMe) (k === 0 ? check.today : k <= 2 ? check.ask : check.upcoming).push(it);
    });
  }
  if (now.getDay() !== 0) own.daily.forEach(i => own.today.push(i));   // daily tasks count as today's work (not on Sunday)
  // missing reports: last 3 days (Sundays skipped). Today is flagged from 6 pm; the form is due by 8 pm today, or by 10 am next day.
  const missing = [], staff = staffNames_(ss).map(norm_);
  if (staff.indexOf(full) >= 0) {
    const hm = Number(f(now, 'HH')) * 60 + Number(f(now, 'mm'));
    for (let i = 0; i <= 3; i++) { const d = new Date(now); d.setDate(d.getDate() - i); if (d.getDay() === 0) continue;
      const ds = f(d, 'yyyy-MM-dd'); if (reported[full + '|' + ds]) continue;
      if (i === 0) { if (hm >= 1080) missing.push({ date: ds, label: 'Today', kind: hm >= 1200 ? 'late' : 'due' }); }
      else if (i === 1 && hm < 600) missing.push({ date: ds, label: f(d, 'EEE dd-MMM'), kind: 'prev' });
      else missing.push({ date: ds, label: f(d, 'EEE dd-MMM'), kind: 'missed' }); }
  }
  return { ok: true, today: todayS, me: who.name, role: who.role, own: own, check: check, missing: missing };
}

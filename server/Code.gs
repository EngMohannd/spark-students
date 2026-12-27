/**
 * نظام تسجيل طلاب مؤسسة سبارك للابتكار والإبداع
 * الخادم: Google Apps Script مربوط بملف Google Sheet
 *
 * طريقة التشغيل (مرة واحدة):
 * 1) من ملف الشيت: الإضافات Extensions > Apps Script ، احذف أي كود موجود والصق هذا الملف كاملاً واحفظ.
 * 2) من القائمة العلوية اختر الدالة setup ثم اضغط «تشغيل Run» ووافق على الأذونات.
 * 3) نشر Deploy > نشر جديد New deployment > النوع: تطبيق ويب Web app
 *    - التنفيذ باسم Execute as: أنا Me
 *    - من يمكنه الوصول Who has access: أي شخص Anyone
 *    ثم انسخ رابط تطبيق الويب (ينتهي بـ /exec) وضعه في التطبيق.
 * 4) أول دخول بالمستخدم admin يحدد رمز الدخول (PIN) للمدير. ادخل فوراً بعد النشر.
 */

var ORG_NAME = 'مؤسسة سبارك للابتكار والإبداع';
var TOKEN_DAYS = 30;
var COLORS = { navy: '#0F172A', amber: '#F59E0B', amberLight: '#FEF3C7', zebra: '#F8FAFC', line: '#CBD5E1', white: '#FFFFFF' };

var ROLES = { 'مشاهد': 1, 'إضافة': 2, 'تعديل': 3, 'مدير': 4, 'استقبال': 2, 'مدرب': 2, 'مخصص': 2 };
var ROLE_NAMES = ['مدير', 'استقبال', 'مدرب', 'مشاهد', 'مخصص', 'إضافة', 'تعديل'];
/* Fine-grained permissions (v4). Column «الصلاحيات التفصيلية» in sheet الموظفون holds the keys
   separated by commas; empty = the defaults of the user's role (ROLE_PERMS). */
var PERMS = ['students_add', 'notes', 'students_edit', 'students_delete', 'import', 'programs', 'programs_delete',
  'attendance', 'attendance_own', 'view_own', 'messages', 'reports', 'export', 'print', 'rooms', 'bookings', 'workshops', 'meetings', 'tasks', 'archive_view', 'archive_add', 'daily_review', 'admin'];
var ROLE_PERMS = {
  'مدير': PERMS.filter(function (k) { return k !== 'view_own' && k !== 'attendance_own'; }),
  'استقبال': ['students_add', 'notes', 'students_edit', 'import', 'attendance', 'messages', 'reports', 'export', 'print', 'rooms', 'bookings', 'workshops'],
  'مدرب': ['notes', 'attendance_own', 'view_own', 'messages', 'reports', 'print'],
  'مشاهد': ['reports'],
  'إضافة': ['students_add', 'notes', 'attendance', 'reports', 'export', 'print'],
  'تعديل': ['students_add', 'notes', 'students_edit', 'students_delete', 'import', 'programs', 'attendance', 'messages', 'reports', 'export', 'print', 'rooms', 'bookings', 'workshops'],
  'مخصص': ['reports']
};
var BACKUP_KEEP = 8; // weekly copies kept in Drive
var ATT_STATUS = ['حاضر', 'غائب', 'متأخر', 'بعذر'];
var ATT_KEEP_DAYS = 180; // days of attendance sent to the app

var SH = {
  students: 'الطلاب',
  programs: 'البرامج',
  enroll: 'التسجيل في البرامج',
  cats: 'الفئات العمرية',
  users: 'الموظفون',
  log: 'سجل العمليات',
  att: 'الحضور',
  absence: 'تقرير الغياب',
  shifts: 'دوام الموظفين',
  sms: 'سجل الرسائل',
  stats: 'لوحة الإحصائيات',
  daily: 'التقارير اليومية'
};

var SCHEMA = {
  students: {
    keys: ['id', 'name', 'nid', 'dob', 'age', 'gender', 'category', 'programs', 'phone', 'address', 'grade', 'courses', 'source', 'notes', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt', 'photoConsent', 'wa'],
    heads: ['المعرف', 'الاسم الرباعي', 'رقم الهوية', 'تاريخ الميلاد', 'العمر', 'الجنس', 'الفئة العمرية', 'البرامج والمجموعات', 'رقم جوال ولي الأمر', 'العنوان', 'الصف الدراسي', 'المساقات', 'مصدر الكشف', 'ملاحظات', 'أضيف بواسطة', 'تاريخ الإضافة', 'آخر تعديل بواسطة', 'تاريخ آخر تعديل', 'موافقة التصوير', 'رقم واتساب'],
    widths: [110, 220, 110, 105, 60, 70, 130, 220, 135, 150, 120, 180, 170, 260, 120, 135, 120, 135, 170, 140],
    text: ['id', 'nid', 'dob', 'phone', 'wa']
  },
  programs: {
    keys: ['id', 'name', 'description', 'target', 'minAge', 'maxAge', 'trainer', 'startDate', 'groups', 'status', 'count', 'createdBy', 'createdAt', 'schedule', 'capacity', 'image', 'isPublic', 'waGroups'],
    heads: ['المعرف', 'اسم البرنامج', 'شرح البرنامج', 'الفئة المستهدفة', 'العمر من', 'العمر إلى', 'المدرب / المسؤول', 'تاريخ البدء', 'المجموعات', 'الحالة', 'عدد الطلاب', 'أنشئ بواسطة', 'تاريخ الإنشاء', 'موعد الجلسات', 'عدد المقاعد', 'صورة البرنامج (رابط)', 'يظهر في صفحة التسجيل', 'روابط مجموعات واتساب'],
    widths: [110, 180, 320, 140, 70, 70, 150, 105, 200, 80, 85, 120, 135, 200, 90, 220, 110, 320],
    text: ['id', 'startDate', 'waGroups']
  },
  enroll: {
    keys: ['id', 'programId', 'programName', 'studentId', 'studentName', 'group', 'createdAt', 'createdBy', 'waWelcome', 'waInvite', 'waJoined'],
    heads: ['المعرف', 'معرف البرنامج', 'اسم البرنامج', 'معرف الطالب', 'اسم الطالب', 'المجموعة', 'تاريخ الإضافة', 'بواسطة', 'تاريخ ترحيب واتساب', 'رابط المجموعة المُرسل', 'انضم إلى المجموعة'],
    widths: [110, 110, 180, 110, 220, 130, 135, 120, 135, 260, 260],
    text: ['id', 'programId', 'studentId', 'waWelcome', 'waInvite', 'waJoined']
  },
  cats: {
    keys: ['name', 'min', 'max'],
    heads: ['اسم الفئة العمرية', 'العمر من', 'العمر إلى'],
    widths: [200, 90, 90],
    text: []
  },
  users: {
    keys: ['username', 'name', 'role', 'pinHash', 'active', 'createdAt', 'lastLogin', 'title', 'perms', 'programs'],
    heads: ['اسم المستخدم', 'اسم الموظف', 'الصلاحية', 'رمز الدخول (مشفّر)', 'فعّال', 'تاريخ الإضافة', 'آخر دخول', 'المسمى الوظيفي', 'الصلاحيات التفصيلية', 'البرامج المسندة (معرفات)'],
    widths: [130, 180, 100, 200, 70, 135, 135, 160, 300, 220],
    text: ['username', 'pinHash', 'perms', 'programs']
  },
  att: {
    keys: ['id', 'date', 'programId', 'programName', 'group', 'studentId', 'studentName', 'status', 'note', 'by', 'at'],
    heads: ['المعرف', 'التاريخ', 'معرف البرنامج', 'اسم البرنامج', 'المجموعة', 'معرف الطالب', 'اسم الطالب', 'الحالة', 'ملاحظة', 'بواسطة', 'وقت التسجيل'],
    widths: [110, 100, 110, 180, 120, 110, 220, 80, 220, 110, 135],
    text: ['id', 'date', 'programId', 'studentId']
  },
  shifts: {
    keys: ['id', 'date', 'username', 'name', 'inTime', 'outTime', 'hours', 'inLoc', 'inDist', 'outLoc', 'outDist', 'locFlag', 'late', 'offline', 'inAt', 'outAt'],
    heads: ['المعرف', 'التاريخ', 'اسم المستخدم', 'اسم الموظف', 'وقت الحضور', 'وقت الانصراف', 'ساعات العمل', 'موقع الحضور', 'البعد عن المركز (م)', 'موقع الانصراف', 'بعد الانصراف (م)', 'حالة الموقع', 'تأخير (دقيقة)', 'ملاحظة النظام', 'inAt', 'outAt'],
    widths: [110, 100, 120, 170, 90, 95, 90, 170, 110, 170, 105, 110, 95, 160, 10, 10],
    text: ['id', 'date', 'username', 'inTime', 'outTime', 'inLoc', 'outLoc', 'inAt', 'outAt']
  },
  sms: {
    keys: ['id', 'batch', 'at', 'by', 'name', 'phone', 'prog', 'group', 'status', 'err', 'text'],
    heads: ['المعرف', 'الدفعة', 'التاريخ', 'أرسلها', 'اسم الطالب', 'رقم الجوال', 'البرنامج', 'المجموعة', 'الحالة', 'سبب الفشل', 'نص الرسالة'],
    widths: [10, 10, 135, 130, 200, 115, 150, 110, 80, 200, 420],
    text: ['id', 'batch', 'phone']
  },
  daily: {
    keys: ['id', 'date', 'username', 'name', 'title', 'role', 'status', 'done', 'programs', 'stats', 'issues', 'needs', 'tomorrow', 'notes', 'submittedAt', 'reviewedBy', 'reviewNote', 'reviewedAt'],
    heads: ['المعرف', 'التاريخ', 'اسم المستخدم', 'الموظف', 'المسمى الوظيفي', 'الدور', 'الحالة', 'المهام المنجزة', 'البرامج والجلسات', 'أرقام اليوم', 'التحديات والمشكلات', 'الاحتياجات والطلبات', 'خطة الغد', 'ملاحظات', 'وقت الإرسال', 'راجعه', 'ملاحظة الإدارة', 'وقت المراجعة'],
    widths: [10, 100, 110, 170, 150, 90, 100, 360, 260, 220, 260, 240, 260, 220, 140, 120, 260, 140],
    text: ['id', 'date', 'username']
  },
  log: {
    keys: ['at', 'user', 'action', 'details'],
    heads: ['التاريخ', 'المستخدم', 'العملية', 'التفاصيل'],
    widths: [140, 130, 150, 420],
    text: []
  }
};

var DEFAULT_CATS = [['البراعم', 6, 9], ['الناشئين', 10, 13], ['اليافعين', 14, 17], ['الشباب', 18, 29], ['البالغون', 30, 99]];

/* ===================== Menu & setup ===================== */
function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('⚡ سبارك')
      .addItem('🏠 الصفحة الرئيسية', 'goHome')
      .addItem('🔎 بحث عن طالب', 'goSearch')
      .addItem('🔄 تحديث الكشوفات الآن', 'rebuildViews')
      .addItem('🎨 إعادة ترتيب وتنسيق الملف', 'formatWorkbook')
      .addItem('👁️ إظهار / إخفاء أوراق النظام', 'toggleSystemSheets')
      .addItem('💾 نسخة احتياطية الآن (Google Drive)', 'weeklyBackup')
      .addItem('🛠️ إعداد / إصلاح النظام', 'setup')
      .addToUi();
  } catch (e) {}
  goHome();
}

function setup() {
  var ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, 'students');
  ensureSheet_(ss, 'programs');
  ensureSheet_(ss, 'enroll');
  var cats = ensureSheet_(ss, 'cats');
  if (cats.getLastRow() < 2) cats.getRange(2, 1, DEFAULT_CATS.length, 3).setValues(DEFAULT_CATS);
  var users = ensureSheet_(ss, 'users');
  if (users.getLastRow() < 2) {
    users.getRange(2, 1, 1, 7).setValues([['admin', 'المدير', 'مدير', '', 'نعم', new Date(), '']]);
  }
  try {
    var rule = SpreadsheetApp.newDataValidation().requireValueInList(ROLE_NAMES, true).build();
    users.getRange(2, 3, 500, 1).setDataValidation(rule);
    var rule2 = SpreadsheetApp.newDataValidation().requireValueInList(['نعم', 'لا'], true).build();
    users.getRange(2, 5, 500, 1).setDataValidation(rule2);
    var rule3 = SpreadsheetApp.newDataValidation().requireValueInList(['ذكر', 'أنثى'], true).setAllowInvalid(true).build();
    ss.getSheetByName(SH.students).getRange(2, 6, 3000, 1).setDataValidation(rule3);
  } catch (e) {}
  var shf = ensureSheet_(ss, 'shifts');
  try { shf.hideColumns(15, 2); } catch (e) {}
  var att = ensureSheet_(ss, 'att');
  try {
    var rule4 = SpreadsheetApp.newDataValidation().requireValueInList(ATT_STATUS, true).build();
    att.getRange(2, 8, 5000, 1).setDataValidation(rule4);
  } catch (e) {}
  var smsSh = ensureSheet_(ss, 'sms');
  try { smsSh.hideColumns(1, 2); } catch (e) {}
  ensureSheet_(ss, 'log');
  var dly = ensureSheet_(ss, 'daily');
  try { dly.hideColumns(1, 1); dly.getRange(2, 1, 2000, SCHEMA.daily.keys.length).setWrap(true).setVerticalAlignment('top'); } catch (e) {}
  var rq = ensureSheet_(ss, 'requests');
  try { rq.hideColumns(1, 1); } catch (e) {}
  setupSchedule_(ss);
  setupArchive_(ss);
  archiveSheet_(); regFolder_(); // Drive folder for signed files (also triggers the Drive consent)
  try { MailApp.getRemainingDailyQuota(); } catch (e) {} // consent for the optional archive e-mail
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('salt')) props.setProperty('salt', Utilities.getUuid());
  try {
    var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'rebuildIfDirty'; });
    if (!has) ScriptApp.newTrigger('rebuildIfDirty').timeBased().everyMinutes(1).create();
  } catch (e) {}
  installBackupTrigger_();
  formatWorkbook(); // includes rebuildViews
  return 'تم إعداد النظام';
}

function ensureSheet_(ss, key) {
  var def = SCHEMA[key];
  var sh = ss.getSheetByName(SH[key]);
  if (!sh) sh = ss.insertSheet(SH[key]);
  var n = def.heads.length;
  var cur = sh.getLastColumn() ? sh.getRange(1, 1, 1, Math.max(n, sh.getLastColumn())).getValues()[0] : [];
  if (String(cur[0] || '') !== def.heads[0]) {
    if (sh.getLastRow() === 0) sh.appendRow(def.heads); else { sh.insertRowBefore(1); sh.getRange(1, 1, 1, n).setValues([def.heads]); }
  } else {
    sh.getRange(1, 1, 1, n).setValues([def.heads]);
  }
  styleTable_(sh, def);
  return sh;
}

function styleTable_(sh, def) {
  var n = def.heads.length;
  try {
    sh.setRightToLeft(true);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, n).setBackground(COLORS.navy).setFontColor(COLORS.white).setFontWeight('bold')
      .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
    sh.setRowHeight(1, 36);
    for (var i = 0; i < n; i++) sh.setColumnWidth(i + 1, def.widths[i] || 120);
    def.text.forEach(function (k) {
      var c = def.keys.indexOf(k) + 1; if (c > 0) sh.getRange(2, c, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@');
    });
    var bands = sh.getBandings(); bands.forEach(function (b) { b.remove(); });
    sh.getRange(1, 1, Math.max(sh.getMaxRows(), 2), n).applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false)
      .setHeaderRowColor(COLORS.navy).setFirstRowColor(COLORS.white).setSecondRowColor(COLORS.zebra);
    sh.getRange(1, 1, 1, n).setFontColor(COLORS.white);
  } catch (e) {}
}

/* ===================== Generic table helpers ===================== */
function sheet_(key) {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SH[key]);
  if (!sh) sh = ensureSheet_(ss, key);
  else if (sh.getLastColumn() < SCHEMA[key].heads.length) sh = ensureSheet_(ss, key); // add new columns to existing sheets
  return sh;
}
function readAll_(key) {
  var def = SCHEMA[key], sh = sheet_(key), last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, def.keys.length).getValues();
  var out = [];
  for (var r = 0; r < vals.length; r++) {
    var row = vals[r];
    if (row.join('') === '') continue;
    var o = { _row: r + 2 };
    for (var c = 0; c < def.keys.length; c++) o[def.keys[c]] = cellOut_(row[c]);
    out.push(o);
  }
  return out;
}
function cellOut_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ss");
  if (v === null || v === undefined) return '';
  return v;
}
function toRow_(key, o) {
  return SCHEMA[key].keys.map(function (k) {
    var v = o[k];
    if (v === undefined || v === null) return '';
    if ((k === 'createdAt' || k === 'updatedAt' || k === 'lastLogin' || k === 'at') && v) { var d = new Date(v); return isNaN(d.getTime()) ? v : d; }
    return v;
  });
}
function findRow_(key, field, value) {
  var def = SCHEMA[key], sh = sheet_(key), last = sh.getLastRow();
  if (last < 2) return -1;
  var col = def.keys.indexOf(field) + 1;
  var vals = sh.getRange(2, col, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) if (String(vals[i][0]) === String(value)) return i + 2;
  return -1;
}
function appendObj_(key, o) {
  var sh = sheet_(key), def = SCHEMA[key];
  var row = sh.getLastRow() + 1;
  sh.getRange(row, 1, 1, def.keys.length).setValues([toRow_(key, o)]);
  return row;
}
function appendMany_(key, list) {
  if (!list.length) return;
  var sh = sheet_(key), def = SCHEMA[key];
  sh.getRange(sh.getLastRow() + 1, 1, list.length, def.keys.length).setValues(list.map(function (o) { return toRow_(key, o); }));
}
function updateObj_(key, row, o) {
  var sh = sheet_(key), def = SCHEMA[key];
  sh.getRange(row, 1, 1, def.keys.length).setValues([toRow_(key, o)]);
}
function deleteRows_(key, rows) {
  var sh = sheet_(key);
  rows.sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
}
function strip_(o) { var c = {}; for (var k in o) if (k !== '_row' && k !== 'pinHash') c[k] = o[k]; return c; }
function uid_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 12); }
function nowIso_() { return new Date().toISOString(); }
function clean_(s) { return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim(); }
function digits_(s) { return String(s === null || s === undefined ? '' : s).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/\D/g, ''); }
function normName_(s) {
  return clean_(s).toLowerCase().replace(/[ً-ٰٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s/g, '').replace(/^ال/, '');
}

/* ===================== Auth ===================== */
function hash_(username, pin) {
  var salt = PropertiesService.getScriptProperties().getProperty('salt') || 'spark';
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + String(username).toLowerCase() + '|' + pin, Utilities.Charset.UTF_8);
  return raw.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}
function newToken_(username) {
  var t = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  var props = PropertiesService.getScriptProperties();
  props.setProperty('tok:' + t, JSON.stringify({ u: username, exp: Date.now() + TOKEN_DAYS * 864e5 }));
  // remove expired tokens
  var all = props.getProperties(), now = Date.now();
  for (var k in all) if (k.indexOf('tok:') === 0) { try { if (JSON.parse(all[k]).exp < now) props.deleteProperty(k); } catch (e) { props.deleteProperty(k); } }
  return t;
}
function userFromToken_(token) {
  if (!token) throw err_('AUTH', 'يجب تسجيل الدخول');
  var raw = PropertiesService.getScriptProperties().getProperty('tok:' + token);
  if (!raw) throw err_('AUTH', 'انتهت الجلسة، سجّل الدخول مرة أخرى');
  var t = JSON.parse(raw);
  if (t.exp < Date.now()) throw err_('AUTH', 'انتهت الجلسة، سجّل الدخول مرة أخرى');
  var u = readAll_('users').filter(function (x) { return String(x.username).toLowerCase() === String(t.u).toLowerCase(); })[0];
  if (!u || u.active === 'لا') throw err_('AUTH', 'هذا الحساب موقوف');
  u.permsRaw = u.perms;
  u.perms = permsOf_(u);
  u.level = levelOf_(u);
  return u;
}
function need_(user, level) {
  if ((user.level || 0) < level) throw err_('FORBIDDEN', 'ليست لديك صلاحية لهذه العملية. صلاحيتك: ' + user.role);
}
/* ---- v4 permissions ---- */
function permsOf_(u) {
  var raw = String(u.perms || '').split(/[,،\s]+/).filter(function (k) { return PERMS.indexOf(k) >= 0; });
  if (raw.length) return raw;
  return (ROLE_PERMS[u.role] || ROLE_PERMS['مشاهد']).slice();
}
function levelOf_(u) {
  var p = Array.isArray(u.perms) ? u.perms : permsOf_(u);
  if (p.indexOf('admin') >= 0) return 4;
  if (p.indexOf('students_edit') >= 0 || p.indexOf('programs') >= 0) return 3;
  if (p.indexOf('students_add') >= 0 || p.indexOf('attendance') >= 0 || p.indexOf('attendance_own') >= 0) return 2;
  return 1;
}
function has_(user, perm) { var p = Array.isArray(user.perms) ? user.perms : permsOf_(user); return p.indexOf(perm) >= 0 || (perm !== 'view_own' && p.indexOf('admin') >= 0); }
function needP_(user, perm) {
  if (!has_(user, perm)) throw err_('FORBIDDEN', 'ليست لديك صلاحية لهذه العملية. راجع مدير النظام لتعديل صلاحياتك.');
}
function ownPrograms_(user) { return String(user.programs || '').split(/[,،\s]+/).filter(String); }
/** true when the user only sees the programs assigned to them (e.g. trainer) */
function limited_(user) { return !has_(user, 'admin') && has_(user, 'view_own'); }
function err_(code, msg) { var e = new Error(msg); e.code = code; return e; }

function login_(p) {
  var username = clean_(p.username).toLowerCase(), pin = digits_(p.pin);
  if (!username || pin.length < 4) throw err_('BAD', 'أدخل اسم المستخدم ورمز دخول من 4 أرقام على الأقل');
  var cache = CacheService.getScriptCache(), ck = 'fail:' + username;
  var fails = Number(cache.get(ck) || 0);
  if (fails >= 5) throw err_('LOCKED', 'محاولات كثيرة خاطئة. حاول بعد 10 دقائق');
  var users = readAll_('users');
  var u = users.filter(function (x) { return String(x.username).toLowerCase() === username; })[0];
  if (!u) { cache.put(ck, String(fails + 1), 600); throw err_('LOGIN', 'اسم المستخدم أو رمز الدخول غير صحيح'); }
  if (u.active === 'لا') throw err_('LOGIN', 'هذا الحساب موقوف، راجع المدير');
  var h = hash_(username, pin);
  if (!u.pinHash) {
    u.pinHash = h; // first login sets the PIN
  } else if (u.pinHash !== h) {
    cache.put(ck, String(fails + 1), 600); throw err_('LOGIN', 'اسم المستخدم أو رمز الدخول غير صحيح');
  }
  cache.remove(ck);
  u.lastLogin = nowIso_();
  updateObj_('users', u._row, u);
  log_(username, 'تسجيل دخول', '');
  return { token: newToken_(username), me: meOf_(u) };
}
function meOf_(u) { var perms = permsOf_(u); return { username: u.username, name: u.name, role: u.role, title: u.title || '', level: levelOf_(u), perms: perms, programs: ownPrograms_(u) }; }

/* ===================== Web entry points ===================== */
function doGet(e) {
  if (e && e.parameter && e.parameter.payload) return handle_(e.parameter.payload);
  return json_({ ok: true, app: 'spark-students', version: 2, org: ORG_NAME });
}
function doPost(e) {
  return handle_(e && e.postData ? e.postData.contents : '{}');
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function handle_(body) {
  var p;
  try { p = JSON.parse(body || '{}'); } catch (e) { return json_({ ok: false, code: 'BAD', error: 'طلب غير صالح' }); }
  try {
    return json_({ ok: true, data: dispatch_(p) });
  } catch (e) {
    return json_({ ok: false, code: e.code || 'ERROR', error: e.message || String(e) });
  }
}

function dispatch_(p) {
  var a = p.action;
  if (a === 'ping') return { pong: true, org: ORG_NAME };
  if (a === 'login') return withLock_(function () { return login_(p); }, true);
  if (a === 'pubInfo' || a === 'pubSubmit' || a === 'pubStatus' || a === 'pubAttach') return publicAction_(a, p); // صفحة التسجيل العامة (بدون دخول)
  var user = userFromToken_(p.token);
  switch (a) {
    case 'bootstrap': return bootstrap_(user);
    case 'addProspect': case 'listProspects': case 'updateProspect': case 'convertProspect': return prospectAction_(user, a, p); // طلاب محتملون
    case 'changePin': return withLock_(function () { return changePin_(user, p); });
    case 'addStudent': needP_(user, 'students_add'); return withLock_(function () { return addStudent_(user, p.student, p.force); });
    case 'importStudents': needP_(user, 'import'); return withLock_(function () { return importStudents_(user, p.students || [], p.mode); });
    case 'addNote': needP_(user, 'notes'); return withLock_(function () { return addNote_(user, p.id, p.note); });
    case 'updateStudent': needP_(user, 'students_edit'); return withLock_(function () { return updateStudent_(user, p.student); });
    case 'deleteStudent': needP_(user, 'students_delete'); return withLock_(function () { return deleteStudent_(user, p.id); });
    case 'saveProgram': needP_(user, 'programs'); return withLock_(function () { return saveProgram_(user, p.program); });
    case 'deleteProgram': needP_(user, 'programs_delete'); return withLock_(function () { return deleteProgram_(user, p.id); });
    case 'enroll': needP_(user, 'students_add'); return withLock_(function () { return enroll_(user, p.programId, p.studentIds || [], p.group || ''); });
    case 'setGroups': needP_(user, 'students_edit'); return withLock_(function () { return setGroups_(user, p.programId, p.assignments || [], p.replace); });
    case 'unenroll': needP_(user, 'students_edit'); return withLock_(function () { return unenroll_(user, p.programId, p.studentIds || []); });
    case 'saveCategories': needP_(user, 'admin'); return withLock_(function () { return saveCategories_(user, p.categories || [], p.renames || {}); });
    case 'saveUser': needP_(user, 'admin'); return withLock_(function () { return saveUser_(user, p.user || {}); });
    case 'deleteUser': needP_(user, 'admin'); return withLock_(function () { return deleteUser_(user, p.username); });
    case 'clock': need_(user, 1); return withLock_(function () { return clock_(user, p); });
    case 'saveStaffSettings': needP_(user, 'admin'); return withLock_(function () { return saveStaffSettings_(user, p.settings || {}); });
    case 'setWaCode': case 'saveWaGroup': case 'markWa': needP_(user, 'messages'); return withLock_(function () { return waAction_(user, a, p); });
    case 'logSms': needP_(user, 'messages'); return withLock_(function () { return logSms_(user, p.entries || []); }, true);
    case 'saveAttendance':
      if (!has_(user, 'attendance') && !(has_(user, 'attendance_own') && ownPrograms_(user).indexOf(String(p.programId)) >= 0))
        throw err_('FORBIDDEN', has_(user, 'attendance_own') ? 'هذا البرنامج غير مسند إليك. اطلب من المدير إسناده لك.' : 'ليست لديك صلاحية التحضير');
      return withLock_(function () { return saveAttendance_(user, p); });
    case 'rebuild': need_(user, 3); rebuildViews(); return { rebuilt: true };
    case 'saveDailyReport': need_(user, 1); return withLock_(function () { return saveDailyReport_(user, p.report || {}); }, true);
    case 'listDailyReports': need_(user, 1); return listDailyReports_(user, p);
    case 'reviewDailyReport': needP_(user, 'daily_review'); return withLock_(function () { return reviewDailyReport_(user, p.id, p.note, p.decision); }, true);
    case 'listRequests': case 'reviewRequest': case 'requestDoc': case 'attachRequestDoc': case 'archiveCheck': case 'savePublicSettings': case 'uploadProgramImage': return requestAction_(user, a, p); // طلبات التسجيل الإلكتروني
    case 'saveRoom': case 'deleteRoom': case 'saveSchedSettings': case 'saveBooking': case 'deleteBooking': case 'saveWorkshop': case 'deleteWorkshop': case 'addWorkshopPeople': case 'removeWorkshopPerson': case 'saveWorkshopAttendance': case 'saveMeeting': case 'saveMinutes': case 'deleteMeeting':
    case 'saveTask': case 'setTaskStatus': case 'deleteTask': return withLock_(function () { return scheduleAction_(user, a, p); }); // القاعات والاجتماعات والمهام
    case 'listArchive': case 'searchArchive': case 'uploadArchive': case 'updateArchive': case 'fileInbox': case 'archiveDoc': case 'deleteArchive': return archiveAction_(user, a, p); // أرشيف ملفات المؤسسة
    case 'backupNow': needP_(user, 'admin'); return withLock_(function () { return backupNow_(user); }, true);
    default: throw err_('BAD', 'عملية غير معروفة: ' + a);
  }
}
function withLock_(fn, noDirty) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { var r = fn(); if (!noDirty) markDirty_(); return r; } finally { lock.releaseLock(); }
}
function markDirty_() { PropertiesService.getScriptProperties().setProperty('dirty', String(Date.now())); }
function log_(user, action, details) {
  try { appendObj_('log', { at: nowIso_(), user: user, action: action, details: String(details || '').slice(0, 500) }); } catch (e) {}
}

/* ===================== Read ===================== */
function bootstrap_(user) {
  var data = {
    me: meOf_(user),
    students: readAll_('students').map(strip_),
    programs: readAll_('programs').map(strip_),
    enrollments: readAll_('enroll').map(strip_),
    attendance: attRecent_(),
    categories: readAll_('cats').map(strip_).filter(function (c) { return c.name; }),
    sheetUrl: SpreadsheetApp.getActive().getUrl(),
    serverTime: nowIso_()
  };
  if (limited_(user)) { // trainer: only the students of the programs assigned to them
    var own = ownPrograms_(user);
    data.programs = data.programs.filter(function (x) { return own.indexOf(x.id) >= 0; });
    data.enrollments = data.enrollments.filter(function (e) { return own.indexOf(e.programId) >= 0; });
    var ids = {}; data.enrollments.forEach(function (e) { ids[e.studentId] = true; });
    data.students = data.students.filter(function (s) { return ids[s.id]; });
    data.attendance = data.attendance.filter(function (x) { return own.indexOf(x.programId) >= 0; });
  }
  if (has_(user, 'admin')) { data.users = readAll_('users').map(strip_); data.backup = backupInfo_(); }
  else if (has_(user, 'programs')) data.users = readAll_('users').filter(function (u) { return u.active !== 'لا'; }).map(function (u) { return { username: u.username, name: u.name, title: u.title || '', role: u.role, active: u.active }; });
  if (has_(user, 'messages')) data.smsLog = smsRecent_();
  data.staffSettings = staffSettings_();
  try { data.sched = schedData_(user); } catch (e) { data.schedError = e.message; } // never blocks the student register
  try { data.archive = archOpen_(user); } catch (e) {}
  data.waSettings = waSettings_();
  if (has_(user, 'students_add') || has_(user, 'students_edit')) { try { data.regPending = pendingRequests_(); } catch (e) {} }
  var shifts = shiftsRecent_(user.level >= 4 ? 62 : 45);
  data.shifts = user.level >= 4 ? shifts : shifts.filter(function (x) { return x.username === user.username; });
  return data;
}

/* ===================== Students ===================== */
var STUDENT_FIELDS = ['name', 'nid', 'dob', 'age', 'gender', 'category', 'phone', 'address', 'grade', 'courses', 'source', 'notes', 'wa'];
function sanitizeStudent_(s) {
  var o = {};
  STUDENT_FIELDS.forEach(function (k) { o[k] = s[k] === undefined || s[k] === null ? '' : s[k]; });
  o.name = clean_(o.name);
  o.nid = digits_(o.nid); if (o.nid.length !== 9) o.nid = o.nid ? o.nid : '';
  o.phone = digits_(o.phone);
  o.age = o.age === '' ? '' : Number(o.age);
  if (o.age !== '' && (isNaN(o.age) || o.age < 0 || o.age > 120)) o.age = '';
  ['address', 'grade', 'courses', 'source', 'category', 'gender'].forEach(function (k) { o[k] = clean_(o[k]); });
  o.notes = String(o.notes || '').trim();
  o.wa = waNumber_(o.phone, waCodeOf_(s.wa) || waSettings_().code);
  if (o.gender && o.gender !== 'ذكر' && o.gender !== 'أنثى') o.gender = '';
  return o;
}
function findDup_(all, s, ignoreId) {
  if (s.nid && s.nid.length === 9) {
    var a = all.filter(function (x) { return x.id !== ignoreId && digits_(x.nid) === s.nid; })[0];
    if (a) return { by: 'nid', student: a };
  }
  var nn = normName_(s.name);
  if (nn.length > 3) {
    var b = all.filter(function (x) { return x.id !== ignoreId && normName_(x.name) === nn; })[0];
    if (b) return { by: 'name', student: b };
  }
  return null;
}
function addStudent_(user, s, force) {
  if (!s) throw err_('BAD', 'بيانات الطالب ناقصة');
  var o = sanitizeStudent_(s);
  if (o.name.length < 3) throw err_('BAD', 'اسم الطالب إجباري');
  var all = readAll_('students');
  if (s.id) { var same = all.filter(function (x) { return x.id === s.id; })[0]; if (same) return { student: strip_(same), existed: true }; }
  var dup = findDup_(all, o, null);
  if (dup && dup.by === 'nid') throw err_('DUP', 'رقم الهوية مسجّل مسبقاً باسم: ' + dup.student.name);
  if (dup && !force) throw err_('DUP_NAME', 'يوجد طالب مسجّل بنفس الاسم: ' + dup.student.name);
  o.id = s.id || uid_();
  o.createdBy = user.username; o.createdAt = nowIso_(); o.updatedBy = ''; o.updatedAt = '';
  o.programs = '';
  appendObj_('students', o);
  log_(user.username, 'إضافة طالب', o.name);
  return { student: o };
}
function importStudents_(user, list, mode) {
  var all = readAll_('students'), added = [], updated = 0, skipped = 0, now = nowIso_();
  var byNid = {}, byName = {};
  all.forEach(function (x) { if (digits_(x.nid).length === 9) byNid[digits_(x.nid)] = x; byName[normName_(x.name)] = x; });
  list.forEach(function (raw) {
    var o = sanitizeStudent_(raw); if (o.name.length < 3) { skipped++; return; }
    var ex = (o.nid.length === 9 && byNid[o.nid]) || byName[normName_(o.name)];
    if (ex) {
      if (mode === 'update') {
        var ch = false;
        STUDENT_FIELDS.forEach(function (k) { if ((ex[k] === '' || ex[k] === null) && o[k] !== '') { ex[k] = o[k]; ch = true; } });
        if (ch) { ex.updatedBy = user.username; ex.updatedAt = now; updateObj_('students', ex._row, ex); updated++; } else skipped++;
      } else skipped++;
      return;
    }
    o.id = raw.id || uid_(); o.createdBy = user.username; o.createdAt = now; o.updatedBy = ''; o.updatedAt = ''; o.programs = '';
    added.push(o);
    if (o.nid.length === 9) byNid[o.nid] = o; byName[normName_(o.name)] = o;
  });
  appendMany_('students', added);
  log_(user.username, 'استيراد Excel', 'أضيف ' + added.length + '، حُدّث ' + updated + '، تُخطّي ' + skipped);
  return { added: added.length, updated: updated, skipped: skipped };
}
function updateStudent_(user, s) {
  if (!s || !s.id) throw err_('BAD', 'معرف الطالب مفقود');
  var row = findRow_('students', 'id', s.id);
  if (row < 0) throw err_('NOT_FOUND', 'الطالب غير موجود، ربما حذفه موظف آخر');
  var all = readAll_('students');
  var cur = all.filter(function (x) { return x.id === s.id; })[0];
  if (s.wa === undefined) s.wa = cur.wa; // older app versions don't send it: keep the stored prefix
  var o = sanitizeStudent_(s);
  var oldName = cur.name;
  if (o.name.length < 3) throw err_('BAD', 'اسم الطالب إجباري');
  var dup = findDup_(all, o, s.id);
  if (dup && dup.by === 'nid') throw err_('DUP', 'رقم الهوية مسجّل مسبقاً باسم: ' + dup.student.name);
  STUDENT_FIELDS.forEach(function (k) { cur[k] = o[k]; });
  cur.updatedBy = user.username; cur.updatedAt = nowIso_();
  updateObj_('students', row, cur);
  if (cur.name !== oldName) syncEnrollNames_();
  log_(user.username, 'تعديل طالب', cur.name);
  return { student: strip_(cur) };
}
function addNote_(user, id, note) {
  note = String(note || '').trim();
  if (!note) throw err_('BAD', 'اكتب الملاحظة');
  var row = findRow_('students', 'id', id);
  if (row < 0) throw err_('NOT_FOUND', 'الطالب غير موجود');
  var cur = readAll_('students').filter(function (x) { return x.id === id; })[0];
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy/MM/dd') + ' - ' + (user.name || user.username);
  cur.notes = (cur.notes ? cur.notes + '\n' : '') + '[' + stamp + '] ' + note;
  cur.updatedBy = user.username; cur.updatedAt = nowIso_();
  updateObj_('students', row, cur);
  log_(user.username, 'إضافة ملاحظة', cur.name);
  return { student: strip_(cur) };
}
function deleteStudent_(user, id) {
  var row = findRow_('students', 'id', id);
  if (row < 0) return { deleted: false };
  var name = sheet_('students').getRange(row, 2).getValue();
  sheet_('students').deleteRow(row);
  var rows = readAll_('enroll').filter(function (e) { return e.studentId === id; }).map(function (e) { return e._row; });
  deleteRows_('enroll', rows);
  deleteRows_('att', readAll_('att').filter(function (a) { return a.studentId === id; }).map(function (a) { return a._row; }));
  log_(user.username, 'حذف طالب', name);
  return { deleted: true, id: id };
}
function syncEnrollNames_() {
  var st = {}; readAll_('students').forEach(function (s) { st[s.id] = s.name; });
  var en = readAll_('enroll'); var sh = sheet_('enroll');
  en.forEach(function (e) { if (st[e.studentId] && st[e.studentId] !== e.studentName) sh.getRange(e._row, 5).setValue(st[e.studentId]); });
}

/* ===================== WhatsApp: country prefix, course groups, invitations ===================== */
// Local numbers (059/056) may be registered on WhatsApp under +970 or +972, so the prefix is stored per number.
var WA_CODES = ['970', '972'];
function waSettings_() {
  var c = PropertiesService.getScriptProperties().getProperty('waCode');
  return { code: WA_CODES.indexOf(c) >= 0 ? c : '970' };
}
function waCodeOf_(wa) { var m = digits_(wa).match(/^(970|972)5/); return m ? m[1] : ''; }
function waNumber_(phone, code) { var d = digits_(phone); return phoneValid_(d) ? '+' + code + d.slice(1) : ''; }
/** Fill the WhatsApp number of students added before this column existed (or edited by hand in the sheet) */
function waFill_() {
  var list = readAll_('students'), sh = sheet_('students'), col = SCHEMA.students.keys.indexOf('wa') + 1, def = waSettings_().code;
  var last = sh.getLastRow(); if (!list.length || last < 2) return;
  var range = sh.getRange(2, col, last - 1, 1), vals = range.getValues(), changed = false;
  list.forEach(function (s) {
    var want = waNumber_(s.phone, waCodeOf_(s.wa) || def);
    if (String(vals[s._row - 2][0] || '') !== want) { vals[s._row - 2][0] = want; changed = true; }
  });
  if (changed) { range.setNumberFormat('@'); range.setValues(vals); }
}
function waAction_(user, a, p) {
  if (a === 'setWaCode') return setWaCode_(user, p);
  if (limited_(user) && ownPrograms_(user).indexOf(String(p.programId)) < 0) throw err_('FORBIDDEN', 'هذا البرنامج غير مسند إليك');
  return a === 'saveWaGroup' ? saveWaGroup_(user, p) : markWa_(user, p);
}
/** p.phone: change one number. p.asDefault (admin): change the default, and every student when p.all is set */
function setWaCode_(user, p) {
  var code = String(p.code || ''); if (WA_CODES.indexOf(code) < 0) throw err_('BAD', 'مقدمة واتساب غير صالحة');
  var phone = digits_(p.phone);
  if (p.asDefault) {
    needP_(user, 'admin');
    waFill_(); // numbers without a stored prefix keep the old default
    PropertiesService.getScriptProperties().setProperty('waCode', code);
  } else if (!phoneValid_(phone)) throw err_('BAD', 'رقم الجوال غير صالح');
  var own = null;
  if (!p.asDefault && limited_(user)) { var progs = ownPrograms_(user); own = {}; readAll_('enroll').forEach(function (e) { if (progs.indexOf(e.programId) >= 0) own[e.studentId] = true; }); }
  var n = 0;
  if (!p.asDefault || p.all) {
    var sh = sheet_('students'), col = SCHEMA.students.keys.indexOf('wa') + 1;
    var last = sh.getLastRow(), list = readAll_('students');
    if (own && !list.some(function (s) { return digits_(s.phone) === phone && own[s.id]; })) throw err_('FORBIDDEN', 'هذا الرقم ليس لطالب في برامجك');
    if (list.length) {
      var range = sh.getRange(2, col, last - 1, 1), vals = range.getValues();
      list.forEach(function (s) { if (p.asDefault || digits_(s.phone) === phone) { vals[s._row - 2][0] = waNumber_(s.phone, code); n++; } });
      if (n) { range.setNumberFormat('@'); range.setValues(vals); }
    }
  }
  log_(user.username, 'مقدمة واتساب', '+' + code + (p.asDefault ? ' (افتراضي)' : ' - ' + phone) + ' - ' + n + ' طالب');
  return { changed: n, waSettings: waSettings_() };
}
/** programs.waGroups holds one "group | link" line per WhatsApp group; WA_ALL = the whole program */
var WA_ALL = 'كل البرنامج';
function waLinkClean_(v) { var m = String(v || '').match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9_-]{10,40})/); return m ? 'https://chat.whatsapp.com/' + m[1] : ''; }
function saveWaGroup_(user, p) {
  var prog = readAll_('programs').filter(function (x) { return x.id === p.programId; })[0];
  if (!prog) throw err_('NOT_FOUND', 'البرنامج غير موجود');
  var g = clean_(p.group) || WA_ALL, link = waLinkClean_(p.link);
  if (p.link && !link) throw err_('BAD', 'رابط المجموعة غير صالح. يجب أن يبدأ بـ https://chat.whatsapp.com/');
  var lines = String(prog.waGroups || '').split('\n').filter(function (l) { var i = l.lastIndexOf('|'); return i > 0 && clean_(l.slice(0, i)) !== g; });
  if (link) lines.push(g + ' | ' + link);
  prog.waGroups = lines.join('\n');
  sheet_('programs').getRange(prog._row, SCHEMA.programs.keys.indexOf('waGroups') + 1).setValue(prog.waGroups);
  log_(user.username, link ? 'ربط مجموعة واتساب' : 'إزالة رابط مجموعة واتساب', prog.name + ' - ' + g);
  return { program: strip_(prog) };
}
/** p.set: { waWelcome: ISO date, waInvite: link, waJoined: link } — only the keys that are sent are changed */
function markWa_(user, p) {
  var ids = {}; (p.studentIds || []).forEach(function (i) { ids[i] = true; });
  var set = p.set || {}, vals = {};
  if (set.waWelcome !== undefined) vals.waWelcome = /^\d{4}-\d{2}-\d{2}T/.test(String(set.waWelcome)) ? String(set.waWelcome).slice(0, 24) : '';
  if (set.waInvite !== undefined) vals.waInvite = waLinkClean_(set.waInvite);
  if (set.waJoined !== undefined) vals.waJoined = waLinkClean_(set.waJoined);
  var sh = sheet_('enroll'), n = 0;
  readAll_('enroll').forEach(function (e) {
    if (e.programId !== p.programId || !ids[e.studentId]) return;
    for (var k in vals) sh.getRange(e._row, SCHEMA.enroll.keys.indexOf(k) + 1).setValue(vals[k]);
    n++;
  });
  return { changed: n };
}

/* ===================== Programs ===================== */
function saveProgram_(user, p) {
  if (!p) throw err_('BAD', 'بيانات البرنامج ناقصة');
  var name = clean_(p.name);
  if (name.length < 2) throw err_('BAD', 'اسم البرنامج إجباري');
  var all = readAll_('programs');
  var clash = all.filter(function (x) { return x.id !== p.id && normName_(x.name) === normName_(name); })[0];
  if (clash) throw err_('DUP', 'يوجد برنامج بنفس الاسم');
  var groups = (Array.isArray(p.groups) ? p.groups : String(p.groups || '').split(/[،,\n]/)).map(clean_).filter(String);
  var o = {
    name: name, description: String(p.description || '').trim(), target: clean_(p.target),
    minAge: p.minAge === '' || p.minAge === null || p.minAge === undefined ? '' : Number(p.minAge),
    maxAge: p.maxAge === '' || p.maxAge === null || p.maxAge === undefined ? '' : Number(p.maxAge),
    trainer: clean_(p.trainer), startDate: clean_(p.startDate), groups: groups.join('، '), status: clean_(p.status) || 'نشط',
    schedule: clean_(p.schedule).slice(0, 120)
  };
  if (p.schedule === undefined) delete o.schedule; // older app versions don't send it: keep the stored value
  if (p.capacity !== undefined) { var cap = digits_(p.capacity); o.capacity = cap ? Number(cap) : ''; }
  if (p.image !== undefined) o.image = /^https:\/\/\S+$/.test(String(p.image || '').trim()) ? String(p.image).trim().slice(0, 500) : '';
  if (p.isPublic !== undefined) o.isPublic = p.isPublic === true || p.isPublic === 'نعم' ? 'نعم' : 'لا';
  try { CacheService.getScriptCache().remove('pubInfo'); } catch (e) {}
  var cur = p.id ? all.filter(function (x) { return x.id === p.id; })[0] : null;
  if (cur) {
    var oldName = cur.name;
    for (var k in o) cur[k] = o[k];
    updateObj_('programs', cur._row, cur);
    if (oldName !== cur.name) {
      var sh = sheet_('enroll');
      readAll_('enroll').forEach(function (e) { if (e.programId === cur.id) sh.getRange(e._row, 3).setValue(cur.name); });
    }
    log_(user.username, 'تعديل برنامج', cur.name);
    return { program: strip_(cur) };
  }
  o.id = p.id || uid_(); o.count = 0; o.createdBy = user.username; o.createdAt = nowIso_();
  appendObj_('programs', o);
  log_(user.username, 'إضافة برنامج', o.name);
  return { program: o };
}
function deleteProgram_(user, id) {
  var row = findRow_('programs', 'id', id);
  if (row < 0) return { deleted: false };
  var name = sheet_('programs').getRange(row, 2).getValue();
  sheet_('programs').deleteRow(row);
  deleteRows_('enroll', readAll_('enroll').filter(function (e) { return e.programId === id; }).map(function (e) { return e._row; }));
  deleteRows_('att', readAll_('att').filter(function (a) { return a.programId === id; }).map(function (a) { return a._row; }));
  log_(user.username, 'حذف برنامج', name);
  return { deleted: true, id: id };
}
function enroll_(user, programId, ids, group) {
  var prog = readAll_('programs').filter(function (x) { return x.id === programId; })[0];
  if (!prog) throw err_('NOT_FOUND', 'البرنامج غير موجود');
  var students = {}; readAll_('students').forEach(function (s) { students[s.id] = s; });
  var existing = {}; readAll_('enroll').forEach(function (e) { if (e.programId === programId) existing[e.studentId] = e; });
  var add = [], now = nowIso_(), moved = 0;
  group = clean_(group);
  ids.forEach(function (sid) {
    if (!students[sid]) return;
    if (existing[sid]) {
      if (group && existing[sid].group !== group) { sheet_('enroll').getRange(existing[sid]._row, 6).setValue(group); existing[sid].group = group; moved++; }
      return;
    }
    add.push({ id: uid_(), programId: programId, programName: prog.name, studentId: sid, studentName: students[sid].name, group: group, createdAt: now, createdBy: user.username });
  });
  appendMany_('enroll', add);
  if (group) addGroupName_(prog, group);
  log_(user.username, 'إضافة طلاب لبرنامج', prog.name + ': ' + add.length + (group ? ' في ' + group : ''));
  return { added: add.map(strip_), moved: moved, enrollments: readAll_('enroll').filter(function (e) { return e.programId === programId; }).map(strip_) };
}
function addGroupName_(prog, group) {
  var groups = String(prog.groups || '').split(/[،,]/).map(clean_).filter(String);
  if (groups.indexOf(group) < 0) { groups.push(group); prog.groups = groups.join('، '); updateObj_('programs', prog._row, prog); }
}
function setGroups_(user, programId, assignments, replace) {
  var prog = readAll_('programs').filter(function (x) { return x.id === programId; })[0];
  if (!prog) throw err_('NOT_FOUND', 'البرنامج غير موجود');
  var map = {}; assignments.forEach(function (a) { map[a.studentId] = clean_(a.group); });
  var en = readAll_('enroll'), sh = sheet_('enroll'), n = 0;
  var data = en.filter(function (e) { return e.programId === programId && map.hasOwnProperty(e.studentId) && e.group !== map[e.studentId]; });
  data.forEach(function (e) { sh.getRange(e._row, 6).setValue(map[e.studentId]); n++; });
  var groups = []; assignments.forEach(function (a) { var g = clean_(a.group); if (g && groups.indexOf(g) < 0) groups.push(g); });
  var cur = replace ? [] : String(prog.groups || '').split(/[،,]/).map(clean_).filter(String);
  groups.forEach(function (g) { if (cur.indexOf(g) < 0) cur.push(g); });
  prog.groups = cur.join('، '); updateObj_('programs', prog._row, prog);
  log_(user.username, 'تقسيم مجموعات', prog.name + ': ' + n + ' طالب');
  return { changed: n, program: strip_(prog), enrollments: readAll_('enroll').filter(function (e) { return e.programId === programId; }).map(strip_) };
}
function unenroll_(user, programId, ids) {
  var set = {}; ids.forEach(function (i) { set[i] = true; });
  var rows = readAll_('enroll').filter(function (e) { return e.programId === programId && set[e.studentId]; }).map(function (e) { return e._row; });
  deleteRows_('enroll', rows);
  log_(user.username, 'إزالة طلاب من برنامج', rows.length + ' طالب');
  return { removed: rows.length };
}

/* ===================== Categories & users ===================== */
function saveCategories_(user, cats, renames) {
  var rows = cats.map(function (c) { return [clean_(c.name), c.min === '' || c.min === null ? '' : Number(c.min), c.max === '' || c.max === null ? '' : Number(c.max)]; }).filter(function (r) { return r[0]; });
  var sh = sheet_('cats'), last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 3).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, 3).setValues(rows);
  // apply renames, then re-classify students that have an age
  var stSh = sheet_('students'), colCat = SCHEMA.students.keys.indexOf('category') + 1, moved = 0;
  readAll_('students').forEach(function (st) {
    var cat = renames[st.category] || st.category;
    var a = ageOf_(st);
    if (a !== '') { var m = rows.filter(function (r) { return r[1] !== '' && r[2] !== '' && a >= r[1] && a <= r[2]; })[0]; if (m) cat = m[0]; }
    if (cat !== st.category) { stSh.getRange(st._row, colCat).setValue(cat); moved++; }
  });
  log_(user.username, 'تعديل الفئات العمرية', rows.map(function (r) { return r[0]; }).join('، '));
  return { categories: readAll_('cats').map(strip_), moved: moved, students: readAll_('students').map(strip_) };
}
function saveUser_(user, u) {
  var username = clean_(u.username).toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw err_('BAD', 'اسم المستخدم بالأحرف الإنجليزية أو الأرقام (3 أحرف على الأقل)');
  if (!ROLES[u.role]) throw err_('BAD', 'اختر الصلاحية');
  var perms = Array.isArray(u.perms) ? u.perms.filter(function (k) { return PERMS.indexOf(k) >= 0; }) : null;
  var progs = Array.isArray(u.programs) ? u.programs.map(clean_).filter(String) : null;
  var all = readAll_('users');
  var cur = all.filter(function (x) { return String(x.username).toLowerCase() === username; })[0];
  var pin = digits_(u.pin);
  if (u.pin && pin.length < 4) throw err_('BAD', 'رمز الدخول 4 أرقام على الأقل');
  if (cur) {
    if (username === user.username && ((perms ? perms.indexOf('admin') < 0 : ROLES[u.role] < 4) || u.active === 'لا')) throw err_('BAD', 'لا يمكنك إنزال صلاحيتك أو إيقاف حسابك');
    cur.name = clean_(u.name) || cur.name; cur.role = u.role;
    if (perms) cur.perms = perms.join(','); if (progs) cur.programs = progs.join(','); if (u.title !== undefined) cur.title = clean_(u.title).slice(0, 60); cur.active = u.active === 'لا' ? 'لا' : 'نعم';
    if (pin) { cur.pinHash = hash_(username, pin); revokeTokens_(username); }
    if (cur.active === 'لا') revokeTokens_(username);
    updateObj_('users', cur._row, cur);
    log_(user.username, 'تعديل موظف', username + ' (' + cur.role + ')');
    return { user: strip_(cur) };
  }
  if (!pin) throw err_('BAD', 'حدد رمز دخول للموظف الجديد');
  var o = { username: username, name: clean_(u.name) || username, role: u.role, pinHash: hash_(username, pin), active: 'نعم', createdAt: nowIso_(), lastLogin: '', title: clean_(u.title).slice(0, 60), perms: perms ? perms.join(',') : '', programs: progs ? progs.join(',') : '' };
  appendObj_('users', o);
  log_(user.username, 'إضافة موظف', username + ' (' + o.role + ')');
  return { user: strip_(o) };
}
function deleteUser_(user, username) {
  username = clean_(username).toLowerCase();
  if (username === user.username) throw err_('BAD', 'لا يمكنك حذف حسابك');
  var row = findRow_('users', 'username', username);
  if (row < 0) return { deleted: false };
  sheet_('users').deleteRow(row); revokeTokens_(username);
  try { archForget_(username); } catch (e) {}
  log_(user.username, 'حذف موظف', username);
  return { deleted: true };
}
function revokeTokens_(username) {
  var props = PropertiesService.getScriptProperties(), all = props.getProperties();
  for (var k in all) if (k.indexOf('tok:') === 0) { try { if (JSON.parse(all[k]).u === username) props.deleteProperty(k); } catch (e) {} }
}
function changePin_(user, p) {
  var oldPin = digits_(p.oldPin), pin = digits_(p.newPin);
  if (pin.length < 4) throw err_('BAD', 'الرمز الجديد 4 أرقام على الأقل');
  if (user.pinHash && user.pinHash !== hash_(user.username, oldPin)) throw err_('BAD', 'الرمز الحالي غير صحيح');
  user.pinHash = hash_(user.username, pin);
  user.perms = user.permsRaw || ''; // keep the stored value (empty = role defaults)
  updateObj_('users', user._row, user);
  log_(user.username, 'تغيير رمز الدخول', '');
  return { changed: true };
}


/* ===================== Attendance ===================== */
function dateKey_(v) {
  var s = String(v || '').trim();
  var m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (!m) throw err_('BAD', 'تاريخ غير صالح');
  return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
}
function attRecent_() {
  var from = new Date(Date.now() - ATT_KEEP_DAYS * 86400000);
  var fromKey = Utilities.formatDate(from, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return readAll_('att').filter(function (a) { return String(a.date).slice(0, 10) >= fromKey; }).map(strip_);
}
function saveAttendance_(user, p) {
  var date = dateKey_(p.date);
  var prog = readAll_('programs').filter(function (x) { return x.id === p.programId; })[0];
  if (!prog) throw err_('NOT_FOUND', 'البرنامج غير موجود');
  var enrolled = {}; readAll_('enroll').forEach(function (e) { if (e.programId === prog.id) enrolled[e.studentId] = e; });
  var names = {}; readAll_('students').forEach(function (s) { names[s.id] = s.name; });
  var existing = {}; readAll_('att').forEach(function (a) { if (String(a.date).slice(0, 10) === date && a.programId === prog.id) existing[a.studentId] = a; });
  var out = [], fresh = [], now = nowIso_(), counts = {};
  (p.records || []).forEach(function (r) {
    if (!r || !enrolled[r.studentId]) return;
    var st = ATT_STATUS.indexOf(r.status) >= 0 ? r.status : 'حاضر';
    counts[st] = (counts[st] || 0) + 1;
    var cur = existing[r.studentId];
    var o = { id: cur ? cur.id : (r.id || uid_()), date: date, programId: prog.id, programName: prog.name, group: enrolled[r.studentId].group || '',
      studentId: r.studentId, studentName: names[r.studentId] || '', status: st, note: clean_(r.note).slice(0, 300), by: user.username, at: now };
    if (cur) updateObj_('att', cur._row, o); else fresh.push(o);
    out.push(o);
  });
  appendMany_('att', fresh);
  log_(user.username, 'تسجيل حضور', prog.name + ' - ' + date + ' - ' + Object.keys(counts).map(function (k) { return k + ': ' + counts[k]; }).join('، '));
  return { date: date, programId: prog.id, records: out };
}
function attStats_(list) {
  var o = { total: 0, present: 0, absent: 0, late: 0, excused: 0, lastAbsent: '' };
  list.forEach(function (a) {
    o.total++;
    if (a.status === 'غائب') { o.absent++; if (String(a.date) > o.lastAbsent) o.lastAbsent = String(a.date).slice(0, 10); }
    else if (a.status === 'متأخر') o.late++;
    else if (a.status === 'بعذر') o.excused++;
    else o.present++;
  });
  var counted = o.total - o.excused;
  o.rate = counted > 0 ? Math.round((o.present + o.late) * 100 / counted) : '';
  return o;
}


/* ===================== Staff attendance (دوام الموظفين) ===================== */
var STAFF_DEFAULTS = { workStart: '08:00', graceMin: 10, centerLat: '', centerLng: '', radius: 200, geoMode: 'block' };
function staffSettings_() {
  var raw = PropertiesService.getScriptProperties().getProperty('staffSettings');
  var o = {}; for (var k in STAFF_DEFAULTS) o[k] = STAFF_DEFAULTS[k];
  try { var j = JSON.parse(raw || '{}'); for (var k2 in j) if (k2 in o) o[k2] = j[k2]; } catch (e) {}
  return o;
}
function saveStaffSettings_(user, s) {
  var o = staffSettings_();
  if (s.workStart !== undefined) { if (!/^\d{1,2}:\d{2}$/.test(String(s.workStart))) throw err_('BAD', 'وقت بدء الدوام غير صالح'); o.workStart = String(s.workStart); }
  if (s.graceMin !== undefined) o.graceMin = Math.max(0, Math.min(120, Number(s.graceMin) || 0));
  if (s.radius !== undefined) o.radius = Math.max(30, Math.min(5000, Number(s.radius) || 200));
  if (s.centerLat !== undefined) o.centerLat = s.centerLat === '' ? '' : Number(s.centerLat);
  if (s.centerLng !== undefined) o.centerLng = s.centerLng === '' ? '' : Number(s.centerLng);
  if (s.geoMode !== undefined) { if (['warn', 'block', 'off'].indexOf(s.geoMode) < 0) throw err_('BAD', 'خيار موقع غير صالح'); o.geoMode = s.geoMode; }
  PropertiesService.getScriptProperties().setProperty('staffSettings', JSON.stringify(o));
  log_(user.username, 'إعدادات الدوام', JSON.stringify(o));
  return { staffSettings: o };
}
function distM_(lat1, lng1, lat2, lng2) {
  var R = 6371000, r = Math.PI / 180;
  var dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}
var SMS_KEEP = 1500;
function smsRecent_() {
  var sh = sheet_('sms'), last = sh.getLastRow();
  if (last < 2) return [];
  var from = Math.max(2, last - SMS_KEEP + 1), def = SCHEMA.sms;
  var vals = sh.getRange(from, 1, last - from + 1, def.keys.length).getValues(), out = [];
  vals.forEach(function (row) {
    if (row.join('') === '') return;
    var o = {}; def.keys.forEach(function (k, i) { o[k] = cellOut_(row[i]); });
    out.push(o);
  });
  return out;
}
function logSms_(user, entries) {
  var sh = sheet_('sms'), def = SCHEMA.sms;
  var seen = {}; readAll_('sms').slice(-3000).forEach(function (e) { seen[e.id] = true; });
  var rows = [];
  entries.slice(0, 500).forEach(function (e) {
    var id = String(e.id || ''); if (!id || seen[id]) return;
    e.by = user.name || user.username;
    rows.push(toRow_('sms', e));
  });
  if (rows.length) {
    var start = sh.getLastRow() + 1;
    sh.getRange(start, 1, rows.length, def.keys.length).setValues(rows);
  }
  return { saved: rows.length, ids: entries.map(function (e) { return e.id; }) };
}
function shiftsRecent_(days) {
  var fromKey = Utilities.formatDate(new Date(Date.now() - days * 86400000), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return readAll_('shifts').filter(function (x) { return String(x.date).slice(0, 10) >= fromKey; }).map(strip_);
}
function tz_(d, f) { return Utilities.formatDate(d, Session.getScriptTimeZone(), f); }
function minutesOf_(hhmm) { var m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
function clock_(user, p) {
  var cfg = staffSettings_();
  var kind = p.kind === 'out' ? 'out' : 'in';
  var now = new Date(), offline = false;
  if (p.offlineAt) { // queued on the phone while offline: accept the phone time only within the last 24h
    var t = new Date(p.offlineAt);
    if (!isNaN(t.getTime()) && t.getTime() <= now.getTime() + 120000 && now.getTime() - t.getTime() < 86400000) {
      if (now.getTime() - t.getTime() > 120000) { now = t; offline = true; }
    }
  }
  // location
  var loc = '', dist = '', flag = 'غير متاح';
  var hasLoc = p.lat !== undefined && p.lat !== null && p.lat !== '' && !isNaN(Number(p.lat)) && !isNaN(Number(p.lng));
  if (cfg.geoMode === 'off') flag = 'غير مطلوب';
  else if (hasLoc) {
    loc = Number(p.lat).toFixed(6) + ',' + Number(p.lng).toFixed(6);
    if (cfg.centerLat !== '' && cfg.centerLng !== '') {
      dist = distM_(Number(p.lat), Number(p.lng), Number(cfg.centerLat), Number(cfg.centerLng));
      flag = dist <= Number(cfg.radius) + Math.min(Number(p.acc) || 0, 100) ? 'داخل المركز' : 'خارج المركز';
    } else flag = 'المركز غير محدد';
  }
  if (cfg.geoMode === 'block' && cfg.centerLat !== '') {
    if (!hasLoc) throw err_('GEO', 'فعّل الموقع (GPS) في الجوال ثم حاول مرة أخرى');
    if (flag === 'خارج المركز') throw err_('GEO', 'أنت خارج المركز (' + dist + ' م). التسجيل مسموح داخل المركز فقط');
  }
  var all = readAll_('shifts').filter(function (x) { return x.username === user.username; });
  var open = all.filter(function (x) { return !x.outTime; }).sort(function (a, b) { return String(b.inAt).localeCompare(String(a.inAt)); })[0];
  var dateKey = tz_(now, 'yyyy-MM-dd'), hhmm = tz_(now, 'HH:mm');
  if (open && (now.getTime() - new Date(open.inAt).getTime()) > 20 * 3600000) open = null; // forgotten checkout: start fresh
  if (kind === 'in') {
    if (open) throw err_('DUP', 'أنت مسجل حضور منذ ' + open.inTime + '. سجّل الانصراف أولاً');
    var lateMin = '';
    var first = all.filter(function (x) { return String(x.date).slice(0, 10) === dateKey; }).length === 0;
    var ws = minutesOf_(cfg.workStart), cur = minutesOf_(hhmm);
    if (first && ws !== null && cur - ws > Number(cfg.graceMin)) lateMin = cur - ws;
    var o = { id: uid_(), date: dateKey, username: user.username, name: user.name || user.username, inTime: hhmm, outTime: '', hours: '',
      inLoc: loc, inDist: dist, outLoc: '', outDist: '', locFlag: flag, late: lateMin, offline: offline ? 'حضور سُجّل بدون اتصال' : '', inAt: now.toISOString(), outAt: '' };
    appendObj_('shifts', o);
    log_(user.username, 'تسجيل حضور موظف', hhmm + ' - ' + flag);
    return { shift: strip_(o) };
  }
  if (!open) throw err_('NONE', 'لا يوجد تسجيل حضور مفتوح. سجّل الحضور أولاً');
  var hrs = Math.round((now.getTime() - new Date(open.inAt).getTime()) / 36000) / 100;
  if (hrs < 0) hrs = 0;
  open.outTime = hhmm; open.outAt = now.toISOString(); open.hours = hrs; open.outLoc = loc; open.outDist = dist;
  if (flag === 'خارج المركز' || open.locFlag === 'خارج المركز') open.locFlag = 'خارج المركز';
  else if (open.locFlag === 'غير متاح' && flag !== 'غير متاح') open.locFlag = flag;
  if (offline) open.offline = (open.offline ? open.offline + '، ' : '') + 'انصراف سُجّل بدون اتصال';
  updateObj_('shifts', open._row, open);
  log_(user.username, 'تسجيل انصراف موظف', hhmm + ' - ' + hrs + ' ساعة');
  return { shift: strip_(open) };
}
function staffMonthRows_(shifts, users, month) {
  var by = {};
  users.forEach(function (u) { if (u.active !== 'لا') by[u.username] = { name: u.name || u.username, days: {}, hours: 0, late: 0, lateMin: 0, forgot: 0, outside: 0, offline: 0, n: 0 }; });
  var todayKey = tz_(new Date(), 'yyyy-MM-dd');
  shifts.forEach(function (x) {
    if (String(x.date).slice(0, 7) !== month) return;
    var b = by[x.username] = by[x.username] || { name: x.name || x.username, days: {}, hours: 0, late: 0, lateMin: 0, forgot: 0, outside: 0, offline: 0, n: 0 };
    b.n++; b.days[String(x.date).slice(0, 10)] = 1; b.hours += Number(x.hours) || 0;
    if (x.late !== '' && Number(x.late) > 0) { b.late++; b.lateMin += Number(x.late); }
    if (!x.outTime && String(x.date).slice(0, 10) < todayKey) b.forgot++;
    if (x.locFlag === 'خارج المركز') b.outside++;
    if (x.offline) b.offline++;
  });
  return Object.keys(by).map(function (k) {
    var b = by[k], d = Object.keys(b.days).length;
    return [0, b.name, k, d, Math.round(b.hours * 10) / 10, d ? Math.round(b.hours * 10 / d) / 10 : 0, b.late, b.lateMin, b.forgot, b.outside, b.offline];
  }).sort(function (a, b) { return String(a[1]).localeCompare(String(b[1]), 'ar'); }).map(function (r, i) { r[0] = i + 1; return r; });
}

/* ===================== Formatted views (rebuilt automatically) ===================== */
function rebuildIfDirty() {
  var props = PropertiesService.getScriptProperties();
  var dirty = props.getProperty('dirty');
  if (!dirty) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    if (props.getProperty('dirty') !== dirty) { /* still changing; rebuild anyway */ }
    props.deleteProperty('dirty');
    waFill_();
    rebuildViewsInner_();
  } finally { lock.releaseLock(); }
}
function rebuildViews() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { PropertiesService.getScriptProperties().deleteProperty('dirty'); waFill_(); rebuildViewsInner_(true); } finally { lock.releaseLock(); }
}
function ageOf_(s) {
  if (s.dob) {
    var d = new Date(s.dob);
    if (!isNaN(d.getTime())) { var n = new Date(); var a = n.getFullYear() - d.getFullYear(); var m = n.getMonth() - d.getMonth(); if (m < 0 || (m === 0 && n.getDate() < d.getDate())) a--; if (a >= 0 && a < 120) return a; }
  }
  return s.age === '' || s.age === null ? '' : Number(s.age);
}
/** force = rewrite every view; otherwise only the views whose data changed (keeps the lock short for the app). */
function rebuildViewsInner_(force) {
  var ss = SpreadsheetApp.getActive();
  VIEW_STATE = { force: !!force, old: JSON.parse(PropertiesService.getScriptProperties().getProperty('viewSigs') || '{}'), sigs: {}, created: false };
  var students = readAll_('students'), programs = readAll_('programs'), enroll = readAll_('enroll'), cats = readAll_('cats').filter(function (c) { return c.name; });
  var byStudent = {}, byProgram = {};
  var progName = {}; programs.forEach(function (p) { progName[p.id] = p.name; byProgram[p.id] = []; });
  var studentById = {}; students.forEach(function (s) { studentById[s.id] = s; });
  enroll.forEach(function (e) {
    if (!studentById[e.studentId] || !progName[e.programId]) return;
    (byStudent[e.studentId] = byStudent[e.studentId] || []).push(progName[e.programId] + (e.group ? ' (' + e.group + ')' : ''));
    byProgram[e.programId].push({ s: studentById[e.studentId], group: e.group });
  });
  // master students sheet: programs column + current age
  var shS = sheet_('students');
  if (students.length) {
    var colP = SCHEMA.students.keys.indexOf('programs') + 1, colA = SCHEMA.students.keys.indexOf('age') + 1;
    students.forEach(function (s) {
      var txt = (byStudent[s.id] || []).join('، ');
      if (txt !== String(s.programs || '')) shS.getRange(s._row, colP).setValue(txt);
      var a = ageOf_(s); if (s.dob && a !== '' && Number(s.age) !== a) shS.getRange(s._row, colA).setValue(a);
    });
  }
  // program counts
  var shP = sheet_('programs'), colC = SCHEMA.programs.keys.indexOf('count') + 1;
  programs.forEach(function (p) { var c = byProgram[p.id].length; if (Number(p.count) !== c) shP.getRange(p._row, colC).setValue(c); });

  var props = PropertiesService.getScriptProperties();
  var prev = JSON.parse(props.getProperty('views') || '[]'), made = [];
  var collator = function (a, b) { return String(a.name).localeCompare(String(b.name), 'ar'); };

  // one sheet per age category (+ unclassified)
  var catNames = cats.map(function (c) { return c.name; });
  var groups = {}; catNames.forEach(function (n) { groups[n] = []; });
  students.forEach(function (s) { var k = s.category && groups[s.category] ? s.category : (s.category || 'غير مصنّف'); (groups[k] = groups[k] || []).push(s); });
  Object.keys(groups).forEach(function (k) {
    var list = groups[k].sort(collator);
    if (!list.length && catNames.indexOf(k) < 0) return;
    var c = cats.filter(function (x) { return x.name === k; })[0];
    var range = c && c.min !== '' ? ' (' + c.min + ' - ' + (Number(c.max) >= 99 ? 'فما فوق' : c.max) + ' سنة)' : '';
    var rows = list.map(function (s, i) { return [i + 1, s.name, ageOf_(s), s.gender, s.nid, s.phone, s.address, s.grade, (byStudent[s.id] || []).join('، '), s.notes]; });
    var name = viewName_('كشف - ' + k);
    writeView_(ss, name, 'كشف الفئة العمرية: ' + k + range, ['م', 'الاسم الرباعي', 'العمر', 'الجنس', 'رقم الهوية', 'جوال ولي الأمر', 'العنوان', 'الصف الدراسي', 'البرامج', 'ملاحظات'], [45, 220, 55, 65, 110, 125, 150, 120, 220, 280], rows, null);
    made.push(name);
  });
  // one sheet per program, grouped
  programs.forEach(function (p) {
    var list = byProgram[p.id].sort(function (a, b) { return String(a.group || 'ي').localeCompare(String(b.group || 'ي'), 'ar') || collator(a.s, b.s); });
    var rows = list.map(function (x, i) { return [i + 1, x.group || '—', x.s.name, ageOf_(x.s), x.s.gender, x.s.category, x.s.phone, x.s.notes]; });
    var name = viewName_('برنامج - ' + p.name);
    var sub = 'برنامج: ' + p.name + (p.trainer ? '   |   المسؤول: ' + p.trainer : '') + (p.description ? '   |   ' + String(p.description).slice(0, 180) : '');
    writeView_(ss, name, sub, ['م', 'المجموعة', 'الاسم الرباعي', 'العمر', 'الجنس', 'الفئة العمرية', 'جوال ولي الأمر', 'ملاحظات'], [45, 120, 220, 55, 65, 130, 125, 260], rows, 2);
    made.push(name);
  });
  // absence report: one row per student per program that has attendance
  var att = readAll_('att'), attBy = {};
  att.forEach(function (a) { if (!studentById[a.studentId] || !progName[a.programId]) return; var k = a.programId + '|' + a.studentId; (attBy[k] = attBy[k] || []).push(a); });
  var groupOf = {}; enroll.forEach(function (e) { groupOf[e.programId + '|' + e.studentId] = e.group; });
  var absRows = Object.keys(attBy).map(function (k) {
    var a = attBy[k][0], s = studentById[a.studentId], st = attStats_(attBy[k]);
    var flag = st.absent >= 3 || (st.rate !== '' && st.rate < 75) ? 'يحتاج متابعة' : (st.absent >= 2 ? 'تنبيه' : 'منتظم');
    return { flag: flag, absent: st.absent, row: [0, s.name, progName[a.programId], groupOf[k] || a.group || '—', st.total, st.present, st.late, st.absent, st.excused, st.rate === '' ? '—' : st.rate + '%', st.lastAbsent || '—', flag, s.phone] };
  });
  var order = { 'يحتاج متابعة': 0, 'تنبيه': 1, 'منتظم': 2 };
  absRows.sort(function (x, y) { return order[x.flag] - order[y.flag] || y.absent - x.absent || String(x.row[1]).localeCompare(String(y.row[1]), 'ar'); });
  var needFollow = absRows.filter(function (x) { return x.flag === 'يحتاج متابعة'; }).length;
  writeView_(ss, viewName_(SH.absence), 'تقرير الحضور والغياب   |   يحتاج متابعة: ' + needFollow + ' (3 غيابات أو أكثر، أو التزام أقل من 75%)',
    ['م', 'الاسم الرباعي', 'البرنامج', 'المجموعة', 'الجلسات', 'حاضر', 'متأخر', 'غائب', 'بعذر', 'نسبة الالتزام', 'آخر غياب', 'الحالة', 'جوال ولي الأمر'],
    [45, 220, 170, 110, 70, 60, 60, 60, 60, 95, 100, 110, 125], absRows.map(function (x, i) { x.row[0] = i + 1; return x.row; }), 12);
  made.push(viewName_(SH.absence));
  // monthly staff attendance report (current + previous month)
  var shiftsAll = readAll_('shifts'), usersAll = readAll_('users');
  var nowD = new Date(), m0 = tz_(nowD, 'yyyy-MM'), m1 = tz_(new Date(nowD.getFullYear(), nowD.getMonth() - 1, 15), 'yyyy-MM');
  [m0, m1].forEach(function (m, idx) {
    if (idx === 1 && !shiftsAll.some(function (x) { return String(x.date).slice(0, 7) === m; })) return;
    var nm = viewName_('دوام - ' + m.replace('-', '/'));
    writeView_(ss, nm, 'تقرير دوام الموظفين لشهر ' + m.replace('-', '/') + '   |   بدء الدوام: ' + staffSettings_().workStart,
      ['م', 'اسم الموظف', 'اسم المستخدم', 'أيام الحضور', 'مجموع الساعات', 'متوسط الساعات/يوم', 'مرات التأخير', 'دقائق التأخير', 'نسيان الانصراف', 'خارج المركز', 'بدون اتصال'],
      [45, 180, 120, 90, 100, 120, 95, 95, 105, 95, 90], staffMonthRows_(shiftsAll, usersAll, m), null);
    made.push(nm);
  });
  var attByProg = {}; att.forEach(function (a) { (attByProg[a.programId] = attByProg[a.programId] || []).push(a); });
  writeStats_(ss, students, programs, byProgram, catNames, attByProg);
  made.push(viewName_(SH.stats));
  made.push(writeRoomPlan_(ss));
  made.push(writeCoursePlan_(ss, programs));
  // remove views that no longer exist
  prev.forEach(function (n) { if (made.indexOf(n) < 0) { var sh = ss.getSheetByName(n); if (sh) ss.deleteSheet(sh); } });
  props.setProperty('views', JSON.stringify(made));
  props.setProperty('viewSigs', JSON.stringify(VIEW_STATE.sigs));
  spareRows_(ss);
  writeHome_(ss, { students: students.length, programs: programs, byProgram: byProgram, groups: groups, follow: needFollow });
  if (VIEW_STATE.created) orderSheets_(ss);
}
function writeView_(ss, name, subtitle, heads, widths, rows, groupCol) {
  var n = heads.length;
  if (viewUnchanged_(ss, name, [subtitle, heads, rows])) return;
  var sh = viewSheet_(ss, name);
  var oldFilter = takeFilter_(sh);
  sh.clear();
  try { sh.getRange(1, 1, 4, sh.getMaxColumns()).breakApart(); } catch (e) {}
  try { sh.getBandings().forEach(function (b) { b.remove(); }); } catch (e) {}
  sh.setRightToLeft(true);
  var dateTxt = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy/MM/dd HH:mm');
  homeLink_(ss, sh);
  sh.getRange(1, 2, 1, n - 1).merge().setValue(ORG_NAME).setBackground(COLORS.navy).setFontColor(COLORS.white).setFontSize(15).setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.getRange(2, 1, 1, n).merge().setValue(subtitle + '   |   العدد: ' + rows.length + '   |   آخر تحديث: ' + dateTxt).setBackground(COLORS.amberLight).setFontColor(COLORS.navy).setFontWeight('bold').setHorizontalAlignment('center').setWrap(true);
  sh.getRange(3, 1, 1, n).setValues([heads]).setBackground(COLORS.amber).setFontColor('#1A1200').setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(1, 38); sh.setRowHeight(2, 30); sh.setRowHeight(3, 30);
  if (rows.length) {
    var body = sh.getRange(4, 1, rows.length, n);
    // real numbers stay numbers (so sorting by age or absences works); everything else is text
    var isNum = heads.map(function (h, c) { return rows.some(function (r) { return typeof r[c] === 'number'; }) && rows.every(function (r) { return typeof r[c] === 'number' || r[c] === '' || r[c] === null || r[c] === undefined; }); });
    var fmts = isNum.map(function (x) { return x ? '0.##' : '@'; }), aligns = heads.map(function (h) { return /ملاحظات|الاسم|اسم الموظف|البرامج/.test(h) ? 'right' : 'center'; });
    fmts = fmts.map(function (f, c) { return f !== '@' && rows.every(function (r) { return typeof r[c] !== 'number' || r[c] % 1 === 0; }) ? '0' : f; });
    body.setNumberFormats(rows.map(function () { return fmts; }));
    body.setValues(rows.map(function (r) { return r.map(function (v, c) { return v === null || v === undefined ? '' : isNum[c] ? v : String(v); }); }));
    body.setHorizontalAlignments(rows.map(function () { return aligns; })).setWrap(true);
    body.setVerticalAlignment('middle').setBorder(true, true, true, true, true, true, COLORS.line, SpreadsheetApp.BorderStyle.SOLID);
    sh.getRange(4, 1, rows.length, n).applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, false, false).setFirstRowColor(COLORS.white).setSecondRowColor(COLORS.zebra);
    sh.getRange(4, 1, rows.length, 1).setHorizontalAlignment('center');
    if (groupCol) sh.getRange(4, groupCol, rows.length, 1).setFontWeight('bold').setFontColor('#B45309');
  } else {
    sh.getRange(4, 1, 1, n).merge().setValue('لا توجد بيانات بعد').setHorizontalAlignment('center').setFontColor('#64748B');
  }
  for (var i = 0; i < n; i++) sh.setColumnWidth(i + 1, i ? Math.max(widths[i] || 120, 90) : 45); // room for the filter button beside the title
  sh.setFrozenRows(3);
  sh.getRange(1, 1, Math.max(rows.length, 1) + 3, n).setFontFamily(FONT);
  if (rows.length) putFilter_(sh, sh.getRange(3, 1, rows.length + 1, n), oldFilter);
  statusColors_(sh, heads, 4);
  finishView_(sh);
  try { sh.setTabColor(groupCol ? COLORS.navy : COLORS.amber); } catch (e) {}
}
function writeStats_(ss, students, programs, byProgram, catNames, attByProg) {
  attByProg = attByProg || {};
  var sh = viewSheet_(ss, viewName_(SH.stats));
  sh.clear(); try { sh.getRange(1, 1, sh.getMaxRows(), 5).breakApart(); } catch (e) {} try { sh.getBandings().forEach(function (b) { b.remove(); }); } catch (e) {}
  sh.setRightToLeft(true);
  var total = students.length;
  var boys = students.filter(function (s) { return s.gender === 'ذكر'; }).length, girls = students.filter(function (s) { return s.gender === 'أنثى'; }).length;
  var rows = [], fmt = [];
  rows.push([ORG_NAME, '', '', '', '']); fmt.push('title');
  rows.push(['لوحة الإحصائيات   |   آخر تحديث: ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy/MM/dd HH:mm'), '', '', '', '']); fmt.push('sub');
  rows.push(['', '', '', '', '']); fmt.push('');
  rows.push(['إجمالي الطلاب', 'ذكور', 'إناث', 'غير محدد', 'عدد البرامج']); fmt.push('head');
  rows.push([total, boys, girls, total - boys - girls, programs.length]); fmt.push('big');
  rows.push(['', '', '', '', '']); fmt.push('');
  rows.push(['الفئة العمرية', 'عدد الطلاب', 'ذكور', 'إناث', 'النسبة']); fmt.push('head');
  var keys = catNames.slice(); students.forEach(function (s) { var k = s.category || 'غير مصنّف'; if (keys.indexOf(k) < 0) keys.push(k); });
  keys.forEach(function (k) {
    var l = students.filter(function (s) { return (s.category || 'غير مصنّف') === k; });
    rows.push([k, l.length, l.filter(function (s) { return s.gender === 'ذكر'; }).length, l.filter(function (s) { return s.gender === 'أنثى'; }).length, total ? Math.round(l.length * 1000 / total) / 10 + '%' : '0%']); fmt.push('row');
  });
  rows.push(['', '', '', '', '']); fmt.push('');
  rows.push(['البرنامج', 'عدد الطلاب', 'المجموعات', 'المسؤول', 'نسبة الحضور']); fmt.push('head');
  programs.forEach(function (p) {
    var list = byProgram[p.id] || []; var g = {};
    list.forEach(function (x) { var k = x.group || 'بدون مجموعة'; g[k] = (g[k] || 0) + 1; });
    var ast = attStats_(attByProg[p.id] || []);
    rows.push([p.name, list.length, Object.keys(g).map(function (k) { return k + ': ' + g[k]; }).join('، '), p.trainer, ast.rate === '' ? '—' : ast.rate + '%']); fmt.push('row');
  });
  if (!programs.length) { rows.push(['لا توجد برامج بعد', '', '', '', '']); fmt.push('row'); }
  sh.getRange(1, 1, rows.length, 5).setNumberFormat('@').setValues(rows.map(function (r) { return r.map(String); }));
  fmt.forEach(function (f, i) {
    var r = sh.getRange(i + 1, 1, 1, 5);
    if (f === 'title') { r = sh.getRange(i + 1, 2, 1, 4); r.merge().setValue(ORG_NAME).setBackground(COLORS.navy).setFontColor(COLORS.white).setFontSize(15).setFontWeight('bold').setHorizontalAlignment('center'); sh.setRowHeight(i + 1, 38); }
    else if (f === 'sub') r.merge().setBackground(COLORS.amberLight).setFontWeight('bold').setHorizontalAlignment('center');
    else if (f === 'head') r.setBackground(COLORS.amber).setFontWeight('bold').setHorizontalAlignment('center');
    else if (f === 'big') r.setFontSize(18).setFontWeight('bold').setHorizontalAlignment('center').setBorder(true, true, true, true, true, true, COLORS.line, SpreadsheetApp.BorderStyle.SOLID);
    else if (f === 'row') r.setHorizontalAlignment('center').setBorder(true, true, true, true, true, true, COLORS.line, SpreadsheetApp.BorderStyle.SOLID);
  });
  [220, 110, 260, 140, 90].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  sh.getRange(1, 1, rows.length, 5).setFontFamily(FONT).setVerticalAlignment('middle').setWrap(true);
  homeLink_(ss, sh);
  finishView_(sh);
  try { sh.setTabColor(COLORS.amber); } catch (e) {}
}


/* ===================== Weekly backup to Google Drive (v4) ===================== */
function installBackupTrigger_() {
  try {
    var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'weeklyBackup'; });
    if (!has) ScriptApp.newTrigger('weeklyBackup').timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(23).create();
    return true;
  } catch (e) { return false; }
}
function backupFolder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('backupFolder');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var folder = DriveApp.createFolder('نسخ احتياطية - ' + ORG_NAME);
  props.setProperty('backupFolder', folder.getId());
  return folder;
}
/** Runs every Friday night (time trigger) and from the menu / app: copies the whole spreadsheet into a Drive folder. */
function weeklyBackup() {
  var ss = SpreadsheetApp.getActive();
  var folder = backupFolder_();
  var name = 'نسخة ' + tz_(new Date(), 'yyyy-MM-dd HH:mm') + ' - ' + ss.getName();
  var copy = DriveApp.getFileById(ss.getId()).makeCopy(name, folder);
  var files = [], it = folder.getFiles();
  while (it.hasNext()) { var f = it.next(); if (f.getMimeType() === MimeType.GOOGLE_SHEETS) files.push(f); }
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  files.slice(BACKUP_KEEP).forEach(function (f) { try { f.setTrashed(true); } catch (e) {} });
  PropertiesService.getScriptProperties().setProperty('lastBackup', JSON.stringify({ at: nowIso_(), name: name, url: copy.getUrl() }));
  log_('النظام', 'نسخة احتياطية', name);
  return { at: nowIso_(), name: name, url: copy.getUrl() };
}
function backupInfo_() {
  var props = PropertiesService.getScriptProperties(), last = null;
  try { last = JSON.parse(props.getProperty('lastBackup') || 'null'); } catch (e) {}
  var auto = false;
  try { auto = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'weeklyBackup'; }); } catch (e) {}
  var fid = props.getProperty('backupFolder');
  return { last: last, auto: auto, keep: BACKUP_KEEP, folderUrl: fid ? 'https://drive.google.com/drive/folders/' + fid : '' };
}
function backupNow_(user) {
  var auto = installBackupTrigger_();
  try { var r = weeklyBackup(); }
  catch (e) { throw err_('BACKUP', 'تعذّرت النسخة الاحتياطية: افتح محرر Apps Script وشغّل الدالة setup مرة واحدة للموافقة على إذن Google Drive، ثم انشر نسخة جديدة. (' + e.message + ')'); }
  log_(user.username, 'نسخة احتياطية يدوية', r.name);
  var info = backupInfo_(); info.auto = info.auto || auto; return info;
}


/* ===================== طلاب محتملون (من مساعد الاتصال الآلي) =====================
 * إضافة مستقلة: ورقة جديدة تُنشأ تلقائياً عند أول استخدام، ولا تغيّر أي ورقة أو عملية موجودة.
 * addProspect (إضافة+) | listProspects (مشاهد+) | updateProspect (تعديل+) | convertProspect (إضافة+) */
SH.prospects = 'طلاب محتملون';
SCHEMA.prospects = {
  keys: ['id', 'createdAt', 'status', 'interest', 'guardianName', 'phone', 'childName', 'childAge', 'gender', 'program', 'area', 'bestTime', 'summary', 'source', 'createdBy', 'studentId', 'updatedBy', 'updatedAt'],
  heads: ['المعرف', 'تاريخ التسجيل', 'الحالة', 'درجة الاهتمام', 'اسم ولي الأمر', 'رقم الجوال', 'اسم الطفل', 'العمر', 'الجنس', 'البرنامج المطلوب', 'المنطقة', 'الوقت المناسب للتواصل', 'ملخص المكالمة', 'المصدر', 'سجّله', 'معرف الطالب بعد التسجيل', 'آخر تعديل بواسطة', 'تاريخ آخر تعديل'],
  widths: [10, 135, 100, 100, 160, 115, 200, 60, 70, 170, 130, 160, 420, 130, 120, 110, 120, 135],
  text: ['id', 'phone', 'studentId']
};
var PROSPECT_STATUS = ['جديد', 'تمت المتابعة', 'سُجّل', 'غير مهتم'];
var PROSPECT_INTEREST = ['مهتم جداً', 'ربما', 'غير مهتم'];
var PROSPECT_EDIT = ['status', 'interest', 'guardianName', 'phone', 'childName', 'childAge', 'gender', 'program', 'area', 'bestTime', 'summary'];

function prospectAction_(user, a, p) {
  if (a === 'listProspects') { need_(user, 1); return { prospects: readAll_('prospects').map(strip_) }; }
  if (a === 'addProspect') { need_(user, 2); return withLock_(function () { return addProspect_(user, p.prospect || {}); }); }
  if (a === 'updateProspect') { need_(user, 3); return withLock_(function () { return updateProspect_(user, p.prospect || {}); }); }
  if (a === 'convertProspect') { need_(user, 2); return withLock_(function () { return convertProspect_(user, p.id, p.student || {}, p.force); }); }
  throw err_('BAD', 'عملية غير معروفة: ' + a);
}
function sanitizeProspect_(x) {
  var o = {};
  PROSPECT_EDIT.forEach(function (k) { o[k] = x[k] === undefined || x[k] === null ? '' : x[k]; });
  ['guardianName', 'childName', 'program', 'area', 'bestTime', 'gender'].forEach(function (k) { o[k] = clean_(o[k]).slice(0, 200); });
  o.summary = String(o.summary || '').trim().slice(0, 3000);
  o.phone = digits_(o.phone);
  var age = digits_(o.childAge); o.childAge = age && Number(age) > 0 && Number(age) < 100 ? Number(age) : '';
  if (o.gender && o.gender !== 'ذكر' && o.gender !== 'أنثى') o.gender = '';
  if (PROSPECT_INTEREST.indexOf(o.interest) < 0) o.interest = o.interest ? 'ربما' : '';
  if (PROSPECT_STATUS.indexOf(o.status) < 0) o.status = '';
  return o;
}
function addProspect_(user, x) {
  var o = sanitizeProspect_(x);
  if (o.phone.length < 9) throw err_('BAD', 'رقم جوال ولي الأمر غير صالح');
  if (!o.status) o.status = o.interest === 'غير مهتم' ? 'غير مهتم' : 'جديد';
  o.source = clean_(x.source) || 'مساعد الاتصال الآلي';
  var now = nowIso_(), child = normName_(o.childName);
  // طالب مسجّل فعلاً بنفس الاسم ونفس رقم الجوال؟
  var st = readAll_('students').filter(function (s) {
    return digits_(s.phone).slice(-9) === o.phone.slice(-9) && child && normName_(s.name).indexOf(child) === 0;
  })[0];
  // نفس الطفل (أو نفس الرقم بدون اسم) موجود في المحتملين ولم يُسجَّل بعد: حدّثه بدل التكرار
  var ex = readAll_('prospects').filter(function (r) {
    return digits_(r.phone).slice(-9) === o.phone.slice(-9) && r.status !== 'سُجّل' && normName_(r.childName) === child;
  })[0];
  if (ex) {
    PROSPECT_EDIT.forEach(function (k) {
      if (k === 'summary' || k === 'status' || o[k] === '') return;
      if ((k === 'childName' || k === 'guardianName') && ex[k]) return; // keep the name already on file
      ex[k] = o[k];
    });
    if (o.summary) ex.summary = (String(ex.summary || '') + '\n' + tz_(new Date(), 'yyyy/MM/dd') + ': ' + o.summary).trim().slice(-3000);
    if (o.interest === 'غير مهتم') ex.status = 'غير مهتم'; else if (ex.status === 'غير مهتم') ex.status = 'جديد';
    ex.updatedBy = user.username; ex.updatedAt = now;
    updateObj_('prospects', ex._row, ex);
    log_(user.username, 'تحديث طالب محتمل', (ex.childName || ex.guardianName || '') + ' ' + ex.phone);
    return { prospect: strip_(ex), updated: true, existingStudent: st ? { id: st.id, name: st.name } : null };
  }
  o.id = uid_(); o.createdAt = now; o.createdBy = user.username; o.studentId = st ? st.id : ''; o.updatedBy = ''; o.updatedAt = '';
  if (st) o.summary = ('(مسجّل مسبقاً باسم: ' + st.name + ') ' + o.summary).trim();
  appendObj_('prospects', o);
  log_(user.username, 'إضافة طالب محتمل', (o.childName || o.guardianName || '') + ' ' + o.phone);
  return { prospect: o, existingStudent: st ? { id: st.id, name: st.name } : null };
}
function updateProspect_(user, x) {
  if (!x.id) throw err_('BAD', 'المعرف مفقود');
  var row = findRow_('prospects', 'id', x.id);
  if (row < 0) throw err_('NOT_FOUND', 'السجل غير موجود');
  var cur = readAll_('prospects').filter(function (r) { return r.id === x.id; })[0], o = sanitizeProspect_(x);
  PROSPECT_EDIT.forEach(function (k) { if (x[k] !== undefined) cur[k] = o[k]; });
  if (!cur.status) cur.status = 'جديد';
  cur.updatedBy = user.username; cur.updatedAt = nowIso_();
  updateObj_('prospects', row, cur);
  return { prospect: strip_(cur) };
}
function convertProspect_(user, id, s, force) {
  var cur = readAll_('prospects').filter(function (r) { return r.id === id; })[0];
  if (!cur) throw err_('NOT_FOUND', 'السجل غير موجود');
  if (cur.status === 'سُجّل' && cur.studentId) throw err_('DUP', 'تم تسجيل هذا الطالب مسبقاً');
  var st = {
    name: s.name || cur.childName, nid: s.nid || '', dob: s.dob || '', age: s.age || cur.childAge, gender: s.gender || cur.gender,
    category: s.category || '', phone: s.phone || cur.phone, address: s.address || cur.area, grade: s.grade || '',
    courses: s.courses || cur.program, source: 'طالب محتمل (مساعد الاتصال)', notes: s.notes || ''
  };
  var r = addStudent_(user, st, force);
  cur.status = 'سُجّل'; cur.studentId = r.student.id; cur.updatedBy = user.username; cur.updatedAt = nowIso_();
  updateObj_('prospects', cur._row, cur);
  return { student: r.student, prospect: strip_(cur) };
}


/* ===================== Daily staff reports (v4) =====================
 * Every employee files one report per day; it goes straight to management.
 * Users with «daily_review» (admins by default) see everyone's reports and add a review note;
 * everyone else sees only their own. */
var DAILY_TEXT = ['done', 'programs', 'stats', 'issues', 'needs', 'tomorrow', 'notes'];
function saveDailyReport_(user, r) {
  var date = dateKey_(r.date || tz_(new Date(), 'yyyy-MM-dd'));
  var today = tz_(new Date(), 'yyyy-MM-dd');
  if (date > today) throw err_('BAD', 'لا يمكن كتابة تقرير ليوم لم يأتِ بعد');
  var o = {};
  DAILY_TEXT.forEach(function (k) { o[k] = String(r[k] === undefined || r[k] === null ? '' : r[k]).replace(/\r/g, '').trim().slice(0, 4000); });
  if (!o.done) throw err_('BAD', 'اكتب ما أنجزته اليوم');
  var all = readAll_('daily');
  var cur = all.filter(function (x) { return String(x.date).slice(0, 10) === date && String(x.username).toLowerCase() === String(user.username).toLowerCase(); })[0];
  if (cur && (cur.status === 'تمت المراجعة' || cur.status === 'مقبول')) throw err_('BAD', 'راجعت الإدارة هذا التقرير، ولا يمكن تعديله');
  var base = { date: date, username: user.username, name: user.name || user.username, title: user.title || '', role: user.role || '', status: 'مُرسل', submittedAt: nowIso_() };
  for (var k in o) base[k] = o[k];
  if (cur) {
    for (var k2 in base) cur[k2] = base[k2];
    updateObj_('daily', cur._row, cur);
    log_(user.username, 'تعديل تقرير يومي', date);
    return { report: strip_(cur), updated: true };
  }
  base.id = uid_(); base.reviewedBy = ''; base.reviewNote = ''; base.reviewedAt = '';
  appendObj_('daily', base);
  log_(user.username, 'إرسال تقرير يومي', date);
  return { report: base };
}
function listDailyReports_(user, p) {
  var to = p.to ? dateKey_(p.to) : tz_(new Date(), 'yyyy-MM-dd');
  var from = p.from ? dateKey_(p.from) : tz_(new Date(Date.now() - 31 * 86400000), 'yyyy-MM-dd');
  var all = has_(user, 'daily_review');
  var list = readAll_('daily').filter(function (x) {
    var d = String(x.date).slice(0, 10);
    return d >= from && d <= to && (all || String(x.username).toLowerCase() === String(user.username).toLowerCase());
  }).map(strip_);
  var out = { reports: list, from: from, to: to, all: all };
  if (all) out.staff = readAll_('users').filter(function (u) { return u.active !== 'لا'; }).map(function (u) { return { username: u.username, name: u.name, title: u.title || '', role: u.role }; });
  return out;
}
function reviewDailyReport_(user, id, note, decision) {
  var row = findRow_('daily', 'id', id);
  if (row < 0) throw err_('NOT_FOUND', 'التقرير غير موجود');
  var cur = readAll_('daily').filter(function (x) { return x.id === id; })[0];
  var n0 = String(note || '').trim();
  if (decision === 'return' && !n0) throw err_('BAD', 'اكتب سبب إعادة التقرير للتعديل');
  cur.status = decision === 'return' ? 'معاد للتعديل' : decision === 'accept' ? 'مقبول' : 'تمت المراجعة'; cur.reviewedBy = user.name || user.username; cur.reviewNote = String(note || '').trim().slice(0, 1000); cur.reviewedAt = nowIso_();
  updateObj_('daily', row, cur);
  log_(user.username, 'مراجعة تقرير يومي', cur.name + ' - ' + String(cur.date).slice(0, 10));
  return { report: strip_(cur) };
}


/* ===================== التسجيل الإلكتروني للأهالي (v4.1) =====================
 * صفحة عامة مستقلة (بدون دخول) يسجّل منها ولي الأمر أبناءه مع الإقرار والتوقيع وموافقة التصوير.
 * العمليات العامة لا تعيد أي بيانات طلاب: فقط البرامج المنشورة وعدد المقاعد، وحالة طلب يملك صاحبه رقمه وجواله.
 *   pubInfo | pubSubmit | pubAttach (نسخة PDF من الإقرار) | pubStatus
 * عمليات الموظفين: listRequests | reviewRequest | requestDoc | savePublicSettings | uploadProgramImage */
SH.requests = 'طلبات التسجيل الإلكتروني';
SCHEMA.requests = {
  keys: ['id', 'ref', 'createdAt', 'status', 'programId', 'programName', 'childName', 'nid', 'dob', 'age', 'gender', 'grade', 'school', 'health',
    'guardianName', 'relation', 'guardianNid', 'phone', 'phone2', 'address', 'heardFrom', 'photoConsent', 'consentVersion', 'signer',
    'signatureUrl', 'pdfUrl', 'batch', 'siblings', 'waitPos', 'studentId', 'existing', 'reviewedBy', 'reviewedAt', 'reviewNote', 'notifiedAt', 'source', 'consentText'],
  heads: ['المعرف', 'رقم الطلب', 'تاريخ الطلب', 'الحالة', 'معرف البرنامج', 'البرنامج المطلوب', 'اسم الطالب', 'رقم الهوية', 'تاريخ الميلاد', 'العمر', 'الجنس', 'الصف الدراسي', 'المدرسة', 'ملاحظات صحية',
    'اسم ولي الأمر', 'صلة القرابة', 'هوية ولي الأمر', 'جوال ولي الأمر', 'جوال إضافي', 'العنوان / المنطقة', 'كيف عرفتم عنا', 'موافقة التصوير', 'نسخة الإقرار', 'الموقّع',
    'التوقيع (Drive)', 'الإقرار PDF (Drive)', 'رقم الدفعة', 'عدد الإخوة في الطلب', 'ترتيب الانتظار', 'معرف الطالب بعد القبول', 'مسجّل سابقاً', 'راجعه', 'تاريخ المراجعة', 'ملاحظة الإدارة', 'آخر إشعار لولي الأمر', 'المصدر', 'نص الإقرار الموقّع'],
  widths: [10, 95, 135, 115, 10, 170, 210, 105, 100, 55, 65, 100, 140, 200, 170, 90, 105, 115, 115, 150, 120, 210, 80, 150, 160, 160, 95, 80, 80, 110, 160, 110, 135, 220, 135, 110, 360],
  text: ['id', 'ref', 'programId', 'nid', 'dob', 'guardianNid', 'phone', 'phone2', 'batch', 'studentId']
};
var REQ_ST = { pending: 'بانتظار المراجعة', wait: 'قائمة الانتظار', ok: 'مقبول', no: 'مرفوض', cancel: 'ملغى' };
var PHOTO_CONSENT = {
  all: 'موافق: صفحات سبارك وشركائها',
  ours: 'موافق: صفحات سبارك فقط',
  noface: 'موافق بدون إظهار الوجه',
  none: 'غير موافق على التصوير'
};
var CONSENT_VERSION = '2026.1';
/* Default declaration clauses and photo-consent options. Admins can edit both from the app
   (savePublicSettings: terms, photoIntro, photo); every request stores the exact text the parent signed. */
var DEFAULT_TERMS = [
  'أقرّ بأن جميع البيانات المدخلة صحيحة، وأنني ولي أمر الطالب/الطلاب المذكورين أو المخوّل قانونياً بتسجيلهم.',
  'أوافق على التزام الطالب بأنظمة المؤسسة وآدابها ومواعيد الجلسات، وأعلم أن الغياب المتكرر دون عذر قد يؤدي إلى منح المقعد لطالب على قائمة الانتظار.',
  'أتحمّل مسؤولية توصيل الطالب واستلامه في المواعيد المحددة، وأُبلغ المؤسسة مسبقاً بأي شخص آخر مخوّل باستلامه.',
  'أقرّ بأنني أفصحت عن أي حالة صحية أو حساسية تستدعي الانتباه، وأوافق على تقديم الإسعافات الأولية للطالب عند الحاجة مع إبلاغي فوراً.',
  'أعلم أن برامج المؤسسة وخدماتها مجانية، وأن قبول الطلب يخضع لتوفر المقاعد ومناسبة البرنامج لعمر الطالب، وأن الطلب لا يُعد تسجيلاً نهائياً حتى يصلني تأكيد من المؤسسة.',
  'أوافق على استخدام بياناتي وبيانات الطالب لأغراض التسجيل والمتابعة والتواصل فقط، دون مشاركتها مع أي جهة خارجية إلا بما تسمح به موافقة التصوير أدناه.',
  'أقرّ بأن توقيعي الإلكتروني على هذا الطلب يُعادل توقيعي الخطي، وأنه يمكنني تعديل موافقة التصوير أو سحبها في أي وقت بالتواصل مع المؤسسة.'
];
var DEFAULT_PHOTO_INTRO = 'نوثّق أنشطة الطلاب ونشارك إنجازاتهم في المواد الإعلامية والإعلانية. اختر ما يناسبك:';
var PHOTO_KEYS = ['all', 'ours', 'noface', 'none'];
var DEFAULT_PHOTO = {
  all: { t: 'أوافق على التصوير والنشر على صفحات سبارك وشركائها', d: 'الصور والفيديوهات من الأنشطة تُنشر على صفحات المؤسسة ومنصاتها، ومنصات الشركاء والجهات الداعمة للبرامج.', on: true },
  ours: { t: 'أوافق على النشر على صفحات سبارك فقط', d: 'تُنشر على صفحات المؤسسة ومنصاتها الرسمية فقط، ولا تُشارك مع الشركاء.', on: true },
  noface: { t: 'أوافق على التصوير دون إظهار وجه الطالب', d: 'يُسمح بصور الأعمال والأنشطة من الخلف أو مع إخفاء الوجه.', on: true },
  none: { t: 'لا أوافق على تصوير الطالب أو نشر صوره', d: 'لن يظهر الطالب في أي مواد إعلامية أو إعلانية.', on: true }
};
/** the declaration currently offered to parents (admin edits, or the defaults) */
function consentOf_(set) {
  set = set || publicSettings_();
  var terms = Array.isArray(set.terms) && set.terms.filter(String).length ? set.terms.filter(String) : DEFAULT_TERMS;
  var photo = PHOTO_KEYS.map(function (k) {
    var c = (set.photo && set.photo[k]) || {}, d = DEFAULT_PHOTO[k];
    return { k: k, t: clean_(c.t) || d.t, d: c.d === undefined ? d.d : String(c.d || '').trim(), on: c.on === undefined ? true : c.on !== false };
  });
  if (!photo.some(function (o) { return o.on; })) photo.forEach(function (o) { o.on = true; });
  return { terms: terms, photoIntro: set.photoIntro === undefined ? DEFAULT_PHOTO_INTRO : String(set.photoIntro || ''), photo: photo, version: set.consentVersion || CONSENT_VERSION };
}
var PUB_DEFAULTS = { open: true, notice: '', whatsapp: '972593233308', partners: '', pageUrl: '', maxChildren: 5, archiveEmail: '' };

function publicSettings_() {
  var o = {}; try { o = JSON.parse(PropertiesService.getScriptProperties().getProperty('publicSettings') || '{}'); } catch (e) {}
  for (var k in PUB_DEFAULTS) if (o[k] === undefined || o[k] === null) o[k] = PUB_DEFAULTS[k];
  return o;
}
function pendingRequests_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SH.requests);
  if (!sh || sh.getLastRow() < 2) return 0;
  var col = SCHEMA.requests.keys.indexOf('status') + 1;
  return sh.getRange(2, col, sh.getLastRow() - 1, 1).getValues().filter(function (r) { return r[0] === REQ_ST.pending; }).length;
}
function nidValid_(n) { // رقم الهوية الفلسطيني: 9 أرقام مع خانة تحقق
  n = digits_(n); if (n.length !== 9) return false;
  var sum = 0;
  for (var i = 0; i < 9; i++) { var d = Number(n.charAt(i)) * (i % 2 + 1); sum += d > 9 ? d - 9 : d; }
  return sum % 10 === 0;
}
function phoneValid_(p) { return /^05[69]\d{7}$/.test(digits_(p)); }
function isPublicProg_(p) { return p.isPublic === 'نعم' && (p.status || 'نشط') !== 'منتهي'; }
/** seats: enrolled students + requests waiting for review both take a seat (no overbooking while staff review) */
function seatMap_(programs, enroll, requests) {
  var m = {};
  programs.forEach(function (p) { m[p.id] = { enrolled: 0, pending: 0, waiting: 0 }; });
  enroll.forEach(function (e) { if (m[e.programId]) m[e.programId].enrolled++; });
  requests.forEach(function (r) { if (!m[r.programId]) return; if (r.status === REQ_ST.pending) m[r.programId].pending++; else if (r.status === REQ_ST.wait) m[r.programId].waiting++; });
  programs.forEach(function (p) {
    var x = m[p.id], cap = p.capacity === '' || p.capacity === null || p.capacity === undefined ? null : Number(p.capacity);
    x.capacity = cap; x.left = cap === null ? null : Math.max(0, cap - x.enrolled - x.pending);
    x.state = (p.status || 'نشط') !== 'نشط' ? 'closed' : (cap !== null && x.left <= 0 ? 'full' : 'open');
  });
  return m;
}
function publicAction_(a, p) {
  if (a === 'pubInfo') return pubInfo_();
  if (a === 'pubStatus') return pubStatus_(p);
  if (a === 'pubSubmit') return withLock_(function () { return pubSubmit_(p); });
  if (a === 'pubAttach') return withLock_(function () { return pubAttach_(p); }, true);
}
function pubInfo_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('pubInfo');
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  var programs = readAll_('programs').filter(isPublicProg_);
  var seats = seatMap_(programs, readAll_('enroll'), readAll_('requests'));
  var set = publicSettings_();
  var out = {
    org: ORG_NAME, open: set.open !== false, notice: set.notice || '', whatsapp: set.whatsapp || '', partners: set.partners || '',
    maxChildren: Number(set.maxChildren) || 5, consentVersion: consentOf_(set).version, consent: consentOf_(set),
    categories: readAll_('cats').filter(function (c) { return c.name; }).map(function (c) { return { name: c.name, min: c.min, max: c.max }; }),
    programs: programs.map(function (x) {
      var s = seats[x.id];
      return { id: x.id, name: x.name, description: x.description, target: x.target, minAge: x.minAge, maxAge: x.maxAge, schedule: x.schedule || '',
        startDate: x.startDate ? String(x.startDate).slice(0, 10) : '', image: x.image || '', capacity: s.capacity, enrolled: s.enrolled + s.pending, left: s.left, waiting: s.waiting, state: s.state };
    }),
    at: nowIso_()
  };
  try { cache.put('pubInfo', JSON.stringify(out), 45); } catch (e) {}
  return out;
}
function nextRef_() {
  var props = PropertiesService.getScriptProperties(), n = Number(props.getProperty('reqSeq') || '10000') + 1;
  props.setProperty('reqSeq', String(n));
  return 'SP-' + n;
}
function rateLimit_(key, max, seconds, peek) {
  var c = CacheService.getScriptCache(), n = Number(c.get(key) || 0);
  if (n >= max) return false;
  if (!peek) c.put(key, String(n + 1), seconds);
  return true;
}
function regFolder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('regFolder');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var folder = DriveApp.createFolder('طلبات التسجيل الإلكتروني - ' + ORG_NAME);
  props.setProperty('regFolder', folder.getId());
  return folder;
}
/* signed files: Drive first; if Drive fails they are still archived inside the spreadsheet (hidden sheet, chunked base64) */
var ARCH_SHEET = 'أرشيف مرفقات الطلبات';
function b64Of_(dataUrl, mime, maxBytes) {
  var m = String(dataUrl || '').match(/^data:([\w\/+.-]+);base64,([A-Za-z0-9+\/=]+)$/);
  if (!m) m = [null, mime, String(dataUrl || '')];
  if (m[1] !== mime || !m[2] || !/^[A-Za-z0-9+\/=]+$/.test(m[2]) || m[2].length > maxBytes * 1.37) return '';
  return m[2];
}
function archiveSheet_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(ARCH_SHEET);
  if (!sh) { sh = ss.insertSheet(ARCH_SHEET); sh.getRange(1, 1, 1, 5).setValues([['رقم الطلب', 'النوع', 'التاريخ', 'الحجم', 'البيانات (مقسّمة على الأعمدة)']]); sh.setFrozenRows(1); try { sh.hideSheet(); } catch (e) {} }
  return sh;
}
function archiveToSheet_(ref, kind, b64) {
  var sh = archiveSheet_(), parts = [];
  for (var i = 0; i < b64.length; i += 45000) parts.push(b64.slice(i, i + 45000));
  var row = [ref, kind, nowIso_(), b64.length].concat(parts);
  if (sh.getMaxColumns() < row.length) sh.insertColumnsAfter(sh.getMaxColumns(), row.length - sh.getMaxColumns());
  sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  return 'sheet:' + ref + ':' + kind;
}
function archiveFromSheet_(tag) {
  var m = String(tag || '').match(/^sheet:(.+):(sig|pdf)$/); if (!m) return '';
  var sh = archiveSheet_(), last = sh.getLastRow(); if (last < 2) return '';
  var vals = sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
  for (var r = vals.length - 1; r >= 0; r--) if (String(vals[r][0]) === m[1] && vals[r][1] === m[2]) return vals[r].slice(4).join('');
  return '';
}
function storeFile_(b64, name, mime, ref, kind) {
  if (!b64) return '';
  try { return regFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(b64), mime, name)).getUrl(); }
  catch (e) { PropertiesService.getScriptProperties().setProperty('driveErr', nowIso_() + ' — ' + (e.message || e)); }
  try { return archiveToSheet_(ref, kind, b64); } catch (e2) { return ''; }
}
function docB64_(url) {
  if (!url) return '';
  if (/^sheet:/.test(url)) return archiveFromSheet_(url);
  try { return Utilities.base64Encode(DriveApp.getFileById(driveIdOf_(url)).getBlob().getBytes()); } catch (e) { return ''; }
}
function mailArchive_(set, ref, guardianName, kids, b64) {
  var to = String(set.archiveEmail || '').trim(); if (!to || !b64) return;
  try {
    MailApp.sendEmail({ to: to, name: ORG_NAME, subject: 'طلب تسجيل إلكتروني ' + ref + ' — ' + guardianName,
      body: 'وصل طلب تسجيل إلكتروني جديد.\nرقم الطلب: ' + ref + '\nولي الأمر: ' + guardianName + '\nالطلاب: ' + kids + '\n\nمرفق نسخة الإقرار الموقّع (PDF) للأرشفة. راجع الطلب من تطبيق سبارك ← طلبات التسجيل.',
      attachments: [Utilities.newBlob(Utilities.base64Decode(b64), 'application/pdf', 'إقرار ' + ref + ' - ' + guardianName + '.pdf')] });
  } catch (e) { PropertiesService.getScriptProperties().setProperty('mailErr', nowIso_() + ' — ' + (e.message || e)); }
}
function saveDataUrl_(dataUrl, name, mime, maxBytes) {
  var m = String(dataUrl || '').match(/^data:([\w\/+.-]+);base64,([A-Za-z0-9+\/=]+)$/);
  if (!m) m = [null, mime, String(dataUrl || '')];
  if (m[1] !== mime || !m[2] || m[2].length > maxBytes * 1.37) return null;
  var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), mime, name);
  return regFolder_().createFile(blob);
}
function pubSubmit_(p) {
  var set = publicSettings_();
  if (set.open === false) throw err_('CLOSED', 'التسجيل الإلكتروني مغلق حالياً. تواصلوا معنا مباشرة.');
  if (p.hp) throw err_('BAD', 'طلب غير صالح'); // honeypot field filled = bot
  if (Number(p.t || 0) < 15000) throw err_('SLOW', 'يرجى مراجعة البيانات قبل الإرسال.');
  var g = p.guardian || {}, kids = Array.isArray(p.children) ? p.children : [], c = p.consent || {};
  var guardian = {
    name: clean_(g.name).slice(0, 120), relation: clean_(g.relation).slice(0, 30), nid: digits_(g.nid), phone: digits_(g.phone), phone2: digits_(g.phone2),
    address: clean_(g.address).slice(0, 200), heardFrom: clean_(g.heardFrom).slice(0, 60)
  };
  if (guardian.name.split(' ').length < 2) throw err_('BAD', 'اكتب اسم ولي الأمر الثلاثي على الأقل');
  if (!phoneValid_(guardian.phone)) throw err_('BAD', 'رقم جوال ولي الأمر يجب أن يكون 10 أرقام ويبدأ بـ 059 أو 056');
  if (guardian.phone2 && !phoneValid_(guardian.phone2)) guardian.phone2 = '';
  if (guardian.nid && !nidValid_(guardian.nid)) throw err_('BAD', 'رقم هوية ولي الأمر غير صحيح');
  if (!guardian.address) throw err_('BAD', 'منطقة السكن مطلوبة');
  if (!kids.length) throw err_('BAD', 'أضف طالباً واحداً على الأقل');
  if (kids.length > (Number(set.maxChildren) || 5)) throw err_('BAD', 'عدد الطلاب في الطلب الواحد أكبر من المسموح');
  if (c.agree !== true) throw err_('BAD', 'يجب الموافقة على الإقرار');
  var CONS = consentOf_(set), photoOpt = CONS.photo.filter(function (o) { return o.k === c.photo && o.on; })[0];
  if (!photoOpt) throw err_('BAD', 'اختر موافقة التصوير');
  if (c.version && String(c.version) !== String(CONS.version)) throw err_('CHANGED', 'تم تحديث نص الإقرار للتو. أعد تحميل الصفحة وراجع البنود ثم وقّع من جديد.');
  var consentText = 'نسخة الإقرار ' + CONS.version + '\n' + CONS.terms.map(function (t, i) { return (i + 1) + '. ' + t; }).join('\n') +
    '\nموافقة التصوير: ' + photoOpt.t + (photoOpt.d ? ' — ' + photoOpt.d : '') + (c.photo === 'all' && set.partners ? '\nالشركاء: ' + set.partners : '') +
    (c.method === 'voice' ? '\nطريقة التوقيع: موافقة صوتية عبر المساعد الصوتي للتسجيل (تمت قراءة البنود صوتياً على ولي الأمر وأكّد موافقته، والتوقيع مولّد من اسمه)' : '');
  var signer = clean_(c.signer).slice(0, 120);
  if (signer.length < 5) throw err_('BAD', 'اكتب اسم الموقّع');
  if (!/^data:image\/png;base64,/.test(String(p.signature || '')) || String(p.signature).length < 1500) throw err_('BAD', 'التوقيع مطلوب');
  // spam/abuse limits
  if (!rateLimit_('rl_ph_' + guardian.phone, 4, 3600, true)) throw err_('LIMIT', 'تم استلام عدة طلبات من هذا الرقم. سنتواصل معكم قريباً.');
  if (!rateLimit_('rl_all', 40, 600, true)) throw err_('LIMIT', 'ضغط كبير على التسجيل الآن. حاولوا بعد دقائق.');

  var programs = readAll_('programs'), byId = {}; programs.forEach(function (x) { byId[x.id] = x; });
  var requests = readAll_('requests'), students = readAll_('students'), enroll = readAll_('enroll');
  var seats = seatMap_(programs, enroll, requests);
  var seen = {}, rows = [];
  kids.forEach(function (k, i) {
    var label = 'الطالب ' + (i + 1);
    var o = { childName: clean_(k.name).slice(0, 120), nid: digits_(k.nid), dob: clean_(k.dob).slice(0, 10), gender: k.gender === 'أنثى' ? 'أنثى' : k.gender === 'ذكر' ? 'ذكر' : '',
      grade: clean_(k.grade).slice(0, 40), school: clean_(k.school).slice(0, 100), health: String(k.health || '').trim().slice(0, 400), programId: String(k.programId || '') };
    if (o.childName.split(' ').length < 3) throw err_('BAD', label + ': اكتب الاسم الرباعي (ثلاثة أسماء على الأقل)');
    if (!nidValid_(o.nid)) throw err_('BAD', label + ': رقم الهوية غير صحيح (9 أرقام)');
    if (!o.gender) throw err_('BAD', label + ': اختر الجنس');
    var age = ageOf_({ dob: o.dob, age: '' });
    if (age === '' || age < 3 || age > 30) throw err_('BAD', label + ': تاريخ الميلاد غير صحيح');
    o.age = age;
    var prog = byId[o.programId];
    if (!prog || !isPublicProg_(prog)) throw err_('BAD', label + ': البرنامج غير متاح للتسجيل');
    if ((prog.status || 'نشط') !== 'نشط') throw err_('BAD', label + ': برنامج «' + prog.name + '» لا يستقبل طلبات الآن');
    if (seen[o.nid + '|' + o.programId]) throw err_('DUP', label + ': مكرر في نفس الطلب');
    seen[o.nid + '|' + o.programId] = true;
    var dupReq = requests.filter(function (r) { return digits_(r.nid) === o.nid && r.programId === o.programId && (r.status === REQ_ST.pending || r.status === REQ_ST.wait || r.status === REQ_ST.ok); })[0];
    if (dupReq) throw err_('DUP', o.childName.split(' ')[0] + ' لديه طلب سابق في «' + prog.name + '» برقم ' + dupReq.ref + ' (' + dupReq.status + ')');
    var st = students.filter(function (s) { return digits_(s.nid) === o.nid; })[0];
    if (st && enroll.some(function (e) { return e.studentId === st.id && e.programId === o.programId; })) throw err_('DUP', o.childName.split(' ')[0] + ' مسجّل فعلاً في «' + prog.name + '»');
    o.existing = st ? st.name + ' (' + st.id + ')' : '';
    o.studentId = '';
    var s = seats[o.programId];
    if (s.state === 'open') { o.status = REQ_ST.pending; s.pending++; if (s.left !== null) { s.left--; if (s.left <= 0) s.state = 'full'; } }
    else { o.status = REQ_ST.wait; s.waiting++; o.waitPos = s.waiting; }
    o.programName = prog.name;
    rows.push(o);
  });
  var ref = nextRef_(), now = nowIso_(), batch = ref;
  var sigUrl = '';
  sigUrl = storeFile_(b64Of_(p.signature, 'image/png', 300000), 'توقيع ' + ref + ' - ' + guardian.name + '.png', 'image/png', ref, 'sig');
  var out = rows.map(function (o, i) {
    var r = {
      id: uid_(), ref: rows.length > 1 ? ref + '-' + (i + 1) : ref, createdAt: now, status: o.status, programId: o.programId, programName: o.programName,
      childName: o.childName, nid: o.nid, dob: o.dob, age: o.age, gender: o.gender, grade: o.grade, school: o.school, health: o.health,
      guardianName: guardian.name, relation: guardian.relation, guardianNid: guardian.nid, phone: guardian.phone, phone2: guardian.phone2, address: guardian.address, heardFrom: guardian.heardFrom,
      photoConsent: PHOTO_CONSENT[c.photo], consentVersion: CONS.version, signer: signer, signatureUrl: sigUrl, pdfUrl: '', batch: batch, siblings: rows.length,
      waitPos: o.waitPos || '', studentId: '', existing: o.existing, reviewedBy: '', reviewedAt: '', reviewNote: '', notifiedAt: '', source: clean_(p.src).slice(0, 40) || 'صفحة التسجيل', consentText: consentText.slice(0, 20000)
    };
    return r;
  });
  appendMany_('requests', out);
  rateLimit_('rl_ph_' + guardian.phone, 4, 3600); rateLimit_('rl_all', 40, 600); // only successful requests count
  try { CacheService.getScriptCache().remove('pubInfo'); } catch (e) {}
  log_('صفحة التسجيل', 'طلب تسجيل إلكتروني', batch + ' - ' + guardian.name + ' - ' + out.length + ' طالب');
  return { ref: batch, createdAt: now, items: out.map(function (r) { return { ref: r.ref, child: r.childName, program: r.programName, status: r.status, waitPos: r.waitPos }; }) };
}
/** the family's PDF copy (built in the browser, with the signature) is attached right after submit */
function pubAttach_(p) {
  var batch = String(p.ref || ''), phone = digits_(p.phone);
  var rows = readAll_('requests').filter(function (r) { return r.batch === batch && digits_(r.phone) === phone; });
  if (!rows.length) throw err_('NOT_FOUND', 'الطلب غير موجود');
  if (rows[0].pdfUrl) return { saved: true };
  var t0 = new Date(rows[0].createdAt).getTime();
  if (t0 && Date.now() - t0 > 2 * 86400000) throw err_('LATE', 'انتهت مهلة إرفاق الملف');
  var b64 = b64Of_(p.pdf, 'application/pdf', 3000000);
  if (!b64) throw err_('BAD', 'ملف غير صالح');
  var url = storeFile_(b64, 'إقرار ' + batch + ' - ' + rows[0].guardianName + '.pdf', 'application/pdf', batch, 'pdf');
  if (!url) throw err_('DRIVE', 'تعذّر حفظ الملف');
  var col = SCHEMA.requests.keys.indexOf('pdfUrl') + 1, sh = sheet_('requests');
  rows.forEach(function (r) { sh.getRange(r._row, col).setValue(url); });
  mailArchive_(publicSettings_(), batch, rows[0].guardianName, rows.map(function (r) { return r.childName + ' (' + r.programName + ')'; }).join('، '), b64);
  return { saved: true };
}
function pubStatus_(p) {
  var ref = String(p.ref || '').toUpperCase().replace(/\s/g, ''), phone = digits_(p.phone);
  if (!/^SP-\d+/.test(ref) || !phoneValid_(phone)) throw err_('BAD', 'أدخل رقم الطلب ورقم الجوال المستخدم في التسجيل');
  if (!rateLimit_('rl_st_' + phone, 20, 3600)) throw err_('LIMIT', 'محاولات كثيرة، حاولوا لاحقاً');
  var batch = ref.replace(/^(SP-\d+).*$/, '$1');
  var rows = readAll_('requests').filter(function (r) { return r.batch === batch && digits_(r.phone) === phone; });
  if (!rows.length) throw err_('NOT_FOUND', 'لم نجد طلباً بهذا الرقم وهذا الجوال');
  var waits = {}; readAll_('requests').filter(function (r) { return r.status === REQ_ST.wait; }).sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); })
    .forEach(function (r) { waits[r.programId] = (waits[r.programId] || 0) + 1; r._pos = waits[r.programId]; if (r.batch === batch) rows.forEach(function (x) { if (x.id === r.id) x._pos = r._pos; }); });
  return { ref: batch, createdAt: rows[0].createdAt, items: rows.map(function (r) {
    return { ref: r.ref, child: String(r.childName).split(' ')[0], program: r.programName, status: r.status, waitPos: r.status === REQ_ST.wait ? r._pos || '' : '', note: r.status === REQ_ST.no ? r.reviewNote || '' : '' };
  }) };
}

/* ---------- staff side ---------- */
function requestAction_(user, a, p) {
  if (a === 'savePublicSettings') { needP_(user, 'admin'); return withLock_(function () { return savePublicSettings_(user, p.settings || {}); }, true); }
  if (a === 'uploadProgramImage') { needP_(user, 'programs'); return withLock_(function () { return uploadProgramImage_(user, p); }, true); }
  if (!has_(user, 'students_add') && !has_(user, 'students_edit')) throw err_('FORBIDDEN', 'ليست لديك صلاحية طلبات التسجيل');
  if (a === 'listRequests') return listRequests_();
  if (a === 'requestDoc') return requestDoc_(p.id);
  if (a === 'attachRequestDoc') return withLock_(function () { return attachRequestDoc_(user, p); });
  if (a === 'archiveCheck') { needP_(user, 'admin'); return archiveCheck_(); }
  if (a === 'reviewRequest') return withLock_(function () { return reviewRequest_(user, p); });
}
function listRequests_() {
  var list = readAll_('requests').map(strip_);
  var waits = {};
  list.filter(function (r) { return r.status === REQ_ST.wait; }).sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); })
    .forEach(function (r) { waits[r.programId] = (waits[r.programId] || 0) + 1; r.waitPos = waits[r.programId]; });
  var programs = readAll_('programs');
  var seats = seatMap_(programs, readAll_('enroll'), list);
  var set = publicSettings_(); set.consent = consentOf_(set);
  return { requests: list, seats: seats, settings: set, consent: PHOTO_CONSENT };
}
function driveIdOf_(url) { var m = String(url || '').match(/[-\w]{25,}/); return m ? m[0] : ''; }
/** staff attach a copy (PDF the parent sent by WhatsApp, or a scanned paper form) to a request that has none */
function attachRequestDoc_(user, p) {
  var all = readAll_('requests'), r = all.filter(function (x) { return x.id === p.id; })[0];
  if (!r) throw err_('NOT_FOUND', 'الطلب غير موجود');
  var b64 = b64Of_(p.pdf, 'application/pdf', 3000000); if (!b64) throw err_('BAD', 'اختر ملف PDF (حتى 3 ميغابايت)');
  var url = storeFile_(b64, 'إقرار ' + r.batch + ' - ' + r.guardianName + ' (أرفقه ' + user.username + ').pdf', 'application/pdf', r.batch, 'pdf');
  if (!url) throw err_('DRIVE', 'تعذّر حفظ الملف');
  var col = SCHEMA.requests.keys.indexOf('pdfUrl') + 1, sh = sheet_('requests');
  all.filter(function (x) { return x.batch === r.batch; }).forEach(function (x) { sh.getRange(x._row, col).setValue(url); });
  return { pdfUrl: url };
}
/** admin: is Drive archiving working? */
function archiveCheck_() {
  var props = PropertiesService.getScriptProperties(), out = { drive: false, folderUrl: '', error: '', lastDriveError: props.getProperty('driveErr') || '', lastMailError: props.getProperty('mailErr') || '' };
  try { var f = regFolder_(), t = f.createFile(Utilities.newBlob('ok', 'text/plain', 'فحص الأرشفة.txt')); t.setTrashed(true); out.drive = true; out.folderUrl = f.getUrl(); props.deleteProperty('driveErr'); }
  catch (e) { out.error = String(e.message || e); }
  return out;
}
function requestDoc_(id) {
  var r = readAll_('requests').filter(function (x) { return x.id === id; })[0];
  if (!r) throw err_('NOT_FOUND', 'الطلب غير موجود');
  var sig = docB64_(r.signatureUrl);
  return { signature: sig ? 'data:image/png;base64,' + sig : '', pdf: docB64_(r.pdfUrl), pdfUrl: /^https?:/.test(r.pdfUrl) ? r.pdfUrl : '', signatureUrl: /^https?:/.test(r.signatureUrl) ? r.signatureUrl : '' };
}
function categoryForAge_(age) {
  if (age === '' || age === null) return '';
  var c = readAll_('cats').filter(function (x) { return x.name && x.min !== '' && Number(age) >= Number(x.min) && (x.max === '' || Number(age) <= Number(x.max)); })[0];
  return c ? c.name : '';
}
function reviewRequest_(user, p) {
  var all = readAll_('requests'), r = all.filter(function (x) { return x.id === p.id; })[0];
  if (!r) throw err_('NOT_FOUND', 'الطلب غير موجود، حدّث القائمة');
  var d = p.decision, note = String(p.note || '').trim().slice(0, 500), now = nowIso_(), res = {};
  if (d === 'notify') { r.notifiedAt = now; }
  else if (d === 'move') {
    var prog = readAll_('programs').filter(function (x) { return x.id === p.programId; })[0];
    if (!prog) throw err_('NOT_FOUND', 'البرنامج غير موجود');
    if (r.status === REQ_ST.ok) throw err_('BAD', 'الطلب مقبول؛ انقل الطالب من شاشة البرنامج');
    r.programId = prog.id; r.programName = prog.name; r.reviewNote = (note || 'نُقل إلى «' + prog.name + '»');
    r.reviewedBy = user.username; r.reviewedAt = now;
  } else if (d === 'accept') {
    needP_(user, 'students_add');
    if (r.status === REQ_ST.ok && r.studentId) throw err_('DUP', 'الطلب مقبول مسبقاً');
    var students = readAll_('students');
    var st = students.filter(function (s) { return digits_(s.nid) === digits_(r.nid); })[0];
    var consentLine = 'موافقة التصوير: ' + r.photoConsent + ' (طلب ' + r.ref + ')';
    if (!st) {
      var add = addStudent_(user, {
        name: r.childName, nid: r.nid, dob: r.dob, age: r.age, gender: r.gender, category: categoryForAge_(ageOf_(r)), phone: r.phone,
        address: r.address, grade: r.grade, courses: r.programName, source: 'التسجيل الإلكتروني',
        notes: [r.school ? 'المدرسة: ' + r.school : '', r.health ? 'ملاحظات صحية: ' + r.health : '', 'ولي الأمر: ' + r.guardianName + (r.relation ? ' (' + r.relation + ')' : '') + (r.phone2 ? ' - جوال إضافي ' + r.phone2 : '')].filter(String).join('\n')
      }, true);
      st = add.student; st._new = true;
    }
    var row = findRow_('students', 'id', st.id);
    if (row > 0) sheet_('students').getRange(row, SCHEMA.students.keys.indexOf('photoConsent') + 1).setValue(r.photoConsent);
    st.photoConsent = r.photoConsent;
    var en = enroll_(user, r.programId, [st.id], clean_(p.group));
    r.status = REQ_ST.ok; r.studentId = st.id; r.reviewedBy = user.username; r.reviewedAt = now; r.reviewNote = note || r.reviewNote; r.waitPos = '';
    res.student = strip_(st); res.enrollments = en.enrollments; res.created = !!st._new; delete res.student._new;
    log_(user.username, 'قبول طلب تسجيل', r.ref + ' - ' + r.childName + ' - ' + r.programName + ' | ' + consentLine);
  } else if (d === 'wait' || d === 'reject' || d === 'cancel' || d === 'pending') {
    if (r.status === REQ_ST.ok && d !== 'cancel') throw err_('BAD', 'الطلب مقبول ومسجّل؛ ألغِ تسجيل الطالب من البرنامج أولاً');
    r.status = d === 'wait' ? REQ_ST.wait : d === 'reject' ? REQ_ST.no : d === 'cancel' ? REQ_ST.cancel : REQ_ST.pending;
    r.reviewedBy = user.username; r.reviewedAt = now; if (note || d === 'reject') r.reviewNote = note;
    log_(user.username, 'طلب تسجيل: ' + r.status, r.ref + ' - ' + r.childName);
  } else throw err_('BAD', 'قرار غير معروف');
  updateObj_('requests', r._row, r);
  try { CacheService.getScriptCache().remove('pubInfo'); } catch (e) {}
  res.request = strip_(r);
  return res;
}
function savePublicSettings_(user, s) {
  var cur = publicSettings_();
  if (s.open !== undefined) cur.open = s.open === true;
  ['notice', 'partners'].forEach(function (k) { if (s[k] !== undefined) cur[k] = String(s[k] || '').trim().slice(0, 600); });
  if (s.whatsapp !== undefined) { var w = digits_(s.whatsapp); cur.whatsapp = w.length >= 9 ? w : ''; }
  if (s.pageUrl !== undefined) cur.pageUrl = /^https:\/\/\S+$/.test(String(s.pageUrl || '').trim()) ? String(s.pageUrl).trim() : '';
  if (s.archiveEmail !== undefined) { var em = String(s.archiveEmail || '').trim(); if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) throw err_('BAD', 'بريد الأرشفة غير صحيح'); cur.archiveEmail = em.slice(0, 120); }
  if (s.maxChildren !== undefined) cur.maxChildren = Math.min(8, Math.max(1, Number(s.maxChildren) || 5));
  var before = JSON.stringify([cur.terms, cur.photo, cur.photoIntro]);
  if (s.terms !== undefined) cur.terms = (Array.isArray(s.terms) ? s.terms : String(s.terms || '').split('\n')).map(function (t) { return String(t || '').replace(/^\s*\d+[.)\-]\s*/, '').trim().slice(0, 1200); }).filter(String).slice(0, 25);
  if (s.photoIntro !== undefined) cur.photoIntro = String(s.photoIntro || '').trim().slice(0, 600);
  if (s.photo !== undefined) {
    var ph = {};
    PHOTO_KEYS.forEach(function (k) { var o = (s.photo || {})[k]; if (o) ph[k] = { t: clean_(o.t).slice(0, 200), d: String(o.d || '').trim().slice(0, 600), on: o.on !== false }; });
    cur.photo = ph;
  }
  if (s.resetConsent === true) { delete cur.terms; delete cur.photo; delete cur.photoIntro; }
  if (JSON.stringify([cur.terms, cur.photo, cur.photoIntro]) !== before) cur.consentVersion = tz_(new Date(), 'yyyy.MM.dd-HHmm');
  PropertiesService.getScriptProperties().setProperty('publicSettings', JSON.stringify(cur));
  cur.consent = consentOf_(cur);
  try { CacheService.getScriptCache().remove('pubInfo'); } catch (e) {}
  log_(user.username, 'إعدادات صفحة التسجيل', cur.open ? 'مفتوح' : 'مغلق');
  return { settings: cur };
}
function uploadProgramImage_(user, p) {
  var prog = readAll_('programs').filter(function (x) { return x.id === p.programId; })[0];
  var f;
  try { f = saveDataUrl_(p.dataUrl, 'صورة برنامج - ' + (prog ? prog.name : p.programId) + '.jpg', 'image/jpeg', 1500000); }
  catch (e) { throw err_('DRIVE', 'تعذّر حفظ الصورة في Google Drive: شغّل setup مرة واحدة من محرر Apps Script ثم انشر نسخة جديدة. (' + e.message + ')'); }
  if (!f) throw err_('BAD', 'الصورة غير صالحة');
  f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); // program pictures are public by design
  var url = 'https://lh3.googleusercontent.com/d/' + f.getId();
  if (prog) { prog.image = url; updateObj_('programs', prog._row, prog); }
  try { CacheService.getScriptCache().remove('pubInfo'); } catch (e) {}
  return { url: url };
}


/* ===================== مظهر ملف Google Sheet: الصفحة الرئيسية والترتيب والتنسيق =====================
 * أسماء أوراق البيانات (SH) ثابتة لأن التطبيق يقرأ منها؛ الأيقونات تُضاف لأوراق الكشوفات المولّدة فقط.
 * formatWorkbook: من القائمة أو setup. الصفحة الرئيسية والكشوفات تتحدّث تلقائياً مع rebuildIfDirty. */
var FONT = 'Cairo';
var HOME = '🏠 الرئيسية', SEARCH = '🔎 بحث عن طالب';
var VIEW_STATE = { force: true, old: {}, sigs: {}, created: false };
var SYSTEM_KEYS = ['enroll', 'att', 'shifts', 'sms', 'cats', 'users', 'log'];
var SPARE_ROWS = 300;
var HIDE_KEYS = { id: 1, programId: 1, studentId: 1, batch: 1, pinHash: 1, inAt: 1, outAt: 1 };
var STATUS_COLORS = [
  ['#DCFCE7', '#166534', ['حاضر', 'مقبول', 'منتظم', 'نشط', 'سُجّل', 'مهتم جداً', 'تمت المراجعة', 'نعم', 'منجزة', 'انعقد', 'متاحة']],
  ['#FEF3C7', '#92400E', ['متأخر', 'بانتظار المراجعة', 'قائمة الانتظار', 'تنبيه', 'جديد', 'ربما', 'معاد للتعديل', 'جديدة', 'قيد التنفيذ', 'قادم']],
  ['#FEE2E2', '#991B1B', ['غائب', 'مرفوض', 'يحتاج متابعة', 'غير مهتم', 'ملغى', 'لا', 'متوقفة']],
  ['#E2E8F0', '#334155', ['بعذر', 'منتهي', 'تمت المتابعة']]
];

function viewName_(base) {
  var icon = base === SH.stats ? '📊' : base === SH.plan || base === SH.coursePlan ? '📅' : base === SH.absence ? '🚨' : base.indexOf('برنامج - ') === 0 ? '🎓' : base.indexOf('دوام - ') === 0 ? '🕘' : '👥';
  return icon + ' ' + base;
}
/** Sheet of a view; a view from before the icons is renamed, so its gid and links stay the same. */
function viewSheet_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (sh) return sh;
  VIEW_STATE.created = true;
  sh = ss.getSheetByName(name.slice(name.indexOf(' ') + 1));
  if (sh) { sh.setName(name); return sh; }
  return ss.insertSheet(name, ss.getSheets().length);
}
function viewUnchanged_(ss, name, data) {
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(data), Utilities.Charset.UTF_8);
  var sig = d.slice(0, 6).map(function (b) { return ((b + 256) % 256).toString(16); }).join('.');
  VIEW_STATE.sigs[name] = sig;
  return !VIEW_STATE.force && VIEW_STATE.old[name] === sig && !!ss.getSheetByName(name);
}
function sheetLink_(sh, label) { return '=HYPERLINK("#gid=' + sh.getSheetId() + '","' + String(label).replace(/"/g, '""') + '")'; }
function homeLink_(ss, sh) {
  var home = ss.getSheetByName(HOME) || ss.insertSheet(HOME, 0);
  sh.getRange(1, 1).setNumberFormat('General').setFormula(sheetLink_(home, sh.getColumnWidth(1) > 100 ? '🏠 الرئيسية' : '🏠'))
    .setBackground(COLORS.navy).setFontColor(COLORS.white).setFontSize(13).setFontLine('none').setHorizontalAlignment('center').setVerticalAlignment('middle');
}
/** Removes the sheet's filter and returns the choices the user had made in it. */
function takeFilter_(sh) {
  var keep = [], f = sh.getFilter();
  if (!f) return keep;
  try {
    var rg = f.getRange();
    for (var c = rg.getColumn(); c <= rg.getLastColumn(); c++) { var cr = f.getColumnFilterCriteria(c); if (cr) keep.push([c, cr.copy().build()]); }
  } catch (e) {}
  f.remove();
  return keep;
}
function putFilter_(sh, range, keep) {
  try {
    var f = range.createFilter();
    (keep || []).forEach(function (k) { if (k[0] <= range.getLastColumn()) f.setColumnFilterCriteria(k[0], k[1]); });
  } catch (e) {}
}
/** Colours the words of the status columns (present / absent, accepted / rejected ...). */
function statusColors_(sh, heads, firstRow) {
  try {
    var ranges = [], rules = [];
    heads.forEach(function (h, i) { if (/^(الحالة|درجة الاهتمام|فعّال|يظهر في صفحة التسجيل)$/.test(h)) ranges.push(sh.getRange(firstRow, i + 1, sh.getMaxRows() - firstRow + 1, 1)); });
    if (ranges.length) STATUS_COLORS.forEach(function (g) {
      g[2].forEach(function (w) { rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(w).setBackground(g[0]).setFontColor(g[1]).setBold(true).setRanges(ranges).build()); });
    });
    sh.setConditionalFormatRules(rules);
  } catch (e) {}
}
/** Generated sheets are rewritten by the system, so Google warns before a manual edit (scripts are not affected). */
function warnOnEdit_(target, text) {
  try { target.protect().setDescription(text).setWarningOnly(true); } catch (e) {}
}
function finishView_(sh) {
  try {
    sh.setHiddenGridlines(true);
    if (!sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) warnOnEdit_(sh, 'ورقة تتحدّث تلقائياً: عدّل البيانات من التطبيق');
  } catch (e) {}
}
/** Keeps empty rows at the end of the data sheets: a write past the last row of the grid fails. */
function spareRows_(ss) {
  Object.keys(SCHEMA).forEach(function (key) {
    var sh = ss.getSheetByName(SH[key]);
    if (!sh || sh.getMaxRows() - sh.getLastRow() >= SPARE_ROWS) return;
    sh.insertRowsAfter(sh.getMaxRows(), 1000);
    styleTable_(sh, SCHEMA[key]); dressTable_(sh, key);
  });
}

/* ---- أوراق البيانات ---- */
function dressTable_(sh, key) {
  var def = SCHEMA[key], n = def.heads.length, max = sh.getMaxRows();
  try {
    sh.getRange(1, 1, max, n).setFontFamily(FONT).setVerticalAlignment('middle');
    if (key !== 'daily' && max > 1) {
      sh.getRange(2, 1, max - 1, n).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
      sh.setRowHeightsForced(2, max - 1, 30); // fixed: a cell with line breaks (signed consent text) must not stretch its row
    }
    def.widths.forEach(function (w, i) { if (w < 95) sh.setColumnWidth(i + 1, 95); }); // room for the filter button
    sh.setRowHeight(1, 42);
    def.keys.forEach(function (k, i) { if (HIDE_KEYS[k]) sh.hideColumns(i + 1); });
    var nameCol = def.keys.indexOf('name') + 1;
    if (key === 'programs') sh.setColumnWidth(nameCol, 270);
    if (key === 'students' || key === 'programs') sh.setFrozenColumns(nameCol);
    sh.setHiddenGridlines(true);
    putFilter_(sh, sh.getRange(1, 1, max, n), takeFilter_(sh));
    if (!sh.getProtections(SpreadsheetApp.ProtectionType.RANGE).length) warnOnEdit_(sh.getRange(1, 1, 1, n), 'صف العناوين: التطبيق يعتمد على ترتيب الأعمدة');
    sh.setTabColor(SYSTEM_KEYS.indexOf(key) >= 0 ? '#94A3B8' : '#2563EB');
  } catch (e) { console.warn('dressTable_ ' + key + ': ' + e.message); }
  statusColors_(sh, def.heads, 2);
}

/** 🎨 Tidies the whole workbook. Changes the look only: no data row is added, moved or removed. */
function formatWorkbook() {
  var ss = SpreadsheetApp.getActive();
  Object.keys(SCHEMA).forEach(function (key) {
    var sh = ss.getSheetByName(SH[key]);
    if (sh) { styleTable_(sh, SCHEMA[key]); dressTable_(sh, key); }
  });
  writeSearch_(ss);
  rebuildViews();
  orderSheets_(ss);
  SYSTEM_KEYS.forEach(function (key) { var sh = ss.getSheetByName(SH[key]); if (sh) sh.hideSheet(); });
  goHome();
}
function toggleSystemSheets() {
  var ss = SpreadsheetApp.getActive();
  var list = SYSTEM_KEYS.map(function (k) { return ss.getSheetByName(SH[k]); }).filter(Boolean);
  var show = list.some(function (sh) { return sh.isSheetHidden(); });
  if (!show) goHome();
  list.forEach(function (sh) { if (show) sh.showSheet(); else sh.hideSheet(); });
}
function goTo_(name) {
  try { var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(name); if (sh) ss.setActiveSheet(sh); } catch (e) {}
}
function goHome() { goTo_(HOME); }
function goSearch() { goTo_(SEARCH); }

/** Tab order: home, search, statistics, daily work, programs, age lists, staff months, system sheets. */
function orderSheets_(ss) {
  var first = [HOME, SEARCH, viewName_(SH.stats), SH.students, SH.programs, SH.requests, SH.prospects, viewName_(SH.absence), SH.daily, viewName_(SH.coursePlan), viewName_(SH.plan), SH.workshops, SH.wsPeople, SH.wsAtt, SH.bookings, SH.meetings, SH.tasks, SH.rooms, SH.archive];
  var rank = function (sh) {
    var n = sh.getName(), i = first.indexOf(n);
    if (i >= 0) return i;
    if (n.indexOf('🎓') === 0) return 20;
    if (n.indexOf('👥') === 0) return 21;
    if (n.indexOf('🕘') === 0) return 22;
    return 30;
  };
  var sheets = ss.getSheets();
  var want = sheets.map(function (sh, i) { return { sh: sh, r: rank(sh), i: i }; }).filter(function (x) { return !x.sh.isSheetHidden(); });
  want.sort(function (a, b) { return a.r - b.r || a.i - b.i; });
  var now = sheets.map(function (sh) { return sh.getSheetId(); });
  want.forEach(function (x, pos) {
    var id = x.sh.getSheetId(), at = now.indexOf(id);
    if (at === pos) return;
    ss.setActiveSheet(x.sh); ss.moveActiveSheet(pos + 1);
    now.splice(at, 1); now.splice(pos, 0, id);
  });
}

/* ---- الصفحة الرئيسية ---- */
function writeHome_(ss, d) {
  var sh = ss.getSheetByName(HOME) || ss.insertSheet(HOME, 0), COLS = 4, row = 1;
  sh.clear();
  try { sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).breakApart(); } catch (e) {}
  sh.setRightToLeft(true);
  sh.setColumnWidth(1, 24);
  for (var c = 2; c <= COLS + 1; c++) sh.setColumnWidth(c, 215);
  var full = function (r) { return sh.getRange(r, 2, 1, COLS); };
  full(row).merge().setValue('⚡ ' + ORG_NAME).setBackground(COLORS.navy).setFontColor(COLORS.white).setFontSize(20).setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(row++, 64);
  full(row).merge().setValue('سجل الطلاب   |   آخر تحديث: ' + tz_(new Date(), 'yyyy/MM/dd HH:mm') + '   |   اضغط أي زر للانتقال إلى ورقته').setBackground(COLORS.amberLight).setFontColor(COLORS.navy).setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(row++, 34);
  sh.setRowHeight(row++, 14);
  // key numbers
  full(row).setValues([['👦 إجمالي الطلاب', '🎓 البرامج', '📝 طلبات بانتظار المراجعة', '🚨 يحتاجون متابعة غياب']]).setBackground(COLORS.zebra).setFontColor('#475569').setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(row, 32);
  full(row + 1).setValues([[d.students, d.programs.length, pendingRequests_(), d.follow]]).setNumberFormat('#,##0').setBackground(COLORS.zebra).setFontColor(COLORS.navy).setFontSize(26).setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(row + 1, 58);
  sh.getRange(row, 2, 2, COLS).setBorder(true, true, true, true, true, null, COLORS.line, SpreadsheetApp.BorderStyle.SOLID);
  row += 2;

  var section = function (title, items, bg, fg) {
    items = items.filter(function (x) { return x[0]; });
    if (!items.length) return;
    sh.setRowHeight(row++, 14);
    full(row).merge().setValue(title).setFontColor(COLORS.navy).setFontSize(14).setFontWeight('bold').setHorizontalAlignment('right').setVerticalAlignment('middle')
      .setBorder(null, null, true, null, null, null, COLORS.amber, SpreadsheetApp.BorderStyle.SOLID_THICK);
    sh.setRowHeight(row++, 36);
    for (var i = 0; i < items.length; i += COLS) {
      var part = items.slice(i, i + COLS);
      sh.getRange(row, 2, 1, part.length).setFormulas([part.map(function (x) { return sheetLink_(x[0], x[1]); })])
        .setBackground(bg).setFontColor(fg).setFontLine('none').setFontSize(12).setFontWeight('bold').setWrap(true)
        .setHorizontalAlignment('center').setVerticalAlignment('middle')
        .setBorder(true, true, true, true, true, true, COLORS.white, SpreadsheetApp.BorderStyle.SOLID_THICK);
      sh.setRowHeight(row++, 58);
    }
  };
  var by = function (n) { return ss.getSheetByName(n); };
  section('العمل اليومي', [
    [by(SEARCH), '🔎 بحث عن طالب'], [by(SH.students), '👦 كل الطلاب'], [by(SH.requests), '📝 طلبات التسجيل الإلكتروني'], [by(SH.prospects), '📞 طلاب محتملون'],
    [by(SH.programs), '📚 بيانات البرامج'], [by(SH.daily), '🗒️ التقارير اليومية'],
    [by(viewName_(SH.coursePlan)), '📅 جدول إشغال الدورات'], [by(viewName_(SH.plan)), '📅 جدول القاعات'], [by(SH.workshops), '🛠️ الورشات'], [by(SH.meetings), '🤝 الاجتماعات'], [by(SH.tasks), '✅ مهام الموظفين'], [by(SH.rooms), '🚪 القاعات'], [by(SH.archive), '🗄️ أرشيف الملفات']
  ], COLORS.navy, COLORS.white);
  section('كشوفات البرامج', d.programs.map(function (p) { return [by(viewName_('برنامج - ' + p.name)), '🎓 ' + p.name + '\n' + d.byProgram[p.id].length + ' طالب']; }), COLORS.amberLight, '#78350F');
  section('كشوفات الفئات العمرية', Object.keys(d.groups).map(function (k) { return [by(viewName_('كشف - ' + k)), '👥 ' + k + '\n' + d.groups[k].length + ' طالب']; }), '#DBEAFE', '#1E3A8A');
  section('التقارير', [[by(viewName_(SH.stats)), '📊 لوحة الإحصائيات'], [by(viewName_(SH.absence)), '🚨 تقرير الغياب']].concat(
    ss.getSheets().filter(function (x) { return x.getName().indexOf('🕘') === 0; }).map(function (x) { return [x, x.getName().replace('دوام - ', 'دوام الموظفين ')]; })), '#DCFCE7', '#14532D');
  sh.setRowHeight(row++, 14);
  full(row).merge().setValue('أوراق النظام (سجل الحضور، الموظفون، الرسائل، العمليات...) مخفية. لإظهارها: قائمة «⚡ سبارك» ثم «إظهار / إخفاء أوراق النظام».').setFontColor('#64748B').setFontSize(10).setWrap(true).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(row, 40);
  sh.getRange(1, 1, row, COLS + 1).setFontFamily(FONT);
  sh.setFrozenRows(2);
  finishView_(sh);
  try { sh.setTabColor(COLORS.navy); } catch (e) {}
}

/* ---- شاشة البحث ---- */
var SEARCH_COLS = [['name', 230], ['phone', 130], ['category', 110], ['age', 60], ['gender', 70], ['programs', 260], ['grade', 120], ['nid', 115], ['address', 160], ['notes', 280]];
function writeSearch_(ss) {
  var sh = ss.getSheetByName(SEARCH) || ss.insertSheet(SEARCH, 1), n = SEARCH_COLS.length, def = SCHEMA.students;
  var typed = sh.getRange(3, 2).getValue();
  sh.clear();
  try { sh.getRange(1, 1, 4, sh.getMaxColumns()).breakApart(); } catch (e) {}
  sh.setRightToLeft(true);
  SEARCH_COLS.forEach(function (c, i) { sh.setColumnWidth(i + 1, c[1]); });
  var col = function (k) { var i = def.keys.indexOf(k), L = i < 26 ? String.fromCharCode(65 + i) : 'A' + String.fromCharCode(39 + i); return "'" + SH.students + "'!$" + L + '$2:$' + L; };
  var norm = function (x) { return 'REGEXREPLACE(REGEXREPLACE(REGEXREPLACE(LOWER(' + x + '),"[أإآ]","ا"),"ة","ه"),"ى","ي")'; };
  sh.getRange(1, 1, 1, n).setBackground(COLORS.navy);
  sh.getRange(2, 1, 1, n).setBackground(COLORS.amberLight);
  sh.getRange(1, 2, 1, 5).merge().setValue('🔎 بحث عن طالب').setBackground(COLORS.navy).setFontColor(COLORS.white).setFontSize(16).setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.getRange(2, 1, 1, 6).merge().setValue('اكتب جزءاً من الاسم أو رقم الجوال أو رقم الهوية في الخانة الصفراء ثم اضغط Enter').setBackground(COLORS.amberLight).setFontColor(COLORS.navy).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.getRange(3, 1).setValue('كلمة البحث ⬅').setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.getRange(3, 2, 1, 2).merge().setNumberFormat('@').setValue(typed).setBackground('#FEF08A').setFontSize(14).setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle')
    .setBorder(true, true, true, true, null, null, COLORS.amber, SpreadsheetApp.BorderStyle.SOLID_THICK);
  sh.getRange(4, 1, 1, n).setValues([SEARCH_COLS.map(function (c) { return def.heads[def.keys.indexOf(c[0])]; })]).setBackground(COLORS.amber).setFontColor('#1A1200').setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.getRange(5, 1).setFormula('=IF(TRIM($B$3)="","",IFERROR(FILTER({' + SEARCH_COLS.map(function (c) { return col(c[0]); }).join(',') + '},ISNUMBER(FIND(' + norm('TRIM($B$3)') + ',' +
    norm(col('name') + '&" "&' + col('phone') + '&" "&' + col('nid')) + '))),"لا توجد نتائج"))');
  sh.setRowHeight(1, 44); sh.setRowHeight(2, 30); sh.setRowHeight(3, 44); sh.setRowHeight(4, 32);
  sh.getRange(5, 1, sh.getMaxRows() - 4, n).setVerticalAlignment('middle').setHorizontalAlignment('center').setWrap(true);
  sh.getRange(1, 1, sh.getMaxRows(), n).setFontFamily(FONT);
  homeLink_(ss, sh);
  sh.setFrozenRows(4);
  sh.setHiddenGridlines(true);
  try { sh.setTabColor(COLORS.amber); } catch (e) {}
}


/* ===================== Rooms, meetings and staff tasks (v4.6) =====================
 * القاعات وحجوزاتها، الاجتماعات ومحاضرها، ومهام الموظفين.
 * A booking is one date, or weekly: weekdays (0 = Sunday) from «date» until «until», minus the dates in «skip».
 * Meetings with a room occupy it exactly like a booking. Hard conflicts (same room, same trainer) are refused;
 * an attendee who is busy elsewhere is only reported (code PEOPLE) and can be accepted with force. */
SH.rooms = 'القاعات';
SH.bookings = 'حجوزات القاعات';
SH.meetings = 'الاجتماعات';
SH.tasks = 'مهام الموظفين';
SH.plan = 'جدول القاعات'; // generated view
SH.workshops = 'الورشات';
SH.wsPeople = 'المشاركون في الورشات';
SH.wsAtt = 'حضور الورشات';
SH.coursePlan = 'جدول إشغال الدورات'; // generated view
SCHEMA.rooms = {
  keys: ['id', 'number', 'name', 'capacity', 'status', 'notes', 'createdBy', 'createdAt'],
  heads: ['المعرف', 'رقم القاعة', 'اسم القاعة', 'السعة', 'الحالة', 'ملاحظات', 'أضيفت بواسطة', 'تاريخ الإضافة'],
  widths: [10, 100, 200, 95, 110, 300, 130, 135],
  text: ['id']
};
SCHEMA.bookings = {
  keys: ['id', 'roomId', 'roomName', 'title', 'kind', 'date', 'from', 'to', 'days', 'until', 'skip', 'trainer', 'programId', 'group', 'notes', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt'],
  heads: ['المعرف', 'معرف القاعة', 'القاعة', 'العنوان', 'النوع', 'التاريخ', 'من', 'إلى', 'أيام التكرار', 'يتكرر حتى', 'أيام ملغاة', 'المدرب / المسؤول', 'معرف البرنامج', 'المجموعة', 'ملاحظات', 'حجزها', 'تاريخ الحجز', 'آخر تعديل بواسطة', 'تاريخ آخر تعديل'],
  widths: [10, 10, 160, 240, 100, 110, 95, 95, 110, 110, 200, 170, 10, 130, 260, 120, 135, 120, 135],
  text: ['id', 'roomId', 'date', 'from', 'to', 'days', 'until', 'skip', 'programId']
};
SCHEMA.workshops = {
  keys: ['id', 'title', 'type', 'date', 'from', 'to', 'pattern', 'until', 'roomId', 'roomName', 'place', 'trainer', 'audience', 'capacity', 'description', 'days', 'every', 'skip', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt'],
  heads: ['المعرف', 'عنوان الورشة', 'نوع الورشة', 'التاريخ / البداية', 'من', 'إلى', 'التكرار', 'تتكرر حتى', 'معرف القاعة', 'القاعة', 'مكان آخر', 'المدرب / المسؤول', 'الفئة المستهدفة', 'عدد المقاعد', 'وصف الورشة', 'أيام التكرار', 'دورة التكرار', 'أيام ملغاة', 'أضافها', 'تاريخ الإضافة', 'آخر تعديل بواسطة', 'تاريخ آخر تعديل'],
  widths: [10, 240, 110, 120, 90, 90, 200, 110, 10, 160, 150, 170, 170, 95, 320, 110, 10, 200, 120, 135, 120, 135],
  text: ['id', 'date', 'from', 'to', 'until', 'roomId', 'days', 'every', 'skip']
};
SCHEMA.wsPeople = {
  keys: ['id', 'workshopId', 'workshopTitle', 'name', 'phone', 'studentId', 'createdBy', 'createdAt'],
  heads: ['المعرف', 'معرف الورشة', 'الورشة', 'الاسم', 'رقم الجوال', 'معرف الطالب', 'أضافه', 'تاريخ الإضافة'],
  widths: [10, 10, 240, 240, 130, 10, 120, 135],
  text: ['id', 'workshopId', 'name', 'phone', 'studentId']
};
SCHEMA.wsAtt = {
  keys: ['id', 'workshopId', 'workshopTitle', 'date', 'personId', 'name', 'status', 'by', 'at'],
  heads: ['المعرف', 'معرف الورشة', 'الورشة', 'التاريخ', 'معرف المشارك', 'الاسم', 'الحالة', 'بواسطة', 'وقت التسجيل'],
  widths: [10, 10, 240, 110, 10, 240, 90, 120, 135],
  text: ['id', 'workshopId', 'date', 'personId', 'name']
};
SCHEMA.meetings = {
  keys: ['id', 'title', 'date', 'from', 'to', 'roomId', 'roomName', 'place', 'attendees', 'attendeeNames', 'agenda', 'status', 'minutes', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt'],
  heads: ['المعرف', 'عنوان الاجتماع', 'التاريخ', 'من', 'إلى', 'معرف القاعة', 'القاعة', 'مكان آخر', 'حسابات الحضور', 'الحضور', 'جدول الأعمال', 'الحالة', 'المحضر', 'أنشأه', 'تاريخ الإنشاء', 'آخر تعديل بواسطة', 'تاريخ آخر تعديل'],
  widths: [10, 240, 110, 95, 95, 10, 150, 150, 150, 260, 300, 100, 380, 120, 135, 120, 135],
  text: ['id', 'date', 'from', 'to', 'roomId', 'attendees']
};
SCHEMA.tasks = {
  keys: ['id', 'title', 'details', 'assignee', 'assigneeName', 'due', 'priority', 'status', 'note', 'meetingId', 'meetingTitle', 'createdBy', 'createdByName', 'createdAt', 'doneAt', 'updatedAt'],
  heads: ['المعرف', 'المهمة', 'التفاصيل', 'حساب المسؤول', 'المسؤول', 'تاريخ الاستحقاق', 'الأولوية', 'الحالة', 'ملاحظة التنفيذ', 'معرف الاجتماع', 'من اجتماع', 'حساب المُسنِد', 'أسندها', 'تاريخ الإضافة', 'تاريخ الإنجاز', 'تاريخ آخر تعديل'],
  widths: [10, 280, 300, 120, 170, 125, 100, 110, 260, 10, 200, 120, 150, 135, 120, 135],
  text: ['id', 'assignee', 'due', 'meetingId', 'createdBy', 'doneAt']
};
HIDE_KEYS.every = 1; HIDE_KEYS.workshopId = 1; HIDE_KEYS.personId = 1; HIDE_KEYS.roomId = 1; HIDE_KEYS.meetingId = 1;
var DEFAULT_ROOMS = [[1, 'قاعة 1'], [2, 'قاعة البنات'], [3, 'قاعة السينما'], [4, 'قاعة 4'], [5, 'الهب الخارجي']];
var ROOM_ST = ['متاحة', 'متوقفة'];
var BOOK_KINDS = ['برنامج', 'نشاط', 'ورشة', 'صيانة', 'أخرى'];
var MEET_ST = ['قادم', 'انعقد', 'ملغى'];
var TASK_ST = ['جديدة', 'قيد التنفيذ', 'منجزة'];
var TASK_PR = ['عادية', 'مهمة', 'عاجلة'];
var WEEK_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
var SCHED_DEFAULTS = { from: '08:00', to: '20:00' };

function setupSchedule_(ss) {
  ['rooms', 'bookings', 'workshops', 'wsPeople', 'wsAtt', 'meetings', 'tasks'].forEach(function (k) { ensureSheet_(ss, k); });
  seedRooms_();
  try {
    [['rooms', 'status', ROOM_ST], ['meetings', 'status', MEET_ST], ['tasks', 'status', TASK_ST], ['tasks', 'priority', TASK_PR]].forEach(function (x) {
      var rule = SpreadsheetApp.newDataValidation().requireValueInList(x[2], true).build();
      ss.getSheetByName(SH[x[0]]).getRange(2, SCHEMA[x[0]].keys.indexOf(x[1]) + 1, 900, 1).setDataValidation(rule);
    });
  } catch (e) {}
}
/** The five rooms, once only: a room deleted later never comes back. */
function seedRooms_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('roomsSeeded')) return;
  if (!readAll_('rooms').length) appendMany_('rooms', DEFAULT_ROOMS.map(function (r) { return { id: uid_(), number: r[0], name: r[1], capacity: '', status: 'متاحة', notes: '', createdBy: 'النظام', createdAt: nowIso_() }; }));
  props.setProperty('roomsSeeded', '1');
}
function schedSettings_() {
  var o = {}; try { o = JSON.parse(PropertiesService.getScriptProperties().getProperty('schedSettings') || '{}'); } catch (e) {}
  return { from: o.from || SCHED_DEFAULTS.from, to: o.to || SCHED_DEFAULTS.to };
}

/* ---- dates and times ---- */
function hm_(v) { var m = String(v || '').match(/(\d{1,2}):(\d{2})/); if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return ''; return ('0' + m[1]).slice(-2) + ':' + m[2]; }
function day_(v) { return String(v || '').slice(0, 10); }
function isoAdd_(iso, n) { var a = iso.split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2] + n)).toISOString().slice(0, 10); }
function dow_(iso) { var a = iso.split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2])).getUTCDay(); }
function csv_(v) { return String(v === null || v === undefined ? '' : v).split(/[,،\s]+/).filter(String); }
function today_() { return tz_(new Date(), 'yyyy-MM-dd'); }
function normSlot_(o) {
  ['date', 'until'].forEach(function (k) { if (o[k] !== undefined) o[k] = day_(o[k]); });
  o.from = hm_(o.from); o.to = hm_(o.to);
  if (o.days !== undefined) o.days = csv_(o.days).join(',');
  if (o.skip !== undefined) o.skip = csv_(o.skip).join(',');
  return o;
}
function endOf_(b) { return b.days ? b.until || b.date : b.date; }
function occursOn_(b, iso) {
  if (!b.days) return b.date === iso;
  return iso >= b.date && iso <= endOf_(b) && csv_(b.days).indexOf(String(dow_(iso))) >= 0 && csv_(b.skip).indexOf(iso) < 0 && inCycle_(b, iso);
}
function bookings_() { return readAll_('bookings').map(normSlot_).filter(function (b) { return b.id && b.date && b.from && b.to; }); }
function meetings_() { return readAll_('meetings').map(normSlot_).filter(function (m) { return m.id && m.date; }); }
/** Everything that occupies a room or a person. */
function busySlots_() {
  var out = bookings_().map(function (b) { return { id: b.id, meet: false, title: b.title, roomId: b.roomId, roomName: b.roomName, people: b.trainer ? [b.trainer] : [], date: b.date, until: b.until, days: b.days, skip: b.skip, from: b.from, to: b.to }; });
  workshops_().forEach(function (w) { out.push({ id: w.id, meet: false, work: true, title: w.title, roomId: w.roomId, roomName: w.roomName, people: w.trainer ? [w.trainer] : [], date: w.date, until: w.until, days: w.days, every: w.every, skip: w.skip, from: w.from, to: w.to }); });
  meetings_().forEach(function (m) {
    if (m.status !== 'ملغى') out.push({ id: m.id, meet: true, title: m.title, roomId: m.roomId, roomName: m.roomName, people: String(m.attendeeNames || '').split('،').map(clean_).filter(String), date: m.date, days: '', from: m.from, to: m.to });
  });
  return out;
}
function sharedDay_(a, b) {
  var d = a.date > b.date ? a.date : b.date, ea = endOf_(a), eb = endOf_(b), end = ea < eb ? ea : eb;
  for (var i = 0; d <= end && i < 400; i++, d = isoAdd_(d, 1)) if (occursOn_(a, d) && occursOn_(b, d)) return d;
  return '';
}
function checkConflicts_(c, force) {
  var names = {}; c.people.forEach(function (n) { names[normName_(n)] = n; });
  var soft = null;
  busySlots_().forEach(function (b) {
    if (b.id === c.id || !(c.from < b.to && b.from < c.to)) return;
    var room = c.roomId && b.roomId === c.roomId, who = b.people.filter(function (n) { return names[normName_(n)]; })[0];
    if (!room && !who) return;
    var d = sharedDay_(c, b); if (!d) return;
    var when = ' يوم ' + WEEK_AR[dow_(d)] + ' ' + d.replace(/-/g, '/') + ' من ' + b.from + ' إلى ' + b.to + ' (' + (b.meet ? 'اجتماع' : b.title) + ')';
    if (room) throw err_('CONFLICT', 'القاعة «' + b.roomName + '» محجوزة' + when);
    if (!c.meet && !b.meet) throw err_('CONFLICT', 'لدى «' + who + '» موعد آخر' + (b.roomName ? ' في ' + b.roomName : '') + when);
    soft = soft || 'لدى «' + who + '» موعد آخر' + when;
  });
  if (soft && !force) throw err_('PEOPLE', soft);
}
function slotTimes_(p) {
  var o = { date: dateKey_(p.date), from: hm_(p.from), to: hm_(p.to) };
  if (!o.from || !o.to) throw err_('BAD', 'حدد وقت البداية والنهاية');
  if (o.from >= o.to) throw err_('BAD', 'وقت النهاية يجب أن يكون بعد وقت البداية');
  return o;
}
function roomFor_(id) {
  var r = readAll_('rooms').filter(function (x) { return x.id === id; })[0];
  if (!r) throw err_('NOT_FOUND', 'القاعة غير موجودة، ربما حُذفت');
  if (r.status === 'متوقفة') throw err_('BAD', 'القاعة «' + r.name + '» متوقفة حالياً ولا تقبل الحجز');
  return r;
}

/* ---- read ---- */
function staffNames_() { return readAll_('users').filter(function (u) { return u.active !== 'لا'; }).map(function (u) { return { username: String(u.username), name: u.name || u.username, title: u.title || '' }; }); }
function mine_(user, username) { return String(username).toLowerCase() === String(user.username).toLowerCase(); }
function seesMeeting_(user, m) { return has_(user, 'meetings') || mine_(user, m.createdBy) || csv_(m.attendees).some(function (u) { return mine_(user, u); }); }
function seesTask_(user, t) { return has_(user, 'tasks') || mine_(user, t.assignee) || mine_(user, t.createdBy) || (!!t.meetingId && has_(user, 'meetings')); }
function normTask_(t) { t.due = day_(t.due); t.doneAt = day_(t.doneAt); return t; }
function schedData_(user) {
  var T = today_(), from = isoAdd_(T, -62), all = meetings_();
  var out = {
    rooms: readAll_('rooms').filter(function (r) { return r.id && r.name; }).map(strip_), settings: schedSettings_(),
    bookings: bookings_().filter(function (b) { return endOf_(b) >= from; }).map(strip_),
    workshops: workshops_().filter(function (w) { return endOf_(w) >= isoAdd_(T, -180); }).map(strip_),
    meetings: all.filter(function (m) { return m.date >= isoAdd_(T, -180) && seesMeeting_(user, m); }).map(strip_),
    // rooms taken by meetings this user is not part of: time only, no subject
    busy: all.filter(function (m) { return m.roomId && m.status !== 'ملغى' && m.date >= from && !seesMeeting_(user, m); }).map(function (m) { return { id: m.id, roomId: m.roomId, date: m.date, from: m.from, to: m.to }; }),
    tasks: readAll_('tasks').map(normTask_).filter(function (t) { return t.id && seesTask_(user, t) && (t.status !== 'منجزة' || t.doneAt >= from); }).map(strip_)
  };
  if (has_(user, 'workshops')) {
    var ws = {}; out.workshops.forEach(function (w) { ws[w.id] = true; });
    out.wsPeople = readAll_('wsPeople').filter(function (x) { return ws[x.workshopId]; }).map(strip_);
    out.wsAtt = readAll_('wsAtt').filter(function (x) { return ws[x.workshopId]; }).map(normAtt_).map(strip_);
  }
  if (has_(user, 'bookings') || has_(user, 'workshops') || has_(user, 'meetings') || has_(user, 'tasks')) out.staff = staffNames_();
  return out;
}

/* ---- write ---- */
function scheduleAction_(user, a, p) {
  switch (a) {
    case 'saveRoom': needP_(user, 'rooms'); return saveRoom_(user, p.room || {});
    case 'deleteRoom': needP_(user, 'rooms'); return deleteRoom_(user, p.id, p.force);
    case 'saveSchedSettings': needP_(user, 'rooms'); return saveSchedSettings_(user, p.settings || {});
    case 'saveBooking': needP_(user, 'bookings'); return saveBooking_(user, p.booking || {}, p.force);
    case 'deleteBooking': needP_(user, 'bookings'); return deleteBooking_(user, p.id, p.date);
    case 'saveWorkshop': needP_(user, 'workshops'); return saveWorkshop_(user, p.workshop || {}, p.force);
    case 'deleteWorkshop': needP_(user, 'workshops'); return deleteWorkshop_(user, p.id, p.date);
    case 'addWorkshopPeople': needP_(user, 'workshops'); return addWorkshopPeople_(user, p);
    case 'removeWorkshopPerson': needP_(user, 'workshops'); return removeWorkshopPerson_(user, p.id);
    case 'saveWorkshopAttendance': needP_(user, 'workshops'); return saveWorkshopAttendance_(user, p);
    case 'saveMeeting': needP_(user, 'meetings'); return saveMeeting_(user, p.meeting || {}, p.force);
    case 'saveMinutes': needP_(user, 'meetings'); return saveMinutes_(user, p);
    case 'deleteMeeting': needP_(user, 'meetings'); return deleteMeeting_(user, p.id);
    case 'saveTask': return saveTask_(user, p.task || {});
    case 'setTaskStatus': return setTaskStatus_(user, p);
    case 'deleteTask': return deleteTask_(user, p.id);
  }
}
function byId_(key, id, what) {
  var cur = readAll_(key).filter(function (x) { return x.id === id; })[0];
  if (!cur) throw err_('NOT_FOUND', what + ' غير موجود، ربما حُذف');
  return cur;
}
function saveSchedSettings_(user, s) {
  var o = { from: hm_(s.from), to: hm_(s.to) };
  if (!o.from || !o.to || o.from >= o.to) throw err_('BAD', 'ساعات الدوام غير صحيحة');
  PropertiesService.getScriptProperties().setProperty('schedSettings', JSON.stringify(o));
  log_(user.username, 'ساعات دوام القاعات', o.from + ' - ' + o.to);
  return { settings: o };
}
function saveRoom_(user, r) {
  var name = clean_(r.name).slice(0, 60), all = readAll_('rooms');
  if (name.length < 2) throw err_('BAD', 'اسم القاعة إجباري');
  if (all.some(function (x) { return x.id !== r.id && normName_(x.name) === normName_(name); })) throw err_('DUP', 'توجد قاعة بنفس الاسم');
  var num = digits_(r.number), cap = digits_(r.capacity);
  var o = { name: name, number: num ? Number(num) : '', capacity: cap ? Number(cap) : '', status: ROOM_ST.indexOf(r.status) >= 0 ? r.status : 'متاحة', notes: String(r.notes || '').trim().slice(0, 500) };
  if (r.id) {
    var cur = byId_('rooms', r.id, 'سجل القاعة'), old = cur.name;
    for (var k in o) cur[k] = o[k];
    updateObj_('rooms', cur._row, cur);
    if (old !== name) ['bookings', 'workshops', 'meetings'].forEach(function (key) {
      var sh = sheet_(key), col = SCHEMA[key].keys.indexOf('roomName') + 1;
      readAll_(key).forEach(function (x) { if (x.roomId === cur.id) sh.getRange(x._row, col).setValue(name); });
    });
    log_(user.username, 'تعديل قاعة', name);
    return { room: strip_(cur) };
  }
  o.id = uid_(); o.createdBy = user.username; o.createdAt = nowIso_();
  appendObj_('rooms', o);
  log_(user.username, 'إضافة قاعة', name);
  return { room: o };
}
/** Upcoming bookings go with the room; past ones stay in the sheet as history. Meetings and workshops stay, without a room. */
function deleteRoom_(user, id, force) {
  var room = byId_('rooms', id, 'سجل القاعة'), T = today_();
  var books = bookings_().filter(function (b) { return b.roomId === id && endOf_(b) >= T; });
  var meets = meetings_().filter(function (m) { return m.roomId === id && m.date >= T && m.status !== 'ملغى'; });
  var works = workshops_().filter(function (w) { return w.roomId === id && endOf_(w) >= T; });
  if ((books.length || meets.length || works.length) && !force) throw err_('IN_USE', 'للقاعة مواعيد قادمة: ' + books.length + ' حجز و' + meets.length + ' اجتماع و' + works.length + ' ورشة');
  works.forEach(function (w) { w.roomId = ''; w.roomName = ''; updateObj_('workshops', w._row, w); });
  meets.forEach(function (m) { m.roomId = ''; m.roomName = ''; updateObj_('meetings', m._row, m); });
  dropFrom_(books, T);
  deleteRows_('rooms', [room._row]);
  log_(user.username, 'حذف قاعة', room.name + ' (حجوزات: ' + books.length + '، اجتماعات: ' + meets.length + '، ورشات: ' + works.length + ')');
  return { deleted: true, id: id };
}
/** Ends weekly bookings that already started yesterday; removes the others. */
function dropFrom_(books, T) {
  var gone = [];
  books.forEach(function (b) { if (b.date < T) { b.until = isoAdd_(T, -1); updateObj_('bookings', b._row, b); } else gone.push(b._row); });
  deleteRows_('bookings', gone);
}
function saveBooking_(user, p, force) {
  var o = slotTimes_(p), cur = p.id ? normSlot_(byId_('bookings', p.id, 'الحجز')) : null, room = roomFor_(p.roomId);
  o.roomId = room.id; o.roomName = room.name;
  o.title = clean_(p.title).slice(0, 120); if (o.title.length < 2) throw err_('BAD', 'اكتب عنوان الحجز أو اختر البرنامج');
  o.kind = BOOK_KINDS.indexOf(p.kind) >= 0 ? p.kind : 'أخرى';
  o.trainer = clean_(p.trainer).slice(0, 80); o.programId = clean_(p.programId); o.group = clean_(p.group).slice(0, 80); o.notes = String(p.notes || '').trim().slice(0, 1000);
  o.days = csv_(p.days).filter(function (d, i, a) { return /^[0-6]$/.test(d) && a.indexOf(d) === i; }).sort().join(',');
  o.until = ''; o.skip = '';
  if (o.days) {
    o.until = dateKey_(p.until);
    if (o.until < o.date) throw err_('BAD', 'تاريخ نهاية التكرار قبل تاريخ البداية');
    if (o.until > isoAdd_(o.date, 366)) throw err_('BAD', 'أقصى مدة للتكرار سنة واحدة');
    if (cur) o.skip = cur.skip || '';
    var any = false; for (var d = o.date, i = 0; d <= o.until && !any && i < 400; i++, d = isoAdd_(d, 1)) any = occursOn_(o, d);
    if (!any) throw err_('BAD', 'لا يوجد أي موعد في الأيام المختارة خلال هذه المدة');
  }
  checkConflicts_({ id: p.id || '', meet: false, roomId: o.roomId, people: o.trainer ? [o.trainer] : [], date: o.date, until: o.until, days: o.days, skip: o.skip, from: o.from, to: o.to }, force);
  if (cur) {
    for (var k in o) cur[k] = o[k];
    cur.updatedBy = user.username; cur.updatedAt = nowIso_();
    updateObj_('bookings', cur._row, cur);
    log_(user.username, 'تعديل حجز قاعة', o.roomName + ': ' + o.title + ' ' + o.date + ' ' + o.from);
    return { booking: strip_(cur) };
  }
  o.id = uid_(); o.createdBy = user.username; o.createdAt = nowIso_();
  appendObj_('bookings', o);
  log_(user.username, 'حجز قاعة', o.roomName + ': ' + o.title + ' ' + o.date + ' ' + o.from);
  return { booking: o };
}
/** date = cancel that day only (weekly booking); without it the whole booking goes. */
function deleteBooking_(user, id, date) {
  var cur = readAll_('bookings').filter(function (x) { return x.id === id; })[0];
  if (!cur) return { deleted: true, id: id };
  normSlot_(cur);
  if (date && cur.days) {
    date = dateKey_(date);
    var skip = csv_(cur.skip); if (skip.indexOf(date) < 0) skip.push(date);
    cur.skip = skip.join(','); cur.updatedBy = user.username; cur.updatedAt = nowIso_();
    updateObj_('bookings', cur._row, cur);
    log_(user.username, 'إلغاء موعد واحد', cur.roomName + ': ' + cur.title + ' ' + date);
    return { booking: strip_(cur) };
  }
  if (cur.days && cur.date < today_() && endOf_(cur) >= today_()) { // keep the sessions that already took place
    dropFrom_([cur], today_());
    log_(user.username, 'إنهاء حجز متكرر', cur.roomName + ': ' + cur.title);
    return { booking: strip_(cur) };
  }
  deleteRows_('bookings', [cur._row]);
  log_(user.username, 'حذف حجز', cur.roomName + ': ' + cur.title + ' ' + cur.date);
  return { deleted: true, id: id };
}

/* ---- meetings ---- */
function saveMeeting_(user, p, force) {
  var o = slotTimes_(p), cur = p.id ? normSlot_(byId_('meetings', p.id, 'الاجتماع')) : null;
  o.title = clean_(p.title).slice(0, 120); if (o.title.length < 2) throw err_('BAD', 'اكتب عنوان الاجتماع');
  o.status = MEET_ST.indexOf(p.status) >= 0 ? p.status : cur ? cur.status : 'قادم';
  o.roomId = ''; o.roomName = '';
  if (p.roomId) { var room = o.status === 'ملغى' && cur && cur.roomId === p.roomId ? { id: cur.roomId, name: cur.roomName } : roomFor_(p.roomId); o.roomId = room.id; o.roomName = room.name; }
  o.place = o.roomId ? '' : clean_(p.place).slice(0, 120);
  o.agenda = String(p.agenda || '').trim().slice(0, 4000);
  var want = (Array.isArray(p.attendees) ? p.attendees : csv_(p.attendees)).map(String), staff = staffNames_();
  var old = {}; if (cur) { var ou = csv_(cur.attendees), on = String(cur.attendeeNames || '').split('،').map(clean_); ou.forEach(function (u, i) { old[u] = on[i] || u; }); }
  var users = [], names = [];
  want.forEach(function (u) {
    var s = staff.filter(function (x) { return x.username === u; })[0], n = s ? s.name : old[u]; // someone who left stays in old records
    if (n && users.indexOf(u) < 0) { users.push(u); names.push(clean_(n).replace(/،/g, ' ')); }
  });
  if (!users.length) throw err_('BAD', 'اختر شخصاً واحداً على الأقل للحضور');
  o.attendees = users.join(','); o.attendeeNames = names.join('، ');
  if (o.status !== 'ملغى') checkConflicts_({ id: p.id || '', meet: true, roomId: o.roomId, people: names, date: o.date, days: '', from: o.from, to: o.to }, force);
  if (cur) {
    for (var k in o) cur[k] = o[k];
    cur.updatedBy = user.username; cur.updatedAt = nowIso_();
    updateObj_('meetings', cur._row, cur);
    log_(user.username, 'تعديل اجتماع', o.title + ' ' + o.date);
    return { meeting: strip_(cur) };
  }
  o.id = uid_(); o.minutes = ''; o.createdBy = user.username; o.createdAt = nowIso_();
  appendObj_('meetings', o);
  log_(user.username, 'إضافة اجتماع', o.title + ' ' + o.date);
  return { meeting: o };
}
/** Minutes + decisions: every decision becomes a task with an owner and a date. All are checked before anything is written. */
function saveMinutes_(user, p) {
  var cur = normSlot_(byId_('meetings', p.id, 'الاجتماع'));
  if (cur.status === 'ملغى') throw err_('BAD', 'الاجتماع ملغى');
  var staff = staffNames_(), list = (p.decisions || []).slice(0, 50).map(function (d) { return newTask_(user, d, staff, cur); });
  cur.minutes = String(p.minutes || '').trim().slice(0, 20000); cur.status = 'انعقد';
  cur.updatedBy = user.username; cur.updatedAt = nowIso_();
  updateObj_('meetings', cur._row, cur);
  appendMany_('tasks', list);
  log_(user.username, 'محضر اجتماع', cur.title + ' (مهام: ' + list.length + ')');
  return { meeting: strip_(cur), tasks: list };
}
function deleteMeeting_(user, id) {
  var cur = readAll_('meetings').filter(function (x) { return x.id === id; })[0];
  if (!cur) return { deleted: true, id: id };
  deleteRows_('meetings', [cur._row]);
  log_(user.username, 'حذف اجتماع', cur.title + ' ' + day_(cur.date));
  return { deleted: true, id: id };
}

/* ---- tasks ---- */
function taskFields_(t, staff, keep) {
  var o = { title: clean_(t.title).slice(0, 200), details: String(t.details || '').trim().slice(0, 3000), priority: TASK_PR.indexOf(t.priority) >= 0 ? t.priority : 'عادية' };
  if (o.title.length < 2) throw err_('BAD', 'اكتب المهمة');
  var s = staff.filter(function (x) { return x.username === String(t.assignee || ''); })[0];
  if (!s && !(keep && keep.assignee === t.assignee)) throw err_('BAD', 'اختر المسؤول عن المهمة: ' + o.title);
  o.assignee = s ? s.username : keep.assignee; o.assigneeName = s ? s.name : keep.assigneeName;
  if (!t.due) throw err_('BAD', 'حدد تاريخ الاستحقاق: ' + o.title);
  o.due = dateKey_(t.due);
  return o;
}
function newTask_(user, t, staff, meeting) {
  var o = taskFields_(t, staff);
  o.id = uid_(); o.status = 'جديدة'; o.note = ''; o.doneAt = '';
  o.meetingId = meeting ? meeting.id : ''; o.meetingTitle = meeting ? meeting.title : '';
  o.createdBy = user.username; o.createdByName = user.name || user.username; o.createdAt = nowIso_();
  return o;
}
function saveTask_(user, t) {
  var staff = staffNames_(), all = has_(user, 'tasks');
  if (!all && !mine_(user, t.assignee)) throw err_('FORBIDDEN', 'يمكنك إضافة مهام لنفسك فقط');
  if (!t.id) {
    var o = newTask_(user, t, staff, null);
    appendObj_('tasks', o);
    log_(user.username, 'إضافة مهمة', o.assigneeName + ': ' + o.title);
    return { task: o };
  }
  var cur = normTask_(byId_('tasks', t.id, 'سجل المهمة'));
  if (!all && !mine_(user, cur.createdBy)) throw err_('FORBIDDEN', 'يعدّل المهمة من أسندها فقط');
  var f = taskFields_(t, staff, cur); for (var k in f) cur[k] = f[k];
  cur.updatedAt = nowIso_();
  updateObj_('tasks', cur._row, cur);
  log_(user.username, 'تعديل مهمة', cur.assigneeName + ': ' + cur.title);
  return { task: strip_(cur) };
}
function setTaskStatus_(user, p) {
  var cur = normTask_(byId_('tasks', p.id, 'سجل المهمة'));
  if (!has_(user, 'tasks') && !mine_(user, cur.assignee) && !mine_(user, cur.createdBy)) throw err_('FORBIDDEN', 'هذه المهمة ليست مسندة إليك');
  if (TASK_ST.indexOf(p.status) < 0) throw err_('BAD', 'حالة غير معروفة');
  if (p.note !== undefined) cur.note = String(p.note || '').trim().slice(0, 1000);
  if (p.status !== cur.status) cur.doneAt = p.status === 'منجزة' ? today_() : '';
  cur.status = p.status; cur.updatedAt = nowIso_();
  updateObj_('tasks', cur._row, cur);
  log_(user.username, 'حالة مهمة', cur.title + ': ' + cur.status);
  return { task: strip_(cur) };
}
function deleteTask_(user, id) {
  var cur = readAll_('tasks').filter(function (x) { return x.id === id; })[0];
  if (!cur) return { deleted: true, id: id };
  if (!has_(user, 'tasks') && !mine_(user, cur.createdBy)) throw err_('FORBIDDEN', 'يحذف المهمة من أسندها فقط');
  deleteRows_('tasks', [cur._row]);
  log_(user.username, 'حذف مهمة', cur.assigneeName + ': ' + cur.title);
  return { deleted: true, id: id };
}

/* ---- workshops (v4.7): the section beside the programs ----
 * One date, or recurring: days + until as in a booking, and «every»: '' = weekly, '2' = every second week,
 * 'm' = monthly on the same weekday of the month as the first date (a fifth one means the last).
 * A workshop with a room occupies it exactly like a booking. */
function workshops_() { return readAll_('workshops').map(function (w) { w.every = String(w.every || ''); return normSlot_(w); }).filter(function (w) { return w.id && w.date && w.from && w.to; }); }
/** Week number, weeks start on Saturday. */
function weekNo_(iso) { var a = iso.split('-').map(Number); return Math.floor((Date.UTC(a[0], a[1] - 1, a[2]) / 86400000 - 2) / 7); }
function monthNth_(iso) { return Math.ceil(Number(iso.slice(8)) / 7); }
function inCycle_(b, iso) {
  if (b.every === '2') return (weekNo_(iso) - weekNo_(b.date)) % 2 === 0;
  if (b.every === 'm') return monthNth_(b.date) < 5 ? monthNth_(iso) === monthNth_(b.date) : isoAdd_(iso, 7).slice(0, 7) !== iso.slice(0, 7);
  return true;
}
function patternTxt_(o) {
  if (!o.days) return '';
  var names = csv_(o.days).map(function (d) { return WEEK_AR[d]; }).join(' و');
  if (o.every === 'm') return ['أول', 'ثاني', 'ثالث', 'رابع', 'آخر'][monthNth_(o.date) - 1] + ' ' + names.replace(/^ال/, '') + ' من كل شهر';
  return names + (o.every === '2' ? ' كل أسبوعين' : ' كل أسبوع');
}
function saveWorkshop_(user, p, force) {
  var o = slotTimes_(p), cur = p.id ? normSlot_(byId_('workshops', p.id, 'سجل الورشة')) : null;
  o.title = clean_(p.title).slice(0, 120); if (o.title.length < 2) throw err_('BAD', 'اكتب عنوان الورشة');
  o.roomId = ''; o.roomName = '';
  if (p.roomId) { var room = roomFor_(p.roomId); o.roomId = room.id; o.roomName = room.name; }
  o.place = o.roomId ? '' : clean_(p.place).slice(0, 120);
  o.trainer = clean_(p.trainer).slice(0, 80); o.audience = clean_(p.audience).slice(0, 120);
  var cap = digits_(p.capacity); o.capacity = cap ? Number(cap) : '';
  o.description = String(p.description || '').trim().slice(0, 3000);
  o.days = csv_(p.days).filter(function (d, i, a) { return /^[0-6]$/.test(d) && a.indexOf(d) === i; }).sort().join(',');
  o.every = o.days && (p.every === '2' || p.every === 'm') ? p.every : '';
  if (o.every === 'm') o.days = String(dow_(o.date));
  o.until = ''; o.skip = '';
  if (o.days) {
    if (!p.until) throw err_('BAD', 'حدد تاريخ نهاية التكرار');
    o.until = dateKey_(p.until);
    if (o.until < o.date) throw err_('BAD', 'تاريخ نهاية التكرار قبل تاريخ البداية');
    if (o.until > isoAdd_(o.date, 366)) throw err_('BAD', 'أقصى مدة للتكرار سنة واحدة');
    if (cur) o.skip = cur.skip || '';
    var any = false; for (var d = o.date, i = 0; d <= o.until && !any && i < 400; i++, d = isoAdd_(d, 1)) any = occursOn_(o, d);
    if (!any) throw err_('BAD', 'لا يوجد أي موعد في الأيام المختارة خلال هذه المدة');
  }
  o.type = o.days ? 'دورية' : 'لمرة واحدة'; o.pattern = patternTxt_(o);
  checkConflicts_({ id: p.id || '', meet: false, roomId: o.roomId, people: o.trainer ? [o.trainer] : [], date: o.date, until: o.until, days: o.days, every: o.every, skip: o.skip, from: o.from, to: o.to }, force);
  if (cur) {
    for (var k in o) cur[k] = o[k];
    cur.updatedBy = user.username; cur.updatedAt = nowIso_();
    updateObj_('workshops', cur._row, cur);
    log_(user.username, 'تعديل ورشة', o.title + ' ' + o.date + ' ' + o.from);
    return { workshop: strip_(cur) };
  }
  o.id = uid_(); o.createdBy = user.username; o.createdAt = nowIso_();
  appendObj_('workshops', o);
  log_(user.username, 'إضافة ورشة', o.title + ' ' + o.date + ' ' + o.from);
  return { workshop: o };
}
/** date = cancel that day only. Without it a running workshop ends yesterday, so its past dates stay; any other one is deleted. */
function deleteWorkshop_(user, id, date) {
  var cur = readAll_('workshops').filter(function (x) { return x.id === id; })[0], T = today_();
  if (!cur) return { deleted: true, id: id };
  normSlot_(cur);
  if (date && cur.days) {
    date = dateKey_(date);
    var skip = csv_(cur.skip); if (skip.indexOf(date) < 0) skip.push(date);
    cur.skip = skip.join(',');
  } else if (cur.days && cur.date < T && endOf_(cur) >= T) cur.until = isoAdd_(T, -1);
  else {
    dropWorkshopPeople_(id);
    deleteRows_('workshops', [cur._row]);
    log_(user.username, 'حذف ورشة', cur.title + ' ' + cur.date);
    return { deleted: true, id: id };
  }
  cur.updatedBy = user.username; cur.updatedAt = nowIso_();
  updateObj_('workshops', cur._row, cur);
  log_(user.username, date ? 'إلغاء موعد ورشة' : 'إيقاف ورشة دورية', cur.title + (date ? ' ' + date : ''));
  return { workshop: strip_(cur) };
}
/* ---- workshop participants and attendance: seen and written with the «workshops» permission ---- */
var WS_ATT = ['حاضر', 'غائب'];
function normAtt_(a) { a.date = day_(a.date); return a; }
function sameMember_(x, o) {
  if (x.studentId && o.studentId) return x.studentId === o.studentId;
  return normName_(x.name) === normName_(o.name) && !(x.phone && o.phone && digits_(x.phone) !== digits_(o.phone));
}
/** p.people: [{name, phone, studentId}] are added; one who is already in the list is not repeated, only completed. With an id: corrects that person.
 * p.present: a date of the workshop on which all of them attended (names copied from a paper sheet). */
function addWorkshopPeople_(user, p) {
  var w = normSlot_(byId_('workshops', p.workshopId, 'سجل الورشة')), date = p.present ? sessionDate_(w, p.present) : '';
  var all = readAll_('wsPeople').filter(function (x) { return x.workshopId === w.id; }), fresh = [], out = [], added = 0, now = nowIso_();
  if (!Array.isArray(p.people) || !p.people.length) throw err_('BAD', 'لا توجد أسماء للإضافة');
  if (p.people.length > 500) throw err_('BAD', 'أضف 500 اسم على الأكثر في المرة الواحدة');
  var list = p.people.map(function (o) {
    var c = { id: clean_(o.id), studentId: clean_(o.studentId), name: clean_(o.name).slice(0, 120), phone: digits_(o.phone).slice(0, 15) };
    if (c.name.length < 2) throw err_('BAD', 'يوجد اسم فارغ في القائمة');
    return c;
  });
  list.forEach(function (o) {
    var cur = o.id ? all.filter(function (x) { return x.id === o.id; })[0] : all.filter(function (x) { return sameMember_(x, o); })[0];
    if (o.id && !cur) throw err_('NOT_FOUND', 'المشارك غير موجود، ربما حُذف');
    if (cur) {
      var name = o.id ? o.name : cur.name, phone = o.id ? o.phone : cur.phone || o.phone, sid = cur.studentId || o.studentId;
      if (cur._row && (cur.name !== name || digits_(cur.phone) !== phone || cur.studentId !== sid)) { cur.name = name; cur.phone = phone; cur.studentId = sid; updateObj_('wsPeople', cur._row, cur); }
      if (out.indexOf(cur) < 0) out.push(cur);
      return;
    }
    cur = { id: uid_(), workshopId: w.id, workshopTitle: w.title, studentId: o.studentId, name: o.name, phone: o.phone, createdBy: user.username, createdAt: now };
    all.push(cur); fresh.push(cur); out.push(cur); added++;
  });
  appendMany_('wsPeople', fresh);
  if (added) log_(user.username, 'إضافة مشاركين لورشة', w.title + ': ' + added);
  var att = date ? markWorkshop_(user, w, date, out, function () { return 'حاضر'; }) : [];
  return { people: out.map(strip_), added: added, wsAtt: att };
}
function removeWorkshopPerson_(user, id) {
  var cur = readAll_('wsPeople').filter(function (x) { return x.id === id; })[0];
  if (!cur) return { removedPerson: id };
  deleteRows_('wsAtt', readAll_('wsAtt').filter(function (a) { return a.personId === id; }).map(function (a) { return a._row; }));
  deleteRows_('wsPeople', [cur._row]);
  log_(user.username, 'حذف مشارك من ورشة', cur.workshopTitle + ': ' + cur.name);
  return { removedPerson: id };
}
/** A date the workshop took place on, up to today. */
function sessionDate_(w, v) {
  var date = dateKey_(v);
  if (date > today_()) throw err_('BAD', 'لا يُسجّل الحضور قبل موعد الورشة');
  if (!occursOn_(w, date)) throw err_('BAD', 'لا يوجد موعد لهذه الورشة في ' + date);
  return date;
}
function markWorkshop_(user, w, date, people, statusOf) {
  var old = {}, fresh = [], out = [], now = nowIso_();
  readAll_('wsAtt').map(normAtt_).forEach(function (a) { if (a.workshopId === w.id && a.date === date) old[a.personId] = a; });
  people.forEach(function (x) {
    var st = statusOf(x), cur = old[x.id]; if (WS_ATT.indexOf(st) < 0) return;
    if (cur) { if (cur.status !== st) { cur.status = st; cur.by = user.username; cur.at = now; updateObj_('wsAtt', cur._row, cur); } out.push(strip_(cur)); return; }
    cur = { id: uid_(), workshopId: w.id, workshopTitle: w.title, date: date, personId: x.id, name: x.name, status: st, by: user.username, at: now };
    fresh.push(cur); out.push(cur);
  });
  appendMany_('wsAtt', fresh);
  log_(user.username, 'حضور ورشة', w.title + ' ' + date + ' - حاضر: ' + out.filter(function (a) { return a.status === 'حاضر'; }).length + '، غائب: ' + out.filter(function (a) { return a.status === 'غائب'; }).length);
  return out;
}
/** p.records: [{personId, status}] for one date */
function saveWorkshopAttendance_(user, p) {
  var w = normSlot_(byId_('workshops', p.workshopId, 'سجل الورشة')), date = sessionDate_(w, p.date), st = {};
  (p.records || []).forEach(function (r) { st[r.personId] = r.status; });
  var people = readAll_('wsPeople').filter(function (x) { return x.workshopId === w.id && st[x.id]; });
  if (!people.length) throw err_('BAD', 'حدد حضور مشارك واحد على الأقل');
  return { wsAtt: markWorkshop_(user, w, date, people, function (x) { return st[x.id]; }) };
}
function dropWorkshopPeople_(id) {
  ['wsAtt', 'wsPeople'].forEach(function (k) { deleteRows_(k, readAll_(k).filter(function (x) { return x.workshopId === id; }).map(function (x) { return x._row; })); });
}
/** Generated sheet: every active course with its days, hours and room. A course without a booking shows the text of its schedule. */
function writeCoursePlan_(ss, programs) {
  var T = today_(), all = bookings_().filter(function (b) { return b.programId && endOf_(b) >= T; }), rows = [];
  programs.filter(function (p) { return (p.status || 'نشط') === 'نشط'; }).forEach(function (p) {
    var mine = all.filter(function (b) { return b.programId === p.id; });
    mine.forEach(function (b) {
      var days = b.days ? csv_(b.days).map(function (d) { return WEEK_AR[d]; }).join('، ') : WEEK_AR[dow_(b.date)] + ' ' + b.date;
      rows.push([rows.length + 1, p.name, b.group || 'الكل', days, b.from, b.to, b.roomName, b.trainer || p.trainer || '', b.date, b.until || b.date]);
    });
    if (!mine.length) rows.push([rows.length + 1, p.name, 'الكل', p.schedule || 'غير محدد', '', '', 'لم تُحدد قاعة', p.trainer || '', '', '']);
  });
  var name = viewName_(SH.coursePlan);
  writeView_(ss, name, 'أيام الدورات وساعاتها وقاعاتها', ['م', 'الدورة', 'المجموعة', 'الأيام', 'من', 'إلى', 'القاعة', 'المدرب / المسؤول', 'تبدأ', 'تنتهي'], [45, 240, 130, 230, 90, 90, 160, 170, 110, 110], rows, 2);
  return name;
}

/** Generated sheet: what happens in every room during the next 14 days (as of the last change). */
function writeRoomPlan_(ss) {
  var T = today_(), slots = busySlots_().filter(function (b) { return b.roomId; }), rows = [];
  for (var i = 0; i < 14; i++) {
    var d = isoAdd_(T, i);
    slots.filter(function (b) { return occursOn_(b, d); }).sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : 0; })
      .forEach(function (b) { rows.push([rows.length + 1, WEEK_AR[dow_(d)], d, b.roomName, b.from, b.to, b.title, b.meet ? 'اجتماع' : b.work ? 'ورشة' : 'حجز', b.people.join('، ')]); });
  }
  var name = viewName_(SH.plan);
  writeView_(ss, name, 'جدول القاعات للأيام الـ 14 القادمة ابتداءً من ' + T.replace(/-/g, '/'), ['م', 'اليوم', 'التاريخ', 'القاعة', 'من', 'إلى', 'العنوان', 'النوع', 'المدرب / الحضور'], [45, 95, 110, 160, 90, 90, 260, 90, 260], rows, 4);
  return name;
}


/* ===================== أرشيف ملفات المؤسسة =====================
 * الملفات نفسها في مجلد خاص على Google Drive (حساب المؤسسة)، وورقة «أرشيف الملفات» فهرس لها.
 * الموظفون يفتحون الملفات عبر هذا الخادم فقط، فلا حاجة لمشاركة المجلد مع أحد.
 * الملف العام: archive_view عرض وتنزيل، archive_add رفع وتعديل.
 * الملف الخاص (secret): المدير ومن أضافه، ومن يختارهم بالاسم (sharedWith) للعرض والتنزيل فقط، حتى دون صلاحية الأرشيف.
 * admin: صندوق الوارد والحذف */
SH.archive = 'أرشيف الملفات';
SCHEMA.archive = {
  keys: ['id', 'title', 'category', 'docDate', 'notes', 'secret', 'fileName', 'mime', 'size', 'url', 'fileId', 'createdBy', 'createdByName', 'createdAt', 'updatedBy', 'updatedAt', 'sharedWith'],
  heads: ['المعرف', 'عنوان الملف', 'التصنيف', 'تاريخ الوثيقة', 'ملاحظات وكلمات للبحث', 'خاص', 'اسم الملف', 'نوع الملف', 'الحجم (بايت)', 'رابط الملف', 'معرف الملف', 'حساب من أضافه', 'أضافه', 'تاريخ الإضافة', 'آخر تعديل بواسطة', 'تاريخ آخر تعديل', 'مشترك مع (حسابات)'],
  widths: [10, 280, 150, 120, 320, 95, 240, 150, 110, 260, 10, 120, 150, 135, 120, 135, 220],
  text: ['id', 'title', 'category', 'docDate', 'notes', 'fileName', 'mime', 'url', 'fileId', 'createdBy', 'sharedWith']
};
HIDE_KEYS.fileId = 1;
var ARCH_CATS = ['قانونية وتراخيص', 'عقود واتفاقيات', 'مالية', 'مراسلات', 'مشاريع ومنح', 'موظفون', 'طلاب', 'كشوفات Excel', 'أخرى'];
var ARCH_MAX = 10 * 1024 * 1024; // one request to the web app; larger files go through the inbox folder
var ARCH_INBOX = '📥 صندوق الوارد', ARCH_SECRET = '🔒 خاص';

function setupArchive_(ss) {
  ensureSheet_(ss, 'archive');
  try { archSub_(ARCH_INBOX); } catch (e) { console.warn('archive folder: ' + e.message); }
}
function archRoot_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('archiveFolder');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var folder = DriveApp.createFolder('أرشيف الملفات - ' + ORG_NAME);
  props.setProperty('archiveFolder', folder.getId());
  return folder;
}
function archSub_(name) {
  var root = archRoot_(), it = root.getFoldersByName(name);
  while (it.hasNext()) { var f = it.next(); if (!f.isTrashed()) return f; }
  return root.createFolder(name);
}
/** Private files have a folder of their own, so sharing a category folder in Drive never exposes them. */
function archFolderFor_(o) { return archSub_(o.secret === 'نعم' ? ARCH_SECRET : o.category); }
function archPerm_(user) { return has_(user, 'archive_view') || has_(user, 'archive_add'); }
function ownsArchive_(user, x) { return has_(user, 'admin') || mine_(user, x.createdBy); }
function seesArchive_(user, x) {
  if (x.secret !== 'نعم') return archPerm_(user);
  return ownsArchive_(user, x) || csv_(x.sharedWith).some(function (u) { return mine_(user, u); });
}
/** The archive opens with a permission, or when a private file is shared with the user. */
function archOpen_(user) { return archPerm_(user) || readAll_('archive').some(function (x) { return x.id && seesArchive_(user, x); }); }
/** Accounts a private file is shared with: active employees only, without the one who added it. */
function archShare_(list, owner) {
  var want = (Array.isArray(list) ? list : csv_(list)).map(function (u) { return String(u).toLowerCase(); });
  return staffNames_().map(function (s) { return String(s.username).toLowerCase(); })
    .filter(function (u) { return want.indexOf(u) >= 0 && u !== String(owner).toLowerCase(); }).join(',');
}
/** A deleted account loses its shares, so a new account with the same name does not get them. */
function archForget_(username) {
  readAll_('archive').forEach(function (x) {
    var left = csv_(x.sharedWith).filter(function (u) { return u.toLowerCase() !== username; });
    if (left.length !== csv_(x.sharedWith).length) { x.sharedWith = left.join(','); updateObj_('archive', x._row, x); }
  });
}
function archOut_(user, x) {
  var o = strip_(x); o.docDate = day_(o.docDate); o.size = Number(o.size) || 0;
  o.canEdit = has_(user, 'archive_add') && (o.secret !== 'نعم' || ownsArchive_(user, x));
  if (!ownsArchive_(user, x)) delete o.sharedWith;
  delete o.fileId; if (!has_(user, 'admin')) delete o.url; // the Drive link opens for the owner of the folder only
  return o;
}
function archFind_(user, id) {
  var x = readAll_('archive').filter(function (r) { return String(r.id) === String(id); })[0];
  if (!x || !seesArchive_(user, x)) throw err_('NOT_FOUND', 'الملف غير موجود في الأرشيف');
  return x;
}
function archMeta_(m) {
  m = m || {};
  var o = { title: clean_(m.title).slice(0, 150), category: clean_(m.category).slice(0, 60), docDate: day_(m.docDate), notes: String(m.notes || '').trim().slice(0, 1000), secret: m.secret === 'نعم' || m.secret === true ? 'نعم' : 'لا' };
  if (!o.title) throw err_('BAD', 'اكتب عنوان الملف');
  if (!o.category) throw err_('BAD', 'اختر تصنيف الملف');
  if (o.category === ARCH_INBOX || o.category === ARCH_SECRET) throw err_('BAD', 'اختر اسماً آخر للتصنيف');
  if (o.docDate && !/^\d{4}-\d{2}-\d{2}$/.test(o.docDate)) throw err_('BAD', 'تاريخ الوثيقة غير صحيح');
  return o;
}
function archName_(name) { return String(name || '').replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(-150) || 'ملف'; }
function archRecord_(user, id, meta, file, share) {
  meta.id = id; meta.fileName = file.getName(); meta.mime = file.getMimeType(); meta.size = file.getSize(); meta.url = file.getUrl(); meta.fileId = file.getId();
  meta.sharedWith = meta.secret === 'نعم' ? archShare_(share, user.username) : '';
  meta.createdBy = user.username; meta.createdByName = user.name || user.username; meta.createdAt = nowIso_(); meta.updatedBy = ''; meta.updatedAt = '';
  appendObj_('archive', meta);
  return meta;
}

function archiveAction_(user, a, p) {
  if (a === 'uploadArchive') { needP_(user, 'archive_add'); return uploadArchive_(user, p); } // the slow Drive write runs outside the lock
  if (a === 'updateArchive') { needP_(user, 'archive_add'); return withLock_(function () { return updateArchive_(user, p); }, true); }
  if (a === 'fileInbox') { needP_(user, 'admin'); return withLock_(function () { return fileInbox_(user, p); }, true); }
  if (a === 'deleteArchive') { needP_(user, 'admin'); return withLock_(function () { return deleteArchive_(user, p.id); }, true); }
  if (!archOpen_(user)) needP_(user, 'archive_view');
  if (a === 'listArchive') return listArchive_(user);
  if (a === 'searchArchive') return searchArchive_(user, p.q);
  if (a === 'archiveDoc') return archiveDoc_(user, p.id);
}
function listArchive_(user) {
  var out = { items: readAll_('archive').filter(function (x) { return x.id && seesArchive_(user, x); }).map(function (x) { return archOut_(user, x); }), cats: ARCH_CATS, maxBytes: ARCH_MAX };
  if (has_(user, 'archive_add')) out.staff = staffNames_(); // to choose who a private file is shared with
  if (has_(user, 'admin')) {
    try {
      var box = archSub_(ARCH_INBOX), it = box.getFiles(); out.inbox = [];
      while (it.hasNext() && out.inbox.length < 100) { var f = it.next(); if (!f.isTrashed()) out.inbox.push({ fileId: f.getId(), name: f.getName(), mime: f.getMimeType(), size: f.getSize(), at: f.getDateCreated().toISOString() }); }
      out.folderUrl = archRoot_().getUrl(); out.inboxUrl = box.getUrl();
      out.used = DriveApp.getStorageUsed(); out.limit = DriveApp.getStorageLimit();
    } catch (e) { out.driveError = String(e.message || e); }
  }
  return out;
}
/** Words inside the files: Google Drive indexes documents and reads the text of scanned pages by itself. */
function searchArchive_(user, q) {
  q = clean_(q).slice(0, 100);
  if (q.length < 2) return { ids: [] };
  var root = archRoot_(), parents = [root.getId()], it = root.getFolders();
  while (it.hasNext()) parents.push(it.next().getId());
  var text = q.replace(/\\/g, '\\\\').replace(/'/g, "\\'"), found = {}, n = 0;
  for (var i = 0; i < parents.length; i += 20) {
    var files = DriveApp.searchFiles("fullText contains '" + text + "' and trashed = false and (" + parents.slice(i, i + 20).map(function (id) { return "'" + id + "' in parents"; }).join(' or ') + ')');
    while (files.hasNext() && n++ < 300) found[files.next().getId()] = true;
  }
  return { ids: readAll_('archive').filter(function (x) { return found[x.fileId] && seesArchive_(user, x); }).map(function (x) { return String(x.id); }) };
}
function uploadArchive_(user, p) {
  var meta = archMeta_(p.meta), b64 = String(p.data || ''), id = /^[A-Za-z0-9]{8,40}$/.test(p.id || '') ? p.id : uid_();
  if (!b64) throw err_('BAD', 'الملف فارغ');
  if (b64.length > Math.ceil(ARCH_MAX / 3) * 4 + 4) throw err_('BIG', 'الملف أكبر من ' + ARCH_MAX / 1048576 + ' ميغابايت');
  var same = function () { return readAll_('archive').filter(function (x) { return String(x.id) === id; })[0]; };
  var had = function (x) { if (!mine_(user, x.createdBy)) throw err_('BAD', 'تعذّر الحفظ، حاول مرة أخرى'); return { item: archOut_(user, x) }; };
  var cur = same(); if (cur) return had(cur); // a retry after the answer was lost
  var mime = /^[\w.+-]+\/[\w.+-]+$/.test(p.mime || '') ? p.mime : 'application/octet-stream', bytes, file;
  try { bytes = Utilities.base64Decode(b64); } catch (e) { throw err_('BAD', 'تعذّرت قراءة الملف'); }
  try { file = archFolderFor_(meta).createFile(Utilities.newBlob(bytes, mime, archName_(p.name))); }
  catch (e2) { throw err_('DRIVE', 'تعذّر الحفظ في Google Drive: ' + (e2.message || e2)); }
  var kept = false;
  try {
    return withLock_(function () {
      var again = same(); if (again) return had(again);
      var o = archRecord_(user, id, meta, file, p.meta.sharedWith); kept = true;
      log_(user.username, 'إضافة إلى الأرشيف', o.secret === 'نعم' ? 'ملف خاص' : o.category + ': ' + o.title);
      return { item: archOut_(user, o) };
    }, true);
  } finally { if (!kept) try { file.setTrashed(true); } catch (e3) {} }
}
function updateArchive_(user, p) {
  var cur = archFind_(user, p.id), meta = archMeta_(p.meta);
  if (cur.secret === 'نعم' && !ownsArchive_(user, cur)) throw err_('FORBIDDEN', 'يعدّل الملف الخاص من أضافه أو المدير فقط');
  if (meta.secret === 'نعم' && !ownsArchive_(user, cur)) throw err_('FORBIDDEN', 'يحوّل الملف إلى خاص من أضافه أو المدير فقط');
  if (meta.category !== cur.category || meta.secret !== cur.secret) {
    try { DriveApp.getFileById(cur.fileId).moveTo(archFolderFor_(meta)); }
    catch (e) { throw err_('DRIVE', 'تعذّر نقل الملف في Google Drive، ولم يُحفظ التعديل: ' + (e.message || e)); }
  }
  for (var k in meta) cur[k] = meta[k];
  cur.sharedWith = cur.secret === 'نعم' ? archShare_(p.meta.sharedWith, cur.createdBy) : '';
  cur.updatedBy = user.username; cur.updatedAt = nowIso_();
  updateObj_('archive', cur._row, cur);
  log_(user.username, 'تعديل ملف في الأرشيف', cur.secret === 'نعم' ? 'ملف خاص' : cur.title);
  return { item: archOut_(user, cur) };
}
/** Files the admin dropped into the inbox folder with the Google Drive app: gives them a title and a category. */
function fileInbox_(user, p) {
  var meta = archMeta_(p.meta), file, inBox = false;
  try {
    file = DriveApp.getFileById(String(p.fileId || '')); var ps = file.getParents(), box = archSub_(ARCH_INBOX).getId();
    while (ps.hasNext()) if (ps.next().getId() === box) inBox = true;
  } catch (e) {}
  if (!inBox || file.isTrashed()) throw err_('NOT_FOUND', 'الملف لم يعد في صندوق الوارد');
  file.moveTo(archFolderFor_(meta));
  var o = archRecord_(user, uid_(), meta, file, p.meta.sharedWith);
  log_(user.username, 'إضافة إلى الأرشيف', o.secret === 'نعم' ? 'ملف خاص' : o.category + ': ' + o.title);
  return { item: archOut_(user, o) };
}
function archiveDoc_(user, id) {
  var x = archFind_(user, id), file;
  try { file = DriveApp.getFileById(x.fileId); } catch (e) {}
  if (!file || file.isTrashed()) throw err_('NOT_FOUND', 'الملف محذوف من Google Drive');
  if (file.getSize() > ARCH_MAX) throw err_('BIG', 'الملف أكبر من ' + ARCH_MAX / 1048576 + ' ميغابايت، ويفتحه المدير من Google Drive مباشرة');
  var blob = file.getBlob(), name = file.getName(), mime = blob.getContentType(); // Google documents come out as PDF
  if (/^application\/vnd\.google-apps/.test(file.getMimeType()) && !/\.pdf$/i.test(name)) name += '.pdf';
  if (x.secret === 'نعم') withLock_(function () { log_(user.username, 'فتح ملف خاص', 'معرف ' + x.id); }, true);
  return { name: name, mime: mime, data: Utilities.base64Encode(blob.getBytes()) };
}
function deleteArchive_(user, id) {
  var x = archFind_(user, id), file;
  try { file = DriveApp.getFileById(x.fileId); } catch (e) {} // already gone from Drive
  if (file) try { file.setTrashed(true); } catch (e2) { throw err_('DRIVE', 'تعذّر حذف الملف من Google Drive: ' + (e2.message || e2)); }
  deleteRows_('archive', [x._row]);
  log_(user.username, 'حذف ملف من الأرشيف', x.secret === 'نعم' ? 'ملف خاص' : x.title);
  return { deleted: true, id: id };
}

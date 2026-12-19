// trials.js — 🧪 Clases de prueba (15 Sep 2026)
//
// The hand-off between VENTAS and the school. A salesperson (role `ventas`)
// records the people who want a test class with the same details as the
// student registration form MINUS the enrollment fields (grupo, fecha de
// inicio, tipo de curso, valor, día de pago, segundo curso). Reception then
// (1) registers the person for the test class — this creates the real student
// record with modalidad "Prueba" and no value inside a 🧪 Test Class group —
// and, once the salesperson marks "decidió matricularse", (2) completes the
// enrollment in the normal student form (the empty fields stay unlocked for
// staff on a Prueba record, see students.js isTrialRecord).
//
// Data: trialRequests/{TRL-<ms>} — the sales role may write here and in
// contacts only; the database rules block it from students/payments/etc.
console.log('🧪 Loading Trials module...');

const TRIAL_STATUS = {
    pendiente:   { label: '⏳ Pendiente',              color: '#f59e0b', bg: '#fef3c7' },
    programada:  { label: '📅 Clase de prueba lista',  color: '#2563eb', bg: '#dbeafe' },
    si:          { label: '✅ Decidió matricularse',    color: '#059669', bg: '#d1fae5' },
    no:          { label: '❌ No continúa',             color: '#6b7280', bg: '#f3f4f6' },
    matriculado: { label: '🎓 Matriculado',            color: '#7c3aed', bg: '#ede9fe' }
};

class TrialsManager {
    constructor() {
        this.requests = new Map();
        this.loaded = false;
    }

    get db() { return window.firebaseModules.database; }
    get root() { return window.FirebaseData.database; }
    now() { return (typeof window.getLocalDateTime === 'function' && window.getLocalDateTime()) || new Date().toISOString(); }
    me() { return window.FirebaseData?.currentUser?.email || 'staff'; }

    async load() {
        const snap = await this.db.get(this.db.ref(this.root, 'trialRequests'));
        this.requests.clear();
        const data = snap.val() || {};
        for (const [id, r] of Object.entries(data)) this.requests.set(id, { ...r, id });
        this.loaded = true;
        return this.requests;
    }

    async save(data) {
        const isNew = !data.id;
        const id = data.id || `TRL-${Date.now()}`;
        const existing = this.requests.get(id) || {};
        const rec = {
            ...existing,
            ...data,
            id,
            status: data.status || existing.status || 'pendiente',
            createdAt: existing.createdAt || this.now(),
            createdBy: existing.createdBy || this.me(),
            createdByName: existing.createdByName || window.currentUser?.name || window.userProfile?.name || this.me(),
            updatedAt: this.now(),
            updatedBy: this.me()
        };
        await this.db.set(this.db.ref(this.root, `trialRequests/${id}`), rec);
        this.requests.set(id, rec);
        if (typeof window.logAudit === 'function') {
            window.logAudit('Clase de prueba', 'trialRequest', id, `${isNew ? 'Registrada' : 'Editada'}: ${rec.nombre}`).catch(() => {});
        }
        return rec;
    }

    async update(id, updates, auditText) {
        const patch = { ...updates, updatedAt: this.now(), updatedBy: this.me() };
        await this.db.update(this.db.ref(this.root, `trialRequests/${id}`), patch);
        const cur = this.requests.get(id) || { id };
        this.requests.set(id, { ...cur, ...patch });
        if (auditText && typeof window.logAudit === 'function') {
            window.logAudit('Clase de prueba', 'trialRequest', id, auditText).catch(() => {});
        }
    }
}

window.TrialsManager = new TrialsManager();

// ── helpers ────────────────────────────────────────────────────────────────

function trialsIsSales() {
    return window.userRole === 'ventas';
}

// Staff who can create the Prueba student and complete the enrollment
function trialsIsStaff() {
    return !trialsIsSales();
}

function trialsEsc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Effective status: once the linked student stops being a trial record the
// person is enrolled, whatever the card says.
function trialsEffectiveStatus(req) {
    if (req.status === 'matriculado') return 'matriculado';
    if (req.studentId && window.StudentManager?.students?.size) {
        const s = window.StudentManager.students.get(req.studentId);
        if (s && typeof window.isTrialRecord === 'function' && !window.isTrialRecord(s)) return 'matriculado';
    }
    return req.status || 'pendiente';
}

function trialsTestGroupOptions(selected) {
    const groups = window.GroupsManager2?.groups ? Array.from(window.GroupsManager2.groups.values()) : [];
    const test = groups
        .filter(g => Number(g.groupId) >= 990 && Number(g.groupId) <= 999 && g.status !== 'inactive')
        .sort((a, b) => a.groupId - b.groupId);
    if (!test.length) return '<option value="">— No hay grupos 🧪 Test Class (créalos en Grupos 2.0, ids 990-999) —</option>';
    return '<option value="">Seleccionar grupo de prueba</option>' + test.map(g =>
        `<option value="${g.groupId}" ${String(selected) === String(g.groupId) ? 'selected' : ''}>${g.groupId} - ${trialsEsc(g.displayName || `Grupo ${g.groupId}`)} (${(g.studentIds || []).length}/${g.maxStudents || 8})</option>`
    ).join('');
}

// ── 5 Oct 2026 (fundador): Felipe asigna el GRUPO al registrar ─────────────
// 16 Oct 2026 (fundador): la lista son las SALAS REPETITIVAS de tutorbox.app/admin/live
// — todas, sin filtro de 14 días — agrupadas por franja (L-M-V 4-6pm · L-M-V 6:30-8:30pm ·
// Sáb 8-12 · Sáb 1-5pm) con el libro corto (427 → B7) y la unidad EN VIVO. Cada sala se
// enlaza a su grupo del CRM (número del título "104 CB - …" o código manual) para que el
// estudiante quede en el grupo y su tarjeta de clase apunte a esa sala. Los datos se
// precargan al abrir la pestaña: los modales abren al instante.
function trialsFmtTime(x) {
    const m = String(x || '').match(/^(\d{1,2}):(\d{2})/);
    if (!m) return x || '';
    const h = Number(m[1]);
    return `${((h + 11) % 12) + 1}:${m[2]}${h < 12 ? 'am' : 'pm'}`;
}

function trialsActiveCount(g) {
    const ids = g.studentIds || [];
    const sm = window.StudentManager?.students;
    if (!sm || !sm.size) return ids.length;
    return ids.filter(id => { const s = sm.get(id); return s && (s.status || 'active') === 'active'; }).length;
}

/** 427 → "B7", 422 → "B2", 8 → "B8", 110/410 → "B10" (regla del fundador: último dígito del libro). */
function trialsBookNum(n) {
    const v = Number(n);
    if (n == null || n === '' || !Number.isFinite(v)) return null;
    if (v <= 12) return v; // 1–10 hoy; 11–12 (C1) cuando existan
    if (v % 100 === 10) return 10;
    return v % 10;
}
/** "Book 7" — nunca "B7": el fundador no quiere que se confunda con B1/B2 del MCER (16 Oct 2026). */
function trialsBookShort(n) {
    const b = trialsBookNum(n);
    return b == null ? 'Book ?' : 'Book ' + b;
}
/**
 * Nivel MCER por libro corto, según el programa (etiquetas del books-manifest, igual que
 * src/lib/level.ts en el portal): A1 1–2 · A2 3–5 · B1 6–8 · B2 9–10 · C1 11–12 (por venir).
 * Es la misma escala para adultos, Teens (42x) y Kids (43x); Tiny (47x) 1–3 Pre-A1, 4–6 A1.
 */
const TRIAL_CEFR = [
    // nombres = carátulas de los libros físicos (foto del fundador, 16 Oct 2026)
    { cefr: 'A1', from: 1, to: 2,  name: 'Book 1 Pre-A1→A1 Foundation · Book 2 A1+ Elementary' },
    { cefr: 'A2', from: 3, to: 5,  name: 'Part 1 · 2 · 3' },
    { cefr: 'B1', from: 6, to: 8,  name: 'Part 1 · 2 · 3' },
    { cefr: 'B2', from: 9, to: 10, name: 'Part 1 · 2' },
    { cefr: 'C1', from: 11, to: 12, name: 'Avanzado · próximamente' }
];
function trialsCefr(book) {
    const v = Number(book), b = trialsBookNum(book);
    if (b == null) return '';
    if (v >= 470 && v < 480) return b <= 3 ? 'Pre-A1' : 'A1';
    const row = TRIAL_CEFR.find(r => b >= r.from && b <= r.to);
    return row ? row.cefr : '';
}
function trialsCefrLegendHTML() {
    return `<div class="tb-legend"><span class="tb-legend-t">Niveles del programa</span>${TRIAL_CEFR.map(r =>
        `<span class="tb-lg ${r.to > 10 ? 'soon' : ''}"><b>${r.cefr}</b> Books ${r.from}–${r.to}<small>${r.name}</small></span>`).join('')}
        <span class="tb-lg kids"><b>Tiny</b> 1–3 Pre-A1 · 4–6 A1<small>Kids pequeños</small></span></div>`;
}

/** Adultos (1-10) · Teens (42x) · Kids (43x, 47x) — por el número del libro. */
function trialsFamily(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) return '';
    if (v <= 10) return 'Adultos';
    if ((v >= 430 && v < 440) || (v >= 470 && v < 480)) return 'Kids';
    if (v >= 420 && v < 430) return 'Teens';
    return '';
}

/** "4-6pm", "6:30-8:30pm", "8-12", "1-5pm" a partir de "16:00"/"18:00". */
function trialsFmtRange(start, end) {
    const p = (t) => {
        const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
        if (!m) return null;
        const h = Number(m[1]);
        return { h, txt: `${((h + 11) % 12) + 1}${m[2] === '00' ? '' : ':' + m[2]}` };
    };
    const a = p(start), b = p(end);
    if (!a) return '';
    if (!b) return a.txt + (a.h < 12 ? 'am' : 'pm');
    if (a.h < 12 && b.h <= 12) return `${a.txt}-${b.txt}`;
    return `${a.txt}-${b.txt}${b.h < 12 ? 'am' : 'pm'}`;
}

const TRIAL_SLOTS = [
    { key: 'tarde', label: 'L-M-V 4-6pm',      days: 'Lun · Mié · Vie', hours: '4:00 – 6:00 pm',  dow: [1, 3, 5], cls: 'tarde' },
    { key: 'noche', label: 'L-M-V 6:30-8:30pm', days: 'Lun · Mié · Vie', hours: '6:30 – 8:30 pm',  dow: [1, 3, 5], cls: 'noche' },
    { key: 'sabam', label: 'Sáb 8-12',          days: 'Sábado',          hours: '8:00 – 12:00',    dow: [6],       cls: 'sab' },
    { key: 'sabpm', label: 'Sáb 1-5pm',         days: 'Sábado',          hours: '1:00 – 5:00 pm',  dow: [6],       cls: 'sab' },
    { key: 'otro',  label: 'Otro horario',      days: 'Otro horario',    hours: '',                dow: null,      cls: 'otro' }
];
const TRIAL_DAY = { 0: 'Dom', 1: 'Lun', 2: 'Mar', 3: 'Mié', 4: 'Jue', 5: 'Vie', 6: 'Sáb' };

/** Franja de una sala repetitiva (misma regla que /admin/live: tarde < 18:00, noche ≥ 18:00, sábado am/pm). */
function trialsSlotOf(room) {
    const days = String(room.days || '').split(',').filter(Boolean).map(Number);
    if (!days.length) return 'otro';
    const weekdays = days.filter(d => d !== 0 && d !== 6);
    const start = String(room.start || '');
    if (!weekdays.length) return start < '12:00' ? 'sabam' : 'sabpm';
    const mwf = weekdays.length === 3 && [1, 3, 5].every(d => weekdays.includes(d));
    if (!mwf) return 'otro';
    return start >= '18:00' ? 'noche' : 'tarde';
}

function trialsRoomSchedule(room) {
    const days = String(room.days || '').split(',').filter(Boolean).map(d => TRIAL_DAY[Number(d)] || d).join('-');
    return `${days} ${trialsFmtRange(room.start, room.end)}`.trim();
}

/**
 * Salas repetitivas de TutorBox (getClassLinks → _tbxLinks.live) con su grupo del CRM:
 * [{ room, g|null, slot, num }] ordenadas por número de grupo. Sin filtro de actividad.
 */
function trialsLiveRooms() {
    const rooms = (window._tbxLinks && window._tbxLinks.live) || [];
    const groups = window.GroupsManager2?.groups ? Array.from(window.GroupsManager2.groups.values()) : [];
    // Varios grupos del CRM pueden compartir una sala (16 Oct 2026: 111 unido al 109,
    // Daniel dicta los dos Book 9 del sábado): la tarjeta es UNA, el cupo se suma y la
    // prueba se matricula en el grupo principal (el del número con que empieza el título).
    const byCode = {};
    for (const g of groups) {
        if (g.status === 'inactive') continue;
        const l = typeof window.classCodeFor === 'function' ? window.classCodeFor(g) : null;
        if (l && l.code) (byCode[String(l.code)] = byCode[String(l.code)] || []).push(g);
    }
    return rooms
        .filter(r => r && r.status !== 'retired')
        .map(r => {
            const gs = (byCode[String(r.code)] || []).slice().sort((a, b) => Number(a.groupId) - Number(b.groupId));
            const m = String(r.title || '').match(/^(\d{3})\b/);
            const g = gs.find(x => m && String(x.groupId) === m[1]) || gs[0] || null;
            return { room: r, g, gs, slot: trialsSlotOf(r), num: g ? Number(g.groupId) : (m ? Number(m[1]) : 999) };
        })
        .sort((a, b) => a.num - b.num || String(a.room.title || '').localeCompare(String(b.room.title || '')));
}

/** Cupo de la sala: suma de los grupos del CRM que comparten la sala. */
function trialsCapacity(x) {
    const gs = (x.gs && x.gs.length) ? x.gs : (x.g ? [x.g] : []);
    return {
        n: gs.reduce((a, g) => a + trialsActiveCount(g), 0),
        max: gs.reduce((a, g) => a + (g.maxStudents || 8), 0)
    };
}

/** "104 · B7 U12 · Vanessa Osorio · 6/8" (+ horario cuando la franja es "Otro horario"). */
function trialsRoomLabel(x) {
    const r = x.room, g = x.g;
    const book = r.book != null ? r.book : (g ? g.book : null);
    const level = `${trialsBookShort(book)}${r.unit ? ' U' + r.unit : ''}`;
    const teacher = r.teacherName || (g && g.teacherName) || 'Sin profesor';
    const sched = x.slot === 'otro' ? ` · ${trialsRoomSchedule(r)}` : '';
    let cap = '';
    if (g) {
        const { n, max } = trialsCapacity(x);
        cap = ` · ${n}/${max}${n >= max ? ' ⚠️ lleno' : ''}`;
    }
    const ids = (x.gs && x.gs.length > 1) ? x.gs.map(y => y.groupId).join('+') : (g ? g.groupId : '—');
    return `${ids} · ${level} · ${teacher}${sched}${cap}`;
}

/** Etiqueta de un grupo del CRM: su sala en vivo si la tiene, si no los datos del CRM. */
function trialsGroupLabel(g) {
    const x = trialsLiveRooms().find(y => y.g && String(y.g.groupId) === String(g.groupId));
    if (x) {
        const slot = TRIAL_SLOTS.find(s => s.key === x.slot);
        return `${trialsRoomLabel(x)}${x.slot !== 'otro' && slot ? ' · ' + slot.label : ''}`;
    }
    const days = g.daysShort || (window.GroupsManager2?.getDaysShort ? window.GroupsManager2.getDaysShort(g.days || []) : (g.days || []).join(','));
    const n = trialsActiveCount(g), max = g.maxStudents || 8;
    return `${g.groupId} · ${trialsBookShort(g.book)}${g.unit ? ' U' + g.unit : ''} · ${g.teacherName || 'Sin profesor'} · ${days} ${trialsFmtTime(g.startTime)} · ${n}/${max}${n >= max ? ' ⚠️ lleno' : ''}`;
}

/** Respaldo cuando TutorBox no respondió: grupos activos del CRM (sin COATS) con algún estudiante. */
function trialsPickableGroups() {
    const groups = window.GroupsManager2?.groups ? Array.from(window.GroupsManager2.groups.values()) : [];
    return groups
        .filter(g => g.status !== 'inactive' && String(g.modality || '').toUpperCase() !== 'COATS' && trialsActiveCount(g) > 0)
        .sort((a, b) => Number(a.groupId) - Number(b.groupId));
}

// ── 16 Oct 2026 (fundador, diseño aprobado): TABLERO en vez de <select> ────
// Una columna por franja real de la escuela, dentro los grupos como tarjetas
// ordenadas por nivel (B7 U12 · profesor · G104 · puntos de cupo). Tocar una
// tarjeta elige el grupo (input oculto con el mismo id que antes) y propone las
// próximas fechas de esa clase. Sin filtros: Felipe ve todo de una vez.
function trialsBoardCss() {
    if (document.getElementById('trialsBoardCss')) return;
    const st = document.createElement('style');
    st.id = 'trialsBoardCss';
    st.textContent = `
.tb-wrap{min-width:0}
.tb-empty{color:#6b7280;font-size:.85rem;padding:.6rem 0}
.tb-board{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;align-items:start}
.tb-col{display:grid;gap:7px;align-content:start;min-width:0}
.tb-head{border-radius:10px;padding:8px 10px;display:grid;gap:1px;line-height:1.25}
.tb-head b{font-size:.95rem}.tb-head .tb-h{font-family:ui-monospace,Consolas,monospace;font-size:.78rem}.tb-head small{font-size:.72rem;opacity:.85}
.tb-head.tarde{background:#fff4e0;color:#b45309}.tb-head.noche{background:#f0e9ff;color:#6d28d9}.tb-head.sab{background:#dff5ea;color:#047857}.tb-head.otro{background:#f1f5f9;color:#475569}
.tb-card{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 9px;align-items:center;background:#fff;border:1.5px solid #d6dee8;border-radius:10px;padding:8px 10px;cursor:pointer;text-align:left;font:inherit;color:#15233a;width:100%;min-width:0;overflow:hidden;transition:border-color .12s,transform .12s}
.tb-card:hover{border-color:#64748b;transform:translateY(-1px)}
.tb-card.sel{border-color:#0f8f7f;box-shadow:0 0 0 3px #d9f2ee}
.tb-card.off{cursor:default;opacity:.5;border-style:dashed}
.tb-card:focus-visible,.tb-date:focus-visible{outline:3px solid #0f8f7f;outline-offset:2px}
.tb-lv{grid-row:span 2;font-family:ui-monospace,Consolas,monospace;font-weight:700;font-size:1.15rem;line-height:1;padding:8px 6px;border-radius:8px;background:#eef2f6;text-align:center;min-width:48px}
.tb-lv small{display:block;font-size:.62rem;font-weight:500;margin-top:3px;color:#5b6b82}
.tb-lv small.tb-bk{margin:0 0 2px;font-size:.58rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-family:system-ui,sans-serif}
.tb-who{font-weight:600;font-size:.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.tb-meta{display:flex;flex-wrap:wrap;align-items:center;gap:3px 7px;font-size:.75rem;color:#5b6b82;min-width:0}
.tb-gid{font-family:ui-monospace,Consolas,monospace}
.tb-dots{display:inline-flex;gap:2px}.tb-dots i{width:6px;height:6px;border-radius:50%;background:#d6dee8;display:inline-block}.tb-dots i.f{background:#0f8f7f}.tb-dots i.x{background:#b91c1c}
.tb-full{color:#b91c1c;font-weight:700}
.tb-fam{font-size:.66rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.tb-dates{display:flex;flex-wrap:wrap;gap:6px;margin:.35rem 0}
.tb-date{font:inherit;font-size:.82rem;padding:5px 10px;border-radius:999px;border:1.5px solid #d6dee8;background:#fff;color:#15233a;cursor:pointer}
.tb-date.sel{border-color:#0f8f7f;background:#d9f2ee;font-weight:700}
.tb-daterow{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}
.tb-daterow input[type=date]{width:auto}
.tb-legend{display:flex;flex-wrap:wrap;align-items:stretch;gap:6px;margin:0 0 10px;padding:8px 10px;background:#f6f8fb;border:1px solid #e3e9f0;border-radius:10px}
.tb-legend-t{align-self:center;font-size:.72rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#5b6b82;margin-right:4px}
.tb-lg{display:grid;gap:1px;padding:4px 10px;border-radius:8px;background:#fff;border:1px solid #d6dee8;font-size:.8rem;color:#15233a;line-height:1.2}
.tb-lg b{font-family:ui-monospace,Consolas,monospace;font-size:.85rem;color:#0f8f7f;margin-right:4px}
.tb-lg small{font-size:.68rem;color:#5b6b82}
.tb-lg.soon{border-style:dashed;opacity:.75}.tb-lg.kids{background:#fff8e6;border-color:#f3dca0}
.tb-cefr{color:#0f8f7f;font-weight:700}
`;
    document.head.appendChild(st);
}

function trialsCardHTML(inputId, x, selected) {
    const r = x.room || {}, g = x.g;
    const book = r.book != null ? r.book : (g ? g.book : null);
    const unit = r.unit != null ? r.unit : (g ? g.unit : null);
    const teacher = r.teacherName || (g && g.teacherName) || 'Sin profesor';
    const cefr = trialsCefr(book);
    const bn = trialsBookNum(book);
    const lv = `<span class="tb-lv"><small class="tb-bk">Book</small>${bn == null ? '?' : bn}<small>${unit ? 'U' + unit : ''}${unit && cefr ? ' · ' : ''}${cefr ? `<span class="tb-cefr">${cefr}</span>` : ''}${!unit && !cefr ? '&nbsp;' : ''}</small></span>`;
    const fam = trialsFamily(book) ? `<span class="tb-fam">${trialsFamily(book)}</span>` : '';
    if (!g) {
        return `<div class="tb-card off">${lv}<span class="tb-who">${trialsEsc(r.title || teacher)}</span><span class="tb-meta">sin grupo activo en el CRM ${fam}</span></div>`;
    }
    const { n, max } = trialsCapacity(x), full = n > max;
    const gid = (x.gs && x.gs.length > 1) ? x.gs.map(y => 'G' + y.groupId).join(' + ') : 'G' + g.groupId;
    let dots = '';
    for (let i = 0; i < Math.min(max, 16); i++) dots += `<i class="${i < n ? (full ? 'x' : 'f') : ''}"></i>`;
    let sched = '';
    if (x.slot === 'otro') {
        sched = r.start ? trialsRoomSchedule(r)
            : `${g.daysShort || (window.GroupsManager2?.getDaysShort ? window.GroupsManager2.getDaysShort(g.days || []) : '')} ${trialsFmtTime(g.startTime)}`.trim();
        if (sched) sched = `<span>${trialsEsc(sched)}</span>`;
    }
    const sel = String(selected || '') === String(g.groupId) ? ' sel' : '';
    return `<button type="button" class="tb-card${sel}" data-gid="${g.groupId}" onclick="trialsPickGroup('${inputId}', '${g.groupId}', this)">
        ${lv}<span class="tb-who">${trialsEsc(teacher)}</span>
        <span class="tb-meta"><span class="tb-gid">${gid}</span><span class="tb-dots">${dots}</span><span class="${full ? 'tb-full' : ''}">${n}/${max}${full ? ' lleno' : ''}</span>${sched}${fam}</span>
    </button>`;
}

/** Franja de un grupo del CRM SIN sala en vivo (días en español + hora de inicio). */
const TRIAL_DOW_ES = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, miércoles: 3, jueves: 4, viernes: 5, sabado: 6, sábado: 6 };
function trialsSlotOfGroup(g) {
    const dow = (g.days || []).map(d => TRIAL_DOW_ES[String(d).trim().toLowerCase()]).filter(d => d != null);
    return trialsSlotOf({ days: dow.join(','), start: g.startTime || '' });
}

// Opciones por tablero (26 Oct 2026, fundador: el mismo tablero en la ficha del estudiante):
//   allGroups  → además de las salas en vivo, TODOS los grupos activos del CRM (con o sin sala),
//                y el grupo ya elegido aunque esté inactivo (ficha en edición);
//   clearLabel → chip "— Sin asignar —" que deja el campo vacío;
//   legend     → false oculta la franja de niveles (segundo tablero de la misma ficha).
const _trialsBoardOpts = {};

/** El tablero completo + el input oculto `inputId` que lee el resto del flujo. */
function trialsBoardHTML(inputId, selected, opts) {
    trialsBoardCss();
    if (opts) _trialsBoardOpts[inputId] = opts; else opts = _trialsBoardOpts[inputId] || {};
    const sel = String(selected || '');
    const hidden = `<input type="hidden" id="${inputId}" value="${trialsEsc(sel)}" data-selected="${trialsEsc(sel)}">`;
    const clear = opts.clearLabel
        ? `<div class="tb-dates" style="margin:0 0 8px"><button type="button" class="tb-date${sel ? '' : ' sel'}" id="${inputId}_clear" onclick="trialsPickGroup('${inputId}', '', null)">— ${trialsEsc(opts.clearLabel)} —</button></div>`
        : '';
    const legend = opts.legend === false ? '' : trialsCefrLegendHTML();
    let live = trialsLiveRooms();
    if (opts.allGroups) {
        const seen = new Set();
        for (const x of live) for (const g of (x.gs && x.gs.length ? x.gs : (x.g ? [x.g] : []))) seen.add(String(g.groupId));
        const groups = window.GroupsManager2?.groups ? Array.from(window.GroupsManager2.groups.values()) : [];
        for (const g of groups) {
            const gid = String(g.groupId);
            if (seen.has(gid)) continue;
            const active = g.status !== 'inactive' && !g.hidden;
            if (!active && gid !== sel) continue;
            seen.add(gid);
            live.push({ room: {}, g, gs: [g], slot: trialsSlotOfGroup(g), num: Number(g.groupId), noRoom: true, inactive: !active });
        }
    }
    if (!live.length) {
        if (!_trialsLiveLoaded) return `<div id="${inputId}_board" class="tb-wrap">${hidden}${clear}<div class="tb-empty">⏳ Cargando las clases en vivo…</div></div>`;
        const list = trialsPickableGroups();
        if (!list.length) return `<div id="${inputId}_board" class="tb-wrap">${hidden}${clear}<div class="tb-empty">— No hay grupos activos —</div></div>`;
        return `<div id="${inputId}_board" class="tb-wrap">${hidden}${clear}<div class="tb-empty">TutorBox no respondió: se muestran los grupos del CRM.</div>
            <div class="tb-board"><div class="tb-col">${list.map(g => trialsCardHTML(inputId, { g, room: {}, slot: 'otro' }, selected)).join('')}</div></div></div>`;
    }
    const rank = x => { const b = trialsBookNum(x.room.book != null ? x.room.book : (x.g ? x.g.book : null)); return b == null ? 99 : b; };
    let cols = '';
    for (const s of TRIAL_SLOTS) {
        const rows = live.filter(x => x.slot === s.key)
            .sort((a, b) => (a.g ? 0 : 1) - (b.g ? 0 : 1) || rank(a) - rank(b) || (a.room.unit || 0) - (b.room.unit || 0));
        if (!rows.length) continue;
        const open = rows.filter(x => x.g).length;
        cols += `<div class="tb-col"><div class="tb-head ${s.cls}"><b>${s.days}</b>${s.hours ? `<span class="tb-h">${s.hours}</span>` : ''}<small>${open} grupo${open === 1 ? '' : 's'}</small></div>${rows.map(x => trialsCardHTML(inputId, x, selected)).join('')}</div>`;
    }
    const loading = (!_trialsLiveLoaded && opts.allGroups) ? `<div class="tb-empty">⏳ Cargando las salas en vivo (libro y unidad actuales)…</div>` : '';
    return `<div id="${inputId}_board" class="tb-wrap">${hidden}${clear}${legend}${loading}<div class="tb-board">${cols}</div></div>`;
}

window.trialsPickGroup = function(inputId, gid, btn) {
    const input = document.getElementById(inputId);
    if (!input) return;
    input.value = gid; input.dataset.selected = gid;
    const board = document.getElementById(inputId + '_board');
    if (board) board.querySelectorAll('.tb-card.sel').forEach(b => b.classList.remove('sel'));
    if (btn) btn.classList.add('sel');
    const clear = document.getElementById(inputId + '_clear');
    if (clear) clear.classList.toggle('sel', !gid);
    trialsSuggestDates(inputId, gid, true);
    // el formulario que contiene el tablero se entera de la elección (ficha del estudiante:
    // grupo elegido en palabras + fechas de la primera clase de ese grupo — 2 Dic 2026)
    try { input.dispatchEvent(new Event('change', { bubbles: true })); } catch (_) {}
};

function trialsIsoLocal(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function trialsNextDates(dow, count) {
    const out = [], d = new Date(); d.setHours(12, 0, 0, 0);
    for (let i = 0; i < 45 && out.length < count; i++) {
        const x = new Date(d); x.setDate(d.getDate() + i);
        if (dow.includes(x.getDay())) out.push(x);
    }
    return out;
}
const TRIAL_DATE_INPUT = { trlRegGroup: 'trlRegDate', trlGroup: 'trlGroupDate', qtGroup: 'qtDate' };

/** Próximas 3 fechas de la clase del grupo elegido como chips; setDate=true pone la primera en el input. */
function trialsSuggestDates(inputId, gid, setDate) {
    const dateId = TRIAL_DATE_INPUT[inputId];
    const dateEl = dateId && document.getElementById(dateId), box = dateId && document.getElementById(dateId + '_chips');
    if (!dateEl || !box) return;
    const x = trialsLiveRooms().find(y => y.g && String(y.g.groupId) === String(gid));
    let dow = null;
    if (x) {
        const s = TRIAL_SLOTS.find(s => s.key === x.slot);
        dow = s && s.dow ? s.dow : String(x.room.days || '').split(',').filter(Boolean).map(Number);
    }
    if (!dow || !dow.length) { box.innerHTML = ''; return; }
    const dates = trialsNextDates(dow, 3);
    if (setDate && dates.length) dateEl.value = trialsIsoLocal(dates[0]);
    box.innerHTML = dates.map((d, i) => {
        const iso = trialsIsoLocal(d);
        const txt = d.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
        return `<button type="button" class="tb-date${dateEl.value === iso ? ' sel' : ''}" data-iso="${iso}" onclick="trialsSetDate('${dateId}', '${iso}', this)">${i === 0 ? 'Próxima clase · ' : ''}${trialsEsc(txt)}</button>`;
    }).join('');
}
window.trialsSetDate = function(dateId, iso, btn) {
    const el = document.getElementById(dateId);
    if (el) el.value = iso;
    const box = document.getElementById(dateId + '_chips');
    if (box) box.querySelectorAll('.tb-date.sel').forEach(b => b.classList.remove('sel'));
    if (btn) btn.classList.add('sel');
};

// Precarga (grupos + libros + salas en vivo) una sola vez por pestaña, en segundo
// plano; se refresca sola si pasaron más de 5 minutos. Los modales no esperan:
// pintan lo que hay y los <select> se vuelven a llenar cuando llegan los datos.
let _trialsPreload = null, _trialsPreloadAt = 0, _trialsLiveLoaded = false;
function trialsPreload(force = false) {
    const fresh = _trialsPreload && !force && Date.now() - _trialsPreloadAt < 5 * 60 * 1000;
    if (fresh) return _trialsPreload;
    _trialsPreloadAt = Date.now();
    _trialsPreload = (async () => {
        if (window.GroupsManager2 && (!window.GroupsManager2.groups || window.GroupsManager2.groups.size === 0)) {
            try { await window.GroupsManager2.init(true); } catch (_) {}
        }
        try { if (typeof window.loadTutorBoxBooks === 'function') await window.loadTutorBoxBooks(); } catch (_) {}
        try { if (typeof window.loadGroupsLive === 'function') await window.loadGroupsLive(force); } catch (_) {}
        _trialsLiveLoaded = true;
        trialsRefreshGroupSelects();
    })();
    return _trialsPreload;
}
async function trialsEnsureGroups() { return trialsPreload(); }

/** Vuelve a pintar los tableros de grupo que estén abiertos, conservando la elección. */
function trialsRefreshGroupSelects() {
    for (const id of new Set(['trlRegGroup', 'trlGroup', ...Object.keys(_trialsBoardOpts)])) {
        const input = document.getElementById(id), board = document.getElementById(id + '_board');
        if (!input || !board) continue;
        const cur = input.value || input.dataset.selected || '';
        board.outerHTML = trialsBoardHTML(id, cur);
        if (cur) trialsSuggestDates(id, cur, false);
    }
}
window.trialsRefreshGroupSelects = trialsRefreshGroupSelects;
window.trialsPreload = trialsPreload;

/** Crea el estudiante de prueba, lo mete al grupo y lo refleja en TutorBox. */
async function trialsCreateStudentForTrial(id, groupId, date) {
    const req = window.TrialsManager.requests.get(id);
    if (!req) throw new Error('Solicitud no encontrada');
    if (!window.StudentManager) throw new Error('Módulo de estudiantes no cargado');
    if (window.StudentManager.students && window.StudentManager.students.size === 0 && typeof window.StudentManager.init === 'function') {
        try { await window.StudentManager.init(); } catch (_) {}
    }
    const student = await window.StudentManager.saveStudent({
        nombre: req.nombre,
        tipoDoc: req.tipoDoc || 'C.C',
        numDoc: req.numDoc || '',
        edad: req.edad || '',
        telefono: req.telefono || '',
        correo: req.correo || '',
        acudiente: req.acudiente || '',
        colegio: req.colegio || null,
        tipoDocAcudiente: req.tipoDocAcudiente || '',
        docAcudiente: req.docAcudiente || '',
        fechaInicio: date,
        grupo: String(groupId),
        grupo2: '',
        modalidad: 'Prueba',
        modalidadDetalle: '',
        tipoPago: req.tipoPago || 'MENSUAL',
        cursoTipo: '',
        valor: 0,
        valor2: null,
        valorHora: 0,
        diaPago: 1,
        photoUrl: '',
        fuente: req.fuente || '',
        notes: req.notas || '',
        trialRequestId: req.id,
        trialIntendedModalidad: req.modalidad || ''
    });
    try {
        const g = window.GroupsManager2?.groups?.get(parseInt(groupId));
        if (g) {
            const ids = g.studentIds || [];
            if (!ids.includes(student.id)) await window.GroupsManager2.saveGroup({ ...g, studentIds: [...ids, student.id] });
        }
    } catch (e) {
        console.warn('trial group update skipped:', e.message);
    }
    await window.TrialsManager.update(id, {
        status: req.status === 'si' ? 'si' : 'programada',
        studentId: student.id,
        trialGroupId: String(groupId),
        trialDate: date,
        registeredBy: window.TrialsManager.me(),
        registeredAt: window.TrialsManager.now()
    }, `Clase de prueba: grupo ${groupId} (${date}) — ${req.nombre} → ${student.id}`);
    return student;
}

/**
 * Código PERSONAL del estudiante (el mismo con el que entra a clase y que se
 * conserva si se matricula). Crea la cuenta de clase en TutorBox si no existe.
 * Nunca rota un código existente.
 */
async function trialsIssueCode(id) {
    const req = window.TrialsManager.requests.get(id);
    const st = req && req.studentId && window.StudentManager?.students?.get(req.studentId);
    if (!st) return null;
    let code = st.loginCode || null;
    if (!code && typeof window.generateStudentLoginCode === 'function') {
        code = await window.generateStudentLoginCode(st.id, { silent: true });
    }
    if (code) {
        await window.TrialsManager.update(id, { loginCode: code });
        // la cuenta de TutorBox ya existe: ahora sí entra en la lista del grupo
        const gid = req.trialGroupId || st.grupo;
        if (gid && typeof window.syncGroupMembersToTutorBox === 'function') {
            try { window.syncGroupMembersToTutorBox(gid); } catch (_) {}
        }
    }
    return code;
}

/** Texto de WhatsApp con toda la información de la clase de prueba. */
/**
 * Texto de WhatsApp de la clase de prueba (5 oct 2026, fundador): clase VIRTUAL,
 * sin lugar, sin nivel ni días de la semana (es UNA clase; el grupo se decide
 * después), con instrucciones de entrada y una invitación a Tutor's World.
 */
function trialsWelcomeText(req, g, code) {
    let fecha = req.trialDate || '';
    try {
        if (fecha) fecha = new Date(`${fecha}T12:00:00`).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
    } catch (_) {}
    const fmt = (t) => {
        const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
        if (!m) return t || '';
        const h = Number(m[1]);
        return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'a.m.' : 'p.m.'}`;
    };
    const hora = g && g.startTime ? `${fmt(g.startTime)}${g.endTime ? ' a ' + fmt(g.endTime) : ''}` : '';
    const first = String(req.nombre || '').trim().split(/\s+/)[0] || '';
    const lines = [
        `¡Hola ${first}! 👋 ¡Qué bueno tenerte con nosotros! Te esperamos en tu *clase de prueba GRATIS* de inglés con Ciudad Bilingüe. 🇬🇧✨`,
        '',
        `📅 *Fecha:* ${fecha || 'por confirmar'}`,
        hora ? `🕓 *Hora:* ${hora}` : null,
        g && g.teacherName ? `👩‍🏫 *Tu profesor(a):* ${g.teacherName}` : null,
        '',
        code ? `🎟️ *Tu código personal:* ${code}` : null,
        '',
        `*¿Cómo entrar?* Es muy fácil:`,
        `1️⃣ Abre 👉 https://tutorbox.app/class`,
        `2️⃣ Toca *"🎟️ Entrar con mi código"*`,
        code ? `3️⃣ Escribe tu código *${code}* y ¡listo! Ahí verás la cuenta regresiva de tu clase y el botón para entrar.` : `3️⃣ Escribe tu código personal y ¡listo! Ahí verás la cuenta regresiva de tu clase y el botón para entrar.`,
        `🎧 Conéctate 5 minutos antes, con audífonos y micrófono, desde el computador o el celular.`,
        '',
        `🐙 *Mientras empieza tu clase…* ¡conoce a *Tuto* y su mundo! En esa misma pantalla toca *"Practicar inglés jugando mientras inicia mi clase"*.`,
        `Ahí practicas inglés hablando: pides un café, compras ropa para Tuto, viajas al aeropuerto… y ganas 💎 cristales por cada frase que dices. ¡Es un juego, pero aprendes de verdad!`,
        '',
        `💬 Si te gusta la clase, escríbele a tu asesor para completar tu registro y seguir desde la próxima clase con tu mismo código.`,
        '',
        `¡Nos vemos en clase! 🚀`
    ];
    return lines.filter(l => l !== null).join('\n');
}

window.showTrialWelcome = async function(id) {
    const req = window.TrialsManager.requests.get(id);
    if (!req) return;
    await trialsEnsureGroups();
    const g = req.trialGroupId ? window.GroupsManager2?.groups?.get(parseInt(req.trialGroupId)) : null;
    let code = req.loginCode || (req.studentId && window.StudentManager?.students?.get(req.studentId)?.loginCode) || null;
    // 16 Oct 2026: hora y profesor salen de la SALA EN VIVO (recurrence + teacherName de
    // TutorBox), no de la ficha del grupo en el CRM, que suele estar desactualizada
    // (111 dice Melissa; la clase la da Daniel). Si no hay sala, datos del CRM.
    const live = g ? trialsLiveRooms().find(y => (y.gs || []).some(x => String(x.groupId) === String(g.groupId)) || (y.g && String(y.g.groupId) === String(g.groupId))) : null;
    const gi = g ? {
        ...g,
        startTime: (live && live.room.start) || g.startTime,
        endTime: (live && live.room.end) || g.endTime,
        teacherName: (live && live.room.teacherName) || g.teacherName
    } : null;
    const text = trialsWelcomeText(req, gi, code);
    const digits = String(req.telefono || '').split(/[\/,;]+/)[0].replace(/\D/g, '');
    const wa = digits.length === 10 && digits.startsWith('3') ? '57' + digits : digits;
    document.getElementById('trialWelcomeModal')?.remove();
    trialsContainerEl().insertAdjacentHTML('beforeend', `
        <div id="trialWelcomeModal" style="position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;">
            <div style="background: white; padding: 1.5rem; border-radius: 10px; max-width: 560px; width: 94%; max-height: 92vh; overflow-y: auto;">
                <h3 style="margin: 0 0 0.25rem;">✅ ${trialsEsc(req.nombre)} quedó en la clase de prueba</h3>
                <div style="color: #6b7280; font-size: 0.85rem; margin-bottom: 0.75rem;">${g ? trialsEsc(trialsGroupLabel(g)) : 'Sin grupo'}</div>
                ${code ? `
                <div style="background: #fffbeb; border: 2px solid #f59e0b; border-radius: 8px; padding: 0.6rem; text-align: center; margin-bottom: 0.75rem;">
                    <div style="font-size: 0.75rem; color: #92400e; font-weight: 700;">🎟️ CÓDIGO PERSONAL (no cambia si se matricula)</div>
                    <div style="font-family: monospace; font-size: 2rem; font-weight: 900; letter-spacing: 0.2em; color: #78350f;">${trialsEsc(code)}</div>
                </div>` : `
                <div style="background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; border-radius: 8px; padding: 0.6rem; margin-bottom: 0.75rem; font-size: 0.85rem;">
                    ⚠️ No se pudo generar el código todavía (TutorBox no respondió).
                    <button onclick="trialsRetryCode('${id}')" style="margin-left: 0.4rem; padding: 0.2rem 0.5rem; border: none; border-radius: 5px; background: #dc2626; color: white; cursor: pointer;">Reintentar</button>
                </div>`}
                <label style="font-size: 0.8rem; color: #374151; font-weight: 600;">Mensaje para enviar:</label>
                <textarea id="trialWelcomeText" rows="14" style="width: 100%; padding: 0.6rem; border: 1px solid #e5e7eb; border-radius: 8px; font-family: inherit; font-size: 0.85rem;">${trialsEsc(text)}</textarea>
                <div style="display: flex; gap: 0.5rem; justify-content: flex-end; flex-wrap: wrap; margin-top: 0.75rem;">
                    <button onclick="document.getElementById('trialWelcomeModal').remove()" class="btn" style="background: #e5e7eb;">Cerrar</button>
                    <button onclick="trialsCopyWelcome()" class="btn" style="background: #4f46e5; color: white;">📋 Copiar mensaje</button>
                    ${wa ? `<button onclick="trialsSendWhatsApp('${wa}')" class="btn" style="background: #16a34a; color: white;">💬 Enviar por WhatsApp</button>` : ''}
                </div>
            </div>
        </div>`);
};

window.trialsCopyWelcome = function() {
    const t = document.getElementById('trialWelcomeText');
    if (!t) return;
    (navigator.clipboard?.writeText(t.value) || Promise.reject()).then(
        () => window.showNotification?.('📋 Mensaje copiado', 'success'),
        () => { t.select(); document.execCommand('copy'); window.showNotification?.('📋 Mensaje copiado', 'success'); }
    );
};

window.trialsSendWhatsApp = function(phone) {
    const t = document.getElementById('trialWelcomeText');
    if (!t) return;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(t.value)}`, '_blank', 'noopener');
};

window.trialsRetryCode = async function(id) {
    const code = await trialsIssueCode(id);
    if (!code) { window.showNotification?.('❌ TutorBox sigue sin responder. Intenta en un minuto.', 'error'); return; }
    window.showTrialWelcome(id);
    renderTrialsTab();
};

/** Todo en un paso: estudiante + grupo + código + mensaje. */
async function trialsAssignAndWelcome(id, groupId, date) {
    const req = window.TrialsManager.requests.get(id);
    if (!req.studentId) await trialsCreateStudentForTrial(id, groupId, date);
    let code = null;
    try { code = await trialsIssueCode(id); } catch (e) { console.warn('trial code:', e.message); }
    renderTrialsTab();
    await window.showTrialWelcome(id);
    if (!code) window.showNotification?.('⚠️ Persona registrada en el grupo, pero el código no se generó: usa "Reintentar".', 'warning');
}

// The module can be open in TWO places: the 🧪 tab (#trials > #trialsContainer) and
// the 🏫 Módulos Escolares overlay (school-buttons.js openModule creates its own
// #trialsContainer inside #schoolModuleView). Prefer the visible one.
function trialsContainerEl() {
    const all = Array.from(document.querySelectorAll('#trialsContainer'));
    return all.reverse().find(el => el.offsetParent !== null) || all[0] || null;
}

// ── tab ────────────────────────────────────────────────────────────────────

window.loadTrialsTab = async function() {
    const container = trialsContainerEl();
    if (!container) return;
    trialsPreload(); // grupos + salas en vivo en segundo plano: "Asignar grupo" abre al instante
    try {
        await window.TrialsManager.load();
        // Student cache lets the list show 🎓 Matriculado automatically
        if (window.StudentManager && (!window.StudentManager.students || window.StudentManager.students.size === 0)) {
            try { await window.StudentManager.loadStudents(); } catch (_) { /* read-only failure is fine */ }
        }
        renderTrialsTab();
    } catch (error) {
        console.error('❌ Error loading trials:', error);
        container.innerHTML = `<div style="padding:2rem;color:#b91c1c;">❌ No se pudieron cargar las clases de prueba: ${trialsEsc(error.message)}</div>`;
    }
};

window.trialsFilter = { status: '', q: '' };

function renderTrialsTab() {
    const container = trialsContainerEl();
    if (!container) return;
    const all = Array.from(window.TrialsManager.requests.values())
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const q = (window.trialsFilter.q || '').toLowerCase().trim();
    const rows = all.filter(r => {
        const st = trialsEffectiveStatus(r);
        if (window.trialsFilter.status && st !== window.trialsFilter.status) return false;
        if (q && !`${r.nombre} ${r.telefono} ${r.correo} ${r.numDoc} ${r.acudiente}`.toLowerCase().includes(q)) return false;
        return true;
    });
    const counts = {};
    all.forEach(r => { const st = trialsEffectiveStatus(r); counts[st] = (counts[st] || 0) + 1; });

    const sales = trialsIsSales();
    container.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem; margin-bottom:1rem;">
            <div>
                <h2 style="margin:0;">🧪 Clases de prueba</h2>
                <small style="color:#6b7280;">
                    ${sales
                        ? 'Registra aquí a las personas interesadas en una clase de prueba. Recepción las inscribe en el grupo 🧪 Test Class y, si deciden matricularse, completa la matrícula.'
                        : 'Personas enviadas por ventas. <b>Registrar en Test Class</b> crea el estudiante (modalidad Prueba, sin valor); cuando ventas marca "decidió matricularse", <b>Matricular</b> abre la ficha para completar grupo, fecha, tipo de curso, valor y día de pago.'}
                </small>
            </div>
            <button onclick="showTrialForm()" class="btn btn-primary">➕ Nueva persona</button>
        </div>

        <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-bottom:1rem; align-items:center;">
            ${['', 'pendiente', 'programada', 'si', 'no', 'matriculado'].map(st => `
                <button onclick="trialsSetFilter('${st}')"
                        style="padding:0.4rem 0.8rem; border-radius:999px; border:1px solid ${st && window.trialsFilter.status === st ? TRIAL_STATUS[st].color : '#d1d5db'};
                               background:${st ? (window.trialsFilter.status === st ? TRIAL_STATUS[st].bg : 'white') : (window.trialsFilter.status === '' ? '#e5e7eb' : 'white')}; cursor:pointer; font-size:0.85rem;">
                    ${st ? TRIAL_STATUS[st].label : '📋 Todas'} <b>${st ? (counts[st] || 0) : all.length}</b>
                </button>`).join('')}
            <input id="trialsSearch" type="text" placeholder="🔍 Buscar nombre, teléfono, documento…" value="${trialsEsc(window.trialsFilter.q)}"
                   oninput="trialsSetSearch(this.value)" style="margin-left:auto; padding:0.45rem 0.75rem; border:1px solid #d1d5db; border-radius:6px; min-width:260px;">
        </div>

        ${rows.length === 0 ? `
            <div style="text-align:center; color:#6b7280; padding:3rem; background:#f9fafb; border-radius:8px;">
                ${all.length === 0 ? 'Aún no hay personas registradas para clase de prueba.' : 'Ninguna persona coincide con el filtro.'}
            </div>` : `
            <div id="trialsScrollTop" style="overflow-x:auto; overflow-y:hidden; position:sticky; top:0; z-index:5; background:#fff;" title="Desliza para ver más columnas"><div id="trialsScrollTopInner" style="height:14px;"></div></div>
            <div id="trialsScroll" style="overflow-x:auto;">
            <table class="data-table" style="width:100%; border-collapse:collapse;">
                <thead>
                    <tr style="background:#f3f4f6; text-align:left;">
                        <th style="padding:0.6rem; min-width:260px;">Nombre</th>
                        <th style="padding:0.6rem;">Teléfono</th>
                        <th style="padding:0.6rem; white-space:nowrap;">Edad</th>
                        ${sales ? '' : '<th style="padding:0.6rem;">Vendedor</th>'}
                        <th style="padding:0.6rem;">Estado</th>
                        <th style="padding:0.6rem;">Acciones</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows.map(r => renderTrialRow(r)).join('')}
                </tbody>
            </table>
            </div>`}
    `;
    trialsSyncScrollbars();
}

/**
 * 16 Oct 2026 (fundador): la barra horizontal de la tabla quedaba abajo, fuera de
 * pantalla — había que bajar para poder moverse a la derecha. Una barra espejo
 * ARRIBA, pegada al borde superior mientras se hace scroll, sincronizada con la real.
 */
function trialsSyncScrollbars() {
    const top = document.getElementById('trialsScrollTop');
    const inner = document.getElementById('trialsScrollTopInner');
    const body = document.getElementById('trialsScroll');
    if (!top || !inner || !body) return;
    const fit = () => {
        inner.style.width = body.scrollWidth + 'px';
        top.style.display = body.scrollWidth > body.clientWidth + 2 ? '' : 'none';
    };
    let lock = false;
    top.onscroll = () => { if (lock) return; lock = true; body.scrollLeft = top.scrollLeft; lock = false; };
    body.onscroll = () => { if (lock) return; lock = true; top.scrollLeft = body.scrollLeft; lock = false; };
    if (trialsSyncScrollbars._fit) window.removeEventListener('resize', trialsSyncScrollbars._fit);
    trialsSyncScrollbars._fit = fit;
    window.addEventListener('resize', fit, { passive: true });
    if (window.ResizeObserver) {
        if (trialsSyncScrollbars._ro) trialsSyncScrollbars._ro.disconnect();
        trialsSyncScrollbars._ro = new ResizeObserver(fit);
        trialsSyncScrollbars._ro.observe(body);
    }
    fit();
}

function renderTrialRow(r) {
    const st = trialsEffectiveStatus(r);
    const S = TRIAL_STATUS[st] || TRIAL_STATUS.pendiente;
    const sales = trialsIsSales();
    const staff = trialsIsStaff();
    const btn = (label, fn, color) => `<button onclick="${fn}" title="${label}" style="padding:0.3rem 0.55rem; margin:0.1rem; border:none; border-radius:5px; cursor:pointer; background:${color}; color:white; font-size:0.8rem;">${label}</button>`;

    const actions = [];
    actions.push(btn('✏️ Editar', `showTrialForm('${r.id}')`, '#4b5563'));
    if (staff && !r.studentId && st !== 'no') {
        actions.push(btn('🎓 Asignar grupo', `showTrialRegisterModal('${r.id}')`, '#2563eb'));
    }
    if (r.studentId && st !== 'no' && st !== 'matriculado') {
        actions.push(btn('📲 Mensaje', `showTrialWelcome('${r.id}')`, '#16a34a'));
    }
    if (st === 'pendiente' || st === 'programada') {
        actions.push(btn('✅ Sí se matricula', `trialsSetDecision('${r.id}', 'si')`, '#059669'));
        actions.push(btn('❌ No continúa', `trialsSetDecision('${r.id}', 'no')`, '#6b7280'));
    }
    if (staff && st === 'si' && r.studentId) {
        actions.push(btn('🎓 Matricular', `trialsOpenEnrollment('${r.id}')`, '#7c3aed'));
    }
    if (staff && st === 'si' && !r.studentId) {
        actions.push(btn('🎓 Primero asígnale un grupo', `showTrialRegisterModal('${r.id}')`, '#2563eb'));
    }
    if (st === 'no' && !sales) {
        actions.push(btn('↩️ Reabrir', `trialsSetDecision('${r.id}', 'pendiente')`, '#9ca3af'));
    }

    // Test-class group + date live under the status once reception registered the person
    const trialInfo = r.trialGroupId
        ? `<div style="color:#6b7280; font-size:0.75rem;">🎓 Grupo ${trialsEsc(r.trialGroupId)} · ${trialsEsc(r.trialDate || '')}${r.loginCode ? ' · 🎟️ ' + trialsEsc(r.loginCode) : ''}</div>`
        : '';

    return `
        <tr style="border-bottom:1px solid #e5e7eb;">
            <td style="padding:0.6rem; min-width:260px;">
                <div style="font-weight:600; white-space:nowrap;">${trialsEsc(r.nombre)}</div>
                ${r.acudiente ? `<div style="color:#6b7280; font-size:0.8rem;">Acudiente: ${trialsEsc(r.acudiente)}</div>` : ''}
                ${r.notas ? `<div style="color:#6b7280; font-size:0.8rem;">📝 ${trialsEsc(r.notas)}</div>` : ''}
            </td>
            <td style="padding:0.6rem;">
                <a href="https://wa.me/57${trialsEsc(String(r.telefono || '').replace(/\D/g, ''))}" target="_blank" style="color:#2563eb;">${trialsEsc(r.telefono || '')}</a>
                ${r.correo ? `<div style="color:#6b7280; font-size:0.8rem;">${trialsEsc(r.correo)}</div>` : ''}
            </td>
            <td style="padding:0.6rem; white-space:nowrap;">${trialsEsc(r.edadCategoria || '')}${r.edad ? ` · ${trialsEsc(r.edad)} años` : ''}</td>
            ${sales ? '' : `<td style="padding:0.6rem; font-size:0.85rem;">${trialsEsc(r.createdByName || r.createdBy || '')}<div style="color:#6b7280; font-size:0.75rem;">${trialsEsc(String(r.createdAt || '').slice(0, 10))}</div></td>`}
            <td style="padding:0.6rem;">
                <span style="display:inline-block; padding:0.25rem 0.6rem; border-radius:999px; background:${S.bg}; color:${S.color}; font-size:0.8rem; white-space:nowrap;">${S.label}</span>
                ${r.decisionAt ? `<div style="color:#6b7280; font-size:0.75rem;">${trialsEsc(String(r.decisionAt).slice(0, 10))}</div>` : ''}
                ${trialInfo}
            </td>
            <td style="padding:0.6rem; white-space:nowrap;">${actions.join('')}</td>
        </tr>`;
}

window.trialsSetFilter = function(status) {
    window.trialsFilter.status = status;
    renderTrialsTab();
};

window.trialsSetSearch = function(value) {
    window.trialsFilter.q = value;
    const focusId = 'trialsSearch';
    renderTrialsTab();
    const el = document.getElementById(focusId);
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
};

// ── form (registration fields minus the enrollment ones) ───────────────────

function renderTrialForm(req = null) {
    const isEdit = !!req;
    const opt = (v, cur, label) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${label || v}</option>`;
    return `
        <div id="trialFormModal" style="position: fixed; top: 0; left: 0; right: 0; bottom: 0;
             background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;">
            <div style="background: white; padding: 2rem; border-radius: 8px; max-width: 900px; width: 90%;
                        max-height: 90vh; overflow-y: auto;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
                    <h3 style="margin:0;">${isEdit ? '✏️ Editar' : '➕ Nueva'} persona para clase de prueba</h3>
                    <button onclick="closeTrialForm()" style="background: none; border: none; font-size: 1.5rem; cursor: pointer;">✖</button>
                </div>
                <div style="background:#fffbeb; border:1px solid #fcd34d; border-radius:6px; padding:0.6rem 0.9rem; margin-bottom:1rem; font-size:0.85rem; color:#92400e;">
                    🧪 Documento, modalidad (se asume Online), grupo, fecha de inicio, tipo de curso, valor, día de pago y segundo curso <b>no se llenan aquí</b>: recepción los completa al matricular.
                </div>
                <form id="trialForm" style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">
                    <div class="form-group">
                        <label>Nombre Completo Estudiante*</label>
                        <input type="text" id="trlNombre" value="${trialsEsc(req?.nombre || '')}" required>
                    </div>
                    <div class="form-group">
                        <label>Teléfono*</label>
                        <input type="text" id="trlTelefono" value="${trialsEsc(req?.telefono || '')}" required>
                    </div>
                    <div class="form-group">
                        <label>Correo</label>
                        <input type="email" id="trlCorreo" value="${trialsEsc(req?.correo || '')}">
                    </div>
                    <div class="form-group">
                        <label>¿Adulto o niño/niña?*</label>
                        <select id="trlEdadCategoria" onchange="trialsEdadCategoriaChange()" required>
                            <option value="">Seleccionar</option>
                            ${opt('Adulto', req?.edadCategoria)}
                            ${opt('Niño', req?.edadCategoria)}
                            ${opt('Niña', req?.edadCategoria)}
                        </select>
                    </div>
                    <div class="form-group" id="trlEdadGroup" style="display:${req?.edadCategoria === 'Niño' || req?.edadCategoria === 'Niña' ? 'block' : 'none'};">
                        <label>Edad del niño/niña*</label>
                        <input type="number" id="trlEdad" min="2" max="17" value="${trialsEsc(req?.edad || '')}" placeholder="Años">
                    </div>
                    <div class="form-group">
                        <label>Nombre Completo Acudiente <small style="color:#6b7280;">(para niños)</small></label>
                        <input type="text" id="trlAcudiente" value="${trialsEsc(req?.acudiente || '')}">
                    </div>
                    <div class="form-group" style="grid-column: span 2;">
                        <label>🏫 Colegio <small style="color:#6b7280;">(opcional)</small></label>
                        ${window.ColegioPicker ? window.ColegioPicker.html('trl', req?.colegio || null) : ''}
                    </div>
                    <div class="form-group">
                        <label>Tipo Pago</label>
                        <select id="trlTipoPago">
                            ${opt('MENSUAL', req?.tipoPago || 'MENSUAL', 'Mensual')}
                            ${opt('SEMESTRAL', req?.tipoPago, 'Semestral')}
                            ${opt('POR_HORAS', req?.tipoPago, 'Por horas')}
                        </select>
                    </div>
                    <div class="form-group">
                        <label>Fuente / cómo nos conoció</label>
                        <input type="text" id="trlFuente" value="${trialsEsc(req?.fuente || '')}" placeholder="Instagram, referido, convenio…">
                    </div>
                    ${!req?.studentId ? `
                    <div style="grid-column: span 2; background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; padding:0.75rem;">
                        <div style="font-weight:700; color:#1e40af; margin-bottom:0.4rem;">🎓 Clase de prueba (opcional — si eliges grupo, se le crea su código y te doy el mensaje para enviarle)</div>
                        <div class="form-group" style="margin:0 0 .6rem;">
                            <label>Grupo — toca la tarjeta (franja · nivel · profesor · cupo)</label>
                            ${trialsBoardHTML('trlGroup', req?.trialGroupId)}
                        </div>
                        <div class="form-group" style="margin:0;">
                            <label>Fecha de la clase</label>
                            <div class="tb-daterow"><div id="trlGroupDate_chips" class="tb-dates"></div>
                            <input type="date" id="trlGroupDate" value="${trialsEsc(req?.trialDate || new Date().toISOString().slice(0, 10))}"></div>
                        </div>
                    </div>` : ''}
                    <div class="form-group" style="grid-column: span 2;">
                        <label>Notas para recepción</label>
                        <textarea id="trlNotas" rows="2" placeholder="Horario que prefiere, nivel, observaciones…">${trialsEsc(req?.notas || '')}</textarea>
                    </div>
                    <div style="grid-column: span 2; display:flex; gap:0.75rem; justify-content:flex-end;">
                        <button type="button" onclick="closeTrialForm()" class="btn" style="background:#e5e7eb;">Cancelar</button>
                        <button type="submit" id="trlSubmitBtn" class="btn btn-primary">${isEdit ? '💾 Guardar cambios' : '➕ Registrar para clase de prueba'}</button>
                    </div>
                </form>
            </div>
        </div>`;
}

// Edad: "Adulto" needs no age; "Niño"/"Niña" reveals the age box (16 Sep 2026)
window.trialsEdadCategoriaChange = function() {
    const cat = document.getElementById('trlEdadCategoria').value;
    const group = document.getElementById('trlEdadGroup');
    const input = document.getElementById('trlEdad');
    const isChild = cat === 'Niño' || cat === 'Niña';
    group.style.display = isChild ? 'block' : 'none';
    input.required = isChild;
    if (!isChild) input.value = '';
};

window.showTrialForm = async function(id = null) {
    trialsPreload(); // no espera: el <select> de grupo se llena solo cuando lleguen las salas
    const req = id ? window.TrialsManager.requests.get(id) : null;
    const container = trialsContainerEl();
    const existing = document.getElementById('trialFormModal');
    if (existing) existing.remove();
    container.insertAdjacentHTML('beforeend', renderTrialForm(req));
    document.getElementById('trialForm').onsubmit = async (e) => {
        e.preventDefault();
        const btn = document.getElementById('trlSubmitBtn');
        if (btn.disabled) return;
        btn.disabled = true;
        try {
            const v = (elId) => (document.getElementById(elId)?.value || '').trim();
            const edadCategoria = v('trlEdadCategoria');
            const isChild = edadCategoria === 'Niño' || edadCategoria === 'Niña';
            if (isChild && !v('trlEdad')) throw new Error('Indica la edad del niño/niña');
            const groupId = document.getElementById('trlGroup')?.value || '';
            const groupDate = document.getElementById('trlGroupDate')?.value || '';
            if (groupId && !groupDate) throw new Error('Indica la fecha de la clase de prueba');
            const saved = await window.TrialsManager.save({
                id: req?.id,
                nombre: v('trlNombre'),
                edadCategoria,
                edad: isChild ? v('trlEdad') : '',
                telefono: v('trlTelefono'),
                correo: v('trlCorreo').toLowerCase(),
                acudiente: v('trlAcudiente'),
                ...(window.ColegioPicker ? { colegio: window.ColegioPicker.read('trl') } : {}),
                // Documento, modalidad and the enrollment fields are completed by
                // reception at matriculation; modalidad is assumed Online for now.
                modalidad: req?.modalidad || 'Online',
                tipoPago: v('trlTipoPago'),
                fuente: v('trlFuente'),
                notas: v('trlNotas')
            });
            closeTrialForm();
            renderTrialsTab();
            if (groupId && saved && !saved.studentId) {
                window.showNotification?.('⏳ Asignando grupo y creando el código…', 'info');
                await trialsAssignAndWelcome(saved.id, groupId, groupDate);
            } else {
                window.showNotification?.(req ? '✅ Datos actualizados' : '🧪 Persona registrada para clase de prueba', 'success');
            }
        } catch (err) {
            console.error('trial save:', err);
            window.showNotification?.('❌ No se pudo guardar: ' + err.message, 'error');
            btn.disabled = false;
        }
    };
};

window.closeTrialForm = function() {
    const modal = document.getElementById('trialFormModal');
    if (modal) modal.remove();
};

// ── decision (sales) ───────────────────────────────────────────────────────

window.trialsSetDecision = async function(id, decision) {
    const req = window.TrialsManager.requests.get(id);
    if (!req) return;
    const labels = {
        si: '✅ ¿Confirmas que decidió matricularse?\n\nSe abrirá la ficha para completar la matrícula. Su código personal NO cambia.',
        no: '❌ ¿Marcar como "no continúa"?\n\nEl estudiante de prueba queda INACTIVO y su código deja de funcionar.',
        pendiente: '↩️ ¿Reabrir esta solicitud?\n\nSi tenía estudiante de prueba, se reactiva y su código vuelve a funcionar.'
    };
    if (!confirm(`${labels[decision] || '¿Continuar?'}\n\n${req.nombre}`)) return;
    try {
        await window.TrialsManager.update(id, {
            status: decision,
            decisionAt: window.TrialsManager.now(),
            decisionBy: window.TrialsManager.me()
        }, `Decisión: ${TRIAL_STATUS[decision]?.label || decision} — ${req.nombre}`);

        // ❌ / ↩️ : el estudiante de prueba se inactiva / reactiva (y con él su código en TutorBox)
        const st = req.studentId && window.StudentManager?.students?.get(req.studentId);
        if (st && (decision === 'no' || decision === 'pendiente')) {
            const wantActive = decision === 'pendiente';
            const isActive = (st.status || 'active') === 'active';
            if (wantActive !== isActive) {
                try {
                    await window.StudentManager.toggleStudentStatus(st.id, wantActive
                        ? { reason: 'Clase de prueba reabierta', notes: 'Reactivado desde Clases de prueba' }
                        : { date: new Date().toISOString().slice(0, 10), reason: 'Clase de prueba: no continúa', notes: 'Inactivado desde Clases de prueba' });
                    if (typeof window.syncStatusToTutorBox === 'function') window.syncStatusToTutorBox(st.id);
                } catch (e) {
                    window.showNotification?.('⚠️ Estado guardado, pero no se pudo cambiar el estudiante: ' + e.message, 'warning');
                }
            }
        }
        renderTrialsTab();
        if (decision === 'si') {
            if (req.studentId) {
                window.showNotification?.('🎉 Decidió matricularse — abriendo la ficha para completar la matrícula…', 'success');
                await window.trialsOpenEnrollment(id);
            } else {
                window.showNotification?.('🎉 Marcado. Primero asígnale un grupo para crear su ficha y su código.', 'info');
                await window.showTrialRegisterModal(id);
            }
        } else {
            window.showNotification?.(decision === 'no' ? '❌ No continúa: estudiante inactivo y código desactivado' : 'Solicitud reabierta', 'success');
        }
    } catch (err) {
        window.showNotification?.('❌ No se pudo actualizar: ' + err.message, 'error');
    }
};

// ── register for the test class (reception) ────────────────────────────────

window.showTrialRegisterModal = async function(id) {
    const req = window.TrialsManager.requests.get(id);
    if (!req) return;
    trialsPreload(); // no espera: abre ya; el <select> se refresca al llegar las salas
    const today = new Date().toISOString().slice(0, 10);
    const container = trialsContainerEl();
    const existing = document.getElementById('trialRegisterModal');
    if (existing) existing.remove();
    container.insertAdjacentHTML('beforeend', `
        <div id="trialRegisterModal" style="position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;">
            <div style="background: white; padding: 1.5rem 2rem; border-radius: 8px; max-width: 1040px; width: 94%; max-height: 92vh; overflow-y: auto;">
                <h3 style="margin-top:0;">🧪 Registrar en Test Class</h3>
                <p style="color:#4b5563; font-size:0.9rem; margin-top:0;">
                    Se crea el estudiante <b>${trialsEsc(req.nombre)}</b> con modalidad <b>Prueba</b> y sin valor, dentro del
                    grupo elegido, con su <b>código personal</b> de clase. Tipo de curso, valor y día de pago se completan al matricular.
                </p>
                <div class="form-group">
                    <label>Grupo* — toca la tarjeta (franja · nivel · profesor · cupo)</label>
                    ${trialsBoardHTML('trlRegGroup', req.trialGroupId)}
                </div>
                <div class="form-group">
                    <label>Fecha de la clase de prueba*</label>
                    <div class="tb-daterow"><div id="trlRegDate_chips" class="tb-dates"></div>
                    <input type="date" id="trlRegDate" value="${trialsEsc(req.trialDate || today)}"></div>
                </div>
                <div style="display:flex; gap:0.75rem; justify-content:flex-end; margin-top:1rem;">
                    <button onclick="document.getElementById('trialRegisterModal').remove()" class="btn" style="background:#e5e7eb;">Cancelar</button>
                    <button id="trlRegBtn" onclick="trialsRegisterStudent('${id}')" class="btn btn-primary">🧪 Crear estudiante de prueba</button>
                </div>
            </div>
        </div>`);
};

window.trialsRegisterStudent = async function(id) {
    const req = window.TrialsManager.requests.get(id);
    if (!req) return;
    const groupId = document.getElementById('trlRegGroup')?.value;
    const date = document.getElementById('trlRegDate')?.value;
    if (!groupId) { window.showNotification?.('Elige un grupo', 'error'); return; }
    if (!date) { window.showNotification?.('Indica la fecha de la clase de prueba', 'error'); return; }
    const btn = document.getElementById('trlRegBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Creando…'; }
    try {
        document.getElementById('trialRegisterModal')?.remove();
        await trialsAssignAndWelcome(id, groupId, date);
    } catch (err) {
        console.error('trial register:', err);
        window.showNotification?.('❌ No se pudo crear el estudiante: ' + err.message, 'error');
        if (btn) { btn.disabled = false; btn.textContent = '🧪 Crear estudiante de prueba'; }
    }
};

// ── enrollment (reception): open the normal student form ───────────────────

window.trialsOpenEnrollment = async function(id) {
    const req = window.TrialsManager.requests.get(id);
    if (!req || !req.studentId) return;
    if (typeof window.openModule !== 'function') {
        window.showNotification?.('Abre el módulo Estudiantes y busca a ' + req.nombre, 'info');
        return;
    }
    window.openModule('Students');
    // Wait for the Students module to mount and load its cache, then open the form
    const started = Date.now();
    while (Date.now() - started < 8000) {
        await new Promise(r => setTimeout(r, 250));
        if (document.getElementById('studentsContainer') && window.StudentManager?.students?.get(req.studentId)
            && typeof window.showStudentForm === 'function' && !document.querySelector('#studentsContainer .loading-spinner')) {
            await window.showStudentForm(req.studentId);
            window.showNotification?.('🎓 Completa grupo, fecha de inicio, tipo de curso, valor y día de pago; cambia la modalidad de Prueba a la real.', 'info');
            return;
        }
    }
    window.showNotification?.('El módulo Estudiantes tardó en cargar — busca a ' + req.nombre + ' y edítalo.', 'warning');
};

// ── live badge: pending people (reception + admin) ─────────────────────────
//
// Listens to trialRequests in real time. "Pending" = added by sales and not yet
// registered in a Test Class (status pendiente, no studentId). The count shows as
// a red badge on the 🧪 tab button and on the Módulos Escolares button; a toast
// fires when a NEW person arrives during the session.

window.trialsPendingCount = 0;

window.trialsUpdateBadges = function(count) {
    if (typeof count === 'number') window.trialsPendingCount = count;
    const n = window.trialsPendingCount;
    const targets = [document.getElementById('trialsTab'), ...document.querySelectorAll('[data-trials-btn]')];
    targets.forEach(el => {
        if (!el) return;
        let badge = el.querySelector('.trials-badge');
        if (!n) { if (badge) badge.remove(); return; }
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'trials-badge';
            badge.style.cssText = 'position:absolute; top:-6px; right:-6px; min-width:20px; height:20px; padding:0 6px; border-radius:999px; background:#dc2626; color:white; font-size:0.75rem; font-weight:700; line-height:20px; text-align:center; box-shadow:0 1px 3px rgba(0,0,0,0.3); pointer-events:none;';
            if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
            el.appendChild(badge);
        }
        badge.textContent = n > 99 ? '99+' : String(n);
        badge.title = `${n} persona(s) pendiente(s) de clase de prueba`;
    });
};

window.trialsStartWatcher = function() {
    if (window._trialsWatcherOn || trialsIsSales()) return;
    const db = window.firebaseModules?.database;
    if (!db || !db.onValue || !window.FirebaseData?.database) return;
    window._trialsWatcherOn = true;
    let seenIds = null;
    db.onValue(db.ref(window.FirebaseData.database, 'trialRequests'), (snap) => {
        const data = snap.val() || {};
        // keep the module cache fresh so an open list re-renders with live data
        window.TrialsManager.requests.clear();
        for (const [id, r] of Object.entries(data)) window.TrialsManager.requests.set(id, { ...r, id });
        window.TrialsManager.loaded = true;

        const pending = Object.values(data).filter(r => r && (r.status || 'pendiente') === 'pendiente' && !r.studentId);
        window.trialsUpdateBadges(pending.length);

        const ids = new Set(Object.keys(data));
        if (seenIds) {
            const fresh = Object.entries(data).filter(([id]) => !seenIds.has(id)).map(([, r]) => r);
            if (fresh.length && typeof window.showNotification === 'function') {
                const who = fresh.map(r => r.nombre).filter(Boolean).join(', ');
                window.showNotification(`🧪 Nueva persona para clase de prueba: ${who} — abre 🧪 Clases de prueba`, 'info', 10000);
            }
        }
        seenIds = ids;
        if (trialsContainerEl() && trialsContainerEl().querySelector('table, [id="trialsSearch"]')) renderTrialsTab();
    }, (err) => console.warn('trials watcher:', err.message));
};

// Start once the user is authenticated (the bar and tabs may appear later — the
// badge helper is also called by school-buttons.js after it builds the bar).
(function trialsBoot() {
    const tick = setInterval(() => {
        if (window.FirebaseData?.currentUser && window.userRole) {
            clearInterval(tick);
            window.trialsStartWatcher();
        }
    }, 1000);
})();

console.log('✅ Trials module loaded');

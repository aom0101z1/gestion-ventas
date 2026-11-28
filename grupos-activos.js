// grupos-activos.js — 📚 Grupos activos (26 Nov 2026, fundador)
// Módulo de SOLO LECTURA para ventas (Felipe): todos los grupos activos en un tablero por
// franja y, al tocar uno, su ficha completa: libro · unidad · nivel MCER (en vivo desde la
// sala de TutorBox), profesor, horario, cupo, estudiantes y asistencia de las últimas clases.
// Sirve para ofrecer clases: "¿qué grupo de A2 hay los sábados, con quién, y cuántos cupos?"
//
// Datos: Grupos 2.0 + Estudiantes (CRM), salas en vivo (getClassLinks, ya usado por Clases de
// prueba) y asistencia (CF getGroupsAttendance de TutorBox). CERO escrituras.
// Reutiliza los ayudantes del tablero de trials.js (trialsLiveRooms, trialsCefr, …).
(function () {
    'use strict';
    console.log('📚 Loading Grupos activos module...');

    const CF_BASE = 'https://us-central1-tutorbox-4d7c9.cloudfunctions.net';
    const ADMIN_KEY = 'tbx-admin-2026-cb-provision-k9x7m'; // la misma llave del puente CRM → TutorBox (grupos2.js)
    const LAST_CLASSES = 8;

    const GA = { rows: [], selected: null, q: '', cefr: '', fam: '', att: null, attAt: 0, attError: null, loading: false, liveOk: false };

    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const norm = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

    function css() {
        if ($('gaCss')) return;
        const st = document.createElement('style');
        st.id = 'gaCss';
        st.textContent = `
.ga{max-width:1320px;margin:0 auto;color:#15233a;font-size:.92rem}
.ga-top{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-bottom:10px}
.ga-top input[type=search]{flex:1 1 240px;max-width:360px;padding:8px 12px;border:1.5px solid #d6dee8;border-radius:10px;font:inherit}
.ga-chip{font:inherit;font-size:.8rem;padding:5px 11px;border-radius:999px;border:1.5px solid #d6dee8;background:#fff;color:#15233a;cursor:pointer}
.ga-chip.on{border-color:#0f8f7f;background:#d9f2ee;font-weight:700}
.ga-btn{font:inherit;font-size:.82rem;padding:7px 12px;border-radius:8px;border:1.5px solid #d6dee8;background:#fff;cursor:pointer;color:#15233a;text-decoration:none;display:inline-block}
.ga-btn:hover{border-color:#64748b}
.ga-sum{color:#5b6b82;font-size:.82rem;margin-left:auto}
.ga-free{color:#047857;font-weight:700}
.ga-note{background:#fffbeb;border:1px solid #f3dca0;color:#92400e;border-radius:8px;padding:6px 10px;font-size:.82rem;margin:8px 0}
.ga-detail{margin-top:16px;border:2px solid #0f8f7f;border-radius:14px;background:#fff;overflow:hidden}
.ga-dh{background:#eefaf7;padding:14px 16px;display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center}
.ga-dh h3{margin:0;font-size:1.25rem}
.ga-lvl{font-family:ui-monospace,Consolas,monospace;font-weight:700;background:#0f8f7f;color:#fff;border-radius:8px;padding:4px 10px;font-size:1rem}
.ga-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;padding:14px 16px;border-bottom:1px solid #e3e9f0}
.ga-fact small{display:block;font-size:.68rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#5b6b82}
.ga-fact b{font-size:.98rem}
.ga-fact span{display:block;font-size:.78rem;color:#5b6b82}
.ga-tw{overflow-x:auto;padding:6px 16px 16px}
.ga-t{border-collapse:collapse;width:100%;font-size:.86rem}
.ga-t th{text-align:left;font-size:.68rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#5b6b82;padding:8px 8px 6px;border-bottom:1.5px solid #d6dee8;white-space:nowrap}
.ga-t td{padding:6px 8px;border-bottom:1px solid #eef2f6;white-space:nowrap}
.ga-t th.d,.ga-t td.d{text-align:center;font-family:ui-monospace,Consolas,monospace;padding-left:5px;padding-right:5px}
.ga-y{color:#047857;font-weight:700}.ga-n{color:#cbd5e1}
.ga-pct{font-weight:700}.ga-pct.lo{color:#b91c1c}.ga-pct.mid{color:#b45309}.ga-pct.hi{color:#047857}
.ga-muted{color:#94a3b8}
.ga-tag{font-size:.68rem;font-weight:700;border-radius:999px;padding:2px 8px;background:#f1f5f9;color:#475569}
.ga-tag.warn{background:#fef3c7;color:#92400e}
.tb-card.ga-sel{border-color:#0f8f7f;box-shadow:0 0 0 3px #d9f2ee}
.tb-card.ga-dim{opacity:.28}
`;
        document.head.appendChild(st);
    }

    // ── datos ────────────────────────────────────────────────────────────────
    /** Estudiantes ACTIVOS de un grupo: unión de group.studentIds y de la ficha (grupo / grupo2). */
    function membersOf(g) {
        const sm = window.StudentManager?.students;
        if (!sm) return [];
        const gid = String(g.groupId);
        const ids = new Set((g.studentIds || []).map(String));
        sm.forEach((s, id) => {
            if (String(s.grupo ?? '').trim() === gid || String(s.grupo2 ?? '').trim() === gid) ids.add(String(id));
        });
        const out = [];
        ids.forEach(id => {
            const s = sm.get(id);
            if (s && (s.status || 'active') === 'active') out.push({ id, s, gid, trial: String(s.modalidad || '').trim().toLowerCase() === 'prueba' });
        });
        return out.sort((a, b) => String(a.s.nombre || '').localeCompare(String(b.s.nombre || ''), 'es'));
    }

    /** Filas del tablero: salas en vivo con su(s) grupo(s) + grupos activos del CRM sin sala. */
    function buildRows() {
        const live = typeof trialsLiveRooms === 'function' ? trialsLiveRooms() : [];
        const seen = new Set();
        for (const x of live) for (const g of (x.gs && x.gs.length ? x.gs : (x.g ? [x.g] : []))) seen.add(String(g.groupId));
        const groups = window.GroupsManager2?.groups ? Array.from(window.GroupsManager2.groups.values()) : [];
        for (const g of groups) {
            const gid = String(g.groupId);
            if (seen.has(gid) || g.status === 'inactive' || g.status === 'completed' || g.hidden) continue;
            if (Number(g.groupId) >= 990) continue; // 🧪 grupos Test
            seen.add(gid);
            live.push({ room: {}, g, gs: [g], slot: typeof trialsSlotOfGroup === 'function' ? trialsSlotOfGroup(g) : 'otro', num: Number(g.groupId), noRoom: true });
        }
        GA.rows = live.map((x, i) => {
            const gs = (x.gs && x.gs.length) ? x.gs : (x.g ? [x.g] : []);
            const r = x.room || {}, g = x.g;
            const book = r.book != null ? r.book : (g ? g.book : null);
            const unit = r.unit != null ? r.unit : (g ? g.unit : null);
            // 🧪 las fichas de modalidad "Prueba" (clases de prueba) NO cuentan como matriculados:
            // van aparte, y ni el cupo ni el % de asistencia las incluyen.
            const all = gs.flatMap(membersOf);
            const members = all.filter(m => !m.trial), trials = all.filter(m => m.trial);
            const max = gs.reduce((a, y) => a + (y.maxStudents || 8), 0);
            return {
                key: r.code ? 'r' + r.code : 'g' + (g ? g.groupId : i),
                x, gs, g, room: r, slot: x.slot, book, unit,
                bn: trialsBookNum(book), cefr: trialsCefr(book), fam: trialsFamily(book),
                teacher: r.teacherName || (g && g.teacherName) || 'Sin profesor',
                members, trials, max, free: Math.max(0, max - members.length)
            };
        });
    }

    async function loadAttendance(force) {
        if (!force && GA.att && Date.now() - GA.attAt < 5 * 60 * 1000) return GA.att;
        const groups = {};
        for (const row of GA.rows) {
            if (!row.room.code) continue;
            for (const g of row.gs) groups[g.groupId] = String(row.room.code);
        }
        if (!Object.keys(groups).length) { GA.att = {}; return GA.att; }
        try {
            const r = await fetch(`${CF_BASE}/getGroupsAttendance`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-admin-key': ADMIN_KEY },
                body: JSON.stringify({ groups, last: LAST_CLASSES })
            });
            const j = await r.json();
            if (!r.ok || !j.byGroup) throw new Error(j.error || r.status);
            GA.att = j.byGroup; GA.attAt = Date.now(); GA.attError = null;
        } catch (e) {
            console.warn('getGroupsAttendance:', e.message);
            GA.att = GA.att || {}; GA.attError = e.message || 'error';
        }
        return GA.att;
    }

    /** Asistencia de una fila: fechas (más reciente primero) y, por estudiante, presentes. */
    function attendanceOf(row) {
        const first = row.gs.map(g => GA.att && GA.att[String(g.groupId)]).find(Boolean);
        if (!first || !first.dates || !first.dates.length) return null;
        const uidOf = (m) => m.s.tutorboxUid || (GA.att[String(m.gid)]?.uids || {})[m.id] || null;
        const per = new Map();
        let hit = 0, total = 0;
        for (const m of row.members.concat(row.trials)) {
            const uid = uidOf(m);
            if (!uid) { per.set(m.id, null); continue; }
            const marks = first.dates.map(d => !!(first.present[d] && first.present[d][uid]));
            const n = marks.filter(Boolean).length;
            per.set(m.id, { marks, n });
            if (!m.trial) { hit += n; total += marks.length; }
        }
        return { dates: first.dates, per, pct: total ? Math.round(hit * 100 / total) : null };
    }

    // ── pintar ───────────────────────────────────────────────────────────────
    function matches(row) {
        if (GA.cefr && row.cefr !== GA.cefr) return false;
        if (GA.fam && row.fam !== GA.fam) return false;
        if (!GA.q) return true;
        const hay = norm([row.teacher, row.room.title, row.room.code, row.cefr, row.fam,
            'book ' + (row.bn ?? ''), 'libro ' + (row.bn ?? ''),
            ...row.gs.map(g => `g${g.groupId} ${g.groupId} ${g.displayName || ''}`),
            ...row.members.concat(row.trials).map(m => m.s.nombre)].join(' '));
        return norm(GA.q).split(/\s+/).filter(Boolean).every(w => hay.includes(w));
    }

    function cardHTML(row) {
        const lv = `<span class="tb-lv"><small class="tb-bk">Book</small>${row.bn == null ? '?' : row.bn}<small>${row.unit ? 'U' + row.unit : ''}${row.unit && row.cefr ? ' · ' : ''}${row.cefr ? `<span class="tb-cefr">${row.cefr}</span>` : ''}${!row.unit && !row.cefr ? '&nbsp;' : ''}</small></span>`;
        const fam = row.fam ? `<span class="tb-fam">${row.fam}</span>` : '';
        const gid = row.gs.length ? row.gs.map(g => 'G' + g.groupId).join(' + ') : 'sin grupo CRM';
        const n = row.members.length;
        const cupo = row.gs.length
            ? `<span title="Registrados en el CRM">👥 ${n} registrado${n === 1 ? '' : 's'}</span>`
            : '';
        const tri = row.trials.length ? `<span title="En clase de prueba">🧪 ${row.trials.length}</span>` : '';
        let sched = '';
        if (row.slot === 'otro') {
            const g = row.g;
            const t = row.room.start ? trialsRoomSchedule(row.room)
                : g ? `${g.daysShort || ''} ${trialsFmtTime(g.startTime)}`.trim() : '';
            if (t) sched = `<span>${esc(t)}</span>`;
        }
        const cls = `tb-card${GA.selected === row.key ? ' ga-sel' : ''}${matches(row) ? '' : ' ga-dim'}`;
        return `<button type="button" class="${cls}" onclick="gaSelect('${row.key}')">
            ${lv}<span class="tb-who">${esc(row.teacher)}</span>
            <span class="tb-meta"><span class="tb-gid">${gid}</span>${cupo}${tri}${sched}${fam}</span>
        </button>`;
    }

    function boardHTML() {
        let cols = '';
        for (const s of TRIAL_SLOTS) {
            const rows = GA.rows.filter(r => r.slot === s.key)
                .sort((a, b) => (a.bn ?? 99) - (b.bn ?? 99) || (a.unit || 0) - (b.unit || 0));
            if (!rows.length) continue;
            cols += `<div class="tb-col"><div class="tb-head ${s.cls}"><b>${s.days}</b>${s.hours ? `<span class="tb-h">${s.hours}</span>` : ''}<small>${rows.length} grupo${rows.length === 1 ? '' : 's'}</small></div>${rows.map(cardHTML).join('')}</div>`;
        }
        return cols ? `<div class="tb-board">${cols}</div>` : '<div class="tb-empty">— No hay grupos activos —</div>';
    }

    function fmtDate(iso) {
        const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (!m) return '';
        return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    function waHref(tel) {
        const first = String(tel || '').split(/[\/,;]+/)[0].replace(/\D/g, '');
        if (first.length < 10) return '';
        return 'https://wa.me/' + (first.length === 10 ? '57' + first : first);
    }

    function detailHTML(row) {
        const slot = TRIAL_SLOTS.find(s => s.key === row.slot);
        const g = row.g, r = row.room;
        const gid = row.gs.length ? row.gs.map(y => 'G' + y.groupId).join(' + ') : 'Sala sin grupo CRM';
        const bookName = (typeof window.tbxBookName === 'function' && row.book != null) ? window.tbxBookName(row.book) : `Book ${row.bn ?? '?'}`;
        const sched = row.slot !== 'otro' && slot ? `${slot.days} · ${slot.hours}`
            : r.start ? trialsRoomSchedule(r)
            : g ? `${g.daysShort || (g.days || []).join(', ')} · ${trialsFmtTime(g.startTime)}–${trialsFmtTime(g.endTime)}` : '—';
        let next = '';
        const dow = slot && slot.dow ? slot.dow : String(r.days || '').split(',').filter(Boolean).map(Number);
        if (dow.length) {
            const d = trialsNextDates(dow, 1)[0];
            if (d) next = d.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'short' });
        }
        let lastTxt = '—', lastSub = '';
        if (r.lastActivity) {
            const d0 = new Date(Number(r.lastActivity)); d0.setHours(0, 0, 0, 0);
            const t0 = new Date(); t0.setHours(0, 0, 0, 0);
            const days = Math.round((t0 - d0) / 864e5);
            lastTxt = new Date(Number(r.lastActivity)).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
            lastSub = days <= 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`;
        }
        const att = GA.att ? attendanceOf(row) : null;
        const n = row.members.length;
        const ages = row.members.map(m => Number(m.s.edad)).filter(a => Number.isFinite(a) && a > 0);
        const ageTxt = ages.length ? `${Math.min(...ages)}–${Math.max(...ages)} años` : '—';
        const cat = g && g.ageCategory && window.GroupsManager2?.ageCategories?.[g.ageCategory]?.name;
        const link = r.code ? `https://tutorbox.app/class?c=${r.code}` : '';

        const fact = (label, big, sub) => `<div class="ga-fact"><small>${label}</small><b>${big}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
        const facts = [
            fact('Nivel', `${esc(bookName)}${row.unit ? ' · Unidad ' + row.unit : ''}`, `${row.cefr ? 'MCER ' + row.cefr : ''}${r.code ? ' · en vivo desde la sala' : ' · dato del CRM'}`),
            fact('Profesor', esc(row.teacher), g && g.teacherName && r.teacherName && norm(g.teacherName) !== norm(r.teacherName) ? `en el CRM: ${esc(g.teacherName)}` : ''),
            fact('Horario', esc(sched), next ? `Próxima clase: ${esc(next)}` : ''),
            // 26 Nov 2026 (fundador): solo el número de registrados — sin "lleno" ni cupos: el cupo
            // del CRM está desactualizado y varios registrados ya no asisten (ver asistencia abajo).
            fact('Registrados', row.gs.length ? String(n) : '—', row.trials.length ? `🧪 ${row.trials.length} en prueba (aparte)` : ''),
            fact('Edades', esc(ageTxt), esc(cat || row.fam || '')),
            fact('Última clase', esc(lastTxt), esc(lastSub)),
            fact('Asistencia', att && att.pct != null ? `${att.pct}%` : '—', att ? `matriculados · últimas ${att.dates.length} clases` : (GA.att ? 'sin registros' : 'cargando…')),
            fact('Sala TutorBox', r.code ? esc(r.code) : 'Sin sala', g ? esc([g.modality, g.room || g.location].filter(Boolean).join(' · ')) : '')
        ].join('');

        const dates = att ? att.dates : [];
        const multi = row.gs.length > 1;
        const head = `<tr><th>#</th><th>Estudiante</th>${multi ? '<th>Grupo</th>' : ''}<th>Edad</th><th>Teléfono</th><th>Inicio / prueba</th>
            ${dates.map(d => `<th class="d" title="${esc(d)}">${esc(d.slice(8, 10))}/${esc(d.slice(5, 7))}</th>`).join('')}
            ${dates.length ? '<th class="d">Asistió</th>' : ''}</tr>`;
        const cols = 5 + (multi ? 1 : 0) + (dates.length ? dates.length + 1 : 0);
        const tr = (m, i) => {
            const s = m.s, a = att ? att.per.get(m.id) : undefined;
            const wa = waHref(s.telefono);
            let cells = '';
            if (dates.length) {
                if (a) {
                    const pct = Math.round(a.n * 100 / dates.length);
                    cells = a.marks.map(ok => `<td class="d">${ok ? '<span class="ga-y">✓</span>' : '<span class="ga-n">✗</span>'}</td>`).join('')
                        + `<td class="d"><span class="ga-pct ${m.trial ? '' : pct < 50 ? 'lo' : pct < 75 ? 'mid' : 'hi'}">${a.n}/${dates.length}</span></td>`;
                } else {
                    cells = `<td class="d ga-muted" colspan="${dates.length + 1}">sin cuenta TutorBox enlazada</td>`;
                }
            }
            return `<tr><td class="ga-muted">${i + 1}</td><td><b>${esc(s.nombre || m.id)}</b></td>
                ${multi ? `<td class="ga-muted">G${esc(m.gid)}</td>` : ''}
                <td>${esc(s.edad || '—')}</td>
                <td>${wa ? `<a href="${wa}" target="_blank" rel="noopener">${esc(s.telefono)}</a>` : esc(s.telefono || '—')}</td>
                <td>${esc(fmtDate(s.fechaInicio) || '—')}</td>${cells}</tr>`;
        };
        const body = row.members.map(tr).join('')
            + (row.trials.length ? `<tr><td colspan="${cols}" style="padding-top:14px"><span class="ga-tag warn">🧪 En clase de prueba (${row.trials.length}) — se listan aparte</span></td></tr>` + row.trials.map(tr).join('') : '');

        const attNote = GA.attError
            ? `<div class="ga-note" style="margin:10px 16px 0">La asistencia no está disponible en este momento (${esc(GA.attError)}). El resto de la ficha sí está al día.</div>` : '';

        return `<div class="ga-detail" id="gaDetail">
            <div class="ga-dh">
                <span class="ga-lvl">Book ${row.bn ?? '?'}${row.unit ? ' · U' + row.unit : ''}${row.cefr ? ' · ' + row.cefr : ''}</span>
                <h3>${esc(gid)} · ${esc(row.teacher)}</h3>
                <span style="flex:1"></span>
                ${link ? `<button class="ga-btn" onclick="gaCopy('${link}')">🔗 Copiar enlace de la clase</button>` : ''}
                <button class="ga-btn" onclick="gaCopySummary()">📋 Copiar resumen</button>
                <button class="ga-btn" onclick="gaSelect(null)">✖ Cerrar</button>
            </div>
            <div class="ga-facts">${facts}</div>
            ${attNote}
            <div class="ga-tw">${row.members.length + row.trials.length
                ? `<table class="ga-t"><thead>${head}</thead><tbody>${body}</tbody></table>`
                : `<div class="tb-empty">${row.gs.length ? 'Este grupo no tiene estudiantes activos en el CRM.' : 'Esta sala de TutorBox no está enlazada a un grupo del CRM, por eso no hay lista de estudiantes.'}</div>`}</div>
        </div>`;
    }

    function sumHTML() {
        const withGroup = GA.rows.filter(r => r.gs.length);
        const students = withGroup.reduce((a, r) => a + r.members.length, 0);
        const free = withGroup.reduce((a, r) => a + r.free, 0);
        const shown = GA.rows.filter(matches).length;
        return `${shown === GA.rows.length ? GA.rows.length : `${shown} de ${GA.rows.length}`} grupos · ${students} registrados`;
    }

    function render() {
        const c = $('gruposActivosContainer');
        if (!c) return;
        const chip = (kind, val, label) => `<button class="ga-chip${GA[kind] === val ? ' on' : ''}" onclick="gaFilter('${kind}','${val}')">${label}</button>`;
        const sel = GA.rows.find(r => r.key === GA.selected);
        c.innerHTML = `<div class="ga">
            <div class="ga-top">
                <input type="search" id="gaSearch" placeholder="Buscar: profesor, libro, grupo, estudiante…" value="${esc(GA.q)}" oninput="gaSearch(this.value)">
                ${['A1', 'A2', 'B1', 'B2'].map(l => chip('cefr', l, l)).join('')}
                <span class="ga-muted">|</span>
                ${['Kids', 'Teens', 'Adultos'].map(f => chip('fam', f, f)).join('')}
                <button class="ga-btn" onclick="gaReload()">↻ Actualizar</button>
                <span class="ga-sum" id="gaSum">${sumHTML()}</span>
            </div>
            ${GA.liveOk ? '' : '<div class="ga-note">TutorBox no respondió: el libro y la unidad son los del CRM y pueden estar desactualizados. Toca ↻ Actualizar.</div>'}
            ${typeof trialsCefrLegendHTML === 'function' ? trialsCefrLegendHTML() : ''}
            <div id="gaBoard">${boardHTML()}</div>
            <div id="gaDetailBox">${sel ? detailHTML(sel) : '<div class="tb-empty" style="margin-top:12px">👆 Toca un grupo para ver su nivel, profesor, estudiantes y asistencia.</div>'}</div>
        </div>`;
    }

    /** Repinta tablero + ficha sin tocar la caja de búsqueda (no pierde el foco al escribir). */
    function repaint() {
        const b = $('gaBoard'), d = $('gaDetailBox'), s = $('gaSum');
        if (!b || !d) return render();
        b.innerHTML = boardHTML();
        const sel = GA.rows.find(r => r.key === GA.selected);
        d.innerHTML = sel ? detailHTML(sel) : '<div class="tb-empty" style="margin-top:12px">👆 Toca un grupo para ver su nivel, profesor, estudiantes y asistencia.</div>';
        if (s) s.innerHTML = sumHTML();
    }

    // ── acciones ─────────────────────────────────────────────────────────────
    window.gaSelect = function (key) {
        GA.selected = key || null;
        repaint();
        if (key) $('gaDetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    window.gaSearch = function (v) { GA.q = v || ''; repaint(); };
    window.gaFilter = function (kind, val) { GA[kind] = GA[kind] === val ? '' : val; render(); };
    window.gaCopy = function (text) {
        (navigator.clipboard?.writeText(text) || Promise.reject()).then(
            () => window.showNotification?.('📋 Copiado', 'success'),
            () => window.showNotification?.('No se pudo copiar', 'error'));
    };
    /** Texto corto del grupo para pegar en WhatsApp al ofrecer la clase (sin datos de estudiantes). */
    window.gaCopySummary = function () {
        const row = GA.rows.find(r => r.key === GA.selected);
        if (!row) return;
        const slot = TRIAL_SLOTS.find(s => s.key === row.slot);
        const sched = row.slot !== 'otro' && slot ? `${slot.days}, ${slot.hours}` : (row.room.start ? trialsRoomSchedule(row.room) : '');
        const lines = [
            `Book ${row.bn ?? '?'}${row.unit ? ' · Unidad ' + row.unit : ''}${row.cefr ? ' · Nivel ' + row.cefr : ''}`,
            sched ? `Horario: ${sched}` : '',
            `Profesor: ${row.teacher}`
        ].filter(Boolean);
        window.gaCopy(lines.join('\n'));
    };
    window.gaReload = async function () {
        await load(true);
    };

    async function load(force) {
        const c = $('gruposActivosContainer');
        if (!c || GA.loading) return;
        GA.loading = true;
        if (!GA.rows.length || force) c.innerHTML = '<div style="text-align:center;padding:3rem"><div class="loading-spinner"></div><p>Leyendo grupos, estudiantes y salas en vivo…</p></div>';
        try {
            if (window.StudentManager) { if (force && window.StudentManager.loadStudents) await window.StudentManager.loadStudents(); else await window.StudentManager.init(); }
            if (window.GroupsManager2) await window.GroupsManager2.init(!!force || !window.GroupsManager2.initialized);
            try { await window.loadTutorBoxBooks?.(); } catch (_) {}
            try { await window.loadGroupsLive?.(!!force); } catch (_) {}
            GA.liveOk = !!((window._tbxLinks && window._tbxLinks.live) || []).length;
            if (typeof trialsBoardCss === 'function') trialsBoardCss();
            buildRows();
            if (GA.selected && !GA.rows.some(r => r.key === GA.selected)) GA.selected = null;
            render();
            // asistencia en segundo plano: el tablero no espera
            loadAttendance(force).then(() => { if ($('gaBoard')) repaint(); });
        } catch (e) {
            console.error('Grupos activos:', e);
            c.innerHTML = `<div style="padding:2rem;text-align:center;color:#ef4444;">❌ Error cargando los grupos: ${esc(e.message || e)}</div>`;
        } finally {
            GA.loading = false;
        }
    }

    window.loadGruposActivosTab = async function () {
        const c = $('gruposActivosContainer');
        if (!c) { console.error('❌ gruposActivosContainer not found'); return; }
        const pe = window.PermissionEnforcer;
        if (pe && pe.isReady && !pe.hasPermission('gruposActivos')) {
            c.innerHTML = '<div style="padding:3rem;text-align:center;color:#6b7280;">🚫 No tienes permiso para este módulo (Admin → Ver Permisos).</div>';
            return;
        }
        if (typeof trialsLiveRooms !== 'function' || !window.GroupsManager2) {
            c.innerHTML = '<div style="padding:2rem;text-align:center;color:#ef4444;">❌ Grupos 2.0 o Clases de prueba no están disponibles</div>';
            return;
        }
        css();
        GA.q = ''; GA.cefr = ''; GA.fam = '';
        await load(false);
    };

    console.log('✅ Grupos activos module loaded');
})();

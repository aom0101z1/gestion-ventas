// documentacion.js — 📁 Documentación de estudiantes (v1, 14 dic 2026)
//
// The founder: «Crea una nueva función en la plataforma en el CRM que sea Documentación en la cual se guarde cualquier
// documentación relacionada con los estudiantes, en este caso certificado de nivel» and «todo certificado que enviemos
// diferente a lo que está en el CRM debe ser guardado en información del estudiante».
//
// THIS MODULE IS A VIEW (v1). It only READS
//   documentacion/registros/{studentId}/{docId} = { id, studentId, studentName, tipo, titulo, fecha, nivel?, referencia?,
//       nombreEnDocumento?, detalle?, archivo: { path, token, nombre, mime, bytes }, estado, origen, creadoPor, creadoEn }
// The records and the files are written by the founder's assistant (C:/Dev/Asistente/scripts/lib/documentos.js): every
// certificate it makes (study, level) is saved by itself, and any other file the founder sends it for a student.
// The files live in TutorBox Storage (crmDocumentos/…; the CRM project has no Storage) and open with their download
// token, like the receipts of recibo.html. Level certificates carry a reference number (DDMMAAAA-consecutivo) that is
// printed on the certificate: searching that number here answers «¿este certificado es de ustedes?».
//
// Two places:
//   · school module «📁 Documentación» (school-buttons.js → loadDocumentacionTab; permission `documentacion`):
//     every document, search by student, reference number or kind.
//   · the card «📁 Documentación» in the ficha of Estudiantes unificado (window.Documentacion.fichaHtml).
// Rules: database.rules.json → documentacion (read for signed-in staff except the sales role; no web writes).

(function () {
    'use strict';

    const BUCKET = 'tutorbox-4d7c9.firebasestorage.app';
    const TIPOS = {
        certificado_nivel: { icon: '🏅', label: 'Certificado de nivel' },
        certificado_estudio: { icon: '🎓', label: 'Certificado de estudio' },
        constancia: { icon: '✉️', label: 'Constancia o carta' },
        identidad: { icon: '🪪', label: 'Documento de identidad' },
        contrato: { icon: '✍️', label: 'Contrato o reglamento firmado' },
        autorizacion: { icon: '📝', label: 'Autorización o permiso' },
        otro: { icon: '📄', label: 'Otro documento' }
    };
    const FRESH_MS = 60 * 1000;
    const MAX_ROWS = 300;

    const D = {
        byStudent: null,   // { studentId: { docId: record } } · null = not readable (no permission / rules not published)
        error: '',
        at: 0,
        loading: null,
        q: '',
        tipo: ''
    };

    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const fmtDate = (s) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
        return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
    };
    const tipoOf = (r) => TIPOS[r && r.tipo] || TIPOS.otro;
    const kb = (n) => { const v = Number(n) || 0; return v >= 1048576 ? `${(v / 1048576).toFixed(1)} MB` : v ? `${Math.max(1, Math.round(v / 1024))} KB` : ''; };
    const student = (id) => window.StudentManager?.students?.get?.(id) || null;
    const nameOf = (r) => (student(r.studentId)?.nombre) || r.studentName || r.studentId || '—';
    const byNewest = (a, b) => String(b.fecha || '').localeCompare(String(a.fecha || ''))
        || String(b.creadoEn || '').localeCompare(String(a.creadoEn || ''));

    /** The download link of a record's file — only for a path and a token with the expected shape. */
    function urlOf(r) {
        const a = r && r.archivo;
        if (!a || !/^crmDocumentos\/[\w.\-/]+$/.test(String(a.path || '')) || String(a.path).includes('..')) return '';
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(a.token || ''))) return '';
        return `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(a.path)}?alt=media&token=${a.token}`;
    }

    /** One read of documentacion/registros (cached one minute). Resolves to null when it cannot be read. */
    function load(force = false) {
        if (D.loading) return D.loading;
        if (!force && D.byStudent && Date.now() - D.at < FRESH_MS) return Promise.resolve(D.byStudent);
        D.loading = (async () => {
            try {
                const db = window.firebaseModules.database;
                const snap = await db.get(db.ref(window.FirebaseData.database, 'documentacion/registros'));
                D.byStudent = snap.val() || {};
                D.error = '';
            } catch (e) {
                console.warn('Documentación — no se pudo leer (¿sin permiso o reglas sin publicar?):', e);
                D.byStudent = null;
                D.error = String(e?.code || e?.message || e);
            }
            D.at = Date.now();
            D.loading = null;
            return D.byStudent;
        })();
        return D.loading;
    }

    const readable = () => D.byStudent !== null;
    function of(studentId) {
        const o = (D.byStudent && D.byStudent[studentId]) || {};
        return Object.values(o).filter(r => r && typeof r === 'object')
            .map(r => Object.assign({ studentId }, r)).sort(byNewest);
    }
    function all() {
        return Object.keys(D.byStudent || {}).flatMap(of).sort(byNewest);
    }

    function fileButton(r) {
        const url = urlOf(r);
        return url
            ? `<a class="dc-btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(r.archivo?.nombre || 'Abrir el documento')}">👁 Ver</a>`
            : '<span class="dc-muted">sin archivo</span>';
    }
    function titleCell(r) {
        const t = tipoOf(r);
        const off = r.estado && r.estado !== 'vigente';
        return `<div class="dc-title${off ? ' dc-off' : ''}">${t.icon} ${esc(r.titulo || t.label)}${off ? ` <span class="dc-chip dc-chip-off">${esc(String(r.estado).toUpperCase())}</span>` : ''}</div>
            ${r.nombreEnDocumento && r.tipo === 'certificado_nivel' ? `<div class="dc-sub">A nombre de: ${esc(r.nombreEnDocumento)}</div>` : ''}
            ${r.detalle ? `<div class="dc-sub">${esc(r.detalle)}</div>` : ''}`;
    }
    const refCell = (r) => (r.referencia ? `<span class="dc-ref" title="Número de referencia impreso en el certificado">${esc(r.referencia)}</span>` : '');
    const metaCell = (r) => `<span class="dc-muted">${esc(String(r.creadoPor || '').split('@')[0] || '—')} · ${fmtDate(r.creadoEn)}${r.archivo?.bytes ? ' · ' + kb(r.archivo.bytes) : ''}</span>`;

    // ───────────────────────── card for the ficha (Estudiantes unificado) ─────────────────────────

    /** Inner HTML for the ficha. '' when this user cannot read Documentación or the student has no documents. */
    function fichaHtml(studentId) {
        injectStyles();
        if (!readable()) return '';
        const list = of(studentId);
        if (!list.length) return '';
        return `
            <h4 class="dc-h4">📁 Documentación <span class="dc-muted">(${list.length})</span></h4>
            <div class="dc-list">
                ${list.map(r => `
                    <div class="dc-row">
                        <div class="dc-date">${fmtDate(r.fecha)}</div>
                        <div class="dc-main">${titleCell(r)}</div>
                        <div class="dc-side">${refCell(r)} ${fileButton(r)}</div>
                    </div>`).join('')}
            </div>
            <div class="dc-foot">Los certificados que hace el asistente quedan aquí solos. Para guardar otro documento de este estudiante, envíaselo al asistente y dile de quién es.</div>`;
    }
    const count = (studentId) => (readable() ? of(studentId).length : null);

    // ───────────────────────── school module «📁 Documentación» ─────────────────────────

    function filtered() {
        const q = norm(D.q).trim();
        const words = q.split(/\s+/).filter(Boolean);
        return all().filter(r => {
            if (D.tipo && r.tipo !== D.tipo) return false;
            if (!words.length) return true;
            const s = student(r.studentId);
            const hay = norm([nameOf(r), r.nombreEnDocumento, r.titulo, tipoOf(r).label, r.referencia, r.detalle, s?.numDoc, r.studentId].filter(Boolean).join(' '));
            return words.every(w => hay.includes(w));
        });
    }

    function renderTable() {
        const box = $('dcTable');
        if (!box) return;
        if (!readable()) {
            box.innerHTML = `<div class="dc-empty">🚫 No se pudo leer la Documentación${D.error ? ` (${esc(D.error)})` : ''}.<br>
                Si acabas de entrar, espera un momento y usa ↻ Recargar. Si sigue igual, tu usuario no tiene permiso para verla.</div>`;
            return;
        }
        const total = all();
        const rows = filtered();
        const sum = $('dcSummary');
        if (sum) {
            const students = new Set(total.map(r => r.studentId)).size;
            sum.textContent = total.length
                ? `${total.length} ${total.length === 1 ? 'documento' : 'documentos'} de ${students} ${students === 1 ? 'estudiante' : 'estudiantes'}${rows.length !== total.length ? ` · mostrando ${rows.length}` : ''}`
                : '';
        }
        if (!total.length) {
            box.innerHTML = '<div class="dc-empty">📁 Todavía no hay documentos guardados.<br>Los certificados que hace el asistente aparecen aquí solos.</div>';
            return;
        }
        if (!rows.length) {
            const looksRef = /^\d{6,8}\s*-\s*\d+$/.test(D.q.trim());
            box.innerHTML = `<div class="dc-empty">${looksRef
                ? `⚠️ La referencia <b>${esc(D.q.trim())}</b> NO está en este registro.<br>Los certificados de nivel hechos en Canva antes del 14 de diciembre de 2026 (números 106 a 127) no están cargados aquí: esos se revisan en la carpeta de certificados.`
                : 'Ningún documento coincide con la búsqueda.'}</div>`;
            return;
        }
        box.innerHTML = `
            <table class="dc-table">
                <thead><tr><th>Fecha</th><th>Estudiante</th><th>Documento</th><th>Referencia</th><th>Guardado</th><th></th></tr></thead>
                <tbody>
                    ${rows.slice(0, MAX_ROWS).map(r => `
                        <tr>
                            <td class="dc-nowrap">${fmtDate(r.fecha)}</td>
                            <td><button type="button" class="dc-link" data-dc="student" data-id="${esc(r.studentId)}" title="Abrir su ficha en Estudiantes unificado">${esc(nameOf(r))}</button></td>
                            <td>${titleCell(r)}</td>
                            <td class="dc-nowrap">${refCell(r)}</td>
                            <td>${metaCell(r)}</td>
                            <td class="dc-nowrap">${fileButton(r)}</td>
                        </tr>`).join('')}
                </tbody>
            </table>
            ${rows.length > MAX_ROWS ? `<div class="dc-foot">Se muestran los ${MAX_ROWS} más recientes de ${rows.length}. Usa el buscador para encontrar los demás.</div>` : ''}`;
    }

    window.loadDocumentacionTab = async function () {
        const container = $('documentacionContainer');
        if (!container) { console.error('❌ documentacionContainer not found'); return; }
        const pe = window.PermissionEnforcer;
        if (pe && pe.isReady && !pe.hasPermission('documentacion')) {
            container.innerHTML = '<div style="padding:3rem;text-align:center;color:#6b7280;">🚫 No tienes permiso para este módulo (Admin → Ver Permisos).</div>';
            return;
        }
        injectStyles();
        D.q = '';
        D.tipo = '';
        container.innerHTML = `
            <div class="dc-wrap">
                <div class="dc-top">
                    <div>
                        <h2>📁 Documentación</h2>
                        <div class="dc-muted">Certificados y demás documentos de cada estudiante. <span id="dcSummary"></span></div>
                    </div>
                    <button type="button" class="dc-btn dc-btn-grey" data-dc="reload">↻ Recargar</button>
                </div>
                <div class="dc-filters">
                    <input id="dcSearch" class="dc-input" type="search" autocomplete="off"
                           placeholder="🔍 Nombre del estudiante, número de referencia (14122026-128), documento…">
                    <select id="dcTipo" class="dc-input dc-select">
                        <option value="">Todos los tipos</option>
                        ${Object.entries(TIPOS).map(([k, t]) => `<option value="${esc(k)}">${t.icon} ${esc(t.label)}</option>`).join('')}
                    </select>
                </div>
                <div id="dcTable"><div class="dc-empty">Cargando…</div></div>
                <p class="dc-note">ⓘ <b>Cómo funciona:</b> los certificados que hace el asistente (de estudio y de nivel) se guardan aquí solos, en el
                    estudiante que corresponde. Para guardar otro documento, envíaselo al asistente y dile de quién es. Cada certificado de nivel
                    lleva impreso un número de referencia: si alguien llama a confirmar un certificado, escribe ese número en el buscador y debe
                    salir el mismo nombre y nivel.</p>
            </div>`;
        try { if (window.StudentManager && !window.StudentManager.students?.size) await window.StudentManager.init(); } catch (e) { console.warn('Documentación — estudiantes:', e); }
        await load(true);
        renderTable();
    };

    // ───────────────────────── events (delegated: the views are re-rendered often) ─────────────────────────

    let searchTimer = null;
    document.addEventListener('input', (e) => {
        if (e.target && e.target.id === 'dcSearch') {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => { D.q = e.target.value || ''; renderTable(); }, 150);
        }
    });
    document.addEventListener('change', (e) => {
        if (e.target && e.target.id === 'dcTipo') { D.tipo = e.target.value || ''; renderTable(); }
    });
    document.addEventListener('click', async (e) => {
        const el = e.target.closest && e.target.closest('[data-dc]');
        if (!el || el.disabled) return;
        if (el.dataset.dc === 'reload') {
            el.disabled = true;
            await load(true);
            el.disabled = false;
            renderTable();
        } else if (el.dataset.dc === 'student') {
            // same key Estudiantes unificado uses to reopen the last student
            try { localStorage.setItem('suLastStudentId', el.dataset.id); } catch (err) { /* private mode */ }
            window.openModule?.('StudentsUnified');
        }
    });

    // ───────────────────────── styles ─────────────────────────

    function injectStyles() {
        if ($('dcStyles')) return;
        const css = document.createElement('style');
        css.id = 'dcStyles';
        css.textContent = `
        .dc-wrap { color:#111827; max-width:1180px; margin:0 auto; }
        .dc-wrap * { box-sizing:border-box; }
        .dc-top { display:flex; justify-content:space-between; align-items:flex-start; gap:0.75rem; flex-wrap:wrap; margin-bottom:0.75rem; }
        .dc-top h2 { margin:0 0 0.15rem; font-size:1.35rem; }
        .dc-filters { display:flex; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.75rem; }
        .dc-input { flex:1; min-width:240px; padding:0.55rem 0.65rem; border:1px solid #d1d5db; border-radius:6px; font-size:0.92rem; background:#fff; }
        .dc-select { flex:0 0 250px; min-width:200px; }
        .dc-table { width:100%; border-collapse:collapse; background:#fff; border:1px solid #e5e7eb; border-radius:8px; overflow:hidden; font-size:0.88rem; }
        .dc-table th { text-align:left; background:#f3f4f6; color:#374151; font-size:0.78rem; padding:0.5rem 0.6rem; border-bottom:1px solid #e5e7eb; }
        .dc-table td { padding:0.5rem 0.6rem; border-bottom:1px solid #f1f5f9; vertical-align:top; }
        .dc-table tr:last-child td { border-bottom:none; }
        .dc-nowrap { white-space:nowrap; }
        .dc-title { font-weight:700; }
        .dc-off { text-decoration:line-through; color:#9ca3af; }
        .dc-sub, .dc-muted { color:#6b7280; font-size:0.8rem; }
        .dc-sub { margin-top:1px; overflow-wrap:anywhere; }
        .dc-ref { display:inline-block; font-family:monospace; font-weight:800; letter-spacing:0.04em; background:#eff6ff; color:#1e3a8a; border:1px solid #bfdbfe; border-radius:6px; padding:0.08rem 0.45rem; font-size:0.85rem; }
        .dc-chip { display:inline-block; border-radius:999px; padding:0.02rem 0.45rem; font-size:0.68rem; font-weight:800; text-decoration:none; }
        .dc-chip-off { background:#fee2e2; color:#b91c1c; }
        .dc-btn { display:inline-block; background:#0369a1; color:#fff; border:none; border-radius:6px; padding:0.35rem 0.7rem; font-size:0.82rem; font-weight:700; cursor:pointer; text-decoration:none; white-space:nowrap; }
        .dc-btn:hover { opacity:0.85; }
        .dc-btn:disabled { opacity:0.5; cursor:wait; }
        .dc-btn-grey { background:#6b7280; }
        .dc-link { background:none; border:none; padding:0; color:#1d4ed8; font:inherit; font-weight:600; cursor:pointer; text-align:left; }
        .dc-link:hover { text-decoration:underline; }
        .dc-empty { background:#fff; border:1px dashed #d1d5db; border-radius:8px; color:#6b7280; text-align:center; padding:2rem 1rem; font-size:0.92rem; line-height:1.5; }
        .dc-note { margin-top:0.9rem; background:#f0f9ff; border:1px solid #bae6fd; color:#075985; border-radius:8px; padding:0.6rem 0.8rem; font-size:0.82rem; line-height:1.45; }
        .dc-h4 { margin:0 0 0.5rem; font-size:0.95rem; color:#374151; }
        .dc-list { display:flex; flex-direction:column; }
        .dc-row { display:flex; gap:0.75rem; align-items:flex-start; padding:0.45rem 0; border-bottom:1px dashed #e5e7eb; font-size:0.88rem; }
        .dc-row:last-child { border-bottom:none; }
        .dc-date { width:84px; flex-shrink:0; color:#6b7280; font-size:0.8rem; padding-top:2px; }
        .dc-main { flex:1; min-width:0; }
        .dc-side { display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap; justify-content:flex-end; }
        .dc-foot { margin-top:0.5rem; color:#6b7280; font-size:0.78rem; }
        @media (max-width: 700px) { .dc-row { flex-wrap:wrap; } .dc-select { flex:1; } .dc-table thead { display:none; } .dc-table td { display:block; border-bottom:none; padding:0.2rem 0.6rem; } .dc-table tr { display:block; border-bottom:1px solid #e5e7eb; padding:0.4rem 0; } }
        `;
        document.head.appendChild(css);
    }

    window.Documentacion = { load, of, all, count, fichaHtml, urlOf, readable, TIPOS };
})();

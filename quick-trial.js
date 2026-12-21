// quick-trial.js — 🧪 Nuevo estudiante (prueba) — 19 Dic 2026
//
// Fundador: «créame una forma de agregar estudiantes a clase de prueba solo con el nombre,
// edad (no obligatorio) y número de documento (no obligatorio), sin exigir nada más… la cuenta
// debe quedar inhabilitada en 1 semana o puede ser pasada a estudiante registrado».
//
// Qué hace:
//   - Un formulario de UNA pantalla: nombre (único obligatorio), edad, documento, y a dónde va:
//     un grupo (el mismo tablero de Clases de prueba) o «examen de nivelación» sin grupo todavía.
//   - Crea la ficha con modalidad «Prueba», sin valor, con su código personal de clase
//     (la misma ruta de trials.js: StudentManager.saveStudent + generateStudentLoginCode).
//   - La ficha lleva `quickTrial: true` y `trialExpiresAt` (7 días). Pasada la fecha, mientras
//     siga en «Prueba», la cuenta se inhabilita: a TutorBox se le manda crmStatus «inactive»
//     (el código deja de entrar) y, si quien abre el CRM tiene permiso, la ficha pasa a Inactivo.
//   - Matricular = «Editar datos» de siempre: al cambiar la modalidad de Prueba a la real deja
//     de vencer; ahí el formulario pide el resto de los datos.
console.log('🧪 Loading quick-trial module...');

(function () {
    const DAYS = 7;
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const notify = (m, t = 'info') => { if (typeof window.showNotification === 'function') window.showNotification(m, t); };
    const todayIso = () => (typeof window.getTodayInColombia === 'function' && window.getTodayInColombia()) || new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
    const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
    const fmt = (iso) => { const [y, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${y}` : '—'; };
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

    // 19 Dic 2026 (fundador: «inactivar a los 7 días y borrar a los 60»). La regla de 7 días vale para
    // TODA ficha en Prueba creada desde AUTO_FROM (también las de «Clases de prueba»); las anteriores
    // (32 ese día) no se tocan solas: él las revisa con Felipe en el filtro «🧪 Pruebas».
    const AUTO_FROM = '2026-12-19';
    const DELETE_DAYS = 60;
    const dayDiff = (a, b) => Math.round((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 86400000);
    function isTrial(s) { return !!s && s.modalidad === 'Prueba'; }
    function isQuick(s) { return isTrial(s) && s.quickTrial === true && !!s.trialExpiresAt; }
    function createdDay(s) { const c = String((s && s.createdAt) || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(c) ? c : ''; }
    /** Day the trial runs out: the one written on the ficha, else 7 days after the later of creation / class date. */
    function dueDate(s) {
        if (!isTrial(s)) return '';
        if (s.trialExpiresAt) return String(s.trialExpiresAt).slice(0, 10);
        const c = createdDay(s), f = /^\d{4}-\d{2}-\d{2}/.test(String(s.trialDate || s.fechaInicio || '')) ? String(s.trialDate || s.fechaInicio).slice(0, 10) : '';
        const base = f && f > c ? f : c;
        return base ? addDays(base, DAYS) : '';
    }
    function ageDays(s) { const c = createdDay(s); return c ? dayDiff(todayIso(), c) : null; }
    /** Past its week (any trial, old or new). */
    function isOverdue(s) { const d = dueDate(s); return !!d && d < todayIso(); }
    /** Past its week AND under the automatic rule: this is what switches the class account off by itself. */
    function isExpired(s) { return isOverdue(s) && (s.quickTrial === true || createdDay(s) >= AUTO_FROM); }
    function daysLeft(s) { const d = dueDate(s); return d ? dayDiff(d, todayIso()) : null; }
    function canDelete() { return window.userRole === 'admin' || window.userRole === 'director'; }
    function hasPayments(id) {
        const pm = window.PaymentManager && window.PaymentManager.payments;
        if (!pm) return true; // payments not in memory: never delete blind
        for (const p of pm.values()) if (p && p.studentId === id) return true;
        return false;
    }
    /** Inactivate one trial (reason «Prueba vencida») and switch its class account off. */
    async function inactivate(id) {
        const SM = window.StudentManager, s = SM && SM.students.get(id);
        if (!isTrial(s) || s.status === 'inactive') return false;
        await SM.toggleStudentStatus(id, { date: todayIso(), reason: 'Prueba vencida', notes: `Pasó la semana de prueba (vencía ${fmt(dueDate(s))}) sin matricularse` });
        if (typeof window.syncStatusToTutorBox === 'function') window.syncStatusToTutorBox(id);
        return true;
    }
    /**
     * Delete one trial ficha for good. Only admin/director, only modalidad Prueba, only without payments.
     * The TutorBox class account is NOT deleted: it is left inactive, so its code no longer enters.
     */
    async function remove(id) {
        const SM = window.StudentManager, s = SM && SM.students.get(id);
        if (!s) return { ok: false, why: 'no existe' };
        if (!canDelete()) return { ok: false, why: 'sin permiso' };
        if (!isTrial(s)) return { ok: false, why: 'no está en Prueba' };
        if (hasPayments(id)) return { ok: false, why: 'tiene pagos' };
        const groups = [...new Set([s.grupo, s.grupo2].map(g => String(g == null ? '' : g).trim()).filter(g => g && !isNaN(parseInt(g))))];
        if (s.tutorboxUid && typeof window.syncStudentToTutorBox === 'function') {
            try { window.syncStudentToTutorBox(id, { ...s, status: 'inactive' }); } catch (e) { console.warn('TutorBox (aviso):', e && e.message); }
        }
        for (const gid of groups) {
            try {
                const g = window.GroupsManager2 && window.GroupsManager2.groups && window.GroupsManager2.groups.get(parseInt(gid));
                if (g && (g.studentIds || []).map(String).includes(String(id))) {
                    await window.GroupsManager2.saveGroup({ ...g, studentIds: (g.studentIds || []).filter(x => String(x) !== String(id)) });
                }
            } catch (e) { console.warn('Grupo (aviso):', e && e.message); }
        }
        const db = window.firebaseModules.database;
        await db.remove(db.ref(window.FirebaseData.database, `students/${id}`));
        SM.students.delete(id);
        if (typeof window.logAudit === 'function') {
            try { await window.logAudit('Estudiante de prueba eliminado', 'student', id, `${s.nombre} - ${s.tipoDoc || ''} ${s.numDoc || ''} · creado ${fmt(createdDay(s))}`,
                { before: { nombre: s.nombre, documento: `${s.tipoDoc || ''} ${s.numDoc || ''}`, telefono: s.telefono || '', grupo: s.grupo || '', codigo: s.loginCode || '', tutorboxUid: s.tutorboxUid || '' } }); } catch (_) {}
        }
        for (const gid of groups) { try { await (window.syncGroupMembersToTutorBox && window.syncGroupMembersToTutorBox(gid)); } catch (_) {} }
        return { ok: true };
    }
    /** What TutorBox must see: an expired trial is inactive even if nobody has touched the ficha. */
    function effectiveStatus(s) { return isExpired(s) ? 'inactive' : ((s && s.status) || 'active'); }

    // ── expiry sweep: once per page load, when students are in memory ──────────────────────────
    let swept = false;
    async function sweep() {
        if (swept) return;
        const SM = window.StudentManager;
        if (!SM || !SM.students || SM.students.size === 0) return;
        swept = true;
        const canToggle = typeof window.canToggleStudentStatus === 'function' && window.canToggleStudentStatus();
        let n = 0;
        for (const s of Array.from(SM.students.values())) {
            if (!isExpired(s) || s.status === 'inactive') continue;
            try {
                if (canToggle) {
                    await SM.toggleStudentStatus(s.id, { date: todayIso(), reason: 'Prueba vencida', notes: `Pasó la semana de prueba (vencía ${fmt(dueDate(s))}) sin matricularse` });
                }
                // with or without permission on the ficha, the class account stops working
                if (typeof window.syncStatusToTutorBox === 'function') window.syncStatusToTutorBox(s.id);
                n++;
            } catch (e) { console.warn('Prueba vencida (aviso):', s.id, e && e.message); }
        }
        if (n) console.log(`🧪 Pruebas vencidas inhabilitadas: ${n}`);
        return n;
    }

    // ── banner in the ficha (students-unified.js renderFicha) ─────────────────────────────────
    function bannerHTML(s, canWrite) {
        if (!isTrial(s)) return '';
        const left = daysLeft(s);
        if (left === null) return '';
        const over = left < 0;
        const when = over && !isExpired(s) && s.status !== 'inactive'
            ? `Lleva <b>${ageDays(s)} días</b> en prueba y sigue activa (la semana venció el ${fmt(dueDate(s))}). Revísala en el filtro «🧪 Pruebas».`
            : over ? `La cuenta se inhabilitó: la semana de prueba venció el <b>${fmt(dueDate(s))}</b>.`
            : left === 0 ? `La cuenta se inhabilita <b>hoy</b> (${fmt(dueDate(s))}).`
            : `La cuenta se inhabilita el <b>${fmt(dueDate(s))}</b> (${left === 1 ? 'falta 1 día' : 'faltan ' + left + ' días'}).`;
        const kind = s.trialKind === 'nivelacion' ? 'Examen de nivelación' : 'Clase de prueba';
        return `<div style="margin:0.6rem 0;padding:0.7rem 0.9rem;border-radius:10px;border:1px solid ${over ? '#fecaca' : '#bae6fd'};background:${over ? '#fef2f2' : '#f0f9ff'};color:#0f172a;display:flex;gap:0.8rem;align-items:center;flex-wrap:wrap;">
            <div style="flex:1;min-width:240px;">🧪 <b>Estudiante de prueba</b> · ${esc(kind)}${s.loginCode ? ` · código <b>${esc(s.loginCode)}</b>` : ''}<br>
                <span style="font-size:0.88rem;">${when} Si se inscribe, completa sus datos y deja de vencer.</span>${/^\d{6}$/.test(String(s.trialRoomCode || '')) ? `<br><span style="font-size:0.88rem;">🎥 Sala: ${esc(s.trialRoomTitle || s.trialRoomCode)} · <a href="https://tutorbox.app/class?c=${esc(s.trialRoomCode)}" target="_blank" rel="noopener">tutorbox.app/class?c=${esc(s.trialRoomCode)}</a></span>` : ''}</div>
            ${canWrite ? `<button type="button" class="su-btn" data-su="enrollTrial" style="background:#7c3aed;">🎓 Matricular (completar datos)</button>` : ''}
            ${canWrite && canDelete() ? `<button type="button" class="su-btn" data-su="trialDelOne" style="background:#b91c1c;" title="Borra esta ficha de prueba para siempre. Su código de clase deja de entrar.">🗑️ Eliminar prueba</button>` : ''}
        </div>`;
    }

    // ── the form ──────────────────────────────────────────────────────────────────────────────
    function close() { const m = $('qtModal'); if (m) m.remove(); }

    async function open(opts = {}) {
        close();
        if (window.GroupsManager2 && (!window.GroupsManager2.groups || window.GroupsManager2.groups.size === 0)) {
            try { await window.GroupsManager2.init(true); } catch (e) { console.warn('Grupos 2.0:', e); }
        }
        if (typeof window.trialsPreload === 'function') { try { window.trialsPreload(); } catch (_) {} }
        const board = typeof trialsBoardHTML === 'function'
            ? trialsBoardHTML('qtGroup', '', { clearLabel: 'Sin grupo todavía (examen de nivelación)', allGroups: true })
            : '<input type="hidden" id="qtGroup" value=""><div style="color:#b45309;">No cargó el tablero de grupos: se crea sin grupo y lo asignas luego en «Editar datos».</div>';
        const lab = 'display:block;font-weight:600;font-size:0.9rem;margin:0 0 0.3rem;color:#111827;';
        const inp = 'width:100%;padding:0.6rem 0.7rem;border:1px solid #d1d5db;border-radius:8px;font-size:1rem;box-sizing:border-box;';
        document.body.insertAdjacentHTML('beforeend', `
        <div id="qtModal" style="position:fixed;inset:0;z-index:${esc(opts.zIndex || '10001')};background:rgba(15,23,42,0.6);display:flex;align-items:center;justify-content:center;padding:1rem;color:#111827;">
          <div style="background:#fff;border-radius:14px;max-width:1040px;width:100%;max-height:94vh;overflow-y:auto;padding:1.3rem 1.6rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;">
                <h3 style="margin:0;font-size:1.25rem;">🧪 Nuevo estudiante (prueba)</h3>
                <button type="button" id="qtClose" style="border:0;background:#f3f4f6;border-radius:8px;padding:0.45rem 0.8rem;cursor:pointer;">✕ Cerrar</button>
            </div>
            <p style="color:#4b5563;font-size:0.9rem;margin:0.4rem 0 1rem;">Solo el <b>nombre</b> es obligatorio. Queda con su código de clase y la cuenta se inhabilita sola en <b>${DAYS} días</b> si no se matricula. El resto de los datos se pide al matricular.</p>
            <form id="qtForm" autocomplete="off">
              <div style="display:grid;grid-template-columns:2fr 0.6fr 1fr 1.2fr;gap:0.8rem;">
                <div><label style="${lab}">Nombre completo *</label><input id="qtNombre" style="${inp}" maxlength="90" placeholder="Nombre y apellidos"></div>
                <div><label style="${lab}">Edad <span style="font-weight:400;color:#6b7280;">(opcional)</span></label><input id="qtEdad" style="${inp}" inputmode="numeric" maxlength="2"></div>
                <div><label style="${lab}">Tipo de documento</label>
                    <select id="qtTipoDoc" style="${inp}"><option value="C.C">C.C · Cédula</option><option value="T.I">T.I · Tarjeta de identidad</option><option value="C.E">C.E · Extranjería</option><option value="PAS">Pasaporte</option><option value="PPT">PPT</option></select></div>
                <div><label style="${lab}">Número de documento <span style="font-weight:400;color:#6b7280;">(opcional)</span></label><input id="qtNumDoc" style="${inp}" maxlength="20"></div>
              </div>
              <div id="qtDup" style="display:none;margin-top:0.6rem;padding:0.6rem 0.8rem;border-radius:8px;background:#fffbeb;border:1px solid #fde68a;font-size:0.9rem;"></div>
              <div style="margin-top:1rem;">
                <label style="${lab}">¿A dónde va? — toca el grupo de su clase de prueba, o déjalo «sin grupo todavía» si viene a examen de nivelación</label>
                ${board}
              </div>
              <div style="margin-top:0.8rem;">
                <label style="${lab}">Fecha de la clase o del examen</label>
                <div class="tb-daterow"><div id="qtDate_chips" class="tb-dates"></div>
                <input type="date" id="qtDate" value="${todayIso()}" style="${inp}max-width:220px;"></div>
              </div>
              <div style="margin-top:1rem;padding:0.8rem 0.9rem;border:1px solid #e5e7eb;border-radius:10px;background:#f9fafb;">
                <label style="${lab}">Sala de la clase en vivo (virtual)</label>
                <div style="display:flex;gap:1.2rem;flex-wrap:wrap;font-size:0.95rem;">
                  <label style="cursor:pointer;"><input type="radio" name="qtRoomMode" value="none" checked> La de su grupo / sin sala por ahora</label>
                  <label style="cursor:pointer;"><input type="radio" name="qtRoomMode" value="new"> ➕ Crear una sala nueva para esta prueba</label>
                  <label style="cursor:pointer;"><input type="radio" name="qtRoomMode" value="pick"> 🔓 Usar una sala abierta que ya existe</label>
                </div>
                <div id="qtRoomNew" style="display:none;margin-top:0.7rem;">
                  <div style="display:grid;grid-template-columns:1.6fr 1.4fr 0.7fr 0.6fr;gap:0.8rem;">
                    <div><label style="${lab}">Nombre de la sala</label><input id="qtRoomTitle" style="${inp}" maxlength="80" placeholder="Examen de nivelación · nombre"></div>
                    <div><label style="${lab}">Profesor que la da *</label><select id="qtRoomTeacher" style="${inp}"><option value="">Cargando profesores…</option></select></div>
                    <div><label style="${lab}">Hora <span style="font-weight:400;color:#6b7280;">(opcional)</span></label><input type="time" id="qtRoomTime" style="${inp}"></div>
                    <div><label style="${lab}">Libro <span style="font-weight:400;color:#6b7280;">(opc.)</span></label><input id="qtRoomBook" style="${inp}" inputmode="numeric" maxlength="4"></div>
                  </div>
                  <div style="font-size:0.85rem;color:#6b7280;margin-top:0.4rem;">Usa la fecha de arriba. La sala queda abierta: entra con el enlace y su código. La clase empieza cuando el profesor la abre desde su cuenta.</div>
                </div>
                <div id="qtRoomPick" style="display:none;margin-top:0.7rem;">
                  <select id="qtRoomCode" style="${inp}"><option value="">Cargando salas abiertas…</option></select>
                </div>
              </div>
              <div style="display:flex;gap:0.75rem;justify-content:flex-end;margin-top:1.2rem;">
                <button type="button" id="qtCancel" style="border:0;background:#e5e7eb;border-radius:8px;padding:0.65rem 1.1rem;cursor:pointer;">Cancelar</button>
                <button type="submit" id="qtSave" style="border:0;background:#0ea5e9;color:#fff;font-weight:700;border-radius:8px;padding:0.65rem 1.3rem;cursor:pointer;">🧪 Crear estudiante de prueba</button>
              </div>
            </form>
          </div>
        </div>`);
        $('qtClose').onclick = close; $('qtCancel').onclick = close;
        let docTouched = false;
        $('qtTipoDoc').onchange = () => { docTouched = true; };
        $('qtEdad').oninput = () => {
            const e = $('qtEdad'); e.value = e.value.replace(/\D/g, '');
            if (!docTouched && e.value) $('qtTipoDoc').value = Number(e.value) < 18 ? 'T.I' : 'C.C';
        };
        const roomMode = () => { const r = document.querySelector('input[name="qtRoomMode"]:checked'); return r ? r.value : 'none'; };
        let teachersLoaded = false, roomsLoaded = false;
        const onRoomMode = async () => {
            const m = roomMode();
            $('qtRoomNew').style.display = m === 'new' ? 'block' : 'none';
            $('qtRoomPick').style.display = m === 'pick' ? 'block' : 'none';
            if (m === 'new' && !teachersLoaded) {
                teachersLoaded = true;
                let list = [];
                try { list = typeof window.loadTutorBoxTeachers === 'function' ? await window.loadTutorBoxTeachers() : []; } catch (_) {}
                const sel = $('qtRoomTeacher'); if (!sel) return;
                const me = String((window.FirebaseData && window.FirebaseData.currentUser && window.FirebaseData.currentUser.email) || '').toLowerCase();
                sel.innerHTML = list.length
                    ? '<option value="">Elige el profesor…</option>' + list.map(t => `<option value="${esc(t.uid)}"${me && String(t.email || '').toLowerCase() === me ? ' selected' : ''}>${esc(t.name)}</option>`).join('')
                    : '<option value="">No cargó la lista de profesores</option>';
                if (!list.length) teachersLoaded = false;
            }
            if (m === 'pick' && !roomsLoaded) {
                roomsLoaded = true;
                const sel = $('qtRoomCode');
                try {
                    const data = await tbxPost('crmTrialRoom', { action: 'list' });
                    if (!sel) return;
                    const rooms = data.rooms || [];
                    sel.innerHTML = rooms.length
                        ? '<option value="">Elige la sala…</option>' + rooms.map(r => `<option value="${esc(r.code)}">${esc(r.title || 'Sala ' + r.code)} · ${esc(r.teacherName || 'sin profesor')} · ${esc(r.code)}${r.status === 'live' ? ' · en vivo ahora' : ''}</option>`).join('')
                        : '<option value="">No hay salas abiertas. Crea una nueva.</option>';
                } catch (err) {
                    roomsLoaded = false;
                    if (sel) sel.innerHTML = '<option value="">No se pudieron cargar las salas</option>';
                    console.warn('Salas abiertas:', err && err.message);
                }
            }
        };
        document.querySelectorAll('input[name="qtRoomMode"]').forEach(r => { r.onchange = onRoomMode; });
        const dupCheck = () => {
            const box = $('qtDup'); if (!box) return null;
            const hit = findExisting($('qtNombre').value, $('qtNumDoc').value);
            if (!hit) { box.style.display = 'none'; box.dataset.id = ''; return null; }
            box.dataset.id = hit.s.id;
            box.style.display = 'block';
            box.innerHTML = `⚠️ Ya existe <b>${esc(hit.s.nombre)}</b> (${hit.by === 'doc' ? 'mismo documento' : 'mismo nombre'}${hit.s.status === 'inactive' ? ', inactivo' : ''}${hit.s.grupo ? ', grupo ' + esc(hit.s.grupo) : ''}). `
                + (hit.by === 'doc' ? 'No se crea otra ficha con el mismo documento: búscalo en la lista.' : 'Si es otra persona, puedes continuar.');
            return hit;
        };
        $('qtNombre').onblur = dupCheck; $('qtNumDoc').onblur = dupCheck;
        $('qtForm').onsubmit = async (e) => {
            e.preventDefault();
            const btn = $('qtSave');
            if (btn.disabled) return;
            const nombre = $('qtNombre').value.replace(/\s+/g, ' ').trim();
            if (nombre.length < 3) { notify('Escribe el nombre del estudiante', 'error'); $('qtNombre').focus(); return; }
            const hit = dupCheck();
            if (hit && hit.by === 'doc') { notify(`Ya existe una ficha con ese documento: ${hit.s.nombre}`, 'error'); return; }
            const date = $('qtDate').value || todayIso();
            const mode = roomMode();
            let room = null;
            if (mode === 'new') {
                const teacherUid = $('qtRoomTeacher').value;
                if (!teacherUid) { notify('Elige el profesor que da la clase de prueba', 'error'); $('qtRoomTeacher').focus(); return; }
                const time = $('qtRoomTime').value;
                const at = time ? new Date(`${date}T${time}:00-05:00`).getTime() : null;
                if (at && at < Date.now() - 10 * 60000) { notify('Esa fecha y hora ya pasaron. Corrige la hora o déjala vacía.', 'error'); $('qtRoomTime').focus(); return; }
                room = { mode, teacherUid, scheduledFor: at, time, title: $('qtRoomTitle').value.replace(/\s+/g, ' ').trim() || `${($('qtGroup') && $('qtGroup').value) ? 'Clase de prueba' : 'Examen de nivelación'} · ${nombre}`.slice(0, 80), startBook: $('qtRoomBook').value.replace(/\D/g, '') };
            } else if (mode === 'pick') {
                const code = $('qtRoomCode').value;
                if (!code) { notify('Elige la sala abierta, o cambia a «Crear una sala nueva»', 'error'); $('qtRoomCode').focus(); return; }
                room = { mode, code };
            }
            btn.disabled = true; btn.textContent = '⏳ Creando…';
            try {
                const res = await create({ nombre, edad: $('qtEdad').value.trim(), tipoDoc: $('qtTipoDoc').value, numDoc: $('qtNumDoc').value.replace(/\s+/g, '').trim(), groupId: ($('qtGroup') && $('qtGroup').value) || '', date });
                if (room) res.room = await attachRoom(res.student, room);
                close();
                showDone(res, opts);
                if (typeof opts.afterCreate === 'function') { try { await opts.afterCreate(res.student); } catch (err) { console.warn(err); } }
            } catch (err) {
                console.error('Estudiante de prueba:', err);
                notify('❌ No se pudo crear el estudiante de prueba: ' + (err && err.message ? err.message : err), 'error');
                btn.disabled = false; btn.textContent = '🧪 Crear estudiante de prueba';
            }
        };
        setTimeout(() => { const n = $('qtNombre'); if (n) n.focus(); }, 50);
    }

    function findExisting(nombre, numDoc) {
        const SM = window.StudentManager; if (!SM || !SM.students) return null;
        const doc = String(numDoc || '').replace(/\D/g, '');
        const name = norm(nombre);
        let byName = null;
        for (const s of SM.students.values()) {
            if (doc.length >= 5 && String(s.numDoc || '').replace(/\D/g, '') === doc) return { s, by: 'doc' };
            if (!byName && name.length >= 6 && norm(s.nombre) === name) byName = { s, by: 'name' };
        }
        return byName;
    }

    async function create({ nombre, edad, tipoDoc, numDoc, groupId, date }) {
        const SM = window.StudentManager;
        if (!SM) throw new Error('El módulo de estudiantes no cargó');
        if (SM.students && SM.students.size === 0 && typeof SM.init === 'function') { try { await SM.init(); } catch (_) {} }
        const me = (window.FirebaseData && window.FirebaseData.currentUser && window.FirebaseData.currentUser.email) || 'staff';
        const expires = addDays(todayIso(), DAYS);
        const student = await SM.saveStudent({
            nombre, tipoDoc: tipoDoc || 'C.C', numDoc: numDoc || '', edad: edad || '',
            telefono: '', correo: '', acudiente: '', tipoDocAcudiente: '', docAcudiente: '',
            fechaInicio: date, grupo: groupId ? String(groupId) : '', grupo2: '',
            modalidad: 'Prueba', modalidadDetalle: '', tipoPago: 'MENSUAL', cursoTipo: '',
            valor: 0, valor2: null, valorHora: 0, diaPago: 1, photoUrl: '',
            notes: groupId ? '' : 'Examen de nivelación',
            quickTrial: true, trialKind: groupId ? 'clase' : 'nivelacion', trialDate: date,
            trialExpiresAt: expires, trialCreatedBy: me
        });
        if (groupId) {
            try {
                const g = window.GroupsManager2 && window.GroupsManager2.groups && window.GroupsManager2.groups.get(parseInt(groupId));
                if (g) {
                    const ids = g.studentIds || [];
                    if (!ids.includes(student.id)) await window.GroupsManager2.saveGroup({ ...g, studentIds: [...ids, student.id] });
                }
            } catch (e) { console.warn('Grupo de la prueba (aviso):', e && e.message); }
        }
        let code = null;
        if (typeof window.generateStudentLoginCode === 'function') {
            try { code = await window.generateStudentLoginCode(student.id, { silent: true }); } catch (e) { console.warn('Código de clase (aviso):', e && e.message); }
        }
        if (code && groupId && typeof window.syncGroupMembersToTutorBox === 'function') {
            try { window.syncGroupMembersToTutorBox(groupId); } catch (_) {}
        }
        return { student: SM.students.get(student.id) || student, code, expires, groupId, date };
    }

    /** Create (or pick) the open live room for this trial and note it on the ficha. Never throws: the ficha already exists. */
    async function attachRoom(student, room) {
        try {
            const me = (window.FirebaseData && window.FirebaseData.currentUser && window.FirebaseData.currentUser.email) || 'staff';
            const uid = student.tutorboxUid || '';
            const data = room.mode === 'new'
                ? await tbxPost('crmTrialRoom', { action: 'create', title: room.title, teacherUid: room.teacherUid, scheduledFor: room.scheduledFor || undefined, startBook: room.startBook || undefined, by: me, studentUid: uid, days: DAYS })
                : await tbxPost('crmTrialRoom', { action: 'assign', code: room.code, studentUid: uid, days: DAYS });
            const out = { ok: true, code: String(data.code), link: data.link || `https://tutorbox.app/class?c=${data.code}`, title: data.title || '', teacherName: data.teacherName || '', time: room.time || '', created: room.mode === 'new', assigned: data.assigned === true };
            try {
                const patch = { trialRoomCode: out.code, trialRoomTitle: out.title || '' };
                const db = window.firebaseModules.database;
                await db.update(db.ref(window.FirebaseData.database, `students/${student.id}`), patch);
                const cur = window.StudentManager.students.get(student.id);
                if (cur) Object.assign(cur, patch);
            } catch (e) { console.warn('Sala en la ficha (aviso):', e && e.message); }
            return out;
        } catch (err) {
            console.error('Sala de prueba:', err);
            return { ok: false, error: (err && err.message) || String(err) };
        }
    }

    function roomMessage(s, res) {
        const r = res.room;
        const when = `${fmt(res.date)}${r.time ? ' a las ' + r.time : ''}`;
        return `Hola ${String(s.nombre || '').split(' ')[0]} 👋 Tu clase en Ciudad Bilingüe es el ${when}.\n\n1. Abre este enlace: ${r.link}\n2. Toca «Tengo un código» y escribe: ${res.code || s.loginCode || ''}\n\nEntra unos minutos antes desde un computador o celular con micrófono.`;
    }

    function showDone(res, opts = {}) {
        const s = res.student;
        const r = res.room;
        const roomBox = !r ? ''
            : !r.ok ? `<div style="margin:0.8rem auto;padding:0.8rem;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;text-align:left;">⚠️ La ficha quedó creada, pero <b>la sala no</b> (${esc(r.error)}). Créala en tutorbox.app → Clases en vivo con «🔓 Abierta».</div>`
            : `<div style="margin:0.8rem auto;padding:0.8rem;border-radius:10px;background:#f0fdf4;border:1px solid #bbf7d0;text-align:left;">
                 🎥 <b>${r.created ? 'Sala creada' : 'Sala'}:</b> ${esc(r.title || r.code)}${r.teacherName ? ' · ' + esc(r.teacherName) : ''}${r.time ? ' · ' + esc(r.time) : ''}<br>
                 <a href="${esc(r.link)}" target="_blank" rel="noopener" style="word-break:break-all;">${esc(r.link)}</a>
                 <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.6rem;">
                   <button type="button" id="qtCopyLink" style="border:0;background:#0ea5e9;color:#fff;border-radius:8px;padding:0.5rem 0.9rem;cursor:pointer;">🔗 Copiar enlace</button>
                   <button type="button" id="qtCopyMsg" style="border:0;background:#16a34a;color:#fff;border-radius:8px;padding:0.5rem 0.9rem;cursor:pointer;">💬 Copiar mensaje para enviarle</button>
                 </div>
                 ${r.created ? '<div style="font-size:0.85rem;color:#4b5563;margin-top:0.5rem;">El profesor la encuentra en su cuenta de TutorBox («Iniciar mi clase»). La clase empieza cuando él la abre.</div>' : ''}
               </div>`;
        const g = res.groupId && window.GroupsManager2 && window.GroupsManager2.groups && window.GroupsManager2.groups.get(parseInt(res.groupId));
        const where = res.groupId ? `Grupo <b>${esc(res.groupId)}</b>${g && g.displayName ? ' · ' + esc(g.displayName) : ''} · ${fmt(res.date)}` : `Examen de nivelación · ${fmt(res.date)} · <b>sin grupo todavía</b>`;
        document.body.insertAdjacentHTML('beforeend', `
        <div id="qtModal" style="position:fixed;inset:0;z-index:${esc(opts.zIndex || '10001')};background:rgba(15,23,42,0.6);display:flex;align-items:center;justify-content:center;padding:1rem;color:#111827;">
          <div style="background:#fff;border-radius:14px;max-width:520px;width:100%;padding:1.4rem 1.6rem;text-align:center;">
            <div style="font-size:2rem;">🧪</div>
            <h3 style="margin:0.2rem 0 0.6rem;">${esc(s.nombre)} quedó como estudiante de prueba</h3>
            <div style="font-size:0.95rem;color:#374151;">${where}</div>
            ${res.code
                ? `<div style="margin:1rem auto;padding:0.8rem;border-radius:10px;background:#f0f9ff;border:1px solid #bae6fd;">Código para entrar a clase (tutorbox.app/class)<div style="font-size:2rem;font-weight:800;letter-spacing:0.12em;">${esc(res.code)}</div></div>`
                : `<div style="margin:1rem auto;padding:0.8rem;border-radius:10px;background:#fffbeb;border:1px solid #fde68a;">La ficha quedó creada, pero el código de clase no se pudo generar ahora. Ábrela y genera el código desde Estudiantes.</div>`}
            ${roomBox}
            <div style="font-size:0.9rem;color:#4b5563;">La cuenta se inhabilita el <b>${fmt(res.expires)}</b> si no se matricula.${res.groupId || (r && r.ok) ? '' : ' Para que entre a una sala, asígnale el grupo en «Editar datos» o crea una sala abierta.'}</div>
            <button type="button" id="qtOk" style="margin-top:1.1rem;border:0;background:#0f172a;color:#fff;font-weight:700;border-radius:8px;padding:0.65rem 1.6rem;cursor:pointer;">Listo</button>
          </div>
        </div>`);
        $('qtOk').onclick = close;
        const copy = (text, okMsg) => {
            const done = () => notify(okMsg, 'success');
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => notify('No se pudo copiar: selecciona el enlace y cópialo a mano', 'error'));
            else notify('No se pudo copiar: selecciona el enlace y cópialo a mano', 'error');
        };
        if ($('qtCopyLink')) $('qtCopyLink').onclick = () => copy(r.link, '🔗 Enlace copiado');
        if ($('qtCopyMsg')) $('qtCopyMsg').onclick = () => copy(roomMessage(s, res), '💬 Mensaje copiado: pégalo en WhatsApp');
    }

    window.QuickTrial = { open, close, isTrial, isQuick, isExpired, isOverdue, dueDate, ageDays, daysLeft, effectiveStatus, sweep, bannerHTML, inactivate, remove, canDelete, hasPayments, DAYS, DELETE_DAYS, fmt };
})();

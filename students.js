// students.js - Student Management Module
console.log('👥 Loading students module...');

// ============================================
// SECTION 1: DATA STRUCTURES & FIELD DEFINITIONS
// ============================================

// Student data structure matching Excel - ENHANCED with new fields
const studentFields = {
    nombre: '', tipoDoc: 'C.C', edad: '', numDoc: '', telefono: '', correo: '',
    acudiente: '', docAcudiente: '', fechaInicio: '', grupo: '', tipoPago: 'MENSUAL',
    valor: '', fechaPago: '', pagos: {},
    // NEW FIELDS for status management
    status: 'active', // 'active' or 'inactive'
    statusHistory: [], // Array of status changes
    paymentNotes: '', // Special payment agreements
    paymentHistory: [], // History of payment value changes
    lastModified: null,
    // NEW FIELD for student categorization
    modalidad: '', // Main category: Presencial, Compañia, Escuela, Online, Privadas
    modalidadDetalle: '', // Subcategory: For Compañia (COATS, OTRA) or Escuela (Hogar Nazareth, Remigio, otro)
    // NEW FIELD for hourly payment
    valorHora: '' // Hourly rate for "Por horas" payment type
};

// ============================================
// SECTION 2: STUDENT MANAGER CLASS
// ============================================

class StudentManager {
    constructor() {
        this.students = new Map();
        this.initialized = false;
    }

    // Initialize module
    async init() {
        if (this.initialized) return;
        console.log('🚀 Initializing student manager');
        await this.loadStudents();
        this.initialized = true;
    }

    // Load students from Firebase
    async loadStudents() {
        try {
            const db = window.firebaseModules.database;
            const ref = db.ref(window.FirebaseData.database, 'students');
            const snapshot = await db.get(ref);
            
            if (snapshot.exists()) {
                const data = snapshot.val();
                Object.entries(data).forEach(([id, student]) => {
                    // Ensure new fields exist for existing students
                    if (!student.status) student.status = 'active';
                    if (!student.statusHistory) student.statusHistory = [];
                    if (!student.paymentHistory) student.paymentHistory = [];
                    this.students.set(id, student);
                });
            }
            console.log(`✅ Loaded ${this.students.size} students`);
        } catch (error) {
            console.error('❌ Error loading students:', error);
        }
    }

    // Save student
    async saveStudent(studentData) {
        try {
            const id = studentData.id || `STU-${Date.now()}`;
            const isNewStudent = !studentData.id;

            const student = {
                ...studentData,
                id,
                status: studentData.status || 'active',
                statusHistory: studentData.statusHistory || [],
                paymentHistory: studentData.paymentHistory || [],
                updatedAt: window.getLocalDateTime ? window.getLocalDateTime() : new Date().toISOString(),
                createdAt: studentData.createdAt || (window.getLocalDateTime ? window.getLocalDateTime() : new Date().toISOString())
            };

            const db = window.firebaseModules.database;
            const ref = db.ref(window.FirebaseData.database, `students/${id}`);
            await db.set(ref, student);

            this.students.set(id, student);
            console.log('✅ Student saved:', id);

            // Audit log
            if (isNewStudent && typeof window.logAudit === 'function') {
                await window.logAudit(
                    'Estudiante añadido',
                    'student',
                    id,
                    `${student.nombre} - ${student.tipoDoc} ${student.numDoc}`,
                    { after: { nombre: student.nombre, documento: `${student.tipoDoc} ${student.numDoc}`, telefono: student.telefono, grupo: student.grupo, modalidad: student.modalidad } }
                );
            }

            return student;
        } catch (error) {
            console.error('❌ Error saving student:', error);
            throw error;
        }
    }

    // Get filtered students - ENHANCED with status filter
    getStudents(filters = {}) {
        let students = Array.from(this.students.values());

        // Filter by status
        if (filters.status && filters.status !== 'all') {
            students = students.filter(s => {
                // Default to 'active' if status is undefined or missing
                const studentStatus = s.status || 'active';
                return studentStatus === filters.status;
            });
        }

        // Filter by modalidad
        // Filtros de selección múltiple (1 oct 2026): 'all' o 'A,B,C'
        const multi = (v) => (!v || v === 'all') ? null : String(v).split(',').filter(Boolean);

        const modalidades = multi(filters.modalidad);
        if (modalidades) {
            students = students.filter(s => modalidades.includes(s.modalidad));
        }

        if (filters.grupo) {
            students = students.filter(s => s.grupo === filters.grupo);
        }

        // 💳 Tipo de pago (1 oct 2026)
        const tipos = multi(filters.tipoPago);
        if (tipos) {
            students = students.filter(s => {
                const t = s.tipoPago || 'MENSUAL';
                return tipos.some(w => w === 'NO_SEMESTRAL' ? t !== 'SEMESTRAL' : t === w);
            });
        }

        // 📅 Pago del mes — mismo cálculo que la casilla OK (window.pagoEstadoMes)
        const pagos = multi(filters.pagoMes);
        if (pagos && typeof window.pagoEstadoMes === 'function') {
            students = students.filter(s => {
                const e = window.pagoEstadoMes(s).estado;
                return pagos.some(want => {
                    if (want === 'aldia') return e === 'ok' || e === 'okauto' || e === 'S';
                    if (want === 'debe') return e === 'pendiente' || e === 'parcial' || e === 'no';
                    return e === want;
                });
            });
        }

        // 💰 Último pago (antigüedad) — usa el índice que pinta la columna Último Pago
        if (filters.ultimoPago && filters.ultimoPago !== 'all') {
            const idx = window._lastPayByStudent || {};
            const now = Date.now();
            students = students.filter(s => {
                const t = idx[s.id];
                if (filters.ultimoPago === 'nunca') return !t;
                if (!t || !t.date) return false; // "Nunca ha pagado" es su propia opción
                const dias = (now - t.date.getTime()) / 86400000;
                if (filters.ultimoPago === 'reciente') return dias <= 30;
                return dias > Number(filters.ultimoPago);
            });
        }
        
        if (filters.search) {
            const search = filters.search.toLowerCase().trim();
            console.log('🔍 Search filter active:', search, 'Total students before filter:', students.length);

            students = students.filter(s => {
                const nombre = (s.nombre || '').toLowerCase();
                const numDoc = String(s.numDoc || '').toLowerCase();
                const telefono = String(s.telefono || '').toLowerCase();

                return nombre.includes(search) ||
                       numDoc.includes(search) ||
                       telefono.includes(search);
            });

            console.log('✅ Search results:', students.length, 'students found');
        }

        // Filter by date range
        if (filters.startDate || filters.endDate) {
            console.log('📅 Date range filter:', {
                startDate: filters.startDate,
                endDate: filters.endDate,
                totalStudents: students.length
            });

            students = students.filter(s => {
                if (!s.createdAt) return false;

                // Extract date part only (YYYY-MM-DD) to avoid timezone issues
                const studentDateStr = s.createdAt.split('T')[0];

                // Compare dates as strings (YYYY-MM-DD format)
                if (filters.startDate && studentDateStr < filters.startDate) return false;
                if (filters.endDate && studentDateStr > filters.endDate) return false;

                return true;
            });

            console.log('✅ Date filter results:', students.length, 'students found');
        }

        return students.sort((a, b) =>
            (a.nombre || '').localeCompare(b.nombre || '')
        );
    }

    // Update student - ENHANCED to track payment history
    async updateStudent(id, updates) {
        const existing = this.students.get(id);

        // Track payment value changes
        if (existing && updates.valor !== undefined && updates.valor !== existing.valor) {
            if (!updates.paymentHistory) updates.paymentHistory = existing.paymentHistory || [];
            updates.paymentHistory.push({
                previousValue: existing.valor,
                newValue: updates.valor,
                changedAt: new Date().toISOString(),
                notes: updates.paymentChangeReason || 'Manual update'
            });
        }

        const db = window.firebaseModules.database;
        const ref = db.ref(window.FirebaseData.database, `students/${id}`);
        updates.updatedAt = new Date().toISOString();
        await db.update(ref, updates);

        if (existing) {
            this.students.set(id, { ...existing, ...updates });

            // Audit log - track changed fields
            if (typeof window.logAudit === 'function') {
                const changedFields = {};
                const before = {};
                const after = {};

                Object.keys(updates).forEach(key => {
                    if (key !== 'updatedAt' && key !== 'paymentHistory' && existing[key] !== updates[key]) {
                        before[key] = existing[key];
                        after[key] = updates[key];
                        changedFields[key] = true;
                    }
                });

                if (Object.keys(changedFields).length > 0) {
                    await window.logAudit(
                        'Estudiante editado',
                        'student',
                        id,
                        `${existing.nombre} - Campos modificados: ${Object.keys(changedFields).join(', ')}`,
                        { before, after }
                    );
                }
            }
        }
        return true;
    }

    // Delete student
    async deleteStudent(id) {
        // Check if user is admin or director
        if (window.userRole !== 'admin' && window.userRole !== 'director') {
            window.showNotification('🚫 Comunícate con administración - no tienes permitido borrar datos de esta plataforma', 'error');
            return false;
        }

        if (!confirm('¿Eliminar este estudiante?')) return false;

        const student = this.students.get(id);

        const db = window.firebaseModules.database;
        const ref = db.ref(window.FirebaseData.database, `students/${id}`);
        await db.remove(ref);

        this.students.delete(id);

        // Audit log
        if (student && typeof window.logAudit === 'function') {
            await window.logAudit(
                'Estudiante eliminado',
                'student',
                id,
                `${student.nombre} - ${student.tipoDoc} ${student.numDoc}`,
                { before: { nombre: student.nombre, documento: `${student.tipoDoc} ${student.numDoc}`, telefono: student.telefono, grupo: student.grupo } }
            );
        }

        return true;
    }

    // NEW: Toggle student status
    async toggleStudentStatus(id, inactiveData = null) {
        const student = this.students.get(id);
        if (!student) return false;

        const newStatus = student.status === 'active' ? 'inactive' : 'active';
        const statusEntry = {
            previousStatus: student.status,
            newStatus: newStatus,
            changedAt: new Date().toISOString(),
            ...inactiveData
        };

        const updates = {
            status: newStatus,
            statusHistory: [...(student.statusHistory || []), statusEntry]
        };

        await this.updateStudent(id, updates);

        // Audit log
        if (typeof window.logAudit === 'function') {
            await window.logAudit(
                'Estado de estudiante cambiado',
                'student',
                id,
                `${student.nombre} - ${student.status === 'active' ? 'Activo' : 'Inactivo'} → ${newStatus === 'active' ? 'Activo' : 'Inactivo'}`,
                { before: { estado: student.status }, after: { estado: newStatus }, razon: inactiveData?.reason || 'No especificada' }
            );
        }

        return true;
    }

    // NEW: Update payment notes
    async updatePaymentNotes(id, notes) {
        await this.updateStudent(id, { paymentNotes: notes });
        return true;
    }

    // Convert from lead
    async convertFromLead(leadId) {
        try {
            const lead = await window.FirebaseData.getContactById(leadId);
            if (!lead) throw new Error('Lead no encontrado');

            const student = {
                nombre: lead.name,
                telefono: lead.phone,
                correo: lead.email,
                fechaInicio: new Date().toISOString().split('T')[0],
                leadId: leadId,
                status: 'active',
                statusHistory: [],
                paymentHistory: [],
                ...studentFields
            };

            const saved = await this.saveStudent(student);
            
            // Update lead status
            await window.FirebaseData.updateContact(leadId, {
                status: 'Convertido',
                studentId: saved.id
            });

            return saved;
        } catch (error) {
            console.error('❌ Error converting lead:', error);
            throw error;
        }
    }
}

// ============================================
// SECTION 3: MODAL COMPONENTS
// ============================================

// NEW: Render inactive status modal
function renderInactiveModal(studentId) {
    return `
        <div id="inactiveModal" style="position: fixed; top: 0; left: 0; right: 0; bottom: 0; 
             background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;">
            <div style="background: white; padding: 2rem; border-radius: 8px; max-width: 500px; width: 90%;">
                <h3>📝 Marcar como Inactivo</h3>
                <form id="inactiveForm">
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label>Fecha de inactividad:</label>
                        <input type="date" id="inactiveDate" value="${new Date().toISOString().split('T')[0]}" required>
                    </div>
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label>Razón:</label>
                        <input type="text" id="inactiveReason" placeholder="Ej: Dejó de asistir, problemas de horario..." required>
                    </div>
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label>Notas adicionales:</label>
                        <textarea id="inactiveNotes" rows="3" placeholder="Detalles adicionales..." 
                                  style="width: 100%; padding: 0.5rem;"></textarea>
                    </div>
                    <div style="display: flex; gap: 1rem; justify-content: flex-end;">
                        <button type="button" onclick="closeInactiveModal()" class="btn btn-secondary">
                            Cancelar
                        </button>
                        <button type="submit" class="btn btn-primary" style="background: #ef4444;">
                            Marcar Inactivo
                        </button>
                    </div>
                </form>
            </div>
        </div>
    `;
}

// NEW: Render payment notes modal
function renderPaymentNotesModal(student) {
    return `
        <div id="paymentNotesModal" style="position: fixed; top: 0; left: 0; right: 0; bottom: 0; 
             background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;">
            <div style="background: white; padding: 2rem; border-radius: 8px; max-width: 600px; width: 90%;">
                <h3>💰 Notas de Pago - ${student.nombre}</h3>
                
                ${student.paymentHistory && student.paymentHistory.length > 0 ? `
                    <div style="margin-bottom: 1rem; padding: 1rem; background: #f3f4f6; border-radius: 4px;">
                        <h4>Historial de cambios:</h4>
                        ${student.paymentHistory.map(h => `
                            <div style="margin-bottom: 0.5rem; font-size: 0.9rem;">
                                📅 ${new Date(h.changedAt).toLocaleDateString()} - 
                                De $${(h.previousValue || 0).toLocaleString()} a $${(h.newValue || 0).toLocaleString()}
                                ${h.notes ? `<br><small>${h.notes}</small>` : ''}
                            </div>
                        `).join('')}
                    </div>
                ` : ''}
                
                <form id="paymentNotesForm">
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label>Valor actual: $${(student.valor || 0).toLocaleString()}</label>
                    </div>
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label>Nuevo valor ($):</label>
                        <input type="number" id="newPaymentValue" value="${student.valor || ''}" min="0">
                    </div>
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label>Notas del acuerdo especial:</label>
                        <textarea id="paymentNotes" rows="4" placeholder="Ej: 20% descuento por 2 meses, hermanos en la escuela..." 
                                  style="width: 100%; padding: 0.5rem;">${student.paymentNotes || ''}</textarea>
                    </div>
                    <div style="display: flex; gap: 1rem; justify-content: flex-end;">
                        <button type="button" onclick="closePaymentNotesModal()" class="btn btn-secondary">
                            Cancelar
                        </button>
                        <button type="submit" class="btn btn-primary">
                            Guardar Cambios
                        </button>
                    </div>
                </form>
            </div>
        </div>
    `;
}

// ============================================
// SECTION 4: FORM RENDERING
// ============================================

// Helper function to get Grupos 2.0 options for the dropdown
// Official course types (priceList/cursoTipos, admin-managed in 💲 Precios).
// Selecting one auto-fills the official monthly price — no hand-typed values.
function getCursoTipoOptions(selected) {
    const tipos = window.PricingManager?.priceList?.cursoTipos || {};
    return Object.entries(tipos)
        .sort((a, b) => (a[1].nombre || '').localeCompare(b[1].nombre || ''))
        .map(([id, t]) =>
            `<option value="${id}" data-mensual="${Number(t.mensual) || 0}" ${selected === id ? 'selected' : ''}>${t.nombre} — $${(Number(t.mensual) || 0).toLocaleString('es-CO')}/mes</option>`)
        .join('');
}

window.applyCursoTipo = function(which) {
    const select = document.getElementById(which === '2' ? 'stuCursoTipo2' : 'stuCursoTipo');
    const input = document.getElementById(which === '2' ? 'stuValor2' : 'stuValor');
    if (!select || !input) return;
    const opt = select.options[select.selectedIndex];
    const mensual = Number(opt?.dataset?.mensual) || 0;
    if (mensual > 0) input.value = mensual;
};

function getGrupos2Options(selectedGrupo) {
    // Try to get groups from Grupos 2.0 system first
    if (window.GroupsManager2 && window.GroupsManager2.groups && window.GroupsManager2.groups.size > 0) {
        const groups = Array.from(window.GroupsManager2.groups.values())
            .filter(g => g.status === 'active')
            .sort((a, b) => a.groupId - b.groupId);

        return groups.map(g => {
            const displayName = g.displayName || `Grupo ${g.groupId}`;
            const studentCount = g.studentIds ? g.studentIds.length : 0;
            const maxStudents = g.maxStudents || 8;
            return `<option value="${g.groupId}" ${selectedGrupo == g.groupId ? 'selected' : ''}>
                ${g.groupId} - ${displayName} (${studentCount}/${maxStudents})
            </option>`;
        }).join('');
    }

    // Fallback to old groups system if Grupos 2.0 not available
    if (window.groupsData && window.groupsData.size > 0) {
        return Array.from(window.groupsData.keys()).map(g =>
            `<option value="${g}" ${selectedGrupo === g ? 'selected' : ''}>${g}</option>`
        ).join('');
    }

    return '';
}

// Botones rápidos de fecha de inicio (2 Dic 2026): mientras un año académico está por empezar,
// ofrecen el primer día de clases (lunes y sábado) y el primer lunes / sábado del mes siguiente,
// para no escribir la fecha a mano. Datos: PaymentConfig.academicYears (payments.js).
function studentStartDateButtonsHTML() {
    const cfg = window.PaymentConfig;
    const pad = (n) => String(n).padStart(2, '0');
    const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const today = iso(new Date());
    const label = (isoDate) => new Date(isoDate + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
    const btn = (text, isoDate, color) => `<button type="button" onclick="document.getElementById('stuFechaInicio').value='${isoDate}'"
        style="padding: 0.4rem 0.7rem; border: 1px solid ${color}; background: white; color: ${color}; border-radius: 999px; cursor: pointer; font-size: 0.82rem; font-weight: 600;">${text} · ${label(isoDate)}</button>`;
    const firstOnOrAfter = (isoDate, weekday) => {
        const d = new Date(isoDate + 'T12:00:00');
        while (d.getDay() !== weekday) d.setDate(d.getDate() + 1);
        return iso(d);
    };
    const out = [];
    Object.entries((cfg && cfg.academicYears) || {}).forEach(([year, ay]) => {
        const until = new Date(ay.classesStart + 'T12:00:00');
        until.setDate(until.getDate() + 60);
        if (today < ay.enrollmentOpens || today > iso(until)) return;
        const [y, m] = ay.classesStart.split('-').map(Number);
        const nextFirst = m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
        const nextName = new Date(nextFirst + 'T12:00:00').toLocaleDateString('es-CO', { month: 'long' });
        out.push(btn(`${year} entre semana`, ay.classesStart, '#4f46e5'));
        out.push(btn(`${year} sábados`, ay.saturdayStart, '#4f46e5'));
        out.push(btn(`Desde ${nextName}`, firstOnOrAfter(nextFirst, 1), '#0f766e'));
        out.push(btn(`Desde ${nextName} (sábados)`, firstOnOrAfter(nextFirst, 6), '#0f766e'));
    });
    out.push(btn('Hoy', today, '#6b7280'));
    return out.join('');
}

function renderStudentForm(student = null) {
    const isEdit = !!student;
    // Price fields are Director-only on a registered student — but a 🧪 Prueba
    // record (Test Class, no value yet) is converted to a real enrollment by
    // reception, so staff may set course type / value ONCE (15 Sep 2026).
    const priceLocked = isEdit && !window.isStudentMoneyAdmin() && !window.isTrialRecord(student);
    return `
        <div id="studentFormModal" style="position: fixed; top: 0; left: 0; right: 0; bottom: 0; 
             background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;">
            <div style="background: white; padding: 2rem; border-radius: 8px; max-width: 1240px; width: 94%;
                        max-height: 90vh; overflow-y: auto;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem;">
                    <h3>${isEdit ? '✏️ Editar' : '➕ Nuevo'} Estudiante</h3>
                    <button onclick="closeStudentFormModal()" style="background: none; border: none; font-size: 1.5rem; cursor: pointer;">
                        ✖
                    </button>
                </div>
                <form id="studentForm" style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">

                    <!-- Photo Section - spans both columns -->
                    <div class="form-group" style="grid-column: span 2; display: flex; justify-content: center; padding: 1rem; background: #f9fafb; border-radius: 8px; margin-bottom: 0.5rem;">
                        <div style="text-align: center;">
                            <div id="studentPhotoPreview" style="width: 120px; height: 120px; border-radius: 50%; background: #e5e7eb; display: flex; align-items: center; justify-content: center; margin: 0 auto 1rem; overflow: hidden; border: 3px solid #d1d5db;">
                                ${student?.photoUrl ?
                                    `<img src="${student.photoUrl}" style="width: 100%; height: 100%; object-fit: cover;">` :
                                    `<span style="font-size: 3rem; color: #9ca3af;">👤</span>`
                                }
                            </div>
                            <input type="hidden" id="stuPhotoUrl" value="${student?.photoUrl || ''}">
                            <div style="display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap;">
                                <button type="button" onclick="captureStudentPhoto()" style="padding: 0.5rem 1rem; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 0.85rem;">
                                    📷 Tomar Foto
                                </button>
                                <button type="button" onclick="uploadStudentPhoto()" style="padding: 0.5rem 1rem; background: #10b981; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 0.85rem;">
                                    📁 Subir Archivo
                                </button>
                                ${student?.photoUrl ? `
                                <button type="button" onclick="removeStudentPhoto()" style="padding: 0.5rem 1rem; background: #ef4444; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 0.85rem;">
                                    🗑️ Quitar
                                </button>
                                ` : ''}
                            </div>
                            <input type="file" id="stuPhotoFile" accept="image/*" style="display: none;" onchange="handlePhotoFileSelect(event)">
                        </div>
                    </div>

                    ${(() => {
                        // 🎥 Live-class summary (from the last getB2BStudents fetch)
                        const live = student?.tutorboxUid ? (window._liveByUid || {})[student.tutorboxUid] : null;
                        if (!student?.tutorboxUid) return '';
                        const lc = live?.liveClass;
                        const href = `https://tutorbox.app/admin/student?uid=${encodeURIComponent(student.tutorboxUid)}${lc?.lastCode ? `&c=${lc.lastCode}` : ''}&name=${encodeURIComponent(student.nombre || '')}`;
                        return `
                    <div class="form-group" style="grid-column: span 2; background: #ecfeff; border: 1px solid #a5f3fc; border-radius: 8px; padding: 0.75rem 1rem; margin-bottom: 0.5rem;">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
                            <strong style="color: #155e75;">🎥 Clases en vivo (TutorBox)</strong>
                            <a href="${href}" target="_blank" rel="noopener" style="font-size: 0.8rem; color: #0e7490; font-weight: 600;">Ver historial completo ↗</a>
                        </div>
                        ${!live ? `<div style="font-size: 0.85rem; color: #64748b; margin-top: 0.35rem;">Datos no cargados aún — vuelve a abrir en unos segundos.</div>` : lc && lc.lastDate ? `
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.5rem; margin-top: 0.5rem; font-size: 0.85rem; color: #164e63;">
                            <div>📅 Última clase: <b>${lc.lastDate}</b></div>
                            <div>🗓 Días asistidos: <b>${lc.days}</b> · racha <b>${lc.streak}</b></div>
                            <div>💎 Cristales: <b>${lc.crystals}</b></div>
                            <div>🎮 Juegos: <b>${lc.games}</b> · 🗣 habló <b>${lc.spoken}</b> · ✔ <b>${lc.correct}</b></div>
                            <div>🎟️ Código: <b style="font-family: monospace;">${live.loginCode || '—'}</b></div>
                            <div>📸 Selfie de clase: <b>${live.hasClassPhoto ? 'sí' : 'no'}</b></div>
                        </div>` : `
                        <div style="font-size: 0.85rem; color: #64748b; margin-top: 0.35rem;">Cuenta creada (${live.email || ''}), código <b style="font-family: monospace;">${live.loginCode || '—'}</b>. Aún no ha entrado a una clase en vivo${live.lastCodeLogin ? ` — último login con código ${live.lastCodeLogin.slice(0, 10)}` : ''}.</div>`}
                    </div>`;
                    })()}

                    <div class="stu-step" style="grid-column: 1 / -1; margin-top: 0.5rem; padding: 0.45rem 0.75rem; background: #eef2ff; border-left: 4px solid #4f46e5; border-radius: 4px; color: #312e81;">
                        <strong>1 · Datos del estudiante</strong>
                    </div>

                    <div class="form-group">
                        <label>Nombre Completo*</label>
                        <input type="text" id="stuNombre" value="${student?.nombre || ''}" required>
                    </div>
                    
                    <div class="form-group">
                        <label>Tipo Documento</label>
                        <select id="stuTipoDoc">
                            <option value="C.C" ${student?.tipoDoc === 'C.C' ? 'selected' : ''}>C.C</option>
                            <option value="T.I" ${student?.tipoDoc === 'T.I' ? 'selected' : ''}>T.I</option>
                            <option value="C.E" ${student?.tipoDoc === 'C.E' ? 'selected' : ''}>C.E</option>
                            <option value="PAS" ${student?.tipoDoc === 'PAS' ? 'selected' : ''}>Pasaporte</option>
                            <option value="PPT" ${student?.tipoDoc === 'PPT' ? 'selected' : ''}>PPT</option>
                        </select>
                    </div>
                    
                    <div class="form-group">
                        <label>Número Documento*</label>
                        <input type="text" id="stuNumDoc" value="${student?.numDoc || ''}" required>
                    </div>
                    
                    <div class="form-group">
                        <label>Edad</label>
                        <input type="number" id="stuEdad" value="${student?.edad || ''}" min="3" max="100">
                    </div>
                    
                    <div class="form-group">
                        <label>Teléfono (celular, 10 números)*</label>
                        <input type="tel" id="stuTelefono" value="${student?.telefono || ''}" required>
                    </div>
                    
                    <div class="form-group">
                        <label>Correo</label>
                        <input type="email" id="stuCorreo" value="${student?.correo || ''}">
                    </div>
                    
                    <div class="stu-step" style="grid-column: 1 / -1; margin-top: 0.5rem; padding: 0.45rem 0.75rem; background: #eef2ff; border-left: 4px solid #4f46e5; border-radius: 4px; color: #312e81;">
                        <strong>2 · Acudiente</strong> <span style="font-weight: 400; font-size: 0.85rem; color: #4338ca;">— obligatorio si es menor de edad</span>
                    </div>

                    <div class="form-group">
                        <label>Nombre del acudiente</label>
                        <input type="text" id="stuAcudiente" value="${student?.acudiente || ''}">
                    </div>

                    <div class="form-group">
                        <label>Tipo Doc. Acudiente</label>
                        <select id="stuTipoDocAcudiente">
                            <option value="" ${!student?.tipoDocAcudiente ? 'selected' : ''}>Seleccionar</option>
                            <option value="C.C" ${student?.tipoDocAcudiente === 'C.C' ? 'selected' : ''}>C.C</option>
                            <option value="T.I" ${student?.tipoDocAcudiente === 'T.I' ? 'selected' : ''}>T.I</option>
                            <option value="C.E" ${student?.tipoDocAcudiente === 'C.E' ? 'selected' : ''}>C.E</option>
                            <option value="PAS" ${student?.tipoDocAcudiente === 'PAS' ? 'selected' : ''}>Pasaporte</option>
                            <option value="PPT" ${student?.tipoDocAcudiente === 'PPT' ? 'selected' : ''}>PPT</option>
                        </select>
                    </div>
                    
                    <div class="form-group">
                        <label>Número Doc. Acudiente</label>
                        <input type="text" id="stuDocAcudiente" value="${student?.docAcudiente || ''}">
                    </div>
                    
                    <div class="form-group" style="grid-column: span 2;">
                        <label>🏫 Colegio <small style="color:#6b7280;">(opcional — adultos sin colegio lo dejan vacío)</small></label>
                        ${window.ColegioPicker ? window.ColegioPicker.html('stu', student?.colegio || null) : ''}
                    </div>
                    
                    <div class="stu-step" style="grid-column: 1 / -1; margin-top: 0.5rem; padding: 0.45rem 0.75rem; background: #eef2ff; border-left: 4px solid #4f46e5; border-radius: 4px; color: #312e81;">
                        <strong>3 · Curso y grupo</strong>
                    </div>

                    <div class="form-group">
                        <label>Curso (idioma)</label>
                        <select id="stuIdioma">
                            ${[['Inglés', 'Inglés'], ['Español', 'Español (para extranjeros)'], ['Francés', 'Francés']].map(([v, l]) =>
                                `<option value="${v}" ${(student?.idioma || 'Inglés') === v ? 'selected' : ''}>${l}</option>`).join('')}
                        </select>
                    </div>

                    <div class="form-group">
                        <label>Modalidad</label>
                        <select id="stuModalidad" onchange="handleModalidadChange()">
                            <option value="">Seleccionar</option>
                            <option value="Presencial" ${student?.modalidad === 'Presencial' ? 'selected' : ''}>Presencial</option>
                            <option value="Compañia" ${student?.modalidad === 'Compañia' ? 'selected' : ''}>Compañía</option>
                            <option value="Escuela" ${student?.modalidad === 'Escuela' ? 'selected' : ''}>Escuela</option>
                            <option value="Online" ${student?.modalidad === 'Online' ? 'selected' : ''}>Online</option>
                            <option value="Privadas" ${student?.modalidad === 'Privadas' ? 'selected' : ''}>Privadas</option>
                            <option value="Prueba" ${student?.modalidad === 'Prueba' ? 'selected' : ''}>🧪 Prueba (Test Class, sin valor)</option>
                        </select>
                    </div>

                    <div class="form-group" id="modalidadDetalleGroup" style="display: ${student?.modalidad === 'Compañia' || student?.modalidad === 'Escuela' ? 'block' : 'none'};">
                        <label id="modalidadDetalleLabel">
                            ${student?.modalidad === 'Compañia' ? 'Compañía' : student?.modalidad === 'Escuela' ? 'Escuela' : 'Detalle'}
                        </label>
                        <select id="stuModalidadDetalle">
                            <option value="">Seleccionar</option>
                            ${student?.modalidad === 'Compañia' ? `
                                <option value="COATS" ${student?.modalidadDetalle === 'COATS' ? 'selected' : ''}>COATS</option>
                                <option value="OTRA" ${student?.modalidadDetalle === 'OTRA' ? 'selected' : ''}>OTRA</option>
                            ` : student?.modalidad === 'Escuela' ? `
                                <option value="Hogar Nazareth" ${student?.modalidadDetalle === 'Hogar Nazareth' ? 'selected' : ''}>Hogar Nazareth</option>
                                <option value="Remigio" ${student?.modalidadDetalle === 'Remigio' ? 'selected' : ''}>Remigio</option>
                                <option value="otro" ${student?.modalidadDetalle === 'otro' ? 'selected' : ''}>Otro</option>
                            ` : ''}
                        </select>
                    </div>

                    <div class="form-group" style="grid-column: 1 / -1;">
                        <label>Fecha de inicio de clases*</label>
                        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center;">
                            <input type="date" id="stuFechaInicio" value="${student?.fechaInicio || ''}" required style="max-width: 190px;">
                            ${studentStartDateButtonsHTML()}
                        </div>
                        <small style="color: #6b7280; display: block; margin-top: 0.25rem;">Es el día de su PRIMERA clase. De esta fecha sale el primer mes que debe pagar.</small>
                    </div>

                    <div class="form-group" style="grid-column: 1 / -1;">
                        <label>Grupo — toca la tarjeta (franja · nivel · profesor · cupo)</label>
                        ${typeof trialsBoardHTML === 'function'
                            ? trialsBoardHTML('stuGrupo', student?.grupo || '', { allGroups: true, clearLabel: 'Sin asignar' })
                            : `<select id="stuGrupo"><option value="">Sin asignar</option>${getGrupos2Options(student?.grupo)}</select>`}
                    </div>

                    <div class="stu-step" style="grid-column: 1 / -1; margin-top: 0.5rem; padding: 0.45rem 0.75rem; background: #eef2ff; border-left: 4px solid #4f46e5; border-radius: 4px; color: #312e81;">
                        <strong>4 · Pago</strong> <span style="font-weight: 400; font-size: 0.85rem; color: #4338ca;">— cuánto paga al mes y qué día</span>
                    </div>

                    <div class="form-group">
                        <label>Tipo Pago</label>
                        <select id="stuTipoPago" onchange="handleTipoPagoChange()" ${priceLocked ? 'disabled style="background:#f3f4f6;"' : ''}>
                            <option value="MENSUAL" ${student?.tipoPago === 'MENSUAL' ? 'selected' : ''}>Mensual</option>
                            <option value="SEMESTRAL" ${student?.tipoPago === 'SEMESTRAL' ? 'selected' : ''}>Semestral</option>
                            <option value="POR_HORAS" ${student?.tipoPago === 'POR_HORAS' ? 'selected' : ''}>Por horas</option>
                        </select>
                    </div>

                    <div class="form-group" id="valorMensualGroup" style="display: ${!student || student?.tipoPago !== 'POR_HORAS' ? 'block' : 'none'};">
                        <label>Tipo de curso</label>
                        <select id="stuCursoTipo" onchange="applyCursoTipo('1')" ${priceLocked ? 'disabled style="background:#f3f4f6;"' : ''}>
                            <option value="">— Elegir tipo de curso (pone el precio oficial) —</option>
                            ${getCursoTipoOptions(student?.cursoTipo)}
                        </select>
                        <label style="margin-top: 0.5rem;">Valor de la mensualidad ($) <small style="color:#6b7280; font-weight: 400;">— el valor ACORDADO con el estudiante</small></label>
                        <input type="number" id="stuValor" value="${student?.valor || ''}" min="0" placeholder="Valor mensual" ${priceLocked ? 'readonly style="background:#f3f4f6;"' : ''}>
                        ${priceLocked ? '<small style="color:#92400e;">Solo el Director puede cambiar el valor de un estudiante ya registrado.</small>' : ''}
                        ${isEdit && !priceLocked && !window.isStudentMoneyAdmin() ? '<small style="color:#065f46;">🧪 Registro de prueba: puedes fijar el tipo de curso y el valor una sola vez. Después solo el Director podrá cambiarlos.</small>' : ''}
                    </div>

                    <div class="form-group" id="valorHoraGroup" style="display: ${student?.tipoPago === 'POR_HORAS' ? 'block' : 'none'};">
                        <label>Valor / Hora ($)</label>
                        <input type="number" id="stuValorHora" value="${student?.valorHora || ''}" min="0" placeholder="Valor por hora" step="0.01" ${priceLocked ? 'readonly style="background:#f3f4f6;"' : ''}>
                    </div>

                    <div class="form-group">
                        <label>Día de pago (del 1 al 31)</label>
                        <input type="number" id="stuDiaPago" value="${student?.diaPago || '1'}" min="1" max="31" ${priceLocked ? 'readonly style="background:#f3f4f6;"' : ''}>
                        <small style="color: #6b7280; display: block; margin-top: 0.25rem;">Día del mes en que debe pagar la mensualidad; de aquí salen los recordatorios de cobro.${priceLocked ? ' Solo el Director lo puede cambiar.' : ''}</small>
                    </div>

                    <div class="form-group" id="segundoCursoGroup" style="display: ${!student || student?.tipoPago !== 'POR_HORAS' ? 'block' : 'none'}; border: 1px dashed #a78bfa; border-radius: 8px; padding: 0.75rem; background: #f5f3ff;">
                        <label style="font-weight: 600;">➕ Segundo curso (opcional)</label>
                        <small style="display: block; color: #6b7280; margin-bottom: 0.5rem;">
                            Para estudiantes que toman dos cursos (ej: entre semana + sábados).
                            La mensualidad total a facturar será la suma de los dos valores.
                        </small>
                        <label>Grupo segundo curso — toca la tarjeta</label>
                        ${typeof trialsBoardHTML === 'function'
                            ? trialsBoardHTML('stuGrupo2', student?.grupo2 || '', { allGroups: true, clearLabel: 'Sin segundo curso', legend: false })
                            : `<select id="stuGrupo2"><option value="">Sin segundo curso</option>${getGrupos2Options(student?.grupo2)}</select>`}
                        <label style="margin-top: 0.5rem;">Tipo de curso (segundo curso)</label>
                        <select id="stuCursoTipo2" onchange="applyCursoTipo('2')" ${priceLocked ? 'disabled style="background:#f3f4f6;"' : ''}>
                            <option value="">— Elegir tipo de curso —</option>
                            ${getCursoTipoOptions(student?.cursoTipo2)}
                        </select>
                        <label style="margin-top: 0.5rem;">Valor mensualidad segundo curso ($)</label>
                        <input type="number" id="stuValor2" value="${student?.valor2 || ''}" min="0" placeholder="0 = sin cobro adicional" ${priceLocked ? 'readonly style="background:#f3f4f6;"' : ''}>
                        ${priceLocked ? '<small style="color:#92400e;">Solo el Director puede cambiar el valor del segundo curso.</small>' : ''}
                    </div>

                    ${!isEdit ? `
                    <div class="form-group" style="grid-column: 1 / -1; background: #f0fdf4; border: 1px solid #86efac; border-radius: 8px; padding: 0.6rem 0.8rem; color: #166534; font-size: 0.9rem;">
                        💵 <b>La matrícula y el primer pago NO se escriben aquí.</b> Al guardar, el sistema te ofrece el paso siguiente:
                        <b>Registrar el pago</b>, donde eliges el mes, el valor y cómo pagó.
                    </div>
                    ` : ''}

                    <div id="stuFormProblems" style="display: none; grid-column: 1 / -1; background: #fef2f2; border: 1px solid #f87171; border-radius: 8px; padding: 0.75rem 1rem; color: #991b1b; font-size: 0.92rem; line-height: 1.5;"></div>

                    <div style="grid-column: 1/-1; display: flex; gap: 1rem; justify-content: flex-end;">
                        <button type="button" onclick="closeStudentFormModal()" class="btn btn-secondary">
                            Cancelar
                        </button>
                        <button type="submit" id="stuSubmitBtn" class="btn btn-primary">
                            ${isEdit ? 'Actualizar' : 'Guardar'} Estudiante
                        </button>
                    </div>
                </form>
            </div>
        </div>
    `;
}

// ============================================
// SECTION 5: TABLE RENDERING
// ============================================

function renderStudentTable(students) {
    if (!students.length) {
        return '<div style="text-align: center; padding: 2rem; color: #666;">No hay estudiantes registrados</div>';
    }

    return `
        <table style="width: 100%; background: white; border-radius: 8px; overflow: hidden;">
            <thead style="background: #f3f4f6;">
                <tr>
                    <th style="padding: 0.75rem; text-align: center; width: 50px;">#</th>
                    <th style="padding: 0.75rem; text-align: left;">Nombre</th>
                    <th style="padding: 0.75rem; text-align: center; width: 56px;" title="Día de Pago registrado en la ficha del estudiante">DP1</th>
                    <th style="padding: 0.75rem; text-align: center; width: 72px;" title="Día de pago ajustado (manual) — se guarda al salir de la casilla. Escribe 0 (se pone morado) si el estudiante pagó el SEMESTRE completo: no se le cobra ni recibe avisos. Vacío = no está en cobro mensual.">DP2 · 0=sem</th>
                    <th style="padding: 0.75rem; text-align: center; width: 60px;" title="Clic cicla: — automático · 🟢 OK no enviarle aviso este mes · S paga por SEMESTRE (se vence al terminar el semestre) · T estudiante de TEST · 📅 ACUERDO DE PAGO (pide fecha: no se le bloquea y el aviso le dice esa fecha, se vence solo) · 🔴 No avisar igual. Verde claro = automático, Pagos ya registra el pago del mes. OJO: marcar OK no registra el dinero; el pago se registra en Pagos.">OK · S · T</th>
                    <th style="padding: 0.75rem; text-align: left;">Teléfono</th>
                    <th style="padding: 0.75rem; text-align: left;">Grupo</th>
                    <th style="padding: 0.75rem; text-align: left;">Pago</th>
                    <th style="padding: 0.75rem; text-align: left;" title="Último pago registrado en el módulo de Pagos">Último Pago</th>
                    <th style="padding: 0.75rem; text-align: center;">Fecha Registro</th>
                    <th style="padding: 0.75rem; text-align: center;">Estado</th>
                    <th style="padding: 0.75rem; text-align: center;">Acciones</th>
                </tr>
            </thead>
            <tbody>
                ${students.map((s, index) => {
                    // Ensure telefono is a string
                    const phoneNumber = String(s.telefono || '').replace(/\D/g, '');
                    const isInactive = s.status === 'inactive';
                    const rowStyle = isInactive ? 'background: #fee2e2;' : '';

                    // Format registration date
                    const formatDate = (isoDate) => {
                        if (!isoDate) return '-';
                        const date = new Date(isoDate);
                        const day = String(date.getDate()).padStart(2, '0');
                        const month = String(date.getMonth() + 1).padStart(2, '0');
                        const year = date.getFullYear();
                        return `${day}/${month}/${year}`;
                    };

                    return `
                        <tr style="border-top: 1px solid #e5e7eb; ${rowStyle}">
                            <td style="padding: 0.75rem; text-align: center; font-weight: bold; color: #6b7280;">
                                ${index + 1}
                            </td>
                            <td style="padding: 0.75rem;">
                                <div style="display: flex; align-items: center; gap: 0.5rem;">
                                    <div style="width: 32px; height: 32px; border-radius: 50%; background: #e5e7eb; display: flex; align-items: center; justify-content: center; overflow: hidden; flex-shrink: 0; ${s.photoUrl ? 'cursor: pointer;' : ''}" ${s.photoUrl ? `onclick="viewStudentPhotoFull('${s.photoUrl}', '${(s.nombre || '').replace(/'/g, "\\'")}')"` : ''}>
                                        ${s.photoUrl ?
                                            `<img src="${s.photoUrl}" loading="lazy" style="width: 100%; height: 100%; object-fit: cover;">` :
                                            `<span style="font-size: 0.9rem; color: #9ca3af;">👤</span>`
                                        }
                                    </div>
                                    <span>${s.nombre || '-'}${s.paymentNotes ? ' 📋' : ''}</span>
                                </div>
                            </td>
                            <td style="padding: 0.75rem; text-align: center; font-weight: 700; color: #374151;">${s.diaPago || '-'}</td>
                            <td style="padding: 0.5rem; text-align: center;">
                                <input type="number" min="0" max="31" value="${s.diaPago2 ?? ''}" placeholder="—"
                                       onchange="saveDiaPago2('${s.id}', this)"
                                       title="${Number(s.diaPago2) === 0 ? '🎓 SEMESTRE PAGADO — no se le cobra ni se le envían avisos. Escribe un día 1-31 para volver a cobro mensual.' : 'Día de pago ajustado — se guarda al salir de la casilla. Escribe 0 si pagó el semestre completo (no se le cobra).'}"
                                       style="width: 56px; padding: 0.35rem; text-align: center; border-radius: 4px; font-weight: 800; ${Number(s.diaPago2) === 0
                                           ? 'border: 2px solid #6d28d9; color: #ffffff; background: #7c3aed;'
                                           : 'border: 1px solid #d1d5db; color: #7c3aed; background: #faf5ff;'}">
                            </td>
                            <td id="pagoOK-${s.id}" style="padding: 0.5rem; text-align: center;"></td>
                            <td style="padding: 0.75rem;">
                                ${phoneNumber ? `
                                    <a href="https://wa.me/57${phoneNumber}"
                                       target="_blank" style="color: #059669;">
                                        ${s.telefono || '-'}
                                    </a>
                                ` : '-'}
                            </td>
                            <td style="padding: 0.75rem;">
                                ${(s.grupo && !isNaN(parseInt(s.grupo))) ? `
                                    <span style="background: #10b981; color: white; padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.85rem; font-weight: 500;">
                                        📚 ${s.grupo}
                                    </span>
                                ` : '<span style="color: #9ca3af;">Sin grupo</span>'}
                            </td>
                            <td style="padding: 0.75rem;">
                                ${s.tipoPago === 'POR_HORAS' ? 'Por horas' : s.tipoPago || '-'}<br>
                                <small>${s.tipoPago === 'POR_HORAS' ?
                                    `$${(s.valorHora || 0).toLocaleString()}/hora` :
                                    `$${window.getStudentMonthlyTotal(s).toLocaleString()}${s.valor2 ? ' (2 cursos)' : ''}`
                                }</small>
                            </td>
                            <td style="padding: 0.75rem;" id="lastPay-${s.id}">
                                <span style="color: #9ca3af; font-size: 0.8rem;">…</span>
                            </td>
                            <td style="padding: 0.75rem; text-align: center;">
                                <span style="color: #6b7280; font-size: 0.9rem;">
                                    ${formatDate(s.createdAt)}
                                </span>
                            </td>
                            <td style="padding: 0.75rem; text-align: center;">
                                <button onclick="toggleStatus('${s.id}')" class="btn btn-sm"
                                        style="background: ${isInactive ? '#ef4444' : '#10b981'}; color: white;">
                                    ${isInactive ? '❌ Inactivo' : '✅ Activo'}
                                </button>
                            </td>
                            <td style="padding: 0.75rem; text-align: center;">
                                <div style="display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap;">
                                    <button onclick="editStudent('${s.id}')" class="btn btn-sm"
                                            style="background: #3b82f6; color: white; padding: 0.5rem 0.75rem; font-family: 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif; font-size: 1.2rem; min-width: 42px; height: 36px; line-height: 1;"
                                            aria-label="Editar" title="Editar">
                                        ✏️
                                    </button>
                                    <button onclick="viewStudentPayments('${s.id}')" class="btn btn-sm"
                                            style="background: #10b981; color: white; padding: 0.5rem 0.75rem; font-family: 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif; font-size: 1.2rem; min-width: 42px; height: 36px; line-height: 1;"
                                            aria-label="Pagos" title="Ver Pagos">
                                        💰
                                    </button>
                                    <button onclick="openStudentNotes('${s.id}')" class="btn btn-sm"
                                            style="background: ${s.notes && s.notes.length > 0 ? '#f59e0b' : '#8b5cf6'}; color: white; padding: 0.5rem 0.75rem; font-family: 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif; font-size: 1.2rem; min-width: 42px; height: 36px; line-height: 1;"
                                            aria-label="Notas" title="${s.notes && s.notes.length > 0 ? 'Ver Notas (' + s.notes.length + ')' : 'Notas del Estudiante'}">
                                        📝
                                    </button>
                                    ${s.hasAppAccount ? `
                                    <button onclick="spShowStudentDetailModal('${s.tutorboxUid}')"
                                          title="Ver progreso: ${s.tutorboxEmail || ''}"
                                          style="background: #d1fae5; color: #065f46; padding: 0.4rem 0.6rem; border-radius: 6px; font-size: 0.75rem; font-weight: 600; display: inline-flex; align-items: center; height: 36px; border: 1px solid #a7f3d0; cursor: pointer;">
                                        ✓ App
                                    </button>
                                    ` : `
                                    <button onclick="showCreateStudentAccountModal('${s.id}')" class="btn btn-sm"
                                            style="background: #7c3aed; color: white; padding: 0.5rem 0.75rem; font-family: 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif; font-size: 1.2rem; min-width: 42px; height: 36px; line-height: 1;"
                                            aria-label="Crear Cuenta TutorBox" title="${s.tutorboxUid ? 'Activar acceso a la APP (ya tiene cuenta de clase)' : 'Crear Cuenta TutorBox (app)'}">
                                        📱
                                    </button>
                                    `}
                                    <span id="liveChip-${s.id}"></span>
                                    ${s.loginCode ? `
                                    <button onclick="copyLoginCode('${s.loginCode}')"
                                          title="Código de clase (clic para copiar). Doble clic = imprimir tarjeta"
                                          ondblclick="printLoginCard('${s.id}')"
                                          style="background: #fef3c7; color: #92400e; padding: 0.4rem 0.6rem; border-radius: 6px; font-size: 0.85rem; font-weight: 800; font-family: monospace; letter-spacing: 0.08em; display: inline-flex; align-items: center; height: 36px; border: 1px solid #fcd34d; cursor: pointer;">
                                        🎟️ ${s.loginCode}
                                    </button>
                                    ` : `
                                    <button onclick="generateStudentLoginCode('${s.id}')"
                                          title="Generar código de clase (letra + 5 números) para entrar a las clases en vivo sin contraseña${s.tutorboxUid ? '' : ' — crea una cuenta solo-clases'}"
                                          style="background: #fffbeb; color: #b45309; padding: 0.4rem 0.6rem; border-radius: 6px; font-size: 0.75rem; font-weight: 600; display: inline-flex; align-items: center; height: 36px; border: 1px dashed #f59e0b; cursor: pointer;">
                                        🎟️ Código
                                    </button>
                                    `}
                                    ${(window.userRole === 'admin' || window.userRole === 'director') ? `
                                    <button onclick="deleteStudent('${s.id}')" class="btn btn-sm"
                                            style="background: #ef4444; color: white; padding: 0.5rem 0.75rem; font-family: 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif; font-size: 1.2rem; min-width: 42px; height: 36px; line-height: 1;"
                                            aria-label="Eliminar" title="Eliminar">
                                        🗑️
                                    </button>
                                    ` : ''}
                                </div>
                            </td>
                        </tr>
                    `;
                }).join('')}
            </tbody>
        </table>
    `;
}

// ============================================
// SECTION 6: MAIN TAB LOADER
// ============================================

window.StudentManager = new StudentManager();

window.loadStudentsTab = async function() {
    console.log('📚 Loading students tab');

    // Course-type catalog (official monthly prices) lives in PricingManager
    if (window.PricingManager && !window.PricingManager.loaded) {
        window.PricingManager.init().catch(() => {});
    }

    const container = document.getElementById('studentsContainer');
    if (!container) {
        console.error('❌ Students container not found');
        return;
    }

    await window.StudentManager.init();

    // Get current filters from localStorage or default to 'all'
    const currentStatusFilter = localStorage.getItem('studentStatusFilter') || 'all';
    const currentModalidadFilter = localStorage.getItem('studentModalidadFilter') || 'all';

    container.innerHTML = `
        <div style="padding: 1rem;">
            <!-- Header with title and new student button -->
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
                <h2>👥 Gestión de Estudiantes</h2>
                <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                    <button onclick="generateAllLoginCodes()" class="btn btn-sm" id="genAllCodesBtn"
                            title="Genera el código de clase para TODOS los estudiantes con cuenta TutorBox que aún no tienen uno (no cambia los existentes)"
                            style="background: #f59e0b; color: white;">
                        🎟️ Códigos para todos
                    </button>
                    <button onclick="syncClassPhotos()" class="btn btn-sm" id="syncClassPhotosBtn"
                            title="Trae las selfies tomadas en las clases en vivo (tutorbox.app) a la foto de perfil de cada estudiante con cuenta"
                            style="background: #0ea5e9; color: white;">
                        📸 Sincronizar fotos de clase
                    </button>
                    ${window.canSeeColegiosReport?.() ? `
                    <button onclick="showColegiosReport()" class="btn btn-sm"
                            title="Cuántos estudiantes hay de cada colegio"
                            style="background: #4f46e5; color: white;">
                        🏫 Por colegio
                    </button>` : ''}
                    <button onclick="showStudentForm()" class="btn btn-primary">
                        ➕ Nuevo Estudiante
                    </button>
                </div>
            </div>

            <!-- Quick Date Filters -->
            <div style="background: white; padding: 1rem; border-radius: 8px; margin-bottom: 1rem; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
                <h3 style="margin: 0 0 0.75rem 0; font-size: 1rem; color: #374151;">📅 Filtros Rápidos por Fecha de Registro</h3>
                <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1rem;">
                    <button onclick="applyQuickDateFilter('today')" class="btn btn-sm" style="background: #3b82f6; color: white;">
                        📅 Hoy
                    </button>
                    <button onclick="applyQuickDateFilter('week')" class="btn btn-sm" style="background: #3b82f6; color: white;">
                        📅 Esta Semana
                    </button>
                    <button onclick="applyQuickDateFilter('month')" class="btn btn-sm" style="background: #3b82f6; color: white;">
                        📅 Este Mes
                    </button>
                    <button onclick="applyQuickDateFilter('last30')" class="btn btn-sm" style="background: #3b82f6; color: white;">
                        📅 Últimos 30 Días
                    </button>
                    <button onclick="applyQuickDateFilter('year')" class="btn btn-sm" style="background: #3b82f6; color: white;">
                        📅 Este Año
                    </button>
                    <button onclick="clearDateFilters()" class="btn btn-sm" style="background: #6b7280; color: white;">
                        ❌ Limpiar Fechas
                    </button>
                </div>

                <!-- Custom Date Range -->
                <div style="display: flex; gap: 1rem; align-items: center; flex-wrap: wrap;">
                    <div>
                        <label style="font-size: 0.875rem; color: #6b7280; display: block; margin-bottom: 0.25rem;">Fecha Inicio:</label>
                        <input type="date" id="studentStartDate" style="padding: 0.5rem; border: 1px solid #e5e7eb; border-radius: 4px;">
                    </div>
                    <div>
                        <label style="font-size: 0.875rem; color: #6b7280; display: block; margin-bottom: 0.25rem;">Fecha Fin:</label>
                        <input type="date" id="studentEndDate" style="padding: 0.5rem; border: 1px solid #e5e7eb; border-radius: 4px;">
                    </div>
                    <button onclick="applyCustomDateFilter()" class="btn btn-sm" style="background: #10b981; color: white; margin-top: 1.25rem;">
                        🔍 Filtrar
                    </button>
                </div>
            </div>

            <!-- Other Filters -->
            <div style="display: flex; gap: 1rem; align-items: center; margin-bottom: 1rem; flex-wrap: wrap;">
                <select id="studentStatusFilter" style="padding: 0.5rem; border: 1px solid #e5e7eb; border-radius: 4px;">
                    <option value="all" ${currentStatusFilter === 'all' ? 'selected' : ''}>Todos</option>
                    <option value="active" ${currentStatusFilter === 'active' ? 'selected' : ''}>Activos</option>
                    <option value="inactive" ${currentStatusFilter === 'inactive' ? 'selected' : ''}>Inactivos</option>
                </select>
                ${mselHTML('studentModalidadFilter', 'Modalidad', 'Todas las modalidades',
                    [['Presencial', 'Presencial'], ['Compañia', 'Compañía'], ['Escuela', 'Escuela'], ['Online', 'Online'], ['Privadas', 'Privadas'], ['Prueba', '🧪 Prueba']])}
                ${mselHTML('studentTipoPagoFilter', '💳 Tipo de pago', 'Todos los tipos de pago',
                    [['MENSUAL', 'Mensual'], ['SEMESTRAL', 'Semestral'], ['POR_HORAS', 'Por horas'], ['NO_SEMESTRAL', 'No semestral (mensual + por horas)']])}
                ${mselHTML('studentPagoMesFilter', '📅 Pago del mes', 'Pago del mes: todos',
                    [['aldia', '✅ Al día (OK o S)'], ['debe', '⏳ Debe este mes (—, ½ o No)'], ['pendiente', '— Sin pago registrado'], ['parcial', '½ Pago parcial'], ['S', 'S Semestre'], ['T', 'T Test'], ['acuerdo', '📅 Con acuerdo de pago'], ['no', '🔴 Marcados No']])}
                <select id="studentUltimoPagoFilter" title="Fecha del último pago registrado" style="padding: 0.5rem; border: 1px solid #e5e7eb; border-radius: 4px;">
                    ${[['all', '💰 Último pago: cualquiera'], ['reciente', 'En los últimos 30 días'], ['30', 'Hace más de 30 días'], ['45', 'Hace más de 45 días'], ['60', 'Hace más de 60 días'], ['nunca', 'Nunca ha pagado']]
                        .map(([v, l]) => `<option value="${v}" ${(localStorage.getItem('studentUltimoPagoFilter') || 'all') === v ? 'selected' : ''}>${l}</option>`).join('')}
                </select>
                <button type="button" onclick="clearStudentFilters()" class="btn btn-sm" style="background: #e5e7eb;" title="Quitar todos los filtros">✖ Limpiar filtros</button>
                <input type="text" id="studentSearch" placeholder="Buscar por nombre, documento o teléfono..."
                       style="padding: 0.5rem; border: 1px solid #e5e7eb; border-radius: 4px; flex: 1; min-width: 200px;">
            </div>

            <!-- Results Counter -->
            <div id="studentResultsCounter" style="background: #f3f4f6; padding: 0.75rem 1rem; border-radius: 6px; margin-bottom: 1rem; font-weight: 500; color: #374151;">
                Mostrando ${window.StudentManager.getStudents({ status: currentStatusFilter, modalidad: currentModalidadFilter }).length} estudiantes
            </div>

            <div id="studentTableContainer">
                ${renderStudentTable(window.StudentManager.getStudents({ status: currentStatusFilter, modalidad: currentModalidadFilter }))}
            </div>
        </div>
    `;

    // 🎥 Live-class chips — AFTER the rows exist (9 Sep fix: when the data was
    // cached the paint ran before the table and the chips vanished until a
    // lucky reload). Fetch in the background, paint into each row's chip.
    window.refreshLiveClassChips();

    // 💰 Último Pago per row — same pattern as the chips: fetch in the
    // background, paint into each row's cell once the table exists.
    window.refreshLastPayments();

    // Add search listener
    document.getElementById('studentSearch')?.addEventListener('input', refreshStudentTable);

    // Add status filter listener
    document.getElementById('studentStatusFilter')?.addEventListener('change', (e) => {
        localStorage.setItem('studentStatusFilter', e.target.value);
        refreshStudentTable();
    });

    // Modalidad / Tipo de pago / Pago del mes: selección múltiple (mselHTML) — guardan y refrescan solos

    // 💳📅💰 filtros de pago (1 oct 2026) — se recuerdan en este navegador
    for (const [id, key] of [['studentUltimoPagoFilter', 'studentUltimoPagoFilter']]) {
        document.getElementById(id)?.addEventListener('change', (e) => {
            try { localStorage.setItem(key, e.target.value); } catch (_) {}
            refreshStudentTable();
        });
    }
    for (const id of ['studentModalidadFilter', 'studentTipoPagoFilter', 'studentPagoMesFilter']) window.mselSync(id);
    // The first paint above only applied estado + modalidad: apply the rest now.
    if (['studentTipoPagoFilter', 'studentPagoMesFilter', 'studentUltimoPagoFilter']
        .some(k => (localStorage.getItem(k) || 'all') !== 'all')) refreshStudentTable();

    // Add date filter listeners
    document.getElementById('studentStartDate')?.addEventListener('change', refreshStudentTable);
    document.getElementById('studentEndDate')?.addEventListener('change', refreshStudentTable);
};

// ============================================
// SECTION 7: GLOBAL FUNCTIONS (UPDATED)
// ============================================

window.showStudentForm = async function(studentId = null) {
    const student = studentId ? window.StudentManager.students.get(studentId) : null;

    // Remove any existing modal first
    const existingModal = document.getElementById('studentFormModal');
    if (existingModal) existingModal.remove();

    // Ensure Grupos 2.0 data is loaded for the dropdown
    if (window.GroupsManager2) {
        await window.GroupsManager2.init(true); // Force reload to get latest groups
    }
    // 🗓️ 26 Oct 2026 (fundador): el grupo se elige en el TABLERO de Clases de prueba (franja ·
    // nivel · profesor · cupo). Las salas en vivo (libro/unidad actuales) se cargan en segundo
    // plano y el tablero se repinta solo; mientras tanto se ven los grupos del CRM.
    if (typeof window.trialsPreload === 'function') { try { window.trialsPreload(); } catch (_) {} }

    // Append modal to container
    const container = document.getElementById('studentsContainer');
    container.insertAdjacentHTML('beforeend', renderStudentForm(student));

    document.getElementById('studentForm').onsubmit = async (e) => {
        e.preventDefault();
        const submitBtn = document.getElementById('stuSubmitBtn');
        if (submitBtn.disabled) return;
        submitBtn.disabled = true;
        submitBtn.textContent = '⏳ Guardando...';
        try {
            const saved = await saveStudentForm(studentId);
            // a new enrolment → offer the next step: Registrar el pago
            if (saved && saved.enrolled) window.showEnrollNextStep(saved.student);
        } catch (err) {
            submitBtn.disabled = false;
            submitBtn.textContent = studentId ? 'Actualizar Estudiante' : 'Guardar Estudiante';
        }
    };
};

// NEW: Close student form modal
window.closeStudentFormModal = function() {
    const modal = document.getElementById('studentFormModal');
    if (modal) modal.remove();
};

// Handle cascading dropdown for Modalidad field
window.handleModalidadChange = function() {
    const modalidad = document.getElementById('stuModalidad').value;
    const detalleGroup = document.getElementById('modalidadDetalleGroup');
    const detalleSelect = document.getElementById('stuModalidadDetalle');
    const detalleLabel = document.getElementById('modalidadDetalleLabel');
    const tipoPagoSelect = document.getElementById('stuTipoPago');

    if (modalidad === 'Compañia') {
        detalleGroup.style.display = 'block';
        detalleLabel.textContent = 'Compañía';
        detalleSelect.innerHTML = `
            <option value="">Seleccionar</option>
            <option value="COATS">COATS</option>
            <option value="OTRA">OTRA</option>
        `;
    } else if (modalidad === 'Escuela') {
        detalleGroup.style.display = 'block';
        detalleLabel.textContent = 'Escuela';
        detalleSelect.innerHTML = `
            <option value="">Seleccionar</option>
            <option value="Hogar Nazareth">Hogar Nazareth</option>
            <option value="Remigio">Remigio</option>
            <option value="otro">Otro</option>
        `;
    } else {
        detalleGroup.style.display = 'none';
        detalleSelect.value = '';
    }

    // When "Privadas" is selected, automatically set payment type to "POR_HORAS"
    if (modalidad === 'Privadas') {
        tipoPagoSelect.value = 'POR_HORAS';
        handleTipoPagoChange(); // Trigger the payment type change to show hourly fields
    }
};

// Handle payment type change to show/hide hourly rate field
window.handleTipoPagoChange = function() {
    const tipoPago = document.getElementById('stuTipoPago').value;
    const valorMensualGroup = document.getElementById('valorMensualGroup');
    const valorHoraGroup = document.getElementById('valorHoraGroup');

    const segundoCursoGroup = document.getElementById('segundoCursoGroup');

    if (tipoPago === 'POR_HORAS') {
        valorMensualGroup.style.display = 'none';
        valorHoraGroup.style.display = 'block';
        if (segundoCursoGroup) segundoCursoGroup.style.display = 'none';
        // Clear monthly value when switching to hourly
        document.getElementById('stuValor').value = '';
    } else {
        valorMensualGroup.style.display = 'block';
        valorHoraGroup.style.display = 'none';
        if (segundoCursoGroup) segundoCursoGroup.style.display = 'block';
        // Clear hourly value when switching to monthly/semester
        document.getElementById('stuValorHora').value = '';
    }
};

window.editStudent = function(id) {
    showStudentForm(id);
};

window.deleteStudent = async function(id) {
    // Double-check user role for security
    if (window.userRole !== 'admin' && window.userRole !== 'director') {
        window.showNotification('🚫 Comunícate con administración - no tienes permitido borrar datos de esta plataforma', 'error');
        return;
    }

    /* 🔗 23 sep 2026: los grupos del estudiante se leen ANTES de borrarlo — después
       la ficha ya no existe y no hay a quién preguntarle. Sin esto, borrar aquí
       dejaba al estudiante vivo para siempre en el grupo de TutorBox: inflaba la
       lista del salón y contaba como una inasistencia permanente en los reportes
       del grupo (caso real: el Nicolás Oviedo duplicado siguió en el grupo 121
       después de borrarlo). Agregar o quitar a CUALQUIER otro estudiante del grupo
       ya disparaba el sync y lo limpiaba de rebote; borrar, no. */
    const st = window.StudentManager?.students?.get(String(id));
    const groups = [...new Set([st?.grupo, st?.grupo2]
        .map(g => String(g ?? '').trim())
        .filter(g => g && !isNaN(parseInt(g))))];

    if (await window.StudentManager.deleteStudent(id)) {
        loadStudentsTab();
        // El sync manda la membresía COMPLETA del grupo y TutorBox poda a quien ya
        // no aparezca, así que basta con volver a correrlo por cada grupo tocado.
        for (const gid of groups) {
            try { await window.syncGroupMembersToTutorBox?.(gid); }
            catch (e) { console.warn(`syncGroupMembers tras borrar (grupo ${gid}):`, e.message); }
        }
        window.showNotification('✅ Estudiante eliminado', 'success');
    }
};

// UPDATED: Now calls closeStudentFormModal
window.cancelStudentForm = function() {
    closeStudentFormModal();
};

// UPDATED: Toggle student status - Now appends to studentsContainer
// Only Director / admin / super-admin may change a student's active status
window.isStudentMoneyAdmin = function() {
    const email = window.FirebaseData?.currentUser?.email;
    return email === 'admin@ciudadbilingue.com' || window.userRole === 'admin' || window.userRole === 'director';
};

// A 🧪 Prueba (Test Class) record, or one that never got a price, is not a
// registered student yet: reception may set its course type / value once.
// Mirrors the students/$id write rule (database.rules.json) — keep in sync.
window.isTrialRecord = function(student) {
    if (!student) return false;
    const valor = parseInt(student.valor) || 0;
    return student.modalidad === 'Prueba' || valor <= 0;
};

// Director/admin, or staff with the explicit 🔄 studentStatus permission (Admin →
// permisos). Mirrors the students/$id write rule (database.rules.json) — keep in sync.
window.canToggleStudentStatus = function() {
    if (window.isStudentMoneyAdmin()) return true;
    const pe = window.PermissionEnforcer;
    return pe?.userRole !== 'ventas' && pe?.userPermissions?.studentStatus === true;
};

// Status is part of what TutorBox mirrors: the profile's crmStatus and the group
// member list (syncGroupMembers sends active students only). Best-effort.
// window.* so Clases de prueba (trials.js) can reuse it on "No continúa" / "Reabrir"
window.syncStatusToTutorBox = syncStatusToTutorBox;
function syncStatusToTutorBox(id) {
    const st = window.StudentManager?.students?.get(String(id));
    if (!st) return;
    window.syncStudentToTutorBox?.(id, st);
    const groups = [...new Set([st.grupo, st.grupo2]
        .map(g => String(g ?? '').trim())
        .filter(g => g && !isNaN(parseInt(g))))];
    for (const gid of groups) {
        try { window.syncGroupMembersToTutorBox?.(gid); }
        catch (e) { console.warn(`syncGroupMembers tras cambio de estado (grupo ${gid}):`, e.message); }
    }
}

window.toggleStatus = async function(id) {
    const student = window.StudentManager.students.get(id);
    if (!student) return;

    if (!window.canToggleStudentStatus()) {
        window.showNotification('🚫 No tienes permiso para activar o inactivar estudiantes (pídelo al Director).', 'error');
        return;
    }

    if (student.status === 'active') {
        // Show modal for inactive details - FIXED: Append to studentsContainer
        const container = document.getElementById('studentsContainer');
        const existingModal = document.getElementById('inactiveModal');
        if (existingModal) existingModal.remove();
        
        container.insertAdjacentHTML('beforeend', renderInactiveModal(id));
        
        document.getElementById('inactiveForm').onsubmit = async (e) => {
            e.preventDefault();
            const inactiveData = {
                date: document.getElementById('inactiveDate').value,
                reason: document.getElementById('inactiveReason').value,
                notes: document.getElementById('inactiveNotes').value
            };
            
            await window.StudentManager.toggleStudentStatus(id, inactiveData);
            syncStatusToTutorBox(id);
            closeInactiveModal();
            loadStudentsTab();
            window.showNotification('📋 Estado actualizado', 'success');
        };
    } else {
        // Reactivating - just toggle
        if (confirm('¿Reactivar este estudiante?')) {
            await window.StudentManager.toggleStudentStatus(id, {
                reason: 'Reactivado',
                notes: 'Estudiante reactivado'
            });
            syncStatusToTutorBox(id);
            loadStudentsTab();
            window.showNotification('✅ Estudiante reactivado', 'success');
        }
    }
};

// UPDATED: Close inactive modal
window.closeInactiveModal = function() {
    const modal = document.getElementById('inactiveModal');
    if (modal) modal.remove();
};

// UPDATED: Open payment notes modal - Now appends to studentsContainer
window.openPaymentNotes = async function(id) {
    const student = window.StudentManager.students.get(id);
    if (!student) return;

    if (!window.isStudentMoneyAdmin()) {
        window.showNotification('🚫 Solo el Director puede cambiar el valor / acuerdo de pago de un estudiante.', 'error');
        return;
    }

    // FIXED: Append to studentsContainer instead of body
    const container = document.getElementById('studentsContainer');
    const existingModal = document.getElementById('paymentNotesModal');
    if (existingModal) existingModal.remove();
    
    container.insertAdjacentHTML('beforeend', renderPaymentNotesModal(student));
    
    document.getElementById('paymentNotesForm').onsubmit = async (e) => {
        e.preventDefault();
        
        const newValue = parseInt(document.getElementById('newPaymentValue').value) || 0;
        const notes = document.getElementById('paymentNotes').value;
        
        const updates = {
            paymentNotes: notes
        };
        
        // Only update value if it changed
        if (newValue !== student.valor) {
            updates.valor = newValue;
            updates.paymentChangeReason = notes || 'Actualización manual';
        }
        
        await window.StudentManager.updateStudent(id, updates);
        closePaymentNotesModal();
        loadStudentsTab();
        window.showNotification('💰 Notas de pago actualizadas', 'success');
    };
};

// UPDATED: Close payment notes modal
window.closePaymentNotesModal = function() {
    const modal = document.getElementById('paymentNotesModal');
    if (modal) modal.remove();
};

// ============================================
// STUDENT NOTES SYSTEM - Historial de Notas
// ============================================

window.openStudentNotes = function(studentId) {
    const student = window.StudentManager.students.get(studentId);
    if (!student) return;

    // Try to find the appropriate container (works from both Students and Payments modules)
    const container = document.getElementById('studentsContainer') ||
                      document.getElementById('paymentsContainer') ||
                      document.body;
    const existingModal = document.getElementById('studentNotesModal');
    if (existingModal) existingModal.remove();

    // Get notes array (create if doesn't exist)
    const notes = student.notes || [];

    const modal = `
        <div id="studentNotesModal" style="position: fixed; top: 0; left: 0; right: 0; bottom: 0;
             background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;">
            <div style="background: white; border-radius: 12px; max-width: 700px; width: 90%; max-height: 80vh; display: flex; flex-direction: column;">

                <!-- Header -->
                <div style="padding: 1.5rem; border-bottom: 2px solid #e5e7eb; background: linear-gradient(135deg, #8b5cf6 0%, #6366f1 100%); color: white; border-radius: 12px 12px 0 0;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <h3 style="margin: 0; font-size: 1.25rem;">📝 Notas de ${student.nombre}</h3>
                        <button onclick="closeStudentNotesModal()" style="background: rgba(255,255,255,0.2); border: none; color: white; width: 32px; height: 32px; border-radius: 50%; cursor: pointer; font-size: 1.2rem;">
                            ✖
                        </button>
                    </div>
                </div>

                <!-- Notes History -->
                <div id="notesHistoryContainer" style="flex: 1; overflow-y: auto; padding: 1.5rem; background: #f9fafb;">
                    ${notes.length === 0 ? `
                        <div style="text-align: center; padding: 3rem; color: #9ca3af;">
                            <div style="font-size: 3rem; margin-bottom: 1rem;">📝</div>
                            <p style="margin: 0; font-size: 1.1rem;">No hay notas registradas</p>
                            <p style="margin: 0.5rem 0 0 0; font-size: 0.9rem;">Agrega la primera nota abajo</p>
                        </div>
                    ` : notes.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map(note => `
                        <div style="background: white; padding: 1rem; margin-bottom: 1rem; border-radius: 8px; border-left: 4px solid #8b5cf6; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                            <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 0.5rem;">
                                <div style="display: flex; align-items: center; gap: 0.5rem;">
                                    <span style="background: #8b5cf6; color: white; padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.75rem; font-weight: 600;">
                                        ${note.createdByName || 'Usuario'}
                                    </span>
                                </div>
                                <div style="text-align: right; font-size: 0.75rem; color: #6b7280;">
                                    <div>${formatDateTime(note.createdAt)}</div>
                                </div>
                            </div>
                            <div style="white-space: pre-wrap; color: #374151; line-height: 1.6;">
                                ${note.text}
                            </div>
                        </div>
                    `).join('')}
                </div>

                <!-- Add New Note -->
                <div style="padding: 1.5rem; border-top: 2px solid #e5e7eb; background: white; border-radius: 0 0 12px 12px;">
                    <form id="addNoteForm" onsubmit="return false;">
                        <div style="margin-bottom: 1rem;">
                            <label style="display: block; margin-bottom: 0.5rem; font-weight: 600; color: #374151;">
                                ➕ Nueva Nota
                            </label>
                            <textarea id="newNoteText"
                                      placeholder="Escribe una nota sobre el estudiante..."
                                      style="width: 100%; min-height: 80px; padding: 0.75rem; border: 2px solid #e5e7eb; border-radius: 8px; font-family: inherit; resize: vertical;"
                                      required></textarea>
                        </div>
                        <div style="display: flex; gap: 0.75rem; justify-content: flex-end;">
                            <button type="button" onclick="closeStudentNotesModal()"
                                    style="padding: 0.75rem 1.5rem; background: #e5e7eb; color: #374151; border: none; border-radius: 8px; cursor: pointer; font-weight: 600;">
                                Cancelar
                            </button>
                            <button type="submit" onclick="saveStudentNote('${studentId}')"
                                    style="padding: 0.75rem 1.5rem; background: #8b5cf6; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: 600;">
                                💾 Guardar Nota
                            </button>
                        </div>
                    </form>
                </div>

            </div>
        </div>
    `;

    container.insertAdjacentHTML('beforeend', modal);
};

window.saveStudentNote = async function(studentId) {
    const noteText = document.getElementById('newNoteText').value.trim();

    if (!noteText) {
        window.showNotification('⚠️ Por favor escribe una nota', 'warning');
        return;
    }

    try {
        const student = window.StudentManager.students.get(studentId);
        if (!student) {
            window.showNotification('❌ Estudiante no encontrado', 'error');
            return;
        }

        // Get current user info
        const currentUser = window.FirebaseData?.currentUser;
        const userEmail = currentUser?.email || 'Sistema';
        const userName = currentUser?.displayName || userEmail.split('@')[0];

        // Create new note
        const newNote = {
            id: `NOTE-${Date.now()}`,
            text: noteText,
            createdBy: userEmail,
            createdByName: userName,
            createdAt: window.getLocalDateTime ? window.getLocalDateTime() : new Date().toISOString()
        };

        // Get existing notes or create new array
        const notes = student.notes || [];
        notes.push(newNote);

        // Update student with new notes
        await window.StudentManager.updateStudent(studentId, { notes });

        window.showNotification('✅ Nota guardada exitosamente', 'success');

        // Refresh the modal
        closeStudentNotesModal();
        openStudentNotes(studentId);
    } catch (error) {
        console.error('❌ Error saving note:', error);
        window.showNotification('❌ Error al guardar nota', 'error');
    }
};

window.closeStudentNotesModal = function() {
    const modal = document.getElementById('studentNotesModal');
    if (modal) modal.remove();
};

// Close student form modal
window.closeStudentFormModal = function() {
    const modal = document.getElementById('studentFormModal');
    if (modal) modal.remove();
};

// ============================================
// STUDENT PHOTO FUNCTIONS
// ============================================

// Capture photo from camera
window.captureStudentPhoto = function() {
    // Remove existing camera modal if any
    const existingModal = document.getElementById('cameraModal');
    if (existingModal) existingModal.remove();

    const modal = document.createElement('div');
    modal.id = 'cameraModal';
    modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0,0,0,0.8);
        display: flex;
        justify-content: center;
        align-items: center;
        z-index: 10001;
    `;

    modal.innerHTML = `
        <div style="background: white; padding: 1.5rem; border-radius: 12px; max-width: 500px; width: 90%; text-align: center;">
            <h3 style="margin: 0 0 1rem 0; color: #374151;">📷 Tomar Foto del Estudiante</h3>

            <div style="position: relative; margin-bottom: 1rem;">
                <video id="cameraVideo" autoplay playsinline style="width: 100%; max-width: 400px; border-radius: 8px; background: #000;"></video>
                <canvas id="cameraCanvas" style="display: none;"></canvas>
            </div>

            <div id="cameraError" style="display: none; color: #ef4444; padding: 1rem; background: #fef2f2; border-radius: 8px; margin-bottom: 1rem;">
                ❌ No se pudo acceder a la cámara. Verifica los permisos del navegador.
            </div>

            <div style="display: flex; gap: 1rem; justify-content: center; flex-wrap: wrap;">
                <button type="button" onclick="takePhoto()" id="takePhotoBtn" style="padding: 0.75rem 1.5rem; background: #10b981; color: white; border: none; border-radius: 8px; cursor: pointer; font-size: 1rem; font-weight: 600;">
                    📸 Capturar
                </button>
                <button type="button" onclick="closeCameraModal()" style="padding: 0.75rem 1.5rem; background: #6b7280; color: white; border: none; border-radius: 8px; cursor: pointer; font-size: 1rem;">
                    Cancelar
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // Start camera
    startCamera();
};

// Start camera stream
async function startCamera() {
    const video = document.getElementById('cameraVideo');
    const errorDiv = document.getElementById('cameraError');
    const takeBtn = document.getElementById('takePhotoBtn');

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: 'user',
                width: { ideal: 640 },
                height: { ideal: 480 }
            }
        });
        video.srcObject = stream;
        window.cameraStream = stream;
    } catch (error) {
        console.error('Camera error:', error);
        errorDiv.style.display = 'block';
        takeBtn.disabled = true;
        takeBtn.style.opacity = '0.5';
    }
}

// Take photo from video
window.takePhoto = function() {
    const video = document.getElementById('cameraVideo');
    const canvas = document.getElementById('cameraCanvas');

    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;

    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Convert to base64 with reduced quality for storage
    const photoData = canvas.toDataURL('image/jpeg', 0.7);

    // Update preview and hidden input
    updatePhotoPreview(photoData);

    // Close camera modal
    closeCameraModal();

    window.showNotification('✅ Foto capturada exitosamente', 'success');
};

// Close camera modal and stop stream
window.closeCameraModal = function() {
    if (window.cameraStream) {
        window.cameraStream.getTracks().forEach(track => track.stop());
        window.cameraStream = null;
    }
    const modal = document.getElementById('cameraModal');
    if (modal) modal.remove();
};

// Upload photo from file
window.uploadStudentPhoto = function() {
    const fileInput = document.getElementById('stuPhotoFile');
    if (fileInput) {
        fileInput.click();
    }
};

// Handle file selection
window.handlePhotoFileSelect = function(event) {
    const file = event.target.files[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
        window.showNotification('❌ Por favor selecciona una imagen válida', 'error');
        return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
        window.showNotification('❌ La imagen es muy grande. Máximo 5MB', 'error');
        return;
    }

    const reader = new FileReader();
    reader.onload = function(e) {
        // Resize image before storing
        resizeImage(e.target.result, 400, 400, function(resizedData) {
            updatePhotoPreview(resizedData);
            window.showNotification('✅ Foto cargada exitosamente', 'success');
        });
    };
    reader.readAsDataURL(file);

    // Clear the input so the same file can be selected again
    event.target.value = '';
};

// Resize image to reduce storage size
function resizeImage(dataUrl, maxWidth, maxHeight, callback) {
    const img = new Image();
    img.onload = function() {
        let width = img.width;
        let height = img.height;

        // Calculate new dimensions
        if (width > height) {
            if (width > maxWidth) {
                height = Math.round((height * maxWidth) / width);
                width = maxWidth;
            }
        } else {
            if (height > maxHeight) {
                width = Math.round((width * maxHeight) / height);
                height = maxHeight;
            }
        }

        // Create canvas and resize
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        // Return resized image as base64
        callback(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.src = dataUrl;
}

// Update photo preview in form
function updatePhotoPreview(photoData) {
    const preview = document.getElementById('studentPhotoPreview');
    const hiddenInput = document.getElementById('stuPhotoUrl');

    if (preview) {
        preview.innerHTML = `<img src="${photoData}" style="width: 100%; height: 100%; object-fit: cover;">`;
    }
    if (hiddenInput) {
        hiddenInput.value = photoData;
    }

    // Show remove button if not already visible
    const photoSection = preview?.closest('.form-group');
    if (photoSection && !photoSection.querySelector('.remove-photo-btn')) {
        const buttonsDiv = photoSection.querySelector('div[style*="display: flex"]');
        if (buttonsDiv) {
            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'remove-photo-btn';
            removeBtn.onclick = removeStudentPhoto;
            removeBtn.style.cssText = 'padding: 0.5rem 1rem; background: #ef4444; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 0.85rem;';
            removeBtn.innerHTML = '🗑️ Quitar';
            buttonsDiv.appendChild(removeBtn);
        }
    }
}

// Remove student photo
window.removeStudentPhoto = function() {
    const preview = document.getElementById('studentPhotoPreview');
    const hiddenInput = document.getElementById('stuPhotoUrl');

    if (preview) {
        preview.innerHTML = `<span style="font-size: 3rem; color: #9ca3af;">👤</span>`;
    }
    if (hiddenInput) {
        hiddenInput.value = '';
    }

    // Remove the remove button
    const removeBtn = document.querySelector('.remove-photo-btn');
    if (removeBtn) removeBtn.remove();

    window.showNotification('🗑️ Foto eliminada', 'info');
};

// View student photo in full size
window.viewStudentPhotoFull = function(photoUrl, studentName) {
    if (!photoUrl) return;

    const existingModal = document.getElementById('photoFullModal');
    if (existingModal) existingModal.remove();

    const modal = document.createElement('div');
    modal.id = 'photoFullModal';
    modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0,0,0,0.9);
        display: flex;
        justify-content: center;
        align-items: center;
        z-index: 10001;
        cursor: pointer;
    `;
    modal.onclick = function() { modal.remove(); };

    modal.innerHTML = `
        <div style="text-align: center; max-width: 90%; max-height: 90%;">
            <img src="${photoUrl}" style="max-width: 100%; max-height: 80vh; border-radius: 12px; box-shadow: 0 10px 50px rgba(0,0,0,0.5);">
            <p style="color: white; margin-top: 1rem; font-size: 1.1rem;">${studentName}</p>
            <p style="color: #9ca3af; font-size: 0.9rem;">Click en cualquier lugar para cerrar</p>
        </div>
    `;

    document.body.appendChild(modal);
};

// Close student payments modal
window.closeStudentPaymentsModal = function() {
    const modal = document.getElementById('studentPaymentsModal');
    if (modal) modal.remove();
};

// Helper function to format datetime
function formatDateTime(dateStr) {
    if (!dateStr) return '-';

    const date = new Date(dateStr);
    const dateOptions = {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    };
    const timeOptions = {
        hour: '2-digit',
        minute: '2-digit'
    };

    return `${date.toLocaleDateString('es-ES', dateOptions)} • ${date.toLocaleTimeString('es-ES', timeOptions)}`;
}
// ============================================
// SECTION 8: FORM SAVE FUNCTION
// ============================================

async function saveStudentForm(studentId) {
    try {
        const tipoPago = document.getElementById('stuTipoPago').value;
        const newGrupo = document.getElementById('stuGrupo').value;
        const newGrupo2 = document.getElementById('stuGrupo2')?.value || '';

        // Get old grupo value if editing
        const existingStudent = studentId ? window.StudentManager.students.get(studentId) : null;
        const oldGrupo = existingStudent?.grupo || '';
        const oldGrupo2 = existingStudent?.grupo2 || '';

        // valor2 (second course) is director-gated like valor: staff edits must
        // carry the stored value through unchanged or the database rules
        // reject the whole update (null stays null, not 0).
        let valor2;
        if (studentId && !window.isStudentMoneyAdmin() && !window.isTrialRecord(existingStudent)) {
            valor2 = existingStudent?.valor2 !== undefined ? existingStudent.valor2 : null;
        } else if (tipoPago === 'POR_HORAS') {
            valor2 = existingStudent?.valor2 !== undefined ? existingStudent.valor2 : null;
        } else {
            valor2 = parseInt(document.getElementById('stuValor2')?.value) || 0;
        }

        const studentData = {
            id: studentId,
            nombre: document.getElementById('stuNombre').value,
            tipoDoc: document.getElementById('stuTipoDoc').value,
            numDoc: document.getElementById('stuNumDoc').value,
            edad: document.getElementById('stuEdad').value,
            telefono: document.getElementById('stuTelefono').value,
            correo: document.getElementById('stuCorreo').value,
            acudiente: document.getElementById('stuAcudiente').value,
            docAcudiente: document.getElementById('stuDocAcudiente').value,
            fechaInicio: document.getElementById('stuFechaInicio').value,
            grupo: newGrupo,
            grupo2: newGrupo2,
            valor2: valor2,
            cursoTipo: document.getElementById('stuCursoTipo')?.value || '',
            cursoTipo2: document.getElementById('stuCursoTipo2')?.value || '',
            idioma: document.getElementById('stuIdioma')?.value || 'Inglés', // 🌎 curso: Inglés · Español · Francés (26 Nov 2026)
            modalidad: document.getElementById('stuModalidad').value,
            modalidadDetalle: document.getElementById('stuModalidadDetalle').value,
            tipoPago: tipoPago,
            valor: tipoPago === 'POR_HORAS' ? 0 : (parseInt(document.getElementById('stuValor').value) || 0),
            valorHora: tipoPago === 'POR_HORAS' ? (parseFloat(document.getElementById('stuValorHora').value) || 0) : 0,
            diaPago: parseInt(document.getElementById('stuDiaPago').value) || 1,
            photoUrl: document.getElementById('stuPhotoUrl')?.value || ''
        };
        // 🏫 null clears it (optional field); skipped if the picker script didn't load
        if (window.ColegioPicker) studentData.colegio = window.ColegioPicker.read('stu');

        // Money fields are frozen for staff on a registered student (database rules compare
        // with ===): carry the stored values through untouched, whatever their type, so an
        // edit of the phone or the group is never rejected because of them (2 Dic 2026).
        const moneyLocked = !!studentId && !window.isStudentMoneyAdmin() && !window.isTrialRecord(existingStudent);
        if (moneyLocked) {
            for (const k of ['valor', 'valorHora', 'diaPago', 'tipoPago']) {
                if (existingStudent[k] === undefined) delete studentData[k];
                else studentData[k] = existingStudent[k];
            }
        }

        // ✋ Check the form before writing anything; the list is shown inside the form.
        const problems = window.studentFormProblems(studentData, existingStudent, moneyLocked);
        window.showStudentFormProblems(problems);
        if (problems.length > 0) {
            const stop = new Error('student-form-validation');
            stop.isValidation = true;
            throw stop;
        }
        const wasTrial = !!existingStudent && existingStudent.modalidad === 'Prueba';

        let savedStudent;
        if (studentId) {
            await window.StudentManager.updateStudent(studentId, studentData);
            savedStudent = { ...existingStudent, ...studentData };
            // 🔄 mirror name/group/age/guardian/email on the TutorBox profile
            window.syncStudentToTutorBox(studentId, savedStudent);
        } else {
            // The matrícula is never registered here: the next step (Registrar el pago) does
            // it with the right payment method (window.showEnrollNextStep).
            savedStudent = await window.StudentManager.saveStudent(studentData);
        }

        // Update Grupos 2.0 studentIds if group changed. A student can be in
        // two groups (second course): never remove them from a group that the
        // OTHER course field still points to.
        if (window.GroupsManager2 && (oldGrupo !== newGrupo)) {
            try {
                // Remove student from old group
                if (oldGrupo && oldGrupo !== newGrupo2) {
                    const oldGroupId = parseInt(oldGrupo);
                    const oldGroup = window.GroupsManager2.groups.get(oldGroupId);
                    if (oldGroup) {
                        const studentIds = oldGroup.studentIds || [];
                        const newStudentIds = studentIds.filter(id => id !== savedStudent.id);
                        await window.GroupsManager2.saveGroup({
                            ...oldGroup,
                            studentIds: newStudentIds
                        });
                        console.log(`📚 Removed student from group ${oldGrupo}`);
                    }
                }

                // Add student to new group
                if (newGrupo) {
                    const newGroupId = parseInt(newGrupo);
                    const newGroup = window.GroupsManager2.groups.get(newGroupId);
                    if (newGroup) {
                        const studentIds = newGroup.studentIds || [];
                        if (!studentIds.includes(savedStudent.id)) {
                            studentIds.push(savedStudent.id);
                            await window.GroupsManager2.saveGroup({
                                ...newGroup,
                                studentIds: studentIds
                            });
                            console.log(`📚 Added student to group ${newGrupo}`);
                        }
                    }
                }
            } catch (groupError) {
                console.error('⚠️ Error updating group studentIds:', groupError);
                // Don't fail the whole save, just log the error
            }
        }

        // Same sync for the second-course group
        if (window.GroupsManager2 && (oldGrupo2 !== newGrupo2)) {
            try {
                if (oldGrupo2 && oldGrupo2 !== newGrupo) {
                    const oldGroup2 = window.GroupsManager2.groups.get(parseInt(oldGrupo2));
                    if (oldGroup2) {
                        await window.GroupsManager2.saveGroup({
                            ...oldGroup2,
                            studentIds: (oldGroup2.studentIds || []).filter(id => id !== savedStudent.id)
                        });
                        console.log(`📚 Removed student from second-course group ${oldGrupo2}`);
                    }
                }
                if (newGrupo2) {
                    const newGroup2 = window.GroupsManager2.groups.get(parseInt(newGrupo2));
                    if (newGroup2) {
                        const ids = newGroup2.studentIds || [];
                        if (!ids.includes(savedStudent.id)) {
                            ids.push(savedStudent.id);
                            await window.GroupsManager2.saveGroup({ ...newGroup2, studentIds: ids });
                            console.log(`📚 Added student to second-course group ${newGrupo2}`);
                        }
                    }
                }
            } catch (groupError) {
                console.error('⚠️ Error updating second-course group studentIds:', groupError);
            }
        }

        // 🔗 Mirror every touched group's member list to TutorBox (root-cause
        // fix 15 Sep 2026: the portal import copied members only once).
        for (const gid of new Set([oldGrupo, newGrupo, oldGrupo2, newGrupo2].filter(Boolean))) {
            window.syncGroupMembersToTutorBox(gid);
        }

        window.showNotification('✅ Estudiante guardado', 'success');
        closeStudentFormModal();
        loadStudentsTab();
        // New enrolment (a new student, or a 🧪 Prueba record that now has a real modalidad):
        // the caller offers the next step, Registrar el pago.
        const enrolled = savedStudent.modalidad !== 'Prueba' && (!studentId || wasTrial);
        return { student: savedStudent, isNew: !studentId, enrolled };
    } catch (error) {
        if (error && error.isValidation) {
            window.showNotification('✋ Faltan datos: revisa la lista en rojo al final del formulario', 'warning');
        } else {
            console.error('❌ Error saving student:', error);
            const denied = /PERMISSION_DENIED|permission_denied/i.test(String((error && (error.code || error.message)) || ''));
            window.showNotification(denied
                ? '🚫 No se guardó: tu usuario no puede cambiar valor, tipo de pago, día de pago ni estado de un estudiante ya matriculado. Pídeselo al Director.'
                : '❌ No se pudo guardar. Revisa la conexión a internet y vuelve a intentar.', 'error');
        }
        // re-throw so the form's button comes back from "⏳ Guardando..." (it stayed stuck before)
        throw error;
    }
}

// ── Revisión del formulario de matrícula (2 Dic 2026) ────────────────────────────────────
// Devuelve la lista de problemas en palabras sencillas; vacía = se puede guardar. `d` son
// los datos leídos del formulario, `existing` la ficha guardada (null si es nueva).
window.studentFormProblems = function(d, existing, moneyLocked) {
    const p = [];
    const digits = (v) => String(v == null ? '' : v).replace(/\D/g, '');
    const norm = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const isNew = !existing;
    const enrolling = isNew || (existing && existing.modalidad === 'Prueba' && d.modalidad !== 'Prueba');
    const admin = window.isStudentMoneyAdmin();

    // name and phone are only re-checked on an existing ficha when they were changed, so an
    // old record with a short phone can still be edited (group, notes…) without being blocked
    const nameTouched = enrolling || norm(existing.nombre) !== norm(d.nombre);
    const phoneTouched = enrolling || String(existing.telefono || '') !== String(d.telefono || '');
    if (nameTouched && norm(d.nombre).split(' ').filter(Boolean).length < 2) p.push('<b>Nombre:</b> escribe nombre y apellido.');
    const doc = digits(d.numDoc);
    if (enrolling && doc.length < 5) p.push('<b>Número de documento:</b> escribe el número completo.');
    const phones = String(d.telefono || '').split(/[\/,;]/).map(digits).filter(Boolean);
    if (phoneTouched && !phones.some(x => x.length >= 10)) p.push('<b>Teléfono:</b> debe tener 10 números (celular). Si es de otro país, escríbelo con el indicativo.');

    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.fechaInicio || ''))) p.push('<b>Fecha de inicio:</b> elige el día de la primera clase.');
    if (enrolling) {
        const edad = parseInt(d.edad, 10);
        if (!(edad >= 3 && edad <= 100)) p.push('<b>Edad:</b> escríbela (sirve para saber si necesita acudiente).');
        else if (edad < 18 && norm(d.acudiente).length < 3) p.push('<b>Acudiente:</b> es menor de edad; escribe el nombre del acudiente.');
        if (!d.modalidad) p.push('<b>Modalidad:</b> elige una (Presencial, Online…).');
    }
    if (d.modalidad === 'Prueba' && !moneyLocked && (Number(d.valor) > 0 || d.cursoTipo)) {
        p.push('Pusiste <b>valor de mensualidad</b> pero la modalidad sigue en <b>🧪 Prueba</b>. Para matricularlo cambia la modalidad a Presencial u Online (si sigue en prueba, borra el valor y el tipo de curso).');
    }
    if (!moneyLocked && !admin && (d.modalidad === 'Presencial' || d.modalidad === 'Online')) {
        if (d.tipoPago === 'POR_HORAS') {
            if (!(Number(d.valorHora) > 0)) p.push('<b>Valor por hora:</b> falta.');
        } else if (!(Number(d.valor) > 0)) {
            p.push('<b>Valor de la mensualidad:</b> falta. Elige el tipo de curso o escribe el valor acordado.');
        }
    }
    if (!moneyLocked && !(Number(d.diaPago) >= 1 && Number(d.diaPago) <= 31)) p.push('<b>Día de pago:</b> debe ser un número del 1 al 31.');

    // ¿Ya existe? Mismo documento o mismo nombre en otra ficha (11 duplicados en marzo de 2026).
    const docChanged = isNew || digits(existing.numDoc) !== doc;
    const nameChanged = isNew || norm(existing.nombre) !== norm(d.nombre);
    if ((docChanged || nameChanged) && window.StudentManager?.students && !document.getElementById('stuDupOk')?.checked) {
        const twins = Array.from(window.StudentManager.students.values()).filter(o => o && o.id !== (existing && existing.id) && (
            (docChanged && doc.length >= 5 && digits(o.numDoc) === doc) ||
            (nameChanged && norm(o.nombre) && norm(o.nombre) === norm(d.nombre))));
        if (twins.length > 0) {
            const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
            const list = twins.slice(0, 3).map(o =>
                `<b>${esc(o.nombre)}</b> (${o.status === 'inactive' ? 'inactivo' : 'activo'}${o.grupo ? ', grupo ' + esc(o.grupo) : ''}, doc. ${esc(o.numDoc || '—')})`).join('; ');
            p.push(`<b>Puede que ya exista:</b> ${list}. Si es la misma persona NO crees otra ficha: cierra y abre la que ya existe.
                <label style="display: block; margin-top: 0.35rem; font-weight: 600; cursor: pointer;">
                    <input type="checkbox" id="stuDupOk"> Es OTRA persona (por ejemplo un hermano con el documento del acudiente): guardar de todos modos
                </label>`);
        }
    }
    return p;
};

// Pinta (o esconde) la lista de problemas dentro del formulario y la deja a la vista.
window.showStudentFormProblems = function(problems) {
    const box = document.getElementById('stuFormProblems');
    if (!box) return;
    if (!problems || problems.length === 0) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.innerHTML = `<b>✋ Antes de guardar, corrige esto:</b>
        <ul style="margin: 0.35rem 0 0 1.1rem; padding: 0;">${problems.map(x => `<li style="margin-bottom: 0.25rem;">${x}</li>`).join('')}</ul>`;
    box.style.display = 'block';
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
};

// Paso siguiente después de matricular: registrar el pago. `opts.pay(id)` abre el formulario
// de pago del módulo que llamó; sin él se usa window.openPaymentAnywhere.
window.showEnrollNextStep = function(student, opts = {}) {
    if (!student || !student.id) return;
    document.getElementById('enrollNextStep')?.remove();
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const overlay = document.createElement('div');
    overlay.id = 'enrollNextStep';
    overlay.style.cssText = 'position: fixed; inset: 0; background: rgba(17,24,39,0.6); display: flex; align-items: center; justify-content: center; z-index: 10040;';
    overlay.innerHTML = `
        <div role="dialog" aria-modal="true" style="background: white; border-radius: 10px; padding: 1.5rem; max-width: 480px; width: 92%; box-shadow: 0 20px 50px rgba(0,0,0,0.35);">
            <h3 style="margin: 0 0 0.5rem 0;">✅ ${esc(student.nombre)} quedó en el sistema</h3>
            <p style="margin: 0 0 1rem 0; color: #374151; line-height: 1.5;"><b>Paso siguiente:</b> registrar lo que pagó (matrícula y primer mes, o el semestre).
                Si todavía no ha pagado, déjalo para después: lo encuentras por su nombre en Estudiantes unificado o en Pagos.</p>
            <div style="display: flex; gap: 0.75rem; justify-content: flex-end; flex-wrap: wrap;">
                <button type="button" id="enrollNextLater" class="btn btn-secondary">Después</button>
                <button type="button" id="enrollNextPay" class="btn btn-primary" style="background: #16a34a; border-color: #16a34a;">💵 Registrar el pago ahora</button>
            </div>
        </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('#enrollNextLater').onclick = () => overlay.remove();
    overlay.querySelector('#enrollNextPay').onclick = async () => {
        overlay.remove();
        try {
            if (typeof opts.pay === 'function') await opts.pay(student.id);
            else await window.openPaymentAnywhere(student.id);
        } catch (e) {
            console.error('Paso siguiente (pago):', e);
            window.showNotification('❌ No se pudo abrir el formulario de pago. Ábrelo desde Pagos.', 'error');
        }
    };
};

// Abre el formulario de pago validado (el mismo de Pagos) desde cualquier módulo: carga
// primero precios, libros, pagos y excepciones — sin ellos el pago no se puede validar.
window.openPaymentAnywhere = async function(studentId) {
    await window.StudentManager.init();
    await window.PaymentManager.init();
    if (window.InvoiceStorage) await window.InvoiceStorage.init();
    if (window.PricingManager && !window.PricingManager.loaded) await window.PricingManager.init();
    if (window.BookManager && !window.BookManager.loaded) await window.BookManager.init();
    if (window.PaymentExceptionsManager && !window.PaymentExceptionsManager.loaded) await window.PaymentExceptionsManager.load();
    if (!window.PricingManager?.loaded) {
        window.showNotification('⏳ Los precios no cargaron; abre el pago desde el módulo Pagos.', 'warning');
        return;
    }
    window.showPaymentModal(studentId);
    const modal = document.getElementById('paymentModal');
    if (modal) modal.style.zIndex = 10001; // above the module view (z-index 10000)
};

// ============================================
// SECTION 9: PAYMENT VIEW FUNCTION
// ============================================

window.viewStudentPayments = async function(studentId) {
    const student = window.StudentManager.students.get(studentId);
    if (!student) {
        window.showNotification('❌ Estudiante no encontrado', 'error');
        return;
    }

    console.log('🔍 Loading payments for student:', {
        studentId,
        studentName: student.nombre,
        hasPaymentManager: !!window.PaymentManager,
        paymentsInManager: window.PaymentManager?.payments?.size || 0
    });

    // Get all payments for this student - load directly from Firebase
    let payments = [];

    try {
        // Try PaymentManager first (if available and initialized)
        if (window.PaymentManager && window.PaymentManager.payments && window.PaymentManager.payments.size > 0) {
            payments = Array.from(window.PaymentManager.payments.values())
                .filter(p => p.studentId === studentId)
                .sort((a, b) => new Date(b.date) - new Date(a.date));
            console.log('✅ Loaded payments from PaymentManager:', payments.length);
        } else {
            // Load directly from Firebase if PaymentManager not available
            console.log('⚠️ PaymentManager not available, loading from Firebase...');
            const db = window.firebaseModules.database;
            const paymentsRef = db.ref(window.FirebaseData.database, 'payments');
            const snapshot = await db.get(paymentsRef);

            if (snapshot.exists()) {
                const allPayments = snapshot.val();
                payments = Object.entries(allPayments)
                    .map(([id, payment]) => ({ id, ...payment }))
                    .filter(p => p.studentId === studentId)
                    .sort((a, b) => new Date(b.date) - new Date(a.date));
                console.log('✅ Loaded payments from Firebase:', payments.length);
            } else {
                console.log('⚠️ No payments found in Firebase');
            }
        }
    } catch (error) {
        console.error('❌ Error loading payments:', error);
        window.showNotification('❌ Error al cargar pagos', 'error');
        return;
    }

    const container = document.getElementById('studentsContainer');
    const existingModal = document.getElementById('studentPaymentsModal');
    if (existingModal) existingModal.remove();

    // Calculate totals
    const totalPaid = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
    const paymentsByYear = {};
    payments.forEach(p => {
        const year = p.year || new Date(p.date).getFullYear();
        if (!paymentsByYear[year]) paymentsByYear[year] = [];
        paymentsByYear[year].push(p);
    });

    const modal = `
        <div id="studentPaymentsModal" style="position: fixed; top: 0; left: 0; right: 0; bottom: 0;
             background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;">
            <div style="background: white; border-radius: 12px; max-width: 800px; width: 90%; max-height: 85vh; display: flex; flex-direction: column;">

                <!-- Header -->
                <div style="padding: 1.5rem; border-bottom: 2px solid #e5e7eb; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: white; border-radius: 12px 12px 0 0;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <div style="display: flex; align-items: center; gap: 1rem;">
                            <!-- Student Photo -->
                            <div style="width: 60px; height: 60px; border-radius: 50%; background: rgba(255,255,255,0.2); display: flex; align-items: center; justify-content: center; overflow: hidden; border: 2px solid rgba(255,255,255,0.5); flex-shrink: 0;">
                                ${student.photoUrl ?
                                    `<img src="${student.photoUrl}" style="width: 100%; height: 100%; object-fit: cover;" onclick="viewStudentPhotoFull('${student.photoUrl}', '${student.nombre}')" title="Click para ver foto completa">` :
                                    `<span style="font-size: 1.8rem;">👤</span>`
                                }
                            </div>
                            <div>
                                <h3 style="margin: 0 0 0.5rem 0; font-size: 1.25rem;">💰 Pagos de ${student.nombre}</h3>
                                <div style="font-size: 0.9rem; opacity: 0.9;">
                                    Mensualidad: $${window.getStudentMonthlyTotal(student).toLocaleString('es-CO')}${student.valor2 ? ` (curso 1: $${(student.valor || 0).toLocaleString('es-CO')} + curso 2: $${Number(student.valor2).toLocaleString('es-CO')})` : ''} •
                                    Total pagado: $${totalPaid.toLocaleString('es-CO')}
                                </div>
                            </div>
                        </div>
                        <button onclick="closeStudentPaymentsModal()" style="background: rgba(255,255,255,0.2); border: none; color: white; width: 32px; height: 32px; border-radius: 50%; cursor: pointer; font-size: 1.2rem;">
                            ✖
                        </button>
                    </div>
                </div>

                <!-- Payments List -->
                <div style="flex: 1; overflow-y: auto; padding: 1.5rem; background: #f9fafb;">
                    ${payments.length === 0 ? `
                        <div style="text-align: center; padding: 3rem; color: #9ca3af;">
                            <div style="font-size: 3rem; margin-bottom: 1rem;">💰</div>
                            <p style="margin: 0; font-size: 1.1rem;">No hay pagos registrados</p>
                            <p style="margin: 0.5rem 0 0 0; font-size: 0.9rem;">Los pagos aparecerán aquí cuando se registren</p>
                        </div>
                    ` : Object.keys(paymentsByYear).sort((a, b) => b - a).map(year => `
                        <div style="margin-bottom: 2rem;">
                            <h4 style="color: #374151; margin: 0 0 1rem 0; padding-bottom: 0.5rem; border-bottom: 2px solid #e5e7eb; font-size: 1.1rem;">
                                📅 ${year}
                            </h4>
                            ${paymentsByYear[year].map(payment => {
                                const date = new Date(payment.date);
                                const dateStr = date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
                                const timeStr = date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
                                const monthLabel = payment.month === 'matrícula' ? '🎓 Matrícula' : `📆 ${payment.month.charAt(0).toUpperCase() + payment.month.slice(1)}`;

                                let methodColor = '#3b82f6';
                                if (payment.method === 'Efectivo') methodColor = '#10b981';
                                else if (payment.method === 'Transferencia') methodColor = '#6366f1';
                                else if (payment.bank === 'Nequi') methodColor = '#ec4899';
                                else if (payment.bank === 'Bancolombia') methodColor = '#f59e0b';

                                return `
                                <div style="background: white; padding: 1rem; margin-bottom: 0.75rem; border-radius: 8px; border-left: 4px solid ${methodColor}; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                                    <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 0.5rem;">
                                        <div style="display: flex; flex-direction: column; gap: 0.25rem;">
                                            <div style="font-weight: 600; color: #111827; font-size: 1.1rem;">
                                                $${(payment.amount || 0).toLocaleString('es-CO')}
                                            </div>
                                            <div style="font-size: 0.9rem; color: #6b7280;">
                                                ${monthLabel}
                                            </div>
                                        </div>
                                        <div style="text-align: right;">
                                            <div style="background: ${methodColor}; color: white; padding: 0.25rem 0.75rem; border-radius: 6px; font-size: 0.75rem; font-weight: 600; margin-bottom: 0.25rem;">
                                                ${payment.method}${payment.bank ? ' - ' + payment.bank : ''}
                                            </div>
                                            <div style="font-size: 0.75rem; color: #6b7280;">
                                                ${dateStr} • ${timeStr}
                                            </div>
                                        </div>
                                    </div>
                                    ${payment.notes ? `
                                        <div style="margin-top: 0.5rem; padding-top: 0.5rem; border-top: 1px solid #e5e7eb; font-size: 0.85rem; color: #6b7280;">
                                            💬 ${payment.notes}
                                        </div>
                                    ` : ''}
                                </div>
                                `;
                            }).join('')}
                            <div style="text-align: right; font-weight: 600; color: #059669; margin-top: 0.5rem; padding: 0.5rem; background: #d1fae5; border-radius: 6px;">
                                Subtotal ${year}: $${paymentsByYear[year].reduce((sum, p) => sum + (p.amount || 0), 0).toLocaleString('es-CO')}
                            </div>
                        </div>
                    `).join('')}
                </div>

                <!-- Footer with Summary -->
                <div style="padding: 1.5rem; border-top: 2px solid #e5e7eb; background: white; border-radius: 0 0 12px 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <div>
                            <div style="font-size: 0.9rem; color: #6b7280; margin-bottom: 0.25rem;">Total de pagos</div>
                            <div style="font-size: 1.5rem; font-weight: 700; color: #059669;">
                                $${totalPaid.toLocaleString('es-CO')}
                            </div>
                        </div>
                        <div style="text-align: right;">
                            <div style="font-size: 0.9rem; color: #6b7280; margin-bottom: 0.25rem;">Cantidad de pagos</div>
                            <div style="font-size: 1.5rem; font-weight: 700; color: #374151;">
                                ${payments.length}
                            </div>
                        </div>
                        <button onclick="closeStudentPaymentsModal()" style="padding: 0.75rem 1.5rem; background: #10b981; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: 600;">
                            Cerrar
                        </button>
                    </div>
                </div>

            </div>
        </div>
    `;

    container.insertAdjacentHTML('beforeend', modal);
};

window.closeStudentPaymentsModal = function() {
    const modal = document.getElementById('studentPaymentsModal');
    if (modal) modal.remove();
};

// ============================================
// SECTION 10: DATE FILTER FUNCTIONS
// ============================================

window.applyQuickDateFilter = function(filterType) {
    // Get today's date in Colombia timezone (YYYY-MM-DD)
    const todayStr = window.getTodayInColombia ? window.getTodayInColombia() : new Date().toISOString().split('T')[0];
    const [year, month, day] = todayStr.split('-').map(Number);

    // Create date object without timezone issues
    const today = new Date(year, month - 1, day);

    let startDate, endDate;

    // Helper function to format date as YYYY-MM-DD
    const formatDate = (date) => {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    };

    switch(filterType) {
        case 'today':
            startDate = endDate = todayStr;
            break;
        case 'week':
            const weekStart = new Date(year, month - 1, day);
            weekStart.setDate(day - today.getDay());
            startDate = formatDate(weekStart);
            endDate = todayStr;
            break;
        case 'month':
            const monthStart = new Date(year, month - 1, 1);
            startDate = formatDate(monthStart);
            endDate = todayStr;
            break;
        case 'last30':
            const last30 = new Date(year, month - 1, day - 30);
            startDate = formatDate(last30);
            endDate = todayStr;
            break;
        case 'year':
            const yearStart = new Date(year, 0, 1);
            startDate = formatDate(yearStart);
            endDate = todayStr;
            break;
    }

    console.log(`📅 Quick filter "${filterType}":`, {
        todayInColombia: todayStr,
        startDate,
        endDate
    });

    document.getElementById('studentStartDate').value = startDate;
    document.getElementById('studentEndDate').value = endDate;

    applyCustomDateFilter();
};

window.clearDateFilters = function() {
    document.getElementById('studentStartDate').value = '';
    document.getElementById('studentEndDate').value = '';
    refreshStudentTable();
};

window.applyCustomDateFilter = function() {
    refreshStudentTable();
};

// ── Selector de selección múltiple para los filtros (1 oct 2026, fundador:
// "permíteme seleccionar varios, por ejemplo Presencial y Online"). Guarda el
// resultado en un <input hidden id=…> con 'all' o 'A,B' para que todo el código
// que ya lee `.value` del filtro siga funcionando sin cambios.
function mselHTML(id, title, allLabel, options) {
    let stored = 'all';
    try { stored = localStorage.getItem(id) || 'all'; } catch (_) {}
    const sel = stored === 'all' ? [] : stored.split(',');
    return `
        <div class="msel" id="${id}-wrap" data-title="${title}" data-all="${allLabel}" style="position: relative;">
            <input type="hidden" id="${id}" value="${stored}">
            <button type="button" onclick="mselToggle('${id}')" id="${id}-btn"
                    style="padding: 0.5rem 0.75rem; border: 1px solid #e5e7eb; border-radius: 4px; background: white; cursor: pointer; white-space: nowrap; max-width: 260px; overflow: hidden; text-overflow: ellipsis;"></button>
            <div id="${id}-panel" style="display: none; position: absolute; z-index: 1200; top: 100%; left: 0; margin-top: 4px; background: white;
                 border: 1px solid #d1d5db; border-radius: 8px; box-shadow: 0 8px 20px rgba(0,0,0,0.15); padding: 0.4rem; min-width: 240px;">
                ${options.map(([v, l]) => `
                    <label style="display: flex; gap: 0.5rem; align-items: center; padding: 0.35rem 0.5rem; cursor: pointer; border-radius: 4px;"
                           onmouseover="this.style.background='#f3f4f6'" onmouseout="this.style.background='white'">
                        <input type="checkbox" value="${v}" ${sel.includes(v) ? 'checked' : ''} onchange="mselChange('${id}')"> ${l}
                    </label>`).join('')}
                <div style="display: flex; justify-content: space-between; border-top: 1px solid #f3f4f6; margin-top: 0.3rem; padding-top: 0.3rem;">
                    <button type="button" onclick="mselSet('${id}', 'all')" style="background: none; border: none; color: #2563eb; cursor: pointer; font-size: 0.85rem;">Todos</button>
                    <button type="button" onclick="mselToggle('${id}')" style="background: none; border: none; color: #374151; cursor: pointer; font-size: 0.85rem;">Cerrar</button>
                </div>
            </div>
        </div>`;
}

/** Repinta casillas + texto del botón desde el valor guardado. */
window.mselSync = function(id) {
    const wrap = document.getElementById(`${id}-wrap`);
    const hidden = document.getElementById(id);
    if (!wrap || !hidden) return;
    const sel = hidden.value === 'all' ? [] : hidden.value.split(',');
    const boxes = [...wrap.querySelectorAll('input[type=checkbox]')];
    boxes.forEach(b => { b.checked = sel.includes(b.value); });
    const names = boxes.filter(b => b.checked).map(b => b.parentElement.textContent.trim());
    const btn = document.getElementById(`${id}-btn`);
    btn.textContent = names.length === 0 ? `${wrap.dataset.all} ▾`
        : names.length <= 2 ? `${names.join(' + ')} ▾` : `${wrap.dataset.title}: ${names.length} ▾`;
    btn.title = names.length ? names.join(', ') : wrap.dataset.all;
    btn.style.background = names.length ? '#eef2ff' : 'white';
    btn.style.borderColor = names.length ? '#a5b4fc' : '#e5e7eb';
};

window.mselSet = function(id, value) {
    const hidden = document.getElementById(id);
    if (!hidden) return;
    hidden.value = value || 'all';
    try { localStorage.setItem(id, hidden.value); } catch (_) {}
    window.mselSync(id);
    refreshStudentTable();
};

window.mselChange = function(id) {
    const vals = [...document.querySelectorAll(`#${id}-wrap input[type=checkbox]:checked`)].map(b => b.value);
    window.mselSet(id, vals.length ? vals.join(',') : 'all');
};

window.mselToggle = function(id) {
    const panel = document.getElementById(`${id}-panel`);
    if (!panel) return;
    const open = panel.style.display === 'none';
    document.querySelectorAll('.msel > div[id$="-panel"]').forEach(p => { p.style.display = 'none'; });
    panel.style.display = open ? 'block' : 'none';
};

// Clic fuera de un selector → se cierra
document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('.msel')) return;
    document.querySelectorAll('.msel > div[id$="-panel"]').forEach(p => { p.style.display = 'none'; });
});

/** ✖ Limpiar filtros: estado, modalidad, pago, búsqueda y fechas. */
window.clearStudentFilters = function() {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    set('studentStatusFilter', 'all'); set('studentModalidadFilter', 'all');
    set('studentTipoPagoFilter', 'all'); set('studentPagoMesFilter', 'all'); set('studentUltimoPagoFilter', 'all');
    set('studentSearch', ''); set('studentStartDate', ''); set('studentEndDate', '');
    for (const k of ['studentStatusFilter', 'studentModalidadFilter', 'studentTipoPagoFilter', 'studentPagoMesFilter', 'studentUltimoPagoFilter']) {
        try { localStorage.setItem(k, 'all'); } catch (_) {}
    }
    for (const id of ['studentModalidadFilter', 'studentTipoPagoFilter', 'studentPagoMesFilter']) window.mselSync(id);
    refreshStudentTable();
};

function refreshStudentTable() {
    const statusFilter = document.getElementById('studentStatusFilter').value;
    const modalidadFilter = document.getElementById('studentModalidadFilter').value;
    const searchValue = document.getElementById('studentSearch').value;
    const startDate = document.getElementById('studentStartDate').value;
    const endDate = document.getElementById('studentEndDate').value;

    const filtered = window.StudentManager.getStudents({
        status: statusFilter,
        modalidad: modalidadFilter,
        search: searchValue,
        startDate: startDate,
        endDate: endDate,
        tipoPago: document.getElementById('studentTipoPagoFilter')?.value || 'all',
        pagoMes: document.getElementById('studentPagoMesFilter')?.value || 'all',
        ultimoPago: document.getElementById('studentUltimoPagoFilter')?.value || 'all'
    });

    document.getElementById('studentTableContainer').innerHTML = renderStudentTable(filtered);
    if (typeof window.paintLiveClassChips === 'function') window.paintLiveClassChips();
    if (typeof window.paintLastPayments === 'function') window.paintLastPayments();
    if (typeof window.paintPagoOK === 'function') window.paintPagoOK();

    // Update counter
    const counterText = startDate || endDate
        ? `Mostrando ${filtered.length} estudiantes ${startDate && endDate ? `registrados del ${startDate} al ${endDate}` : startDate ? `registrados desde ${startDate}` : `registrados hasta ${endDate}`}`
        : `Mostrando ${filtered.length} estudiantes`;

    document.getElementById('studentResultsCounter').textContent = counterText;
}

// ============================================
// SECTION: ÚLTIMO PAGO + DP2 (día de pago ajustado)
// ============================================
// DP1 = student.diaPago (ficha; frozen for staff by the rules).
// DP2 = student.diaPago2 — manual, editable inline in the table by any staff
// (after the 10 Aug 2026 earthquake payment days moved 2-3 weeks).
// Último Pago = the most recent non-cancelled payment TRANSACTION of the
// student (multi-month payments share a masterPaymentId → summed as one).

let _lastPayFetchedAt = 0;
window._lastPayByStudent = window._lastPayByStudent || {};

/** Build { studentId → {amount, date, months, method, bank, pending} } from all payments. */
function buildLastPaymentIndex(records) {
    const tx = {};
    for (const p of records) {
        if (!p || !p.studentId || p.status === 'cancelled') continue;
        const key = p.masterPaymentId || p.id;
        const t = tx[key] || (tx[key] = { studentId: p.studentId, amount: 0, date: null, months: [], method: p.method, bank: p.bank, pending: false });
        t.amount += Number(p.amount) || 0;
        const d = p.date ? new Date(p.date) : null;
        if (d && !isNaN(d) && (!t.date || d > t.date)) t.date = d;
        if (p.month) t.months.push(`${p.month}${p.year ? ' ' + p.year : ''}`);
        if (p.cesantiasStatus === 'pending') t.pending = true;
    }
    const byStudent = {};
    for (const t of Object.values(tx)) {
        if (!t.date) continue;
        const cur = byStudent[t.studentId];
        if (!cur || t.date > cur.date) byStudent[t.studentId] = t;
    }
    return byStudent;
}

window.refreshLastPayments = async function(force = false) {
    try {
        if (window.PaymentManager?.payments?.size > 0) {
            // Pagos module already loaded → always rebuild from memory (cheap, fresh)
            const records = Array.from(window.PaymentManager.payments.entries()).map(([id, p]) => ({ id, ...p }));
            window._lastPayByStudent = buildLastPaymentIndex(records);
            // 23 sep: la columna OK se alimenta de los MISMOS registros (sin otra consulta)
            window._paidThisMonth = buildPaidThisMonthIndex(records);
            _lastPayFetchedAt = Date.now();
        } else if (force || Date.now() - _lastPayFetchedAt > 3 * 60 * 1000) {
            const db = window.firebaseModules.database;
            const snap = await db.get(db.ref(window.FirebaseData.database, 'payments'));
            const records = snap.exists() ? Object.entries(snap.val()).map(([id, p]) => ({ id, ...p })) : [];
            window._lastPayByStudent = buildLastPaymentIndex(records);
            window._paidThisMonth = buildPaidThisMonthIndex(records);
            _lastPayFetchedAt = Date.now();
        }
    } catch (e) { console.warn('Último pago:', e.message); }
    window.paintLastPayments();
    window.paintPagoOK();
    // "Pago del mes" / "Último pago" depend on the payments just loaded
    const pm = document.getElementById('studentPagoMesFilter')?.value || 'all';
    const up = document.getElementById('studentUltimoPagoFilter')?.value || 'all';
    if ((pm !== 'all' || up !== 'all') && document.getElementById('studentTableContainer')) refreshStudentTable();
};

/** Paint "Último Pago" into whatever rows are on screen (cheap, re-runnable). */
window.paintLastPayments = function() {
    const MES = { enero: 'ene', febrero: 'feb', marzo: 'mar', abril: 'abr', mayo: 'may', junio: 'jun', julio: 'jul', agosto: 'ago', septiembre: 'sep', octubre: 'oct', noviembre: 'nov', diciembre: 'dic' };
    const fmtDate = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    const fmtMonth = (m) => { const [name, year] = m.split(' '); return `${MES[name] || name}${year ? ' ' + year.slice(-2) : ''}`; };
    for (const s of window.StudentManager.students.values()) {
        const el = document.getElementById(`lastPay-${s.id}`);
        if (!el) continue;
        const t = window._lastPayByStudent[s.id];
        if (!t) { el.innerHTML = '<span style="color: #9ca3af; font-size: 0.85rem;">Sin pagos</span>'; continue; }
        const months = [...new Set(t.months)].map(fmtMonth).join(', ');
        el.innerHTML = `
            <div style="font-weight: 700; color: ${t.pending ? '#7c3aed' : '#065f46'};" title="${months ? 'Cubre: ' + months : ''}${t.method ? ' · ' + t.method : ''}${t.bank ? ' - ' + t.bank : ''}">${t.pending ? '📋 ' : ''}$${t.amount.toLocaleString('es-CO')}</div>
            <small style="color: #374151;">${fmtDate(t.date)}</small>`;
    }
};

// ============================================
// SECTION: COLUMNA "OK" — exonerar el aviso de pago del mes (23 sep 2026)
// ============================================
// El sistema de avisos (TutorBox) calcula la etapa desde el módulo de Pagos.
// Falla en un caso, el más común: el estudiante YA PAGÓ pero el pago todavía no
// está digitado (efectivo de ayer, comprobante de las 8pm). Sin una salida
// manual, ese estudiante recibe el aviso y la academia pierde la confianza en
// la herramienta. Esta columna es esa salida.
//
// TRES estados, porque con dos no existe "que el sistema decida", que es el de
// casi todos:  —  automático  ·  🟢 OK  no avisar este mes  ·  🔴 No  avisar igual.
//
// Se guarda POR MES (`pagoOK["2026-09"]`) a propósito: un booleano simple
// seguiría diciendo OK en octubre y ese estudiante no volvería a recibir un
// aviso nunca, sin que nadie se acuerde de apagarlo.
//
// ⚠️ OK = "no enviar aviso este mes". NO es "pagó". Marcar OK no registra el
// dinero: el pago hay que registrarlo en Pagos o la contabilidad queda vacía.

/** Mes actual en hora local (Colombia), 'YYYY-MM'. */
window.pagoOKMonthKey = function() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Lo que Angélica marcó a mano este mes: true | false | null (sin marcar). */
function pagoOKManual(student) {
    const rec = student && student.pagoOK && student.pagoOK[window.pagoOKMonthKey()];
    if (!rec || typeof rec.ok !== 'boolean') return null;
    return rec.ok;
}

/**
 * 📅 ACUERDO DE PAGO (23 sep 2026, fundador). Un plazo pactado NO es lo mismo que
 * exonerar el mes: el estudiante sí debe, pero tiene una fecha acordada y hasta
 * entonces no se le bloquea — y el aviso que recibe debe decirle esa fecha, no
 * regañarlo. Se guarda como `acuerdoPago = { hasta: 'YYYY-MM-DD', nota, by, at }`
 * y se vence solo: pasada la fecha, el estudiante vuelve al cobro normal sin que
 * nadie tenga que acordarse de apagarlo.
 */
function acuerdoVigente(student) {
    const a = student && student.acuerdoPago;
    if (!a || !a.hasta) return null;
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const hasta = new Date(`${a.hasta}T23:59:59`);
    return hasta >= hoy ? a : null;
}
/** El texto que el estudiante verá en el aviso (lo empuja el CRM a TutorBox). */
window.mensajeAcuerdo = function(student) {
    const a = acuerdoVigente(student);
    if (!a) return null;
    const [y, m, d] = a.hasta.split('-').map(Number);
    const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
    return `Tienes plazo hasta el ${d} de ${MESES[m - 1]} para ponerte al día, según el acuerdo con la academia. Envía el comprobante cuando realices el pago.`;
};

/**
 * ¿El módulo de Pagos ya dice que este mes está cubierto?
 * Misma aritmética que `getPaymentStatus()` en payments.js: suma la parte de
 * MENSUALIDAD (baseAmount cuando existe, para que un pago de libros o matrícula
 * no cuente) de los pagos no cancelados del mes, y la compara con el valor
 * esperado. Devuelve 'full' | 'partial' | null.
 */
function buildPaidThisMonthIndex(records) {
    const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                   'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const now = new Date();
    const monthName = MESES[now.getMonth()];
    const year = now.getFullYear();
    const sums = {};
    const agreed = {}; // valor manual (año sin precio oficial): cubre el mes completo
    for (const p of records) {
        if (!p || !p.studentId || p.status === 'cancelled') continue;
        if (String(p.month || '').toLowerCase() !== monthName) continue;
        if (Number(p.year) !== year) continue;
        const base = p.baseAmount !== undefined ? Number(p.baseAmount) : Number(p.amount);
        sums[p.studentId] = (sums[p.studentId] || 0) + (Number(base) || 0);
        if (typeof window.isAgreedFullPayment === 'function' && window.isAgreedFullPayment(p)) agreed[p.studentId] = true;
    }
    const out = {};
    for (const [sid, paid] of Object.entries(sums)) {
        if (paid <= 0) continue;
        const st = window.StudentManager?.students?.get(sid);
        const expected = st && window.getStudentMonthlyTotal ? window.getStudentMonthlyTotal(st) : 0;
        out[sid] = !expected || paid >= expected || agreed[sid] ? 'full' : 'partial';
    }
    return out;
}

/**
 * Meses sin mensualidad (vacaciones) y estudiantes por horas no deben avisarse
 * nunca, así que la casilla los muestra en OK automático.
 * OJO: `PaymentConfig` es un const de script en payments.js — se lee por su
 * nombre, no por `window.PaymentConfig` (que es undefined).
 */
function pagoOKAutoExempt(student) {
    // 🎓 DP2 = 0 → pagó el semestre: no se le cobra ni se le avisa.
    if (student && Number(student.diaPago2) === 0 && student.diaPago2 !== null && student.diaPago2 !== '') return 'semestre';
    if (student && student.tipoPago === 'POR_HORAS') return 'por horas';
    try {
        const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                       'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
        const now = new Date();
        if (typeof PaymentConfig !== 'undefined' && PaymentConfig.isHoliday &&
            PaymentConfig.isHoliday(now.getFullYear(), MESES[now.getMonth()])) return 'vacaciones';
    } catch (e) { /* payments.js no cargado aún */ }
    return null;
}

// ── S (semestre) y T (test) — 1 oct 2026, fundador ──────────────────────────
// Además de OK, la casilla marca:
//   S = paga por SEMESTRE (no entra al cobro mensual). Automática si tipoPago es
//       SEMESTRAL o DP2 = 0; a mano se guarda POR SEMESTRE (`pagoMarca.periodo`
//       '2026-S2') y se vence sola al terminar el semestre (S1 feb–jun, S2 jul–dic).
//   T = estudiante de TEST (clase de prueba). Automática si modalidad es 'Prueba';
//       a mano no se vence (se quita con clic o al matricularlo).

/** Semestre actual: '2026-S1' (ene–jun) o '2026-S2' (jul–dic). */
function semestreKey(d = new Date()) {
    return `${d.getFullYear()}-S${d.getMonth() < 6 ? 1 : 2}`;
}

/** Marca S/T puesta a mano y vigente: 'S' | 'T' | null. */
function pagoMarcaManual(student) {
    const m = student && student.pagoMarca;
    if (!m || !m.tipo) return null;
    if (m.tipo === 'S') return m.periodo === semestreKey() ? 'S' : null;
    return m.tipo === 'T' ? 'T' : null;
}

/** Marca S/T automática por los datos de la ficha: 'S' | 'T' | null. */
function pagoMarcaAuto(student) {
    if (!student) return null;
    if (student.modalidad === 'Prueba') return 'T';
    if (student.tipoPago === 'SEMESTRAL') return 'S';
    if (Number(student.diaPago2) === 0 && student.diaPago2 !== null && student.diaPago2 !== '') return 'S';
    return null;
}

/**
 * Estado de pago del mes de UN estudiante, en una sola palabra. Lo usan la
 * casilla y el filtro "Pago del mes" para que siempre digan lo mismo:
 * 'acuerdo' | 'ok' | 'no' | 'S' | 'T' | 'okauto' | 'parcial' | 'pendiente'
 * (+ `manual` true si alguien lo marcó a mano).
 */
window.pagoEstadoMes = function(s) {
    const paid = window._paidThisMonth || {};
    if (acuerdoVigente(s)) return { estado: 'acuerdo', manual: true };
    const manual = pagoOKManual(s);
    if (manual === true) return { estado: 'ok', manual: true };
    if (manual === false) return { estado: 'no', manual: true };
    const marcaM = pagoMarcaManual(s);
    if (marcaM) return { estado: marcaM, manual: true };
    const marcaA = pagoMarcaAuto(s);
    if (marcaA) return { estado: marcaA, manual: false };
    if (pagoOKAutoExempt(s) || paid[s.id] === 'full') return { estado: 'okauto', manual: false };
    if (paid[s.id] === 'partial') return { estado: 'parcial', manual: false };
    return { estado: 'pendiente', manual: false };
};

/** Pinta las casillas OK que estén en pantalla (barato, re-ejecutable). */
window.paintPagoOK = function() {
    if (!window.StudentManager?.students) return;
    const paid = window._paidThisMonth || {};
    for (const s of window.StudentManager.students.values()) {
        const el = document.getElementById(`pagoOK-${s.id}`);
        if (!el) continue;
        const manual = pagoOKManual(s);
        const exempt = pagoOKAutoExempt(s);
        const acu = acuerdoVigente(s);
        const marcaM = pagoMarcaManual(s);
        const marcaA = pagoMarcaAuto(s);
        let label, bg, color, border, title;
        if (!acu && manual === null && (marcaM || marcaA)) {
            const m = marcaM || marcaA;
            const strong = !!marcaM;
            if (m === 'S') {
                label = 'S'; bg = strong ? '#7c3aed' : '#ede9fe'; color = strong ? '#fff' : '#5b21b6'; border = strong ? '#6d28d9' : '#ddd6fe';
                title = strong
                    ? `SEMESTRE marcado a mano (${semestreKey()}): no entra al cobro mensual. Se vence solo al terminar el semestre. Clic para cambiar.`
                    : 'Automático: paga por SEMESTRE (tipo de pago Semestral o DP2 = 0). Clic para marcar a mano.';
            } else {
                label = 'T'; bg = strong ? '#ea580c' : '#ffedd5'; color = strong ? '#fff' : '#9a3412'; border = strong ? '#c2410c' : '#fed7aa';
                title = strong
                    ? 'TEST marcado a mano: estudiante de clase de prueba, no se le cobra. Clic para cambiar.'
                    : 'Automático: modalidad Prueba (clase de prueba). Clic para marcar a mano.';
            }
        } else if (acu) {
            // 📅 acuerdo vigente: manda sobre todo lo demás hasta su fecha
            const [, mm, dd] = acu.hasta.split('-');
            label = `📅${Number(dd)}`; bg = '#1e40af'; color = '#fff'; border = '#1d4ed8';
            title = `📅 ACUERDO DE PAGO hasta el ${acu.hasta}: no se le bloquea y el aviso le dice esa fecha. `
                  + `Después vuelve solo al cobro normal.${acu.nota ? '\nNota: ' + acu.nota : ''}\nClic para quitarlo.`;
        } else if (manual === true) {
            label = 'OK'; bg = '#059669'; color = '#fff'; border = '#047857';
            title = 'Exonerado a mano: NO recibe aviso de pago este mes. Clic para cambiar.';
        } else if (manual === false) {
            label = 'No'; bg = '#dc2626'; color = '#fff'; border = '#b91c1c';
            title = 'Marcado a mano: SÍ recibe los avisos, aunque Pagos diga otra cosa. Clic para cambiar.';
        } else if (exempt) {
            label = 'OK'; bg = '#d1fae5'; color = '#065f46'; border = '#a7f3d0';
            title = `Automático (${exempt}): no se le cobra este mes. Clic para marcar a mano.`;
        } else if (paid[s.id] === 'full') {
            label = 'OK'; bg = '#d1fae5'; color = '#065f46'; border = '#a7f3d0';
            title = 'Automático: el módulo de Pagos ya registra el pago de este mes. Clic para marcar a mano.';
        } else if (paid[s.id] === 'partial') {
            label = '½'; bg = '#fef3c7'; color = '#92400e'; border = '#fde68a';
            title = 'Pago parcial registrado este mes: sigue recibiendo aviso. Clic para exonerarlo.';
        } else {
            label = '—'; bg = '#f9fafb'; color = '#9ca3af'; border = '#e5e7eb';
            title = 'Automático: manda el módulo de Pagos. Clic para exonerar el aviso de este mes.';
        }
        el.innerHTML = `<button onclick="cyclePagoOK('${s.id}', this)" title="${title}"
            style="width: 44px; padding: 0.3rem 0; border-radius: 6px; border: 1px solid ${border};
                   background: ${bg}; color: ${color}; font-weight: 800; font-size: 0.8rem; cursor: pointer;">${label}</button>`;
    }
};

/**
 * Clic: —  →  🟢 OK  →  S  →  T  →  📅 acuerdo  →  🔴 No  →  —   (guarda de inmediato).
 * `pagoOK` solo escribe el mes en curso; S lleva su semestre y T no se vence;
 * el acuerdo lleva su propia fecha y se vence solo. Los meses anteriores quedan
 * como registro. (S y T: 1 oct 2026, fundador.)
 */
window.cyclePagoOK = async function(studentId, btn) {
    const st = window.StudentManager?.students?.get(studentId);
    if (!st) return;
    const monthKey = window.pagoOKMonthKey();
    const who = window.currentUser?.email || window.currentUser?.uid || 'staff';
    const now = new Date().toISOString();

    // Estado manual actual (lo automático no cuenta: un clic siempre arranca en —)
    const cur = acuerdoVigente(st) ? 'acuerdo'
        : pagoOKManual(st) === true ? 'ok'
        : pagoOKManual(st) === false ? 'no'
        : pagoMarcaManual(st) || 'none';
    const NEXT = { none: 'ok', ok: 'S', S: 'T', T: 'acuerdo', acuerdo: 'no', no: 'none' };
    let target = NEXT[cur];

    let ok = null, marca = null, acuerdo = null;
    if (target === 'ok') ok = true;
    else if (target === 'no') ok = false;
    else if (target === 'S') marca = { tipo: 'S', periodo: semestreKey(), by: who, at: now };
    else if (target === 'T') marca = { tipo: 'T', by: who, at: now };
    else if (target === 'acuerdo') {
        const fin = new Date(); fin.setMonth(fin.getMonth() + 1, 0); // fin de mes
        const fecha = window.prompt(
            `📅 ACUERDO DE PAGO para ${st.nombre || 'este estudiante'}

` +
            `¿Hasta qué fecha tiene plazo? (AAAA-MM-DD)

` +
            `Hasta esa fecha NO se le bloquea, y el aviso que recibe le dice la fecha acordada.
` +
            `Pasada la fecha vuelve al cobro normal, solo.

(Cancelar = saltar al siguiente: 🔴 No avisar igual)`,
            fin.toISOString().slice(0, 10));
        if (fecha === null) { target = 'no'; ok = false; }
        else if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha.trim()) || isNaN(new Date(fecha.trim()))) {
            window.showNotification('Fecha inválida. Usa AAAA-MM-DD, por ejemplo 2026-10-31', 'error');
            return;
        } else {
            const nota = window.prompt('Nota del acuerdo (opcional) — queda en el registro, no la ve el estudiante:', '') || '';
            acuerdo = { hasta: fecha.trim(), nota: nota.slice(0, 300), by: who, at: now };
        }
    }

    btn.disabled = true;
    try {
        const pagoOK = { ...(st.pagoOK || {}) };
        if (ok === null) delete pagoOK[monthKey];
        else pagoOK[monthKey] = { ok, by: who, at: now };
        await window.StudentManager.updateStudent(studentId, { pagoOK, acuerdoPago: acuerdo, pagoMarca: marca });
        st.pagoOK = pagoOK; st.acuerdoPago = acuerdo; st.pagoMarca = marca; // caché local
        window.paintPagoOK();
        if (acuerdo) window.showNotification(`📅 Acuerdo hasta el ${acuerdo.hasta}: no se le bloquea y el aviso le dirá la fecha`, 'success');
    } catch (e) {
        console.error('pagoOK:', e);
        window.showNotification('❌ No se pudo guardar: ' + (e.message || e), 'error');
    } finally {
        btn.disabled = false;
    }
};

/** DP2 inline save. Empty → removes the value (null). Rules: staff may write
 *  new fields on students/$id as long as the frozen ones stay unchanged.
 *
 *  🎓 23 sep 2026 (fundador): DP2 = 0 significa SEMESTRE PAGADO — no se le cobra
 *  ni se le envía ningún aviso. Hacía falta porque un pago de semestre se guarda
 *  PARTIDO por meses (recordMultiMonthPayment divide el total), así que el mes en
 *  curso se ve cubierto pero `valor` suele traer el total del semestre: el cálculo
 *  mensual lo lee como "Pago Parcial" y le cobraría a alguien que ya pagó todo.
 *  Medido hoy: 47 estudiantes activos tienen pago multi-mes o meses futuros ya
 *  pagados, y ninguno estaba marcado. */
window.saveDiaPago2 = async function(studentId, input) {
    const raw = input.value.trim();
    const n = raw === '' ? null : parseInt(raw, 10);
    if (n !== null && (isNaN(n) || n < 0 || n > 31)) {
        window.showNotification('DP2 debe ser un día entre 1 y 31, o 0 si pagó el semestre', 'error');
        const st = window.StudentManager.students.get(studentId);
        input.value = st?.diaPago2 ?? '';
        return;
    }
    input.disabled = true;
    try {
        await window.StudentManager.updateStudent(studentId, { diaPago2: n });
        const st0 = window.StudentManager.students.get(studentId);
        if (st0) st0.diaPago2 = n; // caché local, para repintar sin recargar
        // El 0 cambia de aspecto (morado sólido) y exonera la columna OK.
        if (n === 0) {
            input.style.cssText = 'width: 56px; padding: 0.35rem; text-align: center; border-radius: 4px; font-weight: 800; border: 2px solid #6d28d9; color: #ffffff; background: #7c3aed;';
            input.title = '🎓 SEMESTRE PAGADO — no se le cobra ni se le envían avisos. Escribe un día 1-31 para volver a cobro mensual.';
            window.showNotification('🎓 Semestre pagado: no se le cobrará ni recibirá avisos', 'success');
        } else {
            input.style.cssText = 'width: 56px; padding: 0.35rem; text-align: center; border-radius: 4px; font-weight: 800; border: 1px solid #10b981; color: #7c3aed; background: #faf5ff;';
            setTimeout(() => { input.style.borderColor = '#d1d5db'; input.style.borderWidth = '1px'; }, 1200);
        }
        window.paintPagoOK?.();
    } catch (e) {
        console.error('DP2:', e);
        window.showNotification('❌ No se pudo guardar DP2: ' + (e.message || e), 'error');
        const st = window.StudentManager.students.get(studentId);
        input.value = st?.diaPago2 ?? '';
    } finally {
        input.disabled = false;
    }
};

// ============================================
// SECTION: TUTORBOX APP ACCOUNT PROVISIONING
// ============================================

const TUTORBOX_CLOUD_FUNCTION_BASE = 'https://us-central1-tutorbox-4d7c9.cloudfunctions.net';
const TUTORBOX_ADMIN_KEY = 'tbx-admin-2026-cb-provision-k9x7m';

/**
 * Show modal to create a TutorBox app account for a student
 */
window.showCreateStudentAccountModal = function(studentId) {
    const student = window.StudentManager.students.get(studentId);
    if (!student) {
        window.showNotification('❌ Estudiante no encontrado', 'error');
        return;
    }

    if (student.hasAppAccount) {
        window.showNotification('Este estudiante ya tiene cuenta TutorBox', 'info');
        return;
    }

    if (!student.telefono) {
        window.showNotification('❌ El estudiante no tiene teléfono registrado. Agrégalo primero para poder crear la cuenta.', 'error');
        return;
    }

    // Take only the first phone number (students may have "3207180698/3137734605")
    const rawPhone = String(student.telefono).split(/[\/,;]+/)[0].trim();
    const phone = rawPhone.startsWith('+') ? rawPhone : `+57${rawPhone.replace(/\D/g, '')}`;

    const modalHTML = `
        <div id="createStudentAccountModal" style="position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5);
                display: flex; align-items: center; justify-content: center; z-index: 10002; padding: 1rem;">
            <div style="background: white; border-radius: 16px; max-width: 500px; width: 100%; box-shadow: 0 20px 50px rgba(0,0,0,0.3);">
                <!-- Header -->
                <div style="background: linear-gradient(135deg, #7c3aed 0%, #5b21b6 100%); padding: 1.5rem; border-radius: 16px 16px 0 0;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <h2 style="margin: 0; color: white; font-size: 1.25rem;">
                            📱 Crear Cuenta TutorBox
                        </h2>
                        <button onclick="closeCreateStudentAccountModal()" style="background: rgba(255,255,255,0.2); border: none;
                                color: white; width: 36px; height: 36px; border-radius: 50%; cursor: pointer; font-size: 1.25rem;">
                            ✕
                        </button>
                    </div>
                </div>

                <!-- Body -->
                <div style="padding: 1.5rem;">
                    <!-- Student info -->
                    <div style="background: #f5f3ff; border: 1px solid #ddd6fe; border-radius: 8px; padding: 1rem; margin-bottom: 1.25rem;">
                        <div style="display: flex; align-items: center; gap: 0.75rem;">
                            <div style="width: 50px; height: 50px; background: linear-gradient(135deg, #7c3aed, #5b21b6);
                                        border-radius: 50%; display: flex; align-items: center; justify-content: center;
                                        color: white; font-weight: bold; font-size: 1.25rem;">
                                ${(student.nombre || 'E').charAt(0).toUpperCase()}
                            </div>
                            <div>
                                <div style="font-weight: 600; color: #111827;">${student.nombre || 'Sin nombre'}</div>
                                <div style="font-size: 0.85rem; color: #6b7280;">📞 ${phone}</div>
                                ${student.grupo ? `<div style="font-size: 0.85rem; color: #6b7280;">📚 Grupo ${student.grupo}</div>` : ''}
                            </div>
                        </div>
                    </div>

                    <p style="color: #6b7280; font-size: 0.9rem; margin-bottom: 1.25rem;">
                        Se creará una cuenta <strong>@tutorbox.app</strong> con contraseña temporal.
                        El estudiante podrá recuperar su contraseña por SMS.
                    </p>

                    <!-- Book/Course selection -->
                    <div style="margin-bottom: 1.25rem;">
                        <label style="display: block; font-weight: 600; margin-bottom: 0.5rem; color: #374151;">
                            Cursos asignados
                        </label>
                        <select id="studentBookSelect" style="width: 100%; padding: 0.75rem; border: 2px solid #e5e7eb; border-radius: 8px; font-size: 1rem; margin-bottom: 8px;">
                            <optgroup label="🇬🇧 English">
                                <option value="1">English — Book 1 (PreA1-A1)</option>
                                <option value="1,2">English — Books 1-2 (A1)</option>
                                <option value="1,2,3">English — Books 1-3 (A1-A2)</option>
                                <option value="1,2,3,4,5">English — Books 1-5 (A1-B1)</option>
                                <option value="1,2,3,4,5,6,7,8,9,10">English — All 10 Books (PreA1-B2)</option>
                            </optgroup>
                            <optgroup label="🇫🇷 French">
                                <option value="101">French — Book 1 (A1)</option>
                                <option value="101,102,103">French — Books 1-3 (A1-B1)</option>
                                <option value="101,102,103,104,105">French — Books 1-5 (A1-B1+)</option>
                                <option value="101,102,103,104,105,106,107,108,109,110">French — All 10 Books (A1-C1)</option>
                            </optgroup>
                            <optgroup label="🇩🇪 German">
                                <option value="601">German — Book 1 (A1)</option>
                                <option value="601,602,603">German — Books 1-3</option>
                                <option value="601,602,603,604,605,606,607,608,609,610">German — All 10 Books</option>
                            </optgroup>
                            <optgroup label="🇪🇸 Spanish">
                                <option value="201">Spanish — Book 1 (A1)</option>
                                <option value="201,202,203">Spanish — Books 1-3</option>
                                <option value="201,202,203,204,205,206,207,208,209,210">Spanish — All 10 Books</option>
                            </optgroup>
                            <optgroup label="💼 Professional English">
                                <option value="901">Business English (B1-B2)</option>
                                <option value="903">Interview Prep (B1-B2)</option>
                                <option value="901,903">Business + Interview Prep</option>
                            </optgroup>
                            <optgroup label="📦 Bundles">
                                <option value="1,2,3,4,5,6,7,8,9,10,101,102,103,104,105,106,107,108,109,110">English + French Complete</option>
                                <option value="1,2,3,4,5,6,7,8,9,10,101,102,103,104,105,106,107,108,109,110,601,602,603,604,605,606,607,608,609,610">English + French + German Complete</option>
                                <option value="1,2,3,4,5,6,7,8,9,10,901,903">English Complete + Professional</option>
                            </optgroup>
                        </select>
                        <p style="font-size: 0.75rem; color: #9ca3af; margin: 0;">
                            Para control de acceso detallado (features, idiomas), usa la pestaña TutorBox en el menú principal.
                        </p>
                    </div>

                    <div id="studentAccountError" style="display: none; background: #fee2e2; color: #dc2626; padding: 0.75rem;
                            border-radius: 8px; margin-bottom: 1rem; font-size: 0.875rem;"></div>

                    <div id="studentAccountSuccess" style="display: none; background: #d1fae5; color: #065f46; padding: 1rem;
                            border-radius: 8px; margin-bottom: 1rem; font-size: 0.9rem;"></div>

                    <div id="studentAccountButtons" style="display: flex; gap: 1rem;">
                        <button onclick="closeCreateStudentAccountModal()" style="flex: 1; padding: 0.75rem; border: 2px solid #d1d5db;
                                background: white; border-radius: 8px; cursor: pointer; font-weight: 600; color: #6b7280;">
                            Cancelar
                        </button>
                        <button onclick="createStudentTutorBoxAccount('${studentId}')" id="createStudentAccountBtn"
                                style="flex: 1; padding: 0.75rem; border: none; background: linear-gradient(135deg, #7c3aed, #5b21b6);
                                color: white; border-radius: 8px; cursor: pointer; font-weight: 600;">
                            📱 Crear Cuenta
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHTML);
};

window.closeCreateStudentAccountModal = function() {
    const modal = document.getElementById('createStudentAccountModal');
    if (modal) modal.remove();
};

// ============================================
// SECTION: 🎟️ CLASS LOGIN CODES + 📸 CLASS PHOTO SYNC (4 Sep 2026)
// Kids sign into tutorbox.app live classes with a letter + 5 random digits
// (e.g. A48213) instead of email/password. The code lives on the TutorBox
// side (users/{uid}/loginCode + loginCodes/{code}); the CRM mirrors it on
// the student record (loginCode, loginCodeAt) and can ROTATE it any time.
// The classroom selfie (classPhotos/{uid}) flows back into photoUrl.
// ============================================

/** Body for provisionClassAccount (phone optional, first number only). */
function classAccountPayload(studentId, student) {
    const rawPhone = String(student.telefono || '').split(/[\/,;]+/)[0].trim();
    const digits = rawPhone.replace(/\D/g, '');
    // Only a plausible mobile goes through: Colombian 10-digit (3xx…) or an
    // international number with country code (10-15 digits). Anything else
    // (landlines, 7-digit, typos) is dropped — the phone is optional for a
    // class account and Firebase rejects malformed numbers.
    let phone = '';
    if (rawPhone.startsWith('+') && digits.length >= 10 && digits.length <= 15) phone = `+${digits}`;
    else if (digits.length === 10 && digits.startsWith('3')) phone = `+57${digits}`;
    else if (digits.length === 12 && digits.startsWith('573')) phone = `+${digits}`;
    const email = String(student.correo || '').trim().toLowerCase();
    return {
        fullName: student.nombre,
        crmStudentId: studentId,
        grupo: student.grupo || '',
        schoolName: 'Ciudad Bilingue',
        edad: student.edad || null,
        acudiente: student.acudiente || null,
        // 🔗 If this email already has a TutorBox account (parent's Gmail,
        // tester account…), the code is attached to THAT account.
        ...(email.includes('@') ? { email } : {}),
        ...(phone ? { phoneNumber: phone } : {})
    };
}

/** Fields the CRM mirrors on the TutorBox profile after a class-account provision. */
function classAccountRecord(data) {
    return {
        tutorboxUid: data.uid,
        tutorboxEmail: data.email,
        classAccount: !data.linkedExisting,
        classAccountAt: new Date().toISOString(),
        ...(data.linkedExisting ? { linkedExistingAccount: true } : {}),
        ...(data.linkedExisting && data.hasAppAccount ? { hasAppAccount: true } : {}),
        loginCode: data.code,
        loginCodeAt: new Date().toISOString(),
        loginCodeBy: window.currentUser?.email || 'admin'
    };
}

/**
 * 🔄 Keep the TutorBox profile in sync with the CRM record (name, group,
 * age, guardian, email, status). Best-effort, never blocks the save.
 */
window.syncStudentToTutorBox = function(studentId, student) {
    if (!student || !student.tutorboxUid) return;
    tbxPost('syncStudentProfile', {
        uid: student.tutorboxUid,
        fullName: student.nombre || '',
        grupo: student.grupo || '',
        edad: student.edad || null,
        acudiente: student.acudiente || null,
        email: String(student.correo || '').trim().toLowerCase(),
        status: student.status || 'active',
        colegio: student.colegio || null
    }).catch(e => console.warn('syncStudentProfile:', e.message));
};

/**
 * 🔗 Push a Grupos 2.0 member list to the TutorBox class group (15 Sep 2026).
 * Called after ANY membership change (student form grupo/grupo2, Grupos 2.0
 * add/remove). The Cloud Function reconciles adds + removes and is a no-op
 * for groups never imported in /admin/groups. Best-effort, never blocks.
 */
window.syncGroupMembersToTutorBox = function(groupId) {
    const gid = String(groupId || '').trim();
    const group = gid && window.GroupsManager2?.groups?.get(parseInt(gid));
    if (!group) return Promise.resolve();
    // Membership = the group's studentIds ∪ ACTIVE students whose own grupo /
    // grupo2 field points here. The two sources diverge for records edited
    // before the studentIds sync existed (the 14 Sep audit's 27 students live
    // only in the field) — inactive records keep a stale field, so they are
    // never added by the field alone.
    const ids = new Set((group.studentIds || []).map(String));
    for (const [sid, s] of window.StudentManager?.students || []) {
        const active = !s.status || s.status === 'active';
        if (active && (String(s.grupo) === gid || String(s.grupo2) === gid)) ids.add(String(sid));
    }
    const members = [...ids].map(sid => {
        const s = window.StudentManager?.students?.get(sid);
        if (!s) return null;
        const phone = String(s.telefono || '').split(/[\/,;]+/)[0].trim();
        return {
            crmStudentId: String(sid),
            name: s.nombre || `ID: ${sid}`,
            email: String(s.correo || '').trim().toLowerCase() || null,
            phone: phone || null,
            crmStatus: s.status || 'active',
            tutorboxUid: s.tutorboxUid || null
        };
    }).filter(Boolean);
    return tbxPost('syncGroupMembers', { groupId: gid, members })
        .then(r => { if (r && !r.skipped) console.log(`🔗 grupo ${gid} → TutorBox: +${(r.added || []).length} link ${(r.linked || []).length} -${(r.removed || []).length}`); })
        .catch(e => console.warn('syncGroupMembers:', e.message));
};

async function tbxPost(path, body) {
    const response = await fetch(`${TUTORBOX_CLOUD_FUNCTION_BASE}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-key': TUTORBOX_ADMIN_KEY },
        body: JSON.stringify(body || {})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success === false) {
        throw new Error(data.error || `HTTP ${response.status}`);
    }
    return data;
}

/**
 * Generate (or rotate, if one exists) the class login code for a student
 * with a TutorBox account. Returns the code. opts.silent skips the
 * confirm/notification (used right after account creation).
 */
window.generateStudentLoginCode = async function(studentId, opts = {}) {
    const student = window.StudentManager.students.get(studentId);
    if (!student) {
        window.showNotification('❌ Estudiante no encontrado', 'error');
        return null;
    }
    const uid = opts.uid || student.tutorboxUid;
    if (!uid) {
        // No TutorBox account yet → create a CLASSROOM-ONLY one (free tier, no
        // books) and get the code in one call. "📱" later enables the app.
        try {
            const data = await tbxPost('provisionClassAccount', classAccountPayload(studentId, student));
            await window.StudentManager.updateStudent(studentId, classAccountRecord(data));
            if (!opts.silent) {
                window.showNotification(`🎟️ Código de ${student.nombre}: ${data.code}${data.linkedExisting ? ' (vinculado a su cuenta existente ' + data.email + ')' : ' (cuenta de clase creada)'}`, 'success');
                if (typeof window.loadStudentsTab === 'function') window.loadStudentsTab();
            }
            return data.code;
        } catch (e) {
            console.error('provisionClassAccount:', e);
            if (!opts.silent) window.showNotification(`❌ No se pudo crear la cuenta de clase: ${e.message}`, 'error');
            return null;
        }
    }
    if (student.loginCode && !opts.silent) {
        const ok = confirm(`${student.nombre} ya tiene el código ${student.loginCode}.\n\n¿Generar uno NUEVO? El anterior dejará de funcionar (útil si perdió la tarjeta).`);
        if (!ok) return null;
    }
    try {
        const data = await tbxPost('setStudentLoginCode', { uid });
        await window.StudentManager.updateStudent(studentId, {
            loginCode: data.code,
            loginCodeAt: new Date().toISOString(),
            loginCodeBy: window.currentUser?.email || 'admin'
        });
        if (typeof window.logAudit === 'function') {
            try { window.logAudit('student_login_code', { studentId, rotated: !!data.rotated }); } catch (e) { /* ignore */ }
        }
        if (!opts.silent) {
            window.showNotification(`🎟️ Código de ${student.nombre}: ${data.code}`, 'success');
            if (typeof window.loadStudentsTab === 'function') window.loadStudentsTab();
        }
        return data.code;
    } catch (e) {
        console.error('generateStudentLoginCode:', e);
        if (!opts.silent) window.showNotification(`❌ No se pudo generar el código: ${e.message}`, 'error');
        return null;
    }
};

/**
 * 🎟️ Batch: issue a code to EVERY student with a TutorBox account that has
 * none yet. Existing codes are never rotated here (use the per-row button).
 */
window.generateAllLoginCodes = async function() {
    const btn = document.getElementById('genAllCodesBtn');
    // Every ACTIVE student without a code. Students without a TutorBox
    // account get a classroom-only account (no app books) in the same pass.
    const todo = Array.from(window.StudentManager.students.values())
        .filter(s => (s.status || 'active') === 'active' && !s.loginCode && s.nombre);
    if (!todo.length) {
        window.showNotification('✅ Todos los estudiantes activos ya tienen código.', 'info');
        return;
    }
    const newAccounts = todo.filter(s => !s.tutorboxUid).length;
    if (!confirm(`Se generará un código de clase para ${todo.length} estudiante(s) activo(s) sin código.\n\n${newAccounts} de ellos aún no tienen cuenta TutorBox: se les creará una cuenta SOLO PARA CLASES (sin acceso a la app; el botón 📱 lo activa después).\n\n¿Continuar?`)) return;
    if (btn) { btn.disabled = true; }
    let ok = 0, failed = 0, done = 0, linked = 0;
    const CONCURRENCY = 4;
    const queue = todo.slice();
    const worker = async () => {
        while (queue.length) {
            const s = queue.shift();
            try {
                if (s.tutorboxUid) {
                    const data = await tbxPost('setStudentLoginCode', { uid: s.tutorboxUid });
                    await window.StudentManager.updateStudent(s.id, {
                        loginCode: data.code,
                        loginCodeAt: new Date().toISOString(),
                        loginCodeBy: window.currentUser?.email || 'admin'
                    });
                } else {
                    const data = await tbxPost('provisionClassAccount', classAccountPayload(s.id, s));
                    await window.StudentManager.updateStudent(s.id, classAccountRecord(data));
                    if (data.linkedExisting) linked++;
                }
                ok++;
            } catch (e) {
                console.warn('code for', s.nombre, 'failed:', e.message);
                failed++;
            }
            done++;
            if (btn) btn.textContent = `⏳ ${done}/${todo.length}…`;
        }
    };
    try {
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker));
        if (typeof window.logAudit === 'function') {
            try { window.logAudit('student_login_codes_batch', { ok, failed }); } catch (e) { /* ignore */ }
        }
        window.showNotification(`🎟️ Códigos generados: ${ok}${linked ? ` · ${linked} vinculados a cuentas existentes` : ''}${failed ? ` · ${failed} fallaron` : ''}`, failed ? 'warning' : 'success');
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = '🎟️ Códigos para todos'; }
        if (typeof window.loadStudentsTab === 'function') window.loadStudentsTab();
    }
};

/**
 * 🎥 Live-class chips (5 Sep 2026): one getB2BStudents call → per-row chip
 * "🎥 5 sep · 💎 55" (click = student history on tutorbox.app). Also syncs the
 * classroom selfies once per browser session (quiet: notifies only on changes).
 */
window._liveByUid = {};
let _liveFetchedAt = 0;
let _photosSyncedThisSession = false;
window.refreshLiveClassChips = async function(force = false) {
    try {
        if (force || Date.now() - _liveFetchedAt > 3 * 60 * 1000) {
            const r = await fetch(`${TUTORBOX_CLOUD_FUNCTION_BASE}/getB2BStudents`, {
                method: 'GET', headers: { 'x-admin-key': TUTORBOX_ADMIN_KEY }
            });
            const data = await r.json();
            if (r.ok && Array.isArray(data.students)) {
                window._liveByUid = {};
                for (const s of data.students) window._liveByUid[s.uid] = s;
                _liveFetchedAt = Date.now();
            }
        }
    } catch (e) { console.warn('getB2BStudents:', e.message); }
    window.paintLiveClassChips();

    // Quiet selfie sync, once per session, only when someone has a selfie
    if (!_photosSyncedThisSession && Object.values(window._liveByUid).some(x => x.hasClassPhoto)) {
        _photosSyncedThisSession = true;
        try { await window.syncClassPhotos({ quiet: true }); } catch (e) { /* ignore */ }
    }
};

/** Paint the chips into whatever rows are on screen right now (cheap, re-runnable). */
window.paintLiveClassChips = function() {
    const fmt = (d) => { if (!d) return '—'; const [y, m, dd] = d.split('-'); return `${parseInt(dd)} ${['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'][parseInt(m) - 1]}`; };
    for (const s of window.StudentManager.students.values()) {
        const el = document.getElementById(`liveChip-${s.id}`);
        if (!el) continue;
        const live = s.tutorboxUid && window._liveByUid[s.tutorboxUid];
        if (!live) { el.innerHTML = ''; continue; }
        const lc = live.liveClass;
        const href = `https://tutorbox.app/admin/student?uid=${encodeURIComponent(s.tutorboxUid)}${lc?.lastCode ? `&c=${lc.lastCode}` : ''}&name=${encodeURIComponent(s.nombre || '')}`;
        el.innerHTML = lc && lc.lastDate ? `
            <a href="${href}" target="_blank" rel="noopener"
               title="Última clase en vivo: ${lc.lastDate} · ${lc.days} día(s) · racha ${lc.streak} · 💎 ${lc.crystals} · 🎮 ${lc.games} juegos · 🗣 ${lc.spoken} respuestas habladas${live.hasClassPhoto ? ' · 📸 con selfie' : ' · sin selfie'}. Clic = historial completo"
               style="background: #ecfeff; color: #155e75; padding: 0.4rem 0.6rem; border-radius: 6px; font-size: 0.75rem; font-weight: 700; display: inline-flex; align-items: center; gap: 0.3rem; height: 36px; border: 1px solid #a5f3fc; text-decoration: none;">
                🎥 ${fmt(lc.lastDate)} · 💎 ${lc.crystals}${live.hasClassPhoto ? ' · 📸' : ''}
            </a>` : `
            <span title="Cuenta creada, aún no ha entrado a una clase en vivo${live.lastCodeLogin ? ' (último login con código: ' + live.lastCodeLogin.slice(0, 10) + ')' : ''}"
                  style="background: #f1f5f9; color: #64748b; padding: 0.4rem 0.6rem; border-radius: 6px; font-size: 0.75rem; display: inline-flex; align-items: center; height: 36px; border: 1px solid #e2e8f0;">
                🎥 sin clases
            </span>`;
    }
};

window.copyLoginCode = function(code) {
    if (!code) return;
    (navigator.clipboard?.writeText(code) || Promise.reject()).then(
        () => window.showNotification(`📋 Código ${code} copiado`, 'success'),
        () => window.showNotification(`🎟️ Código: ${code}`, 'info')
    );
};

/** Printable pocket card: name + big code + where to type it. */
window.printLoginCard = function(studentId) {
    const s = window.StudentManager.students.get(studentId);
    if (!s || !s.loginCode) return;
    const w = window.open('', '_blank', 'width=520,height=420');
    if (!w) return;
    const name = (s.nombre || '').replace(/</g, '&lt;');
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Tarjeta ${s.loginCode}</title>
    <style>body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;margin:0;padding:24px;background:#fff}
    .card{width:340px;border:3px solid #7c3aed;border-radius:18px;padding:18px 20px;text-align:center}
    .brand{font-weight:900;color:#7c3aed;font-size:14px;letter-spacing:.08em}
    .name{font-size:18px;font-weight:700;margin:10px 0 4px;color:#111827}
    .code{font-family:ui-monospace,Consolas,monospace;font-size:44px;font-weight:900;letter-spacing:.22em;color:#111827;margin:6px 0}
    .how{font-size:12px;color:#4b5563}.how b{color:#111827}
    @media print{body{padding:0}}</style></head><body>
    <div class="card"><div class="brand">🏫 CIUDAD BILINGÜE · TutorBox Live</div>
    <div class="name">${name}</div>
    <div class="how">Mi código de clase</div>
    <div class="code">${s.loginCode}</div>
    <div class="how">1. Entra a <b>tutorbox.app/login</b><br>2. Toca <b>🎟️ Tengo un código</b><br>3. Escribe tu código y ¡a clase! 🎥</div>
    </div><script>setTimeout(function(){window.print()},300)</script></body></html>`);
    w.document.close();
};

/**
 * 📸 Pull the classroom selfies (tutorbox.app live classes) into the CRM
 * profile photo for every student with a TutorBox account. A classroom
 * photo REPLACES an older classroom photo but never a photo uploaded by
 * staff in the CRM (photoUpdatedBy !== 'classroom').
 */
/**
 * Shrink a data-URL photo for CRM storage: 128px JPEG (~5-8 KB). The room
 * selfie is 320px (~30 KB) — fine for one tile, too heavy ×300 students in
 * a node every module downloads.
 */
window.shrinkPhotoDataUrl = function(dataUrl, size = 128, quality = 0.72) {
    return new Promise((resolve) => {
        try {
            const img = new Image();
            img.onload = () => {
                const s = Math.min(img.width, img.height);
                const canvas = document.createElement('canvas');
                canvas.width = size; canvas.height = size;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
            img.onerror = () => resolve(dataUrl);
            img.src = dataUrl;
        } catch (e) { resolve(dataUrl); }
    });
};

/**
 * 🧹 One-off maintenance (browser console, admin): compactStudentPhotos()
 * Re-compresses classroom photos already stored at 320px down to 128px.
 * Writes directly (no audit entry). Staff-uploaded photos are left alone.
 */
window.compactStudentPhotos = async function() {
    const db = window.firebaseModules.database;
    let fixed = 0, saved = 0;
    for (const s of window.StudentManager.students.values()) {
        const p = s.photoUrl;
        if (!p || typeof p !== 'string' || !p.startsWith('data:image/') || p.length < 12000) continue;
        if (s.photoUpdatedBy && s.photoUpdatedBy !== 'classroom') continue;
        const small = await window.shrinkPhotoDataUrl(p);
        if (small.length >= p.length) continue;
        await db.update(db.ref(window.FirebaseData.database, `students/${s.id}`), { photoUrl: small });
        s.photoUrl = small;
        fixed++; saved += p.length - small.length;
    }
    console.log(`✅ compactStudentPhotos: ${fixed} photos shrunk, ~${Math.round(saved / 1024)} KB removed`);
    return { fixed, saved };
};

window.syncClassPhotos = async function(opts = {}) {
    const quiet = !!opts.quiet;
    const btn = document.getElementById('syncClassPhotosBtn');
    // Only students whose account has a classroom selfie (when we know it) — one small call.
    const known = Object.keys(window._liveByUid || {}).length > 0;
    const all = Array.from(window.StudentManager.students.values())
        .filter(s => s.tutorboxUid && (!known || window._liveByUid[s.tutorboxUid]?.hasClassPhoto));
    if (!all.length) {
        if (!quiet) window.showNotification('No hay selfies de clase nuevas para sincronizar.', 'info');
        return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Sincronizando…'; }
    let updated = 0, skipped = 0;
    try {
        for (let i = 0; i < all.length; i += 100) {
            const chunk = all.slice(i, i + 100);
            const data = await tbxPost('getB2BStudentPhotos', { uids: chunk.map(s => s.tutorboxUid) });
            const photos = data.photos || {};
            for (const s of chunk) {
                const raw = photos[s.tutorboxUid];
                if (!raw) continue;
                const staffPhoto = s.photoUrl && s.photoUpdatedBy && s.photoUpdatedBy !== 'classroom';
                if (staffPhoto) { skipped++; continue; }
                const photo = await window.shrinkPhotoDataUrl(raw);
                if (s.photoUrl === photo) { skipped++; continue; }
                await window.StudentManager.updateStudent(s.id, {
                    photoUrl: photo,
                    photoUpdatedAt: new Date().toISOString(),
                    photoUpdatedBy: 'classroom',
                    photoUpdatedByEmail: 'tutorbox.app/class'
                });
                updated++;
            }
        }
        if (!quiet || updated) window.showNotification(`📸 Fotos de clase: ${updated} actualizadas · ${skipped} sin cambios`, 'success');
        if (updated && typeof window.loadStudentsTab === 'function') window.loadStudentsTab();
    } catch (e) {
        console.error('syncClassPhotos:', e);
        window.showNotification(`❌ Error sincronizando fotos: ${e.message}`, 'error');
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = '📸 Sincronizar fotos de clase'; }
    }
};

/**
 * Call Cloud Function to create TutorBox app account
 */
window.createStudentTutorBoxAccount = async function(studentId) {
    const student = window.StudentManager.students.get(studentId);
    if (!student) return;

    const errorDiv = document.getElementById('studentAccountError');
    const successDiv = document.getElementById('studentAccountSuccess');
    const btn = document.getElementById('createStudentAccountBtn');
    const bookSelect = document.getElementById('studentBookSelect');

    errorDiv.style.display = 'none';
    successDiv.style.display = 'none';

    const enrolledBooks = bookSelect.value.split(',').map(Number);
    // Take only the first phone number (students may have "3207180698/3137734605")
    const rawPhone = String(student.telefono).split(/[\/,;]+/)[0].trim();
    const phone = rawPhone.startsWith('+') ? rawPhone : `+57${rawPhone.replace(/\D/g, '')}`;

    btn.disabled = true;
    btn.innerHTML = '⏳ Creando cuenta...';

    // Classroom-only account already exists (🎟️ code issued first) → UPGRADE it
    // to app access on the SAME uid instead of creating a second account.
    const upgrading = !!student.tutorboxUid;

    try {
        const response = await fetch(
            `${TUTORBOX_CLOUD_FUNCTION_BASE}/${upgrading ? 'enableStudentAppAccess' : 'provisionStudentAccount'}`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-admin-key': TUTORBOX_ADMIN_KEY
                },
                body: JSON.stringify(upgrading ? {
                    uid: student.tutorboxUid,
                    enrolledBooks: enrolledBooks,
                    phoneNumber: phone
                } : {
                    fullName: student.nombre,
                    phoneNumber: phone,
                    schoolName: 'Ciudad Bilingue',
                    grupo: student.grupo || '',
                    enrolledBooks: enrolledBooks,
                    crmStudentId: studentId
                })
            }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.error || 'Error al crear la cuenta');
        }
        if (upgrading) data.uid = student.tutorboxUid;

        // Update student record in CRM database
        await window.StudentManager.saveStudent({
            ...student,
            hasAppAccount: true,
            tutorboxUid: data.uid,
            tutorboxEmail: data.email,
            appCreatedAt: new Date().toISOString(),
            appCreatedBy: window.currentUser?.uid || 'admin'
        });

        // 🎟️ Class login code (kids sign in with the code only) — best effort.
        let loginCode = student.loginCode || null; // keep an existing code (never rotate here)
        try {
            if (!loginCode) loginCode = await window.generateStudentLoginCode(studentId, { silent: true, uid: data.uid });
        } catch (e) {
            console.warn('login code generation failed:', e);
        }

        // Show credentials
        successDiv.innerHTML = `
            <div style="font-weight: 600; margin-bottom: 0.5rem;">${upgrading ? '✅ Acceso a la app activado (misma cuenta de clase)' : '✅ Cuenta creada exitosamente'}</div>
            ${loginCode ? `
            <div style="background: #fffbeb; border: 2px solid #f59e0b; border-radius: 8px; padding: 0.75rem; margin: 0.5rem 0; text-align: center;">
                <div style="font-size: 0.75rem; color: #92400e; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em;">🎟️ Código de clase (niños)</div>
                <div style="font-family: monospace; font-size: 2rem; font-weight: 900; letter-spacing: 0.2em; color: #78350f;">${loginCode}</div>
                <div style="font-size: 0.75rem; color: #92400e;">Entra en <b>tutorbox.app/login</b> → "Tengo un código". Sin correo ni contraseña.</div>
            </div>` : ''}
            <div style="background: white; border: 1px solid #a7f3d0; border-radius: 6px; padding: 0.75rem; margin-top: 0.5rem;">
                <div style="margin-bottom: 0.5rem;">
                    <span style="font-weight: 600;">📧 Email:</span>
                    <span style="font-family: monospace; background: #ecfdf5; padding: 0.2rem 0.5rem; border-radius: 4px;">${data.email}</span>
                </div>
                <div>
                    <span style="font-weight: 600;">🔑 Contraseña:</span>
                    <span style="font-family: monospace; background: #ecfdf5; padding: 0.2rem 0.5rem; border-radius: 4px;">${data.temporaryPassword}</span>
                </div>
            </div>
            <div style="font-size: 0.8rem; color: #059669; margin-top: 0.5rem;">
                Comparta estas credenciales con el estudiante. Puede cambiar la contraseña desde la app.
            </div>
        `;
        successDiv.style.display = 'block';

        // Hide the create button, show close
        document.getElementById('studentAccountButtons').innerHTML = `
            <button onclick="closeCreateStudentAccountModal()" style="width: 100%; padding: 0.75rem; border: none;
                    background: #6b7280; color: white; border-radius: 8px; cursor: pointer; font-weight: 600;">
                Cerrar
            </button>
        `;

        // Refresh student table
        refreshStudentTable();

    } catch (error) {
        console.error('Error creating TutorBox account:', error);
        errorDiv.textContent = error.message || 'Error al crear la cuenta. Intente nuevamente.';
        errorDiv.style.display = 'block';
        btn.disabled = false;
        btn.innerHTML = '📱 Crear Cuenta';
    }
};

console.log('✅ Students module loaded successfully');

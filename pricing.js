// ==================== PRICING.JS ====================
// Official price list + promotions (anti-fraud Phase 2)
// - priceList/  : official prices (matricula, certificado) set by admin/director only
// - promotions/ : promo codes with validity windows, created by admin/director only
// Employees can no longer free-type Matrícula/Certificado prices; discounts
// require selecting an active promotion, and every payment stores listPrice
// vs charged price + promoId for later reporting.
// ====================================================

class PricingManagerClass {
    constructor() {
        this.priceList = {};
        this.promotions = new Map();
        this.loaded = false;
    }

    isPricingAdmin() {
        const email = window.FirebaseData?.currentUser?.email;
        const role = window.userRole;
        return email === 'admin@ciudadbilingue.com' || role === 'admin' || role === 'director';
    }

    async init() {
        try {
            const db = window.firebaseModules.database;

            const priceSnap = await db.get(db.ref(window.FirebaseData.database, 'priceList'));
            this.priceList = priceSnap.exists() ? priceSnap.val() : {};

            const promoSnap = await db.get(db.ref(window.FirebaseData.database, 'promotions'));
            this.promotions.clear();
            if (promoSnap.exists()) {
                Object.entries(promoSnap.val()).forEach(([id, promo]) => {
                    this.promotions.set(id, { id, ...promo });
                });
            }

            this.loaded = true;
            console.log(`💲 Pricing loaded: ${Object.keys(this.priceList).length} precios, ${this.promotions.size} promociones`);
        } catch (error) {
            console.error('❌ Error loading pricing:', error);
            // Do not block payments if pricing fails to load
            this.loaded = false;
        }
        return this.loaded;
    }

    // List price for a concept ('matricula' | 'certificado'), or null if not configured
    getListPrice(concept) {
        const value = Number(this.priceList?.[concept]) || 0;
        return value > 0 ? value : null;
    }

    // Active promotions applicable to a concept
    // appliesTo: 'matricula' | 'certificado' | 'mensualidad' | 'libro' | 'cualquiera'
    getActivePromos(appliesTo) {
        const today = window.getTodayInColombia ? window.getTodayInColombia() : new Date().toISOString().split('T')[0];
        const result = [];
        this.promotions.forEach(promo => {
            if (!promo.active) return;
            if (promo.appliesTo !== appliesTo && promo.appliesTo !== 'cualquiera') return;
            if (promo.validFrom && today < promo.validFrom) return;
            if (promo.validTo && today > promo.validTo) return;
            result.push(promo);
        });
        return result;
    }

    // Final price after applying a promo to a list price
    promoPrice(listPrice, promo) {
        if (!promo) return listPrice;
        if (promo.type === 'gratis') return 0;
        if (promo.type === 'porcentaje') return Math.round(listPrice * (100 - Number(promo.value)) / 100);
        if (promo.type === 'precio_fijo') return Number(promo.value) || 0;
        return listPrice;
    }

    promoLabel(promo) {
        if (promo.type === 'gratis') return `${promo.name} (GRATIS)`;
        if (promo.type === 'porcentaje') return `${promo.name} (-${promo.value}%)`;
        if (promo.type === 'precio_fijo') return `${promo.name} ($${Number(promo.value).toLocaleString('es-CO')})`;
        return promo.name;
    }

    // ============ PAYMENT FORM HOOKS ============

    // Called when Matrícula/Certificado checkbox toggles.
    // Fills the (readonly) amount from the official price and populates the promo select.
    onItemToggle(kind) {
        const check = document.getElementById(kind === 'matricula' ? 'includeMatricula' : 'includeCertificado');
        const input = document.getElementById(kind === 'matricula' ? 'matriculaAmount' : 'certificadoAmount');
        const select = document.getElementById(kind === 'matricula' ? 'matriculaPromoSelect' : 'certificadoPromoSelect');
        if (!check || !input) return;

        const listPrice = this.getListPrice(kind);

        if (check.checked) {
            if (listPrice !== null) {
                // Official price exists: lock the field
                input.readOnly = true;
                input.value = listPrice;
                if (select) {
                    select.style.display = 'block';
                    select.innerHTML = '<option value="">Sin promoción (precio de lista)</option>' +
                        this.getActivePromos(kind).map(p =>
                            `<option value="${p.id}">${this.promoLabel(p)}</option>`
                        ).join('');
                    select.value = '';
                }
            } else {
                // Price not configured yet: legacy free entry, flagged as unvalidated
                input.readOnly = false;
                if (select) select.style.display = 'none';
                window.showNotification(`⚠️ Precio oficial de ${kind} no configurado. Pídele al administrador configurarlo en 💲 Precios`, 'warning');
            }
        } else {
            if (select) { select.style.display = 'none'; select.value = ''; }
        }
    }

    // Called when a promo is selected for Matrícula/Certificado
    applyItemPromo(kind) {
        const input = document.getElementById(kind === 'matricula' ? 'matriculaAmount' : 'certificadoAmount');
        const select = document.getElementById(kind === 'matricula' ? 'matriculaPromoSelect' : 'certificadoPromoSelect');
        const listPrice = this.getListPrice(kind);
        if (!input || listPrice === null) return;

        const promo = select?.value ? this.promotions.get(select.value) : null;
        input.value = this.promoPrice(listPrice, promo);
        if (typeof window.updatePaymentTotal === 'function') window.updatePaymentTotal();
    }

    // Expected base tuition: student.valor × number of months (null if not computable)
    // Official semester package price for a given monthly value (e.g. monthly
    // 200000 → semester 950000; 280000 → 1150000). Stored by admin in
    // priceList/semesterPackages. Returns null when there is no package for
    // that monthly value (grandfathered prices fall back to monthly × months).
    semesterPackageFor(monthlyValor) {
        const pkg = this.priceList?.semesterPackages?.[String(monthlyValor)];
        return pkg ? Number(pkg) : null;
    }

    currentPaymentType() {
        return document.getElementById('paymentType')?.value || 'monthly';
    }

    expectedBase(student, monthCount) {
        const paymentType = this.currentPaymentType();

        // Semester payments use the official PACKAGE price per course, not
        // monthly × months (the package includes the semester discount)
        if (paymentType === 'academicSemester' || paymentType === 'twoSemesters') {
            const multiplier = paymentType === 'twoSemesters' ? 2 : 1;
            const parts = [];
            for (const v of [Number(student?.valor) || 0, Number(student?.valor2) || 0]) {
                if (v <= 0) continue;
                const pkg = this.semesterPackageFor(v);
                parts.push(pkg !== null ? pkg * multiplier : v * monthCount);
            }
            if (parts.length > 0 && monthCount > 0) return parts.reduce((a, b) => a + b, 0);
            return null;
        }

        // Base course + optional second course (weekday + Saturday students)
        const valor = window.getStudentMonthlyTotal
            ? window.getStudentMonthlyTotal(student)
            : (Number(student?.valor) || 0);
        if (valor <= 0 || monthCount <= 0) return null;
        return valor * monthCount;
    }

    // Year whose price is typed by hand (PaymentConfig.manualAmountYears, e.g. 2027 while the
    // increase and the promotions are not decided) when EVERY ticked month belongs to one;
    // null otherwise. Founder, 2 Dic 2026: "por el momento permite que se ingrese el valor
    // manualmente".
    manualYearSelected() {
        const cfg = window.PaymentConfig;
        if (!cfg || typeof cfg.isManualAmountYear !== 'function') return null;
        const years = Array.from(document.querySelectorAll('.month-checkbox:checked')).map(cb => Number(cb.dataset.year));
        if (years.length === 0) return null;
        return years.every(y => cfg.isManualAmountYear(y)) ? Math.min(...years) : null;
    }

    // Auto-fill base amount from student.valor × months (called from updateMonthSelection)
    autoFillBase(student, monthCount) {
        const input = document.getElementById('payAmountBase');
        const hint = document.getElementById('basePriceHint');
        const select = document.getElementById('basePromoSelect');
        if (!input) return;

        // Manual-amount year: the field is open; the ficha only suggests the value.
        const manualYear = this.manualYearSelected();
        if (manualYear) {
            const suggested = this.expectedBase(student, monthCount);
            input.readOnly = false;
            input.style.background = '#fffbeb';
            if (input.dataset.manualTyped !== '1') {
                input.value = suggested ? '$' + suggested.toLocaleString('es-CO') : '';
            }
            if (select) { select.value = ''; select.style.display = 'none'; }
            if (hint) {
                hint.style.color = '#92400e';
                hint.innerHTML = `✍️ <strong>${manualYear}: escribe el valor acordado.</strong> El precio de ${manualYear} aún no está definido, por eso este campo queda abierto.` +
                    (suggested ? ` Según la ficha serían $${suggested.toLocaleString('es-CO')}.` : '');
            }
            if (typeof window.updatePaymentTotal === 'function') window.updatePaymentTotal();
            return;
        }
        if (select) select.style.display = '';
        if (hint) hint.style.color = '#166534';
        delete input.dataset.manualTyped;

        const expected = this.expectedBase(student, monthCount);
        if (expected === null) {
            // No official price computable: legacy free entry, flagged unvalidated
            input.readOnly = false;
            input.style.background = '';
            if (hint) hint.innerHTML = '⚠️ Este estudiante no tiene valor mensual configurado — el monto no será validado';
            return;
        }

        // Official price exists: the amount is NOT hand-editable. It only
        // unlocks when "Abono / Pago parcial" is checked (onPartialToggle).
        const partial = document.getElementById('partialPaymentCheck')?.checked;
        input.readOnly = !partial;
        input.style.background = partial ? '' : '#f3f4f6';
        if (partial) return; // keep whatever partial amount the user is typing

        const promo = select?.value ? this.promotions.get(select.value) : null;
        const final = this.promoPrice(expected, promo);
        input.value = '$' + final.toLocaleString('es-CO');
        if (hint) {
            const paymentType = this.currentPaymentType();
            let listLabel;
            if (paymentType === 'academicSemester' || paymentType === 'twoSemesters') {
                const mult = paymentType === 'twoSemesters' ? 2 : 1;
                const parts = [];
                [['curso 1', Number(student.valor) || 0], ['curso 2', Number(student.valor2) || 0]].forEach(([label, v]) => {
                    if (v <= 0) return;
                    const pkg = this.semesterPackageFor(v);
                    parts.push(pkg !== null
                        ? `${label}: paquete $${(pkg * mult).toLocaleString('es-CO')} (mensualidad $${v.toLocaleString('es-CO')})`
                        : `${label}: $${v.toLocaleString('es-CO')} × ${monthCount} meses`);
                });
                const period = paymentType === 'twoSemesters' ? 'año (2 semestres)' : 'semestre';
                listLabel = `Precio ${period}: ${parts.join(' + ')} = <strong>$${expected.toLocaleString('es-CO')}</strong>`;
            } else {
                const monthly = window.getStudentMonthlyTotal ? window.getStudentMonthlyTotal(student) : Number(student.valor);
                const cursos = Number(student.valor2) > 0
                    ? ` (curso 1 $${Number(student.valor).toLocaleString('es-CO')} + curso 2 $${Number(student.valor2).toLocaleString('es-CO')})`
                    : '';
                listLabel = `Precio lista: $${monthly.toLocaleString('es-CO')}${cursos} × ${monthCount} mes(es) = <strong>$${expected.toLocaleString('es-CO')}</strong>`;
            }
            hint.innerHTML = promo
                ? `Precio lista: $${expected.toLocaleString('es-CO')} → con ${promo.name}: <strong>$${final.toLocaleString('es-CO')}</strong>`
                : listLabel;
        }
        if (typeof window.updatePaymentTotal === 'function') window.updatePaymentTotal();
    }

    populateBasePromoSelect() {
        const select = document.getElementById('basePromoSelect');
        if (!select) return;
        select.innerHTML = '<option value="">Sin promoción</option>' +
            this.getActivePromos('mensualidad').map(p =>
                `<option value="${p.id}">${this.promoLabel(p)}</option>`
            ).join('');
    }

    applyBasePromo() {
        const student = window.StudentManager?.students.get(window.currentStudentId);
        const monthCount = document.querySelectorAll('.month-checkbox:checked').length;
        this.autoFillBase(student, monthCount);
    }

    // "Abono / Pago parcial" checkbox: checked → unlock the amount so the
    // partial can be typed; unchecked → re-lock and restore the official price.
    onPartialToggle() {
        const input = document.getElementById('payAmountBase');
        const check = document.getElementById('partialPaymentCheck');
        if (!input || !check) return;
        if (check.checked) {
            input.readOnly = false;
            input.style.background = '';
            input.focus();
        } else {
            this.applyBasePromo();
            if (typeof window.updatePaymentTotal === 'function') window.updatePaymentTotal();
        }
    }

    // Validate amounts on submit and build the pricing metadata stored on the payment.
    // Returns { ok, error, meta }
    buildPricingMeta({ student, monthCount, baseAmount, matriculaChecked, matriculaAmount, certificadoChecked, certificadoAmount, otroChecked, otroConcepto, otroAmount }) {
        const meta = {
            validated: true,
            base: null,
            items: {},
            registeredByEmail: window.FirebaseData?.currentUser?.email || null
        };

        // --- Base tuition ---
        const expected = this.expectedBase(student, monthCount);
        const basePromoSelect = document.getElementById('basePromoSelect');
        const basePromo = basePromoSelect?.value ? this.promotions.get(basePromoSelect.value) : null;
        const partialCheck = document.getElementById('partialPaymentCheck');

        // Manual-amount year (price not defined yet): whatever was typed is the agreed value
        // and covers the month in full, unless "Abono / Pago parcial" is ticked. Stored as
        // unvalidated + manual so it can be reviewed later (window.isAgreedFullPayment).
        const manualYear = this.manualYearSelected();
        if (manualYear && baseAmount > 0) {
            meta.validated = false;
            meta.base = {
                listTotal: expected,
                valorMensual: window.getStudentMonthlyTotal ? window.getStudentMonthlyTotal(student) : Number(student?.valor) || 0,
                valorCurso1: Number(student?.valor) || 0,
                valorCurso2: Number(student?.valor2) || 0,
                paymentTypeAtValidation: this.currentPaymentType(),
                months: monthCount,
                charged: baseAmount,
                required: null,
                promoId: null,
                promoName: null,
                partial: !!partialCheck?.checked,
                manual: true,
                manualYear: manualYear
            };
        } else if (manualYear && !matriculaChecked && !certificadoChecked && !otroChecked &&
                   !document.getElementById('includeLibro')?.checked) {
            return { ok: false, error: `Escribe el valor que pagó (${manualYear} no tiene precio fijo todavía).` };
        } else if (expected !== null) {
            const required = this.promoPrice(expected, basePromo);
            meta.base = {
                listTotal: expected,
                valorMensual: window.getStudentMonthlyTotal ? window.getStudentMonthlyTotal(student) : Number(student.valor),
                valorCurso1: Number(student.valor) || 0,
                valorCurso2: Number(student.valor2) || 0,
                paymentTypeAtValidation: this.currentPaymentType(),
                months: monthCount,
                charged: baseAmount,
                required: required,
                promoId: basePromo?.id || null,
                promoName: basePromo?.name || null,
                partial: false
            };
            if (baseAmount < required) {
                const libroChecked = document.getElementById('includeLibro')?.checked || false;
                if (partialCheck?.checked) {
                    meta.base.partial = true;
                } else if (baseAmount > 0 || (!matriculaChecked && !certificadoChecked && !otroChecked && !libroChecked)) {
                    const promoTxt = basePromo ? ` (con ${basePromo.name})` : '';
                    return {
                        ok: false,
                        error: `El monto es menor al precio de lista${promoTxt}: se esperaba $${required.toLocaleString('es-CO')}. Seleccione una promoción válida o marque "Abono / Pago parcial".`
                    };
                }
            }
        } else if (baseAmount > 0) {
            meta.validated = false; // no valor configured — cannot validate
            meta.base = { listTotal: null, months: monthCount, charged: baseAmount, promoId: basePromo?.id || null, promoName: basePromo?.name || null, partial: false };
        }

        // --- Matrícula / Certificado ---
        for (const kind of ['matricula', 'certificado']) {
            const checked = kind === 'matricula' ? matriculaChecked : certificadoChecked;
            const charged = kind === 'matricula' ? matriculaAmount : certificadoAmount;
            if (!checked) continue;

            const listPrice = this.getListPrice(kind);
            const select = document.getElementById(kind === 'matricula' ? 'matriculaPromoSelect' : 'certificadoPromoSelect');
            const promo = select?.value ? this.promotions.get(select.value) : null;

            if (listPrice !== null) {
                const allowed = this.promoPrice(listPrice, promo);
                if (charged !== allowed) {
                    const label = kind === 'matricula' ? 'Matrícula' : 'Certificado';
                    return {
                        ok: false,
                        error: `El valor de ${label} ($${charged.toLocaleString('es-CO')}) no coincide con el precio oficial${promo ? ' con la promoción seleccionada' : ''} ($${allowed.toLocaleString('es-CO')}).`
                    };
                }
                meta.items[kind] = { listPrice, charged, promoId: promo?.id || null, promoName: promo?.name || null };
            } else {
                meta.validated = false;
                meta.items[kind] = { listPrice: null, charged, promoId: null, promoName: null };
            }
        }

        // --- Otro (free concept, always flagged for review) ---
        if (otroChecked && otroAmount > 0) {
            meta.items.otro = { concepto: otroConcepto, charged: otroAmount, freeEntry: true };
        }

        return { ok: true, meta };
    }

    // ============ ADMIN UI ============

    async showAdminModal() {
        if (!this.isPricingAdmin()) {
            window.showNotification('🚫 Solo administración puede gestionar precios y promociones', 'error');
            return;
        }
        await this.init(); // refresh

        const promoRows = Array.from(this.promotions.values())
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
            .map(p => `
                <tr style="border-bottom: 1px solid #e5e7eb; ${!p.active ? 'opacity: 0.5;' : ''}">
                    <td style="padding: 6px;">${p.name}</td>
                    <td style="padding: 6px;">${p.appliesTo}</td>
                    <td style="padding: 6px;">${p.type === 'gratis' ? 'Gratis' : p.type === 'porcentaje' ? `-${p.value}%` : '$' + Number(p.value).toLocaleString('es-CO')}</td>
                    <td style="padding: 6px; font-size: 0.75rem;">${p.validFrom || '—'} → ${p.validTo || '—'}</td>
                    <td style="padding: 6px;">
                        <button onclick="window.PricingManager.togglePromo('${p.id}')" class="btn btn-sm" style="background: ${p.active ? '#ef4444' : '#10b981'}; color: white; padding: 2px 8px; font-size: 0.75rem;">
                            ${p.active ? 'Desactivar' : 'Activar'}
                        </button>
                    </td>
                </tr>
            `).join('') || '<tr><td colspan="5" style="padding: 12px; text-align: center; color: #6b7280;">No hay promociones creadas</td></tr>';

        const html = `
            <div id="pricingAdminModal" style="position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 10000; display: flex; align-items: center; justify-content: center; padding: 1rem;">
                <div style="background: white; border-radius: 12px; max-width: 720px; width: 100%; max-height: 90vh; overflow-y: auto; padding: 1.5rem;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
                        <h3 style="margin: 0;">💲 Precios Oficiales y Promociones</h3>
                        <button onclick="document.getElementById('pricingAdminModal').remove()" style="background: none; border: none; font-size: 1.5rem; cursor: pointer;">✕</button>
                    </div>

                    <div style="background: #f0fdf4; border: 2px solid #22c55e; border-radius: 8px; padding: 1rem; margin-bottom: 1rem;">
                        <h4 style="margin: 0 0 0.75rem 0; color: #166534;">Precios de Lista</h4>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">
                            <div>
                                <label style="font-size: 0.875rem; font-weight: 500;">Matrícula</label>
                                <input type="number" id="plMatricula" value="${this.priceList.matricula || ''}" placeholder="Ej: 100000" min="0"
                                       style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                            </div>
                            <div>
                                <label style="font-size: 0.875rem; font-weight: 500;">Certificado</label>
                                <input type="number" id="plCertificado" value="${this.priceList.certificado || ''}" placeholder="Ej: 50000" min="0"
                                       style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                            </div>
                        </div>
                        <button onclick="window.PricingManager.savePrices()" class="btn" style="background: #16a34a; color: white; margin-top: 0.75rem; padding: 0.5rem 1rem;">
                            💾 Guardar Precios
                        </button>
                        <div style="font-size: 0.75rem; color: #6b7280; margin-top: 0.5rem;">
                            La mensualidad se valida contra el "valor" configurado en la ficha de cada estudiante.
                        </div>
                    </div>

                    <div style="background: #eff6ff; border: 2px solid #3b82f6; border-radius: 8px; padding: 1rem; margin-bottom: 1rem;">
                        <h4 style="margin: 0 0 0.5rem 0; color: #1e40af;">📅 Precios de Semestre (paquete oficial)</h4>
                        <div style="font-size: 0.8rem; color: #6b7280; margin-bottom: 0.75rem;">
                            Precio fijo del Semestre Académico según la mensualidad del curso.
                            Ej: mensualidad $200.000 → semestre $950.000; mensualidad $280.000 → semestre $1.150.000.
                            Cursos sin paquete se calculan como mensualidad × meses.
                        </div>
                        <table style="width: 100%; border-collapse: collapse; font-size: 0.875rem; margin-bottom: 0.75rem;">
                            <thead><tr style="background: #dbeafe; text-align: left;">
                                <th style="padding: 6px 8px;">Mensualidad</th><th style="padding: 6px 8px;">Precio Semestre</th><th style="padding: 6px 8px;"></th>
                            </tr></thead>
                            <tbody>
                                ${Object.entries(this.priceList.semesterPackages || {}).sort((a, b) => Number(a[0]) - Number(b[0])).map(([mensual, semestre]) => `
                                <tr style="border-bottom: 1px solid #e5e7eb;">
                                    <td style="padding: 6px 8px;">$${Number(mensual).toLocaleString('es-CO')}</td>
                                    <td style="padding: 6px 8px; font-weight: 600;">$${Number(semestre).toLocaleString('es-CO')}</td>
                                    <td style="padding: 6px 8px;">
                                        <button onclick="window.PricingManager.deleteSemesterPackage('${mensual}')" class="btn btn-sm" style="background:#dc2626;color:white;padding:2px 8px;font-size:0.7rem;">🗑</button>
                                    </td>
                                </tr>`).join('') || '<tr><td colspan="3" style="padding: 8px; color: #6b7280;">Sin paquetes configurados</td></tr>'}
                            </tbody>
                        </table>
                        <div style="display: grid; grid-template-columns: 1fr 1fr auto; gap: 0.75rem; align-items: end;">
                            <div>
                                <label style="font-size: 0.875rem; font-weight: 500;">Mensualidad ($)</label>
                                <input type="number" id="spMensual" placeholder="Ej: 200000" min="0"
                                       style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                            </div>
                            <div>
                                <label style="font-size: 0.875rem; font-weight: 500;">Precio Semestre ($)</label>
                                <input type="number" id="spSemestre" placeholder="Ej: 950000" min="0"
                                       style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                            </div>
                            <button onclick="window.PricingManager.saveSemesterPackage()" class="btn" style="background: #2563eb; color: white; padding: 0.5rem 1rem;">
                                💾 Guardar
                            </button>
                        </div>
                    </div>

                    <div style="background: #faf5ff; border: 2px solid #8b5cf6; border-radius: 8px; padding: 1rem; margin-bottom: 1rem;">
                        <h4 style="margin: 0 0 0.5rem 0; color: #6b21a8;">🎓 Tipos de Curso (mensualidad oficial)</h4>
                        <div style="font-size: 0.8rem; color: #6b7280; margin-bottom: 0.75rem;">
                            En la ficha del estudiante se elige el tipo de curso y la mensualidad oficial se pone sola.
                        </div>
                        <table style="width: 100%; border-collapse: collapse; font-size: 0.875rem; margin-bottom: 0.75rem;">
                            <thead><tr style="background: #ede9fe; text-align: left;">
                                <th style="padding: 6px 8px;">Curso</th><th style="padding: 6px 8px;">Mensualidad</th><th style="padding: 6px 8px;"></th>
                            </tr></thead>
                            <tbody>
                                ${Object.entries(this.priceList.cursoTipos || {}).sort((a, b) => (a[1].nombre || '').localeCompare(b[1].nombre || '')).map(([id, t]) => `
                                <tr style="border-bottom: 1px solid #e5e7eb;">
                                    <td style="padding: 6px 8px;">${t.nombre}</td>
                                    <td style="padding: 6px 8px; font-weight: 600;">$${(Number(t.mensual) || 0).toLocaleString('es-CO')}</td>
                                    <td style="padding: 6px 8px;">
                                        <button onclick="window.PricingManager.deleteCursoTipo('${id}')" class="btn btn-sm" style="background:#dc2626;color:white;padding:2px 8px;font-size:0.7rem;">🗑</button>
                                    </td>
                                </tr>`).join('') || '<tr><td colspan="3" style="padding: 8px; color: #6b7280;">Sin tipos configurados</td></tr>'}
                            </tbody>
                        </table>
                        <div style="display: grid; grid-template-columns: 2fr 1fr auto; gap: 0.75rem; align-items: end;">
                            <div>
                                <label style="font-size: 0.875rem; font-weight: 500;">Nombre del curso</label>
                                <input type="text" id="ctNombre" placeholder="Ej: Francés 2 días/semana"
                                       style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                            </div>
                            <div>
                                <label style="font-size: 0.875rem; font-weight: 500;">Mensualidad ($)</label>
                                <input type="number" id="ctMensual" placeholder="Ej: 200000" min="0"
                                       style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                            </div>
                            <button onclick="window.PricingManager.saveCursoTipo()" class="btn" style="background: #7c3aed; color: white; padding: 0.5rem 1rem;">
                                💾 Guardar
                            </button>
                        </div>
                    </div>

                    <div style="background: #fef3c7; border: 2px solid #f59e0b; border-radius: 8px; padding: 1rem; margin-bottom: 1rem;">
                        <h4 style="margin: 0 0 0.75rem 0; color: #92400e;">➕ Nueva Promoción</h4>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
                            <div style="grid-column: 1 / -1;">
                                <label style="font-size: 0.875rem;">Nombre (ej: "Matrícula gratis Julio 2026")</label>
                                <input type="text" id="promoName" style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                            </div>
                            <div>
                                <label style="font-size: 0.875rem;">Aplica a</label>
                                <select id="promoAppliesTo" style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                                    <option value="matricula">Matrícula</option>
                                    <option value="mensualidad">Mensualidad</option>
                                    <option value="certificado">Certificado</option>
                                    <option value="libro">Libro</option>
                                    <option value="cualquiera">Cualquiera</option>
                                </select>
                            </div>
                            <div>
                                <label style="font-size: 0.875rem;">Tipo de descuento</label>
                                <select id="promoType" onchange="document.getElementById('promoValueWrap').style.display = this.value === 'gratis' ? 'none' : 'block'" style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                                    <option value="gratis">Gratis (100%)</option>
                                    <option value="porcentaje">Porcentaje (%)</option>
                                    <option value="precio_fijo">Precio fijo ($)</option>
                                </select>
                            </div>
                            <div id="promoValueWrap" style="display: none;">
                                <label style="font-size: 0.875rem;">Valor (% o $)</label>
                                <input type="number" id="promoValue" min="0" style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                            </div>
                            <div>
                                <label style="font-size: 0.875rem;">Válida desde</label>
                                <input type="date" id="promoFrom" style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                            </div>
                            <div>
                                <label style="font-size: 0.875rem;">Válida hasta</label>
                                <input type="date" id="promoTo" style="width: 100%; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;">
                            </div>
                        </div>
                        <button onclick="window.PricingManager.savePromo()" class="btn" style="background: #d97706; color: white; margin-top: 0.75rem; padding: 0.5rem 1rem;">
                            ➕ Crear Promoción
                        </button>
                    </div>

                    <h4 style="margin: 0 0 0.5rem 0;">Promociones Existentes</h4>
                    <div style="overflow-x: auto;">
                        <table style="width: 100%; border-collapse: collapse; font-size: 0.875rem;">
                            <thead>
                                <tr style="background: #f3f4f6; text-align: left;">
                                    <th style="padding: 6px;">Nombre</th>
                                    <th style="padding: 6px;">Aplica a</th>
                                    <th style="padding: 6px;">Descuento</th>
                                    <th style="padding: 6px;">Vigencia</th>
                                    <th style="padding: 6px;"></th>
                                </tr>
                            </thead>
                            <tbody>${promoRows}</tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;

        document.getElementById('pricingAdminModal')?.remove();
        document.body.insertAdjacentHTML('beforeend', html);
    }

    async savePrices() {
        if (!this.isPricingAdmin()) return;
        try {
            const db = window.firebaseModules.database;
            const matricula = parseFloat(document.getElementById('plMatricula')?.value) || 0;
            const certificado = parseFloat(document.getElementById('plCertificado')?.value) || 0;

            await db.update(db.ref(window.FirebaseData.database, 'priceList'), {
                matricula,
                certificado,
                updatedAt: new Date().toISOString(),
                updatedBy: window.FirebaseData?.currentUser?.email || 'unknown'
            });

            this.priceList.matricula = matricula;
            this.priceList.certificado = certificado;

            if (typeof window.logAudit === 'function') {
                await window.logAudit('Precios actualizados', 'pricing', 'priceList',
                    `Matrícula: $${matricula.toLocaleString('es-CO')} | Certificado: $${certificado.toLocaleString('es-CO')}`,
                    { after: { matricula, certificado } });
            }
            window.showNotification('✅ Precios guardados', 'success');
        } catch (error) {
            console.error('❌ Error saving prices:', error);
            window.showNotification('❌ Error al guardar precios', 'error');
        }
    }

    async saveSemesterPackage() {
        if (!this.isPricingAdmin()) return;
        const mensual = parseInt(document.getElementById('spMensual')?.value) || 0;
        const semestre = parseInt(document.getElementById('spSemestre')?.value) || 0;
        if (mensual <= 0 || semestre <= 0) {
            window.showNotification('⚠️ Ingrese la mensualidad y el precio del semestre', 'warning');
            return;
        }
        try {
            const db = window.firebaseModules.database;
            await db.update(db.ref(window.FirebaseData.database, 'priceList/semesterPackages'), {
                [String(mensual)]: semestre
            });
            if (!this.priceList.semesterPackages) this.priceList.semesterPackages = {};
            this.priceList.semesterPackages[String(mensual)] = semestre;
            if (typeof window.logAudit === 'function') {
                await window.logAudit('Precio de semestre actualizado', 'pricing', 'semesterPackages',
                    `Mensualidad $${mensual.toLocaleString('es-CO')} → Semestre $${semestre.toLocaleString('es-CO')}`,
                    { after: { mensual, semestre } });
            }
            window.showNotification('✅ Precio de semestre guardado', 'success');
            this.showAdminModal();
        } catch (error) {
            console.error('❌ Error saving semester package:', error);
            window.showNotification('❌ Error al guardar el precio de semestre', 'error');
        }
    }

    async saveCursoTipo() {
        if (!this.isPricingAdmin()) return;
        const nombre = document.getElementById('ctNombre')?.value?.trim();
        const mensual = parseInt(document.getElementById('ctMensual')?.value) || 0;
        if (!nombre || mensual <= 0) {
            window.showNotification('⚠️ Ingrese el nombre del curso y la mensualidad', 'warning');
            return;
        }
        const id = nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || `curso-${Date.now()}`;
        try {
            const db = window.firebaseModules.database;
            await db.set(db.ref(window.FirebaseData.database, `priceList/cursoTipos/${id}`), { nombre, mensual });
            if (!this.priceList.cursoTipos) this.priceList.cursoTipos = {};
            this.priceList.cursoTipos[id] = { nombre, mensual };
            if (typeof window.logAudit === 'function') {
                await window.logAudit('Tipo de curso guardado', 'pricing', id,
                    `${nombre}: $${mensual.toLocaleString('es-CO')}/mes`, { after: { nombre, mensual } });
            }
            window.showNotification('✅ Tipo de curso guardado', 'success');
            this.showAdminModal();
        } catch (error) {
            console.error('❌ Error saving course type:', error);
            window.showNotification('❌ Error al guardar el tipo de curso', 'error');
        }
    }

    async deleteCursoTipo(id) {
        if (!this.isPricingAdmin()) return;
        const t = this.priceList.cursoTipos?.[id];
        if (!confirm(`¿Eliminar el tipo de curso "${t?.nombre || id}"? Los estudiantes que ya lo tienen conservan su valor.`)) return;
        try {
            const db = window.firebaseModules.database;
            await db.set(db.ref(window.FirebaseData.database, `priceList/cursoTipos/${id}`), null);
            if (this.priceList.cursoTipos) delete this.priceList.cursoTipos[id];
            if (typeof window.logAudit === 'function') {
                await window.logAudit('Tipo de curso eliminado', 'pricing', id, t?.nombre || id, {});
            }
            this.showAdminModal();
        } catch (error) {
            console.error('❌ Error deleting course type:', error);
        }
    }

    async deleteSemesterPackage(mensualKey) {
        if (!this.isPricingAdmin()) return;
        if (!confirm(`¿Eliminar el paquete de semestre para mensualidad $${Number(mensualKey).toLocaleString('es-CO')}?`)) return;
        try {
            const db = window.firebaseModules.database;
            await db.set(db.ref(window.FirebaseData.database, `priceList/semesterPackages/${mensualKey}`), null);
            if (this.priceList.semesterPackages) delete this.priceList.semesterPackages[mensualKey];
            if (typeof window.logAudit === 'function') {
                await window.logAudit('Precio de semestre eliminado', 'pricing', 'semesterPackages',
                    `Mensualidad $${Number(mensualKey).toLocaleString('es-CO')}`, {});
            }
            this.showAdminModal();
        } catch (error) {
            console.error('❌ Error deleting semester package:', error);
        }
    }

    async savePromo() {
        if (!this.isPricingAdmin()) return;
        const name = document.getElementById('promoName')?.value?.trim();
        const appliesTo = document.getElementById('promoAppliesTo')?.value;
        const type = document.getElementById('promoType')?.value;
        const value = parseFloat(document.getElementById('promoValue')?.value) || 0;
        const validFrom = document.getElementById('promoFrom')?.value || null;
        const validTo = document.getElementById('promoTo')?.value || null;

        if (!name) { window.showNotification('⚠️ Ingrese el nombre de la promoción', 'warning'); return; }
        if (type !== 'gratis' && value <= 0) { window.showNotification('⚠️ Ingrese el valor del descuento', 'warning'); return; }
        if (type === 'porcentaje' && value > 100) { window.showNotification('⚠️ El porcentaje no puede superar 100', 'warning'); return; }

        try {
            const db = window.firebaseModules.database;
            const id = `PROMO-${Date.now()}`;
            const promo = {
                name, appliesTo, type,
                value: type === 'gratis' ? 100 : value,
                validFrom, validTo,
                active: true,
                createdAt: new Date().toISOString(),
                createdBy: window.FirebaseData?.currentUser?.email || 'unknown'
            };
            await db.set(db.ref(window.FirebaseData.database, `promotions/${id}`), promo);
            this.promotions.set(id, { id, ...promo });

            if (typeof window.logAudit === 'function') {
                await window.logAudit('Promoción creada', 'pricing', id,
                    `${name} (${appliesTo}, ${type}${type !== 'gratis' ? ' ' + value : ''})`,
                    { after: promo });
            }
            window.showNotification('✅ Promoción creada', 'success');
            this.showAdminModal(); // re-render
        } catch (error) {
            console.error('❌ Error saving promo:', error);
            window.showNotification('❌ Error al crear promoción', 'error');
        }
    }

    async togglePromo(id) {
        if (!this.isPricingAdmin()) return;
        const promo = this.promotions.get(id);
        if (!promo) return;
        try {
            const db = window.firebaseModules.database;
            const newActive = !promo.active;
            await db.update(db.ref(window.FirebaseData.database, `promotions/${id}`), {
                active: newActive,
                updatedAt: new Date().toISOString(),
                updatedBy: window.FirebaseData?.currentUser?.email || 'unknown'
            });
            promo.active = newActive;

            if (typeof window.logAudit === 'function') {
                await window.logAudit(newActive ? 'Promoción activada' : 'Promoción desactivada', 'pricing', id, promo.name,
                    { after: { active: newActive } });
            }
            this.showAdminModal(); // re-render
        } catch (error) {
            console.error('❌ Error toggling promo:', error);
            window.showNotification('❌ Error al actualizar promoción', 'error');
        }
    }
}

window.PricingManager = new PricingManagerClass();
console.log('💲 Pricing module loaded');

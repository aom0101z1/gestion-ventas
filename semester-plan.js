/* ============================================================================
 * 🎓 semester-plan.js — qué es un pago de SEMESTRE (5 Dic 2026, fundador)
 *
 * "Agrega función para que el estudiante pueda pagar semestre completo o hasta
 *  3 contados con valores variables."
 *
 * PURE: no DOM, no Firebase. Same file in the browser (window.SemesterPlan) and in
 * Node (require('./semester-plan.js')) — like cobros-engine.js.
 *
 * THE RULE
 *   • Un semestre es UN acuerdo: total + hasta 3 contados, cada uno con su valor y
 *     su fecha. El primer contado es lo que entra hoy.
 *   • El plan viaja DENTRO del pago (`payment.semester`), así que se guarda en la
 *     misma escritura que la plata: no hay un plan sin pago ni un pago sin plan.
 *   • Cuenta lo ACUMULADO: en la fecha del contado N el estudiante debe llevar
 *     pagada la suma de los contados 1..N. Si paga de más o de menos, el saldo se
 *     corre solo; no hay que reescribir nada.
 *   • Sin devoluciones (fundador, 4 Dic): no se calcula consumo por mes.
 *   • Todo mes que toque el periodo del semestre (25 ene – 30 jun 2027 cubre enero
 *     a junio) queda cubierto: se muestra «Semestre», nunca «Parcial».
 *
 * STORAGE (no cambió): un pago de semestre se sigue guardando en un registro por
 *   mes (lo que leen la cobranza, TutorBox y los reportes), todos con el mismo
 *   `masterPaymentId`. Aquí se agrupan y se leen como UN pago. Los semestres
 *   viejos (sin `payment.semester`) se leen como «legacy»: cubren sus meses, sin
 *   plan ni fechas.
 * ========================================================================== */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.SemesterPlan = api;
    else if (root) root.SemesterPlan = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
                    'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const MAX_PARTS = 3;

    /** PaymentConfig.semesters (payments.js calls configure() with its own table at load). */
    let CONFIG = {};
    /** Dates that differ from the 2025–2026 pattern, for whoever loads this file WITHOUT payments.js
     *  (TutorBox Cloud Functions, scripts). Keep equal to PaymentConfig.semesters. 16 Dic 2026. */
    const BUILT_IN = { 2027: { semester1: { startDate: '2027-01-25', endDate: '2027-06-30' } } };

    // ── helpers ──────────────────────────────────────────────────────────
    const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
    const int = (v) => Math.round(num(v));
    const isoOf = (v) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
        if (!m) return '';
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
            ? `${m[1]}-${m[2]}-${m[3]}` : '';
    };
    const dayNum = (iso) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : NaN;
    };
    /** $1.150.000 (es-CO grouping, no ICU dependency). */
    function cop(n) {
        const r = int(n);
        return `${r < 0 ? '-' : ''}$${String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
    }
    /** '2027-03-01' → '1 mar 2027' */
    function fmtDate(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
        return m ? `${+m[3]} ${MES_CORTO[+m[2] - 1]} ${m[1]}` : String(iso || '');
    }
    /** '2027-03-01' → '1 de marzo de 2027' */
    function longDate(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
        return m ? `${+m[3]} de ${MONTHS[+m[2] - 1]} de ${m[1]}` : String(iso || '');
    }
    const toArray = (x) => {
        if (!x) return [];
        if (Array.isArray(x)) return x;
        if (typeof x.values === 'function' && !(x.constructor === Object)) return Array.from(x.values());
        return Object.values(x);
    };

    function configure(semesters) {
        CONFIG = semesters && typeof semesters === 'object' ? semesters : {};
        return api;
    }

    /** Every semester key the configuration knows, oldest first: ['2025-1', '2025-2', …]. */
    function keys() {
        const out = [];
        Object.keys(CONFIG).map(Number).sort((a, b) => a - b).forEach(y => {
            if (CONFIG[y].semester1) out.push(`${y}-1`);
            if (CONFIG[y].semester2) out.push(`${y}-2`);
        });
        return out;
    }

    /**
     * info('2027-1') → { key, year, num, name, start, end, months, recordMonths, cover, period }
     *   months        the months that get a payment record (PaymentConfig: febrero…junio)
     *   cover         every month the period touches, as 'year-monthIndex0' (2027-1 → enero…junio)
     *   period        '25 de enero a 30 de junio de 2027'
     * A year that is not configured falls back to the 2025–2026 pattern.
     */
    function info(key) {
        const m = /^(\d{4})-([12])$/.exec(String(key || ''));
        if (!m) return null;
        const year = +m[1], n = +m[2];
        const c = (CONFIG[year] && CONFIG[year]['semester' + n]) || (BUILT_IN[year] && BUILT_IN[year]['semester' + n]);
        const start = isoOf(c && c.startDate) || `${year}-${n === 1 ? '02-01' : '07-01'}`;
        const end = isoOf(c && c.endDate) || `${year}-${n === 1 ? '06-30' : '12-07'}`;
        const months = (c && Array.isArray(c.months) && c.months.length ? c.months
            : (n === 1 ? MONTHS.slice(1, 6) : MONTHS.slice(6, 11))).map(x => String(x).toLowerCase());
        const cover = [];
        const s = /^(\d{4})-(\d{2})/.exec(start), e = /^(\d{4})-(\d{2})/.exec(end);
        for (let a = +s[1] * 12 + (+s[2] - 1), z = +e[1] * 12 + (+e[2] - 1); a <= z; a++) {
            cover.push(`${Math.floor(a / 12)}-${a % 12}`);
        }
        const sm = +start.slice(5, 7) - 1, em = +end.slice(5, 7) - 1;
        return {
            key: `${year}-${n}`, year, num: n,
            name: (c && c.name) || `Semestre ${n} ${year}`,
            start, end, months,
            recordMonths: months.map(name => ({ month: name, year, monthIndex: MONTHS.indexOf(name) })),
            cover,
            period: `${+start.slice(8, 10)} de ${MONTHS[sm]} a ${+end.slice(8, 10)} de ${MONTHS[em]} de ${end.slice(0, 4)}`
        };
    }

    /** Which semester a payment record belongs to ('2027-1') or null when it is not a semester payment. */
    function keyOf(p) {
        if (!p) return null;
        if (p.semester && /^\d{4}-[12]$/.test(String(p.semester.key || ''))) return String(p.semester.key);
        const pt = p.paymentType;
        if (pt !== 'academicSemester' && pt !== 'twoSemesters') return null;
        if (pt === 'academicSemester') {
            const m = /Semestre\s+([12])\s+(\d{4})/i.exec(String(p.paymentPeriod || ''));
            if (m) return `${m[2]}-${m[1]}`;
        }
        const mi = MONTHS.indexOf(String(p.month || '').toLowerCase());
        const y = Number(p.year);
        if (mi < 0 || !(y > 2000)) return null;
        return `${y}-${mi <= 5 ? 1 : 2}`;
    }

    /** The tuition part of a record (baseAmount when present, like the rest of the CRM). */
    const tuitionOf = (p) => (p.baseAmount !== undefined && p.baseAmount !== null ? num(p.baseAmount) : num(p.amount));

    function cleanPlan(plan) {
        const out = toArray(plan).map((pt, i) => ({ n: i + 1, amount: int(pt && pt.amount), due: isoOf(pt && pt.due) }))
            .filter(pt => pt.amount > 0 && pt.due);
        return out.length ? out.map((pt, i) => ({ n: i + 1, amount: pt.amount, due: pt.due })) : null;
    }

    /**
     * buildIndex(payments) → { [studentId]: { [key]: sem } }
     *   sem = { key, studentId, info, groups, paid, total, plan }
     *   groups  one per REAL payment (records joined by masterPaymentId), oldest first:
     *           { id, date, tuition, amount, records, ids, methods, n, of, installment, invoiceNumber, declared }
     *   total / plan  from the newest payment that carries a plan; null on old semesters (legacy)
     * Cancelled records are skipped.
     */
    function buildIndex(payments) {
        const idx = {};
        toArray(payments).forEach(p => {
            if (!p || !p.studentId || p.status === 'cancelled') return;
            const key = keyOf(p);
            if (!key) return;
            const meta = info(key);
            if (!meta) return;
            const bySid = idx[p.studentId] || (idx[p.studentId] = {});
            const sem = bySid[key] || (bySid[key] = { key, studentId: p.studentId, info: meta, _g: {}, groups: [], paid: 0, total: null, plan: null });
            const gid = p.masterPaymentId || p.mixedGroupId || p.id || `?${Object.keys(sem._g).length}`;
            const g = sem._g[gid] || (sem._g[gid] = {
                id: gid, date: '', tuition: 0, amount: 0, records: 0, ids: [], methods: {},
                n: null, of: null, installment: null, invoiceNumber: null, declared: null
            });
            const t = tuitionOf(p);
            g.tuition += t;
            g.amount += num(p.amount);
            g.records++;
            if (p.id) g.ids.push(p.id);
            const d = String(p.date || '');
            if (d && (!g.date || d < g.date)) g.date = d;
            if (p.method) g.methods[p.method] = (g.methods[p.method] || 0) + num(p.amount);
            if (p.invoiceNumber && !g.invoiceNumber) g.invoiceNumber = p.invoiceNumber;
            if (p.installment && !g.installment) g.installment = String(p.installment);
            if (p.semester && typeof p.semester === 'object') {
                if (!g.declared && cleanPlan(p.semester.plan)) g.declared = p.semester;
                if (p.semester.n) g.n = int(p.semester.n);
                if (p.semester.of) g.of = int(p.semester.of);
            }
            sem.paid += t;
        });
        Object.keys(idx).forEach(sid => Object.keys(idx[sid]).forEach(key => {
            const sem = idx[sid][key];
            sem.groups = Object.keys(sem._g).map(k => sem._g[k])
                .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
            delete sem._g;
            for (let i = sem.groups.length - 1; i >= 0; i--) {
                const d = sem.groups[i].declared;
                if (d) { sem.plan = cleanPlan(d.plan); sem.total = int(d.total) || sem.plan.reduce((a, pt) => a + pt.amount, 0); break; }
            }
        }));
        return idx;
    }

    /**
     * evaluate(sem, todayIso) → the state of one semester of one student
     *   state   'pagado' | 'al_dia' | 'vencido' | 'legacy'
     *   parts   [{ n, amount, due, paid, pending, settled, overdue, daysLate }]
     *   next    first contado with something pending { n, amount (pending), due, daysTo }
     *   overdue { n, amount, since, daysLate } when a date passed without the accumulated amount
     */
    function evaluate(sem, todayIso) {
        const today = isoOf(todayIso);
        const meta = sem.info;
        const out = {
            key: sem.key, studentId: sem.studentId, name: meta.name, start: meta.start, end: meta.end, period: meta.period,
            cover: meta.cover, paid: int(sem.paid), payments: sem.groups.length, groups: sem.groups,
            total: null, balance: null, of: null, parts: [], next: null, overdue: null,
            state: 'legacy', legacy: true, legacyNote: ''
        };
        if (!sem.plan) {
            // old format: only what the old form wrote ('1/2' = cuota 1 de 2)
            let of = 1;
            sem.groups.forEach(g => {
                const m = /^(\d+)\s*\/\s*(\d+)$/.exec(String(g.installment || ''));
                if (m) of = Math.max(of, +m[2]);
            });
            if (of > 1 && sem.groups.length < of) {
                out.legacyNote = `Se registró en ${of} cuotas y solo hay ${sem.groups.length} pago${sem.groups.length === 1 ? '' : 's'}`;
            }
            out.of = of;
            return out;
        }
        out.legacy = false;
        out.total = int(sem.total);
        out.of = sem.plan.length;
        out.balance = Math.max(0, out.total - out.paid);
        const todayN = dayNum(today);
        let cum = 0;
        out.parts = sem.plan.map(pt => {
            const before = cum;
            cum += pt.amount;
            const paid = Math.max(0, Math.min(pt.amount, out.paid - before));
            const pending = pt.amount - paid;
            const late = pending > 0 && pt.due < today;
            return {
                n: pt.n, amount: pt.amount, due: pt.due, paid, pending, settled: pending <= 0,
                overdue: late, daysLate: late ? todayN - dayNum(pt.due) : 0
            };
        });
        // a plan that adds up to less than the total (should not happen): the rest rides on the last date
        if (cum < out.total && out.parts.length) {
            const last = out.parts[out.parts.length - 1];
            const extra = out.total - cum;
            const paidExtra = Math.max(0, Math.min(extra, out.paid - cum));
            last.amount += extra; last.paid += paidExtra; last.pending += extra - paidExtra;
            last.settled = last.pending <= 0;
            last.overdue = last.pending > 0 && last.due < today;
            last.daysLate = last.overdue ? todayN - dayNum(last.due) : 0;
        }
        const pend = out.parts.filter(pt => pt.pending > 0);
        if (pend.length) {
            const nx = pend[0];
            out.next = { n: nx.n, amount: nx.pending, due: nx.due, daysTo: dayNum(nx.due) - todayN };
        }
        const late = out.parts.filter(pt => pt.overdue);
        if (late.length) {
            out.overdue = {
                n: late[0].n, amount: late.reduce((a, pt) => a + pt.pending, 0),
                since: late[0].due, daysLate: late[0].daysLate
            };
        }
        out.state = out.balance <= 0 ? 'pagado' : (out.overdue ? 'vencido' : 'al_dia');
        return out;
    }

    /**
     * studentNow(idx, studentId, todayIso) → null when the student has no semester payment, else
     *   { all, covered, overdue, upcoming }
     *   covered   the semester whose period touches THIS month (the month needs no mensualidad)
     *   overdue   a semester with a contado past its date (whatever the month)
     *   upcoming  the semester with the nearest contado still to come
     */
    function studentNow(idx, studentId, todayIso) {
        const sems = idx && idx[studentId];
        if (!sems) return null;
        const today = isoOf(todayIso);
        if (!today) return null;
        const ym = `${+today.slice(0, 4)}-${+today.slice(5, 7) - 1}`;
        const res = { all: [], covered: null, overdue: null, upcoming: null };
        Object.keys(sems).sort().forEach(key => {
            const ev = evaluate(sems[key], today);
            res.all.push(ev);
            if (ev.cover.indexOf(ym) >= 0) res.covered = ev;
            if (ev.overdue && (!res.overdue || ev.overdue.since < res.overdue.overdue.since)) res.overdue = ev;
            if (!ev.overdue && ev.next && (!res.upcoming || ev.next.due < res.upcoming.next.due)) res.upcoming = ev;
        });
        return res;
    }

    /** The semester (un-evaluated) that covers a month for a student, or null. */
    function monthCover(idx, studentId, year, monthIndex) {
        const sems = idx && idx[studentId];
        if (!sems) return null;
        const ym = `${Number(year)}-${Number(monthIndex)}`;
        let hit = null;
        Object.keys(sems).forEach(key => { if (sems[key].info.cover.indexOf(ym) >= 0) hit = sems[key]; });
        return hit;
    }

    /** One line a person understands. */
    function describe(ev) {
        if (!ev) return '';
        if (ev.state === 'legacy') {
            return `${ev.name} · registrado ${cop(ev.paid)}${ev.legacyNote ? ` · ⚠️ ${ev.legacyNote}` : ''}`;
        }
        if (ev.state === 'pagado') return `${ev.name} · pago completo (${cop(ev.total)})`;
        const head = `${ev.name} · pagado ${cop(ev.paid)} de ${cop(ev.total)}`;
        if (ev.state === 'vencido') {
            const d = ev.overdue.daysLate;
            return `${head} · contado ${ev.overdue.n} VENCIDO hace ${d} día${d === 1 ? '' : 's'} (${cop(ev.overdue.amount)})`;
        }
        return `${head} · contado ${ev.next.n} (${cop(ev.next.amount)}) vence el ${fmtDate(ev.next.due)}`;
    }

    /** n integers that add up to `amount` (the pesos that do not divide go on the first). */
    function splitAmount(amount, n) {
        const total = int(amount);
        const count = Math.max(1, int(n));
        const each = Math.floor(total / count);
        const out = new Array(count).fill(each);
        out[0] += total - each * count;
        return out;
    }

    /**
     * buildPlan — the plan a NEW agreement declares (first payment of the semester, or the first
     * payment in the new format of a semester that already has old-format payments).
     *   o = { key, total, todayIso, today, future: [{ amount, due }], prior: { amount, date } | null }
     * → { ok: true, plan, total, of, n }  |  { ok: false, error }
     *   n = the contado TODAY's payment is (1, or 2 when there was a prior payment)
     */
    function buildPlan(o) {
        const fail = (error) => ({ ok: false, error });
        const meta = info(o && o.key);
        if (!meta) return fail('Elige el semestre.');
        const today = isoOf(o.todayIso);
        if (!today) return fail('Fecha de hoy inválida.');
        const total = int(o.total);
        if (!(total > 0)) return fail('Escribe el valor total del semestre.');
        const prior = o.prior && int(o.prior.amount) > 0
            ? { amount: int(o.prior.amount), due: isoOf(o.prior.date) || today } : null;
        const todayAmount = int(o.today);
        if (!(todayAmount > 0)) return fail('Escribe cuánto paga hoy.');
        const future = toArray(o.future).map(f => ({ amount: int(f && f.amount), due: isoOf(f && f.due) }));
        const parts = [];
        if (prior) parts.push({ amount: prior.amount, due: prior.due > today ? today : prior.due });
        const nToday = parts.length + 1;
        parts.push({ amount: todayAmount, due: today });
        if (parts.length + future.length > MAX_PARTS) return fail(`Un semestre se paga máximo en ${MAX_PARTS} contados.`);
        let last = today;
        for (let i = 0; i < future.length; i++) {
            const f = future[i], n = parts.length + 1;
            if (!(f.amount > 0)) return fail(`Escribe el valor del contado ${n}.`);
            if (!f.due) return fail(`Escribe la fecha del contado ${n}.`);
            if (f.due <= last) {
                return fail(last === today
                    ? `La fecha del contado ${n} debe ser después de hoy.`
                    : `La fecha del contado ${n} debe ser después de la del contado ${n - 1} (${fmtDate(last)}).`);
            }
            if (f.due > meta.end) return fail(`El contado ${n} debe pagarse antes de que termine el semestre (${fmtDate(meta.end)}).`);
            parts.push({ amount: f.amount, due: f.due });
            last = f.due;
        }
        const sum = parts.reduce((a, pt) => a + pt.amount, 0);
        if (sum !== total) {
            const diff = total - sum;
            return fail(`Los contados suman ${cop(sum)} y el semestre vale ${cop(total)}: ${diff > 0 ? 'faltan' : 'sobran'} ${cop(Math.abs(diff))}.`);
        }
        return { ok: true, total, of: parts.length, n: nToday, plan: parts.map((pt, i) => ({ n: i + 1, amount: pt.amount, due: pt.due })) };
    }

    /**
     * checkNext — a payment on a semester that ALREADY has a plan.
     *   ev = evaluate(sem, today) · amount = tuition paid today
     * → { ok: true, n, of, after }  (after = the state once this payment is in)  |  { ok: false, error }
     */
    function checkNext(sem, amount, todayIso) {
        const fail = (error) => ({ ok: false, error });
        const ev = evaluate(sem, todayIso);
        if (ev.legacy) return fail('Este semestre no tiene plan de contados.');
        if (ev.balance <= 0) return fail(`${ev.name} ya está pago completo (${cop(ev.total)}): no hay saldo por cobrar.`);
        const a = int(amount);
        if (!(a > 0)) return fail('Escribe cuánto paga hoy.');
        if (a > ev.balance) return fail(`Paga ${cop(a)} y el saldo del semestre es ${cop(ev.balance)}: revisa el valor.`);
        const after = evaluate(Object.assign({}, sem, { paid: sem.paid + a }), todayIso);
        // the contado this payment is: the last one it completes, else the one it adds to
        let n = ev.next ? ev.next.n : ev.of;
        after.parts.forEach((pt, i) => { if (pt.settled && !ev.parts[i].settled) n = pt.n; });
        return { ok: true, n, of: ev.of, before: ev, after };
    }

    /**
     * buildRecords — the payment records of ONE semester payment (one per month and per way of
     * paying), ready for a single multi-path write. Sum of `amount` = what entered; sum of
     * `baseAmount` = the tuition of this payment.
     *   o = { ts, key, studentId, date, registeredBy, notes, tuition,
     *         semester: { total, of, n, plan },
     *         money: [{ method, bank, amount, cesantiasFondo }],     // 1 entry, or 2 for «Mixto»
     *         items: { total, lineItems, matriculaAmount, certificadoAmount, otroConcepto, otroAmount },
     *         pricing }
     * → { ok, error } | { ok: true, masterPaymentId, mixedGroupId, records, totalAmount }
     */
    function buildRecords(o) {
        const fail = (error) => ({ ok: false, error });
        const meta = info(o && o.key);
        if (!meta) return fail('Semestre inválido.');
        const tuition = int(o.tuition);
        const items = o.items || {};
        const itemsTotal = int(items.total);
        const money = toArray(o.money).map(m => ({
            method: String(m.method || ''), bank: m.bank || '', amount: int(m.amount), cesantiasFondo: m.cesantiasFondo || ''
        })).filter(m => m.amount > 0 && m.method);
        if (!(tuition > 0)) return fail('El pago de semestre no tiene valor de matrícula académica (mensualidad).');
        if (!money.length) return fail('Falta el método de pago.');
        const entered = money.reduce((a, m) => a + m.amount, 0);
        if (entered !== tuition + itemsTotal) {
            return fail(`Lo que entra (${cop(entered)}) no coincide con el total del pago (${cop(tuition + itemsTotal)}).`);
        }
        const sem = o.semester || {};
        const plan = cleanPlan(sem.plan);
        if (!plan) return fail('Falta el plan del semestre.');
        const ts = int(o.ts) || Date.now();
        const masterPaymentId = `PAY-MULTI-${ts}`;
        const mixedGroupId = money.length > 1 ? `MIXED-${ts}` : null;
        const semester = { key: meta.key, total: int(sem.total), of: int(sem.of) || plan.length, n: int(sem.n) || 1, paid: tuition, plan };

        // The items (matrícula, libro…) are taken from the transfer first, then from the rest.
        let itemsLeft = itemsTotal;
        const order = money.map((m, i) => i).sort((a, b) =>
            (money[a].method === 'Transferencia' ? 0 : 1) - (money[b].method === 'Transferencia' ? 0 : 1) || a - b);
        const itemShare = new Array(money.length).fill(0);
        order.forEach(i => { const take = Math.min(itemsLeft, money[i].amount); itemShare[i] = take; itemsLeft -= take; });
        const carrier = itemsTotal > 0 ? order[0] : -1; // the way of paying whose first record shows the items

        const records = [];
        let seq = 0;
        money.forEach((m, i) => {
            const tuitionShare = m.amount - itemShare[i];
            const months = tuitionShare > 0 ? meta.recordMonths : meta.recordMonths.slice(0, 1);
            const split = tuitionShare > 0 ? splitAmount(tuitionShare, months.length) : [0];
            months.forEach((mo, k) => {
                const first = k === 0;
                const rec = {
                    id: `PAY-${ts + seq}-${mo.month}`,
                    masterPaymentId,
                    studentId: o.studentId,
                    amount: split[k] + (first ? itemShare[i] : 0),
                    baseAmount: split[k],
                    method: m.method,
                    bank: m.bank || '',
                    month: mo.month,
                    year: mo.year,
                    date: o.date,
                    registeredBy: o.registeredBy || null,
                    notes: (mixedGroupId ? `[Pago Mixto - ${m.method}${m.method === 'Transferencia' && m.bank ? ' ' + m.bank : ''}] ` : '') + (o.notes || ''),
                    paymentType: 'academicSemester',
                    paymentPeriod: meta.name,
                    installment: `${semester.n}/${semester.of}`,
                    totalInstallments: semester.of,
                    semester,
                    pricing: o.pricing || null
                };
                if (m.method === 'Cesantías') { rec.cesantiasStatus = 'pending'; rec.cesantiasFondo = m.cesantiasFondo || 'Otro'; }
                if (mixedGroupId) rec.mixedGroupId = mixedGroupId;
                if (first && i === carrier) {
                    rec.lineItems = Array.isArray(items.lineItems) ? items.lineItems : [];
                    rec.matriculaAmount = int(items.matriculaAmount);
                    rec.certificadoAmount = int(items.certificadoAmount);
                    rec.otroConcepto = items.otroConcepto || '';
                    rec.otroAmount = int(items.otroAmount);
                }
                records.push(rec);
                seq++;
            });
        });
        return { ok: true, masterPaymentId, mixedGroupId, records, totalAmount: entered, semester };
    }

    /**
     * The words of the receipt for one semester payment.
     *   after = the state once the payment is in (evaluate) · n / of = this contado
     * → { description, note }
     */
    function invoiceTexts(after, n, of) {
        const head = `${after.name} (${after.period})`;
        if (of <= 1) return { description: `${head} · pago completo`, note: '' };
        let note = `Semestre en ${of} contados · total ${cop(after.total)} · pagado ${cop(after.paid)}`;
        if (after.balance <= 0) note += ' · semestre pago completo';
        else if (after.next) note += ` · saldo ${cop(after.balance)} · próximo contado: ${cop(after.next.amount)} el ${longDate(after.next.due)}`;
        else note += ` · saldo ${cop(after.balance)}`;
        return { description: `${head} · contado ${n} de ${of}`, note };
    }

    const api = {
        MONTHS, MAX_PARTS,
        configure, keys, info, keyOf, tuitionOf,
        buildIndex, evaluate, studentNow, monthCover, describe,
        splitAmount, buildPlan, checkNext, buildRecords, invoiceTexts,
        cop, fmtDate, longDate
    };
    return api;
});

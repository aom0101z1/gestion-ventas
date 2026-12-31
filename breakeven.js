// breakeven.js — 📊 Punto de equilibrio (28 Dic 2026, fundador)
// Análisis del negocio SOLO para admin@ciudadbilingue.com: ingresos reales (caja y por mes de
// clase), estudiantes que entran / salen / cuánto duran, horas dictadas, costo de profesores
// (con la tarifa de cada ficha), costos fijos, lo que cuesta y lo que trae Felipe, y el punto
// de equilibrio.
//
// Datos (solo lectura): payments, students, grupos2, teachers, expenses.
// Lo que el fundador escribe (arriendo, servicios, otros ingresos, horas, pagos y días de
// Felipe…) se guarda en ownerAnalysis/breakeven (regla: solo admin@ lee y escribe) y, como
// copia, en este navegador. NINGÚN valor de sueldos va en este código: el repositorio es público.
// El cálculo es una función pura: window.BreakEven.compute(data, cfg) (se prueba con node).
(function () {
    'use strict';

    const OWNER = 'admin@ciudadbilingue.com';
    const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const MES3 = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const LS_KEY = 'cb_breakeven_cfg_v1';
    const LS_SYNC = 'cb_breakeven_sync_v1';     // 'ok' = lo de este navegador ya está en la nube
    const CFG_PATH = 'ownerAnalysis/breakeven';
    // fila · etiqueta · categorías de Finanzas (gastos del negocio) que la alimentan cuando no se escribe nada
    const FIXED = [
        ['arriendo', 'Arriendo', /^arriendo( local)?$/],
        // 28 Dic 2026 (fundador): «servicios» incluye agua, luz, internet, celulares, dominios, Google, Claude, nube y correos; el aseo va aparte
        ['servicios', 'Servicios y plataformas (agua, luz, internet, celulares, dominios, nube, correos)', /^((internet|celulares|luz|agua) negocio|tecnologia|dominios)$/],
        ['aseo', 'Aseo (limpieza y utensilios)', /^aseo elementos$/],
        ['admin', 'Recepción / administración', /^angelica$/],
        ['marketing', 'Publicidad', /^marketing$/],
        ['otros', 'Otros gastos generales', /^(mantenimiento|papeleria|materiales|otros negocio|otros|uber business|plantas negocio)$/],
    ];
    const MONTH_MAPS = ['otherIncome', 'extraHours', 'g3', 'g2', 'hoursReal', 'teacherPaid'];
    const SEMESTER_TYPES = ['academicSemester', 'semester', 'annual'];

    const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
    const hasVal = (v) => v !== undefined && v !== null && v !== '';
    const norm = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const ymKey = (y, m) => y + '-' + String(m + 1).padStart(2, '0');
    const valid = (p) => p && !p.cancelledAt && p.status !== 'cancelled' && p.status !== 'anulado';
    const isSchoolStudent = (s) => s && !['Prueba', 'Compañia', 'Escuela'].includes(s.modalidad);
    // Firebase devuelve como lista los objetos con llaves 0,1,2…: siempre se leen como objeto
    const toObj = (v) => {
        const o = {};
        if (v && typeof v === 'object') Object.keys(v).forEach(k => { if (v[k] !== null && v[k] !== undefined) o[k] = v[k]; });
        return o;
    };

    function defaultCfg(year) {
        return {
            year: year,
            rate: 0,               // 0 = la tarifa por hora de la ficha de cada profesor
            h3: 24, h2: 16,
            fixed: {},             // fixed[fila][m] = valor del mes (vacío = lo registrado en Finanzas)
            otherIncome: {},       // otros ingresos por mes (COATS, convenios…)
            extraHours: {},        // horas dictadas para esos otros ingresos
            g3: {}, g2: {},        // grupos por mes (vacío = estimado)
            hoursReal: {}, teacherPaid: {},         // horas reales de la escuela (vacío = grupos × horas)
            felipe: { a: { day: 0, per: 0 }, b: { day: 0, per: 0 }, changeMonth: 7, startMonth: 1, days: {} },  // los valores los escribe el fundador; no van en el código
        };
    }

    function normalizeCfg(saved, year) {
        const d = defaultCfg(year);
        const s = toObj(saved);
        const c = Object.assign({}, d, s, { year: year });
        MONTH_MAPS.forEach(k => { c[k] = toObj(s[k]); });
        const sf = toObj(s.fixed);
        c.fixed = {};
        FIXED.forEach(f => { c.fixed[f[0]] = toObj(sf[f[0]]); });
        const f = toObj(s.felipe);
        c.felipe = {
            a: Object.assign({}, d.felipe.a, toObj(f.a)),
            b: Object.assign({}, d.felipe.b, toObj(f.b)),
            changeMonth: hasVal(f.changeMonth) ? num(f.changeMonth) : d.felipe.changeMonth,
            startMonth: hasVal(f.startMonth) ? num(f.startMonth) : d.felipe.startMonth,
            days: toObj(f.days),
        };
        return c;
    }

    // lo escrito en este navegador (l) encima de lo de la nube (c); un valor igual al de fábrica (d) no pisa nada
    function mergeOver(c, l, d) {
        const out = toObj(c);
        const lo = toObj(l);
        Object.keys(lo).forEach(k => {
            const lv = lo[k];
            const dv = d ? d[k] : undefined;
            if (lv && typeof lv === 'object') out[k] = mergeOver(out[k], lv, (dv && typeof dv === 'object') ? dv : null);
            else if (hasVal(lv) && lv !== dv) out[k] = lv;
        });
        return out;
    }

    // Lunes a sábado del mes
    function workDays(year, m) {
        let n = 0; const d = new Date(year, m, 1);
        while (d.getMonth() === m) { if (d.getDay() !== 0) n++; d.setDate(d.getDate() + 1); }
        return n;
    }

    // ───────────────────────── cálculo (puro) ─────────────────────────
    function compute(data, cfg) {
        const Y = cfg.year;
        const students = data.students || {};
        const groups = data.grupos2 || {};
        const pays = Object.values(data.payments || {}).filter(valid);
        const h3 = num(cfg.h3), h2 = num(cfg.h2);

        // profesores: tarifa de cada ficha
        const tById = {}, tByUid = {}, tByName = {};
        const tRates = [];
        Object.entries(data.teachers || {}).forEach(([id, t]) => {
            if (!t) return;
            tById[id] = t; if (t.id) tById[t.id] = t;
            if (t.tutorboxUid) tByUid[t.tutorboxUid] = t;
            const n = norm(t.name);
            if (n && (!tByName[n] || num(t.hourlyRate) > 0)) tByName[n] = t;
            if (t.status === 'active' && num(t.hourlyRate) > 0) tRates.push(num(t.hourlyRate));
        });
        const avgRate = tRates.length ? Math.round(tRates.reduce((a, b) => a + b, 0) / tRates.length) : 18000;
        const single = num(cfg.rate) > 0 ? num(cfg.rate) : 0;

        const groupDays = {}, groupRate = {};
        Object.values(groups).forEach(g => {
            if (!g || g.groupId == null) return;
            const id = String(g.groupId);
            groupDays[id] = (g.days || []).length;
            const tid = String(g.teacherId || '');
            const t = tById[tid] || (tid.indexOf('tbx:') === 0 ? tByUid[tid.slice(4)] : null) || tByName[norm(g.teacherName)];
            if (t && num(t.hourlyRate) > 0) groupRate[id] = num(t.hourlyRate);
        });
        const groupType = (g) => {
            if (!g) return 0;
            if (groupDays[g] != null) return groupDays[g] >= 3 ? 3 : 2;
            return 2; // nombres antiguos (GSAT…): sábados
        };
        const studentType = (sid) => { const st = students[sid]; return groupType(st && st.grupo ? String(st.grupo) : ''); };

        // gastos del negocio registrados en Finanzas, por fila y mes (se usan cuando no se escribe nada)
        const expDef = {};
        Object.values(data.expenses || {}).forEach(e => {
            if (!e || e.type === 'personal') return;
            const d = String(e.date || '');
            if (d.slice(0, 4) !== String(Y)) return;
            const c = norm(e.category);
            const f = FIXED.find(x => x[2].test(c));
            if (!f) return;
            const m = Number(d.slice(5, 7)) - 1;
            const o = (expDef[f[0]] = expDef[f[0]] || {});
            o[m] = (o[m] || 0) + num(e.amount);
        });

        // meses de clase pagados por estudiante (todos los años) + dinero
        const act = {};          // 'YYYY-MM' -> Set(studentId)
        const accr = {};         // 'YYYY-MM' -> pensión de ese mes de clase
        const paidTotal = {};    // studentId -> total pagado (todo)
        const cash = Array.from({ length: 12 }, () => ({ total: 0, pension: 0, adelanto: 0, matricula: 0, otros: 0, efectivo: 0, n: 0 }));
        const byType = { 3: { sum: 0, sm: new Set() }, 2: { sum: 0, sm: new Set() } };
        let semAccr = 0;
        pays.forEach(p => {
            const amount = num(p.amount);
            const mi = MES.indexOf(String(p.month || '').toLowerCase().trim());
            let extra = 0;
            if (mi < 0) extra = amount;
            else extra = Math.min(amount, num(p.matriculaAmount) + num(p.certificadoAmount) + num(p.otroAmount));
            const matricula = mi < 0 ? amount : Math.min(extra, num(p.matriculaAmount));
            const tuition = amount - extra;
            paidTotal[p.studentId] = (paidTotal[p.studentId] || 0) + amount;
            if (mi >= 0 && tuition > 0) {
                const k = ymKey(num(p.year), mi);
                (act[k] = act[k] || new Set()).add(p.studentId);
                accr[k] = (accr[k] || 0) + tuition;
                if (num(p.year) === Y) {
                    if (SEMESTER_TYPES.indexOf(p.paymentType) >= 0) semAccr += tuition;
                    const ty = studentType(p.studentId);
                    if (byType[ty]) { byType[ty].sum += tuition; byType[ty].sm.add(p.studentId + '|' + k); }
                }
            }
            const d = String(p.date || '');
            if (d.slice(0, 4) === String(Y)) {
                const c = cash[Number(d.slice(5, 7)) - 1];
                if (!c) return;
                c.total += amount; c.n += 1; c.matricula += matricula; c.otros += extra - matricula;
                if (/efectivo/i.test(String(p.method || ''))) c.efectivo += amount;
                if (mi >= 0 && num(p.year) > Y) c.adelanto += tuition; else c.pension += tuition;
            }
        });

        const allKeys = Object.keys(act).sort();
        const firstMonth = {}, lastMonth = {};
        allKeys.forEach(k => act[k].forEach(s => { if (!firstMonth[s]) firstMonth[s] = k; lastMonth[s] = k; }));

        // meses con clases en el año: los que tienen al menos 20 % del mes más lleno
        const sizes = MES.map((_, m) => (act[ymKey(Y, m)] || new Set()).size);
        const maxSize = Math.max.apply(null, sizes.concat([1]));
        const classMonth = sizes.map(n => n >= Math.max(5, maxSize * 0.2));

        const createdIn = {};  // m -> estudiantes de la escuela creados ese mes del año, con al menos un pago
        Object.values(students).forEach(s => {
            const c = String(s.createdAt || '');
            if (c.slice(0, 4) !== String(Y) || !isSchoolStudent(s) || !paidTotal[s.id]) return;
            const m = Number(c.slice(5, 7)) - 1;
            (createdIn[m] = createdIn[m] || []).push(s.id);
        });

        const F = cfg.felipe || {};
        const fx = cfg.fixed || {};
        const months = [];
        let prev = null;
        for (let m = 0; m < 12; m++) {
            const k = ymKey(Y, m);
            const a = act[k] || new Set();
            const row = { m: m, key: k, hasClass: classMonth[m], active: a.size, accrued: accr[k] || 0, cash: cash[m] };
            // entran / salen (contra el mes de clases anterior)
            row.nuevos = 0; row.regresan = 0; row.salen = 0; row.salenDef = 0; row.venian = 0; row.churn = null;
            if (row.hasClass) {
                a.forEach(s => {
                    if (prev && prev.set.has(s)) return;
                    if (firstMonth[s] === k) {
                        const st = students[s];
                        if (!prev && st && String(st.createdAt || '').slice(0, 4) < String(Y)) row.venian++; else row.nuevos++;
                    } else row.regresan++;
                });
                if (prev) {
                    prev.set.forEach(s => { if (!a.has(s)) { row.salen++; if (lastMonth[s] === prev.key) row.salenDef++; } });
                    row.churn = prev.set.size ? row.salen / prev.set.size : null;
                }
                prev = { set: a, key: k };
            }
            // grupos, horas y profesores
            const gs = {};
            if (row.hasClass) a.forEach(s => { const st = students[s]; const g = st && st.grupo ? String(st.grupo) : ''; if (g) gs[g] = (gs[g] || 0) + 1; });
            const names = Object.keys(gs);
            let hEst = 0, cEst = 0;
            row.g3est = 0; row.g2est = 0;
            names.forEach(g => {
                const is3 = groupType(g) === 3;
                if (is3) row.g3est++; else row.g2est++;
                const h = is3 ? h3 : h2;
                hEst += h; cEst += h * (single || groupRate[g] || avgRate);
            });
            const rAvg = hEst ? cEst / hEst : (single || avgRate);
            const ov3 = cfg.g3 && cfg.g3[m], ov2 = cfg.g2 && cfg.g2[m];
            row.g3 = hasVal(ov3) ? num(ov3) : row.g3est;
            row.g2 = hasVal(ov2) ? num(ov2) : row.g2est;
            row.groups = row.g3 + row.g2;
            row.hoursEst = row.g3 * h3 + row.g2 * h2;
            const hr = cfg.hoursReal && cfg.hoursReal[m];
            row.hoursIsReal = hasVal(hr);
            row.hoursSchool = row.hoursIsReal ? num(hr) : row.hoursEst;
            row.extraHours = num(cfg.extraHours && cfg.extraHours[m]);
            row.hours = row.hoursSchool + row.extraHours;
            row.teacherSchool = row.hoursSchool * rAvg;
            row.teacherExtra = row.extraHours * (single || avgRate);
            const tp = cfg.teacherPaid && cfg.teacherPaid[m];   // pago real del mes, si se sabe
            row.teacherIsReal = hasVal(tp);
            if (row.teacherIsReal) { row.teacherExtra = Math.min(row.teacherExtra, num(tp)); row.teacherSchool = num(tp) - row.teacherExtra; }
            row.teacherCost = row.teacherSchool + row.teacherExtra;
            row.perGroup = row.groups ? a.size / row.groups : 0;
            // Felipe
            const ids = createdIn[m] || [];
            const works = m >= num(F.startMonth);
            const sch = m >= num(F.changeMonth) ? (F.b || {}) : (F.a || {});
            const dOv = F.days && F.days[m];
            row.fDays = !works ? 0 : (hasVal(dOv) ? num(dOv) : workDays(Y, m));
            row.fNew = ids.length;
            row.fDayCost = row.fDays * num(sch.day);
            row.fComm = works ? row.fNew * num(sch.per) : 0;
            row.fCost = row.fDayCost + row.fComm;
            row.fBrought = ids.reduce((t, id) => t + (paidTotal[id] || 0), 0);
            row.fStill = ids.filter(id => lastMonth[id] && lastMonth[id] >= ymKey(Y, 10)).length;
            // costos fijos (lo escrito; si no, lo registrado en Finanzas) y otros ingresos
            row.fixed = 0; row.fixedTyped = false;
            FIXED.forEach(f => {
                const typed = fx[f[0]] && fx[f[0]][m];
                if (hasVal(typed)) { row.fixed += num(typed); row.fixedTyped = true; }
                else row.fixed += num(expDef[f[0]] && expDef[f[0]][m]);
            });
            const rentTyped = fx.arriendo && fx.arriendo[m];
            row.rentMissing = row.hasClass && !hasVal(rentTyped) && !(expDef.arriendo && expDef.arriendo[m]);
            row.other = num(cfg.otherIncome && cfg.otherIncome[m]);
            // resultado (por mes de clase)
            row.income = row.accrued + row.cash.matricula + row.cash.otros + row.other;
            row.costs = row.teacherCost + row.fCost + row.fixed;
            row.result = row.income - row.costs;
            row.arpu = a.size ? row.accrued / a.size : 0;
            // equilibrio de la escuela sola: sin contar lo que dejan los otros ingresos (COATS puede no repetirse)
            row.breakeven = (row.hasClass && row.arpu) ? Math.ceil((row.teacherSchool + row.fDayCost + row.fixed) / row.arpu) : null;
            months.push(row);
        }

        // permanencia: estudiantes con algún mes de clase pagado en el año
        const yearKeys = MES.map((_, m) => ymKey(Y, m)).filter((k, m) => classMonth[m]);
        const tenure = {};
        const yearStudents = new Set();
        yearKeys.forEach(k => (act[k] || new Set()).forEach(s => yearStudents.add(s)));
        const tenList = [];
        yearStudents.forEach(s => { const n = yearKeys.filter(k => act[k] && act[k].has(s)).length; tenure[n] = (tenure[n] || 0) + 1; tenList.push(n); });
        tenList.sort((a, b) => a - b);
        const tenAvg = tenList.length ? tenList.reduce((a, b) => a + b, 0) / tenList.length : 0;
        const tenMed = tenList.length ? tenList[Math.floor(tenList.length / 2)] : 0;
        // retención del primer mes de clases
        const cohort = [];
        if (yearKeys.length) {
            const base = act[yearKeys[0]] || new Set();
            yearKeys.forEach(k => { let n = 0; base.forEach(s => { if (act[k] && act[k].has(s)) n++; }); cohort.push({ key: k, n: n, pct: base.size ? n / base.size : 0 }); });
        }
        // renovación: de los activos el último mes de clases, cuántos ya pagaron algo del año siguiente
        let renew = null;
        if (yearKeys.length) {
            const lastSet = act[yearKeys[yearKeys.length - 1]] || new Set();
            let n = 0; lastSet.forEach(s => { if (lastMonth[s] > ymKey(Y, 11)) n++; });
            renew = { base: lastSet.size, n: n };
        }

        const cm = months.filter(r => r.hasClass);
        const sum = (f, list) => (list || months).reduce((t, r) => t + f(r), 0);
        const avgActive = cm.length ? sum(r => r.active, cm) / cm.length : 0;
        const tot = {
            cash: sum(r => r.cash.total), cashAdelanto: sum(r => r.cash.adelanto), cashMatricula: sum(r => r.cash.matricula), cashOtros: sum(r => r.cash.otros), cashEfectivo: sum(r => r.cash.efectivo),
            accrued: sum(r => r.accrued), other: sum(r => r.other), income: sum(r => r.income),
            hours: sum(r => r.hours), hoursSchool: sum(r => r.hoursSchool), extraHours: sum(r => r.extraHours),
            teacherCost: sum(r => r.teacherCost), teacherSchool: sum(r => r.teacherSchool), teacherExtra: sum(r => r.teacherExtra),
            fCost: sum(r => r.fCost), fDayCost: sum(r => r.fDayCost), fComm: sum(r => r.fComm),
            fNew: sum(r => r.fNew), fBrought: sum(r => r.fBrought), fStill: sum(r => r.fStill), fDays: sum(r => r.fDays),
            fixed: sum(r => r.fixed), costs: sum(r => r.costs), result: sum(r => r.result),
            nuevos: sum(r => r.nuevos), regresan: sum(r => r.regresan), salen: sum(r => r.salen), salenDef: sum(r => r.salenDef),
            avgActive: avgActive, classMonths: cm.length, students: yearStudents.size,
            rentMissing: months.filter(r => r.rentMissing).map(r => r.m),
        };
        tot.arpu = sum(r => r.active, cm) ? sum(r => r.accrued, cm) / sum(r => r.active, cm) : 0;
        tot.arpu3 = byType[3].sm.size ? byType[3].sum / byType[3].sm.size : 0;
        tot.arpu2 = byType[2].sm.size ? byType[2].sum / byType[2].sm.size : 0;
        const churns = cm.filter(r => r.churn !== null).map(r => r.churn);
        tot.churn = churns.length ? churns.reduce((a, b) => a + b, 0) / churns.length : 0;
        tot.ltv = tot.arpu * tenAvg;
        tot.revPerHour = tot.hoursSchool ? tot.accrued / tot.hoursSchool : 0;
        tot.rateAvg = tot.hours ? tot.teacherCost / tot.hours : (single || avgRate);
        tot.perGroup = sum(r => r.groups, cm) ? sum(r => r.active, cm) / sum(r => r.groups, cm) : 0;
        tot.semShare = tot.accrued ? semAccr / tot.accrued : 0;
        tot.cashShare = tot.cash ? tot.cashEfectivo / tot.cash : 0;
        tot.cac = tot.fNew ? tot.fCost / tot.fNew : 0;
        // Felipe antes y después del cambio de pago
        const cmF = num(F.changeMonth);
        const part = (list) => ({
            days: sum(r => r.fDays, list), fNew: sum(r => r.fNew, list), dayCost: sum(r => r.fDayCost, list), comm: sum(r => r.fComm, list),
            cost: sum(r => r.fCost, list), brought: sum(r => r.fBrought, list), still: sum(r => r.fStill, list),
        });
        const felipeParts = { before: part(months.filter(r => r.m < cmF)), after: part(months.filter(r => r.m >= cmF)), changeMonth: cmF };
        return {
            year: Y, single: single, avgRate: avgRate, months: months, tot: tot, tenure: tenure, tenAvg: tenAvg, tenMed: tenMed,
            cohort: cohort, renew: renew, expDef: expDef, felipeParts: felipeParts,
        };
    }

    // ───────────────────────── pantalla ─────────────────────────
    const BE = { data: null, cfg: null, all: {}, saveTimer: null, cloudOk: false, savedMsg: '' };
    const $ = (id) => document.getElementById(id);
    const money = (n) => '$' + Math.round(num(n)).toLocaleString('es-CO');
    const mil = (n) => (Math.round(num(n) / 1000)).toLocaleString('es-CO');
    const dec1 = (n) => (Math.round(num(n) * 10) / 10).toLocaleString('es-CO');
    const pct = (n) => (n === null || n === undefined) ? '—' : (Math.round(n * 1000) / 10).toLocaleString('es-CO') + ' %';
    const isOwner = () => (window.FirebaseData?.currentUser?.email || '') === OWNER;

    function css() {
        if ($('beCss')) return;
        const st = document.createElement('style');
        st.id = 'beCss';
        st.textContent = `
.be{max-width:1420px;margin:0 auto;color:#15233a;font-size:.9rem}
.be h3{margin:22px 0 4px;font-size:1.12rem}
.be p.h{margin:0 0 10px;color:#5b6b82;font-size:.84rem;max-width:940px}
.be-top{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px}
.be-top select,.be-top button{font:inherit;padding:7px 12px;border-radius:8px;border:1.5px solid #d6dee8;background:#fff;cursor:pointer}
.be-saved{color:#5b6b82;font-size:.8rem;margin-left:auto}
.be-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px}
.be-k div{border:1.5px solid #e3e9f0;border-radius:12px;padding:10px 12px;background:#fff}
.be-k small{display:block;font-size:.68rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#5b6b82}
.be-k b{font-size:1.22rem;display:block;margin:2px 0}
.be-k span{font-size:.76rem;color:#5b6b82}
.be-k .good b{color:#047857}.be-k .bad b{color:#b91c1c}
.be-w{overflow-x:auto;border:1.5px solid #e3e9f0;border-radius:12px;background:#fff}
.be-t{border-collapse:collapse;width:100%;font-size:.84rem}
.be-t th{font-size:.68rem;font-weight:700;letter-spacing:.03em;text-transform:uppercase;color:#5b6b82;padding:8px 8px;border-bottom:1.5px solid #d6dee8;text-align:right;white-space:nowrap;background:#f8fafc}
.be-t td{padding:6px 8px;border-bottom:1px solid #eef2f6;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.be-t th:first-child,.be-t td:first-child{text-align:left;position:sticky;left:0;background:#fff;font-weight:600}
.be-t th:first-child{background:#f8fafc}
.be-t tr.tot td{font-weight:700;border-top:2px solid #d6dee8;background:#f8fafc}
.be-t tr.sub td{background:#f8fafc;color:#334155}
.be-t tr.off td{color:#94a3b8}
.be-t td.neg{color:#b91c1c;font-weight:700}.be-t td.pos{color:#047857;font-weight:700}
.be-t td small{color:#5b6b82}
.be-t input{width:76px;font:inherit;font-size:.8rem;padding:4px 4px;border:1.5px solid #d6dee8;border-radius:6px;text-align:right;-moz-appearance:textfield;appearance:textfield}
.be-t input::-webkit-outer-spin-button,.be-t input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.be-t input::placeholder{color:#a8b3c2}
.be-t.in td{padding:5px 4px}
.be-t.in td:first-child{padding-left:8px;white-space:normal;min-width:190px;max-width:250px}
.be-t .cp{font-size:.72rem;padding:2px 6px;border:1px solid #d6dee8;border-radius:6px;background:#fff;cursor:pointer;margin-left:6px}
.be-in{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:end;margin:8px 0 12px}
.be-in label{font-size:.74rem;color:#5b6b82;display:flex;flex-direction:column;gap:3px}
.be-in input,.be-in select{font:inherit;padding:6px 8px;border:1.5px solid #d6dee8;border-radius:8px;width:150px}
.be-note{background:#fffbeb;border:1px solid #f3dca0;color:#92400e;border-radius:10px;padding:8px 12px;font-size:.84rem;margin:10px 0}
.be-box{background:#eef6ff;border:1px solid #c7dcf5;border-radius:10px;padding:10px 14px;font-size:.88rem;margin:10px 0;max-width:1000px}
.be-box li{margin:4px 0}
.be-bar{display:inline-block;height:9px;border-radius:3px;background:#0f8f7f;vertical-align:middle;margin-right:6px}
details.be-d{border:1.5px solid #e3e9f0;border-radius:12px;padding:8px 14px;background:#fff;margin-top:14px}
details.be-d summary{cursor:pointer;font-weight:700;font-size:1rem;padding:4px 0}
@media print{#schoolButtonBar,.be-top button{display:none!important}}
`;
        document.head.appendChild(st);
    }

    // ── lo que escribe el fundador: nube (solo su cuenta) + copia en el navegador ──
    const dbm = () => window.firebaseModules.database;
    const dbr = (path) => dbm().ref(window.FirebaseData.database, path);
    async function cloudGet() { const snap = await dbm().get(dbr(CFG_PATH)); return snap.exists() ? snap.val() : null; }
    async function cloudSetYear(year, cfg) { await dbm().set(dbr(CFG_PATH + '/y' + year), JSON.parse(JSON.stringify(cfg))); }
    const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
    const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };
    const lsDel = (k) => { try { localStorage.removeItem(k); } catch (e) { /* sin almacenamiento */ } };

    async function loadAll() {
        let local = null, cloud = null;
        try { local = JSON.parse(lsGet(LS_KEY) || 'null'); } catch (e) { local = null; }
        try { cloud = await cloudGet(); BE.cloudOk = true; } catch (e) { BE.cloudOk = false; }
        if (!BE.cloudOk) { BE.all = toObj(local); BE.savedMsg = local ? 'Tus valores están en este navegador (la nube no respondió)' : ''; return; }
        const pending = local && lsGet(LS_SYNC) !== 'ok';   // escrito aquí antes de que existiera la nube, o sin subir
        let all = toObj(cloud);
        if (pending) {
            Object.keys(toObj(local)).forEach(yk => {
                const y = Number(String(yk).slice(1));
                if (!y) return;
                all[yk] = mergeOver(all[yk], local[yk], defaultCfg(y));
            });
            try {
                for (const yk of Object.keys(all)) await cloudSetYear(Number(String(yk).slice(1)), normalizeCfg(all[yk], Number(String(yk).slice(1))));
                lsSet(LS_SYNC, 'ok');
            } catch (e) { /* se reintenta al guardar */ }
        } else lsSet(LS_SYNC, 'ok');
        BE.all = all;
        lsSet(LS_KEY, JSON.stringify(all));
        BE.savedMsg = Object.keys(all).length ? 'Tus valores están guardados en la nube (solo tu cuenta)' : '';
    }

    function cfgForYear(year) {
        const saved = BE.all['y' + year];
        if (saved) return normalizeCfg(saved, year);
        // año nuevo: hereda las horas, la tarifa y el pago vigente de Felipe del año anterior más cercano
        const c = normalizeCfg(null, year);
        for (let y = year - 1; y >= year - 3; y--) {
            const p = BE.all['y' + y];
            if (!p) continue;
            const pn = normalizeCfg(p, y);
            c.rate = pn.rate; c.h3 = pn.h3; c.h2 = pn.h2;
            c.felipe.a = Object.assign({}, pn.felipe.b); c.felipe.b = Object.assign({}, pn.felipe.b);
            c.felipe.changeMonth = 0; c.felipe.startMonth = 0;
            break;
        }
        return c;
    }

    function saveCfg() {
        // el año y sus valores se fijan aquí: cambiar de año antes de que salga el guardado no pierde nada
        const year = BE.cfg.year, cfg = BE.cfg;
        BE.all['y' + year] = cfg;
        lsSet(LS_KEY, JSON.stringify(BE.all));
        BE.saveTimers = BE.saveTimers || {};
        clearTimeout(BE.saveTimers[year]);
        BE.saveTimers[year] = setTimeout(async () => {
            let msg;
            try {
                if (!BE.cloudOk) { await cloudGet(); BE.cloudOk = true; }
                await cloudSetYear(year, cfg);
                lsSet(LS_SYNC, 'ok');
                msg = '✓ Guardado en la nube (solo tu cuenta)';
            } catch (e) { lsDel(LS_SYNC); msg = '✓ Guardado en este navegador (la nube no respondió)'; }
            const el = $('beSaved');
            if (el) el.textContent = msg;
        }, 600);
    }

    async function loadData() {
        const names = ['payments', 'students', 'grupos2', 'teachers', 'expenses'];
        const snaps = await Promise.all(names.map(n => dbm().get(dbr(n))));
        const data = {};
        names.forEach((n, i) => { data[n] = snaps[i].exists() ? snaps[i].val() : {}; });
        return data;
    }

    function monthInputs(path, placeholderFn, label, withCopy) {
        // fila de 12 casillas; path = 'fixed.arriendo' | 'otherIncome' | 'extraHours' | 'g3' | 'g2' | 'hoursReal' | 'felipe.days'
        const obj = path.split('.').reduce((o, k) => (o && o[k]) || {}, BE.cfg);
        let h = `<tr><td>${label}${withCopy ? `<button class="cp" data-copy="${path}" title="Copiar el primer valor escrito a todos los meses">→ todos</button>` : ''}</td>`;
        for (let m = 0; m < 12; m++) {
            const v = obj[m];
            const ph = placeholderFn ? placeholderFn(m) : '';
            h += `<td><input type="number" min="0" data-p="${path}" data-m="${m}" value="${hasVal(v) ? v : ''}" placeholder="${hasVal(ph) ? ph : ''}"></td>`;
        }
        return h + '</tr>';
    }

    function renderInputs(r) {
        const F = BE.cfg.felipe;
        const head = '<tr><th></th>' + MES3.map(m => `<th>${m}</th>`).join('') + '</tr>';
        const mOpts = (sel) => MES.map((m, i) => `<option value="${i}" ${Number(sel) === i ? 'selected' : ''}>${m}</option>`).join('');
        const rec = (key) => (m) => { const v = r.expDef[key] && r.expDef[key][m]; return v ? Math.round(v) : ''; };
        return `
<details class="be-d" open>
<summary>✏️ Lo que tú escribes (se guarda solo)</summary>
<p class="h">El CRM sabe lo que entró, pero casi no sabe tus gastos. Escribe los valores de cada mes, en pesos. En gris aparece lo que ya está registrado en Finanzas o lo que el sistema estima: si no escribes nada, se usa ese valor; si escribes encima, manda lo tuyo (un 0 también cuenta).</p>
<div class="be-in">
  <label>Pago por hora al profesor<input type="number" min="0" data-c="rate" value="${BE.cfg.rate || ''}" placeholder="el de cada ficha"></label>
  <label>Horas al mes · grupo de 3 días<input type="number" min="0" data-c="h3" value="${BE.cfg.h3}"></label>
  <label>Horas al mes · 2 días o sábado<input type="number" min="0" data-c="h2" value="${BE.cfg.h2}"></label>
</div>
<div class="be-w"><table class="be-t in">${head}
${FIXED.map(f => monthInputs('fixed.' + f[0], rec(f[0]), f[1], true)).join('')}
${monthInputs('otherIncome', null, 'Otros ingresos (COATS, convenios…)', false)}
${monthInputs('extraHours', null, 'Horas dictadas para esos otros ingresos', false)}
${monthInputs('g3', (m) => r.months[m].g3est || '', 'Grupos de 3 días', false)}
${monthInputs('g2', (m) => r.months[m].g2est || '', 'Grupos de 2 días o sábado', false)}
${monthInputs('hoursReal', (m) => r.months[m].hoursEst || '', 'Horas reales dictadas (si las sabes)', false)}
${monthInputs('teacherPaid', null, 'Pago real a profesores (si lo sabes)', false)}
</table></div>
<h3 style="font-size:1rem">Felipe</h3>
<div class="be-in">
  <label>Empezó en<select data-f="startMonth">${mOpts(F.startMonth)}</select></label>
  <label>Antes: por día<input type="number" min="0" data-f="a.day" value="${F.a.day || ''}"></label>
  <label>Antes: por matriculado<input type="number" min="0" data-f="a.per" value="${F.a.per || ''}"></label>
  <label>El cambio fue desde<select data-f="changeMonth">${mOpts(F.changeMonth)}</select></label>
  <label>Después: por día<input type="number" min="0" data-f="b.day" value="${F.b.day || ''}"></label>
  <label>Después: por matriculado<input type="number" min="0" data-f="b.per" value="${F.b.per || ''}"></label>
</div>
<div class="be-w"><table class="be-t in">${head}
${monthInputs('felipe.days', (m) => m >= num(F.startMonth) ? workDays(BE.cfg.year, m) : 0, 'Días que trabajó (gris = lunes a sábado del mes)', false)}
</table></div>
</details>`;
    }

    function renderResults(r) {
        const t = r.tot;
        const cls = (n) => n < 0 ? 'neg' : 'pos';
        const times = (a, b) => b ? dec1(a / b) + ' ×' : '—';
        const rows = r.months.map(x => `
<tr class="${x.hasClass || x.other || x.hours ? '' : 'off'}"><td>${MES3[x.m]}</td>
<td>${mil(x.cash.total)}</td><td>${mil(x.accrued)}</td><td>${x.other ? mil(x.other) : '—'}</td><td>${x.active || '—'}</td>
<td>${x.hasClass ? x.nuevos + (x.venian ? ' <small title="Venían de antes del año">(+' + x.venian + ')</small>' : '') : '—'}</td>
<td>${x.hasClass ? x.regresan : '—'}</td><td>${x.hasClass ? x.salen : '—'}</td><td>${x.hasClass ? pct(x.churn) : '—'}</td>
<td>${x.groups || '—'}</td><td>${x.groups ? dec1(x.perGroup) : '—'}</td>
<td title="${x.hoursIsReal ? 'Horas reales escritas' : 'Estimado: grupos × horas'}${x.extraHours ? ' + ' + x.extraHours + ' h de otros ingresos' : ''}">${x.hours ? Math.round(x.hours) + (x.hoursIsReal ? ' ✓' : '') : '—'}</td>
<td>${mil(x.teacherCost)}</td><td>${mil(x.fCost)}</td><td>${mil(x.fixed)}</td>
<td class="${cls(x.result)}">${mil(x.result)}</td><td>${x.breakeven !== null ? x.breakeven : '—'}</td></tr>`).join('');

        const maxTen = Math.max.apply(null, Object.values(r.tenure).concat([1]));
        const tenRows = Object.keys(r.tenure).map(Number).sort((a, b) => a - b).map(n =>
            `<tr><td>${n} ${n === 1 ? 'mes' : 'meses'}</td><td style="text-align:left"><span class="be-bar" style="width:${Math.round(r.tenure[n] / maxTen * 220)}px"></span>${r.tenure[n]}</td><td>${pct(r.tenure[n] / t.students)}</td></tr>`).join('');
        const cohRows = r.cohort.map(c => `<td>${c.n}<br><small>${pct(c.pct)}</small></td>`).join('');
        const cohHead = r.cohort.map(c => `<th>${MES3[Number(c.key.slice(5)) - 1]}</th>`).join('');

        const fRows = r.months.map(x => `
<tr class="${x.fDays || x.fNew ? '' : 'off'}"><td>${MES3[x.m]}</td><td>${x.fDays}</td><td>${x.fNew}</td>
<td>${mil(x.fDayCost)}</td><td>${mil(x.fComm)}</td><td>${mil(x.fCost)}</td>
<td>${x.fNew && x.fCost ? mil(x.fCost / x.fNew) : '—'}</td><td>${mil(x.fBrought)}</td>
<td>${x.fNew ? x.fStill : '—'}</td><td class="${cls(x.fBrought - x.fCost)}">${times(x.fBrought, x.fCost)}</td></tr>`).join('');
        const fp = r.felipeParts;
        const fPart = (label, p) => `<tr class="sub"><td>${label}</td><td>${p.days}</td><td>${p.fNew}</td><td>${mil(p.dayCost)}</td><td>${mil(p.comm)}</td><td>${mil(p.cost)}</td><td>${p.fNew && p.cost ? mil(p.cost / p.fNew) : '—'}</td><td>${mil(p.brought)}</td><td>${p.still}</td><td class="${cls(p.brought - p.cost)}">${times(p.brought, p.cost)}</td></tr>`;
        const fParts = (fp.changeMonth > 0 && fp.changeMonth < 12 && fp.before.cost + fp.after.cost > 0)
            ? fPart('Antes del cambio (hasta ' + MES[fp.changeMonth - 1] + ')', fp.before) + fPart('Después del cambio (desde ' + MES[fp.changeMonth] + ')', fp.after) : '';

        const rate = t.rateAvg;
        const need3 = t.arpu3 ? rate * num(BE.cfg.h3) / t.arpu3 : 0, need2 = t.arpu2 ? rate * num(BE.cfg.h2) / t.arpu2 : 0;
        const schoolIncome = t.accrued + t.other;
        const teacherShare = t.accrued ? t.teacherSchool / t.accrued : 0;
        const otherMargin = t.other - t.teacherExtra;
        const months = t.classMonths || 1;
        const fixedMonthly = (t.fixed + t.fDayCost) / months;
        const teacherMonthly = t.teacherSchool / months;
        const otherMonthly = otherMargin / months;
        const beAvg = t.arpu ? Math.ceil((fixedMonthly + teacherMonthly) / t.arpu) : 0;
        const beWith = t.arpu ? Math.ceil(Math.max(0, fixedMonthly + teacherMonthly - otherMonthly) / t.arpu) : 0;
        const ltvNet = t.ltv * (1 - teacherShare);
        const missing = t.rentMissing.map(m => MES3[m]).join(', ');

        return `
${missing ? `<div class="be-note">⚠️ No hay arriendo escrito ni registrado en Finanzas para: <b>${missing}</b>. Mientras no lo escribas (o pongas 0 si no hubo), el resultado de esos meses sale mejor de lo real.</div>` : ''}
<h3>El año ${r.year} en una mirada</h3>
<div class="be-k">
  <div><small>Entró a caja (pagos del CRM)</small><b>${money(t.cash)}</b><span>De eso, ${money(t.cashAdelanto)} son pagos adelantados del año siguiente</span></div>
  <div><small>Pensiones de las clases del año</small><b>${money(t.accrued)}</b><span>Lo pagado por los meses de clase de ${r.year}</span></div>
  <div><small>COATS y otros ingresos</small><b>${money(t.other)}</b><span>${t.other ? 'Facturado fuera del CRM · ' + Math.round(t.extraHours) + ' horas dictadas' : 'Escríbelos abajo si los hubo'}</span></div>
  <div><small>Matrículas · libros y otros</small><b>${money(t.cashMatricula)} · ${money(t.cashOtros)}</b><span>Cobrados durante el año</span></div>
  <div><small>Estudiantes que pagaron</small><b>${t.students}</b><span>Promedio por mes: ${Math.round(t.avgActive)}</span></div>
  <div><small>Pago promedio por estudiante al mes</small><b>${money(t.arpu)}</b><span>Cada estudiante deja ${money(t.ltv)} en el año (${dec1(r.tenAvg)} meses en promedio)</span></div>
  <div><small>Salen cada mes</small><b>${pct(t.churn)}</b><span>${t.salen} salidas en el año · ${t.salenDef} no volvieron</span></div>
  <div><small>Cómo pagan</small><b>${pct(t.semShare)} por semestre</b><span>El resto mes a mes · ${pct(t.cashShare)} del dinero entra en efectivo</span></div>
  <div><small>Horas dictadas</small><b>${Math.round(t.hours).toLocaleString('es-CO')}</b><span>Cada hora de la escuela deja ${money(t.revPerHour)} · el profesor cuesta ${money(rate)}</span></div>
  <div><small>Estudiantes por grupo</small><b>${dec1(t.perGroup)}</b><span>Promedio del año</span></div>
  <div><small>Profesores</small><b>${money(t.teacherCost)}</b><span>${pct(schoolIncome ? t.teacherCost / schoolIncome : 0)} de pensiones y otros ingresos</span></div>
  <div><small>Felipe</small><b>${money(t.fCost)}</b><span>${t.fNew} matriculados · ${money(t.cac)} por cada uno</span></div>
  <div><small>Costos fijos</small><b>${money(t.fixed)}</b><span>Lo que escribiste o lo registrado en Finanzas</span></div>
  <div class="${t.result < 0 ? 'bad' : 'good'}"><small>Resultado del año</small><b>${money(t.result)}</b><span>Ingresos de las clases del año menos todos los costos</span></div>
</div>

<h3>Mes a mes</h3>
<p class="h">Valores en miles de pesos. «Caja» es lo que entró ese mes; «Pensiones del mes» es lo pagado por las clases de ese mes (un semestre pagado en enero se reparte en sus meses). Las horas con ✓ son reales; las demás son grupos × horas. «Equilibrio» = estudiantes que hacían falta ese mes para cubrir los profesores de la escuela, el sueldo diario de Felipe y los costos fijos, sin contar los otros ingresos.</p>
<div class="be-w"><table class="be-t">
<tr><th>Mes</th><th>Caja</th><th>Pensiones del mes</th><th>Otros ingresos</th><th>Activos</th><th>Nuevos</th><th>Regresan</th><th>Salen</th><th>% salen</th><th>Grupos</th><th>Est. por grupo</th><th>Horas</th><th>Profesores</th><th>Felipe</th><th>Fijos</th><th>Resultado</th><th>Equilibrio</th></tr>
${rows}
<tr class="tot"><td>Año</td><td>${mil(t.cash)}</td><td>${mil(t.accrued)}</td><td>${mil(t.other)}</td><td>${Math.round(t.avgActive)}</td><td>${t.nuevos}</td><td>${t.regresan}</td><td>${t.salen}</td><td>${pct(t.churn)}</td><td></td><td>${dec1(t.perGroup)}</td><td>${Math.round(t.hours).toLocaleString('es-CO')}</td><td>${mil(t.teacherCost)}</td><td>${mil(t.fCost)}</td><td>${mil(t.fixed)}</td><td class="${cls(t.result)}">${mil(t.result)}</td><td>${beAvg || '—'}</td></tr>
</table></div>

<h3>Punto de equilibrio</h3>
<div class="be-box"><ul>
<li><b>Por grupo:</b> un grupo de 3 días cuesta ${money(rate * num(BE.cfg.h3))} de profesor al mes y cada estudiante de esos grupos pagó en promedio ${money(t.arpu3)}: se paga con <b>${need3 ? dec1(Math.ceil(need3 * 10) / 10) : '—'} estudiantes</b>. Un grupo de 2 días o sábado cuesta ${money(rate * num(BE.cfg.h2))} y cada estudiante pagó ${money(t.arpu2)}: se paga con <b>${need2 ? dec1(Math.ceil(need2 * 10) / 10) : '—'} estudiantes</b>. De ahí en adelante todo va a cubrir los costos fijos.</li>
<li><b>Toda la escuela:</b> cada mes de clases hay que cubrir ${money(teacherMonthly)} de profesores y ${money(fixedMonthly)} de costos fijos y sueldo diario de Felipe. Con un pago promedio de ${money(t.arpu)} hacen falta <b>${beAvg} estudiantes pagando</b>; el promedio del año fue ${Math.round(t.avgActive)}.${otherMargin > 0 ? ` COATS y los otros ingresos dejaron además ${money(otherMargin)} en el año después de pagar a sus profesores; contando eso, el equilibrio baja a ${beWith} estudiantes, pero ese ingreso puede no repetirse.` : ''}</li>
<li><b>Cada estudiante adicional</b> en un grupo que ya existe deja casi toda su pensión (${money(t.arpu)} al mes), porque el profesor ya está pagado. Llenar grupos (hoy ${dec1(t.perGroup)} por grupo) rinde más que abrir grupos nuevos.</li>
</ul></div>

<h3>Cuánto duran los estudiantes</h3>
<p class="h">Meses de clase pagados en ${r.year} por cada estudiante. Promedio ${dec1(r.tenAvg)} meses; la mitad duró ${r.tenMed} meses o menos.${r.renew ? ` De los ${r.renew.base} activos en el último mes de clases, ${r.renew.n} ya pagaron algo del año siguiente.` : ''}</p>
<div class="be-w" style="max-width:560px"><table class="be-t"><tr><th>Duración</th><th style="text-align:left">Estudiantes</th><th>%</th></tr>${tenRows}</table></div>
<p class="h" style="margin-top:12px">De los que estaban en el primer mes de clases, cuántos seguían pagando cada mes:</p>
<div class="be-w"><table class="be-t"><tr><th>Mes</th>${cohHead}</tr><tr><td>Siguen</td>${cohRows}</tr></table></div>

<h3>Felipe: lo que cuesta y lo que trae</h3>
<p class="h">Valores en miles de pesos. «Matriculados» = fichas nuevas creadas ese mes que pagaron algo (sin COATS, convenios ni pruebas). «Han pagado» = todo lo que esos estudiantes han pagado hasta hoy. El CRM no sabe quién cerró cada venta, así que aquí cuentan todas las matrículas nuevas.</p>
<div class="be-w"><table class="be-t">
<tr><th>Mes</th><th>Días</th><th>Matriculados</th><th>Sueldo por días</th><th>Comisiones</th><th>Costo total</th><th>Costo por matriculado</th><th>Han pagado</th><th>Siguen al final</th><th>Trae / cuesta</th></tr>
${fRows}
${fParts}
<tr class="tot"><td>Año</td><td>${t.fDays}</td><td>${t.fNew}</td><td>${mil(t.fDayCost)}</td><td>${mil(t.fComm)}</td><td>${mil(t.fCost)}</td><td>${t.fNew && t.fCost ? mil(t.cac) : '—'}</td><td>${mil(t.fBrought)}</td><td>${t.fStill}</td><td class="${cls(t.fBrought - t.fCost)}">${times(t.fBrought, t.fCost)}</td></tr>
</table></div>
${t.fCost ? `<div class="be-box"><ul>
<li>Conseguir un estudiante nuevo costó en promedio <b>${money(t.cac)}</b> (lo pagado a Felipe entre los matriculados).</li>
<li>Un estudiante deja en promedio <b>${money(t.ltv)}</b> de pensión en el año; después de pagar al profesor quedan unos <b>${money(ltvNet)}</b>. Eso es <b>${times(ltvNet, t.cac)}</b> lo que costó conseguirlo.</li>
<li>Si un estudiante nuevo se va antes de ${t.arpu ? dec1(t.cac / (t.arpu * (1 - teacherShare))) : '—'} meses, no alcanza a pagar lo que costó traerlo.</li>
</ul></div>` : ''}

<div class="be-note" style="margin-top:18px"><b>Cómo leer esto.</b> Los pagos anulados no cuentan. «Salir» es dejar de pagar. Los grupos se estiman con los estudiantes que pagaron ese mes y el grupo que hoy tiene cada ficha (el CRM no guarda el historial de grupos); corrígelos abajo si sabes el número real. El profesor de cada grupo se cobra con la tarifa de su ficha. La cafetería, los gastos personales y lo anotado como pago a profesores o a Felipe en Finanzas no entran en los costos fijos.</div>`;
    }

    function recalc() {
        const r = compute(BE.data, BE.cfg);
        BE.last = r;
        const el = $('beResults');
        if (el) el.innerHTML = renderResults(r);
        renderSim(); renderPers();
        return r;
    }

    function setPath(path, m, value) {
        const parts = path.split('.');
        let o = BE.cfg;
        parts.forEach(k => { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
        if (value === '') delete o[m]; else o[m] = num(value);
    }

    function wire(root) {
        root.addEventListener('input', (e) => {
            const el = e.target;
            if (el.dataset.p) setPath(el.dataset.p, el.dataset.m, el.value);
            else if (el.dataset.c) BE.cfg[el.dataset.c] = num(el.value);
            else if (el.dataset.f) {
                const parts = el.dataset.f.split('.');
                if (parts.length === 2) BE.cfg.felipe[parts[0]][parts[1]] = num(el.value);
                else BE.cfg.felipe[parts[0]] = num(el.value);
            } else return;
            saveCfg(); recalc();
        });
        root.addEventListener('change', (e) => {
            if (e.target.id === 'beYear') { open(Number(e.target.value)); }
        });
        root.addEventListener('click', (e) => {
            const b = e.target.closest('[data-copy]');
            if (b) {
                const path = b.dataset.copy;
                const inputs = Array.from(root.querySelectorAll(`input[data-p="${path}"]`));
                const first = inputs.find(i => i.value !== '');
                if (!first) return;
                inputs.forEach(i => { i.value = first.value; setPath(path, i.dataset.m, first.value); });
                saveCfg(); recalc();
            }
            if (e.target.id === 'bePrint') window.print();
        });
    }

    async function open(year) {
        const box = $('breakEvenContainer');
        if (!box) return;
        if (!isOwner()) { box.innerHTML = '<div style="padding:3rem;text-align:center">🔒 Este módulo es solo para la cuenta principal.</div>'; return; }
        css();
        box.innerHTML = '<div style="text-align:center;padding:3rem"><div class="loading-spinner"></div><p>Leyendo pagos y estudiantes…</p></div>';
        try {
            if (!BE.data) { BE.data = await loadData(); await loadAll(); await loadSim(); await loadPers(); }
            BE.cfg = cfgForYear(year);
            const r = compute(BE.data, BE.cfg);
            const now = new Date().getFullYear();
            const years = [];
            for (let y = 2025; y <= now + 1; y++) years.push(y);
            box.innerHTML = `<div class="be">
<div class="be-top">
  <label>Año <select id="beYear">${years.map(y => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
  <button id="bePrint">🖨️ Imprimir</button>
  <span class="be-saved" id="beSaved">${BE.savedMsg}</span>
</div>
<div id="beResults"></div>
<div id="bePers"></div>
<div id="beInputs">${renderInputs(r)}</div>
<div id="beSim"></div>
</div>`;
            if (!box.dataset.wired) { wire(box); box.dataset.wired = '1'; }
            recalc();
        } catch (err) {
            console.error('BreakEven', err);
            box.innerHTML = `<div style="padding:2rem;color:#b91c1c">No se pudo cargar el análisis: ${String(err && err.message || err)}</div>`;
        }
    }

    // ── Simulador del año siguiente: parte de lo que pasó este año y deja cambiar cada supuesto ──
    const SIM_PATH = 'ownerAnalysis/breakevenSim';
    const SIM_FIELDS = [
        ['start', 'Estudiantes que siguen al empezar'], ['nuevos', 'Nuevos cada mes'], ['churn', '% que sale cada mes'],
        ['pago', 'Pago promedio al mes por estudiante'], ['porGrupo', 'Estudiantes por grupo'], ['horasGrupo', 'Horas al mes por grupo'],
        ['tarifa', 'Pago por hora al profesor'], ['fijos', 'Costos fijos al mes'], ['fDia', 'Felipe: por día'], ['fDias', 'Felipe: días al mes'],
        ['fPer', 'Felipe: por matriculado'], ['otros', 'Otros ingresos al mes (convenios)'],
    ];
    function simDefaults(r, cfg) {
        const t = r.tot, cls = r.months.filter(x => x.hasClass), last = cls[cls.length - 1] || {}, tail = cls.slice(-5);
        const g = cls.reduce((a, x) => a + num(x.groups), 0), h = cls.reduce((a, x) => a + num(x.hoursSchool), 0);
        const fb = (cfg && cfg.felipe && cfg.felipe.b) || {};
        return {
            start: num(last.active), nuevos: tail.length ? Math.round(tail.reduce((a, x) => a + num(x.fNew), 0) / tail.length) : 0,
            churn: Math.round(num(t.churn) * 1000) / 10, pago: Math.round(num(t.arpu) / 1000) * 1000,
            porGrupo: Math.round(num(t.perGroup) * 10) / 10, horasGrupo: g ? Math.round(h / g) : 0,
            tarifa: h ? Math.round(num(t.teacherSchool) / h / 100) * 100 : 0, fijos: Math.round(num(t.fixed) / 12 / 1000) * 1000,
            fDia: num(fb.day), fDias: 26, fPer: num(fb.per), otros: 0,
        };
    }
    function simulate(p) {
        const rows = []; let active = 0, acc = 0;
        for (let m = 0; m < 12; m++) {
            const cls = m >= 1 && m <= 10;   // clases de febrero a noviembre
            const nuevos = cls ? num(p.nuevos) : 0;
            if (cls) active = (m === 1 ? num(p.start) : active * (1 - num(p.churn) / 100)) + nuevos;
            const act = cls ? active : 0;
            const groups = act && num(p.porGrupo) ? Math.ceil(act / num(p.porGrupo)) : 0;
            const income = act * num(p.pago) + (cls ? num(p.otros) : 0);
            const prof = groups * num(p.horasGrupo) * num(p.tarifa);
            const felipe = num(p.fDias) * num(p.fDia) + nuevos * num(p.fPer);
            const result = income - prof - felipe - num(p.fijos);
            acc += result;
            rows.push({ m: m, active: act, groups: groups, income: income, prof: prof, felipe: felipe, fijos: num(p.fijos), result: result, acc: acc });
        }
        const margin = num(p.pago) - (num(p.porGrupo) ? num(p.horasGrupo) * num(p.tarifa) / num(p.porGrupo) : 0);
        const need = (num(p.fijos) + num(p.fDias) * num(p.fDia)) * 12 / 10;
        return { rows: rows, total: acc, margin: margin, breakeven: margin > 0 ? Math.ceil(need / margin) : null };
    }
    function renderSim() {
        const el = $('beSim'); if (!el || !BE.last) return;
        const year = BE.cfg.year + 1, def = simDefaults(BE.last, BE.cfg);
        BE.simSaved = BE.simSaved || {};
        const saved = toObj(BE.simSaved['y' + year]);
        const p = Object.assign({}, def); Object.keys(saved).forEach(k => { if (hasVal(saved[k])) p[k] = num(saved[k]); });
        const s = simulate(p), k = (n) => Math.round(n / 1000).toLocaleString('es-CO');
        const firstOk = s.rows.find(x => x.active && x.result >= 0);
        const body = el.querySelector('#beSimOut');
        const out = `<div class="be-box"><ul style="margin:0;padding-left:18px">
<li>Resultado de ${year} con estos supuestos: <b style="color:${s.total >= 0 ? '#047857' : '#b91c1c'}">${money(s.total)}</b>.</li>
<li>Cada estudiante deja <b>${money(s.margin)}</b> al mes después de pagar a su profesor. ${s.breakeven ? `Hacen falta <b>${s.breakeven} estudiantes pagando</b> cada mes de clases para cubrir fijos y sueldo de Felipe de todo el año.` : 'Con ese pago y ese tamaño de grupo el estudiante no alcanza a pagar a su profesor.'}</li>
<li>${firstOk ? `El primer mes que da positivo es <b>${MES[firstOk.m]}</b>.` : 'Ningún mes de clases da positivo.'} Termina noviembre con <b>${Math.round(s.rows[10].active)} estudiantes</b>.</li></ul></div>
<div class="be-w"><table class="be-t"><tr><th>Mes</th><th>Estudiantes</th><th>Grupos</th><th>Ingresos</th><th>Profesores</th><th>Felipe</th><th>Fijos</th><th>Resultado</th><th>Acumulado</th></tr>
${s.rows.map(x => `<tr><td>${MES3[x.m]}</td><td>${x.active ? Math.round(x.active) : '—'}</td><td>${x.groups || '—'}</td><td>${k(x.income)}</td><td>${k(x.prof)}</td><td>${k(x.felipe)}</td><td>${k(x.fijos)}</td><td style="color:${x.result >= 0 ? '#047857' : '#b91c1c'}">${k(x.result)}</td><td style="color:${x.acc >= 0 ? '#047857' : '#b91c1c'}">${k(x.acc)}</td></tr>`).join('')}
</table></div><p style="font-size:.78rem;color:#5b6b82">Valores en miles de pesos. Clases de febrero a noviembre; los fijos y Felipe se pagan los 12 meses.</p>`;
        if (body && el.dataset.year === String(year)) { body.innerHTML = out; return; }
        el.dataset.year = String(year);
        el.innerHTML = `<details class="be-d" open><summary>🔮 Simulador ${year}</summary>
<p style="font-size:.84rem;color:#5b6b82">En gris está lo que pasó en ${year - 1}. Cambia cualquier casilla y mira qué pasa; lo que escribas se guarda solo. Borra la casilla para volver al valor de ${year - 1}.</p>
<div class="be-in">${SIM_FIELDS.map(f => `<label>${f[1]}<input type="number" step="any" data-s="${f[0]}" value="${hasVal(saved[f[0]]) ? saved[f[0]] : ''}" placeholder="${def[f[0]]}"></label>`).join('')}</div>
<div id="beSimOut">${out}</div></details>`;
        if (!el.dataset.wired) {
            el.dataset.wired = '1';
            el.addEventListener('input', (e) => {
                const key = e.target.dataset.s; if (!key) return;
                const y = Number(el.dataset.year), o = toObj(BE.simSaved['y' + y]);
                if (e.target.value === '') delete o[key]; else o[key] = num(e.target.value);
                BE.simSaved['y' + y] = o;
                renderSim();
                clearTimeout(BE.simTimer);
                BE.simTimer = setTimeout(() => { dbm().set(dbr(SIM_PATH + '/y' + y), JSON.parse(JSON.stringify(o))).catch(() => {}); }, 600);
            });
        }
    }
    async function loadSim() {
        try { const snap = await dbm().get(dbr(SIM_PATH)); BE.simSaved = snap.exists() ? toObj(snap.val()) : {}; } catch (e) { BE.simSaved = {}; }
    }

    // ── Gastos personales del fundador: aparte del negocio; se pueden sumar o no al resultado ──
    const PERS_PATH = 'ownerAnalysis/breakevenPersonal';
    const PERS_FIELDS = [
        ['renta', 'Arriendo del apartamento'], ['servicios', 'Servicios públicos (agua, luz, gas)'], ['internet', 'Internet y televisión'],
        ['celular', 'Celular'], ['alimentacion', 'Alimentación'], ['transporte', 'Transporte'], ['mascotas', 'Mascotas'],
        ['salud', 'Salud y medicinas'], ['seguridad', 'Seguridad social propia'], ['educacion', 'Educación'], ['vestuario', 'Ropa y calzado'],
        ['aseo', 'Aseo y hogar'], ['recreacion', 'Recreación'], ['familia', 'Apoyo a familiares'], ['seguros', 'Seguros'],
        ['deudas', 'Cuotas de deudas'], ['impuestos', 'Impuestos'], ['otros', 'Otros'],
    ];
    function persTotals(o) {
        const items = toObj(o && o.items);
        const month = PERS_FIELDS.reduce((a, f) => a + num(items[f[0]]), 0);
        return { month: month, year: month * 12 };
    }
    function renderPers() {
        const el = $('bePers'); if (!el || !BE.last) return;
        const year = BE.cfg.year;
        BE.persSaved = BE.persSaved || {};
        const o = toObj(BE.persSaved['y' + year]), items = toObj(o.items), t = persTotals(o), res = BE.last.tot.result;
        const left = res - t.year;
        const out = `<div class="be-box"><ul style="margin:0;padding-left:18px">
<li>Gastos personales: <b>${money(t.month)}</b> al mes · <b>${money(t.year)}</b> al año.</li>
${o.include ? `<li>Resultado del negocio en ${year}: ${money(res)}. Después de tus gastos personales queda <b style="color:${left >= 0 ? '#047857' : '#b91c1c'}">${money(left)}</b> (${money(left / 12)} al mes).</li>` : `<li>No están restados del resultado del año. Marca la casilla para verlos restados.</li>`}
</ul></div>`;
        const body = el.querySelector('#bePersOut');
        if (body && el.dataset.year === String(year)) { body.innerHTML = out; return; }
        el.dataset.year = String(year);
        el.innerHTML = `<details class="be-d" open><summary>🏠 Gastos personales ${year}</summary>
<p style="font-size:.84rem;color:#5b6b82">Valor de cada mes, en pesos. Van aparte del negocio; se guardan solos y solo los ve tu cuenta.</p>
<label style="display:flex;align-items:center;gap:8px;font-weight:600;margin:8px 0"><input type="checkbox" id="bePersInc" ${o.include ? 'checked' : ''} style="width:18px;height:18px"> Restar mis gastos personales del resultado del año</label>
<div class="be-in">${PERS_FIELDS.map(f => `<label>${f[1]}<input type="number" step="any" data-g="${f[0]}" value="${hasVal(items[f[0]]) ? items[f[0]] : ''}"></label>`).join('')}</div>
<div id="bePersOut">${out}</div></details>`;
        if (!el.dataset.wired) {
            el.dataset.wired = '1';
            const onChange = (e) => {
                const y = Number(el.dataset.year), cur = toObj(BE.persSaved['y' + y]); cur.items = toObj(cur.items);
                if (e.target.id === 'bePersInc') cur.include = !!e.target.checked;
                else if (e.target.dataset.g) { if (e.target.value === '') delete cur.items[e.target.dataset.g]; else cur.items[e.target.dataset.g] = num(e.target.value); }
                else return;
                BE.persSaved['y' + y] = cur;
                renderPers();
                clearTimeout(BE.persTimer);
                BE.persTimer = setTimeout(() => { dbm().set(dbr(PERS_PATH + '/y' + y), JSON.parse(JSON.stringify(cur))).catch(() => {}); }, 600);
            };
            el.addEventListener('input', onChange);
        }
    }
    async function loadPers() {
        try { const snap = await dbm().get(dbr(PERS_PATH)); BE.persSaved = snap.exists() ? toObj(snap.val()) : {}; } catch (e) { BE.persSaved = {}; }
    }

    window.BreakEven = {
        persTotals: persTotals, simulate: simulate, simDefaults: simDefaults, compute: compute, defaultCfg: defaultCfg, normalizeCfg: normalizeCfg, mergeOver: mergeOver, workDays: workDays,
        _html: (data, cfg) => { BE.cfg = cfg; const r = compute(data, cfg); return renderInputs(r) + renderResults(r); },
    };
    window.loadBreakEvenTab = function () { const d = new Date(); BE.data = null; open(d.getMonth() < 2 ? d.getFullYear() - 1 : d.getFullYear()); };
})();

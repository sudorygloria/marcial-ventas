// ==UserScript==
// @name         Marcial – Seguimiento con un clic
// @namespace    https://github.com/oscarbiach
// @version      0.10.0
// @description  Abre el chat de WhatsApp Web con el mensaje escrito y anota el seguimiento en Marcial. El Enter lo da siempre la persona.
// @updateURL    https://raw.githubusercontent.com/sudorygloria/marcial-ventas/main/marcial-seguimiento.user.js
// @downloadURL  https://raw.githubusercontent.com/sudorygloria/marcial-ventas/main/marcial-seguimiento.user.js
// @match        https://oscarbiach.github.io/marcial-pedidos/*
// @match        https://web.whatsapp.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        GM_notification
// @grant        GM_openInTab
// @grant        unsafeWindow
// @grant        window.focus
// @run-at       document-idle
// @noframes
// ==/UserScript==
/* ┌─ LEER ANTES DE CAMBIAR ESTE ARCHIVO ───────────────────────────────────
   │ 30/12/2026 · versión 0.10.0 (sale de la 0.9.0)
   │ Qué pasaba: Marcial estrena la pantalla Clientes nueva y los botones de la extensión iban en la lista vieja, que ya no está.
   │ Qué cambió, solo cuando Marcial muestra la pantalla nueva (con la de siempre, todo sigue igual que en la 0.9.0):
   │   1. «Escribirles por WhatsApp» va arriba, en Hoy. El botón verde de cada persona y el de su ficha abren el chat en la
   │      misma pestaña de WhatsApp Web, con el mensaje de la ficha.
   │   2. La lista y los días son los de Marcial (Les toca pedir, Buscar la segunda compra y Recuperar): no hay otra cuenta acá.
   │ Todo eso está en «armarNuevos» y «decorarNuevo». No suma consultas. Nunca aprieta Enter.
   │
   │ 29/12/2026 · versión 0.9.0 (sale de la 0.8.0)
   │ Qué se sumó: el aviso de reparto llega también a la PC que no tiene Rentabilidad: cartel en Marcial y en WhatsApp Web,
   │   notificación de Windows y lista del viaje. Está todo en «avisoPropio».
   │ Si en ese navegador está Rentabilidad, avisa ella y esta parte no hace nada: así sale una sola vez. No hace falta cambiarla.
   │ Consulta la base una vez al abrir Marcial, una al abrir la lista y dos por aviso. Nada se repite solo. Nunca aprieta Enter.
   │
   │ 28/12/2026 · versión 0.8.0 (sale de la 0.7.1)
   │ Qué se sumó: el aviso al cliente cuando sale el reparto. Lo muestra y lo pide la extensión Rentabilidad; acá solo se
   │   abre el chat, se escribe el mensaje y se avisa cuando salió. También muestra el cartel en WhatsApp Web.
   │ Está todo junto en «avisoMarcial» y «avisoWhatsApp». El seguimiento de clientes sigue igual.
   │ Esas dos partes no consultan la base. Nunca aprieta Enter.
   │
   │ 28/12/2026 · versión 0.7.1 (sale de la 0.7.0)
   │ Qué pasaba: si Marcial no dejaba guardar el número de un cliente (por ejemplo, porque ese usuario no tiene
   │   permiso para vincular), la extensión lo volvía a pedir cada 30 segundos, para siempre. Eso cargaba la base
   │   y además frenaba los «Le escribí» y «No contestó» de ese mismo cliente.
   │ Qué cambió, solo al guardar el número (tipo «vincular»):
   │   1. Si Marcial dice que no, no se insiste más. El número sigue guardado en esa PC.
   │   2. Si es un corte de internet o del servidor, se reintenta cada vez más espaciado (30 s, 1, 2, 4… hasta
   │      30 minutos) y se abandona al día.
   │   3. Ya no frena lo demás que haya para anotar de ese cliente.
   │ No volver a poner un reintento fijo y sin límite. Partir siempre de esta versión, no de la 0.7.0.
   │ Al cambiar algo: subir @version y sumar acá arriba la fecha, qué cambió y por qué.
   └──────────────────────────────────────────────────────────────────────── */
/* Dos partes que se hablan por la memoria de Tampermonkey (no sale de esta PC):
   · Marcial: arma la lista del día, revisa si algo cambió y guarda lo anotado por los mismos caminos que usa la app.
   · WhatsApp Web: abre el chat, escribe el mensaje en el cuadro y espera. NUNCA aprieta Enter ni Enviar.
   Solo marca «Le escribí» cuando ve en ese chat un mensaje nuevo que WhatsApp muestra como enviado. */
(function () {
  'use strict';
  const LUGAR = location.hostname === 'web.whatsapp.com' ? 'wa' : 'mar';

  // ═══ Común ═══
  const leer = (k, d) => { const v = GM_getValue(k); return v === undefined || v === null ? d : v; };
  const poner = (k, v) => GM_setValue(k, v);
  const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16)));
  const esperar = ms => new Promise(r => setTimeout(r, ms));
  const ymdAR = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' }).format(d || new Date());
  const hoy = () => ymdAR();
  const aF = s => new Date(String(s).slice(0, 10) + 'T12:00:00');
  const dos = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  const mas = (s, n) => { const d = aF(s); d.setDate(d.getDate() + n); return ymd(d); };
  const difDias = (a, b) => Math.round((aF(a) - aF(b)) / 864e5);
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const corta = s => `${aF(s).getDate()} ${MES[aF(s).getMonth()]}`;
  const larga = s => `${DIAS[aF(s).getDay()]} ${corta(s)}`;
  const cuando = s => { const n = difDias(hoy(), s); return n <= 0 ? 'hoy' : n === 1 ? 'ayer' : n < 7 ? 'el ' + DIAS[aF(s).getDay()] : 'el ' + corta(s); };
  // Feriados nacionales de fecha fija, carnaval y Viernes Santo. Los que se trasladan cada año no están: se eligen a mano.
  function feriado(s) {
    if (['01-01', '03-24', '04-02', '05-01', '05-25', '06-20', '07-09', '12-08', '12-25'].includes(s.slice(5))) return true;
    const y = +s.slice(0, 4), a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - (b >> 2) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30,
      l = (32 + 2 * (b % 4) + 2 * (c >> 2) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), x = h + l - 7 * m + 114,
      pascua = `${y}-${dos(Math.floor(x / 31))}-${dos(x % 31 + 1)}`;
    return [mas(pascua, -48), mas(pascua, -47), mas(pascua, -2)].includes(s);
  }
  // Un mensaje por semana como mucho: si no pide, le vuelve a tocar a los 7 días (sin domingos ni feriados).
  const proxima = s => { let d = mas(s, 7); while (!aF(d).getDay() || feriado(d)) d = mas(d, 1); return d; };
  // Desde cuándo se le puede volver a escribir. En la pantalla nueva lo dice Marcial para cada cliente; en la de siempre, a la semana.
  const vuelveA = (c, s) => { if (!c || !c.dias) return proxima(s); let d = mas(s, c.dias); while (!aF(d).getDay()) d = mas(d, 1); return d; };
  const mensajeDe = c => (c && c.texto) || textos()[c ? c.tipo : 'habitual'];
  const telLimpio = t => String(t || '').replace(/\D/g, '');
  // Acepta 342 555 0101, 0342…, 54 9 342… Devuelve el número completo o vacío.
  function telAR(t) {
    let d = telLimpio(t).replace(/^00/, '');
    if (d.startsWith('54') && d.length >= 12) return d.length === 12 ? '549' + d.slice(2) : d.length === 13 && d[2] === '9' ? d : '';
    d = d.replace(/^0/, ''); return d.length === 10 ? '549' + d : '';
  }
  const telVer = t => { const m = String(t || '').match(/^549?(11|\d{3})(\d{3,4})(\d{4})$/); return m ? `${m[1]} ${m[2]}-${m[3]}` : '+' + t; };
  const MSJ = {
    habitual: ['Habitual', 'Buen día! Cómo andás? Necesitás reponer algo esta semana?'],
    reparto: ['Reparto', 'Hola! Todo bien? Te sumo algo al próximo reparto?'],
    volver: ['Volver a escribir', 'Hola! Te escribo de nuevo por si te quedó algo pendiente para esta semana. Te anoto algo?'],
    recuperar: ['Recuperar', 'Hola! Hace un tiempo que no hablamos. Cómo viene todo por ahí? Si necesitás algo, avisame y te paso precios.'],
  };
  const textos = () => Object.assign({}, ...Object.keys(MSJ).map(k => ({ [k]: MSJ[k][1] })), leer('mensajes', {}));
  // Lo resuelto hoy en esta PC (para no volver a ofrecerlo). Se vacía solo al cambiar el día.
  const dia = () => { const d = leer('dia', null); return d && d.fecha === hoy() ? d : { fecha: hoy(), hecho: {} }; };
  const hecho = (clave, texto) => { const d = dia(); if (texto) d.hecho[clave] = texto; else delete d.hecho[clave]; poner('dia', d); };
  const ops = () => GM_listValues().filter(k => k.startsWith('op:')).map(k => leer(k)).filter(Boolean).sort((a, b) => a.ts - b.ts);
  const guardarOp = o => { poner('op:' + o.id, o); return o; };
  function el(tag, attrs, ...hijos) {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (v === false || v == null) return; if (k === 'on') n.addEventListener('click', v); else if (k === 'class') n.className = v; else if (k in n && typeof v !== 'string') n[k] = v; else n.setAttribute(k, v === true ? '' : v); });
    hijos.flat(9).forEach(h => { if (h !== null && h !== undefined && h !== false && h !== '') n.append(h); });
    return n;
  }
  const lista = () => { const l = leer('lista', null); return l && l.fecha === hoy() ? l : null; };
  const cliente = clave => { const l = lista(); return l && l.items.find(x => x.clave === clave); };
  const telDe = c => (leer('numeros', {})[c.clave] || {}).tel || (c.tels.length === 1 ? c.tels[0] : '');
  const libre = c => c.estado === 'pend' && !c.freno && !dia().hecho[c.clave];
  // Los clientes se recorren por grupo: primero los que más seguido compran. El grupo elegido se recuerda en esta PC.
  const GRUPOS = [['Habitual', 'Habituales'], ['Volver a escribir', 'Volver a escribir'], ['Mensaje semanal', 'Mensaje semanal'], ['Dejó de comprar', 'Dejaron de comprar'], ['Única compra', 'Compraron una vez'], ['Esperando', 'Esperando respuesta']];
  // Con la pantalla nueva los grupos son sus columnas. Lo dice la lista, así WhatsApp Web y Marcial usan siempre los mismos.
  const GRUPOS_N = [['Les toca pedir', 'Les toca pedir'], ['Segunda compra', 'Buscar la segunda compra'], ['Recuperar', 'Recuperar'], ['Esperando', 'Esperando respuesta']];
  const grupos = () => ((lista() || {}).nueva ? GRUPOS_N : GRUPOS);
  const grupoDe = c => (c.estado === 'esc' ? 'Esperando' : c.estado === 'cola' ? 'Cola' : c.etiqueta);
  const SINWA = 'Sin WhatsApp';
  const TOPE = 10;   // cuántos por día entre los que dejaron de comprar y los que compraron una sola vez
  const delGrupo = g => { const l = lista(); if (!l) return []; if (g === SINWA) return l.items.filter(x => libre(x) && !telDe(x));
    const e = new Map(l.items.map(x => [x, x.estado === 'esc' ? contesto(x) : libre(x) && !!entrante(x)])); return l.items.filter(x => grupoDe(x) === g).sort((a, b) => !telDe(a) - !telDe(b) || e.get(b) - e.get(a) || !!b.top - !!a.top); };   // primero quienes escribieron y los más frecuentes; sin número, al final
  // Mensajes que llegaron: los ve la pestaña de WhatsApp en su lista de chats («bandeja»); lo que sabe Marcial se suma si es más nuevo.
  function entrante(c) {
    const b = (leer('bandeja', {})[c.clave] || {}).f || '', f = b > (c.inb || '') ? b : c.inb || ''; if (!f) return null;
    if (c.estado === 'esc') return f >= String(c.escrito).slice(0, 10) ? { f, t: `Te contestó ${cuando(f)}` } : null;
    return f > c.ultimo && difDias(hoy(), f) <= 7 && !(c.escrito && f < c.escrito) ? { f, t: `Te escribió ${cuando(f)}` } : null;
  }
  const contesto = c => c.estado === 'esc' && [undefined, 'Escrito hoy'].includes(dia().hecho[c.clave]) && !!entrante(c);
  const turno = c => (c.estado === 'esc' ? !dia().hecho[c.clave] || contesto(c) : libre(c));
  const grupo = () => { const g = leer('grupo', null), G = grupos(); if (g && g.fecha === hoy() && (g.g === SINWA || G.some(y => y[0] === g.g))) return g.g; const x = G.find(y => delGrupo(y[0]).some(libre)) || G.find(y => delGrupo(y[0]).length); return x ? x[0] : G[0][0]; };
  const fijarGrupo = g => poner('grupo', { g, fecha: hoy() });
  // Recorrido de «Siguiente»: el grupo actual y después los que siguen. «Esperando respuesta» se recorre aparte.
  const salteados = () => { const x = leer('salteados', null); return x && x.fecha === hoy() ? x.claves : []; };
  const saltear = clave => poner('salteados', { fecha: hoy(), claves: salteados().filter(x => x !== clave).concat(clave) });
  const ruta = () => { const g = grupo(), k = grupos().map(x => x[0]).filter(x => x !== 'Esperando'), i = k.indexOf(g); return g === 'Esperando' || g === SINWA ? [g] : i < 0 ? k : k.slice(i).concat(k.slice(0, i)); };
  function proximo(clave) {
    const no = salteados(), ok = x => turno(x) && x.clave !== clave && !no.includes(x.clave);
    for (const g of ruta()) { const l = delGrupo(g), c = l.slice(l.findIndex(x => x.clave === clave) + 1).find(ok) || l.find(ok); if (c) return { c, g }; }
    return null;
  }
  // ── Registro para los resúmenes: queda solo en esta PC, un renglón por día ──
  const reg = f => leer('reg:' + f, null) || { seg: 0, ult: 0, ev: [] };
  const apuntar = (t, clave, x) => { const d = reg(hoy()); d.ev.push(Object.assign({ t, clave, ts: Date.now() }, x)); poner('reg:' + hoy(), d); };
  const borrarEv = op => { const d = reg(hoy()); d.ev = d.ev.filter(e => e.op !== op); poner('reg:' + hoy(), d); };
  // Tiempo activo: suma mientras se usa el seguimiento. Más de 5 minutos sin tocar nada, u otra cosa en el medio, no cuenta.
  let latio = 0;
  function latir(si) {
    const a = Date.now(); if (a - latio < 4000) return; latio = a; const d = reg(hoy());
    if (!si) { if (d.ult) { d.ult = 0; poner('reg:' + hoy(), d); } return; }
    if (d.ult && a - d.ult < 3e5) d.seg += Math.round((a - d.ult) / 1000); d.ult = a; poner('reg:' + hoy(), d);
  }
  // Motivos por los que no pidió: [texto, resultado que guarda Marcial].
  const MOT = [['Tiene stock', 'tiene_stock'], ['No necesita por ahora', 'no_interesa'], ['Precio', 'no_interesa'], ['Le compra a otro', 'no_interesa'], ['Está cerrado', 'no_interesa'], ['Otro', 'no_interesa']];
  function fechasMot() {
    const l = [], sinDom = d => { while (!aF(d).getDay() || feriado(d)) d = mas(d, 1); return d; };
    [1, 2, 3, 14].map(n => sinDom(mas(hoy(), n))).forEach(d => { while (l.includes(d)) d = sinDom(mas(d, 1)); l.push(d); });
    return l.filter(d => d !== proxima(hoy()));
  }
  const faltaMot = (m, det, v) => (!m ? 'Elegí el motivo.' : m === 'Otro' && !String(det || '').trim() ? 'Escribí cuál es el motivo.' : !v || v <= hoy() || v > mas(hoy(), 120) ? 'Elegí una fecha desde mañana.' : !aF(v).getDay() ? 'Ese día es domingo.' : feriado(v) ? 'Ese día es feriado.' : '');
  const notaMot = (mot, det) => [mot && mot !== 'Tiene stock' && mot !== 'Otro' ? mot : '', String(det || '').trim()].filter(Boolean).join(': ').slice(0, 500);
  const nomGrupo = g => (GRUPOS.concat(GRUPOS_N).find(x => x[0] === g) || ['', g])[1];
  const ESTILO = `
    .b{font-family:inherit;font-weight:600;font-size:14px;line-height:1.25;border:1px solid #c5d0dc;background:#fff;color:#17293d;border-radius:9px;padding:9px 12px;cursor:pointer;min-height:38px}
    .b:hover:not(:disabled){border-color:#102842}.b:disabled{opacity:.5;cursor:not-allowed}.b.p{background:#102842;color:#fff;border-color:#102842}.b.s{min-height:30px;padding:5px 10px;font-size:13px}
    .b:focus-visible,textarea:focus-visible,input:focus-visible{outline:3px solid #5b9ee0;outline-offset:2px}
    textarea,input[type=text],input[type=tel],input[type=date]{width:100%;box-sizing:border-box;font:inherit;color:inherit;background:#fff;border:1px solid #c5d0dc;border-radius:9px;padding:9px}`;

  if (LUGAR === 'mar') marcial(); else whatsapp();

  // ═══ Marcial ═══
  function marcial() {
    const W = unsafeWindow;
    const global = n => { try { return W.eval(`typeof ${n}!=='undefined'?${n}:null`); } catch (e) { return null; } };   // sb y state no cuelgan de window
    const quien = () => { const s = global('state'); return (s && s.pin === 'ok' && s.who) || ''; };
    const almacen = () => { const sb = global('sb'); return sb && W.SegDatos ? W.SegDatos.almacenBase({ sb, hoy }) : null; };
    const E = () => W.SegUI && W.SegUI._estado;
    let vinc = { ts: 0, porNombre: new Map(), info: new Map(), compartidos: new Set() }, cargar = { ts: 0, nombres: new Set() }, armando = false, huella = '', visto = [];

    async function leerVinculos(forzar) {
      if (!forzar && Date.now() - vinc.ts < 120000) return;
      const sb = global('sb'); if (!sb || !quien()) return;
      const r = await sb.from('whatsapp_contacts').select('phone_number,linked_client_name,display_name,last_inbound_at,last_outbound_at').not('linked_client_name', 'is', null).limit(5000);
      if (r.error) return;
      const m = new Map(), due = new Map(), info = new Map();
      (r.data || []).forEach(x => { const t = telLimpio(x.phone_number), k = norm(x.linked_client_name); if (!t) return; if (!m.has(k)) m.set(k, new Set()); m.get(k).add(t); if (!due.has(t)) due.set(t, new Set()); due.get(t).add(k);
        const i = info.get(k) || { inb: '', wa: [] }; if (x.display_name) i.wa.push(x.display_name.trim()); if (x.last_inbound_at && !(x.last_outbound_at && new Date(x.last_outbound_at) >= new Date(x.last_inbound_at))) { const f = ymdAR(new Date(x.last_inbound_at)); if (f > i.inb) i.inb = f; } info.set(k, i); });
      // Si Marcial dejó de recibir los WhatsApp, sus fechas son viejas y confundirían: no se usan.
      const fresco = (r.data || []).some(x => [x.last_inbound_at, x.last_outbound_at].some(t => t && Date.now() - new Date(t) < 864e5)); if (!fresco) info.forEach(i => { i.inb = ''; });
      vinc = { ts: Date.now(), porNombre: m, info, compartidos: new Set([...due].filter(([, s]) => s.size > 1).map(([t]) => t)) };
    }
    async function leerParaCargar(forzar) {
      if (!forzar && Date.now() - cargar.ts < 60000) return;
      const sb = global('sb'); if (!sb || !quien()) return;
      const r = await sb.from('pedidos_a_cargar').select('cliente').eq('estado', 'pendiente').limit(200);
      if (!r.error) cargar = { ts: Date.now(), nombres: new Set((r.data || []).map(x => norm(x.cliente)).filter(Boolean)) };
    }
    const cant = i => { try { const f = global('itemLabelCorto'); if (f) return f(i); } catch (e) { /* sin medida */ } return String(i.qty); };
    function armarItem(t, semanal) {
      const e = E(), c = t.c, ctx = W.SegUI.contexto(c.nombre, { pedidos: 6, sinCargar: true }), ps = (ctx && ctx.pedidos) || [];
      const esRepo = p => String(p.notas || '').startsWith('🔁 REPOSICIÓN'), f = p => String(p.fechaPedido || p.fecha || '').slice(0, 10);
      const u = ps.filter(p => !esRepo(p)).sort((a, b) => f(b).localeCompare(f(a)))[0];
      const st = global('state'), repo = ((st && st.pedidos) || []).filter(p => esRepo(p) && p.estado === 'Pendiente' && !p.eliminado_en && norm(p.cliente) === c.clave);
      const pidio = e.ag.pidieron.get(c.clave);
      const cada = Math.max(1, Math.round(c.intervalo));
      let freno = '';
      if (cargar.nombres.has(c.clave)) freno = 'Tiene un pedido para cargar';
      else if (pidio && !t.recurrente) freno = `Pidió ${cuando(pidio)} · no hace falta escribirle`;
      // Marcial lo vuelve a mostrar a los 2 días hábiles; acá sigue esperando hasta cumplir la semana, salvo que alguien le haya puesto fecha.
      const ult = t.escrito || (t.noContesto && t.contacto ? ymdAR(new Date(t.contacto.creado_en)) : ''), semana = !freno && t.reescribir && !t.movido && ult && hoy() < proxima(ult);
      const tels = [...(vinc.porNombre.get(c.clave) || [])];
      const rec = c.n === 1 || t.tipo !== 'habitual';
      return { clave: c.clave, nombre: c.nombre, rec, tope: rec && !t.movido && !t.recurrente, seg: c.intervaloPropio ? c.intervalo : 9999, estado: t.estado === 'escribi' || semana ? 'esc' : 'pend', escrito: ult, semana: semana ? `${t.noContesto ? 'No contestó' : 'Le escribimos'} ${cuando(ult)} · le toca de nuevo el ${larga(proxima(ult))}` : '', ultimo: c.ultimo, freno,
        tipo: t.reescribir ? 'volver' : t.tipo === 'recupero' ? 'recuperar' : 'habitual', etiqueta: semanal ? 'Mensaje semanal' : t.reescribir && !rec ? 'Volver a escribir' : c.n === 1 ? 'Única compra' : { habitual: 'Habitual', unica: 'Única compra', recupero: 'Dejó de comprar' }[t.tipo],
        motivo: ult && (t.reescribir || t.estado === 'escribi') ? `Le escribimos ${cuando(ult)}${semana || t.estado === 'escribi' ? ` · si no pide, le toca el ${larga(proxima(ult))}` : ' y no pidió'}` : c.n === 1 ? `Compró una sola vez, hace ${c.dias} días` : `${c.dias} días sin pedir · suele pedir cada ${cada}`,
        inb: tels.some(x => vinc.compartidos.has(x)) ? '' : (vinc.info.get(c.clave) || {}).inb || '', wa: (vinc.info.get(c.clave) || {}).wa || [], previo: ultimoMotivo({ contacto: c.contacto || t.contacto }),
        tels: tels.some(x => vinc.compartidos.has(x)) ? [] : tels, opciones: tels,
        ult: u ? { fecha: f(u), items: (u.items || []).slice(0, 12).map(i => `${cant(i)} ${i.prod}`) } : null,
        repo: repo.flatMap(p => (p.items || []).map(i => `${cant(i)} ${i.prod}`)).slice(0, 8), dejo: (c.dejoDe || []).map(p => p.nombre) };
    }
    // Último motivo o resultado anotado en Marcial, para tenerlo a la vista antes de volver a escribir.
    function ultimoMotivo(c) {
      const k = c.contacto; if (!k || !k.creado_en) return ''; const f = ymdAR(new Date(k.creado_en)); if (difDias(hoy(), f) > 120) return '';
      const t = String(k.nota || '').trim() || { no_contesto: 'no contestó', tiene_stock: 'tenía stock', no_interesa: 'no le interesaba' }[k.resultado]; return t ? `${t} (${corta(f)})` : '';
    }
    // Los 20 clientes con más pedidos hechos. Marcial no guarda importes, así que se mide por cantidad de pedidos.
    const frecuentes = e => new Set([...e.ag.porCliente.values()].filter(t => t.c.n >= 5).sort((a, b) => b.c.n - a.c.n).slice(0, Math.min(20, Math.ceil(e.ag.porCliente.size / 10))).map(t => t.clave));
    // ── Pantalla nueva: la lista sale de sus columnas ──
    const nueva = () => (W.Clientes && W.Clientes._estado && W.ClientesGrupos ? W.Clientes._estado : null);
    const extras = new Map();   // alguien que no es de hoy y al que igual se le quiere escribir; con el texto que se cambió en su ficha
    function armarNuevo(p, etiqueta, estado) {
      const n = nueva(), G = W.ClientesGrupos, R = n.A.R, c = p.c, ctx = W.SegUI.contexto(c.nombre, { pedidos: 6, sinCargar: true }), ps = (ctx && ctx.pedidos) || [];
      const esRepo = x => String(x.notas || '').startsWith('🔁 REPOSICIÓN'), f = x => String(x.fechaPedido || x.fecha || '').slice(0, 10), u = ps.filter(x => !esRepo(x)).sort((a, b) => f(b).localeCompare(f(a)))[0];
      const st = global('state'), repo = ((st && st.pedidos) || []).filter(x => esRepo(x) && x.estado === 'Pendiente' && !x.eliminado_en && norm(x.cliente) === c.clave);
      const ag = E().agendaMapa && E().agendaMapa.get(c.clave), escrito = (ag && ag.escrito && String(ag.escrito).slice(0, 10)) || (p.hablo && p.hablo >= p.ultimo ? p.hablo : ''), info = vinc.info.get(c.clave) || {}, x = extras.get(c.clave);
      const propios = [...(vinc.porNombre.get(c.clave) || [])], comun = propios.some(t => vinc.compartidos.has(t)), tels = comun ? [] : propios.length ? propios : p.tel ? [telLimpio(p.tel)] : [];
      return { clave: c.clave, nombre: p.nombre, estado, etiqueta, escrito, semana: '', ultimo: p.ultimo, freno: cargar.nombres.has(c.clave) ? 'Tiene un pedido para cargar' : '',
        tipo: etiqueta === 'Recuperar' ? 'recuperar' : p.insiste ? 'volver' : 'habitual', texto: (x && x.texto) || G.mensaje(p, n.A.hoy), dias: p.n === 1 || p.fuera ? R.entre : R.habitual,
        motivo: estado === 'esc' ? `Le escribimos ${cuando(escrito)} · si no pide, le toca ${p.proxima === hoy() ? 'hoy' : 'el ' + larga(p.proxima)}` : [p.dias === 1 ? '1 día sin pedir' : `${p.dias} días sin pedir`, G.motivo(p, n.A.hoy)].filter((t, i, l) => t && l.indexOf(t) === i).join(' · '),
        inb: comun ? '' : info.inb || '', wa: info.wa || [], previo: ultimoMotivo({ contacto: c.contacto }), tels, opciones: propios,
        ult: u ? { fecha: f(u), items: (u.items || []).slice(0, 12).map(i => `${cant(i)} ${i.prod}`) } : null, repo: repo.flatMap(x => (x.items || []).map(i => `${cant(i)} ${i.prod}`)).slice(0, 8),
        dejo: (c.dejoDe || []).map(q => q.nombre) };
    }
    function armarNuevos(A) {
      const hay = new Set(), out = [], sumar = (l, etiqueta, estado) => l.forEach(p => { if (!p.c || hay.has(p.c.clave)) return; hay.add(p.c.clave); out.push(armarNuevo(p, etiqueta, estado)); });
      sumar(A.columnas.toca, 'Les toca pedir', 'pend'); sumar(A.columnas.segunda, 'Segunda compra', 'pend');
      sumar(A.columnas.recuperar.slice(0, A.cupo), 'Recuperar', 'pend'); sumar(A.columnas.recuperar.slice(A.cupo), 'Recuperar', 'cola');
      // Esperando respuesta: se le escribió y nadie anotó qué contestó. Marcial borra esa marca al anotarlo o al cargar un pedido.
      const m = E().agendaMapa, esp = A.personas.filter(p => p.c && !p.col && !p.noQuiere && m && (m.get(p.c.clave) || {}).escrito && String(m.get(p.c.clave).escrito).slice(0, 10) >= p.ultimo);
      sumar(esp.sort((a, b) => a.contacto.localeCompare(b.contacto)), 'Esperando', 'esc');
      sumar(A.personas.filter(p => p.c && extras.has(p.c.clave)), 'No es de hoy', 'cola');
      const top = new Set(A.personas.filter(p => p.n >= 5).sort((a, b) => b.n - a.n).slice(0, Math.min(20, Math.ceil(A.personas.filter(p => p.c).length / 10))).map(p => p.c.clave));
      out.forEach(x => { x.top = top.has(x.clave); }); return out;
    }
    async function publicarNueva(forzar) {
      const n = nueva(), e = E(), A = n.A; if (armando || !e || !A || !e.calc || e.datos.estado !== 'ok' || !quien() || A.hoy !== hoy()) return;
      armando = true;
      try {
        await Promise.all([leerVinculos(forzar), leerParaCargar(forzar)]).catch(() => {});
        const marca = [A, vinc.ts, cargar.ts, quien()]; if (!forzar && lista() && marca.every((x, i) => x === visto[i])) return; visto = marca;
        const items = armarNuevos(A), h = JSON.stringify([hoy(), quien(), items]);
        if (h !== huella) { huella = h; poner('lista', { fecha: hoy(), usuario: quien(), ts: Date.now(), items, nueva: true, tope: A.R.por_dia }); }
      } finally { armando = false; }
      decorar();
    }
    async function publicar(forzar) {
      if (nueva()) return publicarNueva(forzar);
      const e = E(); if (armando || !e || !e.ag || !e.calc || e.datos.estado !== 'ok' || !quien() || e.ag.hoy !== hoy()) return;
      armando = true;
      try {
        await Promise.all([leerVinculos(forzar), leerParaCargar(forzar)]).catch(() => {});
        const marca = [e.ag, vinc.ts, cargar.ts, quien()];
        if (!forzar && lista() && marca.every((x, i) => x === visto[i])) return;
        visto = marca;
        const d = e.ag.dias.find(x => x.hoy), pend = new Map(), esp = new Map();
        if (d && d.fecha === hoy()) d.tarjetas.forEach(t => { if (t.estado === 'pendiente') pend.set(t.clave, t); });
        e.ag.dias.forEach(x => x.tarjetas.forEach(t => { if (t.estado === 'escribi' && !t.recurrente) esp.set(t.clave, t); }));
        // Los habituales a los que todavía no les toca por su ritmo reciben igual un mensaje por semana, contada desde su último pedido o contacto.
        const semanales = !d || d.fecha !== hoy() ? [] : [...e.ag.porCliente.values()].filter(t => {
          if (t.tipo !== 'habitual' || t.c.n === 1 || t.estado !== 'pendiente' || t.movido || t.dia <= hoy() || pend.has(t.clave)) return false;
          const con = t.c.contacto || t.contacto, ref = [t.c.ultimo, t.escrito || '', con && con.creado_en ? ymdAR(new Date(con.creado_en)) : ''].sort().pop();
          return hoy() >= proxima(ref);
        });
        const orden = (a, b) => a.seg - b.seg || a.nombre.localeCompare(b.nombre, 'es');
        const items = [...pend.values()].map(t => armarItem(t)).concat(semanales.map(t => armarItem(t, true))).sort(orden).concat([...esp.values()].map(t => armarItem(t)).sort((a, b) => a.escrito.localeCompare(b.escrito) || orden(a, b)));
        // El cupo del día se elige una sola vez: primero a quienes nunca se les escribió, después a los que hace más que no se les escribe; dentro de eso, los que más seguido compraban.
        let cupo = leer('cupo', null);
        if (!cupo || cupo.fecha !== hoy()) poner('cupo', cupo = { fecha: hoy(), claves: items.filter(x => x.tope && x.estado === 'pend' && !x.freno).sort((a, b) => a.escrito.localeCompare(b.escrito) || orden(a, b)).slice(0, TOPE).map(x => x.clave) });
        items.forEach(x => { if (x.tope && x.estado === 'pend' && !x.freno && !cupo.claves.includes(x.clave)) x.estado = 'cola'; });
        const top = frecuentes(e); items.forEach(x => { x.top = top.has(x.clave); });
        const h = JSON.stringify([hoy(), quien(), items]);
        if (h !== huella) { huella = h; poner('lista', { fecha: hoy(), usuario: quien(), ts: Date.now(), items }); }
      } finally { armando = false; }
      decorar();
    }

    // ── Pedidos que llegan desde WhatsApp ──
    // Volver a mirar la base justo antes de escribir: otra PC pudo anotar algo.
    async function revisar(clave) {
      const al = almacen(); if (!al) throw new Error('Entrá a Marcial con tu usuario');
      const [r] = await Promise.all([al.cargar(), leerParaCargar(true)]);
      if (r.estado !== 'ok') throw new Error(r.mensaje || 'Marcial no pudo leer la agenda');
      if (!r.agendaOk) throw new Error('Marcial no pudo leer la agenda');
      const a = r.agenda.find(x => x.clave === clave), pausa = r.decisiones.some(x => x.clave === clave && x.tipo === 'pausa');
      const st = global('state'), c = cliente(clave), nuevo = ((st && st.pedidos) || []).some(p => norm(p.cliente) === clave && !p.eliminado_en && p.estado !== 'Cancelado' && !String(p.notas || '').startsWith('🔁 REPOSICIÓN') && c && String(p.fechaPedido || p.fecha).slice(0, 10) > c.ultimo);
      return { escrito: a && a.escrito ? String(a.escrito).slice(0, 10) : '', freno: pausa ? 'Quedó sin seguimiento' : nuevo ? 'Ya cargaron un pedido nuevo' : cargar.nombres.has(clave) ? 'Tiene un pedido para cargar' : '' };
    }
    async function buscar(clave, q, nombre) {
      const sb = global('sb'), c = cliente(clave) || (nombre && { nombre, opciones: [], ultimo: '' }); if (!sb || !c) throw new Error('Actualizá la agenda de Marcial');
      const comunes = new Set(['para', 'casa', 'bar', 'resto', 'pizzeria', 'rotiseria', 'kiosco', 'almacen', 'burger', 'santa', 'san']);
      const pal = q ? [q] : [...new Set(norm(c.nombre).replace(/[^a-z0-9ñ ]/g, ' ').split(' ').filter(w => w.length >= 3))].sort((a, b) => comunes.has(a) - comunes.has(b) || b.length - a.length).slice(0, 3);
      const rs = await Promise.all(pal.map(q => sb.rpc('wa_contacts_page', { p_query: q, p_client: null, p_offset: 0, p_limit: 20 })));
      if (rs.length && rs.every(r => r.error)) throw new Error('Marcial no pudo buscar los contactos');
      const m = new Map();
      (q ? [] : c.opciones || []).forEach(t => m.set(t, { tel: t, nombre: 'Vinculado en Marcial', nota: vinc.compartidos.has(t) ? 'También figura para otro cliente' : 'Hay más de un número: elegí el correcto', pts: 9 }));
      rs.forEach(r => (r.data || []).forEach(x => {
        const t = telLimpio(x.phone_number); const ajeno = x.linked_client_name && norm(x.linked_client_name) !== clave ? x.linked_client_name : ''; if (!t || (ajeno && !q)) return;
        const n = norm(x.display_name), pts = q ? (ajeno ? 1 : 2) : pal.filter(p => n.includes(p)).length; if (!pts || m.has(t)) return;
        const u = x.last_inbound_at && ymdAR(new Date(x.last_inbound_at));
        m.set(t, { tel: t, nombre: x.display_name || 'Sin nombre', key: x.contact_key, pts, ajeno, nota: ajeno ? `Ya está vinculado a ${ajeno}` : u ? (u === c.ultimo ? `Te escribió el ${corta(u)}, el mismo día de su último pedido` : `Último mensaje: ${corta(u)}`) : 'Sin mensajes registrados' });
      }));
      return [...m.values()].sort((a, b) => b.pts - a.pts).slice(0, q ? 8 : 5);
    }
    // Marcial contestó que no (sin permiso, cliente o contacto que no corresponde): repetirlo daría siempre lo mismo.
    // El 401 es la sesión vencida, que se renueva sola: ese sí se reintenta.
    const falla = r => Object.assign(new Error(r.error.message), { rechazo: r.status !== 401 && ['42501', 'P0001', '40001'].includes(r.error.code) });
    const pausa = o => (o.tipo === 'vincular' ? Math.min(18e5, 3e4 * 2 ** ((o.veces || 1) - 1)) : 3e4);
    async function ejecutar(o) {
      if (o.usuario && o.usuario !== quien()) throw new Error(`Lo anotó ${o.usuario}: entrá a Marcial con ese usuario`);
      if (o.tipo === 'revisar') return revisar(o.clave);
      if (o.tipo === 'buscar') return buscar(o.clave, o.q, o.nombre);
      const sb = global('sb'), al = almacen(); if (!al || !quien()) throw new Error('Entrá a Marcial con tu usuario');
      if (o.tipo === 'pedido') {   // va a «Pedidos para cargar», igual que lo haría la app; el id evita duplicarlo
        const r = await sb.from('pedidos_a_cargar').upsert({ id: o.idPedido, autor: quien(), cliente: o.nombre, texto: o.texto }, { onConflict: 'id', ignoreDuplicates: true });
        if (r.error) throw new Error(r.error.message || 'No se pudo guardar'); cargar.ts = 0; try { W.PedidosACargar.refrescar(); } catch (e) { /* se ve en el próximo refresco */ } return true;
      }
      if (o.tipo === 'vincular') {
        if (!o.key) {   // número escrito a mano: se vincula si Marcial ya conoce ese contacto y no es de otro cliente
          const b = await sb.rpc('wa_contacts_page', { p_query: o.tel.slice(-10), p_client: null, p_offset: 0, p_limit: 20 }); if (b.error) throw falla(b);
          const x = (b.data || []).find(y => telLimpio(y.phone_number) === o.tel); if (!x || x.linked_client_name) return false; o = Object.assign({}, o, { key: x.contact_key });
        }
        const r = await sb.rpc('wa_review_client_link', { p_client: o.nombre, p_contact: o.key }); if (r.error) throw falla(r); vinc.ts = 0; return true; }
      const r = o.tipo === 'escribi' ? await al.escribi({ clave: o.clave, fecha: o.fecha })
        : o.tipo === 'contacto' ? await al.contactoRegistrar({ id: o.id, clave: o.clave, resultado: o.resultado, volver_el: o.volver, nota: o.nota || '', ciclo: o.ciclo }) : { ok: false, error: 'Acción desconocida' };
      if (!r || !r.ok) throw new Error((r && r.error) || 'No se pudo guardar');
      return true;
    }
    let procesando = false;
    async function procesar() {
      if (procesando || !quien()) return; procesando = true;
      const trabajo = async () => {
        let cambio = false; const trabados = new Set();   // lo de un mismo cliente se guarda en orden
        for (const o of ops()) {
          if (o.estado === 'ok') continue;
          const lectura = o.tipo === 'revisar' || o.tipo === 'buscar';
          if (!lectura && trabados.has(o.clave)) continue;
          if (!lectura && o.tipo !== 'vincular') trabados.add(o.clave);
          if ((o.desde && o.desde > Date.now()) || (o.estado === 'error' && Date.now() - (o.intento || 0) < pausa(o))) continue;
          if (lectura && (o.estado === 'error' || Date.now() - o.ts > 60000)) { if (Date.now() - o.ts > 60000) GM_deleteValue('op:' + o.id); continue; }
          try { const res = await ejecutar(o); const v = leer('op:' + o.id, null); if (v || !lectura) guardarOp(Object.assign({}, o, { estado: 'ok', res, error: '' })); if (!lectura) { cambio = true; trabados.delete(o.clave); } }
          catch (e) {
            const basta = o.tipo === 'vincular' && (e.rechazo || Date.now() - o.ts > 864e5);   // se da por cerrado sin vincular
            guardarOp(Object.assign({}, o, { estado: basta ? 'ok' : 'error', res: false, error: String((e && e.message) || e), intento: Date.now(), veces: (o.veces || 0) + 1 }));
          }
        }
        ops().filter(o => o.estado === 'ok' && Date.now() - o.ts > 6e5).forEach(o => GM_deleteValue('op:' + o.id));
        if (cambio) { try { await W.SegUI.cargarDatos(true); } catch (e) { /* la app se actualiza sola */ } setTimeout(() => publicar(true), 400); }
      };
      try { if (navigator.locks) await navigator.locks.request('mk-seg-ops', { ifAvailable: true }, l => (l ? trabajo() : null)); else await trabajo(); } finally { procesando = false; }
    }
    // Un aviso que llega mientras se está guardando otro no se pierde: se vuelve a pasar.
    const avisar = () => { procesar(); setTimeout(procesar, 700); };
    let ultimasOps = '';
    setInterval(() => { const s = GM_listValues().filter(k => k.startsWith('op:')).join(); if (s !== ultimasOps || ops().some(o => o.estado !== 'ok')) { ultimasOps = s; procesar(); } }, 1000);
    GM_addValueChangeListener('timbre', avisar);
    ['dia', 'numeros', 'lista', 'grupo', 'bandeja'].forEach(k => GM_addValueChangeListener(k, () => { decorar(); if (dibujar) dibujar(); }));

    // ── Lo que se agrega a la pantalla ──
    let dibujar = null;   // redibuja «Clientes de hoy» cuando está abierto
    async function abrir(clave, g) {
      const it = cliente(clave); if (it) fijarGrupo(g || (it.estado === 'cola' ? it.etiqueta : grupoDe(it)));
      const id = uuid(); poner('abrir', { id, clave, ts: Date.now() });
      await esperar(900);
      if ((leer('visto', {}) || {}).id === id) return;   // ya hay un WhatsApp Web abierto: lo toma esa pestaña
      GM_openInTab('https://web.whatsapp.com/', { active: true });
    }
    // Solo abrir un chat, sin mensaje ni nada para anotar.
    async function abrirChatDe(tel) {
      const id = uuid(); poner('abrir', { id, tel, ts: Date.now() }); await esperar(900);
      if ((leer('visto', {}) || {}).id !== id) GM_openInTab('https://web.whatsapp.com/', { active: true });
    }
    const estilo = document.createElement('style');
    estilo.textContent = `html.mk-on #cl-raiz [data-op="elegir-hoy"]{display:none!important}.mk-acc{display:flex;gap:6px;align-items:center;justify-content:flex-end}.mk-b{font-family:inherit;font-weight:600;font-size:13px;line-height:1.2;border:1px solid #102842;background:#102842;color:#fff;border-radius:9px;padding:8px 12px;cursor:pointer;min-width:104px;min-height:34px}
      .mk-b:hover{background:#1c3f63}.mk-b:focus-visible{outline:3px solid #5b9ee0;outline-offset:2px}.mk-b.cl{background:#fff;color:#102842;border-color:#c5d0dc;min-width:0}.sv-task:has(.mk-b) .sv-resp{white-space:normal;min-width:0;overflow-wrap:anywhere;line-height:1.25}.mk-s{margin-top:4px;font-size:13px;font-weight:600;color:#1d5a96}.mk-s.am{color:#8a5300}.mk-s.ok{color:#14713f}
      .mk-top{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin:0 0 18px;padding:16px 20px;border-radius:14px;background:#102842;color:#fff;font-family:inherit}.mk-top b{display:block;font-size:18px}.mk-top span{font-size:14px;color:#c9d8e8}.mk-top .mk-b{background:#fff;color:#102842;border-color:#fff;font-size:15px;padding:11px 18px}.mk-top .mk-b:hover{background:#e4eefb}
      html.mk-on #sc-raiz [data-sc="sg-preparar"]{display:none!important}
      dialog.mk-h,dialog.mk-d{margin:auto!important}dialog.mk-h{width:min(860px,96vw);height:min(860px,94vh);max-width:none;max-height:none;border:0;border-radius:16px;padding:0;overflow:hidden;color:#17293d;font:15px/1.45 system-ui;box-shadow:0 16px 60px #10284255}dialog.mk-h[open]{display:flex;flex-direction:column}dialog.mk-h::backdrop{background:#10284266}
      dialog.mk-h,dialog.mk-d,dialog.mk-h *,dialog.mk-d *{font-family:"Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;box-sizing:border-box}
      .mk-h .cab{background:#102842;color:#fff;padding:14px 14px 16px 22px}.mk-h .cab .fila{gap:4px;flex-wrap:nowrap}.mk-h .cab h2{margin:0;font-size:21px;flex:1;color:#fff}.mk-h .cab button{border:0;background:none;color:#dbe6f2;font-size:14px;font-weight:600;min-width:38px;min-height:38px;padding:0 12px;border-radius:9px;cursor:pointer}.mk-h .cab button:hover{background:#ffffff1f;color:#fff}.mk-h .cab button:focus-visible{outline:3px solid #8ec0f5}
      .mk-h .av{display:flex;align-items:center;gap:14px;margin:6px 8px 0 0;font-size:14px;color:#c9d8e8}.mk-h .av i{flex:1;height:6px;border-radius:6px;background:#ffffff26;overflow:hidden}.mk-h .av i u{display:block;height:100%;background:#f5c842;border-radius:6px}
      .mk-h .her{padding:16px 22px 14px;border-bottom:1px solid #e1e8f0;display:grid;gap:14px}.mk-h .fila{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.mk-h input[type=search]{flex:1;min-width:180px;min-height:44px;font-size:15px;border:1px solid #c5d0dc;border-radius:10px;padding:8px 14px;background:#fff;color:inherit;margin:0}.mk-h input:focus-visible,.mk-h .gr:focus-visible{outline:3px solid #5b9ee0;outline-offset:1px}
      .mk-h .gr{font-size:14px;border:1px solid #d3dce6;background:#fff;color:#17293d;border-radius:99px;padding:7px 14px;cursor:pointer}.mk-h .gr:hover{border-color:#102842}.mk-h .gr.am{color:#8a5300;border-color:#e3c48f}.mk-h .gr[aria-pressed=true]{background:#102842;color:#fff;border-color:#102842}.mk-h .gr[disabled]{opacity:.5}
      .mk-h .res{width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;text-align:left;border:1px solid #d3dce6;border-radius:11px;background:#fff;color:#17293d;padding:10px 14px;font-size:14px;cursor:pointer}.mk-h .res:hover{border-color:#102842}.mk-h .res b{font-weight:600}.mk-h .res.si{background:#e9f6ef;border-color:#a9d9bf}.mk-h .res.si span{color:#0b6b41;font-weight:600}.mk-h .res[aria-pressed=true]{background:#102842;border-color:#102842;color:#fff}.mk-h .res[aria-pressed=true] span{color:#fff}
      .mk-h .pri{min-height:44px;font-size:15px;padding:9px 20px;border-radius:10px}
      .mk-h ul{list-style:none;margin:0;padding:0 22px 20px;overflow:auto;flex:1}.mk-h li{padding:14px 0;border-bottom:1px solid #e7edf3}.mk-h li .r{display:flex;gap:10px;align-items:center}.mk-h li .r>div{flex:1;min-width:0;overflow-wrap:anywhere}.mk-h li b.no{font-size:16px;font-weight:650}.mk-h li p{margin:1px 0 0;color:#50647a;font-size:14px}.mk-h li p.up{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mk-h .pi{font-size:12px;font-weight:600;background:#e8eef5;border-radius:99px;padding:2px 9px;margin-left:8px;white-space:nowrap}.mk-h .pi.fr{background:#fdf1cd;color:#6b4a00}.mk-h .mas{border:1px solid transparent;background:none;color:#50647a;border-radius:9px;min-width:38px;min-height:36px;font-size:20px;line-height:1;cursor:pointer}.mk-h .mas:hover,.mk-h .mas[aria-expanded=true]{background:#e8eef5;color:#102842}.mk-h .mas:focus-visible{outline:3px solid #5b9ee0}
      .mk-h .opc{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.mk-h li.ya .no{color:#50647a;font-weight:500}.mk-h li.nota{color:#50647a;font-size:14px;border:0}.mk-h li.vacio{color:#50647a;text-align:center;padding:40px 0;border:0}
      .mk-h .des{display:flex;align-items:center;gap:12px;background:#17293d;color:#fff;padding:12px 22px;font-size:14px}.mk-h .des span{flex:1}.mk-h .des button{background:none;border:1px solid #ffffff66;color:#fff;border-radius:9px;padding:7px 14px;font-size:14px;font-weight:600;cursor:pointer}.mk-h .des button:hover{background:#ffffff1f}
      .mk-d .chips{display:flex;gap:7px;flex-wrap:wrap;margin:8px 0 12px}.mk-d .gr{font-size:14px;border:1px solid #c5d0dc;background:#fff;color:#17293d;border-radius:99px;padding:7px 14px;cursor:pointer}.mk-d .gr:hover{border-color:#102842}.mk-d .gr[aria-pressed=true]{background:#102842;color:#fff;border-color:#102842}.mk-d h3{font-size:14px;margin:16px 0 8px}.mk-d .er{color:#b3261e;font-weight:600;font-size:14px}.mk-d input[type=date]{min-height:36px;border:1px solid #c5d0dc;border-radius:9px;padding:4px 10px;background:#fff;color:inherit;font-size:14px}
      dialog.mk-r{width:min(720px,96vw);max-height:92vh;overflow:auto;padding:22px 24px}.mk-r .cz{display:flex;align-items:center;gap:8px;margin-bottom:14px}.mk-r .cz h2{flex:1;margin:0}.mk-r .ti{font-size:17px;line-height:1.5;margin:0 0 16px}.mk-r .nu{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:1px;background:#e1e8f0;border:1px solid #e1e8f0;border-radius:12px;overflow:hidden}.mk-r .nu div{background:#fff;padding:13px 15px}.mk-r .nu b{display:block;font-size:25px;line-height:1.15;font-weight:650;font-variant-numeric:tabular-nums}.mk-r .nu span{font-size:13.5px;color:#50647a}.mk-r .nu em{display:block;font-style:normal;font-size:13px;color:#50647a;margin-top:2px}
      .mk-r table{border-collapse:collapse;width:100%;font-size:14px}.mk-r th{text-align:left;font-weight:500;color:#50647a;padding:5px 10px 5px 0}.mk-r td{padding:7px 10px 7px 0;border-top:1px solid #e7edf3}.mk-r td:not(:first-child),.mk-r th:not(:first-child){text-align:right;font-variant-numeric:tabular-nums}.mk-r .pq{color:#50647a;font-size:13.5px;margin:6px 0 0}
      @media(max-width:760px){.mk-acc{flex-direction:column;align-items:stretch}}
      dialog.mk-d{width:min(560px,94vw);border:0;border-radius:16px;padding:20px;color:#17293d;font:15px/1.45 system-ui;box-shadow:0 16px 60px #10284255}dialog.mk-d::backdrop{background:#10284266}dialog.mk-d h2{margin:0 0 4px;font-size:20px}dialog.mk-d label{display:grid;gap:4px;margin-top:12px;font-weight:600}dialog.mk-d textarea{height:62px;font-weight:400;resize:vertical}dialog.mk-d label.op{display:flex;gap:9px;font-weight:400;align-items:start}dialog.mk-d .pie{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}dialog.mk-d textarea{width:100%;box-sizing:border-box;font-family:inherit;font-size:14px;border:1px solid #c5d0dc;border-radius:9px;padding:9px;background:#fff;color:inherit}`;
    document.head.append(estilo);
    let pintando = false;
    // En Hoy: un solo botón, en el lugar del que copiaba la lista. Los verdes de cada persona son los de Marcial.
    function decorarNuevo(l) {
      const dia = document.querySelector('#cl-raiz .cl-dia'), viejo = dia && dia.querySelector('.mk-ir'), n = l.items.filter(contesto).length, t = 'Escribirles por WhatsApp' + (n ? ` · ${n === 1 ? '1 te contestó' : `${n} te contestaron`}` : '');
      const va = !!dia && l.nueva && l.items.length > 0;
      if (va && !viejo) dia.append(el('button', { type: 'button', class: 'cl-btn cl-fuerte mk-ir', on: clientesDeHoy }, t)); else if (va && viejo.textContent !== t) viejo.textContent = t; else if (!va && viejo) viejo.remove();
      document.documentElement.classList.toggle('mk-on', va);
    }
    // Los botones de WhatsApp de la pantalla nueva: el chat se abre en la pestaña de WhatsApp Web que ya está, con el mensaje puesto,
    // y «Le escribimos» se anota recién cuando salió. A quien no es cliente lo sigue abriendo Marcial, que cuida a cuántos se les escribe por día.
    document.addEventListener('click', ev => {
      const n = nueva(), l = lista(); if (!n || !n.A || !l || !l.nueva || l.usuario !== quien()) return;
      const a = ev.target.closest && ev.target.closest('#cl-raiz a[href^="https://wa.me/"],#clModal a[href^="https://wa.me/"]');
      if (a) { const tel = telLimpio(a.getAttribute('href').split('?')[0]); if (!tel) return; ev.preventDefault(); ev.stopImmediatePropagation(); return void abrirChatDe(tel); }
      const b = ev.target.closest && ev.target.closest('#cl-raiz [data-op="escribir"],#clModal [data-op="escribir"]'); if (!b || b.disabled) return;
      const fi = b.closest('#clModal'), nom = fi && (fi.querySelector('#cl-f-t') || {}).textContent, p = fi ? n.A.personas.find(x => x.c && x.nombre === nom) : n.A.porId.get(b.dataset.id); if (!p || !p.c) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      const k = p.c.clave, ta = fi && fi.querySelector('[data-mensaje]'), texto = ta && ta.value.trim(); extras.set(k, { texto: texto || '' });
      publicarNueva(true).then(() => (cliente(k) ? abrir(k) : null));
    }, true);
    function decorar() {
      const l = lista(); if (pintando || !l || l.usuario !== quien()) return; pintando = true;
      try {
        if (nueva()) return decorarNuevo(l);
        const porClave = new Map(l.items.map(x => [x.clave, x])), d = dia();
        document.querySelectorAll('#sc-raiz li.sv-task[data-k]').forEach(li => {
          const c = porClave.get(li.dataset.k), h = c && d.hecho[c.clave], sig = !c || c.estado !== 'pend' ? [c && c.estado === 'cola' ? 'Queda para otro día' : (c && c.semana) || '', 'ok'] : h ? [h, 'ok'] : c.freno ? [c.freno, 'ok'] : !telDe(c) ? ['Falta confirmar su número', 'am'] : ['', ''];
          const btn = c && c.estado === 'pend' && !h && !c.freno ? (telDe(c) ? 'Escribirle' : 'Buscar número') : '', marca = btn + '|' + sig.join('|');
          if (li.dataset.mk === marca) return; li.dataset.mk = marca;
          li.querySelectorAll('.mk-b,.mk-s').forEach(x => x.remove());
          if (sig[0]) li.querySelector('.sv-task-n').append(el('div', { class: 'mk-s ' + sig[1] }, sig[0]));
          if (btn) { let acc = li.querySelector('.mk-acc'); const nat = li.querySelector('button.sv-btn'); if (!acc && nat) { acc = el('span', { class: 'mk-acc' }); nat.replaceWith(acc); acc.append(nat); } if (acc) acc.prepend(el('button', { type: 'button', class: 'mk-b', on: ev => { ev.stopPropagation(); abrir(c.clave); } }, btn)); }
        });
        // Un solo lugar para trabajar: reemplaza en esta PC al botón que copiaba la lista para ChatGPT.
        const kpis = document.querySelector('#sc-raiz .sv-kpis'), viejo = document.querySelector('#sc-raiz .mk-top');
        const n = g => delGrupo(g).filter(libre).length, det = [[n('Habitual'), 'habitual', 'habituales'], [n('Volver a escribir'), 'para volver a escribirle', 'para volver a escribirles'], [n('Mensaje semanal'), 'mensaje semanal', 'mensajes semanales'], [n('Dejó de comprar') + n('Única compra'), 'para recuperar', 'para recuperar']].filter(x => x[0]).map(x => `${x[0]} ${x[0] === 1 ? x[1] : x[2]}`).join(' · ');
        const t = (l.items.length ? det || 'Los habituales ya están al día' : 'No hay nadie para hoy') + (x => (x ? ` · ${x === 1 ? '1 te contestó' : `${x} te contestaron`}` : ''))(l.items.filter(contesto).length) + (feriado(hoy()) ? ' · Hoy es feriado' : '');
        if (kpis && l.items.length && (!viejo || viejo.dataset.t !== t)) {
          const caja = el('div', { class: 'mk-top' }, el('div', {}, el('b', {}, 'Clientes de hoy'), el('span', {}, t)), el('button', { type: 'button', class: 'mk-b', on: clientesDeHoy }, 'Escribirles por WhatsApp')); caja.dataset.t = t;
          if (viejo) viejo.replaceWith(caja); else kpis.before(caja);
        } else if (viejo && !l.items.length) viejo.remove();
        document.documentElement.classList.toggle('mk-on', !!document.querySelector('#sc-raiz .mk-top'));
      } finally { pintando = false; }
    }
    // ── Anotar desde la lista, sin abrir el chat ──
    // Espera 8 segundos antes de guardarse en Marcial, para poder deshacerlo.
    let ult = null;
    function anotarAca(c, o, texto, ev) {
      const x = guardarOp(Object.assign({ id: uuid(), ts: Date.now(), estado: 'pend', usuario: quien(), clave: c.clave, desde: Date.now() + 8000 }, o));
      ult = { op: x.id, clave: c.clave, nombre: c.nombre, texto, antes: dia().hecho[c.clave] || '', hasta: x.desde }; if (ev) apuntar(ev.t, c.clave, Object.assign({ op: x.id, g: c.etiqueta }, ev));
      hecho(c.clave, texto); setTimeout(() => { if (dibujar) dibujar(); }, 8100);
    }
    function deshacerAca() {
      const u = ult; ult = null; if (!u) return; const o = u.op && leer('op:' + u.op, null);
      if (u.op && (!o || o.estado === 'ok' || o.desde <= Date.now())) return dibujar && dibujar();
      if (u.op) { GM_deleteValue('op:' + u.op); borrarEv(u.op); } hecho(u.clave, u.antes); if (dibujar) dibujar();
    }
    function anotarMotivo(c) {
      const d = el('dialog', { class: 'mk-d', 'aria-labelledby': 'mk-mt' }), ta = el('textarea', { 'aria-label': 'Detalle del motivo', maxlength: '400', placeholder: 'Detalle (opcional)' }), er = el('div', { class: 'er', role: 'alert' }), chips = el('div', { class: 'chips' }); let mot = '';
      const gr = (t, on, p) => el('button', { type: 'button', class: 'gr', 'aria-pressed': String(!!p), on }, t);
      const ver = () => chips.replaceChildren(...MOT.map(([t]) => gr(t, () => { mot = t; er.textContent = ''; ver(); const b = chips.querySelector('[aria-pressed=true]'); if (b) b.focus(); }, t === mot)));
      const listo = v => { const f = faltaMot(mot, ta.value, v); if (f) { er.textContent = f; return; } const m = MOT.find(x => x[0] === mot); d.close();
        anotarAca(c, { tipo: 'contacto', resultado: m[1], volver: v, nota: notaMot(mot, ta.value), ciclo: c.ultimo }, `${mot} · volver el ${larga(v)}`, { t: 'mot', mot }); };
      const f = el('input', { type: 'date', min: mas(hoy(), 1), max: mas(hoy(), 120), 'aria-label': 'Otra fecha' }); f.addEventListener('change', () => { if (f.value) listo(f.value); });
      ver(); const sem = proxima(hoy());
      d.append(el('h2', { id: 'mk-mt' }, `¿Por qué no pidió ${c.nombre}?`), chips, ta, er, el('h3', {}, '¿Cuándo le volvemos a escribir?'), el('div', { class: 'chips' }, el('button', { type: 'button', class: 'mk-b', on: () => listo(sem) }, `En una semana, ${larga(sem)}`), fechasMot().map(x => gr(larga(x), () => listo(x))), f),
        el('div', { class: 'pie' }, el('button', { type: 'button', class: 'mk-b cl', on: () => d.close() }, 'Cancelar')));
      d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
    }
    function clientesDeHoy() {
      if (document.querySelector('dialog.mk-h')) return;
      const d = el('dialog', { class: 'mk-h', 'aria-labelledby': 'mk-ht' }), chips = el('div', { class: 'fila', role: 'group', 'aria-label': 'Grupos' }), acc = el('div', { class: 'fila' }), ul = el('ul', {}), q = el('input', { type: 'search', placeholder: 'Buscar un cliente de hoy', 'aria-label': 'Buscar un cliente de hoy' });
      const b = (t, on, cls) => el('button', { type: 'button', class: 'mk-b ' + (cls || ''), on }, t), emp = el('span', {}), av = el('div', { class: 'av' }), resp = el('div', {}), pie = el('div', { role: 'status' }); let abierto = '';
      const elegir = k => { q.value = ''; abierto = ''; fijarGrupo(k); dibujar(); ul.scrollTop = 0; };
      const fila = (c, g) => {
        const h = dia().hecho[c.clave], esp = c.estado === 'esc', listo = !esp && (h || c.freno), tel = telDe(c), en = !listo && (!esp || contesto(c)) && entrante(c), mas = abierto === c.clave;
        const estado = en ? el('div', { class: 'mk-s ok' }, en.t) : h || listo ? el('div', { class: 'mk-s ok' }, h || listo) : c.estado === 'cola' && tel ? el('div', { class: 'mk-s' }, 'Queda para otro día') : !tel ? el('div', { class: 'mk-s am' }, 'Falta vincular su WhatsApp') : null;
        const items = c.ult ? c.ult.items.join(', ') : '', cerrar = f => () => { abierto = ''; f(); };
        return el('li', { class: listo ? 'ya' : '' }, el('div', { class: 'r' }, el('div', {}, el('b', { class: 'no' }, c.nombre), c.top ? el('span', { class: 'pi fr', title: 'Está entre los 20 clientes con más pedidos' }, '★ Frecuente') : null, b1() || g === SINWA ? el('span', { class: 'pi' }, esp ? 'Esperando' : c.etiqueta) : null, el('p', {}, c.motivo),
            !listo && items ? el('p', { class: 'up', title: items }, `Último pedido: ${items}`) : null, !listo && c.previo ? el('p', {}, `La última vez: ${c.previo}`) : null, estado, c.repo.length ? el('div', { class: 'mk-s am' }, 'Tiene una reposición pendiente') : null),
          listo ? (h === 'Hoy no' ? b('Volver a ponerlo', () => { hecho(c.clave, ''); dibujar(); }, 'cl') : null) : [b(en ? 'Ver mensaje' : esp ? 'Ver si contestó' : tel ? 'Escribirle' : 'Vincular', () => abrir(c.clave, g === SINWA ? g : ''), (esp && !en) || !tel ? 'cl' : ''),
            el('button', { type: 'button', class: 'mas', 'aria-label': `Más opciones para ${c.nombre}`, 'aria-expanded': String(mas), on: () => { abierto = mas ? '' : c.clave; dibujar(); const x = ul.querySelector(mas ? '.mas' : '.opc button'); if (x && !mas) x.focus(); } }, '⋯')]),
          mas && !listo ? el('div', { class: 'opc' }, esp ? null : b('Ya le escribí', cerrar(() => anotarAca(c, { tipo: 'escribi', fecha: hoy() }, 'Escrito hoy', { t: 'env', m: 'fuera' })), 'cl'), b('Anotar motivo', cerrar(() => anotarMotivo(c)), 'cl'),
            esp ? b('No contestó', cerrar(() => anotarAca(c, { tipo: 'contacto', resultado: 'no_contesto', volver: null, nota: '', ciclo: c.ultimo }, 'No contestó', { t: 'nc' })), 'cl') : b('Hoy no', cerrar(() => { ult = { clave: c.clave, nombre: c.nombre, texto: 'Hoy no', antes: '', hasta: Date.now() + 8000 }; hecho(c.clave, 'Hoy no'); setTimeout(() => { if (dibujar) dibujar(); }, 8100); }), 'cl')) : null);
      };
      const b1 = () => norm(q.value);
      dibujar = () => {
        const l = lista(), g = grupo(), bus = b1(), its = l ? l.items : [], foco = document.activeElement && chips.contains(document.activeElement);
        const quedan = its.filter(libre).length, hechos = Object.values(dia().hecho).filter(x => x !== 'Hoy no').length, u = el('u'); u.style.width = `${Math.round(100 * hechos / Math.max(1, hechos + quedan))}%`;
        av.replaceChildren(el('span', {}, `${hechos === 1 ? '1 hecho' : `${hechos} hechos`} · ${quedan === 1 ? 'queda 1' : `quedan ${quedan}`}`), el('i', {}, u));
        const chip = (k, t, n, cls) => el('button', { type: 'button', class: 'gr ' + (cls || ''), 'aria-pressed': String(k === g && !bus), on: () => elegir(k) }, `${t} (${n})`), sin = delGrupo(SINWA).length;
        chips.replaceChildren(...grupos().filter(x => x[0] !== 'Esperando').map(([k, t]) => [k, t, delGrupo(k)]).filter(x => x[2].length || x[0] === g).map(([k, t, xs]) => chip(k, t, xs.filter(libre).length)), ...(sin || g === SINWA ? [chip(SINWA, SINWA, sin, 'am')] : []));
        if (foco) { const a = chips.querySelector('[aria-pressed=true]'); if (a) a.focus(); }
        const es = delGrupo('Esperando'), con = es.filter(contesto).length;
        resp.replaceChildren(...(es.length || g === 'Esperando' ? [el('button', { type: 'button', class: 'res' + (con ? ' si' : ''), 'aria-pressed': String(g === 'Esperando' && !bus), on: () => elegir('Esperando') }, el('b', {}, `Esperando respuesta (${es.length})`), el('span', {}, con ? (con === 1 ? '1 te contestó' : `${con} te contestaron`) : 'Ninguna respuesta nueva'))] : []));
        const xs = bus ? its.filter(c => norm(c.nombre).includes(bus)) : delGrupo(g), prox = delGrupo(g).find(turno);
        emp.replaceChildren(...(prox && !bus ? [b(g === 'Esperando' ? 'Revisar respuestas' : g === SINWA ? 'Vincular de corrido' : `${hechos ? 'Seguir' : 'Empezar'} con ${prox.nombre.length > 24 ? prox.nombre.slice(0, 23) + '…' : prox.nombre}`, () => { const p = delGrupo(grupo()).find(turno); if (p) abrir(p.clave, g === SINWA ? g : ''); }, 'pri')] : []));
        const cola = !bus && ['Dejó de comprar', 'Única compra', 'Recuperar'].includes(g) ? its.filter(x => x.estado === 'cola').length : 0;
        const cerr = c => Number(c.estado === 'pend' && !libre(c)), y = ul.scrollTop;
        ul.replaceChildren(...(xs.length ? [...xs].sort((a, c) => cerr(a) - cerr(c)).map(c => fila(c, g)) : [el('li', { class: 'vacio' }, bus ? 'Ningún cliente de hoy se llama así.' : 'No queda nadie en este grupo.')]), ...(cola ? [el('li', { class: 'nota' }, `Van ${(l && l.tope) || TOPE} por día${l && l.nueva ? '' : ' entre los que dejaron de comprar y los que compraron una vez'}. ${cola === 1 ? 'Queda 1' : `Quedan ${cola}`} para los próximos días; si querés escribirle hoy a uno, buscalo por su nombre.`)] : [])); ul.scrollTop = y;
        const v = ult && ult.hasta > Date.now(); pie.className = v ? 'des' : ''; pie.replaceChildren(...(v ? [el('span', {}, `${ult.nombre}: ${ult.texto}`), el('button', { type: 'button', on: deshacerAca }, 'Deshacer')] : []));
      };
      q.addEventListener('input', () => { abierto = ''; dibujar(); ul.scrollTop = 0; });
      acc.append(emp, q);
      d.append(el('div', { class: 'cab' }, el('div', { class: 'fila' }, el('h2', { id: 'mk-ht' }, 'Clientes de hoy'), el('button', { type: 'button', on: () => resumen('hoy') }, 'Resumen'), el('button', { type: 'button', on: configurar }, 'Mensajes'), el('button', { type: 'button', 'aria-label': 'Cerrar', on: () => d.close() }, '✕')), av), el('div', { class: 'her' }, chips, resp, acc), ul, pie);
      ['pointermove', 'pointerdown', 'keydown', 'wheel'].forEach(k => d.addEventListener(k, () => latir(true), { passive: true }));
      d.addEventListener('close', () => { dibujar = null; latio = 0; latir(false); d.remove(); }); dibujar(); document.body.append(d); d.showModal(); latir(true);
    }

    // ── Resúmenes ──
    function pedidosPorCliente() {
      const st = global('state'), m = new Map();
      ((st && st.pedidos) || []).forEach(p => { if (p.eliminado_en || p.estado === 'Cancelado' || String(p.notas || '').startsWith('🔁 REPOSICIÓN')) return; const k = norm(p.cliente), f = String(p.fechaPedido || p.fecha || '').slice(0, 10); if (!f) return; if (!m.has(k)) m.set(k, []); m.get(k).push(f); });
      return m;
    }
    const tasa = (a, b) => (b ? `${Math.round(100 * a / b)}%` : '');
    const rato = s => { const m = Math.round(s / 60); return m < 1 ? 'menos de 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim(); };
    const unos = (n, a, b) => (n ? `${n} ${n === 1 ? a : b}` : `ninguno ${a}`);
    function medir(desde, hasta, ped) {
      const env = new Map(), motivos = {}, tocados = new Set(), porMsj = {}; let seg = 0;
      const todo = []; for (let f = desde; f <= hoy(); f = mas(f, 1)) { const d = reg(f); if (f <= hasta) seg += d.seg; d.ev.forEach(e => todo.push(Object.assign({ f }, e))); }
      todo.filter(e => e.f <= hasta).forEach(e => {
        if (e.t !== 'cont') tocados.add(e.f + e.clave);
        if (e.t === 'env' && !env.has(e.f + e.clave)) env.set(e.f + e.clave, e);
        if (e.t === 'mot') motivos[e.mot] = (motivos[e.mot] || 0) + 1;
      });
      let cont = 0, pid = 0, rec = 0;
      env.forEach(e => {
        // cada respuesta o pedido cuenta una sola vez, para el último mensaje anterior
        const sig = todo.find(x => x.t === 'env' && x.clave === e.clave && x.f > e.f) || { ts: Infinity, f: '9999' };
        const des = todo.filter(x => x.clave === e.clave && x.ts > e.ts && x.ts < sig.ts && x.f <= mas(e.f, 7)), p = des.some(x => x.t === 'ped' && x.f <= mas(e.f, 3)) || (ped.get(e.clave) || []).some(f => f >= e.f && f <= mas(e.f, 3) && f < sig.f), c = p || des.some(x => ['cont', 'mot', 'ped'].includes(x.t));
        const k = porMsj[e.m || 'otro'] = porMsj[e.m || 'otro'] || { env: 0, cont: 0, pid: 0 }; k.env++; if (c) { cont++; k.cont++; } if (p) { pid++; k.pid++; if (['Dejó de comprar', 'Única compra', 'Recuperar'].includes(e.g)) rec++; }
      });
      return { env: env.size, cont, pid, rec, seg, motivos, porMsj, tocados: tocados.size, horas: todo.filter(e => e.t === 'cont' && e.f <= hasta && e.h != null).map(e => e.h) };
    }
    // Clientes con 3 mensajes o más seguidos sin contestar ni pedir.
    function sinRespuesta(ped) {
      const m = new Map(); for (let f = mas(hoy(), -60); f <= hoy(); f = mas(f, 1)) reg(f).ev.forEach(e => { const x = m.get(e.clave) || { n: 0, f: '' }; if (e.t === 'env') { if (x.f !== f) { x.n++; if (!x.d) x.d = f; } x.f = f; } else if (['cont', 'mot', 'ped'].includes(e.t)) { x.n = 0; x.d = ''; } m.set(e.clave, x); });
      const A = nueva() && nueva().A, nom = k => (A ? A.porId.get('c:' + k) : E().ag.porCliente.get(k)) || { nombre: k };
      return [...m].filter(([k, x]) => x.n >= 3 && !(ped.get(k) || []).some(f => f >= x.d)).map(([k, x]) => ({ nombre: nom(k).nombre, n: x.n }));
    }
    function resumen(vista) {
      const ya = document.querySelector('dialog.mk-r'); if (ya) ya.close();
      const ped = pedidosPorCliente(), sem = vista === 'semana', lun = mas(hoy(), -((aF(hoy()).getDay() + 6) % 7)), a = medir(sem ? lun : hoy(), hoy(), ped), previa = sem ? medir(mas(lun, -7), mas(hoy(), -7), ped) : null;
      const l = lista(), quedan = l ? l.items.filter(libre).length : 0, salt = l ? l.items.filter(x => libre(x) && salteados().includes(x.clave)).length + Object.values(dia().hecho).filter(x => x === 'Hoy no').length : 0;
      const d = el('dialog', { class: 'mk-d mk-r', 'aria-labelledby': 'mk-rt' }), cmp = (k, f) => (previa && previa.tocados ? `antes ${f ? f(previa[k]) : previa[k]}` : ''), porc = (n, k) => [tasa(n, a.env) && `${tasa(n, a.env)} de los mensajes`, cmp(k)].filter(Boolean).join(' · ');
      const num = (v, t, e) => el('div', {}, el('b', {}, String(v)), el('span', {}, t), e ? el('em', {}, e) : null), mot = Object.entries(a.motivos).sort((x, y) => y[1] - x[1]);
      const nadie = !a.tocados, nomM = k => ({ marcial: 'El de Marcial', fuera: 'Anotado a mano', otro: 'Escrito por la persona' }[k] || (MSJ[k] || [k])[0]);
      const frase = nadie ? (sem ? 'Esta semana todavía no se anotó nada.' : 'Hoy todavía no se anotó nada.') : !a.env ? `${sem ? 'Esta semana' : 'Hoy'} no se mandaron mensajes con el seguimiento.` : `${sem ? `Esta semana ${a.env === 1 ? 'se mandó 1 mensaje' : `se mandaron ${a.env} mensajes`}` : `Se les escribió a ${unos(a.env, 'cliente', 'clientes')}`}: ${unos(a.cont, 'contestó', 'contestaron')} y ${unos(a.pid, 'pidió', 'pidieron')}.`;
      const h = [frase, a.seg ? `Tiempo: ${rato(a.seg)}${a.tocados ? ` (${rato(a.seg / a.tocados)} por cliente)` : ''}` : '', sem ? '' : `Quedan ${quedan}${salt ? `, ${unos(salt, 'salteado', 'salteados')}` : ''}`, a.rec ? `Recuperados: ${a.rec}` : '', mot.length ? `Motivos: ${mot.map(([k, n]) => `${n} ${k.toLowerCase()}`).join(', ')}` : ''].filter(Boolean);
      const tabla = Object.entries(a.porMsj).sort((x, y) => y[1].env - x[1].env), fr = [['Mañana', 0, 12], ['Mediodía', 12, 15], ['Tarde', 15, 20], ['Noche', 20, 24]].map(([t, x, y]) => [t, a.horas.filter(z => z >= x && z < y).length]), sr = sem ? sinRespuesta(ped) : [];
      const copiar = el('button', { type: 'button', class: 'mk-b cl', on: async () => { const t = [`Seguimiento · ${sem ? `semana del ${corta(lun)}` : larga(hoy())}`, ...h].join('\n'); try { await navigator.clipboard.writeText(t); copiar.textContent = 'Copiado'; } catch (e) { copiar.textContent = 'No se pudo copiar'; } } }, 'Copiar');
      const tab = (k, t) => el('button', { type: 'button', class: 'gr', 'aria-pressed': String((k === 'semana') === sem), on: () => resumen(k) }, t);
      d.append(el('div', { class: 'cz' }, el('h2', { id: 'mk-rt' }, 'Resumen'), tab('hoy', 'Hoy'), tab('semana', 'Esta semana')), el('p', { class: 'ti' }, frase));
      if (!nadie) d.append(el('div', { class: 'nu' }, num(rato(a.seg), 'de seguimiento', [a.seg >= 60 ? `${rato(a.seg / a.tocados)} por cliente` : '', cmp('seg', rato)].filter(Boolean).join(' · ')), num(a.env, a.env === 1 ? 'mensaje' : 'mensajes', cmp('env')), num(a.cont, 'contestaron', porc(a.cont, 'cont')), num(a.pid, 'pidieron', porc(a.pid, 'pid')), num(a.rec, a.rec === 1 ? 'recuperado' : 'recuperados', cmp('rec') || 'habían dejado de comprar'), sem ? num(a.env - a.cont, 'sin respuesta', previa.tocados ? `antes ${previa.env - previa.cont}` : '') : num(quedan, quedan === 1 ? 'queda' : 'quedan', salt ? unos(salt, 'salteado', 'salteados') : '')),
        mot.length ? el('div', {}, el('h3', {}, 'Por qué no pidieron'), el('table', {}, mot.map(([k, n]) => el('tr', {}, el('td', {}, k), el('td', {}, String(n)))))) : '');
      if (sem && !nadie) d.append(...[el('h3', {}, 'Qué mensaje funciona mejor'), a.env < 10 ? el('p', { class: 'pq' }, 'Todavía hay pocos mensajes para comparar. Aparece a partir de 10.') : el('table', {}, el('tr', {}, ['Mensaje', 'Mandados', 'Contestaron', 'Pidieron'].map(t => el('th', {}, t))), tabla.map(([k, x]) => el('tr', {}, el('td', {}, nomM(k)), el('td', {}, String(x.env)), el('td', {}, `${x.cont} (${tasa(x.cont, x.env)})`), el('td', {}, `${x.pid} (${tasa(x.pid, x.env)})`)))),
        el('h3', {}, 'A qué hora contestan'), a.horas.length < 5 ? el('p', { class: 'pq' }, 'Todavía hay pocas respuestas para saberlo.') : el('table', {}, fr.map(([t, n]) => el('tr', {}, el('td', {}, t), el('td', {}, String(n))))),
        sr.length ? el('h3', {}, 'No contestan después de 3 mensajes') : '', sr.length ? el('table', {}, sr.map(x => el('tr', {}, el('td', {}, x.nombre), el('td', {}, `${x.n} mensajes`)))) : ''].filter(Boolean));
      if (!nadie) d.append(el('p', { class: 'pq' }, `«Pidieron» cuenta los pedidos hechos hasta 3 días después del mensaje; algunos habrían pedido igual.${previa && previa.tocados ? ' «Antes» es la semana pasada a esta misma altura.' : ''} El tiempo es aproximado y se pausa a los 5 minutos sin uso. Todo sale de esta PC.`));
      d.append(el('div', { class: 'pie' }, nadie ? null : copiar, el('button', { type: 'button', class: 'mk-b', on: () => d.close() }, 'Cerrar')));
      d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
    }
    GM_listValues().filter(k => k.startsWith('reg:') && k.slice(4) < mas(hoy(), -75)).forEach(k => GM_deleteValue(k));
    function configurar() {
      const t = textos(), campos = {}, d = el('dialog', { class: 'mk-d', 'aria-labelledby': 'mk-dt' });
      const vin = el('input', { type: 'checkbox' }); vin.checked = !!leer('vincular', true);
      d.append(el('h2', { id: 'mk-dt' }, 'Mensajes del seguimiento'), el('div', {}, 'Se guardan en esta PC. Siempre los podés cambiar antes de mandar.'),
        ...Object.keys(MSJ).map(k => el('label', {}, MSJ[k][0], campos[k] = el('textarea', { maxlength: '1000' }, t[k]))),
        el('label', { class: 'op' }, vin, el('span', {}, 'Guardar también en Marcial los números que confirme, para todas las PC.')),
        el('div', { class: 'pie' }, el('button', { type: 'button', class: 'mk-b cl', on: () => d.close() }, 'Cancelar'), el('button', { type: 'button', class: 'mk-b', on: () => {
          const vacio = Object.values(campos).find(x => !x.value.trim()); if (vacio) return vacio.focus();
          poner('mensajes', Object.fromEntries(Object.entries(campos).map(([k, x]) => [k, x.value.trim()]))); poner('vincular', vin.checked); d.close();
        } }, 'Guardar')));
      d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
    }
    let espera; new MutationObserver(() => { clearTimeout(espera); espera = setTimeout(() => { decorar(); publicar(); }, 120); }).observe(document.body, { childList: true, subtree: true });
    setInterval(() => publicar(), 5000); publicar();
    avisoMarcial(); avisoPropio();
  }

  // ═══ Aviso de reparto: la página de Marcial es el puente entre quien atiende y WhatsApp Web ═══
  // Atiende Rentabilidad si está; si no, «avisoPropio». Las dos extensiones no comparten memoria: se hablan con avisos dentro de la página de Marcial.
  function avisoMarcial() {
    const decir = x => document.dispatchEvent(new CustomEvent('marcial-aviso:de-wa', { detail: JSON.stringify(x) }));
    const colas = () => GM_listValues().filter(k => k.startsWith('avo:')).map(k => leer(k)).filter(Boolean).sort((a, b) => a.ts - b.ts);
    // Lo que pasó en WhatsApp queda guardado hasta que Marcial lo anota. Si hay un corte se reintenta cada vez más espaciado y se abandona al día.
    const turnos = new Map(), pasar = o => decir({ t: 'cerrar', op: o.op, aviso: o.aviso, estado: o.estado });
    function mandar() {
      colas().forEach(o => {
        const x = turnos.get(o.op) || { veces: 0, sigue: 0 }; if (Date.now() - o.ts > 864e5) return GM_deleteValue('avo:' + o.op);
        if (Date.now() < x.sigue) return; x.sigue = Date.now() + Math.min(18e5, 3e4 * 2 ** x.veces++); turnos.set(o.op, x); pasar(o);
      });
    }
    document.addEventListener('marcial-aviso:a-wa', async ev => {
      const m = JSON.parse(ev.detail);
      if (m.t === 'estado') return poner('av:estado', { vivo: m.vivo, carteles: m.carteles });
      if (m.t === 'vivo') { const e = leer('av:estado', null); if (e) poner('av:estado', Object.assign(e, { vivo: m.vivo })); return; }
      if (m.t === 'hecho' || (m.t === 'falla' && m.basta)) return GM_deleteValue('avo:' + m.op);
      if (m.t !== 'abrir') return;
      const id = uuid(); poner('av:abrir', { id, ts: Date.now(), aviso: m.aviso, texto: m.texto, telefonos: m.telefonos });
      decir({ t: 'recibido' });
      await esperar(900); if ((leer('av:visto', {}) || {}).id !== id) GM_openInTab('https://web.whatsapp.com/', { active: true });   // no había un WhatsApp Web abierto
    });
    GM_addValueChangeListener('av:orden', (k, v, o) => { if (o && Date.now() - o.ts < 10000) decir(o); });
    GM_addValueChangeListener('av:cola', (k, v, op) => { const o = leer('avo:' + op, null); if (o) { turnos.set(op, { veces: 1, sigue: Date.now() + 3e4 }); pasar(o); } });
    setInterval(() => { if (colas().length) mandar(); }, 30000); mandar();
    decir({ t: 'hola' });
  }

  // ═══ Aviso de reparto para la PC que no tiene Rentabilidad ═══
  // Es el mismo aviso que muestra Rentabilidad («avisoReparto»): si se corrige algo allá, corregirlo también acá.
  // Atiende una sola pestaña de Marcial: lee una vez al abrir, escucha los avisos en vivo y habla con la base. Ninguna consulta se repite sola.
  function avisoPropio(){
   const K='marcial.aviso.',leer=(k,d)=>GM_getValue(K+k,d),poner=(k,v)=>GM_setValue(K+k,v);
   const id=uuid;
   const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   const hora=t=>new Date(t).toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'America/Argentina/Buenos_Aires'});
   const logo='<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#66ebba" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18l7-8 5 4 8-10m-8 0h8v8"/></svg>';
   const VIVO=180000;
   // Le pide algo a la pestaña de Marcial que atiende. Si no contesta es que no hay ninguna abierta.
   function pedir(x,ms=3000){
    const o={...x,id:id(),ts:Date.now()};
    return new Promise(ok=>{
     const fin=v=>{clearTimeout(t);GM_removeValueChangeListener(oye);ok(v)};
     const oye=GM_addValueChangeListener(K+'resp',(k,a,v)=>{if(v?.id!==o.id)return;if(v.espera){clearTimeout(t);t=setTimeout(()=>fin({error:'Marcial tardó demasiado. Probá de nuevo.'}),20000)}else fin(v)});
     let t=setTimeout(()=>fin({error:'Abrí Marcial en otra pestaña de esta PC y entrá con tu usuario.'}),ms);
     poner('orden',o);
    });
   }

   // ═══ La pestaña de Marcial que atiende ═══
   function atender(){
    let equipo=leer('equipo','');if(!equipo)poner('equipo',equipo=id());
    const filas=new Map(),fallas=new Map(),tomando=new Set(),pend=new Map();
    let usuario='',desfase=0,relojes=[],enCalle=false;const sueltos=new Map();
    const ahora=()=>Date.now()+desfase,ocultos=()=>leer('ocultos',[]),marca=a=>a.id+'|'+a.creado_en,vez=a=>Date.parse(a.creado_en);
    const TOPE=20*60000;let activo=false;
    const ev='mv-aviso-'+id();
    // El resto de la extensión no ve la conexión de Marcial: se le pide a la propia página, solo para estas funciones.
    // El canal en vivo lleva otro nombre que el de Rentabilidad: con el mismo, si arrancan las dos en una página se queda muda.
    const PAGINA=`(()=>{
     const ev=document.currentScript.dataset.ev;let canal=null,quien='',leido=0,espera=0,anda=false;
     const di=x=>document.dispatchEvent(new CustomEvent(ev+'-sale',{detail:JSON.stringify(x)}));
     const rpc=async(f,p)=>{try{const {data,error,status}=await sb.rpc(f,p||{});return {data,error:error?{m:error.message,c:error.code||'',s:status}:null}}catch(e){return {error:{m:String(e&&e.message||e),c:'',s:0}}}};
     const cortar=()=>{clearTimeout(espera);if(canal){const c=canal;canal=null;sb.removeChannel(c)}};
     const leer=async()=>{const q=quien,r=await rpc('aviso_reparto_leer');if(q!==quien)return;di({t:'leido',...r});if(r.error&&[404,403].includes(r.error.s)||r.data&&!r.data.ve)cortar()};
     // Al abrir y cada vez que vuelve la conexión, como mucho una lectura cada 30 segundos.
     const releer=()=>{clearTimeout(espera);const falta=leido+30000-Date.now();if(falta>0){espera=setTimeout(releer,falta);return}leido=Date.now();leer()};
     const mirar=()=>{let q='';try{q=anda&&state.pin==='ok'&&state.who||''}catch{}
      if(q===quien)return;quien=q;cortar();leido=0;di({t:'quien',quien});
      if(q)canal=sb.channel('reparto-avisos-seguimiento').on('postgres_changes',{event:'*',schema:'public',table:'reparto_avisos'},m=>{if(m.new&&m.new.id)di({t:'fila',fila:m.new})}).subscribe(s=>{if(s==='SUBSCRIBED'&&canal)releer()})};
     document.addEventListener(ev+'-entra',async e=>{const x=JSON.parse(e.detail);if('anda' in x){anda=x.anda;return mirar()}if(/^aviso_reparto_(lista|tomar|cerrar)$/.test(x.f))di({t:'rpc',n:x.n,...await rpc(x.f,x.p)})});
     setInterval(mirar,2000);
    })();`;
    const aPagina=x=>document.dispatchEvent(new CustomEvent(ev+'-entra',{detail:JSON.stringify(x)}));
    const rpc=(f,p)=>new Promise(ok=>{const n=id();pend.set(n,ok);aPagina({n,f,p})});
    // Si Rentabilidad está en alguna pestaña de Marcial de este navegador, avisa ella y acá no se hace nada. Se la reconoce por el
    // turno que pide para atender: no hay que hablarle ni cambiarla. Es una pregunta al navegador, no a la base.
    async function revisar(){
     const {held,pending}=await navigator.locks.query(),va=![...held,...pending].some(l=>l.name==='marcial-aviso-reparto');
     if(va!==activo){activo=va;aPagina({anda:va})}
     return activo;
    }
    const dicho=e=>!e.s||e.s>=500?'No hay conexión con Marcial. Probá de nuevo.':e.s===404?'La base todavía no tiene los avisos de reparto.':e.m;
    const aWa=x=>document.dispatchEvent(new CustomEvent('marcial-aviso:a-wa',{detail:JSON.stringify(x)}));

    // Qué se muestra ahora. Lo que depende de la hora se vuelve a calcular con un reloj propio, sin consultar.
    function publicar(){
     for(const r of relojes)clearTimeout(r);relojes=[];if(!activo)return poner('estado',null);
     const t=ahora(),oc=new Set(ocultos()),carteles=[],luego=ms=>{if(ms>0&&ms<864e5)relojes.push(setTimeout(publicar,ms+60))};
     for(const [k,a] of filas)if(t-Math.max(vez(a),a.tomado_en?Date.parse(a.tomado_en):0,a.cambio||0)>2*3600000)filas.delete(k);
     for(const a of filas.values()){
      const x={id:a.id,viaje:a.viaje,pedido:a.pedido,cliente:a.cliente,pos:a.pos,total:a.total,desde:a.desde,numeros:a.numeros,nombre:a.viaje_nombre,por:a.tomado_por,falla:fallas.get(a.viaje+a.pedido)||''};
      const poco=ms=>{const q=(a.cambio||0)+ms-Date.now();luego(q);return q>0},mia=a.equipo===equipo;
      if(a.estado==='pendiente'&&a.proxima){
       const m=Date.parse(a.mostrar_desde);if(t<m){luego(m-t);continue}
       if(t>m+TOPE||oc.has(marca(a)))continue;
       luego(m+TOPE-t);a.vista=true;carteles.push({...x,modo:tomando.has(a.viaje+a.pedido)?'yendo':'nuevo',m});avisarWindows(a);
      }else if(a.estado==='tomado'&&mia)carteles.push({...x,modo:'escrito'});
      else if(a.estado==='tomado'&&a.vista&&poco(8000))carteles.push({...x,modo:'otro'});
      else if(a.estado==='enviado'&&(mia||a.vista)&&poco(5000))carteles.push({...x,modo:'enviado',mia});
      else if(a.estado==='cancelado'&&a.vista&&a.motivo==='El reparto ya llegó'&&poco(8000))carteles.push({...x,modo:'llego'});
     }
     const e={vivo:Date.now(),usuario,hay:!!usuario&&(enCalle||filas.size>0),carteles,equipo,filas:[...filas.values()].map(a=>({id:a.id,viaje:a.viaje,cliente:a.cliente,estado:a.estado,por:a.tomado_por,equipo:a.equipo,tomado_en:a.tomado_en,enviado_en:a.enviado_en}))};
     poner('estado',e);aWa({t:'estado',vivo:e.vivo,hay:e.hay,carteles});
    }
    function fila(a){
     const v=filas.get(a.id),igual=v&&v.creado_en===a.creado_en;if(igual){a.vista=v.vista;a.avisada=v.avisada}
     a.cambio=igual&&v.estado===a.estado?v.cambio:Date.now();filas.set(a.id,a);
     if(a.estado==='pendiente'&&sueltos.get(a.id)>Date.now())ocultar(a);   // esta PC dijo que no lo mandaba: que siga ofrecido en las otras
     if(v?.estado==='pendiente'&&a.estado!=='pendiente')cerrarWindows(a);
    }

    // Notificación de Windows: solo si en ninguna pantalla de esta PC alguien tiene el cartel adelante.
    const notificados=()=>leer('notificados',[]);
    function avisarWindows(a){
     const m=marca(a);if(typeof GM_notification!=='function'||notificados().includes(m))return;
     poner('notificados',notificados().concat(m).slice(-40));
     setTimeout(()=>{
      const y=filas.get(a.id);if(!y||y.estado!=='pendiente'||marca(y)!==m||leer('visto','')===m)return;
      y.avisada=true;
      GM_notification({title:'El reparto va para '+a.cliente,text:'Parada '+a.pos+' de '+a.total+'. '+(a.numeros?'Tocá acá para avisarle por WhatsApp.':'Falta vincular su WhatsApp. Tocá acá para elegirlo.'),tag:'aviso-'+a.id,timeout:TOPE,onclick:()=>desdeWindows(y),ondone:()=>{y.avisada=false;const z=filas.get(y.id);if(z)z.avisada=false}});
     },1500);
    }
    function cerrarWindows(a){
     if(!a.avisada||a.equipo===equipo)return;a.avisada=false;
     GM_notification({title:a.cliente,text:a.estado==='enviado'?'Ya se le avisó.':a.estado==='tomado'?'Lo está avisando '+a.tomado_por+'.':'Ya no hace falta avisarle.',tag:'aviso-'+a.id,silent:true,timeout:4000});
    }

    async function desdeWindows(a){const r=await tomar(a.viaje,a.pedido);if(r.error)GM_notification({title:a.cliente,text:r.error,tag:'aviso-'+a.id,timeout:8000})}

    async function tomar(viaje,pedido){
     const k=viaje+pedido;if(tomando.has(k))return {};tomando.add(k);fallas.delete(k);publicar();
     try{
      const r=await rpc('aviso_reparto_tomar',{p_viaje:viaje,p_pedido:pedido,p_equipo:equipo});
      if(r.error){const m=dicho(r.error);fallas.set(k,m);return {error:m}}
      const {ok,aviso,texto,telefonos}=r.data;aviso.vista=true;fila(aviso);filas.get(aviso.id).vista=true;
      if(!ok)return {error:aviso.estado==='enviado'?'Ya le avisó '+aviso.tomado_por+'.':'Lo está avisando '+aviso.tomado_por+'.'};
      aWa({t:'abrir',aviso:{id:aviso.id,cliente:aviso.cliente,pos:aviso.pos,total:aviso.total,nombre:aviso.viaje_nombre},texto,telefonos});
      return {ok:true};
     }finally{tomando.delete(k);publicar()}
    }
    async function cerrar(idAviso,estado){
     if(estado==='soltar')sueltos.set(idAviso,Date.now()+15000);
     const r=await rpc('aviso_reparto_cerrar',{p_id:idAviso,p_equipo:equipo,p_estado:estado});
     if(r.error)return {error:dicho(r.error),basta:r.error.s>=400&&r.error.s<500&&r.error.s!==401};
     if(r.data?.id)fila(r.data);publicar();return {ok:true};
    }
    const ocultar=a=>poner('ocultos',ocultos().concat(marca(a)).slice(-60));

    const hacer={
     tomar:o=>tomar(o.viaje,o.pedido),
     cerrar:o=>cerrar(o.aviso,o.estado),
     ocultar:o=>{const a=filas.get(o.aviso);if(a){ocultar(a);publicar()}return {ok:true}},
     ver:o=>{const a=filas.get(o.aviso);return a?tomar(a.viaje,a.pedido):{}},
     lista:async()=>{const r=await rpc('aviso_reparto_lista');if(r.error)return {error:dicho(r.error)};enCalle=r.data.length>0;if(!enCalle)filas.clear();publicar();return {viajes:r.data}}
    };
    let turno=Promise.resolve();
    document.addEventListener(ev+'-sale',e=>{
     const m=JSON.parse(e.detail);
     if(m.t==='rpc'){pend.get(m.n)?.(m);pend.delete(m.n);return}
     turno=turno.then(()=>recibir(m)).catch(x=>console.error(x));
    });
    async function recibir(m){
     if(m.t==='fila'&&!await revisar())return;   // justo antes de mostrar algo, por si Rentabilidad acaba de abrirse
     if(m.t==='quien'){usuario=m.quien;enCalle=false;filas.clear();fallas.clear()}
     if(m.t==='leido'){if(!m.data?.ve)return;desfase=Date.parse(m.data.ahora)-Date.now();enCalle=m.data.en_calle;
      // Lo que ya no figura cambió mientras no había conexión.
      const hay=new Set(m.data.avisos.map(a=>a.id));for(const [k,a] of filas)if(['pendiente','tomado'].includes(a.estado)&&!hay.has(k))filas.delete(k);
      m.data.avisos.forEach(fila)}
     if(m.t==='fila')fila(m.fila);
     publicar();
    }
    GM_addValueChangeListener(K+'orden',async(k,v,o)=>{
     if(!activo||!o||!hacer[o.t]||Date.now()-o.ts>10000)return;
     if(!usuario)return poner('resp',{id:o.id,error:'Entrá a Marcial con tu usuario.'});
     poner('resp',{id:o.id,espera:true});poner('resp',{id:o.id,...await hacer[o.t](o)});
    });
    GM_addValueChangeListener(K+'mira',(k,v,o)=>{const a=filas.get(o?.aviso);if(a)poner('visto',marca(a))});
    // Lo que llega de WhatsApp Web por «avisoMarcial».
    document.addEventListener('marcial-aviso:de-wa',async e=>{
     const m=JSON.parse(e.detail);if(!activo)return;
     if(m.t==='hola')publicar();
     if(m.t==='visto'){const a=filas.get(m.aviso);if(a)poner('visto',marca(a))}
     if(m.t==='tomar'&&usuario)tomar(m.viaje,m.pedido);
     if(m.t==='ocultar')hacer.ocultar(m);
     if(m.t==='cerrar'&&usuario){const r=await cerrar(m.aviso,m.estado);aWa(r.ok?{t:'hecho',op:m.op}:{t:'falla',op:m.op,basta:!!r.basta})}
    });
    const s=document.createElement('script');s.dataset.ev=ev;s.textContent=PAGINA;document.documentElement.append(s);s.remove();
    // Al abrir se espera un momento, por si Rentabilidad todavía está arrancando. Cuando ella aparece o se va, se nota en lo que le pasa a WhatsApp Web.
    setTimeout(()=>{revisar();setInterval(revisar,5000);GM_addValueChangeListener('av:estado',(k,a,v,lejos)=>{if(lejos){revisar();setTimeout(revisar,2000)}})},4000);
    // Latido de esta PC: si se cierra Marcial, los carteles de WhatsApp desaparecen solos. No consulta nada.
    // Al cerrar esta pestaña, los carteles se van también de WhatsApp Web. Si hay otra de Marcial, los vuelve a poner ella.
    addEventListener('pagehide',()=>{if(!activo)return;poner('estado',null);aWa({t:'estado',vivo:0,hay:false,carteles:[]})});addEventListener('pageshow',e=>{if(e.persisted)publicar()});
    setInterval(()=>{const e=leer('estado',null);if(activo&&usuario&&e?.hay){e.vivo=Date.now();poner('estado',e);aWa({t:'vivo',vivo:e.vivo})}},30000);
   }

   // ═══ Lo que se ve en Marcial ═══
   const caja=document.createElement('div');caja.id='marcial-aviso-reparto';
   caja.style.cssText='position:fixed;right:18px;top:76px;z-index:2147483641;';
   const raiz=caja.attachShadow({mode:'open'});
   raiz.innerHTML=`<style>:host{font:13px/1.45 system-ui,"Segoe UI",Arial,sans-serif;color:#f5faff}@media print{:host{display:none!important}}*{box-sizing:border-box}p{margin:0}
    #c{display:grid;gap:10px;justify-items:end}section{width:345px;max-width:calc(100vw - 28px);background:radial-gradient(ellipse at top right,#234f80,transparent 54%),linear-gradient(145deg,#102f55,#091f3e);border:1px solid #ffffff2b;border-radius:22px;box-shadow:0 15px 40px #081d4166;overflow:hidden}
    header{display:flex;align-items:center;gap:8px;padding:13px 14px 5px 16px;font:750 11px/1.4 system-ui;letter-spacing:1.3px}header span{flex:1}button{cursor:pointer;border:0;border-radius:10px;font:600 13.5px system-ui;color:inherit;background:#ffffff1c;padding:10px 13px;min-height:40px}button:hover:not(:disabled){background:#ffffff33}button:disabled{opacity:.55;cursor:default}button:focus-visible{outline:3px solid #8ec0f5;outline-offset:2px}
    .x{width:30px;min-height:30px;height:30px;padding:0;font-size:18px;line-height:1}.in{padding:4px 17px 16px}.su{color:#bbcee5}.cl{font-size:23px;font-weight:720;letter-spacing:-.4px;line-height:1.25;overflow-wrap:anywhere}.ve{color:#92ffdb;font-weight:600;font-size:14px;margin-top:4px}.am{color:#ffc277;font-weight:600;margin-top:5px}
    .bt{display:flex;gap:8px;margin-top:13px}.bt .ok{flex:1;background:#66ebba;color:#06291d;font-weight:700}.bt .ok:hover:not(:disabled){background:#86f3cb}.li{margin-top:12px;border-top:1px solid #ffffff21;padding-top:6px}.li button{background:none;color:#92ffdb;font-size:12.5px;padding:6px 0;min-height:30px}.li button:hover{text-decoration:underline;background:none}
    #p{position:fixed;right:0;top:38vh;writing-mode:vertical-rl;background:#102f55;border-radius:11px 0 0 11px;padding:15px 8px;min-height:0;font-size:13px;box-shadow:0 4px 14px #081d4144}#p:hover{background:#1c4674}
    dialog{border:0;padding:0;border-radius:18px;width:620px;max-width:94vw;max-height:86vh;color:#153059;background:#fff;box-shadow:0 16px 60px #081d4155;font:14px/1.45 system-ui,"Segoe UI",Arial,sans-serif;overflow:hidden}dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:#081d4166}
    dialog header{color:#f5faff;background:linear-gradient(145deg,#1b436f,#091f3e);padding:11px 12px 11px 18px;flex:none}dialog main{overflow:auto;padding:4px 22px 18px}h3{font-size:14px;margin:16px 0 4px;color:#50657a}ol{list-style:none;margin:0;padding:0}li{display:flex;align-items:center;gap:14px;padding:12px 0;border-top:1px solid #e6edf4}li>i{font:700 13px system-ui;width:26px;height:26px;border-radius:50%;background:#e7eff8;display:grid;place-items:center;flex:none}li div{flex:1;min-width:0;overflow-wrap:anywhere}li b{font-size:16px}li p{color:#50657a}li.va{background:#eef8f4;margin:0 -22px;padding:12px 22px}li .g{color:#0b6b41;font-weight:600}li .a{color:#8a5300}
    dialog main button{background:#e7eff8;color:#173b64}dialog main button:hover:not(:disabled){background:#d6e3f1}dialog main .ok{background:#006957;color:#fff}dialog main .ok:hover:not(:disabled){background:#00806a}.er{color:#9b1c1c;font-weight:600;padding:10px 0 0}.va0{padding:26px 0;color:#50657a;text-align:center}</style><div id="c" role="status" aria-live="polite"></div>`;
   const pila=raiz.querySelector('#c');let pintado='',lista=null;
   const vivo=()=>{const e=leer('estado',null);return e&&Date.now()-e.vivo<VIVO?e:null};
   const boton=(op,t,a,cls='')=>`<button type="button" data-op="${op}" data-a="${esc(a.id)}" class="${cls}">${t}</button>`;
   function cartel(a){
    const cab=`<header>${logo}<span>AVISO DE REPARTO</span>${['nuevo','yendo'].includes(a.modo)?boton('ocultar','✕',a,'x').replace('<button','<button aria-label="Cerrar este aviso"'):''}</header>`;
    const cl=`<p class="cl">${esc(a.cliente)}</p>`,mal=a.falla?`<p class="am">${esc(a.falla)}</p>`:'',ver='<p class="li"><button type="button" data-op="lista">Ver todo el viaje</button></p>';
    const c={
     nuevo:()=>`<p class="su">El reparto va para</p>${cl}<p class="su">Parada ${a.pos} de ${a.total}${a.desde?' · salió recién de '+esc(a.desde):' · recién sale el reparto'}</p>${a.numeros?'':'<p class="am">Falta vincular su WhatsApp</p>'}${mal}<p class="bt">${boton('tomar',a.numeros?'Avisar por WhatsApp':'Elegir su número',a,'ok')}${boton('ocultar','Ahora no',a)}</p>${ver}`,
     yendo:()=>`<p class="su">El reparto va para</p>${cl}<p class="ve">Abriendo su chat…</p>`,
     escrito:()=>`${cl}<p class="ve">El mensaje está escrito en WhatsApp</p><p class="su">Falta que aprietes Enter. Cuando salga, queda anotado solo.</p>${mal}<p class="bt">${boton('ver','Ir al chat',a,'ok')}${boton('soltar','No lo mandé',a)}</p>`,
     otro:()=>`${cl}<p class="ve">Lo está avisando ${esc(a.por)}</p><p class="su">No hace falta que hagas nada. Se cierra solo.</p>`,
     enviado:()=>`${cl}<p class="ve">${a.mia?'Listo, ya está avisado':'Ya le avisó '+esc(a.por)}</p>`,
     llego:()=>`${cl}<p class="ve">El reparto ya llegó</p><p class="su">No hace falta avisarle.</p>`
    }[a.modo];
    return c?`<section>${cab}<div class="in">${c()}</div></section>`:'';
   }
   const alFrente=()=>!document.hidden&&document.hasFocus();
   function pintar(){
    const e=vivo(),cs=(e?.carteles||[]).slice(-3).reverse(),h=innerWidth<620?'':cs.map(cartel).join('')||(e?.hay?'<button type="button" id="p" data-op="lista">Avisos de reparto</button>':'');
    if(h&&!caja.isConnected)document.body.append(caja);
    if(h!==pintado){pintado=h;const foco=raiz.activeElement?.dataset;pila.innerHTML=h;if(foco?.op)pila.querySelector(`[data-op="${foco.op}"][data-a="${foco.a||''}"]`)?.focus()}
    const n=cs.find(a=>a.modo==='nuevo');if(h&&n&&alFrente())pedirVisto(n.id);
    if(lista)lista.pintar();
   }
   // Si el cartel ya está a la vista de alguien, no hace falta la notificación de Windows.
   let ultVisto='';const pedirVisto=a=>{if(ultVisto===a)return;ultVisto=a;setTimeout(()=>{ultVisto=''},30000);poner('mira',{aviso:a,ts:Date.now()})};
   raiz.addEventListener('click',async e=>{
    const b=e.target.closest('[data-op]');if(!b||!e.isTrusted||b.disabled)return;
    const op=b.dataset.op,a=vivo()?.carteles.find(x=>x.id===b.dataset.a);
    if(op==='lista')return verLista();if(!a)return pintar();
    for(const x of b.parentElement.querySelectorAll('button'))x.disabled=true;
    const r=await pedir(op==='tomar'?{t:'tomar',viaje:a.viaje,pedido:a.pedido}:op==='ocultar'||op==='ver'?{t:op,aviso:a.id}:{t:'cerrar',aviso:a.id,estado:op});
    pintado='';pintar();
    if(r.error){const s=pila.querySelector(`[data-a="${a.id}"]`)?.closest('.in');if(s&&!s.querySelector('.am.f')&&!s.textContent.includes(r.error)){const p=document.createElement('p');p.className='am f';p.textContent=r.error;s.querySelector('.bt').before(p)}}
   });
   for(const t of ['pointerdown','mousedown','keydown','keyup','dblclick'])caja.addEventListener(t,e=>e.stopPropagation());

   // La lista de todo el viaje: se consulta al abrirla o al tocar Actualizar. Los avisos que cambian se ven solos.
   function verLista(){
    if(lista)return;
    const d=document.createElement('dialog');d.setAttribute('aria-label','Avisos del viaje');
    d.innerHTML=`<header>${logo}<span>AVISOS DEL VIAJE</span><button type="button" data-l="act" style="min-height:30px;padding:5px 11px">Actualizar</button><button type="button" class="x" data-l="fin" aria-label="Cerrar">✕</button></header><main><p class="va0">Cargando…</p></main>`;
    const m=d.querySelector('main');let viajes=null,error='',trabaja=false;
    const est=(v,p)=>{
     const e=vivo(),f=e?.filas.find(x=>x.viaje===v.viaje&&x.cliente===p.cliente),a=f||p.aviso,mia=a&&a.equipo&&a.equipo===e?.equipo;
     const av=a?.estado==='enviado'?`Avisado ${hora(a.enviado_en)}${a.por?' por '+esc(a.por):''}`:'';
     if(p.resultado)return [[av,esc(p.resultado)].filter(Boolean).join(' · ')];
     if(p.llego)return [[av,'El reparto está ahí'].filter(Boolean).join(' · ')];
     const s=p.sigue?' · <span class="g">Sigue ahora</span>':'';
     if(av)return [`<span class="g">${av}</span>${s}`];
     if(a?.estado==='tomado')return mia?['<span class="g">Escrito en WhatsApp, falta apretar Enter</span>'+s,'Ir al chat','ok']:Date.now()-Date.parse(a.tomado_en)<600000?[`Lo está avisando ${esc(a.por)}${s}`]:[`${esc(a.por)} lo empezó y no lo mandó${s}`,'Avisar','ok'];
     if(!p.numeros)return ['<span class="a">Falta vincular su WhatsApp</span>'+s,'Elegir número'];
     return [(a?.estado==='omitido'?'Marcado para no avisar':'Sin avisar')+s,'Avisar',a?.estado==='omitido'?'':'ok'];
    };
    let ant='';
    const pinta=()=>{
     const h=(error?`<p class="er" role="alert">${esc(error)}</p>`:'')+(!viajes?(error?'':'<p class="va0">Cargando…</p>'):!viajes.length?'<p class="va0">No hay ningún reparto en la calle.</p>':viajes.map((v,i)=>`<h3>${esc(v.nombre)}</h3><ol>${v.paradas.map((p,j)=>{const [t,b,c]=est(v,p);return `<li class="${p.sigue&&!p.llego?'va':''}"><i>${p.pos}</i><div><b>${esc(p.cliente)}</b><p>${t}</p></div>${b?`<button type="button" class="${c||''}" data-l="av" data-i="${i}" data-j="${j}"${trabaja?' disabled':''}>${b}</button>`:''}</li>`}).join('')}</ol>`).join(''));
     if(h!==ant){ant=h;m.innerHTML=h}
    };
    const cargar=async()=>{trabaja=true;pinta();const r=await pedir({t:'lista'});trabaja=false;error=r.error||'';if(r.viajes)viajes=r.viajes;pinta()};
    d.addEventListener('click',async e=>{
     const b=e.target.closest('[data-l]');if(!b||trabaja)return;if(b.dataset.l==='fin')return d.close();if(b.dataset.l==='act')return cargar();
     const v=viajes[b.dataset.i],p=v.paradas[b.dataset.j];trabaja=true;pinta();const r=await pedir({t:'tomar',viaje:v.viaje,pedido:p.pedido});trabaja=false;error=r.error||'';pinta();if(r.ok)d.close();
    });
    d.addEventListener('close',()=>{lista=null;d.remove()});
    if(!caja.isConnected)document.body.append(caja);
    raiz.append(d);d.showModal();lista={pintar:pinta};cargar();
   }
   GM_addValueChangeListener(K+'estado',pintar);addEventListener('focus',pintar);document.addEventListener('visibilitychange',pintar);
   setInterval(()=>{if(pintado&&(!vivo()||!caja.isConnected)){if(!vivo())pintado='-';pintar()}},5000);pintar();
   if(navigator.locks)navigator.locks.request('marcial-aviso-seguimiento',()=>{atender();return new Promise(()=>{})});
  }

  // ═══ Aviso de reparto en WhatsApp Web ═══
  // Mientras hay un aviso en curso ocupa el panel; al terminar, el seguimiento de clientes vuelve a donde estaba.
  function avisoWhatsApp(h) {
    const { D, raiz, titulo, cuadro, texto, mensajes, main, B, link, nota } = h;
    let V = leer('av:actual', null), base = null, tit = '', fuera = false, turno = 0, cand = null, busca = 0, num = '', error = '', llenar = null;
    const guardar = () => poner('av:actual', V), activo = () => !!V;
    const paso = (p, x) => { V = Object.assign({}, V, { paso: p }, x); guardar(); pintar(); };
    const enSuChat = () => !!tit && titulo() === tit, puesto = () => V && V.paso === 'escribir' && enSuChat() && norm(texto()) === norm(V.texto);
    const orden = x => poner('av:orden', Object.assign({ n: uuid(), ts: Date.now() }, x));
    const anotar = (estado, id) => { const op = uuid(); poner('avo:' + op, { op, aviso: id || V.id, estado, ts: Date.now() }); poner('av:cola', op); };
    const terminado = () => !V || ['enviado', 'fin'].includes(V.paso);
    async function terminar(estado) {
      if (!V) return; const v = V;
      if (estado && !terminado()) { anotar(estado); if (puesto()) await h.meter('', enSuChat); }
      if (V !== v) return; turno++; V = null; llenar = null; guardar(); if (v.antes) h.volver(v.antes); else h.pintar();
    }

    // El pedido llega de Marcial. Lo toma el WhatsApp Web que ya está abierto; si no había, el que se acaba de abrir.
    function tomar(a) {
      if (!a || Date.now() - a.ts > 90000 || (leer('av:visto', {}) || {}).id === a.id) return false;
      poner('av:visto', { id: a.id }); try { window.focus(); } catch (e) { /* la persona cambia de pestaña */ }
      if (V && V.id === a.aviso.id && V.paso === 'escribir' && enSuChat()) { V.texto = a.texto; guardar(); if (!texto()) escribir(); else cuadro().focus(); return true; }
      const v = V, propio = puesto(), libre = !texto() || propio || !h.ajeno();
      if (v && v.id !== a.aviso.id && !terminado()) anotar('soltar', v.id);
      const seguir = () => {
        const antes = v ? v.antes : h.pausa(); turno++; error = ''; num = ''; cand = null; tit = ''; base = null;
        V = Object.assign({}, a.aviso, { clave: norm(a.aviso.cliente), texto: a.texto, telefonos: a.telefonos || [], antes, ts: Date.now() });
        if (libre) elegir(); else paso('ocupado');
      };
      if (propio) h.meter('', enSuChat).then(seguir); else h.limpiar(seguir);
      return true;
    }
    function elegir() {
      const tels = [...new Set(V.telefonos.map(t => telLimpio(t.tel)))], g = (leer('numeros', {})[V.clave] || {}).tel;
      const tel = g && (!tels.length || tels.includes(g)) ? g : tels.length === 1 ? tels[0] : ''; if (tel) abrirChat(tel); else cambiarNumero();
    }
    function abrirChat(tel) { paso('abriendo', { tel, ts: Date.now() }); location.assign('/send?phone=' + encodeURIComponent(tel)); }
    async function alAbrir() {
      const n = ++turno, fin = Date.now() + 60000; pintar();
      while (Date.now() < fin && !(cuadro() && titulo())) {
        await esperar(400); if (n !== turno) return;
        const dlg = D.querySelector('[role="dialog"]'); if (dlg && /no (est[aá]|es)|inv[aá]lid/i.test(dlg.textContent) && /tel[eé]fono|n[uú]mero|whatsapp/i.test(dlg.textContent)) { const x = leer('numeros', {}); delete x[V.clave]; poner('numeros', x); error = 'Ese número no tiene WhatsApp.'; return paso('nochat'); }
      }
      if (!cuadro()) { error = 'WhatsApp no terminó de abrir el chat.'; return paso('nochat'); }
      let ant = -1, iguales = 0; for (let i = 0; i < 25 && iguales < 4; i++) { await esperar(350); const k = main() ? main().querySelectorAll('[data-id]').length : 0; iguales = k === ant ? iguales + 1 : 0; ant = k; }
      if (n !== turno || !V || !cuadro()) return;
      tit = titulo(); const ms = mensajes(); base = ms.map(m => m.id);
      if (ms.some(m => m.mio && m.fecha === hoy() && norm(m.texto) === norm(V.texto))) return paso('ya');
      escribir();
    }
    // Si ya había algo escrito en ese chat no se toca, salvo que la persona lo pida.
    async function escribir(forzar) {
      const ajeno = !!texto() && norm(texto()) !== norm(V.texto); error = ''; paso('escribir', { borrador: ajeno && !forzar }); if (ajeno && !forzar) return;
      const ok = await h.meter(V.texto, enSuChat); if (!V || V.paso !== 'escribir') return; error = ok ? '' : 'No pude escribir el mensaje. Copialo o escribilo vos.'; pintar();
    }
    const enviado = () => { if (terminado()) return; anotar('enviado'); paso('enviado'); };
    // Se da por mandado solo cuando WhatsApp muestra en ese chat un mensaje nuevo como enviado.
    function mirar() {
      ubicar(); if (!V) return false;
      if (['escribir', 'ya'].includes(V.paso)) {
        const bien = enSuChat(); if (fuera === bien) { fuera = !bien; pintar(); }
        if (bien && base) { const ms = mensajes(), u = base[base.length - 1], i = u ? ms.findIndex(m => m.id === u) : -1; if ((!u || i >= 0) && ms.slice(i + 1).some(m => m.enviado && !base.includes(m.id) && m.fecha === hoy())) enviado(); }
      }
      return true;
    }

    // ── Elegir el número ──
    async function candidatos(q) {
      const n = ++busca, v = V; cand = null; error = ''; if (llenar) llenar(); let l = [];
      if (q === undefined && V.telefonos.length) l = V.telefonos.map(t => ({ tel: telLimpio(t.tel), nombre: t.nombre || 'Vinculado en Marcial', nota: t.ultimo ? `Último mensaje: ${corta(ymdAR(new Date(t.ultimo)))}` : 'Vinculado en Marcial' }));
      else try { l = await h.pedir('buscar', V.clave, 20000, q, V.cliente); } catch (e) { error = e.message; }
      if (n !== busca || V !== v && (!V || V.paso !== 'numero')) return; cand = l; if (llenar) llenar();
    }
    function cambiarNumero() { num = ''; cand = null; paso('numero'); candidatos(); }
    function numero(tel, key, escrito) {
      const n = leer('numeros', {}); n[V.clave] = { tel, ts: Date.now() }; poner('numeros', n);
      if ((key || escrito) && leer('vincular', true)) h.anotar({ tipo: 'vincular', clave: V.clave, nombre: V.cliente, key: key || '', tel });
      abrirChat(tel);
    }
    function elegirNumero() {
      const i = el('input', { type: 'search', placeholder: 'Nombre en WhatsApp o número', 'aria-label': 'Buscar por nombre en WhatsApp o número', autocomplete: 'off' }), li = el('div', { class: 'op' }); let espera;
      const fila = (t, d, on, off) => el('button', { type: 'button', class: 'b pick', on, disabled: !!off }, el('b', {}, t), el('span', {}, d));
      llenar = () => {
        const t = telAR(i.value), xs = cand || [];
        li.replaceChildren(...[...xs.map(x => fila(x.nombre, `${telVer(x.tel)} · ${x.nota}`, () => numero(x.tel, x.key), x.ajeno)),
          t && cand !== null && !xs.some(x => x.tel === t) ? fila(`Usar ${telVer(t)}`, error ? 'No pude consultar Marcial: queda solo en esta PC' : 'Marcial no tiene este contacto: queda solo en esta PC', () => numero(t, '', true)) : null,
          cand === null ? el('div', { class: 'sub' }, 'Buscando…') : !xs.length && !t ? el('div', { class: 'sub' }, error || (i.value ? 'No hay ningún contacto con ese nombre o número.' : 'No encontré ninguno parecido. Buscalo por el nombre que tiene en WhatsApp.')) : null].filter(Boolean));
      };
      i.value = num; i.addEventListener('input', () => { num = i.value; clearTimeout(espera); busca++; cand = null; llenar(); const v = i.value.trim(), d = telAR(v); espera = setTimeout(() => candidatos(d ? d.slice(-10) : v.length > 1 ? v : undefined), 350); });
      llenar(); return [nota('am', '¿Cuál es su WhatsApp?', V.telefonos.length > 1 ? 'Tiene más de un número. Elegí a cuál avisarle.' : 'Elegilo una vez y queda vinculado a este cliente.'), i, li];
    }

    // ── Panel ──
    function cuerpo() {
      const p = V.paso;
      if (p === 'ocupado') return [nota('am', 'Tenés un mensaje a medio escribir', 'Mandalo o borralo antes de cambiar de chat.'), el('div', { class: 'op' }, B('Seguir con el aviso', elegir, 'p'))];
      if (p === 'abriendo') return [nota('', 'Abriendo el chat…', telVer(V.tel))];
      if (p === 'numero') return elegirNumero();
      if (p === 'nochat') return [nota('er', 'No se abrió el chat', error || 'Probá de nuevo.'), el('div', { class: 'op' }, B('Reintentar', () => (V.tel ? abrirChat(V.tel) : elegir()), 'p'), B('Cambiar el número', cambiarNumero))];
      if (p === 'duda') return [nota('am', '¿Mandaste el aviso?', 'WhatsApp se recargó y no llegué a verlo.'), el('div', { class: 'op' }, B('Sí, lo mandé', enviado, 'p'), B('No, abrir el chat', elegir))];
      if (p === 'ya') return [nota('am', 'En este chat ya está el aviso de hoy', 'No hace falta mandarlo otra vez.'), el('div', { class: 'op' }, B('Anotar como avisado', enviado, 'p'), B('Escribirlo igual', () => escribir()))];
      if (p === 'enviado') return [nota('ok', 'Listo, ya está avisado', 'Quedó anotado para todas las PC.')];
      if (fuera) return [nota('am', 'Este no es el chat del cliente', `Volvé al chat de ${V.cliente} para seguir.`), B('Abrir su chat', () => abrirChat(V.tel), 'p')];
      return [V.llego ? nota('am', 'El reparto ya llegó', 'No hace falta mandarlo.') : null, V.borrador ? nota('am', 'Ya había un borrador en este chat', 'No lo toqué.') : nota('', 'El mensaje está listo', 'Revisalo y apretá Enter para mandarlo. Cuando salga, queda anotado solo.'), error ? nota('er', error) : null,
        V.borrador ? el('div', { class: 'op' }, B('Reemplazarlo por el aviso', () => escribir(true), 'p')) : null, link('Ya lo mandé y no lo anotó', enviado, 'so')];
    }
    function pintar(auto) {
      if (!V) return h.pintar(auto); const foco = raiz.activeElement && raiz.activeElement.matches('input'); if (auto && foco) return;
      h.correr(true); llenar = null; const fin = terminado(), otro = V.antes && h.nombre(V.antes), chat = ['escribir', 'ya', 'enviado'].includes(V.paso);
      raiz.replaceChildren(el('div', { class: 'panel' + (h.oscuro() ? ' osc' : ''), role: 'complementary', 'aria-label': 'Aviso de reparto' },
        el('div', { class: 'cab' }, el('b', {}, 'Aviso de reparto'), el('button', { type: 'button', 'aria-label': fin ? 'Cerrar' : 'Cerrar sin avisar', on: () => terminar('soltar') }, '✕')),
        el('div', { class: 'cu' }, el('div', {}, el('h2', {}, V.cliente), el('div', { class: 'sub' }, `Parada ${V.pos} de ${V.total} · ${V.nombre}`), chat ? el('div', { class: 'wa' }, el('span', {}, 'WhatsApp: ', el('span', { class: 'te' }, telVer(V.tel))), fin ? null : link('Cambiar', cambiarNumero)) : null), cuerpo()),
        el('div', { class: 'pie' }, fin ? B(otro ? `Volver a ${otro}` : 'Cerrar', () => terminar(), 'p') : B(V.llego ? 'Cerrar sin mandarlo' : 'No avisar a este cliente', () => terminar(V.llego ? 'soltar' : 'omitido')))));
    }

    // ── Cartel ── el mismo que se muestra en Marcial y en Dubix.
    const caja = el('div', { id: 'mk-aviso' }), r2 = caja.attachShadow({ mode: 'open' }), hoja = new CSSStyleSheet(); let ultimo = '', mirado = '';
    hoja.replaceSync(`:host{position:fixed!important;top:14px;right:18px;z-index:950;display:block!important}*{box-sizing:border-box}p{margin:0}.t{display:grid;gap:10px;font:400 13px/1.45 "Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;color:#f5faff;text-align:left;letter-spacing:normal}
      section{width:345px;background:radial-gradient(ellipse at top right,#234f80,transparent 54%),linear-gradient(145deg,#102f55,#091f3e);border:1px solid #ffffff2b;border-radius:22px;box-shadow:0 15px 40px #081d4166;padding:13px 17px 16px}h4{margin:0 0 5px;font-size:11px;font-weight:750;letter-spacing:1.3px}
      .su{color:#bbcee5}.cl{font-size:23px;font-weight:720;letter-spacing:-.4px;line-height:1.25;overflow-wrap:anywhere}.ve{color:#92ffdb;font-weight:600;font-size:14px;margin-top:4px}.am{color:#ffc277;font-weight:600;margin-top:5px}.bt{display:flex;gap:8px;margin-top:13px}
      button{cursor:pointer;border:0;border-radius:10px;font:inherit;font-size:13.5px;font-weight:600;color:inherit;background:#ffffff1c;padding:10px 13px;min-height:40px}button:hover:not(:disabled){background:#ffffff33}button:disabled{opacity:.55}button:focus-visible{outline:3px solid #8ec0f5;outline-offset:2px}.ok{flex:1;background:#66ebba;color:#06291d;font-weight:700}.ok:hover:not(:disabled){background:#86f3cb}`);
    r2.adoptedStyleSheets = [hoja]; D.documentElement.append(caja);
    const ubicar = () => { const x = raiz.querySelector('.panel') ? '358px' : '18px'; if (caja.style.right !== x) caja.style.setProperty('right', x); if (ultimo && (leer('av:estado', {}).vivo || 0) < Date.now() - 180000) carteles(); };
    function carteles() {
      const e = leer('av:estado', null), cs = (e && Date.now() - e.vivo < 180000 ? e.carteles : []).filter(a => ['nuevo', 'yendo', 'otro'].includes(a.modo) && !(V && V.id === a.id && a.modo !== 'otro')).slice(-3).reverse();
      if (V && V.paso === 'escribir' && !V.llego && e && e.carteles.some(a => a.id === V.id && a.modo === 'llego')) paso('escribir', { llego: true });
      const j = JSON.stringify(cs); if (j !== ultimo) {
        ultimo = cs.length ? j : '';
        const boton = (t, cls, x) => el('button', { type: 'button', class: cls, on: ev => { ev.currentTarget.parentElement.querySelectorAll('button').forEach(b => { b.disabled = true; }); orden(x); setTimeout(() => { ultimo = '-'; carteles(); }, 4000); } }, t);
        r2.replaceChildren(...(cs.length ? [el('div', { class: 't', role: 'status' }, cs.map(a => el('section', {}, el('h4', {}, 'AVISO DE REPARTO'), a.modo === 'otro' ? null : el('p', { class: 'su' }, 'El reparto va para'), el('p', { class: 'cl' }, a.cliente),
          a.modo === 'otro' ? el('p', { class: 've' }, `Lo está avisando ${a.por}`) : a.modo === 'yendo' ? el('p', { class: 've' }, 'Abriendo su chat…') : [el('p', { class: 'su' }, `Parada ${a.pos} de ${a.total}${a.desde ? ` · salió recién de ${a.desde}` : ' · recién sale el reparto'}`), a.numeros ? null : el('p', { class: 'am' }, 'Falta vincular su WhatsApp'), a.falla ? el('p', { class: 'am' }, a.falla) : null,
            el('div', { class: 'bt' }, boton(a.numeros ? 'Avisar por WhatsApp' : 'Elegir su número', 'ok', { t: 'tomar', viaje: a.viaje, pedido: a.pedido }), boton('Ahora no', '', { t: 'ocultar', aviso: a.id }))])))] : []));
      }
      const n = cs.find(a => a.modo === 'nuevo'); if (n && !D.hidden && D.hasFocus() && mirado !== n.id) { mirado = n.id; orden({ t: 'visto', aviso: n.id }); }
    }

    function arrancar() {
      GM_addValueChangeListener('av:abrir', (k, v, a) => tomar(a)); GM_addValueChangeListener('av:estado', carteles); addEventListener('focus', carteles); carteles();
      if (V && V.paso === 'abriendo' && Date.now() - V.ts < 90000) { h.pausa(); alAbrir(); return true; }
      if (tomar(leer('av:abrir', null))) return true;
      if (V && !terminado()) { h.pausa(); paso('duda'); return true; }
      V = null; guardar(); return false;
    }
    return { activo, pintar, mirar, arrancar, dejar: async () => { if (!terminado()) anotar('soltar'); if (puesto()) await h.meter('', enSuChat); turno++; V = null; llenar = null; guardar(); } };
  }

  // ═══ WhatsApp Web ═══
  function whatsapp() {
    const D = document;
    let A = leer('actual', null), M = { titulo: '', base: null, ult: null, fechaUlt: '' }, U = { cand: null, error: '', res: '', aviso: '', plegado: false }, pedido = 0;
    if (!A || A.fecha !== hoy()) A = null;
    const guardar = () => poner('actual', A);
    const paso = (p, extra) => { A = Object.assign({}, A, { paso: p }, extra); guardar(); pintar(); };
    const main = () => D.querySelector('#main');
    const cuadro = () => D.querySelector('#main footer [contenteditable="true"]');
    const texto = () => { const c = cuadro(); return c ? c.innerText.replace(/\u00a0/g, ' ').trim() : ''; };
    const titulo = () => { const h = D.querySelector('#main header'); if (!h) return ''; const t = h.querySelector('[data-testid="conversation-info-header-chat-title"]') || h.querySelector('span[dir="auto"]'); return t ? t.textContent.trim() : ''; };
    const enSuChat = () => !!M.titulo && titulo() === M.titulo;

    // Le pide algo a la pestaña de Marcial y espera la respuesta.
    async function pedir(tipo, clave, ms, q, nombre) {
      const o = guardarOp({ id: uuid(), tipo, clave, q: q || '', nombre: nombre || '', ts: Date.now(), estado: 'pend' }); poner('timbre', o.id);
      for (const fin = Date.now() + ms; Date.now() < fin;) {
        await esperar(200); const r = leer('op:' + o.id, null);
        if (r && r.estado === 'ok') { GM_deleteValue('op:' + o.id); return r.res; }
        if (r && r.estado === 'error') { GM_deleteValue('op:' + o.id); throw new Error(r.error); }
      }
      GM_deleteValue('op:' + o.id); throw new Error('Marcial no contestó. Fijate que esté abierto en Clientes en esta PC.');
    }
    const anotar = o => { const x = guardarOp(Object.assign({ id: uuid(), ts: Date.now(), estado: 'pend', usuario: (lista() || {}).usuario || '' }, o)); poner('timbre', x.id); return x; };

    // ── Mensajes del chat abierto ──
    // Fecha: la trae cada mensaje de texto; para audios y fotos se usa el separador del día.
    function fechaSep(t) {
      const s = norm(t); if (s === 'hoy') return hoy(); if (s === 'ayer') return mas(hoy(), -1);
      const i = DIAS.findIndex(d => norm(d) === s); if (i >= 0) { let d = mas(hoy(), -1); while (aF(d).getDay() !== i) d = mas(d, -1); return d; }
      const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${dos(m[2])}-${dos(m[1])}` : '';
    }
    function mensajes() {
      const m = main(); if (!m) return []; const out = []; let sep = '';
      m.querySelectorAll('[data-id], span[dir="auto"], span[dir="ltr"], div[role="button"] span, [data-testid="msg-date-divider"]').forEach(n => {
        if (!n.matches('[data-id]')) { if (!n.closest('[data-id]') && !n.closest('footer') && !n.closest('header')) sep = fechaSep(n.textContent) || sep; return; }
        if (n.parentElement.closest('[data-id]')) return;
        const pre = n.querySelector('[data-pre-plain-text]'), f = pre && (pre.getAttribute('data-pre-plain-text') || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        const rot = [...n.querySelectorAll('[aria-label]')].map(x => (x.getAttribute('aria-label') || '').trim());
        const enviado = rot.some(r => /^(enviado|entregado|le[ií]do|reproducido|visto)$/i.test(r)), pendiente = rot.some(r => /^pendiente$/i.test(r));
        const mio = enviado || pendiente || rot.some(r => /^(t[uú]|vos):$/i.test(r)) || !!n.querySelector('[data-testid="tail-out"]');
        if (!mio && !pre && !n.querySelector('[data-testid="msg-container"]')) return;   // avisos del sistema
        const st = pre && (pre.querySelector('[data-testid="selectable-text"], .selectable-text') || pre), fecha = f ? `${f[3]}-${dos(f[2])}-${dos(f[1])}` : sep; if (f) sep = fecha;
        out.push({ id: n.dataset.id, mio, enviado, fecha, texto: st ? st.textContent.trim() || 'Emoji o sticker' : n.querySelector('[data-testid*="ptt"],[data-testid*="audio"]') ? 'Audio' : 'Foto o archivo' });
      });
      return out;
    }

    // ── Quién escribió ──
    // Mira la lista de chats que WhatsApp ya tiene en pantalla (no abre ninguno) y anota qué clientes del día tienen el último mensaje de ellos.
    // El cliente se reconoce por el nombre exacto del chat; si dos clientes comparten nombre, no se marca a ninguno.
    const quitarEntrante = clave => { const x = leer('bandeja', {}); if (x[clave]) { delete x[clave]; poner('bandeja', x); } };
    function mirarLista() {
      const l = lista(), p = D.querySelector('#pane-side'); if (!l || !p) return;
      const tits = leer('titulos', {}), due = new Map(); l.items.forEach(c => new Set([tits[c.clave], ...(tits[c.clave] ? [] : c.wa || [])].filter(Boolean)).forEach(t => due.set(t, due.has(t) && due.get(t) !== c ? null : c)));
      const PROPIO = '[data-icon*="check"],[data-icon*="status-time"],[data-testid*="check"],[aria-label*="Enviado"],[aria-label*="Entregado"],[aria-label*="Leído"],[aria-label*="Pendiente"]';
      const filas = [...p.querySelectorAll('[role="row"],[role="listitem"]')].filter(f => !f.parentElement.closest('[role="row"],[role="listitem"]')), sabe = filas.some(f => f.querySelector(PROPIO)), b = leer('bandeja', {}), antes = JSON.stringify(b);
      filas.forEach(f => {
        const s = f.querySelector('span[title]'), c = s && due.get(s.getAttribute('title').trim()); if (!c) return;
        const sinLeer = [...f.querySelectorAll('[aria-label]')].some(x => /no le[ií]do/i.test(x.getAttribute('aria-label'))), mio = !!f.querySelector(PROPIO);
        if (mio && !sinLeer) { delete b[c.clave]; return; } if (!sinLeer && !sabe) return;
        let fecha = '', h = null, mn = 0; for (const x of f.querySelectorAll('span,div')) { if (x.children.length || x === s) continue; const t = x.textContent.trim(), m = t.match(/^(\d{1,2}):(\d{2})(?:\s*([ap])\.?\s*m\.?)?$/i); if (m) { fecha = hoy(); h = (+m[1] % (m[3] ? 12 : 24)) + (/p/i.test(m[3] || '') ? 12 : 0); mn = h * 60 + +m[2]; break; } if ((fecha = fechaSep(t))) break; }
        if (!fecha || difDias(hoy(), fecha) > 8) return;
        // Si es anterior a lo último que anotamos de ese cliente, ya estaba resuelto: no es una respuesta nueva.
        let e = null, fe = ''; for (let i = 0; i <= 7 && !e; i++) { fe = mas(hoy(), -i); e = reg(fe).ev.filter(x => x.clave === c.clave && x.t !== 'cont').pop(); }
        const min = e && new Date(e.ts).getHours() * 60 + new Date(e.ts).getMinutes();
        if (e && (fecha < fe || (fecha === hoy() && fe === fecha && mn < min) || Date.now() - e.ts < 15000)) { delete b[c.clave]; return; }
        const v = b[c.clave]; if (v && v.f === fecha && v.h === h) return; b[c.clave] = { f: fecha, h };
        if (e && e.t === 'env') apuntar('cont', c.clave, { h });   // para el resumen
      });
      if (JSON.stringify(b) !== antes) poner('bandeja', b);
    }

    // ── Recorrido ──
    async function ir(clave, extra) {
      const c = cliente(clave), n = ++pedido; if (!c) return;
      U = { cand: null, error: '', res: '', aviso: '', plegado: false }; M = { titulo: '', base: null };
      A = Object.assign({ clave, fecha: hoy(), paso: 'revisando' }, extra); guardar(); pintar();
      try {
        const r = await pedir('revisar', clave, 20000); if (n !== pedido) return;
        if (r.freno) { hecho(clave, r.freno); return paso('fin', { texto: r.freno }); }
        const nuevo = r.escrito && r.escrito !== c.escrito && r.escrito >= c.ultimo;
        if (nuevo) { A.otro = r.escrito; hecho(clave, `Le escribieron ${cuando(r.escrito)}`); }   // lo anotó otra PC después de armar la lista
        const tel = telDe(c); if (!tel) return cambiarNumero();
        abrirChat(tel);
      } catch (e) { if (n === pedido) { U.error = e.message; paso('sinmarcial'); } }
    }
    async function candidatos(clave, q) {
      const n = U.busca = (U.busca || 0) + 1, ver = () => (U.llenar && q !== undefined ? U.llenar() : pintar()); U.cand = null; U.error = ''; ver();
      let l = []; try { l = await pedir('buscar', clave, 20000, q); } catch (e) { U.error = e.message; }
      if (n !== U.busca || !A || A.clave !== clave) return; U.cand = l; ver();
    }
    function cambiarNumero() { U.num = ''; U.tit = titulo(); paso('numero'); candidatos(A.clave); }
    function abrirChat(tel) { A = Object.assign({}, A, { paso: 'abriendo', tel, ts: Date.now() }); guardar(); location.assign('/send?phone=' + encodeURIComponent(tel)); }
    // La página se recarga con el chat pedido. Se espera a que termine de cargar los mensajes antes de mirarlos.
    async function alAbrir() {
      const n = ++pedido, fin = Date.now() + 60000; pintar();
      while (Date.now() < fin && !(cuadro() && titulo())) {
        await esperar(400); if (n !== pedido) return;
        const dlg = D.querySelector('[role="dialog"]'); if (dlg && /no (est[aá]|es)|inv[aá]lid/i.test(dlg.textContent) && /tel[eé]fono|n[uú]mero|whatsapp/i.test(dlg.textContent)) { const x = leer('numeros', {}); delete x[A.clave]; poner('numeros', x); U.error = 'Ese número no tiene WhatsApp.'; return paso('nochat'); }
      }
      if (!cuadro()) { U.error = 'WhatsApp no terminó de abrir el chat.'; return paso('nochat'); }
      let ant = -1, iguales = 0; for (let i = 0; i < 25 && iguales < 4; i++) { await esperar(350); const k = main() ? main().querySelectorAll('[data-id]').length : 0; iguales = k === ant ? iguales + 1 : 0; ant = k; }
      if (n !== pedido || !cuadro()) return;
      M.titulo = titulo(); const c = cliente(A.clave), ms = mensajes(); M.base = ms.map(m => m.id); const u = ms[ms.length - 1];
      if (M.titulo && A.tel) { const x = leer('titulos', {}); if (x[A.clave] !== M.titulo) { x[A.clave] = M.titulo; poner('titulos', x); } }
      M.baja = ms.some(m => !m.mio && /no (me )?(escriban|escribas|manden|mandes) mas|no quiero (recibir|que me escriban)|dejen de escribir/.test(norm(m.texto)));
      if (A.otro) return paso('ya', { desde: A.otro });
      if (c && c.estado === 'esc') { const re = u && !u.mio && u.fecha >= String(c.escrito).slice(0, 10); return paso('enviado', { desde: String(c.escrito).slice(0, 10), espera: true, msj: re ? u.texto : '' }); }
      if (u && c && u.fecha) {
        const hace = difDias(hoy(), u.fecha), tras = u.fecha > c.ultimo;
        if (!u.mio && tras && hace <= 7) return paso('escribio', { desde: u.fecha, msj: u.texto });
        if (u.mio && tras && hoy() < vuelveA(c, u.fecha)) return paso('ya', { desde: u.fecha });
      }
      escribir(mensajeDe(c));
    }
    // Pone el texto en el cuadro. Si hay un borrador que no puso la extensión, no lo toca salvo que la persona lo pida.
    async function meter(t, esta) {
      const c = cuadro(); if (!c || !(esta || enSuChat)()) return false;
      c.focus(); await esperar(80);
      if (texto()) { D.execCommand('selectAll'); await esperar(180); }
      if (t) D.execCommand('insertText', false, t);
      else if (texto()) c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true, cancelable: true }));
      await esperar(250); return norm(texto()) === norm(t);
    }
    async function escribir(t, forzar) {
      const ajeno = texto() && texto() !== (A.puse || '').trim();
      paso('escribir', { borrador: !!ajeno && !forzar });
      if (ajeno && !forzar) return;
      A.puse = t;   // antes de escribir: si justo llega un aviso de reparto, se sabe que el texto es de la extensión
      const ok = await meter(t); if (!A || A.paso !== 'escribir') return;
      A.borrador = false; guardar(); U.aviso = ok ? '' : 'No pude escribir el mensaje. Copialo o escribilo vos.'; pintar();
    }
    function mirarEnvio() {
      if (!A || !['escribir', 'escribio', 'ya'].includes(A.paso)) return;
      const bien = enSuChat(); if (!!U.fuera === bien) { U.fuera = !bien; pintar(); }
      if (!bien || !M.base) return;
      const ms = mensajes(), ult = M.base[M.base.length - 1], i = ult ? ms.findIndex(m => m.id === ult) : -1;
      if (ult && i < 0) return;   // se movió el historial: no se adivina (queda el botón «Ya lo mandé»)
      const viejos = new Set(M.base);
      if (ms.slice(i + 1).some(m => m.enviado && !viejos.has(m.id) && m.fecha === hoy())) registrado();
    }
    function registrado(fecha) {
      if (!A || !['escribir', 'escribio', 'ya'].includes(A.paso)) return;
      const f = fecha || hoy(), o = anotar({ tipo: 'escribi', clave: A.clave, fecha: f });
      if (f === hoy()) { const t = textos(), c = cliente(A.clave); apuntar('env', A.clave, { op: o.id, g: c && c.etiqueta, m: (A.puse && c && c.texto === A.puse && 'marcial') || Object.keys(MSJ).find(k => A.puse && t[k] === A.puse) || 'otro' }); }
      quitarEntrante(A.clave); hecho(A.clave, f === hoy() ? 'Escrito hoy' : `Le escribieron ${cuando(f)}`); paso('enviado', { op: o.id, desde: f });
    }
    function resultado(res, volver, mot, det) {
      const c = cliente(A.clave), nom = mot || 'No contestó', nt = notaMot(mot, det);
      const o = anotar({ tipo: 'contacto', clave: A.clave, resultado: res, volver: volver || null, nota: nt, ciclo: c ? c.ultimo : null, desde: Date.now() + 6000 });
      apuntar(mot ? 'mot' : 'nc', A.clave, { op: o.id, mot, g: c && c.etiqueta }); quitarEntrante(A.clave);
      const t = nom + (volver ? ` · volver el ${larga(volver)}` : ''); hecho(A.clave, t); paso('fin', { op: o.id, texto: t, antes: A.paso === 'motivo' ? A.antes : A.paso });
    }
    function deshacer() { const o = leer('op:' + A.op, null); if (!o || o.estado === 'ok' || !o.desde || o.desde <= Date.now()) return pintar(); GM_deleteValue('op:' + A.op); borrarEv(A.op); hecho(A.clave, A.antes === 'enviado' ? 'Escrito hoy' : ''); paso(A.antes, { op: '' }); }
    function siguiente() {
      const c = A && cliente(A.clave); if (c && turno(c)) saltear(c.clave);   // quedó sin resolver: no se vuelve a ofrecer hasta repasar los salteados
      const de = grupo(), n = proximo(A && A.clave);
      if (n) return limpiarYseguir(() => { if (n.g !== de) fijarGrupo(n.g); ir(n.c.clave, n.g !== de ? { cambio: [de, n.g] } : null); });
      limpiarYseguir(() => { A = null; guardar(); U.aviso = 'Terminaste el recorrido'; pintar(); });
    }
    function repasar() { A = null; guardar(); poner('salteados', { fecha: hoy(), claves: [] }); if (grupo() !== 'Esperando') fijarGrupo(grupos()[0][0]); siguiente(); }
    const pendientes = () => ruta().flatMap(g => delGrupo(g)).filter(turno);
    const final = () => { const n = pendientes().filter(x => salteados().includes(x.clave)).length; return [nota('ok', grupo() === 'Esperando' ? 'No queda nadie más para revisar' : grupo() === SINWA ? 'No queda nadie sin WhatsApp' : 'Terminaste con los clientes de hoy', !n ? '' : grupo() === 'Esperando' ? `${n === 1 ? 'Queda 1' : `Quedan ${n}`} sin respuesta anotada.` : `${n === 1 ? 'Quedó 1 salteado' : `Quedaron ${n} salteados`}.`), el('div', { class: 'sub' }, 'El resumen del día está en Marcial, en Clientes de hoy.'), n ? el('div', { class: 'op' }, B(grupo() === 'Esperando' ? 'Revisar de nuevo' : n === 1 ? 'Volver al salteado' : 'Repasar los salteados', repasar, 'p')) : null]; };
    // Al saltear, saca del cuadro solo el texto que puso la extensión y nadie tocó.
    async function limpiarYseguir(f) { if (A && A.paso === 'escribir' && A.puse && enSuChat() && texto() === A.puse.trim()) await meter(''); f(); }
    function numero(tel, key, escrito) {
      const n = leer('numeros', {}); n[A.clave] = { tel, ts: Date.now() }; poner('numeros', n);
      if ((key || escrito) && leer('vincular', true)) anotar({ tipo: 'vincular', clave: A.clave, nombre: cliente(A.clave).nombre, key: key || '', tel });
      A = Object.assign({}, A, { vin: !!key }); abrirChat(tel);
    }

    // ── Panel ──
    const caja = el('div', { id: 'mk-seguimiento' }), raiz = caja.attachShadow({ mode: 'open' }), hoja = new CSSStyleSheet();
    // Todo se declara en .panel y .sol: los estilos de WhatsApp le ganan a :host y en Windows cambiaban la letra.
    hoja.replaceSync(ESTILO + `:host{position:fixed!important;top:0;right:0;height:100vh;z-index:900;display:block!important}*{box-sizing:border-box}
      .panel,.sol{--f:#fff;--f2:#f3f5f7;--t:#14202b;--s:#5c6b78;--l:#e2e7eb;--a:#102842;--at:#fff;--ok:#0b7a4b;--av:#8a5300;--er:#b3261e;font:400 15px/1.45 "Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;color:var(--t);text-align:left;letter-spacing:normal}
      .osc{--f:#161b1f;--f2:#222a30;--t:#e9edef;--s:#9aa7b0;--l:#2b343b;--a:#f5c842;--at:#14202b;--ok:#5ad19a;--av:#f3bd5b;--er:#ff9c92}
      .panel{width:340px;height:100%;background:var(--f);border-left:1px solid var(--l);display:flex;flex-direction:column}
      .cab{padding:14px 10px 10px 20px;display:flex;align-items:center;gap:8px;font-size:13.5px;color:var(--s)}.cab b{flex:1;font-weight:600}.cab button,.lk{background:none;border:0;font:inherit;color:var(--s);cursor:pointer;padding:5px 9px;border-radius:7px}.cab button:hover{background:var(--f2)}
      .bar{height:3px;background:var(--l);margin:0 20px;border-radius:3px;overflow:hidden;flex:none}.bar i{display:block;height:100%;background:var(--a);border-radius:3px}
      .cu{flex:1;overflow:auto;padding:20px;display:flex;flex-direction:column;gap:18px}.cu>*{flex:none}.pie{padding:14px 20px 18px}.pie .b{width:100%;min-height:46px;font-size:15px}
      h2{margin:0;font-size:23px;line-height:1.2;font-weight:700;letter-spacing:-.01em;overflow-wrap:anywhere}h3{margin:0 0 8px;font-size:14px;font-weight:600}p{margin:2px 0 0}.sub{color:var(--s);font-size:14px}h2+.sub{margin-top:5px}
      .wa{display:flex;align-items:baseline;gap:4px;font-size:14px;color:var(--s);margin-top:3px}.wa .te{white-space:nowrap}.wa span{min-width:0;overflow-wrap:anywhere}.lk{padding:2px 6px;color:var(--t);text-decoration:underline;text-underline-offset:3px;font-size:14px}.lk.so{padding:6px 0;align-self:flex-start}
      .n b{display:block;font-size:16px;font-weight:650;line-height:1.3}.n p{color:var(--s);font-size:14px}.n.ok b{color:var(--ok)}.n.am b{color:var(--av)}.n.er b{color:var(--er)}
      .bur{background:var(--f2);border-radius:4px 14px 14px 14px;padding:10px 14px;margin-top:8px;overflow-wrap:anywhere}
      .b{background:var(--f2);color:var(--t);border:1px solid transparent;border-radius:11px;padding:10px 14px;min-height:42px;font-size:14.5px}.b:hover:not(:disabled){border-color:var(--s)}.b.p{background:var(--a);color:var(--at);border-color:transparent}.b.p:hover:not(:disabled){filter:brightness(1.1)}.b.s{min-height:34px;padding:6px 12px;font-size:13.5px}
      .op{display:grid;gap:8px}.dos{display:grid;grid-template-columns:1fr 1fr;gap:8px}.dos .b{padding:9px 6px}.pick{text-align:left;font-weight:400}.pick b{display:block;font-weight:600}.pick span{color:var(--s);font-size:13px}
      .chips{display:flex;gap:7px;flex-wrap:wrap}.ch{font:inherit;font-size:14px;border:1px solid var(--l);background:none;color:inherit;border-radius:18px;padding:6px 13px;cursor:pointer}.ch:hover{border-color:var(--s)}.ch[aria-pressed=true]{background:var(--a);color:var(--at);border-color:var(--a)}
      .fi{border-top:1px solid var(--l);padding-top:16px;display:grid;gap:14px;font-size:14px}.fi h3{margin:0 0 3px;color:var(--s);font-weight:500;font-size:13.5px}ul{margin:0;padding:0;list-style:none}li{overflow-wrap:anywhere}
      textarea,input[type=text],input[type=date],input[type=search]{width:100%;font:inherit;background:var(--f2);color:var(--t);border:1px solid var(--l);border-radius:11px;padding:10px 13px}.osc input{color-scheme:dark}::placeholder{color:var(--s);opacity:1}textarea{height:76px;resize:vertical}textarea.al{height:120px}
      .sol{position:absolute;right:0;top:40vh;writing-mode:vertical-rl;background:var(--a);color:var(--at);border:0;border-radius:11px 0 0 11px;padding:16px 9px;font-weight:600;font-size:14px;cursor:pointer}`);
    raiz.adoptedStyleSheets = [hoja]; D.documentElement.append(caja);
    const correr = si => { const a = D.querySelector('#app'); if (a) a.style.width = si ? 'calc(100% - 340px)' : ''; };
    const B = (t, on, cls, off) => el('button', { type: 'button', class: 'b ' + (cls || ''), on, disabled: !!off }, t);
    const oscuro = () => { const m = (getComputedStyle(D.body).backgroundColor.match(/[\d.]+/g) || []).map(Number); return D.body.classList.contains('dark') || D.documentElement.classList.contains('dark') || (m.length >= 3 && m[3] !== 0 && m[0] + m[1] + m[2] < 300); };
    const link = (t, on, cls) => el('button', { type: 'button', class: 'lk ' + (cls || ''), on }, t);
    const burbuja = t => el('div', { class: 'bur' }, String(t).slice(0, 220));
    const nota = (cls, t, d) => el('div', { class: 'n ' + cls, role: 'status' }, el('b', {}, t), d && el('p', {}, d));
    const bloque = (t, ...h) => el('div', {}, el('h3', {}, t), h);
    function ficha(c) {
      const h = [c.previo ? bloque('La última vez', el('div', {}, c.previo)) : null, c.repo.length ? nota('am', 'Tiene una reposición pendiente', `${c.repo.join(', ')}. Atendela antes de ofrecer algo.`) : null,
        c.ult ? bloque(`Último pedido, ${corta(c.ult.fecha)}`, el('ul', {}, c.ult.items.map(x => el('li', {}, x)))) : null,
        c.dejo.length ? bloque('Dejó de llevar', el('ul', {}, c.dejo.map(x => el('li', {}, x)))) : null].filter(Boolean);
      return h.length ? el('div', { class: 'fi' }, h) : null;
    }
    const aMotivo = m => { U.mot = m || ''; paso('motivo', { antes: A.paso }); };
    function respuestas() {
      return bloque('¿Qué te contestó?', el('div', { class: 'op' }, B('Hizo un pedido', () => paso('pedido', { antes: A.paso }), 'p'), B('No pidió: anotar el motivo', () => aMotivo()), A.msj ? null : B('No contestó', () => resultado('no_contesto'))));
    }
    function anotado() {
      const o = A.op && leer('op:' + A.op, null); if (!o || o.estado === 'ok') return null;
      if (o.estado === 'error') return el('div', { class: 'n er', role: 'alert' }, el('b', {}, 'Todavía no quedó anotado en Marcial'), el('p', {}, o.error + '. Se vuelve a intentar solo.'));
      return o.desde && o.desde > Date.now() ? el('div', { class: 'op' }, B('Deshacer', deshacer, 's')) : Date.now() - (o.desde || o.ts) > 8000 ? nota('am', 'Falta anotarlo en Marcial', 'Abrí Marcial en esta PC y se guarda solo.') : el('div', { class: 'sub', role: 'status' }, 'Anotando en Marcial…');
    }
    // Motivo por el que no pidió y cuándo volver a escribirle. En Marcial queda como resultado del contacto, con el motivo en la nota.
    function motivo() {
      const sem = proxima(hoy()), er = el('div', { class: 'n er', role: 'alert' }), ta = el('textarea', { 'aria-label': 'Detalle del motivo', maxlength: '400', placeholder: 'Detalle (opcional)' }, U.det || '');
      ta.addEventListener('input', () => { U.det = ta.value; });
      const f = el('input', { type: 'date', min: mas(hoy(), 1), max: mas(hoy(), 120), 'aria-label': 'Otra fecha' });
      const listo = v => {
        const m = MOT.find(x => x[0] === U.mot), falta = faltaMot(U.mot, U.det, v);
        er.replaceChildren(falta ? el('b', {}, falta) : ''); if (falta) return er.scrollIntoView({ block: 'nearest' }); resultado(m[1], v, m[0], U.det);
      };
      f.addEventListener('change', () => { if (f.value) listo(f.value); });
      return [bloque('¿Por qué no pidió?', el('div', { class: 'chips' }, MOT.map(([t]) => el('button', { type: 'button', class: 'ch', 'aria-pressed': String(U.mot === t), on: () => { U.mot = t; pintar(); } }, t)))), ta, er,
        bloque('¿Cuándo le volvemos a escribir?', el('div', { class: 'op' }, B(`En una semana, ${larga(sem)}`, () => listo(sem), 'p'), el('div', { class: 'dos' }, fechasMot().map(d => B(larga(d), () => listo(d)))), f)), link('Volver', () => paso(A.antes || 'enviado'), 'so')];
    }
    // Contestó que no: se ofrece primero anotar el motivo en vez de cargar un pedido.
    const diceNo = t => { const x = norm(t); return /\b(no|nono|noo+|tengo|todavia|por ahora|estoy bien|cualquier cosa)\b/.test(x) && !/\b(mandame|manda|anotame|necesito|pasame|traeme|sumame|quiero|haceme)\b/.test(x); };
    function cuerpo(c) {
      const p = A.paso, alerta = M.baja && ['escribio', 'escribir', 'ya'].includes(p) ? nota('er', 'Pidió que no le escriban', 'Fijate en la conversación antes de mandarle algo.') : null;
      if (p === 'revisando') return [nota('', 'Revisando en Marcial…')];
      if (p === 'abriendo') return [nota('', 'Abriendo el chat…', telVer(A.tel))];
      if (p === 'sinmarcial') return [nota('er', 'No pude revisar Marcial', U.error || 'Probá de nuevo.'), el('div', { class: 'op' }, B('Reintentar', () => ir(A.clave), 'p'))];
      if (p === 'nochat') return [nota('er', 'No se abrió el chat', U.error || 'Probá de nuevo.'), el('div', { class: 'op' }, B('Reintentar', () => ir(A.clave), 'p'), B('Cambiar el número', cambiarNumero))];
      if (p === 'numero') {
        const i = el('input', { type: 'search', placeholder: 'Nombre en WhatsApp o número', 'aria-label': 'Buscar por nombre en WhatsApp o número', autocomplete: 'off' }), li = el('div', { class: 'op' }); let espera;
        const fila = (t, d, on, off) => el('button', { type: 'button', class: 'b pick', on, disabled: !!off }, el('b', {}, t), el('span', {}, d));
        U.llenar = () => {
          const t = telAR(i.value), xs = U.cand || [], ab = titulo();
          li.replaceChildren(...[ab && ab !== U.tit && ab !== i.value ? fila(`Es el chat abierto: ${ab}`, 'Buscarlo en los contactos de Marcial', () => { i.value = U.num = ab; candidatos(A.clave, ab); }) : null,
            ...xs.map(x => fila(x.nombre, `${telVer(x.tel)} · ${x.nota}`, () => numero(x.tel, x.key), x.ajeno)),
            t && U.cand !== null && !xs.some(x => x.tel === t) ? fila(`Usar ${telVer(t)}`, U.error ? 'No pude consultar Marcial: queda solo en esta PC' : 'Marcial no tiene este contacto: queda solo en esta PC', () => numero(t, '', true)) : null,
            U.cand === null ? el('div', { class: 'sub' }, 'Buscando…') : !xs.length && !t ? el('div', { class: 'sub' }, U.error || (i.value ? 'No hay ningún contacto con ese nombre o número.' : 'No encontré ninguno parecido. Buscalo por el nombre que tiene en WhatsApp.')) : null].filter(Boolean));
        };
        i.value = U.num || ''; i.addEventListener('input', () => { U.num = i.value; clearTimeout(espera); U.busca = (U.busca || 0) + 1; U.cand = null; U.llenar(); const v = i.value.trim(), d = telAR(v); espera = setTimeout(() => candidatos(A.clave, d ? d.slice(-10) : v.length > 1 ? v : ''), 350); });
        U.llenar(); return [nota('am', '¿Cuál es su WhatsApp?', 'Elegilo una vez y queda vinculado a este cliente.'), i, li];
      }
      if (p === 'escribio') {
        const no = diceNo(A.msj);
        return [alerta, el('div', { class: 'n' }, el('b', {}, `Te escribió ${cuando(A.desde)}`), burbuja(A.msj)), bloque('¿Qué era?', el('div', { class: 'op' },
          (x => (no ? x.reverse() : x))([B('Es un pedido', () => paso('pedido', { antes: 'escribio' }), no ? '' : 'p'), B('No necesita: anotar el motivo', () => aMotivo(no ? 'No necesita por ahora' : ''), no ? 'p' : '')]),
          B('Preguntó algo: contestarle', () => escribir('')), B('Escribirle igual', () => escribir(mensajeDe(c))))), ficha(c)];
      }
      if (p === 'ya') return [alerta, nota('am', `Ya le escribieron ${cuando(A.desde)}`, `Todavía no contestó. Le toca de nuevo el ${larga(vuelveA(c, A.desde))}.`), el('div', { class: 'op' }, A.otro ? null : B('Marcar que ya le escribimos', () => registrado(A.desde), 'p'), B('Escribirle igual', () => escribir(mensajeDe(c)))), ficha(c)];
      if (p === 'escribir') {
        const t = textos();
        if (!M.titulo || U.fuera) return [nota('am', 'Este no es el chat del cliente', `Volvé al chat de ${c.nombre} para seguir.`), B('Abrir su chat', () => ir(A.clave), 'p')];
        return [alerta, A.borrador ? nota('am', 'Ya había un borrador en este chat', 'No lo toqué. Si elegís un mensaje, lo reemplaza.') : A.puse ? nota('', 'El mensaje está listo', 'Revisalo y apretá Enter para mandarlo.') : nota('', 'Escribí tu respuesta', 'Cuando la mandes, queda anotado.'), U.aviso ? nota('er', U.aviso) : null,
          bloque('Usar otro mensaje', el('div', { class: 'chips' }, (c.texto ? [['El de Marcial', c.texto]] : []).concat(Object.keys(MSJ).map(k => [MSJ[k][0], t[k]])).map(([n, x]) => el('button', { type: 'button', class: 'ch', 'aria-pressed': String(A.puse === x), on: () => escribir(x, true) }, n)))), ficha(c), link('Ya lo mandé y no lo anotó', () => registrado(), 'so')];
      }
      if (p === 'enviado') {
        const v = vuelveA(c, A.desde || hoy()), toca = v <= hoy() ? 'hoy' : 'el ' + larga(v);
        if (!A.espera) return [nota('ok', 'Mensaje enviado', `No hace falta esperar: seguí con el próximo. Cuando conteste, lo anotás desde «Esperando respuesta». Si no pide, le toca de nuevo ${toca}.`), anotado(), U.resp ? respuestas() : link('Ya me contestó', () => { U.resp = true; pintar(); }, 'so'), ficha(c)];
        return [A.msj ? el('div', { class: 'n' }, el('b', {}, 'Te contestó'), burbuja(A.msj)) : nota('am', 'Todavía no contestó', `Le escribimos ${cuando(A.desde)}. Si no pide, le toca de nuevo ${toca}.`), anotado(), respuestas(), ficha(c)];
      }
      if (p === 'motivo') return motivo();
      if (p === 'pedido') {
        const u = mensajes().filter(m => !m.mio).pop(), ta = el('textarea', { class: 'al', 'aria-label': 'Qué pidió', maxlength: '2000' }, U.pedido || A.msj || (enSuChat() && u && u.fecha === hoy() ? u.texto : '')), er = el('div', { class: 'sub', role: 'alert' });
        ta.addEventListener('input', () => { U.pedido = ta.value; });
        const ok = B('Pasar para cargar', () => { const v = ta.value.trim(); if (!v || ['Audio', 'Foto o archivo', 'Emoji o sticker'].includes(v)) { er.textContent = 'Escribí qué pidió.'; return ta.focus(); } ok.disabled = true; const o = anotar({ tipo: 'pedido', clave: A.clave, nombre: c.nombre, texto: v, idPedido: 'pac_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), desde: Date.now() + 6000 }); U.pedido = ''; apuntar('ped', A.clave, { op: o.id, g: c.etiqueta }); quitarEntrante(A.clave); hecho(A.clave, 'Pedido pasado para cargar'); paso('fin', { op: o.id, texto: 'Pedido pasado para cargar' }); }, 'p');
        return [bloque('Pasar a «Pedidos para cargar»', ta, er, el('div', { class: 'sub' }, 'Lo carga una persona en Marcial. La extensión no crea el pedido.')), ok, link('Volver', () => paso(A.antes), 'so')];
      }
      return [nota('ok', A.texto || 'Listo', 'Listo por hoy.'), anotado(), ficha(c)];
    }
    // auto: refresco de fondo; no se dibuja si la persona está escribiendo en el panel.
    function pintar(auto) {
      if (aviso.activo()) return aviso.pintar(auto);
      const l = lista(), c = A && cliente(A.clave), foco = raiz.activeElement && raiz.activeElement.matches('textarea,input');
      if (auto && foco) return;
      const hay = !!(A || U.aviso) && !U.plegado; correr(hay);
      if (!A && !U.aviso && !l) return raiz.replaceChildren();
      if (!hay) return raiz.replaceChildren(el('button', { type: 'button', class: 'sol' + (oscuro() ? ' osc' : ''), on: () => { U.plegado = false; if (!A) siguiente(); else pintar(); } }, 'Seguimiento'));
      const quedan = l ? pendientes().length : 0, cerrado = A && ['enviado', 'fin'].includes(A.paso);
      const otros = !!proximo(A && A.clave);
      const hechos = Object.keys(dia().hecho).length, yaAbrio = A && A.tel && !['revisando', 'abriendo', 'numero', 'nochat', 'sinmarcial'].includes(A.paso);
      const avance = el('i'); avance.style.width = `${Math.round(100 * hechos / Math.max(1, hechos + quedan))}%`;
      if (!A || A.paso !== 'numero') U.llenar = null;
      raiz.replaceChildren(el('div', { class: 'panel' + (oscuro() ? ' osc' : ''), role: 'complementary', 'aria-label': 'Seguimiento Marcial' },
        el('div', { class: 'cab' }, el('b', {}, quedan ? `${quedan === 1 ? 'Queda 1 cliente' : `Quedan ${quedan} clientes`}` : 'Seguimiento'), el('button', { type: 'button', 'aria-label': 'Ocultar panel', on: () => { U.plegado = true; pintar(); } }, '✕')),
        el('div', { class: 'bar' }, avance),
        el('div', { class: 'cu' }, !A ? final() : !c ? A.paso === 'fin' ? nota('ok', A.texto, 'Ya quedó anotado en Marcial.') : nota('am', 'Este cliente ya no está en la lista', 'Actualizá la agenda en Marcial.') : [A.cambio && !cerrado ? nota('ok', `Terminaste con «${nomGrupo(A.cambio[0])}»`, `Ahora sigue «${nomGrupo(A.cambio[1])}».`) : null,
          el('div', {}, el('h2', {}, c.nombre), el('div', { class: 'sub' }, `${c.top ? '★ Frecuente · ' : ''}${c.etiqueta} · ${c.motivo}`), yaAbrio ? el('div', { class: 'wa' }, el('span', {}, `${A.vin ? 'Vinculado con' : 'WhatsApp:'} ${M.titulo || ''} `, el('span', { class: 'te' }, telVer(A.tel))), cerrado ? null : link('Cambiar', cambiarNumero)) : null), cuerpo(c), cerrado && !otros ? final() : null]),
        el('div', { class: 'pie' }, B(cerrado || !A ? 'Siguiente' : 'Saltear por ahora', siguiente, cerrado ? 'p' : '', !otros && (cerrado || !A)))));
    }

    // El pedido de abrir un chat viene de Marcial. Lo toma la pestaña de WhatsApp que ya está abierta; si no hay, la recién abierta.
    function tomar(a) { if (!a || Date.now() - a.ts > 90000 || (leer('visto', {}) || {}).id === a.id) return false; poner('visto', { id: a.id }); try { window.focus(); } catch (e) { /* la persona cambia de pestaña */ } if (a.tel) { const va = () => { A = null; guardar(); location.assign('/send?phone=' + encodeURIComponent(a.tel)); }; if (aviso.activo()) aviso.dejar().then(va); else limpiarYseguir(va); return true; } poner('salteados', { fecha: hoy(), claves: [] }); if (aviso.activo()) aviso.dejar().then(() => ir(a.clave)); else limpiarYseguir(() => ir(a.clave)); return true; }
    GM_addValueChangeListener('abrir', (k, v, a) => tomar(a));
    ['lista', 'dia', 'grupo'].forEach(k => GM_addValueChangeListener(k, () => pintar(true)));
    setInterval(mirarLista, 3000);
    ['pointermove', 'pointerdown', 'keydown', 'wheel'].forEach(k => addEventListener(k, () => { if (A || latio) latir(!!A && (!M.titulo || enSuChat())); }, { passive: true, capture: true }));
    setInterval(() => { if (aviso.mirar()) return; mirarEnvio(); if (U.llenar && titulo() !== U.visto) { U.visto = titulo(); U.llenar(); } if (A && A.fecha !== hoy()) { A = null; guardar(); pintar(); } }, 700);
    setInterval(() => { if (A && A.op && ['enviado', 'fin'].includes(A.paso)) pintar(true); }, 2000);
    const aviso = avisoWhatsApp({ D, raiz, titulo, cuadro, texto, mensajes, main, B, link, nota, oscuro, correr, pedir, anotar, pintar, meter,
      // Texto escrito por la persona que todavía no mandó. Lo que puso la extensión y nadie tocó no cuenta.
      ajeno: () => !!texto() && !(A && A.puse && enSuChat() && texto() === A.puse.trim()), limpiar: f => limpiarYseguir(f),
      pausa: () => { const c = A && !['enviado', 'fin'].includes(A.paso) ? A.clave : ''; A = null; guardar(); return c; }, volver: clave => { if (clave && cliente(clave)) ir(clave); else pintar(); }, nombre: clave => (cliente(clave) || {}).nombre });
    if (aviso.arrancar()) return;
    if (!tomar(leer('abrir', null))) {
      if (A && A.paso === 'abriendo' && Date.now() - A.ts < 90000) alAbrir();
      else if (A && ['escribir', 'escribio', 'ya', 'abriendo', 'revisando', 'numero', 'nochat', 'sinmarcial'].includes(A.paso)) { A = null; guardar(); pintar(); }
      else pintar();
    }
  }
})();

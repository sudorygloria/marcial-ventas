// ==UserScript==
// @name         Marcial – Seguimiento con un clic
// @namespace    https://github.com/oscarbiach
// @version      0.5.1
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
// @grant        GM_openInTab
// @grant        unsafeWindow
// @grant        window.focus
// @run-at       document-idle
// @noframes
// ==/UserScript==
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
  const grupoDe = c => (c.estado === 'esc' ? 'Esperando' : c.estado === 'cola' ? 'Cola' : c.etiqueta);
  const TOPE = 10;   // cuántos por día entre los que dejaron de comprar y los que compraron una sola vez
  const delGrupo = g => { const l = lista(); return l ? l.items.filter(x => grupoDe(x) === g).sort((a, b) => !telDe(a) - !telDe(b)) : []; };   // sin número, al final
  const turno = c => (c.estado === 'esc' ? !dia().hecho[c.clave] : libre(c));
  const grupo = () => { const g = leer('grupo', null); if (g && g.fecha === hoy()) return g.g; const x = GRUPOS.find(y => delGrupo(y[0]).some(libre)) || GRUPOS.find(y => delGrupo(y[0]).length); return x ? x[0] : 'Habitual'; };
  const fijarGrupo = g => poner('grupo', { g, fecha: hoy() });
  // Recorrido de «Siguiente»: el grupo actual y después los que siguen. «Esperando respuesta» se recorre aparte.
  const salteados = () => { const x = leer('salteados', null); return x && x.fecha === hoy() ? x.claves : []; };
  const saltear = clave => poner('salteados', { fecha: hoy(), claves: salteados().filter(x => x !== clave).concat(clave) });
  const ruta = () => { const g = grupo(), k = GRUPOS.map(x => x[0]).filter(x => x !== 'Esperando'), i = k.indexOf(g); return g === 'Esperando' ? [g] : i < 0 ? k : k.slice(i).concat(k.slice(0, i)); };
  function proximo(clave) {
    const no = salteados(), ok = x => turno(x) && x.clave !== clave && !no.includes(x.clave);
    for (const g of ruta()) { const l = delGrupo(g), c = l.slice(l.findIndex(x => x.clave === clave) + 1).find(ok) || l.find(ok); if (c) return { c, g }; }
    return null;
  }
  const nomGrupo = g => (GRUPOS.find(x => x[0] === g) || ['', g])[1];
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
    let vinc = { ts: 0, porNombre: new Map(), compartidos: new Set() }, cargar = { ts: 0, nombres: new Set() }, armando = false, huella = '', visto = [];

    async function leerVinculos(forzar) {
      if (!forzar && Date.now() - vinc.ts < 120000) return;
      const sb = global('sb'); if (!sb || !quien()) return;
      const r = await sb.from('whatsapp_contacts').select('phone_number,linked_client_name').not('linked_client_name', 'is', null).limit(5000);
      if (r.error) return;
      const m = new Map(), due = new Map();
      (r.data || []).forEach(x => { const t = telLimpio(x.phone_number), k = norm(x.linked_client_name); if (!t) return; if (!m.has(k)) m.set(k, new Set()); m.get(k).add(t); if (!due.has(t)) due.set(t, new Set()); due.get(t).add(k); });
      vinc = { ts: Date.now(), porNombre: m, compartidos: new Set([...due].filter(([, s]) => s.size > 1).map(([t]) => t)) };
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
        tels: tels.some(x => vinc.compartidos.has(x)) ? [] : tels, opciones: tels,
        ult: u ? { fecha: f(u), items: (u.items || []).slice(0, 12).map(i => `${cant(i)} ${i.prod}`) } : null,
        repo: repo.flatMap(p => (p.items || []).map(i => `${cant(i)} ${i.prod}`)).slice(0, 8), dejo: (c.dejoDe || []).map(p => p.nombre) };
    }
    async function publicar(forzar) {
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
    async function buscar(clave) {
      const sb = global('sb'), c = cliente(clave); if (!sb || !c) throw new Error('Actualizá la agenda de Marcial');
      const comunes = new Set(['para', 'casa', 'bar', 'resto', 'pizzeria', 'rotiseria', 'kiosco', 'almacen', 'burger', 'santa', 'san']);
      const pal = [...new Set(norm(c.nombre).replace(/[^a-z0-9ñ ]/g, ' ').split(' ').filter(w => w.length >= 3))].sort((a, b) => comunes.has(a) - comunes.has(b) || b.length - a.length).slice(0, 3);
      const rs = await Promise.all(pal.map(q => sb.rpc('wa_contacts_page', { p_query: q, p_client: null, p_offset: 0, p_limit: 20 })));
      if (rs.length && rs.every(r => r.error)) throw new Error('Marcial no pudo buscar los contactos');
      const m = new Map();
      (c.opciones || []).forEach(t => m.set(t, { tel: t, nombre: 'Vinculado en Marcial', nota: vinc.compartidos.has(t) ? 'También figura para otro cliente' : 'Hay más de un número: elegí el correcto', pts: 9 }));
      rs.forEach(r => (r.data || []).forEach(x => {
        const t = telLimpio(x.phone_number); if (!t || (x.linked_client_name && norm(x.linked_client_name) !== clave)) return;
        const n = norm(x.display_name), pts = pal.filter(p => n.includes(p)).length; if (!pts || m.has(t)) return;
        const u = x.last_inbound_at && ymdAR(new Date(x.last_inbound_at));
        m.set(t, { tel: t, nombre: x.display_name || 'Sin nombre', key: x.contact_key, pts, nota: u ? (u === c.ultimo ? `Te escribió el ${corta(u)}, el mismo día de su último pedido` : `Último mensaje: ${corta(u)}`) : 'Sin mensajes registrados' });
      }));
      return [...m.values()].sort((a, b) => b.pts - a.pts).slice(0, 5);
    }
    async function ejecutar(o) {
      if (o.usuario && o.usuario !== quien()) throw new Error(`Lo anotó ${o.usuario}: entrá a Marcial con ese usuario`);
      if (o.tipo === 'revisar') return revisar(o.clave);
      if (o.tipo === 'buscar') return buscar(o.clave);
      const sb = global('sb'), al = almacen(); if (!al || !quien()) throw new Error('Entrá a Marcial con tu usuario');
      if (o.tipo === 'pedido') {   // va a «Pedidos para cargar», igual que lo haría la app; el id evita duplicarlo
        const r = await sb.from('pedidos_a_cargar').upsert({ id: o.idPedido, autor: quien(), cliente: o.nombre, texto: o.texto }, { onConflict: 'id', ignoreDuplicates: true });
        if (r.error) throw new Error(r.error.message || 'No se pudo guardar'); cargar.ts = 0; try { W.PedidosACargar.refrescar(); } catch (e) { /* se ve en el próximo refresco */ } return true;
      }
      if (o.tipo === 'vincular') { const r = await sb.rpc('wa_review_client_link', { p_client: o.nombre, p_contact: o.key }); if (r.error) throw new Error(r.error.message); vinc.ts = 0; return true; }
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
          if (!lectura) trabados.add(o.clave);
          if ((o.desde && o.desde > Date.now()) || (o.estado === 'error' && Date.now() - (o.intento || 0) < 30000)) continue;
          if (lectura && (o.estado === 'error' || Date.now() - o.ts > 60000)) { if (Date.now() - o.ts > 60000) GM_deleteValue('op:' + o.id); continue; }
          try { const res = await ejecutar(o); const v = leer('op:' + o.id, null); if (v || !lectura) guardarOp(Object.assign({}, o, { estado: 'ok', res, error: '' })); if (!lectura) { cambio = true; trabados.delete(o.clave); } }
          catch (e) { guardarOp(Object.assign({}, o, { estado: 'error', error: String((e && e.message) || e), intento: Date.now() })); }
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
    ['dia', 'numeros', 'lista', 'grupo'].forEach(k => GM_addValueChangeListener(k, () => { decorar(); if (dibujar) dibujar(); }));

    // ── Lo que se agrega a la pantalla ──
    let dibujar = null;   // redibuja «Clientes de hoy» cuando está abierto
    async function abrir(clave) {
      const it = cliente(clave); if (it) fijarGrupo(it.estado === 'cola' ? it.etiqueta : grupoDe(it));
      const id = uuid(); poner('abrir', { id, clave, ts: Date.now() });
      await esperar(900);
      if ((leer('visto', {}) || {}).id === id) return;   // ya hay un WhatsApp Web abierto: lo toma esa pestaña
      GM_openInTab('https://web.whatsapp.com/', { active: true });
    }
    const estilo = document.createElement('style');
    estilo.textContent = `.mk-acc{display:flex;gap:6px;align-items:center;justify-content:flex-end}.mk-b{font-family:inherit;font-weight:600;font-size:13px;line-height:1.2;border:1px solid #102842;background:#102842;color:#fff;border-radius:9px;padding:8px 12px;cursor:pointer;min-width:104px;min-height:34px}
      .mk-b:hover{background:#1c3f63}.mk-b:focus-visible{outline:3px solid #5b9ee0;outline-offset:2px}.mk-b.cl{background:#fff;color:#102842;border-color:#c5d0dc;min-width:0}.sv-task:has(.mk-b) .sv-resp{white-space:normal;min-width:0;overflow-wrap:anywhere;line-height:1.25}.mk-s{margin-top:4px;font-size:13px;font-weight:600;color:#1d5a96}.mk-s.am{color:#8a5300}.mk-s.ok{color:#14713f}
      .mk-top{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin:0 0 18px;padding:16px 20px;border-radius:14px;background:#102842;color:#fff;font-family:inherit}.mk-top b{display:block;font-size:18px}.mk-top span{font-size:14px;color:#c9d8e8}.mk-top .mk-b{background:#fff;color:#102842;border-color:#fff;font-size:15px;padding:11px 18px}.mk-top .mk-b:hover{background:#e4eefb}
      html.mk-on #sc-raiz [data-sc="sg-preparar"]{display:none!important}
      dialog.mk-h,dialog.mk-d{margin:auto!important}dialog.mk-h{width:min(860px,96vw);height:min(860px,94vh);max-width:none;max-height:none;border:0;border-radius:16px;padding:0;overflow:hidden;color:#17293d;font:15px/1.45 system-ui;box-shadow:0 16px 60px #10284255}dialog.mk-h[open]{display:flex;flex-direction:column}dialog.mk-h::backdrop{background:#10284266}
      .mk-h .cab{display:flex;align-items:center;gap:12px;background:#102842;color:#fff;padding:14px 20px}.mk-h .cab h2{margin:0;font-size:20px;flex:1;color:#fff}.mk-h .cab button{border:0;background:none;color:#fff;font-size:20px;min-width:38px;min-height:38px;border-radius:8px;cursor:pointer}.mk-h .cab button:hover{background:#ffffff22}.mk-h .cab button:focus-visible{outline:3px solid #8ec0f5}
      .mk-h .her{padding:14px 20px 12px;border-bottom:1px solid #e1e8f0;display:grid;gap:12px}.mk-h .fila{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.mk-h input{flex:1;min-width:180px;font:inherit;border:1px solid #c5d0dc;border-radius:9px;padding:8px 12px;background:#fff;color:inherit}.mk-h input:focus-visible,.mk-h .gr:focus-visible{outline:3px solid #5b9ee0;outline-offset:1px}
      .mk-h .gr{font:inherit;font-size:14px;border:1px solid #c5d0dc;background:#fff;color:#17293d;border-radius:99px;padding:6px 13px;cursor:pointer}.mk-h .gr[aria-pressed=true]{background:#102842;color:#fff;border-color:#102842}
      .mk-h ul{list-style:none;margin:0;padding:0 20px 20px;overflow:auto;flex:1}.mk-h li{display:flex;gap:14px;align-items:center;padding:13px 0;border-bottom:1px solid #e7edf3}.mk-h li>div{flex:1;min-width:0;overflow-wrap:anywhere}.mk-h li b{font-size:16px}.mk-h li p{margin:0;color:#50647a;font-size:14px}.mk-h .pi{font-size:12px;font-weight:600;background:#e8eef5;border-radius:99px;padding:2px 9px;margin-left:8px;white-space:nowrap}.mk-h li.nota{color:#50647a;font-size:14px;border:0}.mk-h li.vacio{color:#50647a;justify-content:center;padding:40px 0;text-align:center}
      @media(max-width:760px){.mk-acc{flex-direction:column;align-items:stretch}}
      dialog.mk-d{width:min(560px,94vw);border:0;border-radius:16px;padding:20px;color:#17293d;font:15px/1.45 system-ui;box-shadow:0 16px 60px #10284255}dialog.mk-d::backdrop{background:#10284266}dialog.mk-d h2{margin:0 0 4px;font-size:20px}dialog.mk-d label{display:grid;gap:4px;margin-top:12px;font-weight:600}dialog.mk-d textarea{height:62px;font-weight:400;resize:vertical}dialog.mk-d label.op{display:flex;gap:9px;font-weight:400;align-items:start}dialog.mk-d .pie{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}dialog.mk-d textarea{width:100%;box-sizing:border-box;font-family:inherit;font-size:14px;border:1px solid #c5d0dc;border-radius:9px;padding:9px;background:#fff;color:inherit}`;
    document.head.append(estilo);
    let pintando = false;
    function decorar() {
      const l = lista(); if (pintando || !l || l.usuario !== quien()) return; pintando = true;
      try {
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
        const t = (l.items.length ? det || 'Los habituales ya están al día' : 'No hay nadie para hoy') + (feriado(hoy()) ? ' · Hoy es feriado' : '');
        if (kpis && l.items.length && (!viejo || viejo.dataset.t !== t)) {
          const caja = el('div', { class: 'mk-top' }, el('div', {}, el('b', {}, 'Clientes de hoy'), el('span', {}, t)), el('button', { type: 'button', class: 'mk-b', on: clientesDeHoy }, 'Escribirles por WhatsApp')); caja.dataset.t = t;
          if (viejo) viejo.replaceWith(caja); else kpis.before(caja);
        } else if (viejo && !l.items.length) viejo.remove();
        document.documentElement.classList.toggle('mk-on', !!document.querySelector('#sc-raiz .mk-top'));
      } finally { pintando = false; }
    }
    function clientesDeHoy() {
      if (document.querySelector('dialog.mk-h')) return;
      const d = el('dialog', { class: 'mk-h', 'aria-labelledby': 'mk-ht' }), chips = el('div', { class: 'fila', role: 'group', 'aria-label': 'Grupos' }), acc = el('div', { class: 'fila' }), ul = el('ul', {}), q = el('input', { type: 'search', placeholder: 'Buscar un cliente de hoy', 'aria-label': 'Buscar un cliente de hoy' });
      const b = (t, on, cls) => el('button', { type: 'button', class: 'mk-b ' + (cls || ''), on }, t), emp = el('span', {});
      const fila = c => {
        const h = dia().hecho[c.clave], esp = c.estado === 'esc', listo = !esp && (h || c.freno), tel = telDe(c);
        return el('li', {}, el('div', {}, el('b', {}, c.nombre), el('span', { class: 'pi' }, esp ? 'Esperando' : c.etiqueta), el('p', {}, c.motivo), h || listo ? el('div', { class: 'mk-s ok' }, h || listo) : c.estado === 'cola' && tel ? el('div', { class: 'mk-s' }, 'Queda para otro día') : !tel ? el('div', { class: 'mk-s am' }, 'Falta confirmar su número') : null, c.repo.length ? el('div', { class: 'mk-s am' }, 'Tiene una reposición pendiente') : null),
          listo ? null : b(esp ? 'Ver si contestó' : tel ? 'Escribirle' : 'Buscar número', () => abrir(c.clave), esp || !tel ? 'cl' : ''));
      };
      dibujar = () => {
        const l = lista(), g = grupo(), b1 = norm(q.value), foco = chips.contains(document.activeElement);
        chips.replaceChildren(...GRUPOS.map(([k, t]) => [k, t, delGrupo(k)]).filter(x => x[2].length || x[0] === g).map(([k, t, xs]) => el('button', { type: 'button', class: 'gr', 'aria-pressed': String(k === g && !b1), on: () => { q.value = ''; fijarGrupo(k); dibujar(); ul.scrollTop = 0; } }, `${t} (${k === 'Esperando' ? xs.length : xs.filter(libre).length})`)));
        if (foco) { const a = chips.querySelector('[aria-pressed=true]'); if (a) a.focus(); }
        const xs = b1 ? (l ? l.items : []).filter(c => norm(c.nombre).includes(b1)) : delGrupo(g), prox = delGrupo(g).find(turno);
        emp.replaceChildren(...(prox && !b1 ? [b('Empezar por el primero', () => { const p = delGrupo(grupo()).find(turno); if (p) abrir(p.clave); })] : []));
        const cola = !b1 && l && ['Dejó de comprar', 'Única compra'].includes(g) ? l.items.filter(x => x.estado === 'cola').length : 0;
        const cerr = c => Number(c.estado === 'pend' && !libre(c)), y = ul.scrollTop;
        ul.replaceChildren(...(xs.length ? [...xs].sort((a, c) => cerr(a) - cerr(c)).map(fila) : [el('li', { class: 'vacio' }, b1 ? 'Ningún cliente de hoy se llama así.' : 'No queda nadie en este grupo.')]), ...(cola ? [el('li', { class: 'nota' }, `Van ${TOPE} por día entre los que dejaron de comprar y los que compraron una vez. ${cola === 1 ? 'Queda 1' : `Quedan ${cola}`} para los próximos días; si querés escribirle hoy a uno, buscalo por su nombre.`)] : [])); ul.scrollTop = y;
      };
      q.addEventListener('input', () => { dibujar(); ul.scrollTop = 0; });
      acc.append(emp, q, b('Mensajes', configurar, 'cl'));
      d.append(el('div', { class: 'cab' }, el('h2', { id: 'mk-ht' }, 'Clientes de hoy'), el('button', { type: 'button', 'aria-label': 'Cerrar', on: () => d.close() }, '✕')), el('div', { class: 'her' }, chips, acc), ul);
      d.addEventListener('close', () => { dibujar = null; d.remove(); }); dibujar(); document.body.append(d); d.showModal();
    }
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
    async function pedir(tipo, clave, ms) {
      const o = guardarOp({ id: uuid(), tipo, clave, ts: Date.now(), estado: 'pend' }); poner('timbre', o.id);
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
        const tel = telDe(c); if (!tel) { paso('numero'); return candidatos(clave); }
        abrirChat(tel);
      } catch (e) { if (n === pedido) { U.error = e.message; paso('sinmarcial'); } }
    }
    async function candidatos(clave) {
      U.cand = null; U.error = ''; pintar();
      try { const r = await pedir('buscar', clave, 20000); if (A && A.clave === clave) U.cand = r; } catch (e) { U.cand = []; U.error = e.message; }
      pintar();
    }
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
      M.baja = ms.some(m => !m.mio && /no (me )?(escriban|escribas|manden|mandes) mas|no quiero (recibir|que me escriban)|dejen de escribir/.test(norm(m.texto)));
      if (A.otro) return paso('ya', { desde: A.otro });
      if (c && c.estado === 'esc') { const re = u && !u.mio && u.fecha >= String(c.escrito).slice(0, 10); return paso('enviado', { desde: String(c.escrito).slice(0, 10), espera: true, msj: re ? u.texto : '' }); }
      if (u && c && u.fecha) {
        const hace = difDias(hoy(), u.fecha), tras = u.fecha > c.ultimo;
        if (!u.mio && tras && hace <= 7) return paso('escribio', { desde: u.fecha, msj: u.texto });
        if (u.mio && tras && hoy() < proxima(u.fecha)) return paso('ya', { desde: u.fecha });
      }
      escribir(textos()[c ? c.tipo : 'habitual']);
    }
    // Pone el texto en el cuadro. Si hay un borrador que no puso la extensión, no lo toca salvo que la persona lo pida.
    async function meter(t) {
      const c = cuadro(); if (!c || !enSuChat()) return false;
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
      const ok = await meter(t); if (!A || A.paso !== 'escribir') return;
      A.puse = t; A.borrador = false; guardar(); U.aviso = ok ? '' : 'No pude escribir el mensaje. Copialo o escribilo vos.'; pintar();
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
      hecho(A.clave, f === hoy() ? 'Escrito hoy' : `Le escribieron ${cuando(f)}`); paso('enviado', { op: o.id, desde: f });
    }
    function resultado(res, volver) {
      const c = cliente(A.clave), nom = { tiene_stock: 'Tiene stock', no_interesa: 'No le interesa', no_contesto: 'No contestó' }[res];
      const o = anotar({ tipo: 'contacto', clave: A.clave, resultado: res, volver: volver || null, ciclo: c ? c.ultimo : null, desde: Date.now() + 6000 });
      const t = nom + (volver ? ` · volver el ${larga(volver)}` : ''); hecho(A.clave, t); paso('fin', { op: o.id, texto: t, antes: A.paso === 'dia' ? 'enviado' : A.paso });
    }
    function deshacer() { const o = leer('op:' + A.op, null); if (!o || o.estado === 'ok' || !o.desde || o.desde <= Date.now()) return pintar(); GM_deleteValue('op:' + A.op); hecho(A.clave, A.antes === 'enviado' ? 'Escrito hoy' : ''); paso(A.antes, { op: '' }); }
    function siguiente() {
      const c = A && cliente(A.clave); if (c && turno(c)) saltear(c.clave);   // quedó sin resolver: no se vuelve a ofrecer hasta repasar los salteados
      const de = grupo(), n = proximo(A && A.clave);
      if (n) return limpiarYseguir(() => { if (n.g !== de) fijarGrupo(n.g); ir(n.c.clave, n.g !== de ? { cambio: [de, n.g] } : null); });
      limpiarYseguir(() => { A = null; guardar(); U.aviso = 'Terminaste el recorrido'; pintar(); });
    }
    function repasar() { A = null; guardar(); poner('salteados', { fecha: hoy(), claves: [] }); if (grupo() !== 'Esperando') fijarGrupo(GRUPOS[0][0]); siguiente(); }
    const pendientes = () => ruta().flatMap(g => delGrupo(g)).filter(turno);
    const final = () => { const n = pendientes().filter(x => salteados().includes(x.clave)).length; return [nota('ok', grupo() === 'Esperando' ? 'No queda nadie más para revisar' : 'Terminaste con los clientes de hoy', !n ? '' : grupo() === 'Esperando' ? `${n === 1 ? 'Queda 1' : `Quedan ${n}`} sin respuesta anotada.` : `${n === 1 ? 'Quedó 1 salteado' : `Quedaron ${n} salteados`}.`), n ? el('div', { class: 'op' }, B(grupo() === 'Esperando' ? 'Revisar de nuevo' : n === 1 ? 'Volver al salteado' : 'Repasar los salteados', repasar, 'p')) : null]; };
    // Al saltear, saca del cuadro solo el texto que puso la extensión y nadie tocó.
    async function limpiarYseguir(f) { if (A && A.paso === 'escribir' && A.puse && enSuChat() && texto() === A.puse.trim()) await meter(''); f(); }
    function numero(tel, key) {
      const n = leer('numeros', {}); n[A.clave] = { tel, ts: Date.now() }; poner('numeros', n);
      if (key && leer('vincular', true)) anotar({ tipo: 'vincular', clave: A.clave, nombre: cliente(A.clave).nombre, key });
      abrirChat(tel);
    }

    // ── Panel ──
    const caja = el('div', { id: 'mk-seguimiento' }), raiz = caja.attachShadow({ mode: 'open' }), hoja = new CSSStyleSheet();
    hoja.replaceSync(`:host{all:initial;position:fixed;top:0;right:0;height:100vh;z-index:900;font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#17293d}
      *{box-sizing:border-box}.panel{width:340px;height:100%;background:#fbfcfe;border-left:1px solid #d3dce6;display:flex;flex-direction:column}
      .cab{background:#102842;color:#fff;padding:9px 10px 9px 16px;display:flex;align-items:center;gap:10px;font-weight:700}.cab span{flex:1;text-align:right;font-weight:500;font-size:14px}.cab button{background:none;border:0;color:#fff;font:inherit;cursor:pointer;padding:4px 8px;border-radius:6px}.cab button:hover{background:#ffffff22}
      .cu{flex:1;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:14px}.pie{padding:12px 16px;border-top:1px solid #dfe6ee;background:#fff;display:grid;gap:7px}
      h2{margin:0 0 3px;font-size:19px;color:#102842;overflow-wrap:anywhere}h3{margin:0 0 5px;font-size:13px;font-weight:600;color:#5b6b7d}p{margin:3px 0 0}.sub{color:#5b6b7d;font-size:13.5px}
      .pill{display:inline-block;border-radius:6px;padding:1px 7px;font-size:12px;font-weight:600;background:#e9eef3;color:#475566}
      .n{border-radius:10px;padding:11px 13px;background:#e6f0fb;color:#1d5a96;overflow-wrap:anywhere}.n.am{background:#fff1d2;color:#7d4b00}.n.ok{background:#e2f5ea;color:#14713f}.n.er{background:#fde8e6;color:#a12626}
      .op{display:grid;gap:7px}.dos{display:grid;grid-template-columns:1fr 1fr;gap:7px}.pick{text-align:left;font-weight:500}.pick b{display:block}ul{margin:0;padding-left:18px}li{overflow-wrap:anywhere}
      .chips{display:flex;gap:6px;flex-wrap:wrap}.ch{font:inherit;font-size:13px;border:1px solid #c5d0dc;background:#fff;color:inherit;border-radius:16px;padding:5px 11px;cursor:pointer}.ch[aria-pressed=true]{background:#102842;color:#fff;border-color:#102842}
      textarea{height:104px;resize:vertical}.sol{position:absolute;right:0;top:40vh;writing-mode:vertical-rl;background:#102842;color:#fff;border:0;border-radius:10px 0 0 10px;padding:14px 8px;font:600 13px system-ui;cursor:pointer}` + ESTILO);
    raiz.adoptedStyleSheets = [hoja]; D.documentElement.append(caja);
    const correr = si => { const a = D.querySelector('#app'); if (a) a.style.width = si ? 'calc(100% - 340px)' : ''; };
    const B = (t, on, cls, off) => el('button', { type: 'button', class: 'b ' + (cls || ''), on, disabled: !!off }, t);
    const nota = (cls, t, d) => el('div', { class: 'n ' + cls, role: 'status' }, el('b', {}, t), d && el('p', {}, d));
    const bloque = (t, ...h) => el('div', {}, el('h3', {}, t), h);
    function ficha(c) {
      return [c.repo.length ? nota('am', 'Tiene una reposición pendiente', `${c.repo.join(', ')}. Atendela antes de ofrecer algo.`) : null,
        c.ult ? bloque(`Último pedido · ${corta(c.ult.fecha)}`, el('ul', {}, c.ult.items.map(x => el('li', {}, x)))) : null,
        c.dejo.length ? bloque('Dejó de llevar', el('ul', {}, c.dejo.map(x => el('li', {}, x)))) : null];
    }
    function respuestas() {
      return bloque('¿Ya contestó?', el('div', { class: 'dos' }, B('Hizo pedido', () => paso('pedido', { antes: A.paso })), B('Tiene stock', () => { U.res = 'tiene_stock'; paso('dia'); }), B('No le interesa', () => { U.res = 'no_interesa'; paso('dia'); }), B('No contestó', () => resultado('no_contesto'))));
    }
    function anotado() {
      const o = A.op && leer('op:' + A.op, null); if (!o || o.estado === 'ok') return null;
      if (o.estado === 'error') return el('div', { class: 'n er', role: 'alert' }, el('b', {}, 'Todavía no quedó anotado en Marcial'), el('p', {}, o.error + '. Se vuelve a intentar solo.'));
      return o.desde && o.desde > Date.now() ? el('div', { class: 'op' }, B('Deshacer', deshacer, 's')) : Date.now() - (o.desde || o.ts) > 8000 ? nota('am', 'Falta anotarlo en Marcial', 'Abrí Marcial en esta PC y se guarda solo.') : el('div', { class: 'sub', role: 'status' }, 'Anotando en Marcial…');
    }
    function dias() {
      const l = []; for (let d = mas(hoy(), 1); l.length < 4; d = mas(d, 1)) if (aF(d).getDay()) l.push(d);
      const sinDom = d => { while (!aF(d).getDay() || feriado(d)) d = mas(d, 1); return d; }; [7, 14].map(n => sinDom(mas(hoy(), n))).forEach(d => { if (!l.includes(d)) l.push(d); });
      const f = el('input', { type: 'date', min: mas(hoy(), 1), max: mas(hoy(), 120), 'aria-label': 'Otra fecha' }), er = el('div', { class: 'sub', role: 'alert' });
      return [bloque(`${U.res === 'tiene_stock' ? 'Tiene stock' : 'No le interesa'}. ¿Cuándo le escribimos?`, el('div', { class: 'dos' }, l.map(d => B(feriado(d) ? `${corta(d)} · Feriado` : larga(d), () => resultado(U.res, d), '', feriado(d))))),
        bloque('Otra fecha', el('div', { class: 'op' }, f, er, B('Usar esta fecha', () => { const v = f.value; er.textContent = !v || v <= hoy() || v > mas(hoy(), 120) ? 'Elegí una fecha desde mañana.' : !aF(v).getDay() ? 'Ese día es domingo.' : feriado(v) ? 'Ese día es feriado.' : ''; if (!er.textContent) resultado(U.res, v); }))), B('Volver', () => paso('enviado'))];
    }
    function cuerpo(c) {
      const p = A.paso, alerta = M.baja && ['escribio', 'escribir', 'ya'].includes(p) ? nota('er', 'Pidió que no le escriban', 'Fijate en la conversación antes de mandarle algo.') : null;
      if (p === 'revisando') return [nota('', 'Revisando en Marcial…')];
      if (p === 'abriendo') return [nota('', 'Abriendo el chat…', telVer(A.tel))];
      if (p === 'sinmarcial') return [nota('er', 'No pude revisar Marcial', U.error || 'Probá de nuevo.'), el('div', { class: 'op' }, B('Reintentar', () => ir(A.clave), 'p'))];
      if (p === 'nochat') return [nota('er', 'No se abrió el chat', U.error || 'Probá de nuevo.'), el('div', { class: 'op' }, B('Reintentar', () => ir(A.clave), 'p'), B('Cambiar el número', () => { paso('numero'); candidatos(A.clave); }))];
      if (p === 'numero') {
        const i = el('input', { type: 'tel', placeholder: 'Ej.: 342 555 0101', 'aria-label': 'Número de WhatsApp' }), er = el('div', { class: 'sub', role: 'alert' });
        i.value = U.num || ''; i.addEventListener('input', () => { U.num = i.value; });
        return [nota('am', '¿Cuál es su WhatsApp?', 'Se confirma una sola vez.'), U.cand === null ? el('div', { class: 'sub' }, 'Buscando en los contactos…') : el('div', { class: 'op' }, U.cand.map(x => el('button', { type: 'button', class: 'b pick', on: () => numero(x.tel, x.key) }, el('b', {}, `${x.nombre} · ${telVer(x.tel)}`), x.nota)), !U.cand.length && el('div', { class: 'sub' }, U.error || 'No encontré ningún contacto parecido.')),
          bloque('Escribir el número', el('div', { class: 'op' }, i, er, B('Usar este número', () => { const t = telAR(i.value); if (!t) { er.textContent = 'Escribilo con característica, sin 0 ni 15.'; return i.focus(); } numero(t); })))];
      }
      if (p === 'escribio') return [alerta, nota('', `Te escribió ${cuando(A.desde)}`, `«${String(A.msj).slice(0, 220)}»`), el('div', { class: 'sub' }, 'No hay un pedido cargado después de ese día. ¿Qué era?'),
        el('div', { class: 'op' }, B('Es un pedido', () => paso('pedido', { antes: 'escribio' }), 'p'), B('Preguntó algo: contestarle', () => escribir('')), B('Escribirle igual', () => escribir(textos()[c.tipo]))), ficha(c)];
      if (p === 'ya') return [alerta, nota('am', `Ya le escribieron ${cuando(A.desde)}`, `Todavía no contestó. Le toca de nuevo el ${larga(proxima(A.desde))}.`), el('div', { class: 'op' }, A.otro ? null : B('Marcar que ya le escribimos', () => registrado(A.desde), 'p'), B('Escribirle igual', () => escribir(textos()[c.tipo]))), ficha(c)];
      if (p === 'escribir') {
        const t = textos();
        if (!M.titulo || U.fuera) return [nota('am', 'Este no es el chat del cliente', `Volvé al chat de ${c.nombre} para seguir.`), B('Abrir su chat', () => ir(A.clave), 'p')];
        return [alerta, A.borrador ? nota('am', 'Ya había un borrador en este chat', 'No lo toqué. Si elegís un mensaje, lo reemplaza.') : A.puse ? nota('', 'El mensaje está listo', 'Revisalo y apretá Enter para mandarlo.') : nota('', 'Escribí tu respuesta', 'Cuando la mandes, queda anotado.'), U.aviso ? nota('er', U.aviso) : null,
          el('div', { class: 'sub' }, 'Chat abierto: ', el('b', {}, M.titulo)), bloque('Cambiar el mensaje', el('div', { class: 'chips' }, Object.keys(MSJ).map(k => el('button', { type: 'button', class: 'ch', 'aria-pressed': String(A.puse === t[k]), on: () => escribir(t[k], true) }, MSJ[k][0])))), ficha(c), B('Ya lo mandé', () => registrado(), 's')];
      }
      if (p === 'enviado') { const v = proxima(A.desde || hoy()); return [A.espera ? A.msj ? nota('', 'Te contestó', `«${String(A.msj).slice(0, 220)}»`) : nota('am', 'Todavía no contestó', `Le escribimos ${cuando(A.desde)}. Si no pide, le toca de nuevo ${v <= hoy() ? 'hoy' : 'el ' + larga(v)}.`) : nota('ok', 'Le escribí', `Si no pide, le toca de nuevo ${v <= hoy() ? 'hoy' : 'el ' + larga(v)}.`), anotado(), respuestas(), ficha(c)]; }
      if (p === 'dia') return dias();
      if (p === 'pedido') {
        const u = mensajes().filter(m => !m.mio).pop(), ta = el('textarea', { 'aria-label': 'Qué pidió', maxlength: '2000' }, U.pedido || A.msj || (enSuChat() && u && u.fecha === hoy() ? u.texto : '')), er = el('div', { class: 'sub', role: 'alert' });
        ta.addEventListener('input', () => { U.pedido = ta.value; });
        const ok = B('Pasar para cargar', () => { const v = ta.value.trim(); if (!v || ['Audio', 'Foto o archivo', 'Emoji o sticker'].includes(v)) { er.textContent = 'Escribí qué pidió.'; return ta.focus(); } ok.disabled = true; const o = anotar({ tipo: 'pedido', clave: A.clave, nombre: c.nombre, texto: v, idPedido: 'pac_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), desde: Date.now() + 6000 }); U.pedido = ''; hecho(A.clave, 'Pedido pasado para cargar'); paso('fin', { op: o.id, texto: 'Pedido pasado para cargar' }); }, 'p');
        return [bloque('Pasar a «Pedidos para cargar»', ta, er, el('div', { class: 'sub' }, 'Lo carga una persona en Marcial. La extensión no crea el pedido.')), el('div', { class: 'op' }, ok, B('Volver', () => paso(A.antes)))];
      }
      return [nota('ok', A.texto || 'Listo', 'Listo por hoy.'), anotado(), ficha(c)];
    }
    // auto: refresco de fondo; no se dibuja si la persona está escribiendo en el panel.
    function pintar(auto) {
      const l = lista(), c = A && cliente(A.clave), foco = raiz.activeElement && raiz.activeElement.matches('textarea,input');
      if (auto && foco) return;
      const hay = !!(A || U.aviso) && !U.plegado; correr(hay);
      if (!A && !U.aviso && !l) return raiz.replaceChildren();
      if (!hay) return raiz.replaceChildren(el('button', { type: 'button', class: 'sol', on: () => { U.plegado = false; if (!A) siguiente(); else pintar(); } }, 'Seguimiento'));
      const quedan = l ? pendientes().length : 0, cerrado = A && ['enviado', 'fin'].includes(A.paso);
      const otros = !!proximo(A && A.clave);
      raiz.replaceChildren(el('div', { class: 'panel', role: 'complementary', 'aria-label': 'Seguimiento Marcial' },
        el('div', { class: 'cab' }, 'Seguimiento', el('span', {}, `Quedan ${quedan}`), el('button', { type: 'button', 'aria-label': 'Ocultar panel', on: () => { U.plegado = true; pintar(); } }, '✕')),
        el('div', { class: 'cu' }, !A ? final() : !c ? nota('am', 'Este cliente ya no está en la lista', 'Actualizá la agenda en Marcial.') : [A.cambio && !cerrado ? nota('ok', `Terminaste con «${nomGrupo(A.cambio[0])}»`, `Ahora sigue «${nomGrupo(A.cambio[1])}».`) : null, el('div', {}, el('h2', {}, c.nombre), el('span', { class: 'pill' }, c.etiqueta), el('div', { class: 'sub' }, c.motivo)), cuerpo(c), cerrado && !otros ? final() : null]),
        el('div', { class: 'pie' }, B(cerrado || !A ? 'Siguiente' : 'Saltear por ahora', siguiente, cerrado ? 'p' : '', !otros && (cerrado || !A)))));
    }

    // El pedido de abrir un chat viene de Marcial. Lo toma la pestaña de WhatsApp que ya está abierta; si no hay, la recién abierta.
    function tomar(a) { if (!a || Date.now() - a.ts > 90000 || (leer('visto', {}) || {}).id === a.id) return false; poner('visto', { id: a.id }); try { window.focus(); } catch (e) { /* la persona cambia de pestaña */ } poner('salteados', { fecha: hoy(), claves: [] }); limpiarYseguir(() => ir(a.clave)); return true; }
    GM_addValueChangeListener('abrir', (k, v, a) => tomar(a));
    ['lista', 'dia', 'grupo'].forEach(k => GM_addValueChangeListener(k, () => pintar(true)));
    setInterval(() => { mirarEnvio(); if (A && A.fecha !== hoy()) { A = null; guardar(); pintar(); } }, 700);
    setInterval(() => { if (A && A.op && ['enviado', 'fin'].includes(A.paso)) pintar(true); }, 2000);
    if (!tomar(leer('abrir', null))) {
      if (A && A.paso === 'abriendo' && Date.now() - A.ts < 90000) alAbrir();
      else if (A && ['escribir', 'escribio', 'ya', 'abriendo', 'revisando', 'numero', 'nochat', 'sinmarcial'].includes(A.paso)) { A = null; guardar(); pintar(); }
      else pintar();
    }
  }
})();

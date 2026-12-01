// ==========================================
// 1. CONFIGURACIÓN DE SUPABASE
// ==========================================
const SUPABASE_URL = "https://kqtbtpxvrsyktwfvxtxq.supabase.co"; // Ej: "https://tu-proyecto.supabase.co"
const SUPABASE_ANON_KEY = "sb_publishable_vt3sq5h-0KQ7tC2_CJL0Qg_VcE5YA3A"; // Pega aquí tu clave anon / publishable de Supabase

const usaNube = Boolean(SUPABASE_URL.trim() && SUPABASE_ANON_KEY.trim());
const supabaseClient =
  usaNube && window.supabase
    ? window.supabase.createClient(SUPABASE_URL.trim(), SUPABASE_ANON_KEY.trim())
    : null;

const LOCAL_PRESTAMOS_KEY = "control_prestamos_cloud_v1";
const TASAS_KEY = "control_prestamos_tasas_v1";
const TASAS_POR_DEFECTO = [5, 10, 15, 20, 25, 30];

let prestamos = [];
let tasasInteres = JSON.parse(localStorage.getItem(TASAS_KEY) || "null") || [...TASAS_POR_DEFECTO];

// ==========================================
// 2. UTILIDADES DE FORMATO Y FECHAS
// ==========================================
const formatoCOP = (valor) =>
  new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Number(valor) || 0);

const hoyISO = () => {
  const hoy = new Date();
  hoy.setMinutes(hoy.getMinutes() - hoy.getTimezoneOffset());
  return hoy.toISOString().split("T")[0];
};

const sumarUnMes = (fechaStr) => {
  if (!fechaStr) return hoyISO();
  const [anio, mes, dia] = fechaStr.split("-").map(Number);
  const fecha = new Date(anio, mes, dia);
  if (fecha.getMonth() !== mes % 12) {
    fecha.setDate(0);
  }
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, "0");
  const d = String(fecha.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const abrirModal = (id) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove("hidden");
  el.classList.add("flex");
};

const cerrarModal = (id) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add("hidden");
  el.classList.remove("flex");
};

const setEstadoConexion = (texto, tipo = "local") => {
  const el = document.getElementById("estadoConexion");
  if (!el) return;
  el.textContent = texto;
  el.className =
    tipo === "online"
      ? "text-xs text-emerald-400"
      : tipo === "error"
      ? "text-xs text-red-400"
      : "text-xs text-amber-300";
};

// ==========================================
// 3. CARGA Y GUARDADO DE DATOS (SUPABASE / LOCAL)
// ==========================================
const guardarLocal = () => {
  localStorage.setItem(LOCAL_PRESTAMOS_KEY, JSON.stringify(prestamos));
};

const cargarDatos = async () => {
  if (usaNube && supabaseClient) {
    setEstadoConexion("Conectando con Supabase...", "local");

    const { data: dataPrestamos, error: errPrestamos } = await supabaseClient
      .from("prestamos")
      .select("*")
      .order("id", { ascending: false });

    if (errPrestamos) {
      console.error(errPrestamos);
      setEstadoConexion("Error de conexión con Supabase: " + errPrestamos.message, "error");
      prestamos = JSON.parse(localStorage.getItem(LOCAL_PRESTAMOS_KEY) || "[]");
      renderizar();
      return;
    }

    const { data: dataMovimientos, error: errMov } = await supabaseClient
      .from("movimientos_prestamo")
      .select("*")
      .order("id", { ascending: true });

    if (errMov) {
      console.error(errMov);
    }

    const movPorPrestamo = {};
    (dataMovimientos || []).forEach((m) => {
      if (!movPorPrestamo[m.prestamo_id]) movPorPrestamo[m.prestamo_id] = [];
      movPorPrestamo[m.prestamo_id].push(m);
    });

    prestamos = (dataPrestamos || []).map((p) => ({
      ...p,
      movimientos: movPorPrestamo[p.id] || [],
    }));

    setEstadoConexion("Conectado a Supabase (PostgreSQL en la nube)", "online");
  } else {
    setEstadoConexion("Modo local activo — pega SUPABASE_URL y SUPABASE_ANON_KEY en app.js", "local");
    prestamos = JSON.parse(localStorage.getItem(LOCAL_PRESTAMOS_KEY) || "[]");
  }

  renderizar();
};

// ==========================================
// 4. GESTIÓN DE TASAS DE INTERÉS
// ==========================================
const poblarSelectTasas = (selectId, valorSeleccionado) => {
  const select = document.getElementById(selectId);
  if (!select) return;
  select.innerHTML = tasasInteres
    .map(
      (t) =>
        `<option value="${t}" ${Number(t) === Number(valorSeleccionado) ? "selected" : ""}>${t}% mensual</option>`
    )
    .join("");
};

const renderizarListaTasasUI = () => {
  const cont = document.getElementById("listaTasasUI");
  if (!cont) return;
  cont.innerHTML = tasasInteres
    .map(
      (t) => `
      <span class="inline-flex items-center gap-2 bg-indigo-50 text-indigo-800 border border-indigo-200 px-3 py-1.5 rounded-full text-xs font-semibold">
        ${t}%
        ${
          tasasInteres.length > 1
            ? `<button type="button" data-del-tasa="${t}" class="text-red-500 hover:text-red-700 font-bold cursor-pointer">&times;</button>`
            : ""
        }
      </span>
    `
    )
    .join("");
};

const guardarTasas = () => {
  tasasInteres = [...new Set(tasasInteres.map(Number))].sort((a, b) => a - b);
  localStorage.setItem(TASAS_KEY, JSON.stringify(tasasInteres));
  poblarSelectTasas("tasaInteres", tasasInteres.includes(20) ? 20 : tasasInteres[0]);
  renderizarListaTasasUI();
  actualizarVistaPrevia();
  renderizar();
};

const actualizarVistaPrevia = () => {
  const monto = parseFloat(document.getElementById("montoPrestamo").value) || 0;
  const tasa = parseFloat(document.getElementById("tasaInteres").value) || 0;
  document.getElementById("vistaPreviaInteres").textContent = formatoCOP(monto * (tasa / 100));
};

// ==========================================
// 5. PAGOS / ABONOS
// ==========================================
const autocompletarMontoPago = () => {
  const id = document.getElementById("pagoPrestamoId").value;
  const p = prestamos.find((item) => String(item.id) === String(id));
  if (!p) return;

  const tipo = document.getElementById("tipoPago").value;
  const saldo = Number(p.saldo_capital || 0);
  const tasa = Number(p.tasa_mensual || 0);
  const interesActual = Math.round(saldo * (tasa / 100));

  const inputInteres = document.getElementById("montoPagoInteres");
  const inputCapital = document.getElementById("montoPagoCapital");
  const inputNuevaFecha = document.getElementById("nuevaFechaCobro");

  if (tipo === "INTERES") {
    inputInteres.value = interesActual;
    inputCapital.value = 0;
    inputNuevaFecha.value = sumarUnMes(p.fecha_proximo_cobro);
  } else if (tipo === "CAPITAL") {
    inputInteres.value = 0;
    inputCapital.value = "";
    inputNuevaFecha.value = p.fecha_proximo_cobro || hoyISO();
  } else if (tipo === "MIXTO") {
    inputInteres.value = interesActual;
    inputCapital.value = "";
    inputNuevaFecha.value = sumarUnMes(p.fecha_proximo_cobro);
  } else if (tipo === "LIQUIDACION") {
    inputInteres.value = interesActual;
    inputCapital.value = saldo;
    inputNuevaFecha.value = "";
  }
};

// ==========================================
// 6. RENDERIZADO DE KPIs Y TABLA
// ==========================================
const renderizar = () => {
  const texto = (document.getElementById("buscador").value || "").toLowerCase().trim();
  const filtro = document.getElementById("filtroEstado").value;
  const hoy = hoyISO();

  let capitalCalle = 0;
  let interesMensualTotal = 0;
  let interesCobradoTotal = 0;
  let activosCount = 0;
  let vencidosCount = 0;

  prestamos.forEach((p) => {
    const saldo = Number(p.saldo_capital || 0);
    const tasa = Number(p.tasa_mensual || 0);

    (p.movimientos || []).forEach((m) => {
      interesCobradoTotal += Number(m.interes_pagado || 0);
    });

    if (p.estado !== "PAGADO") {
      activosCount++;
      capitalCalle += saldo;
      interesMensualTotal += saldo * (tasa / 100);
      if (p.fecha_proximo_cobro && p.fecha_proximo_cobro < hoy) {
        vencidosCount++;
      }
    }
  });

  document.getElementById("kpiCapitalCalle").textContent = formatoCOP(capitalCalle);
  document.getElementById("kpiInteresMensual").textContent = formatoCOP(interesMensualTotal);
  document.getElementById("kpiInteresCobrado").textContent = formatoCOP(interesCobradoTotal);
  document.getElementById("kpiConteo").textContent = `${activosCount} / ${vencidosCount}`;

  const filtrados = prestamos.filter((p) => {
    const coincideTexto =
      !texto ||
      (p.nombre_cliente && p.nombre_cliente.toLowerCase().includes(texto)) ||
      (p.documento && String(p.documento).toLowerCase().includes(texto)) ||
      (p.telefono && String(p.telefono).toLowerCase().includes(texto)) ||
      (p.direccion && String(p.direccion).toLowerCase().includes(texto));

    const esVencido = p.estado !== "PAGADO" && p.fecha_proximo_cobro && p.fecha_proximo_cobro < hoy;

    if (filtro === "ACTIVO") return coincideTexto && p.estado !== "PAGADO";
    if (filtro === "VENCIDO") return coincideTexto && esVencido;
    if (filtro === "PAGADO") return coincideTexto && p.estado === "PAGADO";
    return coincideTexto;
  });

  const tbody = document.getElementById("tablaPrestamos");
  const sinRegistros = document.getElementById("sinRegistros");

  if (filtrados.length === 0) {
    tbody.innerHTML = "";
    sinRegistros.classList.remove("hidden");
    return;
  }

  sinRegistros.classList.add("hidden");
  tbody.innerHTML = filtrados
    .map((p) => {
      const inicial = Number(p.monto_inicial || 0);
      const saldo = Number(p.saldo_capital || 0);
      const tasa = Number(p.tasa_mensual || 0);
      const interesMes = saldo * (tasa / 100);
      const esVencido = p.estado !== "PAGADO" && p.fecha_proximo_cobro && p.fecha_proximo_cobro < hoy;

      let badge = `<span class="px-2.5 py-1 text-xs font-semibold rounded-full bg-emerald-100 text-emerald-700">Al día</span>`;
      if (p.estado === "PAGADO") {
        badge = `<span class="px-2.5 py-1 text-xs font-semibold rounded-full bg-slate-200 text-slate-700">Pagado</span>`;
      } else if (esVencido) {
        badge = `<span class="px-2.5 py-1 text-xs font-semibold rounded-full bg-red-100 text-red-700">Vencido</span>`;
      }

      return `
        <tr class="hover:bg-slate-50 transition">
          <td class="py-3.5 px-4">
            <div class="font-semibold text-slate-900">${p.nombre_cliente}</div>
            <div class="text-xs text-slate-500">CC: ${p.documento || "N/A"} • Tel: ${p.telefono}</div>
            ${p.direccion ? `<div class="text-xs text-slate-400">${p.direccion}</div>` : ""}
          </td>
          <td class="py-3.5 px-4 text-slate-600">${formatoCOP(inicial)}</td>
          <td class="py-3.5 px-4 font-bold text-slate-900">${formatoCOP(saldo)}</td>
          <td class="py-3.5 px-4 font-semibold text-blue-600">${formatoCOP(interesMes)} <span class="text-xs text-slate-400">(${tasa}%)</span></td>
          <td class="py-3.5 px-4 text-slate-700">${p.estado === "PAGADO" ? "—" : p.fecha_proximo_cobro || "—"}</td>
          <td class="py-3.5 px-4">${badge}</td>
          <td class="py-3.5 px-4 text-right space-x-1 whitespace-nowrap">
            ${
              p.estado !== "PAGADO"
                ? `<button type="button" data-action="pagar" data-id="${p.id}" class="bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg cursor-pointer">Abonar</button>
                   <button type="button" data-action="tasa" data-id="${p.id}" class="bg-indigo-100 hover:bg-indigo-200 text-indigo-800 text-xs font-semibold px-2.5 py-1.5 rounded-lg cursor-pointer">Cambiar %</button>`
                : ""
            }
            <button type="button" data-action="whatsapp" data-id="${p.id}" class="bg-green-600 hover:bg-green-500 text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg cursor-pointer">WhatsApp</button>
            <button type="button" data-action="historial" data-id="${p.id}" class="bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-semibold px-2.5 py-1.5 rounded-lg cursor-pointer">Historial</button>
            <button type="button" data-action="eliminar" data-id="${p.id}" class="text-red-500 hover:text-red-700 text-xs px-2 py-1.5 cursor-pointer">Eliminar</button>
          </td>
        </tr>
      `;
    })
    .join("");
};

// ==========================================
// 7. EVENTOS DE LA INTERFAZ
// ==========================================
document.addEventListener("DOMContentLoaded", () => {
  poblarSelectTasas("tasaInteres", tasasInteres.includes(20) ? 20 : tasasInteres[0]);

  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => cerrarModal(btn.getAttribute("data-close")));
  });

  document.getElementById("btnRefrescar").addEventListener("click", cargarDatos);

  document.getElementById("btnNuevoPrestamo").addEventListener("click", () => {
    document.getElementById("formNuevoPrestamo").reset();
    const hoy = hoyISO();
    document.getElementById("fechaPrestamo").value = hoy;
    document.getElementById("fechaProximoCobro").value = sumarUnMes(hoy);
    poblarSelectTasas("tasaInteres", tasasInteres.includes(20) ? 20 : tasasInteres[0]);
    document.getElementById("vistaPreviaInteres").textContent = "$0";
    abrirModal("modalNuevoPrestamo");
  });

  document.getElementById("fechaPrestamo").addEventListener("change", (e) => {
    document.getElementById("fechaProximoCobro").value = sumarUnMes(e.target.value);
  });

  document.getElementById("montoPrestamo").addEventListener("input", actualizarVistaPrevia);
  document.getElementById("tasaInteres").addEventListener("change", actualizarVistaPrevia);

  // Guardar nuevo préstamo
  document.getElementById("formNuevoPrestamo").addEventListener("submit", async (e) => {
    e.preventDefault();
    const monto = parseFloat(document.getElementById("montoPrestamo").value);
    const tasa = parseFloat(document.getElementById("tasaInteres").value);
    const fechaPrestamo = document.getElementById("fechaPrestamo").value;
    const fechaProximoCobro = document.getElementById("fechaProximoCobro").value;
    const obs = document.getElementById("observaciones").value.trim();

    const payload = {
      nombre_cliente: document.getElementById("clienteNombre").value.trim(),
      documento: document.getElementById("clienteDocumento").value.trim() || null,
      telefono: document.getElementById("clienteTelefono").value.trim(),
      direccion: document.getElementById("clienteDireccion").value.trim() || null,
      fecha_prestamo: fechaPrestamo,
      fecha_proximo_cobro: fechaProximoCobro,
      monto_inicial: monto,
      saldo_capital: monto,
      tasa_mensual: tasa,
      observaciones: obs || null,
      estado: "ACTIVO",
    };

    if (usaNube && supabaseClient) {
      const { data, error } = await supabaseClient.from("prestamos").insert([payload]).select();
      if (error) {
        alert("Error al guardar préstamo en Supabase: " + error.message);
        return;
      }
      const creado = data && data[0];
      if (creado) {
        await supabaseClient.from("movimientos_prestamo").insert([
          {
            prestamo_id: creado.id,
            fecha_pago: fechaPrestamo,
            tipo: "DESEMBOLSO",
            interes_pagado: 0,
            capital_pagado: 0,
            saldo_resultante: monto,
            nota: `Entrega inicial del préstamo (${tasa}% mensual)`,
          },
        ]);
      }
      await cargarDatos();
    } else {
      payload.id = Date.now();
      payload.movimientos = [
        {
          fecha_pago: fechaPrestamo,
          tipo: "DESEMBOLSO",
          interes_pagado: 0,
          capital_pagado: 0,
          saldo_resultante: monto,
          nota: `Entrega inicial del préstamo (${tasa}% mensual)`,
        },
      ];
      prestamos.unshift(payload);
      guardarLocal();
      renderizar();
    }

    cerrarModal("modalNuevoPrestamo");
  });

  // Tasas
  document.getElementById("btnAbrirTasas").addEventListener("click", () => {
    document.getElementById("nuevaTasaInput").value = "";
    renderizarListaTasasUI();
    abrirModal("modalTasas");
  });

  document.getElementById("formAgregarTasa").addEventListener("submit", (e) => {
    e.preventDefault();
    const val = parseFloat(document.getElementById("nuevaTasaInput").value);
    if (isNaN(val) || val < 0) return;
    tasasInteres.push(val);
    document.getElementById("nuevaTasaInput").value = "";
    guardarTasas();
  });

  document.getElementById("listaTasasUI").addEventListener("click", (e) => {
    const tasaAttr = e.target.getAttribute("data-del-tasa");
    if (!tasaAttr || tasasInteres.length <= 1) return;
    tasasInteres = tasasInteres.filter((t) => Number(t) !== Number(tasaAttr));
    guardarTasas();
  });

  document.getElementById("formCambiarTasa").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("cambioTasaPrestamoId").value;
    const nuevaTasa = parseFloat(document.getElementById("selectNuevaTasaPrestamo").value);
    const p = prestamos.find((item) => String(item.id) === String(id));
    if (!p || isNaN(nuevaTasa)) return;

    const tasaAnterior = Number(p.tasa_mensual || 0);
    const saldo = Number(p.saldo_capital || 0);

    if (usaNube && supabaseClient) {
      const { error } = await supabaseClient
        .from("prestamos")
        .update({ tasa_mensual: nuevaTasa })
        .eq("id", p.id);

      if (error) {
        alert("Error actualizando tasa: " + error.message);
        return;
      }

      await supabaseClient.from("movimientos_prestamo").insert([
        {
          prestamo_id: p.id,
          fecha_pago: hoyISO(),
          tipo: "AJUSTE_TASA",
          interes_pagado: 0,
          capital_pagado: 0,
          saldo_resultante: saldo,
          nota: `Tasa modificada de ${tasaAnterior}% a ${nuevaTasa}% mensual`,
        },
      ]);
      await cargarDatos();
    } else {
      p.tasa_mensual = nuevaTasa;
      p.movimientos.push({
        fecha_pago: hoyISO(),
        tipo: "AJUSTE_TASA",
        interes_pagado: 0,
        capital_pagado: 0,
        saldo_resultante: saldo,
        nota: `Tasa modificada de ${tasaAnterior}% a ${nuevaTasa}% mensual`,
      });
      guardarLocal();
      renderizar();
    }

    cerrarModal("modalCambiarTasa");
  });

  // Pagos
  document.getElementById("tipoPago").addEventListener("change", autocompletarMontoPago);

  document.getElementById("formPago").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("pagoPrestamoId").value;
    const p = prestamos.find((item) => String(item.id) === String(id));
    if (!p) return;

    const saldoActual = Number(p.saldo_capital || 0);
    const tipo = document.getElementById("tipoPago").value;
    const pagoInteres = parseFloat(document.getElementById("montoPagoInteres").value) || 0;
    const pagoCapital = parseFloat(document.getElementById("montoPagoCapital").value) || 0;
    const fechaPago = document.getElementById("fechaPago").value;
    const nuevaFecha = document.getElementById("nuevaFechaCobro").value;
    const nota = document.getElementById("notaPago").value.trim() || "Pago registrado";

    if (pagoCapital > saldoActual) {
      alert("El abono a capital no puede ser mayor al saldo capital actual.");
      return;
    }

    const nuevoSaldo = Math.max(0, saldoActual - pagoCapital);
    const nuevoEstado = nuevoSaldo === 0 ? "PAGADO" : p.estado;
    const proximaFechaFinal = nuevoSaldo === 0 ? p.fecha_proximo_cobro : nuevaFecha || p.fecha_proximo_cobro;

    if (usaNube && supabaseClient) {
      const { error } = await supabaseClient
        .from("prestamos")
        .update({
          saldo_capital: nuevoSaldo,
          estado: nuevoEstado,
          fecha_proximo_cobro: proximaFechaFinal,
        })
        .eq("id", p.id);

      if (error) {
        alert("Error aplicando el pago: " + error.message);
        return;
      }

      await supabaseClient.from("movimientos_prestamo").insert([
        {
          prestamo_id: p.id,
          fecha_pago: fechaPago,
          tipo,
          interes_pagado: pagoInteres,
          capital_pagado: pagoCapital,
          saldo_resultante: nuevoSaldo,
          nota,
        },
      ]);

      await cargarDatos();
    } else {
      p.saldo_capital = nuevoSaldo;
      p.estado = nuevoEstado;
      p.fecha_proximo_cobro = proximaFechaFinal;
      p.movimientos.push({
        fecha_pago: fechaPago,
        tipo,
        interes_pagado: pagoInteres,
        capital_pagado: pagoCapital,
        saldo_resultante: nuevoSaldo,
        nota,
      });
      guardarLocal();
      renderizar();
    }

    cerrarModal("modalPago");
  });

  // Acciones por fila
  document.getElementById("tablaPrestamos").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-action");
    const id = btn.getAttribute("data-id");
    const p = prestamos.find((item) => String(item.id) === String(id));
    if (!p) return;

    const saldo = Number(p.saldo_capital || 0);
    const tasa = Number(p.tasa_mensual || 0);

    if (action === "pagar") {
      document.getElementById("pagoPrestamoId").value = p.id;
      document.getElementById("fechaPago").value = hoyISO();
      document.getElementById("tipoPago").value = "INTERES";
      document.getElementById("notaPago").value = "";
      const interesActual = saldo * (tasa / 100);
      document.getElementById("infoClientePago").innerHTML = `
        <div class="flex justify-between"><span>Cliente:</span><strong>${p.nombre_cliente}</strong></div>
        <div class="flex justify-between"><span>Saldo Capital Actual:</span><strong>${formatoCOP(saldo)}</strong></div>
        <div class="flex justify-between"><span>Interés del Periodo (${tasa}%):</span><strong class="text-blue-600">${formatoCOP(interesActual)}</strong></div>
      `;
      autocompletarMontoPago();
      abrirModal("modalPago");
    } else if (action === "tasa") {
      document.getElementById("cambioTasaPrestamoId").value = p.id;
      document.getElementById("infoCambioTasa").textContent =
        `Cliente: ${p.nombre_cliente} • Saldo actual: ${formatoCOP(saldo)} • Tasa actual: ${tasa}%`;
      poblarSelectTasas("selectNuevaTasaPrestamo", tasa);
      abrirModal("modalCambiarTasa");
    } else if (action === "whatsapp") {
      const tel = String(p.telefono || "").replace(/\D/g, "");
      const prefijo = tel.length === 10 ? "57" : "";
      const interes = saldo * (tasa / 100);
      const mensaje =
        `Hola ${p.nombre_cliente}, te comparto el resumen de tu préstamo:%0A` +
        `• Saldo Capital: ${formatoCOP(saldo)}%0A` +
        `• Interés mensual (${tasa}%): ${formatoCOP(interes)}%0A` +
        `• Próximo cobro: ${p.fecha_proximo_cobro || "Por confirmar"}%0A` +
        `Quedo atento. ¡Saludos!`;
      window.open(`https://wa.me/${prefijo}${tel}?text=${mensaje}`, "_blank");
    } else if (action === "historial") {
      document.getElementById("tituloHistorial").textContent = `Historial: ${p.nombre_cliente}`;
      document.getElementById("subtituloHistorial").textContent =
        `Inicial: ${formatoCOP(p.monto_inicial)} | Tasa: ${tasa}% | Dir: ${p.direccion || "N/A"} | Obs: ${p.observaciones || "Ninguna"}`;

      const movs = p.movimientos || [];
      document.getElementById("contenidoHistorial").innerHTML = movs.length
        ? movs
            .slice()
            .reverse()
            .map(
              (m) => `
              <div class="p-3 rounded-lg border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:justify-between gap-2">
                <div>
                  <span class="text-xs font-bold uppercase px-2 py-0.5 rounded bg-slate-200 text-slate-700">${m.tipo}</span>
                  <span class="text-xs text-slate-500 ml-2">${m.fecha_pago || ""}</span>
                  <p class="text-xs text-slate-600 mt-1">${m.nota || ""}</p>
                </div>
                <div class="text-right text-xs space-y-0.5">
                  ${Number(m.interes_pagado) > 0 ? `<p class="text-emerald-600 font-semibold">Interés: +${formatoCOP(m.interes_pagado)}</p>` : ""}
                  ${Number(m.capital_pagado) > 0 ? `<p class="text-blue-600 font-semibold">Abono Capital: -${formatoCOP(m.capital_pagado)}</p>` : ""}
                  <p class="text-slate-700 font-bold">Saldo Capital: ${formatoCOP(m.saldo_resultante)}</p>
                </div>
              </div>
            `
            )
            .join("")
        : `<p class="text-slate-400 text-center py-6">No hay movimientos registrados.</p>`;

      abrirModal("modalHistorial");
    } else if (action === "eliminar") {
      if (!confirm(`¿Eliminar el préstamo de ${p.nombre_cliente} y su historial?`)) return;
      if (usaNube && supabaseClient) {
        const { error } = await supabaseClient.from("prestamos").delete().eq("id", p.id);
        if (error) {
          alert("Error eliminando préstamo: " + error.message);
          return;
        }
        await cargarDatos();
      } else {
        prestamos = prestamos.filter((item) => String(item.id) !== String(id));
        guardarLocal();
        renderizar();
      }
    }
  });

  document.getElementById("buscador").addEventListener("input", renderizar);
  document.getElementById("filtroEstado").addEventListener("change", renderizar);

  cargarDatos();
});
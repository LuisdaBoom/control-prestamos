// ==========================================
// 1. CONFIGURACIÓN DE API (CLOUDFLARE WORKER + D1)
// ==========================================
const API_BASE_URL = "https://api-prestamos.ldboomaraujo.workers.dev";
const usaNube = Boolean(API_BASE_URL.trim());

const TOKEN_KEY = "control_prestamos_token_v1";
const USER_KEY = "control_prestamos_user_v1";
const LOCAL_PRESTAMOS_KEY = "control_prestamos_cloud_v1";
const TASAS_KEY = "control_prestamos_tasas_v1";
const TASAS_POR_DEFECTO = [5, 10, 15, 20, 25, 30];

let authToken = localStorage.getItem(TOKEN_KEY) || "";
let usuarioActual = JSON.parse(localStorage.getItem(USER_KEY) || "null");
let rutas = [];
let rutaSeleccionada = "TODAS";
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

const guardarSesion = (token, usuario) => {
  authToken = token || "";
  usuarioActual = usuario || null;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);

  if (usuario) localStorage.setItem(USER_KEY, JSON.stringify(usuario));
  else localStorage.removeItem(USER_KEY);

  actualizarUIUsuario();
};

const cerrarSesion = () => {
  guardarSesion("", null);
  rutas = [];
  prestamos = [];
  renderizar();
  setEstadoConexion("Sesión cerrada. Inicia sesión para continuar.", "local");
  mostrarPantallaAuth(true);
};

const apiRequest = async (path, options = {}, { limpiarEn401 = true } = {}) => {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && limpiarEn401) {
    guardarSesion("", null);
    mostrarPantallaAuth(true);
  }
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Error HTTP ${res.status}`);
  }
  return data;
};

// ==========================================
// 3. INTERFAZ DE AUTH Y RUTAS
// ==========================================
const montarControlesAuthYRutas = () => {
  if (!document.getElementById("authOverlay")) {
    const overlay = document.createElement("div");
    overlay.id = "authOverlay";
    overlay.className =
      "fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm hidden items-center justify-center p-4";
    overlay.innerHTML = `
      <div class="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="bg-slate-900 text-white px-6 py-5">
          <h2 id="authTitulo" class="text-xl font-bold">Iniciar Sesión</h2>
          <p id="authSubtitulo" class="text-xs text-slate-300 mt-1">Accede a tu cartera de préstamos y rutas en la nube</p>
        </div>
        <div class="p-6">
          <div class="flex gap-2 mb-5 bg-slate-100 p-1 rounded-xl">
            <button type="button" id="tabLogin" class="flex-1 py-2 text-xs font-bold rounded-lg bg-white text-slate-900 shadow cursor-pointer">Ingresar</button>
            <button type="button" id="tabRegister" class="flex-1 py-2 text-xs font-bold rounded-lg text-slate-600 hover:text-slate-900 cursor-pointer">Crear Cuenta</button>
          </div>

          <form id="formAuth" class="space-y-4">
            <div id="campoNombreAuth" class="hidden">
              <label class="block text-xs font-semibold text-slate-700 mb-1">Nombre completo o negocio</label>
              <input type="text" id="authNombre" placeholder="Ej. Inversiones del Valle" class="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Correo electrónico</label>
              <input type="email" id="authEmail" required placeholder="correo@ejemplo.com" class="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Contraseña</label>
              <input type="password" id="authPassword" required minlength="6" placeholder="Mínimo 6 caracteres" class="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <p id="authError" class="text-xs text-red-600 font-medium hidden"></p>
            <button type="submit" id="btnSubmitAuth" class="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-xl text-sm transition cursor-pointer">
              Entrar al sistema
            </button>
          </form>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    let modoRegistro = false;
    const setModo = (esRegistro) => {
      modoRegistro = esRegistro;
      document.getElementById("campoNombreAuth").classList.toggle("hidden", !esRegistro);
      document.getElementById("authNombre").required = esRegistro;
      document.getElementById("authTitulo").textContent = esRegistro ? "Crear Cuenta Nueva" : "Iniciar Sesión";
      document.getElementById("authSubtitulo").textContent = esRegistro
        ? "Registra tu cuenta y obtén tu Ruta Principal automáticamente"
        : "Accede a tu cartera de préstamos y rutas en la nube";
      document.getElementById("btnSubmitAuth").textContent = esRegistro ? "Registrarme y entrar" : "Entrar al sistema";
      document.getElementById("authError").classList.add("hidden");

      const tabLogin = document.getElementById("tabLogin");
      const tabRegister = document.getElementById("tabRegister");
      if (!esRegistro) {
        tabLogin.className = "flex-1 py-2 text-xs font-bold rounded-lg bg-white text-slate-900 shadow cursor-pointer";
        tabRegister.className = "flex-1 py-2 text-xs font-bold rounded-lg text-slate-600 hover:text-slate-900 cursor-pointer";
      } else {
        tabRegister.className = "flex-1 py-2 text-xs font-bold rounded-lg bg-white text-slate-900 shadow cursor-pointer";
        tabLogin.className = "flex-1 py-2 text-xs font-bold rounded-lg text-slate-600 hover:text-slate-900 cursor-pointer";
      }
    };

    document.getElementById("tabLogin").addEventListener("click", () => setModo(false));
    document.getElementById("tabRegister").addEventListener("click", () => setModo(true));

    document.getElementById("formAuth").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("authError");
      const btnSubmit = document.getElementById("btnSubmitAuth");
      errEl.classList.add("hidden");
      btnSubmit.disabled = true;

      const email = document.getElementById("authEmail").value.trim();
      const password = document.getElementById("authPassword").value;
      const nombre = document.getElementById("authNombre").value.trim();

      try {
        const endpoint = modoRegistro ? "/api/auth/register" : "/api/auth/login";
        const body = modoRegistro ? { nombre, email, password } : { email, password };
        const res = await apiRequest(endpoint, {
          method: "POST",
          body: JSON.stringify(body),
        }, { limpiarEn401: false });

        if (!res.token || !res.usuario) {
          throw new Error("El servidor no devolvió un token válido.");
        }

        guardarSesion(res.token, res.usuario);
        mostrarPantallaAuth(false);
        await cargarDatos();
      } catch (err) {
        errEl.textContent = err.message || "No se pudo completar la autenticación.";
        errEl.classList.remove("hidden");
      } finally {
        btnSubmit.disabled = false;
      }
    });
  }

  if (!document.getElementById("barraRutasUsuario")) {
    const barra = document.createElement("div");
    barra.id = "barraRutasUsuario";
    barra.className =
      "flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white px-4 py-3 rounded-xl mb-4 border border-slate-800";
    barra.innerHTML = `
      <div class="flex flex-wrap items-center gap-2">
        <span id="badgeUsuario" class="text-xs font-semibold bg-blue-600/20 text-blue-300 border border-blue-500/30 px-3 py-1.5 rounded-lg">
          Sin sesión
        </span>
        <label for="filtroRuta" class="text-xs text-slate-300 ml-1">Ruta:</label>
        <select id="filtroRuta" class="bg-slate-800 text-white border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-semibold focus:outline-none">
          <option value="TODAS">Todas las rutas</option>
        </select>
        <button type="button" id="btnGestionarRutas" class="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer">
          + Gestionar Rutas
        </button>
      </div>
      <button type="button" id="btnCerrarSesion" class="bg-slate-800 hover:bg-red-600 text-slate-200 hover:text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer">
        Cerrar sesión
      </button>
    `;

    const tabla = document.getElementById("tablaPrestamos")?.closest("table")?.parentElement;
    const buscador = document.getElementById("buscador")?.closest("div");
    const destino = buscador?.parentElement || tabla?.parentElement || document.body;
    destino.prepend(barra);

    document.getElementById("filtroRuta").addEventListener("change", async (e) => {
      rutaSeleccionada = e.target.value;
      await cargarPrestamos();
      renderizar();
    });

    document.getElementById("btnGestionarRutas").addEventListener("click", () => {
      renderizarModalRutas();
      abrirModal("modalRutas");
    });

    document.getElementById("btnCerrarSesion").addEventListener("click", cerrarSesion);
  }

  if (!document.getElementById("modalRutas")) {
    const modal = document.createElement("div");
    modal.id = "modalRutas";
    modal.className = "fixed inset-0 z-40 bg-slate-900/60 hidden items-center justify-center p-4";
    modal.innerHTML = `
      <div class="bg-white w-full max-w-lg rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
        <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h3 class="text-base font-bold text-slate-900">Mis Rutas de Cobro</h3>
          <button type="button" data-close="modalRutas" class="text-slate-400 hover:text-slate-700 text-xl font-bold cursor-pointer">&times;</button>
        </div>
        <div class="p-6 space-y-5">
          <form id="formNuevaRuta" class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input type="text" id="nombreNuevaRuta" required placeholder="Nombre (Ej. Ruta Norte)" class="border border-slate-300 rounded-lg px-3 py-2 text-xs" />
            <input type="text" id="zonaNuevaRuta" placeholder="Zona / Barrio" class="border border-slate-300 rounded-lg px-3 py-2 text-xs" />
            <button type="submit" class="bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-lg px-3 py-2 text-xs cursor-pointer">
              Crear Ruta
            </button>
          </form>
          <div id="listaRutasModal" class="space-y-2 max-h-64 overflow-y-auto"></div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    modal.querySelector("[data-close='modalRutas']").addEventListener("click", () => cerrarModal("modalRutas"));

    document.getElementById("formNuevaRuta").addEventListener("submit", async (e) => {
      e.preventDefault();
      const nombre = document.getElementById("nombreNuevaRuta").value.trim();
      const zona = document.getElementById("zonaNuevaRuta").value.trim();
      if (!nombre) return;

      try {
        await apiRequest("/api/rutas", {
          method: "POST",
          body: JSON.stringify({ nombre, zona: zona || null }),
        });
        document.getElementById("nombreNuevaRuta").value = "";
        document.getElementById("zonaNuevaRuta").value = "";
        await cargarRutas();
        renderizarModalRutas();
      } catch (err) {
        alert("Error creando ruta: " + err.message);
      }
    });

    document.getElementById("listaRutasModal").addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-del-ruta]");
      if (!btn) return;
      const rutaId = btn.getAttribute("data-del-ruta");
      if (!confirm("¿Eliminar esta ruta? Los préstamos asociados quedarán sin ruta asignada.")) return;
      try {
        await apiRequest(`/api/rutas/${rutaId}`, { method: "DELETE" });
        if (String(rutaSeleccionada) === String(rutaId)) {
          rutaSeleccionada = "TODAS";
        }
        await cargarRutas();
        await cargarPrestamos();
        renderizarModalRutas();
        renderizar();
      } catch (err) {
        alert("Error eliminando ruta: " + err.message);
      }
    });
  }

  const formPrestamo = document.getElementById("formNuevoPrestamo");
  if (formPrestamo && !document.getElementById("rutaPrestamoSelect")) {
    const divRuta = document.createElement("div");
    divRuta.innerHTML = `
      <label class="block text-xs font-semibold text-slate-700 mb-1">Ruta de cobro</label>
      <select id="rutaPrestamoSelect" class="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-sm bg-white"></select>
    `;
    formPrestamo.appendChild(divRuta);
  }
};

const mostrarPantallaAuth = (mostrar) => {
  const el = document.getElementById("authOverlay");
  if (!el) return;
  el.classList.toggle("hidden", !mostrar);
  el.classList.toggle("flex", mostrar);
};

const actualizarUIUsuario = () => {
  const badge = document.getElementById("badgeUsuario");
  if (!badge) return;
  if (usuarioActual) {
    badge.textContent = `${usuarioActual.nombre} (${usuarioActual.plan || "GRATIS"})`;
  } else {
    badge.textContent = "Sin sesión";
  }
};

const poblarSelectRutas = () => {
  const filtro = document.getElementById("filtroRuta");
  if (filtro) {
    filtro.innerHTML =
      `<option value="TODAS">Todas las rutas</option>` +
      rutas
        .map(
          (r) =>
            `<option value="${r.id}" ${String(r.id) === String(rutaSeleccionada) ? "selected" : ""}>${r.nombre}${r.zona ? ` (${r.zona})` : ""}</option>`
        )
        .join("");
  }

  const selectNuevo = document.getElementById("rutaPrestamoSelect");
  if (selectNuevo) {
    const defaultRuta = rutaSeleccionada !== "TODAS" ? rutaSeleccionada : rutas[0]?.id || "";
    selectNuevo.innerHTML =
      `<option value="">Sin ruta asignada</option>` +
      rutas
        .map(
          (r) =>
            `<option value="${r.id}" ${String(r.id) === String(defaultRuta) ? "selected" : ""}>${r.nombre}${r.zona ? ` (${r.zona})` : ""}</option>`
        )
        .join("");
  }
};

const renderizarModalRutas = () => {
  const cont = document.getElementById("listaRutasModal");
  if (!cont) return;
  if (!rutas.length) {
    cont.innerHTML = `<p class="text-xs text-slate-400 text-center py-4">Aún no tienes rutas creadas.</p>`;
    return;
  }
  cont.innerHTML = rutas
    .map(
      (r) => `
      <div class="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50">
        <div>
          <div class="text-xs font-bold text-slate-900">${r.nombre}</div>
          <div class="text-[11px] text-slate-500">${r.zona || "Sin zona definida"}</div>
        </div>
        <button type="button" data-del-ruta="${r.id}" class="text-xs text-red-600 hover:text-red-800 font-semibold cursor-pointer">
          Eliminar
        </button>
      </div>
    `
    )
    .join("");
};

// ==========================================
// 4. CARGA Y GUARDADO DE DATOS
// ==========================================
const guardarLocal = () => {
  localStorage.setItem(LOCAL_PRESTAMOS_KEY, JSON.stringify(prestamos));
};

const cargarRutas = async () => {
  if (!usaNube || !authToken) return;
  const data = await apiRequest("/api/rutas");
  rutas = Array.isArray(data.rutas) ? data.rutas : [];
  poblarSelectRutas();
};

const cargarPrestamos = async () => {
  if (!usaNube || !authToken) {
    prestamos = [];
    return;
  }
  const query = rutaSeleccionada && rutaSeleccionada !== "TODAS" ? `?ruta_id=${encodeURIComponent(rutaSeleccionada)}` : "";
  const data = await apiRequest(`/api/prestamos${query}`);
  prestamos = Array.isArray(data.prestamos) ? data.prestamos : [];
  guardarLocal();
};

const cargarDatos = async () => {
  actualizarUIUsuario();

  if (!usaNube) {
    setEstadoConexion("Modo local activo", "local");
    prestamos = JSON.parse(localStorage.getItem(LOCAL_PRESTAMOS_KEY) || "[]");
    renderizar();
    return;
  }

  if (!authToken) {
    prestamos = [];
    setEstadoConexion("Inicia sesión para sincronizar con Cloudflare D1", "local");
    mostrarPantallaAuth(true);
    renderizar();
    return;
  }

  setEstadoConexion("Conectando con Cloudflare D1...", "local");

  try {
    const meData = await apiRequest("/api/auth/me");
    guardarSesion(authToken, meData.usuario);
    mostrarPantallaAuth(false);
    await cargarRutas();
    await cargarPrestamos();
    setEstadoConexion("Conectado a Cloudflare D1 (Multiusuario)", "online");
  } catch (err) {
    console.error(err);
    setEstadoConexion("Sesión expirada o error de conexión: " + err.message, "error");
  }

  renderizar();
};

// ==========================================
// 5. GESTIÓN DE TASAS DE INTERÉS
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
  const monto = parseFloat(document.getElementById("montoPrestamo")?.value) || 0;
  const tasa = parseFloat(document.getElementById("tasaInteres")?.value) || 0;
  const el = document.getElementById("vistaPreviaInteres");
  if (el) el.textContent = formatoCOP(monto * (tasa / 100));
};

// ==========================================
// 6. PAGOS / ABONOS
// ==========================================
const autocompletarMontoPago = () => {
  const id = document.getElementById("pagoPrestamoId")?.value;
  const p = prestamos.find((item) => String(item.id) === String(id));
  if (!p) return;

  const tipo = document.getElementById("tipoPago")?.value;
  const saldo = Number(p.saldo_capital || 0);
  const tasa = Number(p.tasa_mensual || 0);
  const interesActual = Math.round(saldo * (tasa / 100));

  const inputInteres = document.getElementById("montoPagoInteres");
  const inputCapital = document.getElementById("montoPagoCapital");
  const inputNuevaFecha = document.getElementById("nuevaFechaCobro");

  if (!inputInteres || !inputCapital || !inputNuevaFecha) return;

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
// 7. RENDERIZADO DE KPIs Y TABLA
// ==========================================
const obtenerNombreRuta = (rutaId) => {
  if (!rutaId) return "Sin ruta";
  const r = rutas.find((item) => String(item.id) === String(rutaId));
  return r ? r.nombre : `Ruta #${rutaId}`;
};

const renderizar = () => {
  const texto = (document.getElementById("buscador")?.value || "").toLowerCase().trim();
  const filtro = document.getElementById("filtroEstado")?.value || "TODOS";
  const hoy = hoyISO();

  let capitalCalle = 0;
  let interesMensualTotal = 0;
  let interesCobradoTotal = 0;
  let activosCount = 0;
  let vencidosCount = 0;

  prestamos.forEach((p) => {
    const saldo = Number(p.saldo_capital || 0);
    const tasa = Number(p.tasa_mensual || 0);
    const estadoUpper = String(p.estado || "").toUpperCase();

    (p.movimientos || []).forEach((m) => {
      interesCobradoTotal += Number(m.interes_pagado || 0);
    });

    if (estadoUpper !== "PAGADO") {
      activosCount++;
      capitalCalle += saldo;
      interesMensualTotal += saldo * (tasa / 100);
      if (p.fecha_proximo_cobro && p.fecha_proximo_cobro < hoy) {
        vencidosCount++;
      }
    }
  });

  const elCap = document.getElementById("kpiCapitalCalle");
  const elIntMes = document.getElementById("kpiInteresMensual");
  const elIntCob = document.getElementById("kpiInteresCobrado");
  const elCont = document.getElementById("kpiConteo");
  if (elCap) elCap.textContent = formatoCOP(capitalCalle);
  if (elIntMes) elIntMes.textContent = formatoCOP(interesMensualTotal);
  if (elIntCob) elIntCob.textContent = formatoCOP(interesCobradoTotal);
  if (elCont) elCont.textContent = `${activosCount} / ${vencidosCount}`;

  const filtrados = prestamos.filter((p) => {
    const estadoUpper = String(p.estado || "").toUpperCase();
    const coincideTexto =
      !texto ||
      (p.nombre_cliente && p.nombre_cliente.toLowerCase().includes(texto)) ||
      (p.documento && String(p.documento).toLowerCase().includes(texto)) ||
      (p.telefono && String(p.telefono).toLowerCase().includes(texto)) ||
      (p.direccion && String(p.direccion).toLowerCase().includes(texto));

    const esVencido = estadoUpper !== "PAGADO" && p.fecha_proximo_cobro && p.fecha_proximo_cobro < hoy;

    if (filtro === "ACTIVO") return coincideTexto && estadoUpper !== "PAGADO";
    if (filtro === "VENCIDO") return coincideTexto && esVencido;
    if (filtro === "PAGADO") return coincideTexto && estadoUpper === "PAGADO";
    return coincideTexto;
  });

  const tbody = document.getElementById("tablaPrestamos");
  const sinRegistros = document.getElementById("sinRegistros");
  if (!tbody) return;

  if (filtrados.length === 0) {
    tbody.innerHTML = "";
    if (sinRegistros) sinRegistros.classList.remove("hidden");
    return;
  }

  if (sinRegistros) sinRegistros.classList.add("hidden");
  tbody.innerHTML = filtrados
    .map((p) => {
      const inicial = Number(p.monto_inicial || 0);
      const saldo = Number(p.saldo_capital || 0);
      const tasa = Number(p.tasa_mensual || 0);
      const interesMes = saldo * (tasa / 100);
      const estadoUpper = String(p.estado || "").toUpperCase();
      const esVencido = estadoUpper !== "PAGADO" && p.fecha_proximo_cobro && p.fecha_proximo_cobro < hoy;
      const nombreRuta = obtenerNombreRuta(p.ruta_id);

      let badge = `<span class="px-2.5 py-1 text-xs font-semibold rounded-full bg-emerald-100 text-emerald-700">Al día</span>`;
      if (estadoUpper === "PAGADO") {
        badge = `<span class="px-2.5 py-1 text-xs font-semibold rounded-full bg-slate-200 text-slate-700">Pagado</span>`;
      } else if (esVencido) {
        badge = `<span class="px-2.5 py-1 text-xs font-semibold rounded-full bg-red-100 text-red-700">Vencido</span>`;
      }

      return `
        <tr class="hover:bg-slate-50 transition">
          <td class="py-3.5 px-4">
            <div class="font-semibold text-slate-900">${p.nombre_cliente}</div>
            <div class="text-xs text-slate-500">CC: ${p.documento || "N/A"} • Tel: ${p.telefono}</div>
            <div class="text-[11px] font-medium text-indigo-600 mt-0.5">Ruta: ${nombreRuta}</div>
            ${p.direccion ? `<div class="text-xs text-slate-400">${p.direccion}</div>` : ""}
          </td>
          <td class="py-3.5 px-4 text-slate-600">${formatoCOP(inicial)}</td>
          <td class="py-3.5 px-4 font-bold text-slate-900">${formatoCOP(saldo)}</td>
          <td class="py-3.5 px-4 font-semibold text-blue-600">${formatoCOP(interesMes)} <span class="text-xs text-slate-400">(${tasa}%)</span></td>
          <td class="py-3.5 px-4 text-slate-700">${estadoUpper === "PAGADO" ? "—" : p.fecha_proximo_cobro || "—"}</td>
          <td class="py-3.5 px-4">${badge}</td>
          <td class="py-3.5 px-4 text-right space-x-1 whitespace-nowrap">
            ${
              estadoUpper !== "PAGADO"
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
// 8. EVENTOS DE LA INTERFAZ
// ==========================================
document.addEventListener("DOMContentLoaded", () => {
  montarControlesAuthYRutas();
  poblarSelectTasas("tasaInteres", tasasInteres.includes(20) ? 20 : tasasInteres[0]);

  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => cerrarModal(btn.getAttribute("data-close")));
  });

  document.getElementById("btnRefrescar")?.addEventListener("click", cargarDatos);

  document.getElementById("btnNuevoPrestamo")?.addEventListener("click", () => {
    if (usaNube && !authToken) {
      mostrarPantallaAuth(true);
      return;
    }
    document.getElementById("formNuevoPrestamo").reset();
    const hoy = hoyISO();
    document.getElementById("fechaPrestamo").value = hoy;
    document.getElementById("fechaProximoCobro").value = sumarUnMes(hoy);
    poblarSelectRutas();
    poblarSelectTasas("tasaInteres", tasasInteres.includes(20) ? 20 : tasasInteres[0]);
    document.getElementById("vistaPreviaInteres").textContent = "$0";
    abrirModal("modalNuevoPrestamo");
  });

  document.getElementById("fechaPrestamo")?.addEventListener("change", (e) => {
    document.getElementById("fechaProximoCobro").value = sumarUnMes(e.target.value);
  });

  document.getElementById("montoPrestamo")?.addEventListener("input", actualizarVistaPrevia);
  document.getElementById("tasaInteres")?.addEventListener("change", actualizarVistaPrevia);

  document.getElementById("formNuevoPrestamo")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const monto = parseFloat(document.getElementById("montoPrestamo").value);
    const tasa = parseFloat(document.getElementById("tasaInteres").value);
    const fechaPrestamo = document.getElementById("fechaPrestamo").value;
    const fechaProximoCobro = document.getElementById("fechaProximoCobro").value;
    const obs = document.getElementById("observaciones").value.trim();
    const rutaSelect = document.getElementById("rutaPrestamoSelect");
    const rutaId = rutaSelect && rutaSelect.value ? Number(rutaSelect.value) : null;

    const payload = {
      ruta_id: rutaId,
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

    if (usaNube && authToken) {
      try {
        const resPrestamo = await apiRequest("/api/prestamos", {
          method: "POST",
          body: JSON.stringify(payload),
        });

        const creado = resPrestamo.prestamo;
        if (creado && creado.id) {
          await apiRequest("/api/movimientos", {
            method: "POST",
            body: JSON.stringify({
              prestamo_id: creado.id,
              fecha_pago: fechaPrestamo,
              tipo: "DESEMBOLSO",
              interes_pagado: 0,
              capital_pagado: 0,
              saldo_resultante: monto,
              fecha_proximo_cobro: fechaProximoCobro,
              estado: "ACTIVO",
              nota: `Entrega inicial del préstamo (${tasa}% mensual)`,
            }),
          });
        }

        await cargarPrestamos();
        renderizar();
      } catch (err) {
        alert("Error al guardar préstamo en Cloudflare D1: " + err.message);
        return;
      }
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

  document.getElementById("btnAbrirTasas")?.addEventListener("click", () => {
    document.getElementById("nuevaTasaInput").value = "";
    renderizarListaTasasUI();
    abrirModal("modalTasas");
  });

  document.getElementById("formAgregarTasa")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = parseFloat(document.getElementById("nuevaTasaInput").value);
    if (isNaN(val) || val < 0) return;
    tasasInteres.push(val);
    document.getElementById("nuevaTasaInput").value = "";
    guardarTasas();
  });

  document.getElementById("listaTasasUI")?.addEventListener("click", (e) => {
    const tasaAttr = e.target.getAttribute("data-del-tasa");
    if (!tasaAttr || tasasInteres.length <= 1) return;
    tasasInteres = tasasInteres.filter((t) => Number(t) !== Number(tasaAttr));
    guardarTasas();
  });

  document.getElementById("formCambiarTasa")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("cambioTasaPrestamoId").value;
    const nuevaTasa = parseFloat(document.getElementById("selectNuevaTasaPrestamo").value);
    const p = prestamos.find((item) => String(item.id) === String(id));
    if (!p || isNaN(nuevaTasa)) return;

    const tasaAnterior = Number(p.tasa_mensual || 0);
    const saldo = Number(p.saldo_capital || 0);

    if (usaNube && authToken) {
      try {
        await apiRequest(`/api/prestamos/${p.id}/tasa`, {
          method: "PATCH",
          body: JSON.stringify({ tasa_mensual: nuevaTasa }),
        });

        await apiRequest("/api/movimientos", {
          method: "POST",
          body: JSON.stringify({
            prestamo_id: p.id,
            fecha_pago: hoyISO(),
            tipo: "AJUSTE_TASA",
            interes_pagado: 0,
            capital_pagado: 0,
            saldo_resultante: saldo,
            fecha_proximo_cobro: p.fecha_proximo_cobro,
            estado: p.estado,
            nota: `Tasa modificada de ${tasaAnterior}% a ${nuevaTasa}% mensual`,
          }),
        });

        await cargarPrestamos();
        renderizar();
      } catch (err) {
        alert("Error actualizando tasa: " + err.message);
        return;
      }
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

  document.getElementById("tipoPago")?.addEventListener("change", autocompletarMontoPago);

  document.getElementById("formPago")?.addEventListener("submit", async (e) => {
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

    if (usaNube && authToken) {
      try {
        await apiRequest("/api/movimientos", {
          method: "POST",
          body: JSON.stringify({
            prestamo_id: p.id,
            fecha_pago: fechaPago,
            tipo,
            interes_pagado: pagoInteres,
            capital_pagado: pagoCapital,
            saldo_resultante: nuevoSaldo,
            fecha_proximo_cobro: proximaFechaFinal,
            estado: nuevoEstado,
            nota,
          }),
        });

        await cargarPrestamos();
        renderizar();
      } catch (err) {
        alert("Error aplicando el pago: " + err.message);
        return;
      }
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

  document.getElementById("tablaPrestamos")?.addEventListener("click", async (e) => {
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
      if (usaNube && authToken) {
        try {
          await apiRequest(`/api/prestamos/${p.id}`, { method: "DELETE" });
          await cargarPrestamos();
          renderizar();
        } catch (err) {
          alert("Error eliminando préstamo: " + err.message);
          return;
        }
      } else {
        prestamos = prestamos.filter((item) => String(item.id) !== String(id));
        guardarLocal();
        renderizar();
      }
    }
  });

  document.getElementById("buscador")?.addEventListener("input", renderizar);
  document.getElementById("filtroEstado")?.addEventListener("change", renderizar);

  cargarDatos();
});

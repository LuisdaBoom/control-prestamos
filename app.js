const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function toHex(buffer) {
  return [...new Uint8Array(buffer)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToBase64Url(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64) {
  const norm = b64.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm.length % 4 ? "=".repeat(4 - (norm.length % 4)) : "";
  const bin = atob(norm + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function base64UrlEncode(str) {
  return bytesToBase64Url(new TextEncoder().encode(str));
}

function base64UrlDecode(b64) {
  return new TextDecoder().decode(base64UrlToBytes(b64));
}

async function hashPassword(password, saltHex) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: fromHex(saltHex),
      iterations: 100000,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return toHex(bits);
}

async function signToken(payload, secret) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return `${data}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

async function verifyToken(token, secret) {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const data = `${header}.${body}`;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );

  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    base64UrlToBytes(sig),
    new TextEncoder().encode(data)
  );
  if (!valid) return null;

  const payload = JSON.parse(base64UrlDecode(body));
  if (payload.exp && Date.now() > payload.exp) return null;
  return payload;
}

function getSecret(env) {
  return env.JWT_SECRET || "clave-temporal-cambiala-en-secrets-d1-prestamos-2026";
}

function verificarSuscripcion(usuario) {
  if (String(usuario.estado_cuenta || "ACTIVO").toUpperCase() !== "ACTIVO") {
    return "Tu cuenta está suspendida. Contacta al administrador del sistema.";
  }
  if (usuario.fecha_vencimiento) {
    const hoy = new Date().toISOString().slice(0, 10);
    if (String(usuario.fecha_vencimiento) < hoy) {
      return `Tu suscripción venció el ${usuario.fecha_vencimiento}. Renueva tu plan para continuar.`;
    }
  }
  return null;
}

async function autenticar(request, env) {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return null;

  const payload = await verifyToken(token, getSecret(env));
  if (!payload || !payload.sub) return null;

  const usuario = await env.DB.prepare(
    `SELECT id, nombre, email, rol, dueno_id, plan, estado_cuenta,
            fecha_vencimiento, limite_prestamos, limite_rutas
     FROM usuarios WHERE id = ?`
  )
    .bind(Number(payload.sub))
    .first();

  if (!usuario) return null;

  const duenoId =
    usuario.rol === "COBRADOR" && usuario.dueno_id
      ? Number(usuario.dueno_id)
      : Number(usuario.id);

  const dueno =
    duenoId === Number(usuario.id)
      ? usuario
      : await env.DB.prepare(
          `SELECT id, nombre, email, rol, dueno_id, plan, estado_cuenta,
                  fecha_vencimiento, limite_prestamos, limite_rutas
           FROM usuarios WHERE id = ?`
        )
          .bind(duenoId)
          .first();

  return { usuario, dueno: dueno || usuario, duenoId };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (request.method === "POST" && path === "/api/auth/register") {
        const body = await request.json();
        const nombre = String(body.nombre || "").trim();
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "");

        if (!nombre || !email || password.length < 6) {
          return jsonResponse(
            { ok: false, error: "Completa nombre, correo y contraseña (mínimo 6 caracteres)." },
            400
          );
        }

        const existente = await env.DB.prepare(
          "SELECT id FROM usuarios WHERE email = ?"
        )
          .bind(email)
          .first();

        if (existente) {
          return jsonResponse(
            { ok: false, error: "Ya existe una cuenta registrada con ese correo." },
            409
          );
        }

        const saltBytes = crypto.getRandomValues(new Uint8Array(16));
        const saltHex = toHex(saltBytes);
        const passwordHash = await hashPassword(password, saltHex);

        const totalUsuariosRow = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM usuarios"
        ).first();
        const esPrimero = Number(totalUsuariosRow?.total || 0) === 0;
        const rol = "ADMIN";
        const plan = esPrimero ? "PRO" : "GRATIS";
        const limitePrestamos = esPrimero ? 9999 : 50;
        const limiteRutas = esPrimero ? 100 : 3;

        const insertRes = await env.DB.prepare(`
          INSERT INTO usuarios (
            nombre, email, password_hash, salt, rol,
            plan, estado_cuenta, limite_prestamos, limite_rutas
          ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVO', ?, ?)
        `)
          .bind(nombre, email, passwordHash, saltHex, rol, plan, limitePrestamos, limiteRutas)
          .run();

        const nuevoId = Number(insertRes.meta?.last_row_id);

        await env.DB.prepare(`
          INSERT INTO rutas (usuario_id, nombre, descripcion, zona, activa)
          VALUES (?, 'Ruta Principal', 'Ruta inicial creada automáticamente', 'General', 1)
        `)
          .bind(nuevoId)
          .run();

        const usuario = await env.DB.prepare(
          `SELECT id, nombre, email, rol, dueno_id, plan, estado_cuenta,
                  fecha_vencimiento, limite_prestamos, limite_rutas
           FROM usuarios WHERE id = ?`
        )
          .bind(nuevoId)
          .first();

        const token = await signToken(
          { sub: usuario.id, rol: usuario.rol, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 },
          getSecret(env)
        );

        return jsonResponse({ ok: true, token, usuario }, 201);
      }

      if (request.method === "POST" && path === "/api/auth/login") {
        const body = await request.json();
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "");

        if (!email || !password) {
          return jsonResponse(
            { ok: false, error: "Ingresa tu correo y contraseña." },
            400
          );
        }

        const usuario = await env.DB.prepare(
          "SELECT * FROM usuarios WHERE email = ?"
        )
          .bind(email)
          .first();

        if (!usuario) {
          return jsonResponse(
            { ok: false, error: "Correo o contraseña incorrectos." },
            401
          );
        }

        const computedHash = await hashPassword(password, usuario.salt);
        if (computedHash !== usuario.password_hash) {
          return jsonResponse(
            { ok: false, error: "Correo o contraseña incorrectos." },
            401
          );
        }

        const errorSub = verificarSuscripcion(usuario);
        if (errorSub) {
          return jsonResponse({ ok: false, error: errorSub }, 403);
        }

        const token = await signToken(
          { sub: usuario.id, rol: usuario.rol, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 },
          getSecret(env)
        );

        const usuarioLimpio = {
          id: usuario.id,
          nombre: usuario.nombre,
          email: usuario.email,
          rol: usuario.rol,
          dueno_id: usuario.dueno_id,
          plan: usuario.plan,
          estado_cuenta: usuario.estado_cuenta,
          fecha_vencimiento: usuario.fecha_vencimiento,
          limite_prestamos: usuario.limite_prestamos,
          limite_rutas: usuario.limite_rutas,
        };

        return jsonResponse({ ok: true, token, usuario: usuarioLimpio });
      }

      const auth = await autenticar(request, env);
      if (!auth) {
        return jsonResponse(
          { ok: false, error: "No autorizado. Inicia sesión para continuar." },
          401
        );
      }

      const errorSuscripcion = verificarSuscripcion(auth.dueno);
      if (errorSuscripcion && path !== "/api/auth/me") {
        return jsonResponse({ ok: false, error: errorSuscripcion }, 403);
      }

      if (request.method === "GET" && path === "/api/auth/me") {
        return jsonResponse({ ok: true, usuario: auth.usuario, dueno: auth.dueno });
      }

      if (request.method === "GET" && path === "/api/rutas") {
        const res = await env.DB.prepare(
          "SELECT * FROM rutas WHERE usuario_id = ? ORDER BY id ASC"
        )
          .bind(auth.duenoId)
          .all();

        return jsonResponse({ ok: true, rutas: res.results || [] });
      }

      if (request.method === "POST" && path === "/api/rutas") {
        const body = await request.json();
        const nombre = String(body.nombre || "").trim();
        const zona = body.zona ? String(body.zona).trim() : null;
        const descripcion = body.descripcion ? String(body.descripcion).trim() : null;

        if (!nombre) {
          return jsonResponse({ ok: false, error: "El nombre de la ruta es obligatorio." }, 400);
        }

        const countRow = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM rutas WHERE usuario_id = ?"
        )
          .bind(auth.duenoId)
          .first();

        const limiteRutas = Number(auth.dueno.limite_rutas || 3);
        if (Number(countRow?.total || 0) >= limiteRutas) {
          return jsonResponse(
            {
              ok: false,
              error: `Has alcanzado el límite de rutas de tu plan (${limiteRutas}).`,
            },
            403
          );
        }

        const ins = await env.DB.prepare(`
          INSERT INTO rutas (usuario_id, nombre, zona, descripcion, activa)
          VALUES (?, ?, ?, ?, 1)
        `)
          .bind(auth.duenoId, nombre, zona, descripcion)
          .run();

        const creada = await env.DB.prepare("SELECT * FROM rutas WHERE id = ?")
          .bind(Number(ins.meta?.last_row_id))
          .first();

        return jsonResponse({ ok: true, ruta: creada }, 201);
      }

      const rutaDelMatch = path.match(/^\/api\/rutas\/(\d+)$/);
      if (request.method === "DELETE" && rutaDelMatch) {
        const rutaId = Number(rutaDelMatch[1]);
        const ruta = await env.DB.prepare(
          "SELECT id FROM rutas WHERE id = ? AND usuario_id = ?"
        )
          .bind(rutaId, auth.duenoId)
          .first();

        if (!ruta) {
          return jsonResponse({ ok: false, error: "Ruta no encontrada." }, 404);
        }

        await env.DB.prepare(
          "UPDATE prestamos SET ruta_id = NULL WHERE ruta_id = ? AND usuario_id = ?"
        )
          .bind(rutaId, auth.duenoId)
          .run();

        await env.DB.prepare("DELETE FROM rutas WHERE id = ? AND usuario_id = ?")
          .bind(rutaId, auth.duenoId)
          .run();

        return jsonResponse({ ok: true, deleted_id: rutaId });
      }

      if (request.method === "GET" && path === "/api/prestamos") {
        const rutaFiltro = url.searchParams.get("ruta_id");

        let prestamosRes;
        if (rutaFiltro && rutaFiltro !== "TODAS") {
          prestamosRes = await env.DB.prepare(
            "SELECT * FROM prestamos WHERE usuario_id = ? AND ruta_id = ? ORDER BY id DESC"
          )
            .bind(auth.duenoId, Number(rutaFiltro))
            .all();
        } else {
          prestamosRes = await env.DB.prepare(
            "SELECT * FROM prestamos WHERE usuario_id = ? ORDER BY id DESC"
          )
            .bind(auth.duenoId)
            .all();
        }

        const listaPrestamos = prestamosRes.results || [];
        if (listaPrestamos.length === 0) {
          return jsonResponse({ ok: true, prestamos: [] });
        }

        const ids = listaPrestamos.map((p) => Number(p.id));
        const placeholders = ids.map(() => "?").join(",");
        const movimientosRes = await env.DB.prepare(
          `SELECT * FROM movimientos_prestamo WHERE prestamo_id IN (${placeholders}) ORDER BY id ASC`
        )
          .bind(...ids)
          .all();

        const movPorPrestamo = {};
        for (const mov of movimientosRes.results || []) {
          if (!movPorPrestamo[mov.prestamo_id]) {
            movPorPrestamo[mov.prestamo_id] = [];
          }
          movPorPrestamo[mov.prestamo_id].push(mov);
        }

        const data = listaPrestamos.map((p) => ({
          ...p,
          movimientos: movPorPrestamo[p.id] || [],
        }));

        return jsonResponse({ ok: true, prestamos: data });
      }

      if (request.method === "POST" && path === "/api/prestamos") {
        const body = await request.json();
        const montoInicial = Number(body.monto_inicial ?? body.saldo_capital ?? 0);
        const saldoCapital = Number(body.saldo_capital ?? montoInicial);
        const tasaMensual = Number(body.tasa_mensual ?? 0);
        const rutaId = body.ruta_id ? Number(body.ruta_id) : null;

        if (!body.nombre_cliente || !body.fecha_prestamo) {
          return jsonResponse(
            { ok: false, error: "Faltan nombre_cliente o fecha_prestamo" },
            400
          );
        }

        const countRow = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM prestamos WHERE usuario_id = ?"
        )
          .bind(auth.duenoId)
          .first();

        const limitePrestamos = Number(auth.dueno.limite_prestamos || 50);
        if (Number(countRow?.total || 0) >= limitePrestamos) {
          return jsonResponse(
            {
              ok: false,
              error: `Has alcanzado el límite de préstamos de tu plan (${limitePrestamos}).`,
            },
            403
          );
        }

        if (rutaId) {
          const rutaValida = await env.DB.prepare(
            "SELECT id FROM rutas WHERE id = ? AND usuario_id = ?"
          )
            .bind(rutaId, auth.duenoId)
            .first();
          if (!rutaValida) {
            return jsonResponse({ ok: false, error: "La ruta seleccionada no es válida." }, 400);
          }
        }

        const result = await env.DB.prepare(`
          INSERT INTO prestamos (
            usuario_id, ruta_id, nombre_cliente, documento, telefono, direccion,
            fecha_prestamo, fecha_proximo_cobro,
            monto_inicial, saldo_capital, tasa_mensual,
            observaciones, estado
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
          .bind(
            auth.duenoId,
            rutaId,
            String(body.nombre_cliente).trim(),
            body.documento ? String(body.documento).trim() : null,
            body.telefono ? String(body.telefono).trim() : null,
            body.direccion ? String(body.direccion).trim() : null,
            String(body.fecha_prestamo),
            body.fecha_proximo_cobro ? String(body.fecha_proximo_cobro) : null,
            montoInicial,
            saldoCapital,
            tasaMensual,
            body.observaciones ? String(body.observaciones).trim() : null,
            body.estado ? String(body.estado) : "ACTIVO"
          )
          .run();

        const nuevoId = Number(result.meta?.last_row_id);
        const creado = await env.DB.prepare(
          "SELECT * FROM prestamos WHERE id = ? AND usuario_id = ?"
        )
          .bind(nuevoId, auth.duenoId)
          .first();

        return jsonResponse({ ok: true, prestamo: { ...creado, movimientos: [] } }, 201);
      }

      if (request.method === "POST" && path === "/api/movimientos") {
        const body = await request.json();
        const prestamoId = Number(body.prestamo_id);
        const interesPagado = Number(body.interes_pagado ?? 0);
        const capitalPagado = Number(body.capital_pagado ?? 0);
        const fechaPago = body.fecha_pago || new Date().toISOString().slice(0, 10);
        const tipo = body.tipo || "ABONO";
        const nota = body.nota ? String(body.nota).trim() : null;

        if (!prestamoId) {
          return jsonResponse({ ok: false, error: "prestamo_id es requerido" }, 400);
        }

        const prestamo = await env.DB.prepare(
          "SELECT * FROM prestamos WHERE id = ? AND usuario_id = ?"
        )
          .bind(prestamoId, auth.duenoId)
          .first();

        if (!prestamo) {
          return jsonResponse({ ok: false, error: "Préstamo no encontrado" }, 404);
        }

        const nuevoSaldo = Math.max(0, Number(prestamo.saldo_capital) - capitalPagado);
        const nuevoEstado =
          body.estado || (nuevoSaldo <= 0 ? "PAGADO" : prestamo.estado || "ACTIVO");
        const nuevaFechaCobro =
          body.fecha_proximo_cobro !== undefined
            ? body.fecha_proximo_cobro
            : prestamo.fecha_proximo_cobro;

        await env.DB.prepare(`
          INSERT INTO movimientos_prestamo (
            prestamo_id, fecha_pago, tipo,
            interes_pagado, capital_pagado, saldo_resultante, nota
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
          .bind(
            prestamoId,
            String(fechaPago),
            String(tipo),
            interesPagado,
            capitalPagado,
            nuevoSaldo,
            nota
          )
          .run();

        await env.DB.prepare(`
          UPDATE prestamos
          SET saldo_capital = ?, estado = ?, fecha_proximo_cobro = ?
          WHERE id = ? AND usuario_id = ?
        `)
          .bind(nuevoSaldo, nuevoEstado, nuevaFechaCobro, prestamoId, auth.duenoId)
          .run();

        const actualizado = await env.DB.prepare(
          "SELECT * FROM prestamos WHERE id = ? AND usuario_id = ?"
        )
          .bind(prestamoId, auth.duenoId)
          .first();

        return jsonResponse({ ok: true, prestamo: actualizado }, 201);
      }

      const tasaMatch = path.match(/^\/api\/prestamos\/(\d+)\/tasa$/);
      if (request.method === "PATCH" && tasaMatch) {
        const id = Number(tasaMatch[1]);
        const body = await request.json();
        const tasaMensual = Number(body.tasa_mensual);

        if (Number.isNaN(tasaMensual)) {
          return jsonResponse({ ok: false, error: "tasa_mensual inválida" }, 400);
        }

        await env.DB.prepare(
          "UPDATE prestamos SET tasa_mensual = ? WHERE id = ? AND usuario_id = ?"
        )
          .bind(tasaMensual, id, auth.duenoId)
          .run();

        const actualizado = await env.DB.prepare(
          "SELECT * FROM prestamos WHERE id = ? AND usuario_id = ?"
        )
          .bind(id, auth.duenoId)
          .first();

        return jsonResponse({ ok: true, prestamo: actualizado });
      }

      const delMatch = path.match(/^\/api\/prestamos\/(\d+)$/);
      if (request.method === "DELETE" && delMatch) {
        const id = Number(delMatch[1]);
        await env.DB.prepare("DELETE FROM movimientos_prestamo WHERE prestamo_id = ?")
          .bind(id)
          .run();
        await env.DB.prepare("DELETE FROM prestamos WHERE id = ? AND usuario_id = ?")
          .bind(id, auth.duenoId)
          .run();
        return jsonResponse({ ok: true, deleted_id: id });
      }

      return jsonResponse({ ok: false, error: "Ruta no encontrada" }, 404);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: err.message || "Error interno del servidor" },
        500
      );
    }
  },
};

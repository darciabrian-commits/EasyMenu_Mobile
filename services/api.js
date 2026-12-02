import { normalizarCodigoPedido } from './pedidoUtils';
import {
  fechaValida,
  normalizarResumenVentas,
  preservarNumerosResumen
} from './resumenVentasUtils';
import * as Crypto from 'expo-crypto';

const DEFAULT_BASE_URL = 'https://easymenu-api-1nce.onrender.com/api';

export const resolverBaseUrlApi = (
  configuredUrl,
  isProduction = false
) => {
  const value = typeof configuredUrl === 'string' && configuredUrl.trim()
    ? configuredUrl.trim()
    : DEFAULT_BASE_URL;
  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error('EXPO_PUBLIC_API_BASE_URL debe ser una URL válida.');
  }

  const apiPath = url.pathname.replace(/\/+$/, '');
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    apiPath !== '/api'
  ) {
    throw new Error(
      'EXPO_PUBLIC_API_BASE_URL debe apuntar al prefijo /api sin credenciales ni parámetros.'
    );
  }

  if (isProduction && url.protocol !== 'https:') {
    throw new Error('La API debe usar HTTPS en producción.');
  }

  return `${url.origin}/api`;
};

const BASE_URL = resolverBaseUrlApi(
  process.env.EXPO_PUBLIC_API_BASE_URL,
  process.env.NODE_ENV === 'production'
);
const REQUEST_TIMEOUT_MS = 15000;

export const construirUrlApi = (path, baseUrl = BASE_URL) => {
  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    path.includes('#') ||
    /[\u0000-\u001f]/.test(path) ||
    /%(?:2f|5c)/i.test(path)
  ) {
    throw new ApiError(
      'La ruta de la solicitud no es válida.',
      null,
      'INVALID_API_PATH'
    );
  }

  try {
    const base = new URL(baseUrl);
    const url = new URL(`${baseUrl}${path}`);
    if (
      url.origin !== base.origin ||
      !url.pathname.startsWith(`${base.pathname}/`)
    ) {
      throw new Error('Ruta fuera del prefijo de API');
    }
    return url.toString();
  } catch (cause) {
    const error = new ApiError(
      'La ruta de la solicitud no es válida.',
      null,
      'INVALID_API_PATH'
    );
    error.cause = cause;
    throw error;
  }
};

const MENSAJES_HTTP = {
  400: 'La solicitud contiene datos no válidos. Revisa la información e inténtalo nuevamente.',
  401: 'La sesión no es válida o las credenciales fueron rechazadas.',
  403: 'No tienes permiso para realizar esta operación.',
  404: 'No se encontró el recurso solicitado.',
  409: 'La operación no se pudo completar porque el pedido cambió. Actualiza la información e inténtalo nuevamente.',
  429: 'Se realizaron demasiadas consultas. Espera el tiempo indicado antes de volver a intentarlo.',
  500: 'El servidor encontró un error. Verifica el resultado antes de repetir la operación.'
};

export const ROLES = [
  'ADMINISTRADOR',
  'CAJERO',
  'COCINA'
];

export const METODOS_PAGO = [
  'EFECTIVO',
  'TARJETA',
  'TRANSFERENCIA'
];

let authToken = null;
let authRole = null;
let authFailureHandler = null;

export class ApiError extends Error {
  constructor(message, status = null, code = null, retryAfterMs = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

const leerRetryAfter = (headers) => {
  const valor = headers?.get?.('Retry-After');
  if (typeof valor !== 'string' || !valor.trim()) {
    return null;
  }

  const segundos = Number(valor);
  if (Number.isFinite(segundos) && segundos >= 0) {
    const milisegundos = Math.ceil(segundos * 1000);
    return Number.isSafeInteger(milisegundos) &&
      milisegundos <= Number.MAX_SAFE_INTEGER - Date.now()
      ? milisegundos
      : null;
  }

  const fecha = Date.parse(valor);
  const milisegundos = Number.isFinite(fecha)
    ? Math.max(0, fecha - Date.now())
    : null;
  return Number.isSafeInteger(milisegundos) ? milisegundos : null;
};

const copiarPayloadPedido = (data) => {
  try {
    return JSON.stringify(data);
  } catch (cause) {
    const error = new ApiError(
      'El pedido no se puede serializar para enviarlo.',
      null,
      'INVALID_ORDER_PAYLOAD'
    );
    error.cause = cause;
    throw error;
  }
};

export const puedeCobrar = (rol) =>
  rol === 'ADMINISTRADOR' || rol === 'CAJERO';

export const puedeConsultarResumenVentas = (rol) =>
  rol === 'ADMINISTRADOR';

export const validarMontoRecibido = (
  montoRecibido,
  total
) => {
  const monto = Number(
    String(montoRecibido).trim().replace(',', '.')
  );
  const totalPedido = Number(total);

  if (!Number.isFinite(monto) || monto <= 0) {
    throw new Error('Ingresa un monto recibido válido.');
  }

  if (
    total === null ||
    total === undefined ||
    String(total).trim() === '' ||
    !Number.isFinite(totalPedido) ||
    totalPedido <= 0
  ) {
    throw new Error('El total del pedido no es válido.');
  }

  if (
    Math.round(monto * 100) <
    Math.round(totalPedido * 100)
  ) {
    throw new Error(
      'El monto recibido debe ser igual o mayor al total.'
    );
  }

  return monto;
};

const request = async (
  path,
  options = {},
  requiresAuth = false,
  parseResponse = null
) => {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  if (requiresAuth && !authToken) {
    const error = new ApiError(
      'La sesión ya no es válida. Inicia sesión nuevamente.',
      401,
      'AUTH_REQUIRED'
    );
    authFailureHandler?.(error);
    throw error;
  }

  if (requiresAuth) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS
  );

  try {
    const response = await fetch(
      construirUrlApi(path),
      {
        ...options,
        headers,
        signal: controller.signal
      }
    );

    if (!response.ok) {
      const error = new ApiError(
        MENSAJES_HTTP[response.status] || `Error ${response.status}`,
        response.status,
        `HTTP_${response.status}`,
        response.status === 429
          ? leerRetryAfter(response.headers)
          : null
      );

      if (requiresAuth && response.status === 401) {
        authToken = null;
        authRole = null;
        authFailureHandler?.(error);
      }

      throw error;
    }

    if (response.status === 204 && !parseResponse) {
      return null;
    }

    try {
      return parseResponse
        ? await parseResponse(response)
        : await response.json();
    } catch (cause) {
      if (cause instanceof ApiError) {
        throw cause;
      }
      const error = new ApiError(
        'La API respondió exitosamente, pero el contenido no se pudo interpretar.',
        response.status,
        'INVALID_SUCCESS_RESPONSE'
      );
      error.cause = cause;
      throw error;
    }
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }

    if (error?.name === 'AbortError') {
      throw new ApiError(
        'La solicitud tardó demasiado. Revisa tu conexión e inténtalo nuevamente.',
        null,
        'REQUEST_TIMEOUT'
      );
    }

    const connectionError = new ApiError(
      'No se pudo confirmar el resultado de la solicitud. Revisa el estado antes de volver a intentarlo.',
      null,
      'CONNECTION_ERROR'
    );
    connectionError.cause = error;
    throw connectionError;
  } finally {
    clearTimeout(timeoutId);
  }
};

export const apiService = {
  // =========================
  // AUTENTICACIÓN DEL PERSONAL
  // =========================

  login: async (email, password) => {
    authToken = null;

    const data = await request(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({
          correo: email,
          clave: password
        })
      }
    );

    if (
      !data ||
      typeof data !== 'object' ||
      typeof data.token !== 'string' ||
      !data.token.trim() ||
      !ROLES.includes(data.rol)
    ) {
      throw new ApiError(
        'La respuesta de autenticación está incompleta o no es válida.',
        null,
        'INVALID_LOGIN_RESPONSE'
      );
    }

    authToken = data.token.trim();
    authRole = data.rol;

    return data;
  },

  setAuthFailureHandler: (handler) => {
    authFailureHandler = handler;
  },

  logout: () => {
    authToken = null;
    authRole = null;
  },

  // =========================
  // PRODUCTOS
  // =========================

  // Público: cliente puede consultar el menú
  getProductos: () =>
    request('/productos'),

  cambiarDisponibilidadProducto: (id, disponible) => {
    if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0) {
      throw new Error('El identificador del producto no es válido.');
    }
    if (typeof disponible !== 'boolean') {
      throw new Error('La disponibilidad del producto no es válida.');
    }

    return request(
      `/productos/${Number(id)}/disponibilidad?disponible=${disponible}`,
      { method: 'PATCH' },
      true
    );
  },

  // Solo administrador
  createProducto: (data) =>
    request(
      '/productos',
      {
        method: 'POST',
        body: JSON.stringify(data)
      },
      true
    ),

  // Solo administrador
  updateProducto: (id, data) =>
    request(
      `/productos/${id}`,
      {
        method: 'PUT',
        body: JSON.stringify(data)
      },
      true
    ),

  // Solo administrador
  deleteProducto: (id) =>
    request(
      `/productos/${id}`,
      {
        method: 'DELETE'
      },
      true
    ),

  // =========================
  // PEDIDOS DEL CLIENTE
  // =========================

  // Crear pedido SIN login
  generarIdempotencyKey: () => {
    const key = Crypto.randomUUID();
    if (
      typeof key !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)
    ) {
      throw new ApiError(
        'No fue posible generar una clave segura para el pedido.',
        null,
        'SECURE_UUID_UNAVAILABLE'
      );
    }
    return key;
  },

  createPedido: (data, idempotencyKey) => {
    if (
      typeof idempotencyKey !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)
    ) {
      throw new ApiError(
        'El pedido requiere una clave de idempotencia UUID v4 válida.',
        null,
        'INVALID_IDEMPOTENCY_KEY'
      );
    }

    return request(
      '/pedidos',
      {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKey
        },
        body: copiarPayloadPedido(data)
      }
    );
  },

  // Consultar pedido por código corto SIN login
  getPedidoPorCodigo: (codigoCorto) => {
    const codigo = normalizarCodigoPedido(codigoCorto);
    if (!codigo) {
      throw new ApiError(
        'El código debe tener 6 o 10 caracteres alfanuméricos.',
        400,
        'INVALID_ORDER_CODE'
      );
    }

    return request(
      `/pedidos/codigo/${encodeURIComponent(codigo)}`
    );
  },

  // Cancelar pedido por código corto SIN login
  cancelarPedidoPorCodigo: (codigoCorto) => {
    const codigo = normalizarCodigoPedido(codigoCorto);
    if (!codigo) {
      throw new ApiError(
        'El código debe tener 6 o 10 caracteres alfanuméricos.',
        400,
        'INVALID_ORDER_CODE'
      );
    }

    return request(
      `/pedidos/codigo/${encodeURIComponent(codigo)}/cancelar`,
      {
        method: 'PATCH'
      }
    );
  },

  // =========================
  // PEDIDOS DEL PERSONAL
  // =========================

  getPedidos: () =>
    request(
      '/pedidos',
      {},
      true
    ),

  getPagoPorPedido: (pedidoId) => {
    if (!Number.isSafeInteger(Number(pedidoId)) || Number(pedidoId) <= 0) {
      throw new Error('El identificador del pedido no es válido.');
    }

    return request(
      `/pagos/pedido/${Number(pedidoId)}`,
      {},
      true
    );
  },

  getResumenVentas: (fecha) => {
    if (!fechaValida(fecha)) {
      throw new ApiError(
        'La fecha debe ser válida y tener el formato YYYY-MM-DD.',
        400,
        'INVALID_DATE'
      );
    }

    if (!authToken) {
      return request(
        `/pagos/resumen?fecha=${encodeURIComponent(fecha)}`,
        { method: 'GET' },
        true
      );
    }

    if (!puedeConsultarResumenVentas(authRole)) {
      throw new ApiError(
        'No tienes permiso para consultar el resumen de ventas.',
        403,
        'FORBIDDEN'
      );
    }

    return request(
      `/pagos/resumen?fecha=${encodeURIComponent(fecha)}`,
      { method: 'GET' },
      true,
      async (response) => {
        const texto = await response.text();
        let payload;
        try {
          payload = JSON.parse(preservarNumerosResumen(texto));
        } catch (cause) {
          const error = new ApiError(
            'La API respondió con un resumen de ventas que no se pudo interpretar.',
            response.status,
            'INVALID_SUCCESS_RESPONSE'
          );
          error.cause = cause;
          throw error;
        }

        const resumen = normalizarResumenVentas(payload);
        if (!resumen) {
          throw new ApiError(
            'La respuesta del resumen de ventas está incompleta o no es válida.',
            response.status,
            'INVALID_SALES_SUMMARY'
          );
        }
        return resumen;
      }
    );
  },

  cobrarPedido: (
    pedidoId,
    metodoPago,
    montoRecibido
  ) => {
    if (
      !Number.isInteger(pedidoId) ||
      pedidoId <= 0
    ) {
      throw new Error('El identificador del pedido no es válido.');
    }

    if (!METODOS_PAGO.includes(metodoPago)) {
      throw new Error('El método de pago no es válido.');
    }

    if (
      !Number.isFinite(montoRecibido) ||
      montoRecibido <= 0
    ) {
      throw new Error('El monto recibido no es válido.');
    }

    return request(
      '/pagos/cobrar',
      {
        method: 'POST',
        body: JSON.stringify({
          pedidoId,
          metodoPago,
          montoRecibido
        })
      },
      true
    );
  },

  cambiarEstadoPedido: (id, estado) =>
    request(
      `/pedidos/${id}/estado?estado=${estado}`,
      {
        method: 'PATCH'
      },
      true
    ),

  cancelarPedido: (id) =>
    request(
      `/pedidos/${id}/cancelar`,
      {
        method: 'PATCH'
      },
      true
    )
};

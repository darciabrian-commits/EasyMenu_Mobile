import { normalizarCodigoPedido } from './pedidoUtils';

const BASE_URL = 'https://easymenu-api-1nce.onrender.com/api';
const REQUEST_TIMEOUT_MS = 15000;

const MENSAJES_HTTP = {
  400: 'La solicitud contiene datos no válidos. Revisa la información e inténtalo nuevamente.',
  401: 'La sesión no es válida o las credenciales fueron rechazadas.',
  403: 'No tienes permiso para realizar esta operación.',
  404: 'No se encontró el pedido solicitado. Verifica el código.',
  409: 'La operación no se pudo completar porque el pedido cambió. Actualiza la información e inténtalo nuevamente.',
  429: 'Se realizaron demasiadas consultas. Espera un momento antes de volver a intentarlo.'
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
let authFailureHandler = null;

export class ApiError extends Error {
  constructor(message, status = null, code = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export const puedeCobrar = (rol) =>
  rol === 'ADMINISTRADOR' || rol === 'CAJERO';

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
  requiresAuth = false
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
      `${BASE_URL}${path}`,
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
        `HTTP_${response.status}`
      );

      if (requiresAuth && response.status === 401) {
        authToken = null;
        authFailureHandler?.(error);
      }

      throw error;
    }

    if (response.status === 204) {
      return null;
    }

    try {
      return await response.json();
    } catch (cause) {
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

    return data;
  },

  setAuthFailureHandler: (handler) => {
    authFailureHandler = handler;
  },

  logout: () => {
    authToken = null;
  },

  // =========================
  // PRODUCTOS
  // =========================

  // Público: cliente puede consultar el menú
  getProductos: () =>
    request('/productos'),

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
  createPedido: (data) =>
    request(
      '/pedidos',
      {
        method: 'POST',
        body: JSON.stringify(data)
      }
    ),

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

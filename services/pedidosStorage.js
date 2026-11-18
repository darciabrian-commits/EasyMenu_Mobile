import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  normalizarHistorialPedidos,
  uuidV4Valido
} from './pedidoUtils';

const PEDIDOS_KEY = '@easymenu_pedidos_cliente';
const INTENTO_PEDIDO_KEY = '@easymenu_intento_pedido_pendiente';
const PAGOS_PENDIENTES_KEY = '@easymenu_pagos_pendientes_verificacion';
const PAGOS_RETRY_AT_KEY = '@easymenu_pagos_retry_at';

const estadosIntentoValidos = [
  'EN_CURSO',
  'RESULTADO_DESCONOCIDO',
  'ACEPTADO_SIN_CODIGO',
  'ACEPTADO_CON_CODIGO',
  'ESPERANDO_REINTENTO'
];

const clonarPayloadPedido = (payload) => {
  if (
    !payload ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    typeof payload.clienteOMesa !== 'string' ||
    !Array.isArray(payload.items) ||
    payload.items.length === 0 ||
    payload.items.some(item =>
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      !(
        (typeof item.productoId === 'string' && item.productoId.trim()) ||
        (Number.isSafeInteger(item.productoId) && item.productoId > 0)
      ) ||
      !Number.isSafeInteger(item.cantidad) ||
      item.cantidad <= 0 ||
      typeof item.notas !== 'string'
    )
  ) {
    throw new Error('El contenido del intento de pedido no es válido.');
  }

  return JSON.parse(JSON.stringify(payload));
};

const leerPagosPendientes = async () => {
  const data = await AsyncStorage.getItem(PAGOS_PENDIENTES_KEY);
  if (data === null) {
    return [];
  }

  let ids;
  try {
    ids = JSON.parse(data);
  } catch (cause) {
    const error = new Error(
      'No se pudo interpretar la lista de pagos pendientes.'
    );
    error.cause = cause;
    error.code = 'CORRUPT_PENDING_PAYMENTS';
    throw error;
  }

  if (
    !Array.isArray(ids) ||
    ids.some(id => !Number.isSafeInteger(id) || id <= 0)
  ) {
    const error = new Error(
      'La lista de pagos pendientes no tiene un formato válido.'
    );
    error.code = 'CORRUPT_PENDING_PAYMENTS';
    throw error;
  }

  return [...new Set(ids)];
};

const leerRetryAtPagos = async () => {
  const data = await AsyncStorage.getItem(PAGOS_RETRY_AT_KEY);
  if (data === null) {
    return {};
  }

  let retryAt;
  try {
    retryAt = JSON.parse(data);
  } catch (cause) {
    const error = new Error(
      'No se pudo interpretar el tiempo de espera de los pagos.'
    );
    error.cause = cause;
    error.code = 'CORRUPT_PENDING_PAYMENTS';
    throw error;
  }

  if (
    !retryAt ||
    typeof retryAt !== 'object' ||
    Array.isArray(retryAt) ||
    Object.entries(retryAt).some(([id, value]) =>
      !Number.isSafeInteger(Number(id)) ||
      Number(id) <= 0 ||
      !Number.isSafeInteger(value) ||
      value < 0
    )
  ) {
    const error = new Error(
      'El tiempo de espera de los pagos no tiene un formato válido.'
    );
    error.code = 'CORRUPT_PENDING_PAYMENTS';
    throw error;
  }

  return retryAt;
};

export const pedidosStorage = {

  guardarPedidos: async (pedidos) => {
    if (!Array.isArray(pedidos)) {
      throw new Error('El historial de pedidos no es válido.');
    }

    await AsyncStorage.setItem(
      PEDIDOS_KEY,
      JSON.stringify(normalizarHistorialPedidos(pedidos))
    );
  },

  obtenerPedidos: async () => {
    const data = await AsyncStorage.getItem(PEDIDOS_KEY);

    if (data === null) {
      return [];
    }

    let pedidos;
    try {
      pedidos = JSON.parse(data);
    } catch (cause) {
      const error = new Error(
        'El historial de pedidos almacenado está dañado.'
      );
      error.cause = cause;
      error.code = 'CORRUPT_ORDER_HISTORY';
      throw error;
    }

    if (!Array.isArray(pedidos)) {
      const error = new Error(
        'El historial de pedidos almacenado no tiene un formato válido.'
      );
      error.code = 'CORRUPT_ORDER_HISTORY';
      throw error;
    }

    return normalizarHistorialPedidos(pedidos);
  },

  guardarIntentoPedidoPendiente: async (intento) => {
    if (!intento || !estadosIntentoValidos.includes(intento.estado)) {
      throw new Error('El intento pendiente de pedido no es válido.');
    }

    const guardado = {
      estado: intento.estado,
      codigoCorto:
        typeof intento.codigoCorto === 'string'
          ? intento.codigoCorto
          : ''
    };

    if (intento.idempotencyKey !== undefined || intento.payload !== undefined) {
      if (!uuidV4Valido(intento.idempotencyKey)) {
        throw new Error('La clave idempotente del pedido no es válida.');
      }
      guardado.idempotencyKey = intento.idempotencyKey;
      guardado.payload = clonarPayloadPedido(intento.payload);
    }

    if (
      intento.retryAt !== undefined &&
      (!Number.isSafeInteger(intento.retryAt) || intento.retryAt < 0)
    ) {
      throw new Error('La fecha de reintento del pedido no es válida.');
    }
    if (intento.retryAt !== undefined) {
      guardado.retryAt = intento.retryAt;
    }

    await AsyncStorage.setItem(
      INTENTO_PEDIDO_KEY,
      JSON.stringify(guardado)
    );
  },

  obtenerIntentoPedidoPendiente: async () => {
    const data = await AsyncStorage.getItem(INTENTO_PEDIDO_KEY);
    if (data === null) {
      return null;
    }

    let intento;
    try {
      intento = JSON.parse(data);
    } catch (cause) {
      const error = new Error(
        'No se pudo interpretar el intento pendiente de pedido.'
      );
      error.cause = cause;
      error.code = 'CORRUPT_PENDING_ORDER';
      throw error;
    }

    if (
      !intento ||
      typeof intento !== 'object' ||
      !estadosIntentoValidos.includes(intento.estado)
    ) {
      const error = new Error(
        'El intento pendiente de pedido almacenado no tiene un formato válido.'
      );
      error.code = 'CORRUPT_PENDING_ORDER';
      throw error;
    }

    const resultado = {
      estado: intento.estado,
      codigoCorto:
        typeof intento.codigoCorto === 'string'
          ? intento.codigoCorto
          : ''
    };

    if (intento.idempotencyKey !== undefined || intento.payload !== undefined) {
      if (!uuidV4Valido(intento.idempotencyKey)) {
        const error = new Error(
          'La clave del intento pendiente de pedido no es válida.'
        );
        error.code = 'CORRUPT_PENDING_ORDER';
        throw error;
      }
      resultado.idempotencyKey = intento.idempotencyKey;
      resultado.payload = clonarPayloadPedido(intento.payload);
    }
    if (intento.retryAt !== undefined) {
      if (!Number.isSafeInteger(intento.retryAt) || intento.retryAt < 0) {
        const error = new Error(
          'La fecha de reintento del pedido almacenado no es válida.'
        );
        error.code = 'CORRUPT_PENDING_ORDER';
        throw error;
      }
      resultado.retryAt = intento.retryAt;
    }

    return resultado;
  },

  limpiarIntentoPedidoPendiente: async () => {
    await AsyncStorage.removeItem(INTENTO_PEDIDO_KEY);
  },

  obtenerPagosPendientesVerificacion: leerPagosPendientes,
  obtenerRetryAtPagos: leerRetryAtPagos,

  guardarRetryAtPago: async (pedidoId, retryAt) => {
    if (
      !Number.isSafeInteger(pedidoId) ||
      pedidoId <= 0 ||
      !Number.isSafeInteger(retryAt) ||
      retryAt < 0
    ) {
      throw new Error('El tiempo de espera del pago no es válido.');
    }

    const tiempos = await leerRetryAtPagos();
    await AsyncStorage.setItem(
      PAGOS_RETRY_AT_KEY,
      JSON.stringify({
        ...tiempos,
        [pedidoId]: retryAt
      })
    );
  },

  limpiarRetryAtPago: async (pedidoId) => {
    const tiempos = await leerRetryAtPagos();
    delete tiempos[pedidoId];
    await AsyncStorage.setItem(
      PAGOS_RETRY_AT_KEY,
      JSON.stringify(tiempos)
    );
  },

  guardarPagoPendienteVerificacion: async (pedidoId) => {
    if (!Number.isSafeInteger(pedidoId) || pedidoId <= 0) {
      throw new Error('El identificador del pedido no es válido.');
    }

    const ids = await leerPagosPendientes();
    if (!ids.includes(pedidoId)) {
      ids.push(pedidoId);
    }

    await AsyncStorage.setItem(
      PAGOS_PENDIENTES_KEY,
      JSON.stringify(ids)
    );
  },

  limpiarPagoPendienteVerificacion: async (pedidoId) => {
    const ids = await leerPagosPendientes();
    await AsyncStorage.setItem(
      PAGOS_PENDIENTES_KEY,
      JSON.stringify(ids.filter(id => id !== pedidoId))
    );
  },

  limpiarPedidos: async () => {
    await AsyncStorage.removeItem(PEDIDOS_KEY);
  }
};
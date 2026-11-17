import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizarHistorialPedidos } from './pedidoUtils';

const PEDIDOS_KEY = '@easymenu_pedidos_cliente';
const INTENTO_PEDIDO_KEY = '@easymenu_intento_pedido_pendiente';
const PAGOS_PENDIENTES_KEY = '@easymenu_pagos_pendientes_verificacion';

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
    const estadosValidos = [
      'EN_CURSO',
      'RESULTADO_DESCONOCIDO',
      'ACEPTADO_SIN_CODIGO',
      'ACEPTADO_CON_CODIGO'
    ];
    if (!intento || !estadosValidos.includes(intento.estado)) {
      throw new Error('El intento pendiente de pedido no es válido.');
    }

    const guardado = {
      estado: intento.estado,
      codigoCorto:
        typeof intento.codigoCorto === 'string'
          ? intento.codigoCorto
          : ''
    };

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

    const estadosValidos = [
      'EN_CURSO',
      'RESULTADO_DESCONOCIDO',
      'ACEPTADO_SIN_CODIGO',
      'ACEPTADO_CON_CODIGO'
    ];
    if (
      !intento ||
      typeof intento !== 'object' ||
      !estadosValidos.includes(intento.estado)
    ) {
      const error = new Error(
        'El intento pendiente de pedido almacenado no tiene un formato válido.'
      );
      error.code = 'CORRUPT_PENDING_ORDER';
      throw error;
    }

    return {
      estado: intento.estado,
      codigoCorto:
        typeof intento.codigoCorto === 'string'
          ? intento.codigoCorto
          : ''
    };
  },

  limpiarIntentoPedidoPendiente: async () => {
    await AsyncStorage.removeItem(INTENTO_PEDIDO_KEY);
  },

  obtenerPagosPendientesVerificacion: leerPagosPendientes,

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
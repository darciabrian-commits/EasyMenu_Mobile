const ESTADOS_PAGO = [
  'COMPLETADO',
  'REEMBOLSADO',
  'CANCELADO'
];

export const formatearEstadoPago = (estado) => {
  const estados = {
    COMPLETADO: 'Completado',
    REEMBOLSADO: 'Reembolsado',
    CANCELADO: 'Cancelado',
    SIN_REGISTRO: 'Sin pago registrado'
  };
  return estados[estado] || 'No disponible';
};

export const normalizarPago = (pago, pedidoId) => {
  if (
    !pago ||
    typeof pago !== 'object' ||
    Array.isArray(pago) ||
    !Number.isSafeInteger(Number(pago.id)) ||
    Number(pago.id) <= 0 ||
    Number(pago.pedidoId) !== pedidoId ||
    !ESTADOS_PAGO.includes(pago.estado)
  ) {
    return null;
  }

  const montoEspecificado =
    pago.montoTotal !== null &&
    pago.montoTotal !== undefined &&
    !(typeof pago.montoTotal === 'string' && !pago.montoTotal.trim());
  const montoTotal = Number(pago.montoTotal);
  return {
    ...pago,
    id: Number(pago.id),
    pedidoId,
    montoTotal:
      montoEspecificado &&
      Number.isFinite(montoTotal) &&
      montoTotal >= 0
        ? montoTotal
        : null
  };
};

export const resolverPagoNoEncontrado = (pedidos, pedidoId) => {
  if (!Array.isArray(pedidos)) {
    return { tipo: 'inconcluso', pedido: null };
  }

  const pedido = pedidos.find(
    item =>
      item &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      Number(item.id) === pedidoId
  );

  if (!pedido) {
    return { tipo: 'pedido_no_encontrado', pedido: null };
  }

  return pedido.estado === 'PENDIENTE_PAGO'
    ? { tipo: 'sin_pago', pedido }
    : { tipo: 'inconcluso', pedido };
};

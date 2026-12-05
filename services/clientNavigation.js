const FALLBACK_BACK_TARGETS = {
  clienteMenu: 'bienvenida',
  carrito: 'clienteMenu',
  confirmarPedido: 'carrito',
  pedidoConfirmado: 'clienteMenu',
  misPedidos: 'clienteMenu'
};

export const resolverNavegacionAtras = (
  pantalla,
  historial,
  envioEnCurso = false
) => {
  const historialActual = Array.isArray(historial) ? [...historial] : [];

  if (pantalla === 'bienvenida') {
    return {
      handled: false,
      destino: null,
      historial: historialActual
    };
  }

  if (envioEnCurso) {
    return {
      handled: true,
      destino: null,
      historial: historialActual
    };
  }

  const destino = historialActual.pop() ||
    FALLBACK_BACK_TARGETS[pantalla] ||
    null;

  return {
    handled: Boolean(destino),
    destino,
    historial: historialActual
  };
};

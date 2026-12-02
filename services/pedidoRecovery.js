import { normalizarCodigoPedido } from './pedidoUtils';

export const recuperarIntentoPedido = async (storage) => {
  const intento = await storage.obtenerIntentoPedidoPendiente();
  const codigo = normalizarCodigoPedido(intento?.codigoCorto);

  return {
    intento,
    pedido: codigo
      ? {
          codigoCorto: codigo,
          estado: 'No disponible',
          total: null,
          items: []
        }
      : null
  };
};
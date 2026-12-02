export const normalizarCodigoPedido = (codigo) => {
  if (typeof codigo !== 'string') {
    return null;
  }

  const codigoNormalizado = codigo.trim().toUpperCase();

  return /^(?:[0-9A-F]{6}|[0-9A-HJKMNP-TV-Z]{10})$/.test(codigoNormalizado)
    ? codigoNormalizado
    : null;
};


const ETIQUETAS_ESTADO_PEDIDO = {
  PENDIENTE: 'Pendiente',
  PENDIENTE_PAGO: 'Pendiente de pago',
  RECIBIDO: 'Recibido',
  EN_PREPARACION: 'En preparación',
  LISTO: 'Listo para recoger',
  ENTREGADO: 'Entregado',
  PENDIENTE_REEMBOLSO: 'Solicitud de reembolso pendiente',
  REEMBOLSADO: 'Reembolso registrado por el personal',
  CANCELADO: 'Cancelado',
  EXPIRADO: 'Expirado'
};

export const formatearEstadoPedido = (estado) => {
  if (typeof estado !== 'string' || !estado.trim()) {
    return 'No disponible';
  }
  return ETIQUETAS_ESTADO_PEDIDO[estado] || estado;
};

export const puedeCancelarPedidoCliente = (estado) =>
  estado === 'PENDIENTE_PAGO';

export const uuidV4Valido = (value) =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export const esRechazoDefinitivoPedido = (status) =>
  Number.isInteger(status) &&
  status >= 400 &&
  status < 500 &&
  ![408, 409, 429].includes(status);

export const precioValido = (precio) => {
  if (
    precio === null ||
    precio === undefined ||
    (typeof precio !== 'number' && typeof precio !== 'string') ||
    (typeof precio === 'string' && !precio.trim())
  ) {
    return false;
  }

  const precioNumero = Number(precio);
  return Number.isFinite(precioNumero) && precioNumero > 0;
};

export const cantidadValida = (cantidad) =>
  Number.isSafeInteger(cantidad) && cantidad > 0;

export const adquirirBloqueo = (bloqueo) => {
  if (bloqueo.current) {
    return false;
  }

  bloqueo.current = true;
  return true;
};

const identificadorValido = (id) =>
  (typeof id === 'string' && id.trim().length > 0) ||
  (Number.isSafeInteger(id) && id > 0);

export const productoDisponible = (producto) =>
  Boolean(
    producto &&
    typeof producto === 'object' &&
    !Array.isArray(producto) &&
    identificadorValido(producto.id) &&
    typeof producto.nombre === 'string' &&
    producto.nombre.trim() &&
    producto.activo === true &&
    producto.disponible === true &&
    precioValido(producto.precio)
  );

export const validarCarrito = (carrito) => {
  if (!Array.isArray(carrito) || carrito.length === 0) {
    return 'Debes agregar al menos un producto.';
  }

  let total = 0;

  for (const item of carrito) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return 'El carrito contiene un producto no válido.';
    }

    if (!identificadorValido(item.id)) {
      return 'El carrito contiene un producto no válido.';
    }

    if (typeof item.nombre !== 'string' || !item.nombre.trim()) {
      return 'El carrito contiene un producto sin nombre válido.';
    }

    if (!cantidadValida(item.cantidad)) {
      return 'Revisa que la cantidad de cada producto sea un entero mayor que cero.';
    }

    if (!precioValido(item.precio)) {
      return 'El precio de uno o más productos no es válido.';
    }

    if (item.activo !== true || item.disponible !== true) {
      return 'Uno o más productos ya no están disponibles.';
    }

    total += Number(item.precio) * item.cantidad;
    if (!Number.isFinite(total)) {
      return 'El total del pedido excede un valor válido.';
    }
  }

  return null;
};

export const crearItemsPedido = (carrito) => {
  const error = validarCarrito(carrito);
  if (error) {
    throw new Error(error);
  }

  return carrito.map(item => ({
    productoId: item.id,
    cantidad: item.cantidad,
    notas: typeof item.notas === 'string' ? item.notas : ''
  }));
};

export const normalizarPedidoLocal = (pedido) => {
  const pedidoValido =
    pedido && typeof pedido === 'object' && !Array.isArray(pedido)
      ? pedido
      : {};
  const total = Number(pedidoValido.total);

  return {
    codigoCorto:
      typeof pedidoValido.codigoCorto === 'string'
        ? pedidoValido.codigoCorto.trim().toUpperCase()
        : '',
    estado:
      typeof pedidoValido.estado === 'string' && pedidoValido.estado.trim()
        ? pedidoValido.estado
        : 'No disponible',
    total:
      pedidoValido.total !== null &&
      pedidoValido.total !== undefined &&
      !(typeof pedidoValido.total === 'string' && !pedidoValido.total.trim()) &&
      Number.isFinite(total) &&
      total >= 0
        ? total
        : null
  };
};

export const normalizarHistorialPedidos = (pedidos) =>
  Array.isArray(pedidos)
    ? pedidos.map(normalizarPedidoLocal)
    : [];

export const normalizarPedidoPublico = (
  pedido,
  codigoAlternativo = ''
) => {
  if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) {
    return null;
  }

  const normalizado = normalizarPedidoLocal({
    ...pedido,
    codigoCorto:
      typeof pedido.codigoCorto === 'string' && pedido.codigoCorto.trim()
        ? pedido.codigoCorto
        : codigoAlternativo
  });

  return {
    ...normalizado,
    items: obtenerProductosPedido(pedido)
  };
};

export const obtenerProductosPedido = (pedido) => {
  if (!pedido || typeof pedido !== 'object') {
    return [];
  }

  const productos = [
    pedido.items,
    pedido.productos,
    pedido.detalles
  ].find(Array.isArray);

  if (!productos) {
    return [];
  }

  return productos
    .filter(item => item && typeof item === 'object' && !Array.isArray(item))
    .map(item => {
      const producto =
        item.producto &&
        typeof item.producto === 'object' &&
        !Array.isArray(item.producto)
          ? item.producto
          : {};
      const cantidad = Number(item.cantidad);
      const subtotalOriginal =
        item.subtotal ?? item.subTotal ?? item.total;
      const subtotal = Number(subtotalOriginal);

      return {
        nombre:
          (typeof item.nombre === 'string' && item.nombre.trim()) ||
          (typeof item.productoNombre === 'string' && item.productoNombre.trim()) ||
          (typeof producto.nombre === 'string' && producto.nombre.trim()) ||
          'Producto no disponible',
        cantidad:
          Number.isSafeInteger(cantidad) && cantidad > 0
            ? cantidad
            : null,
        subtotal:
          subtotalOriginal !== null &&
          subtotalOriginal !== undefined &&
          !(typeof subtotalOriginal === 'string' && !subtotalOriginal.trim()) &&
          Number.isFinite(subtotal) && subtotal >= 0
            ? subtotal
            : null
      };
    });
};

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const utilsSource = await readFile(
  new URL('./pedidoUtils.js', import.meta.url),
  'utf8'
);
const utilsUrl = `data:text/javascript;base64,${Buffer.from(utilsSource).toString('base64')}`;
const apiSource = await readFile(
  new URL('./api.js', import.meta.url),
  'utf8'
);
const apiSourceWithUtils = apiSource.replace(
  "import { normalizarCodigoPedido } from './pedidoUtils';",
  `const { normalizarCodigoPedido } = await import('${utilsUrl}');`
);
const apiModule = await import(
  `data:text/javascript;base64,${Buffer.from(apiSourceWithUtils).toString('base64')}`
);

const {
  apiService,
  ApiError,
  puedeCobrar,
  validarMontoRecibido
} = apiModule;
const utilsModule = await import(utilsUrl);
const {
  crearItemsPedido,
  adquirirBloqueo,
  normalizarHistorialPedidos,
  normalizarPedidoPublico,
  precioValido,
  validarCarrito
} = utilsModule;

const originalFetch = globalThis.fetch;

const jsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body
});

test.afterEach(() => {
  apiService.logout();
  apiService.setAuthFailureHandler(null);
  globalThis.fetch = originalFetch;
});

test('login sends staff credentials and accepts a recognized role and token', async () => {
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return jsonResponse({
      token: 'valid-token',
      rol: 'CAJERO'
    });
  };

  const session = await apiService.login(
    'caja@example.com',
    'secret'
  );

  assert.equal(
    request.url,
    'https://easymenu-api-1nce.onrender.com/api/auth/login'
  );
  assert.equal(request.options.method, 'POST');
  assert.deepEqual(
    JSON.parse(request.options.body),
    {
      correo: 'caja@example.com',
      clave: 'secret'
    }
  );
  assert.equal(session.rol, 'CAJERO');
});

test('login rejects an incomplete or unrecognized response without setting a token', async () => {
  const responses = [
    { rol: 'CAJERO' },
    { token: 'valid-token' },
    { token: 'valid-token', rol: 'CLIENTE' },
    { token: '   ', rol: 'ADMINISTRADOR' }
  ];

  for (const body of responses) {
    globalThis.fetch = async () => jsonResponse(body);

    await assert.rejects(
      apiService.login('staff@example.com', 'secret'),
      error =>
        error instanceof ApiError &&
        error.code === 'INVALID_LOGIN_RESPONSE'
    );

    let protectedCalls = 0;
    globalThis.fetch = async () => {
      protectedCalls += 1;
      return jsonResponse([]);
    };

    await assert.rejects(
      apiService.getPedidos(),
      error =>
        error instanceof ApiError &&
        error.status === 401
    );
    assert.equal(protectedCalls, 0);
  }
});

test('protected operation without a token fails before making a request', async () => {
  let requestCount = 0;
  let authFailureCount = 0;

  globalThis.fetch = async () => {
    requestCount += 1;
    return jsonResponse([]);
  };
  apiService.setAuthFailureHandler(() => {
    authFailureCount += 1;
  });

  await assert.rejects(
    apiService.getPedidos(),
    error =>
      error instanceof ApiError &&
      error.status === 401 &&
      error.code === 'AUTH_REQUIRED'
  );

  assert.equal(requestCount, 0);
  assert.equal(authFailureCount, 1);
});

test('payment uses the authenticated endpoint and exact payment contract', async () => {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });

    if (url.endsWith('/auth/login')) {
      return jsonResponse({
        token: 'valid-token',
        rol: 'ADMINISTRADOR'
      });
    }

    return jsonResponse({ ok: true });
  };

  await apiService.login('admin@example.com', 'secret');
  const respuesta = await apiService.cobrarPedido(
    1,
    'EFECTIVO',
    20
  );

  const request = requests[1];
  assert.equal(
    request.url,
    'https://easymenu-api-1nce.onrender.com/api/pagos/cobrar'
  );
  assert.equal(request.options.method, 'POST');
  assert.equal(
    request.options.headers.Authorization,
    'Bearer valid-token'
  );
  const body = JSON.parse(request.options.body);
  assert.deepEqual(Object.keys(body), [
    'pedidoId',
    'metodoPago',
    'montoRecibido'
  ]);
  assert.deepEqual(body, {
    pedidoId: 1,
    metodoPago: 'EFECTIVO',
    montoRecibido: 20
  });
  assert.deepEqual(respuesta, { ok: true });
});

test('cash payment validation rejects an amount below the total', () => {
  assert.throws(
    () => validarMontoRecibido('19.99', 20),
    /igual o mayor/
  );
  assert.throws(
    () => validarMontoRecibido('20.00', null),
    /total del pedido no es válido/
  );
  assert.equal(validarMontoRecibido('20,00', 20), 20);
});

test('payment failure is surfaced and does not clear an otherwise valid session', async () => {
  globalThis.fetch = async (url) => {
    if (url.endsWith('/auth/login')) {
      return jsonResponse({
        token: 'valid-token',
        rol: 'CAJERO'
      });
    }

    return {
      ok: false,
      status: 500
    };
  };

  await apiService.login('caja@example.com', 'secret');

  await assert.rejects(
    apiService.cobrarPedido(1, 'TARJETA', 20),
    error =>
      error instanceof ApiError &&
      error.status === 500 &&
      error.message === 'Error 500'
  );

  let protectedCalls = 0;
  globalThis.fetch = async () => {
    protectedCalls += 1;
    return jsonResponse([]);
  };
  await apiService.getPedidos();
  assert.equal(protectedCalls, 1);
});

test('only administrator and cashier roles can use payment form', () => {
  assert.equal(puedeCobrar('ADMINISTRADOR'), true);
  assert.equal(puedeCobrar('CAJERO'), true);
  assert.equal(puedeCobrar('COCINA'), false);
  assert.equal(puedeCobrar('CLIENTE'), false);
});

test('a protected 401 clears the token and a 403 does not masquerade as expiry', async () => {
  let response = jsonResponse([], 403);
  let authFailureCount = 0;

  globalThis.fetch = async (url) => {
    if (url.endsWith('/auth/login')) {
      return jsonResponse({
        token: 'valid-token',
        rol: 'COCINA'
      });
    }

    return response;
  };
  apiService.setAuthFailureHandler(() => {
    authFailureCount += 1;
  });

  await apiService.login('cocina@example.com', 'secret');
  await assert.rejects(
    apiService.getPedidos(),
    error => error instanceof ApiError && error.status === 403
  );
  assert.equal(authFailureCount, 0);

  response = jsonResponse([], 401);
  await assert.rejects(
    apiService.getPedidos(),
    error => error instanceof ApiError && error.status === 401
  );
  assert.equal(authFailureCount, 1);

  let protectedCalls = 0;
  globalThis.fetch = async () => {
    protectedCalls += 1;
    return jsonResponse([]);
  };
  await assert.rejects(apiService.getPedidos());
  assert.equal(protectedCalls, 0);
});

test('public order lookup accepts six- and ten-character codes', async () => {
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(url);
    return jsonResponse({
      codigoCorto: null,
      estado: null,
      total: null,
      items: null
    });
  };

  const oldCodeResponse = await apiService.getPedidoPorCodigo(' a8301f ');
  const newCodeResponse = await apiService.getPedidoPorCodigo('AB12CD3456');

  assert.equal(requests.length, 2);
  assert.ok(requests[0].endsWith('/pedidos/codigo/A8301F'));
  assert.ok(requests[1].endsWith('/pedidos/codigo/AB12CD3456'));
  assert.equal(oldCodeResponse.total, null);
  assert.equal(newCodeResponse.codigoCorto, null);
});

test('invalid order codes are rejected before making a request', async () => {
  let requestCount = 0;
  globalThis.fetch = async () => {
    requestCount += 1;
    return jsonResponse({});
  };

  for (const code of ['', 'ABC1234', 'AB-123', 'ABCDEFGHIJK']) {
    assert.throws(
      () => apiService.getPedidoPorCodigo(code),
      error =>
        error instanceof ApiError &&
        error.status === 400 &&
        error.code === 'INVALID_ORDER_CODE'
    );
  }
  assert.equal(requestCount, 0);
});

test('public order HTTP errors expose useful status-specific messages', async () => {
  for (const [status, message] of [
    [404, /No se encontró el pedido/],
    [429, /demasiadas consultas/i]
  ]) {
    globalThis.fetch = async () => jsonResponse({}, status);
    await assert.rejects(
      apiService.getPedidoPorCodigo('A8301F'),
      error =>
        error instanceof ApiError &&
        error.status === status &&
        message.test(error.message)
    );
  }
});

test('HTTP errors distinguish validation, authentication, authorization and conflict', async () => {
  const messages = new Map([
    [400, /datos no válidos/i],
    [401, /sesión no es válida/i],
    [403, /no tienes permiso/i],
    [409, /pedido cambió/i],
    [429, /demasiadas consultas/i]
  ]);

  for (const [status, message] of messages) {
    globalThis.fetch = async () => jsonResponse({}, status);
    await assert.rejects(
      apiService.getProductos(),
      error =>
        error instanceof ApiError &&
        error.status === status &&
        error.code === `HTTP_${status}` &&
        message.test(error.message)
    );
  }
});

test('null public-order fields are normalized without exposing internal data', () => {
  const order = normalizarPedidoPublico({
    codigoCorto: null,
    estado: null,
    total: null,
    id: 123,
    clienteOMesa: 'Private name',
    items: [
      null,
      {
        producto: null,
        nombre: null,
        cantidad: null,
        subtotal: null
      }
    ]
  }, 'A8301F');

  assert.deepEqual(order, {
    codigoCorto: 'A8301F',
    estado: 'No disponible',
    total: null,
    items: [
      {
        nombre: 'Producto no disponible',
        cantidad: null,
        subtotal: null
      }
    ]
  });
  assert.equal(normalizarPedidoPublico(null), null);
});

test('cart validation rejects invalid prices, quantities and unavailable products', () => {
  const validProduct = {
    id: 7,
    nombre: 'Platillo',
    precio: 12.5,
    activo: true,
    disponible: true,
    cantidad: 2
  };

  assert.equal(validarCarrito([validProduct]), null);
  assert.equal(precioValido('12.50'), true);
  assert.equal(precioValido(Infinity), false);
  assert.equal(precioValido('no es precio'), false);
  assert.match(
    validarCarrito([{ ...validProduct, precio: NaN }]),
    /precio/i
  );
  assert.match(
    validarCarrito([{ ...validProduct, cantidad: 1.5 }]),
    /cantidad/i
  );
  assert.match(
    validarCarrito([{ ...validProduct, disponible: false }]),
    /disponibles/i
  );
  assert.match(
    validarCarrito([
      { ...validProduct, precio: Number.MAX_VALUE, cantidad: 2 }
    ]),
    /total/i
  );
  assert.match(validarCarrito([]), /al menos un producto/i);
});

test('order payload retains the API contract and excludes client-calculated prices', () => {
  const items = crearItemsPedido([
    {
      id: 7,
      nombre: 'Platillo',
      precio: 12.5,
      activo: true,
      disponible: true,
      cantidad: 2,
      notas: null
    }
  ]);

  assert.deepEqual(items, [
    {
      productoId: 7,
      cantidad: 2,
      notas: ''
    }
  ]);
  assert.throws(() => crearItemsPedido([]), /al menos un producto/i);
});

test('create order sends the exact client contract without prices', async () => {
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return jsonResponse({ codigoCorto: 'A8301F' });
  };

  await apiService.createPedido({
    clienteOMesa: 'Mesa 4',
    items: crearItemsPedido([
      {
        id: 7,
        nombre: 'Platillo',
        precio: 12.5,
        activo: true,
        disponible: true,
        cantidad: 2
      }
    ])
  });

  assert.ok(request.url.endsWith('/pedidos'));
  assert.deepEqual(JSON.parse(request.options.body), {
    clienteOMesa: 'Mesa 4',
    items: [{ productoId: 7, cantidad: 2, notas: '' }]
  });
});

test('local history keeps every entry and stores only minimal public fields', () => {
  const orders = Array.from({ length: 25 }, (_, index) => ({
    codigoCorto: `A${String(index).padStart(5, '0')}`,
    estado: 'RECIBIDO',
    total: 10,
    id: index + 1,
    clienteOMesa: 'Private name',
    token: 'private'
  }));
  const stored = normalizarHistorialPedidos(orders);

  assert.equal(stored.length, orders.length);
  assert.deepEqual(stored[0], {
    codigoCorto: 'A00000',
    estado: 'RECIBIDO',
    total: 10
  });
  assert.equal(Object.hasOwn(stored[0], 'id'), false);
  assert.deepEqual(normalizarHistorialPedidos([null]), [
    {
      codigoCorto: '',
      estado: 'No disponible',
      total: null
    }
  ]);
});

test('failed order creation is not automatically retried', async () => {
  let requestCount = 0;
  globalThis.fetch = async () => {
    requestCount += 1;
    throw new TypeError('Network unavailable');
  };

  await assert.rejects(
    apiService.createPedido({
      clienteOMesa: 'Mesa 4',
      items: [{ productoId: 7, cantidad: 1, notas: '' }]
    }),
    error =>
      error instanceof ApiError &&
      error.code === 'CONNECTION_ERROR'
  );
  assert.equal(requestCount, 1);
});

test('the shared in-flight guard rejects simultaneous submits', async () => {
  const bloqueo = { current: false };
  let envios = 0;
  let liberar;
  const esperando = new Promise(resolve => {
    liberar = resolve;
  });

  const enviar = async () => {
    if (!adquirirBloqueo(bloqueo)) {
      return false;
    }

    try {
      envios += 1;
      await esperando;
      return true;
    } finally {
      bloqueo.current = false;
    }
  };

  const primerEnvio = enviar();
  assert.equal(await enviar(), false);
  assert.equal(envios, 1);
  liberar();
  assert.equal(await primerEnvio, true);
});

test('a created order keeps its code when a later public lookup fails', async () => {
  let createCount = 0;
  globalThis.fetch = async (url) => {
    if (url.endsWith('/pedidos')) {
      createCount += 1;
      return jsonResponse({
        codigoCorto: 'A8301F',
        estado: 'PENDIENTE_PAGO'
      });
    }

    throw new TypeError('Network unavailable');
  };

  const pedido = await apiService.createPedido({
    clienteOMesa: 'Mesa 4',
    items: [{ productoId: 7, cantidad: 1, notas: '' }]
  });
  assert.equal(pedido.codigoCorto, 'A8301F');

  await assert.rejects(
    apiService.getPedidoPorCodigo(pedido.codigoCorto),
    error => error.code === 'CONNECTION_ERROR'
  );
  assert.equal(pedido.codigoCorto, 'A8301F');
  assert.equal(createCount, 1);
});

test('a successful order response without a code is returned for accepted-but-unconfirmed handling', async () => {
  globalThis.fetch = async () => jsonResponse({});
  assert.deepEqual(
    await apiService.createPedido({
      clienteOMesa: 'Mesa 4',
      items: [{ productoId: 7, cantidad: 1, notas: '' }]
    }),
    {}
  );

  globalThis.fetch = async () => ({
    ok: true,
    status: 204,
    json: async () => {
      throw new Error('must not parse a 204');
    }
  });
  assert.equal(
    await apiService.createPedido({
      clienteOMesa: 'Mesa 4',
      items: [{ productoId: 7, cantidad: 1, notas: '' }]
    }),
    null
  );
});

test('a 2xx response with invalid JSON is distinguished from an HTTP rejection', async () => {
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError('invalid JSON');
    }
  });

  await assert.rejects(
    apiService.createPedido({
      clienteOMesa: 'Mesa 4',
      items: [{ productoId: 7, cantidad: 1, notas: '' }]
    }),
    error =>
      error instanceof ApiError &&
      error.status === 200 &&
      error.code === 'INVALID_SUCCESS_RESPONSE'
  );
});

test('a timed-out order creation remains an unknown result and is not retried', async () => {
  let requestCount = 0;
  globalThis.fetch = async () => {
    requestCount += 1;
    const error = new Error('aborted');
    error.name = 'AbortError';
    throw error;
  };

  await assert.rejects(
    apiService.createPedido({
      clienteOMesa: 'Mesa 4',
      items: [{ productoId: 7, cantidad: 1, notas: '' }]
    }),
    error =>
      error instanceof ApiError &&
      error.code === 'REQUEST_TIMEOUT' &&
      error.status === null
  );
  assert.equal(requestCount, 1);
});

test('failed payment is not automatically retried', async () => {
  let paymentRequests = 0;
  globalThis.fetch = async (url) => {
    if (url.endsWith('/auth/login')) {
      return jsonResponse({
        token: 'valid-token',
        rol: 'CAJERO'
      });
    }

    paymentRequests += 1;
    throw new TypeError('Network unavailable');
  };

  await apiService.login('caja@example.com', 'secret');
  await assert.rejects(
    apiService.cobrarPedido(7, 'TARJETA', 20),
    error =>
      error instanceof ApiError &&
      error.code === 'CONNECTION_ERROR'
  );
  assert.equal(paymentRequests, 1);
});

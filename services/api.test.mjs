import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

globalThis.__expoCryptoMock = { randomUUID };

const utilsSource = await readFile(
  new URL('./pedidoUtils.js', import.meta.url),
  'utf8'
);
const utilsUrl = `data:text/javascript;base64,${Buffer.from(utilsSource).toString('base64')}`;
const resumenVentasUtilsSource = await readFile(
  new URL('./resumenVentasUtils.js', import.meta.url),
  'utf8'
);
const resumenVentasUtilsUrl = `data:text/javascript;base64,${Buffer.from(resumenVentasUtilsSource).toString('base64')}`;
const apiSource = await readFile(
  new URL('./api.js', import.meta.url),
  'utf8'
);
const apiSourceWithUtils = apiSource.replace(
  "import { normalizarCodigoPedido } from './pedidoUtils';",
  `const { normalizarCodigoPedido } = await import('${utilsUrl}');`
).replace(
  "import {\n  fechaValida,\n  normalizarResumenVentas,\n  preservarNumerosResumen\n} from './resumenVentasUtils';",
  `const { fechaValida, normalizarResumenVentas, preservarNumerosResumen } = await import('${resumenVentasUtilsUrl}');`
).replace(
  "import * as Crypto from 'expo-crypto';",
  'const Crypto = globalThis.__expoCryptoMock;'
);
const apiModule = await import(
  `data:text/javascript;base64,${Buffer.from(apiSourceWithUtils).toString('base64')}`
);

const {
  apiService,
  ApiError,
  construirUrlApi,
  puedeCobrar,
  puedeConsultarResumenVentas,
  resolverBaseUrlApi,
  validarMontoRecibido
} = apiModule;
const utilsModule = await import(utilsUrl);
const {
  crearItemsPedido,
  adquirirBloqueo,
  esRechazoDefinitivoPedido,
  normalizarCodigoPedido,
  formatearEstadoPedido,
  puedeCancelarPedidoCliente,
  normalizarHistorialPedidos,
  normalizarPedidoPublico,
  precioValido,
  validarCarrito
} = utilsModule;
const pagoUtilsSource = await readFile(
  new URL('./pagoUtils.js', import.meta.url),
  'utf8'
);
const pagoUtilsUrl = `data:text/javascript;base64,${Buffer.from(pagoUtilsSource).toString('base64')}`;
const {
  formatearEstadoPago,
  normalizarPago,
  resolverPagoNoEncontrado
} = await import(pagoUtilsUrl);
const {
  fechaValida,
  formatearImporte
} = await import(resumenVentasUtilsUrl);

const originalFetch = globalThis.fetch;
const idempotencyKey = '123e4567-e89b-42d3-a456-426614174000';

test('API base URL requires HTTPS in production and rejects unsafe configuration', () => {
  assert.equal(
    resolverBaseUrlApi(undefined, true),
    'https://easymenu-api-1nce.onrender.com/api'
  );
  assert.equal(
    resolverBaseUrlApi(' http://localhost:8080/api/ ', false),
    'http://localhost:8080/api'
  );
  assert.equal(
    resolverBaseUrlApi('https://api.example.test/api', true),
    'https://api.example.test/api'
  );
  assert.throws(
    () => resolverBaseUrlApi('http://api.example.test/api', true),
    /HTTPS en producción/
  );

  for (const url of [
    'ftp://api.example.test/api',
    'https://user:password@api.example.test/api',
    'https://api.example.test/api?token=value',
    'https://api.example.test/api#fragment',
    'https://api.example.test/v1'
  ]) {
    assert.throws(() => resolverBaseUrlApi(url, true));
  }
});

test('API request URLs stay within the configured origin and /api prefix', () => {
  const baseUrl = 'https://api.example.test/api';
  assert.equal(
    construirUrlApi('/pedidos/codigo/A8301F', baseUrl),
    'https://api.example.test/api/pedidos/codigo/A8301F'
  );

  for (const path of [
    '//api.example.test/other',
    '/../other',
    'https://api.example.test/api/pedidos',
    '/pedidos/%2f..',
    '/pedidos#fragment'
  ]) {
    assert.throws(
      () => construirUrlApi(path, baseUrl),
      error => error instanceof ApiError && error.code === 'INVALID_API_PATH'
    );
  }
});

const jsonResponse = (body, status = 200, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: {
    get: name => headers[name] ?? headers[name.toLowerCase()] ?? null
  },
  json: async () => body
});

const textResponse = (body, status = 200, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: {
    get: name => headers[name] ?? headers[name.toLowerCase()] ?? null
  },
  text: async () => body
});

const resumenVentasEjemplo = {
  fecha: '2026-11-17',
  cantidadCobrosRegistrados: 3,
  totalCobradoEfectivo: '20.00',
  totalCobradoTarjeta: '30.25',
  totalCobradoTransferencia: '40.50',
  totalBrutoVentas: '90.75',
  cantidadReembolsosRegistrados: 1,
  totalReembolsos: '5.25',
  totalNetoVentas: '85.50'
};

const autenticarAdminResumen = async () => {
  globalThis.fetch = async () => jsonResponse({
    token: 'admin-token',
    rol: 'ADMINISTRADOR'
  });
  await apiService.login('admin@example.com', 'secret');
};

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
      error.message.includes('servidor encontró un error')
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

test('order code normalization follows historical and current backend alphabets', () => {
  assert.equal(normalizarCodigoPedido(' a0b1c2 '), 'A0B1C2');
  assert.equal(normalizarCodigoPedido(' 01arz3ndek '), '01ARZ3NDEK');
  assert.equal(normalizarCodigoPedido('12345G'), null);
  assert.equal(normalizarCodigoPedido('01AIOU1234'), null);
  assert.equal(normalizarCodigoPedido('AB12CD3456X'), null);
});

test('customer-facing order states cover the backend enum', () => {
  const states = {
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

  for (const [state, label] of Object.entries(states)) {
    assert.equal(formatearEstadoPedido(state), label);
  }
  assert.equal(formatearEstadoPedido('FUTURO'), 'FUTURO');
  assert.equal(formatearEstadoPedido(null), 'No disponible');
});

test('public lookup keeps valid details and totals when public identifiers are null', async () => {
  const respuestaApi = {
    id: null,
    codigoCorto: 'ABC123',
    clienteOMesa: null,
    estado: 'PENDIENTE_REEMBOLSO',
    total: 55,
    fechaHora: '2026-12-02T18:00:00',
    detalles: [
      {
        id: null,
        productoId: null,
        productoNombre: 'Hamburguesa',
        cantidad: 2,
        precioUnitario: 25,
        subtotal: 50,
        notas: null
      },
      {
        id: null,
        productoId: null,
        productoNombre: 'Agua',
        cantidad: 1,
        precioUnitario: 5,
        subtotal: 5,
        notas: null
      }
    ]
  };
  let requestedUrl;
  globalThis.fetch = async url => {
    requestedUrl = url;
    return jsonResponse(respuestaApi);
  };

  const respuesta = await apiService.getPedidoPorCodigo('ABC123');
  const pedido = normalizarPedidoPublico(respuesta);

  assert.ok(requestedUrl.endsWith('/pedidos/codigo/ABC123'));
  assert.deepEqual(pedido, {
    codigoCorto: 'ABC123',
    estado: 'PENDIENTE_REEMBOLSO',
    total: 55,
    items: [
      {
        nombre: 'Hamburguesa',
        cantidad: 2,
        subtotal: 50
      },
      {
        nombre: 'Agua',
        cantidad: 1,
        subtotal: 5
      }
    ]
  });
  assert.equal(pedido.id, undefined);
  assert.equal(pedido.clienteOMesa, undefined);
});

test('refund statuses are informative and client cancellation remains limited to unpaid orders', () => {
  const crearRespuestaPublica = estado => ({
    id: null,
    codigoCorto: 'ABC123',
    clienteOMesa: null,
    estado,
    total: 25,
    fechaHora: '2026-12-02T18:00:00',
    detalles: [
      {
        id: null,
        productoId: null,
        productoNombre: 'Hamburguesa',
        cantidad: 1,
        precioUnitario: 25,
        subtotal: 25,
        notas: null
      }
    ]
  });

  for (const estado of [
    'PENDIENTE_REEMBOLSO',
    'REEMBOLSADO',
    'RECIBIDO',
    'CANCELADO'
  ]) {
    assert.equal(puedeCancelarPedidoCliente(estado), false);
  }
  assert.equal(puedeCancelarPedidoCliente('PENDIENTE_PAGO'), true);

  const pendiente = normalizarPedidoPublico(
    crearRespuestaPublica('PENDIENTE_REEMBOLSO')
  );
  const reembolsado = normalizarPedidoPublico(
    crearRespuestaPublica('REEMBOLSADO')
  );

  assert.equal(
    formatearEstadoPedido(pendiente.estado),
    'Solicitud de reembolso pendiente'
  );
  assert.equal(
    formatearEstadoPedido(reembolsado.estado),
    'Reembolso registrado por el personal'
  );
});

test('older public order responses remain compatible without exposing internal fields', () => {
  const pedido = normalizarPedidoPublico({
    id: 41,
    codigoCorto: 'ABC123',
    clienteOMesa: 'Mesa 4',
    estado: 'RECIBIDO',
    total: 50,
    detalles: [
      {
        id: 83,
        productoId: 7,
        productoNombre: 'Hamburguesa',
        cantidad: 2,
        precioUnitario: 25,
        subtotal: 50,
        notas: 'Sin cebolla'
      }
    ]
  });

  assert.deepEqual(pedido, {
    codigoCorto: 'ABC123',
    estado: 'RECIBIDO',
    total: 50,
    items: [
      {
        nombre: 'Hamburguesa',
        cantidad: 2,
        subtotal: 50
      }
    ]
  });
});

test('invalid order codes are rejected before making a request', async () => {
  let requestCount = 0;
  globalThis.fetch = async () => {
    requestCount += 1;
    return jsonResponse({});
  };

  for (const code of [
    '',
    'ABC1234',
    'AB-123',
    '12345G',
    '01AIOU1234',
    'ABCDEFGHIJK'
  ]) {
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
    [404, /No se encontró el recurso/],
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

test('HTTP errors distinguish validation, authentication, authorization, conflict and rate limit', async () => {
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

test('ambiguous order responses keep the idempotent attempt unresolved', () => {
  for (const status of [408, 409, 429, 500, null]) {
    assert.equal(esRechazoDefinitivoPedido(status), false);
  }
  for (const status of [400, 401, 403, 404, 422]) {
    assert.equal(esRechazoDefinitivoPedido(status), true);
  }
});

test('HTTP 429 parses Retry-After seconds and HTTP dates', async () => {
  globalThis.fetch = async () =>
    jsonResponse({}, 429, { 'Retry-After': '3' });
  await assert.rejects(
    apiService.getProductos(),
    error =>
      error.status === 429 &&
      error.retryAfterMs === 3000
  );

  const retryAt = Date.now() + 4000;
  globalThis.fetch = async () =>
    jsonResponse({}, 429, {
      'Retry-After': new Date(retryAt).toUTCString()
    });
  await assert.rejects(
    apiService.getProductos(),
    error =>
      error.status === 429 &&
      error.retryAfterMs > 0 &&
      error.retryAfterMs <= 4000
  );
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

test('create order sends the exact client contract and idempotency key', async () => {
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return jsonResponse({ codigoCorto: 'A8301F' });
  };

  await apiService.createPedido(
    {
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
    },
    idempotencyKey
  );

  assert.ok(request.url.endsWith('/pedidos'));
  assert.equal(request.options.headers['Idempotency-Key'], idempotencyKey);
  assert.deepEqual(JSON.parse(request.options.body), {
    clienteOMesa: 'Mesa 4',
    items: [{ productoId: 7, cantidad: 2, notas: '' }]
  });

  test('idempotent recovery remains trackable from old create to current public response', async () => {
    const requests = [];
    const respuestaAnterior = {
      id: 41,
      codigoCorto: 'ABC123',
      clienteOMesa: 'Mesa 4',
      estado: 'PENDIENTE_PAGO',
      total: 25,
      detalles: [
        {
          id: 83,
          productoId: 7,
          productoNombre: 'Hamburguesa',
          cantidad: 1,
          precioUnitario: 25,
          subtotal: 25,
          notas: ''
        }
      ]
    };
    const respuestaPublicaActual = {
      id: null,
      codigoCorto: 'ABC123',
      clienteOMesa: null,
      estado: 'PENDIENTE_PAGO',
      total: 25,
      fechaHora: '2026-12-02T18:00:00',
      detalles: [
        {
          id: null,
          productoId: null,
          productoNombre: 'Hamburguesa',
          cantidad: 1,
          precioUnitario: 25,
          subtotal: 25,
          notas: null
        }
      ]
    };
    globalThis.fetch = async (url, options) => {
      if (url.endsWith('/pedidos')) {
        requests.push({ url, options });
        return jsonResponse(respuestaAnterior);
      }
      return jsonResponse(respuestaPublicaActual);
    };
    const payload = {
      clienteOMesa: 'Mesa 4',
      items: [{ productoId: 7, cantidad: 1, notas: '' }]
    };

    const firstResponse = await apiService.createPedido(payload, idempotencyKey);
    const replayResponse = await apiService.createPedido(payload, idempotencyKey);
    const publicResponse = await apiService.getPedidoPorCodigo('ABC123');

    assert.equal(requests.length, 2);
    assert.deepEqual(
      requests.map(({ options }) => options.headers['Idempotency-Key']),
      [idempotencyKey, idempotencyKey]
    );
    assert.equal(requests[0].options.body, requests[1].options.body);
    assert.equal(normalizarPedidoPublico(firstResponse).codigoCorto, 'ABC123');
    assert.equal(normalizarPedidoPublico(replayResponse).codigoCorto, 'ABC123');
    assert.deepEqual(normalizarPedidoPublico(publicResponse).items, [
      { nombre: 'Hamburguesa', cantidad: 1, subtotal: 25 }
    ]);
    assert.equal(normalizarPedidoPublico(publicResponse).total, 25);
  });
});

test('secure key generation returns a UUID v4 and rejects missing keys before POST', async () => {
  const key = apiService.generarIdempotencyKey();
  assert.match(
    key,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  );

  let requestCount = 0;
  globalThis.fetch = async () => {
    requestCount += 1;
    return jsonResponse({});
  };
  assert.throws(
    () => apiService.createPedido({
      clienteOMesa: 'Mesa 4',
      items: [{ productoId: 7, cantidad: 1, notas: '' }]
    }),
    error => error.code === 'INVALID_IDEMPOTENCY_KEY'
  );
  assert.equal(requestCount, 0);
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
    }, idempotencyKey),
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

  const pedido =   await apiService.createPedido({
    clienteOMesa: 'Mesa 4',
    items: [{ productoId: 7, cantidad: 1, notas: '' }]
  }, idempotencyKey);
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
    }, idempotencyKey),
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
    }, idempotencyKey),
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
    }, idempotencyKey),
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
    }, idempotencyKey),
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

test('payment lookup uses an authenticated pedido-specific endpoint', async () => {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith('/auth/login')) {
      return jsonResponse({
        token: 'valid-token',
        rol: 'CAJERO'
      });
    }
    return jsonResponse({
      id: 21,
      pedidoId: 7,
      montoTotal: 20,
      estado: 'COMPLETADO'
    });
  };

  await apiService.login('caja@example.com', 'secret');
  const pago = await apiService.getPagoPorPedido(7);
  assert.ok(requests[1].url.endsWith('/pagos/pedido/7'));
  assert.equal(requests[1].options.headers.Authorization, 'Bearer valid-token');
  assert.equal(pago.estado, 'COMPLETADO');
});

test('payment lookup validates IDs and surfaces 404 without treating it as permission to charge', async () => {
  globalThis.fetch = async url => url.endsWith('/auth/login')
    ? jsonResponse({ token: 'valid-token', rol: 'CAJERO' })
    : jsonResponse({}, 404);
  assert.throws(
    () => apiService.getPagoPorPedido(0),
    /identificador del pedido/
  );
  await apiService.login('caja@example.com', 'secret');
  await assert.rejects(
    apiService.getPagoPorPedido(7),
    error => error.status === 404
  );
  assert.equal(
    resolverPagoNoEncontrado(
      [{ id: 7, estado: 'PENDIENTE_PAGO' }],
      7
    ).tipo,
    'sin_pago'
  );
  assert.equal(
    resolverPagoNoEncontrado([], 7).tipo,
    'pedido_no_encontrado'
  );
  assert.equal(
    resolverPagoNoEncontrado(
      [{ id: 7, estado: 'RECIBIDO' }],
      7
    ).tipo,
    'inconcluso'
  );
});

test('payment status formatter is available for every screen usage', () => {
  assert.equal(formatearEstadoPago('COMPLETADO'), 'Completado');
  assert.equal(formatearEstadoPago('REEMBOLSADO'), 'Reembolsado');
  assert.equal(formatearEstadoPago('CANCELADO'), 'Cancelado');
  assert.equal(formatearEstadoPago('SIN_REGISTRO'), 'Sin pago registrado');
  assert.equal(formatearEstadoPago('UNKNOWN'), 'No disponible');
});

test('payment DTO normalizer recognizes completed and refunded states only', () => {
  assert.equal(
    normalizarPago({
      id: 21,
      pedidoId: 7,
      montoTotal: '20.00',
      estado: 'COMPLETADO'
    }, 7).montoTotal,
    20
  );
  assert.equal(
    normalizarPago({
      id: 22,
      pedidoId: 7,
      montoTotal: 20,
      estado: 'REEMBOLSADO'
    }, 7).estado,
    'REEMBOLSADO'
  );
  assert.equal(
    normalizarPago({ id: 21, pedidoId: 8, estado: 'COMPLETADO' }, 7),
    null
  );
  assert.equal(
    normalizarPago({ id: 21, pedidoId: 7, estado: 'UNKNOWN' }, 7),
    null
  );
});

test('product availability uses the authenticated PATCH contract', async () => {
  let request;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/auth/login')) {
      return jsonResponse({
        token: 'valid-token',
        rol: 'ADMINISTRADOR'
      });
    }
    request = { url, options };
    return jsonResponse({ id: 3, disponible: false });
  };

  await apiService.login('admin@example.com', 'secret');
  await apiService.cambiarDisponibilidadProducto(3, false);
  assert.ok(request.url.endsWith('/productos/3/disponibilidad?disponible=false'));
  assert.equal(request.options.method, 'PATCH');
  assert.equal(request.options.headers.Authorization, 'Bearer valid-token');
});

test('sales summary requests the exact date URL with the Bearer token and returns all DTO fields', async () => {
  let request;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/auth/login')) {
      return jsonResponse({ token: 'admin-token', rol: 'ADMINISTRADOR' });
    }
    request = { url, options };
    return textResponse(JSON.stringify(resumenVentasEjemplo));
  };

  await apiService.login('admin@example.com', 'secret');
  const resumen = await apiService.getResumenVentas('2026-11-17');

  assert.equal(
    request.url,
    'https://easymenu-api-1nce.onrender.com/api/pagos/resumen?fecha=2026-11-17'
  );
  assert.equal(request.options.method, 'GET');
  assert.equal(request.options.headers.Authorization, 'Bearer admin-token');
  assert.deepEqual(resumen, resumenVentasEjemplo);
  assert.deepEqual(Object.keys(resumen), [
    'fecha',
    'cantidadCobrosRegistrados',
    'totalCobradoEfectivo',
    'totalCobradoTarjeta',
    'totalCobradoTransferencia',
    'totalBrutoVentas',
    'cantidadReembolsosRegistrados',
    'totalReembolsos',
    'totalNetoVentas'
  ]);
});

test('sales summary preserves BigDecimal JSON digits and accepts a zero-sales day', async () => {
  let body = JSON.stringify({
    ...resumenVentasEjemplo,
    cantidadCobrosRegistrados: 0,
    totalCobradoEfectivo: 0,
    totalCobradoTarjeta: 0,
    totalCobradoTransferencia: 0,
    totalBrutoVentas: 0,
    cantidadReembolsosRegistrados: 0,
    totalReembolsos: 0,
    totalNetoVentas: 0
  });
  globalThis.fetch = async (url) => {
    if (url.endsWith('/auth/login')) {
      return jsonResponse({ token: 'admin-token', rol: 'ADMINISTRADOR' });
    }
    return textResponse(body);
  };

  await apiService.login('admin@example.com', 'secret');
  const zeroSummary = await apiService.getResumenVentas('2026-11-17');
  assert.equal(zeroSummary.cantidadCobrosRegistrados, 0);
  assert.equal(zeroSummary.totalNetoVentas, '0');

  body =
    '{"fecha":"2026-11-17","cantidadCobrosRegistrados":9007199254740993,' +
    '"totalCobradoEfectivo":9007199254740993.1234,"totalCobradoTarjeta":0,' +
    '"totalCobradoTransferencia":0,"totalBrutoVentas":9007199254740993.1234,' +
    '"cantidadReembolsosRegistrados":0,"totalReembolsos":0,' +
    '"totalNetoVentas":9007199254740993.1234}';
  const exact = await apiService.getResumenVentas('2026-11-17');
  assert.equal(exact.cantidadCobrosRegistrados, '9007199254740993');
  assert.equal(exact.totalCobradoEfectivo, '9007199254740993.1234');
});

test('sales summary rejects invalid calendar dates before making a request', async () => {
  await autenticarAdminResumen();
  let summaryRequests = 0;
  globalThis.fetch = async () => {
    summaryRequests += 1;
    return textResponse(JSON.stringify(resumenVentasEjemplo));
  };

  for (const fecha of ['2026-02-29', '17-11-2026', '2026-13-01']) {
    assert.throws(
      () => apiService.getResumenVentas(fecha),
      error => error instanceof ApiError && error.code === 'INVALID_DATE'
    );
    assert.equal(fechaValida(fecha), false);
  }
  assert.equal(summaryRequests, 0);
  assert.equal(fechaValida('2024-02-29'), true);
});

test('sales summary reports 401 and 403 errors from the shared HTTP handler', async () => {
  let status = 401;
  globalThis.fetch = async (url) => url.endsWith('/auth/login')
    ? jsonResponse({ token: 'admin-token', rol: 'ADMINISTRADOR' })
    : textResponse('{}', status);
  await apiService.login('admin@example.com', 'secret');

  await assert.rejects(
    apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.status === 401
  );

  status = 403;
  await apiService.login('admin@example.com', 'secret');
  await assert.rejects(
    apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.status === 403
  );
});

test('sales summary maps 404, 429 Retry-After, and 500 responses', async () => {
  let status = 404;
  globalThis.fetch = async (url) => url.endsWith('/auth/login')
    ? jsonResponse({ token: 'admin-token', rol: 'ADMINISTRADOR' })
    : textResponse('{}', status, status === 429 ? { 'Retry-After': '9' } : {});
  await apiService.login('admin@example.com', 'secret');

  await assert.rejects(
    apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.status === 404
  );
  status = 429;
  await assert.rejects(
    apiService.getResumenVentas('2026-11-17'),
    error =>
      error instanceof ApiError &&
      error.status === 429 &&
      error.retryAfterMs === 9000
  );
  status = 500;
  await assert.rejects(
    apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.status === 500
  );
});

test('sales summary maps connection failures to the shared connection error', async () => {
  let summaryRequestCount = 0;
  globalThis.fetch = async (url) => {
    if (url.endsWith('/auth/login')) {
      return jsonResponse({ token: 'admin-token', rol: 'ADMINISTRADOR' });
    }
    summaryRequestCount += 1;
    throw new TypeError('Network unavailable');
  };
  await apiService.login('admin@example.com', 'secret');

  await assert.rejects(
    apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.code === 'CONNECTION_ERROR'
  );
  assert.equal(summaryRequestCount, 1);
});

test('sales summary rejects incomplete and malformed success responses', async () => {
  let body = JSON.stringify({
    ...resumenVentasEjemplo,
    totalNetoVentas: undefined
  });
  globalThis.fetch = async (url) => url.endsWith('/auth/login')
    ? jsonResponse({ token: 'admin-token', rol: 'ADMINISTRADOR' })
    : textResponse(body);
  await apiService.login('admin@example.com', 'secret');

  await assert.rejects(
    apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.code === 'INVALID_SALES_SUMMARY'
  );
  body = '{"fecha":';
  await assert.rejects(
    apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.code === 'INVALID_SUCCESS_RESPONSE'
  );
  body = JSON.stringify({
    ...resumenVentasEjemplo,
    totalNetoVentas: 'NaN'
  });
  await assert.rejects(
    apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.code === 'INVALID_SALES_SUMMARY'
  );
});

test('only an authenticated administrator can access the sales summary', async () => {
  assert.equal(puedeConsultarResumenVentas('ADMINISTRADOR'), true);
  assert.equal(puedeConsultarResumenVentas('CAJERO'), false);
  assert.equal(puedeConsultarResumenVentas('COCINA'), false);
  assert.equal(puedeConsultarResumenVentas(null), false);

  let requests = 0;
  let loginRole = 'CAJERO';
  globalThis.fetch = async (url) => {
    if (url.endsWith('/auth/login')) {
      return jsonResponse({
        token: 'staff-token',
        rol: loginRole
      });
    }
    requests += 1;
    return textResponse(JSON.stringify(resumenVentasEjemplo));
  };
  await apiService.login('caja@example.com', 'secret');
  assert.throws(
    () => apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.status === 403
  );
  assert.equal(requests, 0);

  await apiService.logout();
  loginRole = 'COCINA';
  await apiService.login('cocina@example.com', 'secret');
  assert.throws(
    () => apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.status === 403
  );
  assert.equal(requests, 0);

  await apiService.logout();
  await assert.rejects(
    apiService.getResumenVentas('2026-11-17'),
    error => error instanceof ApiError && error.code === 'AUTH_REQUIRED'
  );
  assert.equal(requests, 0);
});

test('sales summary money formatting avoids floating-point rounding and invalid display values', () => {
  assert.equal(formatearImporte('9007199254740993.125'), '$9,007,199,254,740,993.13');
  assert.equal(formatearImporte('0'), '$0.00');
  assert.equal(formatearImporte('-12.345'), '-$12.35');
  assert.equal(formatearImporte('not-a-number'), '—');
});

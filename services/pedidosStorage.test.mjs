import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const valores = new Map();
globalThis.__asyncStorageFailure = null;
globalThis.__asyncStorageMock = {
  getItem: async key => {
    if (globalThis.__asyncStorageFailure === 'getItem') {
      throw new Error('read failed');
    }
    return valores.get(key) ?? null;
  },
  setItem: async (key, value) => {
    if (globalThis.__asyncStorageFailure === 'setItem') {
      throw new Error('write failed');
    }
    valores.set(key, value);
  },
  removeItem: async key => {
    if (globalThis.__asyncStorageFailure === 'removeItem') {
      throw new Error('remove failed');
    }
    valores.delete(key);
  }
};

const utilsSource = await readFile(
  new URL('./pedidoUtils.js', import.meta.url),
  'utf8'
);
const utilsUrl = `data:text/javascript;base64,${Buffer.from(utilsSource).toString('base64')}`;
const recoverySource = await readFile(
  new URL('./pedidoRecovery.js', import.meta.url),
  'utf8'
);
const recoverySourceForTest = recoverySource.replace(
  "import { normalizarCodigoPedido } from './pedidoUtils';",
  `const { normalizarCodigoPedido } = await import('${utilsUrl}');`
);
const recoveryUrl = `data:text/javascript;base64,${Buffer.from(recoverySourceForTest).toString('base64')}`;
const { recuperarIntentoPedido } = await import(recoveryUrl);
const storageSource = await readFile(
  new URL('./pedidosStorage.js', import.meta.url),
  'utf8'
);
const storageSourceForTest = storageSource
  .replace(
    "import AsyncStorage from '@react-native-async-storage/async-storage';",
    'const AsyncStorage = globalThis.__asyncStorageMock;'
  )
  .replace(
    `import {
  normalizarHistorialPedidos,
  uuidV4Valido
} from './pedidoUtils';`,
    `const { normalizarHistorialPedidos, uuidV4Valido } = await import('${utilsUrl}');`
  );
const { pedidosStorage } = await import(
  `data:text/javascript;base64,${Buffer.from(storageSourceForTest).toString('base64')}`
);
const navigationSource = await readFile(
  new URL('./clientNavigation.js', import.meta.url),
  'utf8'
);
const navigationUrl = `data:text/javascript;base64,${Buffer.from(navigationSource).toString('base64')}`;
const { resolverNavegacionAtras } = await import(navigationUrl);

test.beforeEach(() => {
  valores.clear();
  globalThis.__asyncStorageFailure = null;
});

test('saving local history preserves all orders and removes unnecessary fields', async () => {
  const pedidos = Array.from({ length: 25 }, (_, index) => ({
    codigoCorto: `A${String(index).padStart(5, '0')}`,
    estado: 'RECIBIDO',
    total: 10,
    id: index + 1,
    clienteOMesa: 'Mesa privada',
    token: 'sensible'
  }));

  await pedidosStorage.guardarPedidos(pedidos);
  const guardados = JSON.parse(
    valores.get('@easymenu_pedidos_cliente')
  );

  assert.equal(guardados.length, 25);
  assert.deepEqual(guardados[0], {
    codigoCorto: 'A00000',
    estado: 'RECIBIDO',
    total: 10
  });
  assert.deepEqual(await pedidosStorage.obtenerPedidos(), guardados);
});

test('loading older local history keeps entries while normalizing null fields', async () => {
  const existentes = [
    { codigoCorto: 'A8301F', estado: 'LISTO', total: 15, id: 8 },
    { codigoCorto: null, estado: null, total: null, id: 9 }
  ];
  valores.set(
    '@easymenu_pedidos_cliente',
    JSON.stringify(existentes)
  );

  assert.deepEqual(await pedidosStorage.obtenerPedidos(), [
    {
      codigoCorto: 'A8301F',
      estado: 'LISTO',
      total: 15
    },
    {
      codigoCorto: '',
      estado: 'No disponible',
      total: null
    }
  ]);
});

test('a failed history read is surfaced instead of becoming an empty history', async () => {
  valores.set(
    '@easymenu_pedidos_cliente',
    JSON.stringify([{ codigoCorto: 'A8301F' }])
  );
  globalThis.__asyncStorageFailure = 'getItem';

  await assert.rejects(
    pedidosStorage.obtenerPedidos(),
    /read failed/
  );
  assert.equal(
    valores.get('@easymenu_pedidos_cliente'),
    JSON.stringify([{ codigoCorto: 'A8301F' }])
  );
});

test('a missing history is a legitimate empty history', async () => {
  assert.deepEqual(await pedidosStorage.obtenerPedidos(), []);
});

test('a failed history write is surfaced to its caller', async () => {
  const historialExistente = '[{"codigoCorto":"A8301F"}]';
  valores.set('@easymenu_pedidos_cliente', historialExistente);
  globalThis.__asyncStorageFailure = 'setItem';

  await assert.rejects(
    pedidosStorage.guardarPedidos([
      { codigoCorto: 'A8301F', estado: 'RECIBIDO' }
    ]),
    /write failed/
  );
  assert.equal(
    valores.get('@easymenu_pedidos_cliente'),
    historialExistente
  );
});

test('corrupt stored history is preserved and reported', async () => {
  valores.set('@easymenu_pedidos_cliente', '{not json');

  await assert.rejects(
    pedidosStorage.obtenerPedidos(),
    error => error.code === 'CORRUPT_ORDER_HISTORY'
  );
  assert.equal(
    valores.get('@easymenu_pedidos_cliente'),
    '{not json'
  );
});

test('pending payment IDs are persisted without creating duplicate records', async () => {
  await pedidosStorage.guardarPagoPendienteVerificacion(17);
  await pedidosStorage.guardarPagoPendienteVerificacion(17);

  assert.deepEqual(
    await pedidosStorage.obtenerPagosPendientesVerificacion(),
    [17]
  );
  await pedidosStorage.limpiarPagoPendienteVerificacion(17);
  assert.deepEqual(
    await pedidosStorage.obtenerPagosPendientesVerificacion(),
    []
  );
});

test('a pending order attempt stores only its status and optional tracking code', async () => {
  await pedidosStorage.guardarIntentoPedidoPendiente({
    estado: 'ACEPTADO_CON_CODIGO',
    codigoCorto: 'A8301F',
    clienteOMesa: 'Mesa privada'
  });

  assert.deepEqual(
    await pedidosStorage.obtenerIntentoPedidoPendiente(),
    {
      estado: 'ACEPTADO_CON_CODIGO',
      codigoCorto: 'A8301F'
    }
  );
  assert.equal(
    valores.get('@easymenu_intento_pedido_pendiente'),
    '{"estado":"ACEPTADO_CON_CODIGO","codigoCorto":"A8301F"}'
  );
});

test('a pending idempotent order keeps its UUID and immutable payload across reloads', async () => {
  const payload = {
    clienteOMesa: 'Mesa 4',
    items: [{ productoId: 7, cantidad: 2, notas: '' }]
  };
  await pedidosStorage.guardarIntentoPedidoPendiente({
    estado: 'RESULTADO_DESCONOCIDO',
    codigoCorto: '',
    idempotencyKey: '123e4567-e89b-42d3-a456-426614174000',
    payload
  });
  payload.items[0].cantidad = 99;

  const reload = await pedidosStorage.obtenerIntentoPedidoPendiente();
  assert.equal(
    reload.idempotencyKey,
    '123e4567-e89b-42d3-a456-426614174000'
  );
  assert.deepEqual(reload.payload, {
    clienteOMesa: 'Mesa 4',
    items: [{ productoId: 7, cantidad: 2, notas: '' }]
  });
  assert.match(
    reload.idempotencyKey,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  );
});

test('reopening recovers an ambiguous order attempt from storage unchanged', async () => {
  const intentoGuardado = {
    estado: 'RESULTADO_DESCONOCIDO',
    codigoCorto: '',
    idempotencyKey: '123e4567-e89b-42d3-a456-426614174000',
    payload: {
      clienteOMesa: 'Mesa 4',
      items: [{ productoId: 7, cantidad: 2, notas: '' }]
    }
  };
  await pedidosStorage.guardarIntentoPedidoPendiente(intentoGuardado);

  const recuperado = await recuperarIntentoPedido(pedidosStorage);

  assert.deepEqual(recuperado, {
    intento: intentoGuardado,
    pedido: null
  });
  assert.deepEqual(
    await pedidosStorage.obtenerIntentoPedidoPendiente(),
    intentoGuardado
  );
});

test('returning from an ambiguous confirmation keeps its stored idempotent attempt', async () => {
  const intentoGuardado = {
    estado: 'RESULTADO_DESCONOCIDO',
    codigoCorto: '',
    idempotencyKey: '123e4567-e89b-42d3-a456-426614174000',
    payload: {
      clienteOMesa: 'Mesa 4',
      items: [{ productoId: 7, cantidad: 2, notas: '' }]
    }
  };
  await pedidosStorage.guardarIntentoPedidoPendiente(intentoGuardado);

  const navegacion = resolverNavegacionAtras(
    'confirmarPedido',
    ['clienteMenu'],
    false
  );

  assert.equal(navegacion.destino, 'clienteMenu');
  assert.deepEqual(
    await pedidosStorage.obtenerIntentoPedidoPendiente(),
    intentoGuardado
  );
});

test('a confirmed attempt remains recoverable when saving order history fails', async () => {
  const intentoConfirmado = {
    estado: 'ACEPTADO_CON_CODIGO',
    codigoCorto: 'A8301F',
    idempotencyKey: '123e4567-e89b-42d3-a456-426614174000',
    payload: {
      clienteOMesa: 'Mesa 4',
      items: [{ productoId: 7, cantidad: 2, notas: '' }]
    }
  };
  await pedidosStorage.guardarIntentoPedidoPendiente(intentoConfirmado);
  globalThis.__asyncStorageFailure = 'setItem';

  await assert.rejects(
    pedidosStorage.guardarPedidos([
      { codigoCorto: 'A8301F', estado: 'PENDIENTE_PAGO', total: 20 }
    ]),
    /write failed/
  );
  globalThis.__asyncStorageFailure = null;

  assert.deepEqual(
    await pedidosStorage.obtenerIntentoPedidoPendiente(),
    intentoConfirmado
  );
});

test('Retry-After for payment operations persists and can be removed', async () => {
  const retryAt = Date.now() + 5000;
  await pedidosStorage.guardarRetryAtPago(17, retryAt);
  assert.deepEqual(await pedidosStorage.obtenerRetryAtPagos(), {
    17: retryAt
  });
  await pedidosStorage.limpiarRetryAtPago(17);
  assert.deepEqual(await pedidosStorage.obtenerRetryAtPagos(), {});
});

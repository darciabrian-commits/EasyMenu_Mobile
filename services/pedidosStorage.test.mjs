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
    "import { normalizarHistorialPedidos } from './pedidoUtils';",
    `const { normalizarHistorialPedidos } = await import('${utilsUrl}');`
  );
const { pedidosStorage } = await import(
  `data:text/javascript;base64,${Buffer.from(storageSourceForTest).toString('base64')}`
);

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

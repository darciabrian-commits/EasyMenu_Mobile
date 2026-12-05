import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(
  new URL('./clientNavigation.js', import.meta.url),
  'utf8'
);
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { resolverNavegacionAtras } = await import(moduleUrl);

test('Android back follows the client purchase flow', () => {
  assert.deepEqual(
    resolverNavegacionAtras('clienteMenu', ['bienvenida']),
    {
      handled: true,
      destino: 'bienvenida',
      historial: []
    }
  );
  assert.deepEqual(
    resolverNavegacionAtras('carrito', ['bienvenida', 'clienteMenu']),
    {
      handled: true,
      destino: 'clienteMenu',
      historial: ['bienvenida']
    }
  );
  assert.deepEqual(
    resolverNavegacionAtras('confirmarPedido', [
      'bienvenida',
      'clienteMenu',
      'carrito'
    ]),
    {
      handled: true,
      destino: 'carrito',
      historial: ['bienvenida', 'clienteMenu']
    }
  );
});

test('order history and tracking return to their actual origin', () => {
  assert.equal(
    resolverNavegacionAtras('misPedidos', ['bienvenida']).destino,
    'bienvenida'
  );
  assert.equal(
    resolverNavegacionAtras('pedidoConfirmado', [
      'bienvenida',
      'misPedidos'
    ]).destino,
    'misPedidos'
  );
});

test('back during order submission is consumed without changing navigation history', () => {
  const historial = ['bienvenida', 'clienteMenu', 'carrito'];

  for (const pantalla of ['confirmarPedido', 'pedidoConfirmado']) {
    assert.deepEqual(
      resolverNavegacionAtras(pantalla, historial, true),
      {
        handled: true,
        destino: null,
        historial
      }
    );
  }
  assert.deepEqual(historial, ['bienvenida', 'clienteMenu', 'carrito']);
});

test('back after an ambiguous response returns to its origin without altering route history', () => {
  const historial = ['bienvenida', 'clienteMenu'];

  assert.deepEqual(
    resolverNavegacionAtras('confirmarPedido', historial, false),
    {
      handled: true,
      destino: 'clienteMenu',
      historial: ['bienvenida']
    }
  );
  assert.deepEqual(historial, ['bienvenida', 'clienteMenu']);
});

test('welcome leaves Android back to the operating system', () => {
  assert.equal(
    resolverNavegacionAtras('bienvenida', []).handled,
    false
  );
});

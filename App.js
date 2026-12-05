import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  ScrollView,
  TextInput,
  Platform,
  BackHandler,
  KeyboardAvoidingView,
  StatusBar
} from 'react-native';

import BienvenidaScreen from './components/BienvenidaScreen';
import ClienteMenuScreen from './components/ClienteMenuScreen';
import CarritoScreen from './components/CarritoScreen';
import ConfirmarPedidoScreen from './components/ConfirmarPedidoScreen';

import { apiService, ApiError } from './services/api';
import { pedidosStorage } from './services/pedidosStorage';
import {
  normalizarCodigoPedido,
  formatearEstadoPedido,
  puedeCancelarPedidoCliente,
  normalizarHistorialPedidos,
  normalizarPedidoPublico
} from './services/pedidoUtils';
import { recuperarIntentoPedido } from './services/pedidoRecovery';
import { resolverNavegacionAtras } from './services/clientNavigation';

// Alertas compatibles con Expo Web y con Android/iOS.
const mostrarAlerta = (titulo, mensaje, botones) => {
  if (Platform.OS !== 'web') {
    Alert.alert(titulo, mensaje, botones);
    return;
  }

  const texto = mensaje ? `${titulo}\n\n${mensaje}` : titulo;

  if (Array.isArray(botones) && botones.length > 0) {
    const confirmado =
      typeof globalThis.confirm === 'function'
        ? globalThis.confirm(texto)
        : false;

    const botonSeleccionado = confirmado
      ? (
          botones.find(boton => boton.style === 'destructive') ||
          botones.find(boton => boton.style !== 'cancel') ||
          botones[botones.length - 1]
        )
      : botones.find(boton => boton.style === 'cancel');

    botonSeleccionado?.onPress?.();
    return;
  }

  if (typeof globalThis.alert === 'function') {
    globalThis.alert(texto);
  }
};

export default function App() {
  const [screen, setScreen] = useState('bienvenida');
  const navigationHistoryRef = useRef([]);
  const navigationRevisionRef = useRef(0);
  const pedidoEnviandoRef = useRef(false);
  const [pedidoEnviando, setPedidoEnviando] = useState(false);

  const [carrito, setCarrito] = useState([]);

  const [pedidosCliente, setPedidosCliente] = useState([]);
  const pedidosClienteRef = useRef([]);

  const [pedidoSeleccionado, setPedidoSeleccionado] =
    useState(null);

  const [cargandoPedido, setCargandoPedido] =
    useState(false);

  const [pedidoRecienCreado, setPedidoRecienCreado] =
    useState(false);

  const [estadoStorage, setEstadoStorage] =
    useState('cargando');

  const [intentoPedidoPendiente, setIntentoPedidoPendiente] =
    useState(null);

  const intentoPedidoPendienteRef = useRef(null);

  const [codigoConsulta, setCodigoConsulta] = useState('');
  const [buscandoCodigo, setBuscandoCodigo] = useState(false);

  const pedidoConsultaEnCurso = useRef(false);

  const establecerIntentoPedidoPendiente = (intento) => {
    intentoPedidoPendienteRef.current = intento;
    setIntentoPedidoPendiente(intento);
  };

  const navegarA = (destino) => {
    navigationRevisionRef.current += 1;
    navigationHistoryRef.current = [
      ...navigationHistoryRef.current,
      screen
    ];
    setScreen(destino);
  };

  const reiniciarEn = (destino, pantallaAnterior = null) => {
    navigationRevisionRef.current += 1;
    navigationHistoryRef.current = pantallaAnterior
      ? [pantallaAnterior]
      : [];
    setScreen(destino);
  };

  const navegarAtras = useCallback(() => {
    const resultado = resolverNavegacionAtras(
      screen,
      navigationHistoryRef.current,
      pedidoEnviandoRef.current
    );

    if (!resultado.handled) {
      return false;
    }

    navigationHistoryRef.current = resultado.historial;
    if (resultado.destino) {
      navigationRevisionRef.current += 1;
      setScreen(resultado.destino);
    }
    return true;
  }, [screen]);

  const abrirMisPedidos = () => navegarA('misPedidos');

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      navegarAtras
    );
    return () => subscription.remove();
  }, [navegarAtras]);

  // =========================
  // CARGAR PEDIDOS GUARDADOS
  // =========================

  useEffect(() => {
    const cargarPedidosGuardados = async () => {
      let historialLeido = false;

      try {
        const guardados =
          await pedidosStorage.obtenerPedidos();

        const historial = normalizarHistorialPedidos(guardados);

        pedidosClienteRef.current = historial;
        setPedidosCliente(historial);

        historialLeido = true;

      } catch (error) {
        mostrarAlerta(
          'No se pudo leer el historial',
          'No se modificaron los datos guardados. El historial local no estará disponible durante esta sesión.'
        );
      }

      try {
        const { intento, pedido } = await recuperarIntentoPedido(
          pedidosStorage
        );

        if (intento) {
          establecerIntentoPedidoPendiente(intento);

          if (pedido) {
            setPedidoSeleccionado(pedido);
            setPedidoRecienCreado(true);
            navigationHistoryRef.current = ['clienteMenu'];
            navigationRevisionRef.current += 1;
            setScreen('pedidoConfirmado');
          } else {
            mostrarAlerta(
              'Pedido pendiente de verificación',
              'Se encontró un intento anterior sin resultado confirmado. No vuelvas a enviarlo; consulta con el personal antes de realizar otro pedido.'
            );
          }
        }

      } catch (error) {
        establecerIntentoPedidoPendiente({
          estado: 'RESULTADO_DESCONOCIDO',
          codigoCorto: ''
        });

        mostrarAlerta(
          'Pedido pendiente de verificación',
          'No se pudo leer el intento guardado. No vuelvas a enviar el pedido; consulta con el personal antes de intentarlo de nuevo.'
        );
      }

      setEstadoStorage(historialLeido ? 'listo' : 'error');
    };

    cargarPedidosGuardados();
  }, []);

  // =========================
  // ACTUALIZAR PEDIDO EN LISTA
  // =========================

  const actualizarPedidoEnLista = async (
    pedidoActualizado
  ) => {
    const pedidoLocal = normalizarPedidoPublico(pedidoActualizado);

    if (!pedidoLocal?.codigoCorto) {
      return false;
    }

    const lista = Array.isArray(pedidosClienteRef.current)
      ? [...pedidosClienteRef.current]
      : [];

    const indice = lista.findIndex(pedido =>
      normalizarCodigoPedido(pedido.codigoCorto) ===
      pedidoLocal.codigoCorto
    );

    if (indice >= 0) {
      lista[indice] = pedidoLocal;
    } else {
      lista.push(pedidoLocal);
    }

    const historial = normalizarHistorialPedidos(lista);

    pedidosClienteRef.current = historial;
    setPedidosCliente(historial);

    if (estadoStorage !== 'listo') {
      mostrarAlerta(
        'No se pudo guardar el historial',
        'El pedido sigue disponible en pantalla, pero no se pudo confirmar la lectura del historial local. No se sobrescribieron los datos existentes.'
      );

      return false;
    }

    try {
      await pedidosStorage.guardarPedidos(historial);
      return true;

    } catch (error) {
      mostrarAlerta(
        'No se pudo guardar el historial',
        'Conserva el código del pedido para consultarlo; no fue posible guardarlo en el historial local.'
      );

      return false;
    }
  };

  // =========================
  // INICIAR INTENTO DE PEDIDO
  // =========================

  const iniciarIntentoPedido = async (payload) => {
    if (estadoStorage !== 'listo') {
      throw new Error(
        'No se pudo verificar el almacenamiento local. No se enviará el pedido para evitar perder información.'
      );
    }

    if (intentoPedidoPendienteRef.current) {
      throw new Error(
        'Hay un pedido anterior pendiente de verificación. Consulta con el personal antes de enviar otro.'
      );
    }

    const payloadInmutable = JSON.parse(JSON.stringify(payload));

    const intento = {
      estado: 'EN_CURSO',
      codigoCorto: '',
      idempotencyKey: apiService.generarIdempotencyKey(),
      payload: payloadInmutable
    };

    await pedidosStorage.guardarIntentoPedidoPendiente(intento);

    establecerIntentoPedidoPendiente(intento);

    return intento;
  };

  // =========================
  // PREPARAR REINTENTO
  // =========================

  const prepararReintentoPedido = async () => {
    const intento = intentoPedidoPendienteRef.current;

    if (
      !intento?.idempotencyKey ||
      !intento?.payload
    ) {
      throw new Error(
        'El intento anterior no tiene una clave y contenido recuperables. Confirma su estado con el personal antes de crear otro pedido.'
      );
    }

    if (
      Number.isSafeInteger(intento.retryAt) &&
      intento.retryAt > Date.now()
    ) {
      throw new ApiError(
        'Espera el tiempo indicado por el servidor antes de reintentar.',
        429,
        'RETRY_AFTER',
        intento.retryAt - Date.now()
      );
    }

    const actualizado = {
      ...intento,
      estado: 'EN_CURSO'
    };

    await pedidosStorage.guardarIntentoPedidoPendiente(actualizado);

    establecerIntentoPedidoPendiente(actualizado);

    return actualizado;
  };

  // =========================
  // ACTUALIZAR INTENTO
  // =========================

  const actualizarIntentoPedido = async (cambios) => {
    const previo = intentoPedidoPendienteRef.current;

    if (!previo) {
      return false;
    }

    const intento = {
      ...previo,
      ...cambios
    };

    establecerIntentoPedidoPendiente(intento);

    try {
      await pedidosStorage.guardarIntentoPedidoPendiente(intento);
      return true;

    } catch (error) {
      mostrarAlerta(
        'Pedido pendiente de verificación',
        'No se pudo guardar el estado del intento. No vuelvas a enviar el pedido; consulta con el personal.'
      );

      return false;
    }
  };

  // =========================
  // RESOLVER INTENTO
  // =========================

  const resolverIntentoPedido = async () => {
    try {
      await pedidosStorage.limpiarIntentoPedidoPendiente();

      establecerIntentoPedidoPendiente(null);

      return true;

    } catch (error) {
      mostrarAlerta(
        'Pedido pendiente de verificación',
        'No se pudo actualizar el registro local del intento. No envíes otro pedido hasta consultar con el personal.'
      );

      return false;
    }
  };

  // =========================
  // CONSULTAR PEDIDO REAL
  // =========================

  const consultarPedido = async (pedido) => {
    const codigo = normalizarCodigoPedido(pedido?.codigoCorto);

    if (!codigo) {
      mostrarAlerta(
        'Código no válido',
        'El código debe tener 6 o 10 caracteres alfanuméricos.'
      );

      return pedido;
    }

    if (pedidoConsultaEnCurso.current) {
      return pedido;
    }

    try {
      pedidoConsultaEnCurso.current = true;
      setCargandoPedido(true);

      const respuesta =
        await apiService.getPedidoPorCodigo(codigo);

      const actualizado = normalizarPedidoPublico(
        respuesta,
        codigo
      );

      if (!actualizado) {
        throw new ApiError(
          'La API devolvió una respuesta de pedido no válida.',
          null,
          'INVALID_ORDER_RESPONSE'
        );
      }

      setPedidoSeleccionado(actualizado);

      const historialGuardado = await actualizarPedidoEnLista(
        actualizado
      );

      if (
        historialGuardado &&
        intentoPedidoPendiente?.estado === 'ACEPTADO_CON_CODIGO' &&
        intentoPedidoPendiente.codigoCorto === codigo
      ) {
        await resolverIntentoPedido();
      }

      return actualizado;

    } catch (error) {
      mostrarAlerta(
        error?.status === 404
          ? 'Pedido no encontrado'
          : error?.status === 429
            ? 'Demasiadas consultas'
            : 'No se pudo actualizar',
        error?.message ||
          'No fue posible consultar el estado del pedido.'
      );

      return pedido;

    } finally {
      pedidoConsultaEnCurso.current = false;
      setCargandoPedido(false);
    }
  };

  // =========================
  // ABRIR PEDIDO CLIENTE
  // =========================

  const abrirPedido = async (pedido) => {
    setPedidoSeleccionado(pedido);

    setPedidoRecienCreado(false);

    navegarA('pedidoConfirmado');

    await consultarPedido(pedido);
  };

  // =========================
  // REFRESCAR PEDIDO
  // =========================

  const refrescarPedidoSeleccionado = async () => {
    if (!pedidoSeleccionado) {
      return;
    }

    await consultarPedido(pedidoSeleccionado);
  };

  // =========================
  // BUSCAR PEDIDO POR CÓDIGO
  // =========================

  const buscarPedidoPorCodigo = async () => {
    const codigo = normalizarCodigoPedido(codigoConsulta);

    if (!codigo) {
      mostrarAlerta(
        'Código no válido',
        'Ingresa un código de 6 o 10 caracteres alfanuméricos.'
      );

      return;
    }

    if (pedidoConsultaEnCurso.current) {
      return;
    }

    const revisionNavegacion = navigationRevisionRef.current;
    try {
      pedidoConsultaEnCurso.current = true;
      setBuscandoCodigo(true);

      const respuesta =
        await apiService.getPedidoPorCodigo(codigo);

      const pedido = normalizarPedidoPublico(respuesta, codigo);

      if (!pedido) {
        throw new ApiError(
          'La API devolvió una respuesta de pedido no válida.',
          null,
          'INVALID_ORDER_RESPONSE'
        );
      }

      const historialGuardado =
        await actualizarPedidoEnLista(pedido);

      if (
        historialGuardado &&
        intentoPedidoPendiente?.estado === 'ACEPTADO_CON_CODIGO' &&
        intentoPedidoPendiente.codigoCorto === codigo
      ) {
        await resolverIntentoPedido();
      }

      if (revisionNavegacion === navigationRevisionRef.current) {
        setPedidoSeleccionado(pedido);
        setPedidoRecienCreado(false);
        navegarA('pedidoConfirmado');
      }

    } catch (error) {
      mostrarAlerta(
        error?.status === 404
          ? 'Pedido no encontrado'
          : error?.status === 429
            ? 'Demasiadas consultas'
            : 'No se pudo consultar el pedido',
        error?.message ||
          'Verifica el código e inténtalo nuevamente.'
      );

    } finally {
      pedidoConsultaEnCurso.current = false;
      setBuscandoCodigo(false);
    }
  };

  // =========================
  // CANCELAR PEDIDO CLIENTE
  // =========================

  const cancelarPedidoSeleccionado = () => {
    if (!pedidoSeleccionado) {
      return;
    }

    if (!puedeCancelarPedidoCliente(pedidoSeleccionado.estado)) {
      mostrarAlerta(
        'No se puede cancelar',
        'Este pedido ya no está pendiente de pago.'
      );

      return;
    }

    mostrarAlerta(
      'Cancelar pedido',
      `¿Deseas cancelar el pedido ${pedidoSeleccionado.codigoCorto}?`,
      [
        {
          text: 'No',
          style: 'cancel'
        },
        {
          text: 'Sí, cancelar',
          style: 'destructive',

          onPress: async () => {
            let cancelacionEnviada = false;

            try {
              setCargandoPedido(true);

              await apiService.cancelarPedidoPorCodigo(
                pedidoSeleccionado.codigoCorto
              );

              cancelacionEnviada = true;

              const respuesta =
                await apiService.getPedidoPorCodigo(
                  pedidoSeleccionado.codigoCorto
                );

              const actualizado = normalizarPedidoPublico(
                respuesta,
                pedidoSeleccionado.codigoCorto
              );

              if (!actualizado) {
                mostrarAlerta(
                  'Cancelación enviada',
                  'La solicitud se envió, pero no se pudo consultar el estado actualizado. Usa “Actualizar estado” más tarde.'
                );

                return;
              }

              setPedidoSeleccionado(actualizado);

              await actualizarPedidoEnLista(actualizado);

              mostrarAlerta(
                'Pedido cancelado',
                'El pedido fue cancelado correctamente.'
              );

            } catch (error) {
              if (!cancelacionEnviada && error?.status === 404) {
                try {
                  const respuesta = await apiService.getPedidoPorCodigo(
                    pedidoSeleccionado.codigoCorto
                  );
                  const actualizado = normalizarPedidoPublico(
                    respuesta,
                    pedidoSeleccionado.codigoCorto
                  );

                  if (actualizado) {
                    setPedidoSeleccionado(actualizado);
                    await actualizarPedidoEnLista(actualizado);
                    mostrarAlerta(
                      actualizado.estado === 'CANCELADO'
                        ? 'Pedido cancelado'
                        : 'Estado actualizado',
                      actualizado.estado === 'CANCELADO'
                        ? 'El pedido ya estaba cancelado.'
                        : `El pedido cambió a “${formatearEstadoPedido(actualizado.estado)}” y ya no se puede cancelar.`
                    );
                    return;
                  }
                } catch (consultaError) {
                  mostrarAlerta(
                    'No se pudo actualizar el estado',
                    consultaError?.message ||
                      'Vuelve a consultar el pedido por su código.'
                  );
                  return;
                }
              }

              mostrarAlerta(
                cancelacionEnviada
                  ? 'Cancelación enviada'
                  : error?.status === 404
                    ? 'Pedido no encontrado'
                    : error?.status === 429
                      ? 'Demasiadas consultas'
                      : 'No se pudo cancelar el pedido',
                cancelacionEnviada
                  ? 'La solicitud se envió, pero no se pudo consultar el nuevo estado. Usa “Actualizar estado” más tarde.'
                  : error?.message ||
                    'No fue posible cancelar el pedido.'
              );

            } finally {
              setCargandoPedido(false);
            }
          }
        }
      ]
    );
  };

  // =========================
  // BIENVENIDA
  // =========================

  if (screen === 'bienvenida') {
    return (
      <BienvenidaScreen
        onClient={() => navegarA('clienteMenu')}
        onTrackOrder={abrirMisPedidos}
      />
    );
  }

  // =========================
  // MENÚ CLIENTE
  // =========================

  if (screen === 'clienteMenu') {
    return (
      <ClienteMenuScreen
        carrito={carrito}
        setCarrito={setCarrito}
        pedidosCliente={pedidosCliente}
        intentoPedidoPendiente={intentoPedidoPendiente}

        onBack={navegarAtras}

        onOpenCart={() => navegarA('carrito')}

        onViewOrders={abrirMisPedidos}

        onReanudarPedidoPendiente={() => navegarA('confirmarPedido')}
      />
    );
  }

  // =========================
  // CARRITO
  // =========================

  if (screen === 'carrito') {
    return (
      <CarritoScreen
        carrito={carrito}
        setCarrito={setCarrito}

        onBack={navegarAtras}
        onExplorarMenu={() => reiniciarEn('clienteMenu')}

        onContinuar={() => {
          if (intentoPedidoPendiente) {
            mostrarAlerta(
              'Pedido pendiente de verificación',
              'Consulta con el personal antes de enviar otro pedido.'
            );

            return;
          }

          navegarA('confirmarPedido');
        }}
      />
    );
  }

  // =========================
  // CONFIRMAR PEDIDO
  // =========================

  if (screen === 'confirmarPedido') {
    return (
      <ConfirmarPedidoScreen
        carrito={carrito}
        intentoPendiente={intentoPedidoPendiente}
        onIniciarPedido={iniciarIntentoPedido}
        onPrepararReintento={prepararReintentoPedido}

        onResultadoPedidoDesconocido={(error) => {
          const es429 = error?.status === 429;

          return actualizarIntentoPedido({
            estado: es429
              ? 'ESPERANDO_REINTENTO'
              : 'RESULTADO_DESCONOCIDO',

            retryAt: es429 && Number.isFinite(error?.retryAfterMs)
              ? Date.now() + error.retryAfterMs
              : undefined,

            error: error?.code || ''
          });
        }}

        onPedidoRechazado={resolverIntentoPedido}

        onBack={navegarAtras}
        onPedidoEnviandoChange={(enviando) => {
          pedidoEnviandoRef.current = enviando;
          setPedidoEnviando(enviando);
        }}

        onPedidoCreado={async (pedido) => {
          const pedidoPublico =
            normalizarPedidoPublico(pedido);

          const codigoPedido = normalizarCodigoPedido(
            pedidoPublico?.codigoCorto
          );

          const pedidoSeguimiento = codigoPedido
            ? {
                ...pedidoPublico,
                codigoCorto: codigoPedido
              }
            : pedidoPublico;

          setPedidoSeleccionado(pedidoSeguimiento);

          setPedidoRecienCreado(true);

          navigationHistoryRef.current = ['clienteMenu'];
          navigationRevisionRef.current += 1;
          setScreen('pedidoConfirmado');

          if (!codigoPedido) {
            await actualizarIntentoPedido({
              estado: 'ACEPTADO_SIN_CODIGO',
              codigoCorto: ''
            });

            mostrarAlerta(
              'Pedido enviado',
              'La API aceptó la solicitud, pero no devolvió un código de seguimiento válido. No vuelvas a enviar el pedido; contacta al personal para confirmar su estado.'
            );

            return;
          }

          await actualizarIntentoPedido({
            estado: 'ACEPTADO_CON_CODIGO',
            codigoCorto: codigoPedido,
            retryAt: undefined
          });

          const historialGuardado =
            await actualizarPedidoEnLista(pedidoSeguimiento);

          const intentoResuelto = historialGuardado
            ? await resolverIntentoPedido()
            : false;

          if (historialGuardado && intentoResuelto) {
            setCarrito([]);
          }

          await consultarPedido(pedidoSeguimiento);
        }}
      />
    );
  }

  // =========================
  // DETALLE PEDIDO CLIENTE
  // =========================

  if (screen === 'pedidoConfirmado') {
    return (
      <ScrollView
        contentContainerStyle={styles.detailContainer}
      >
        <Text style={styles.title}>
          {pedidoRecienCreado
            ? 'Pedido enviado ✅'
            : 'Detalle del pedido'}
        </Text>

        {cargandoPedido && (
          <View style={styles.loadingBox}>
            <ActivityIndicator
              size="small"
              color="#8A4300"
            />

            <Text style={styles.loadingText}>
              Actualizando pedido...
            </Text>
          </View>
        )}

        <View style={styles.detailCard}>
          <Text style={styles.detailLabel}>
            Código
          </Text>

          <Text
            style={styles.code}
            selectable
            accessibilityLabel={`Código de seguimiento ${pedidoSeleccionado?.codigoCorto || 'no disponible'}`}
            accessibilityHint="Mantén pulsado para seleccionar y copiar el código."
          >
            {pedidoSeleccionado?.codigoCorto || '---'}
          </Text>
          {normalizarCodigoPedido(pedidoSeleccionado?.codigoCorto) && (
            <Text style={styles.copyHint}>
              Mantén pulsado el código para seleccionarlo y copiarlo.
            </Text>
          )}

          <Text style={styles.detailLabel}>
            Estado
          </Text>

          <Text style={styles.status}>
            {formatearEstadoPedido(pedidoSeleccionado?.estado)}
          </Text>

          <Text style={styles.detailLabel}>
            Total
          </Text>

          <Text style={styles.total}>
            {Number.isFinite(pedidoSeleccionado?.total)
              ? `$${pedidoSeleccionado.total.toFixed(2)}`
              : 'No disponible'}
          </Text>
        </View>

        <View style={styles.detailCard}>
          <Text style={styles.detailLabel}>
            Productos
          </Text>

          {Array.isArray(pedidoSeleccionado?.items) &&
          pedidoSeleccionado.items.length > 0 ? (
            pedidoSeleccionado.items.map((item, index) => (
              <Text
                key={`${item.nombre}-${index}`}
                style={styles.productoPedido}
              >
                {item.nombre}
                {item.cantidad ? ` × ${item.cantidad}` : ''}
              </Text>
            ))
          ) : (
            <Text style={styles.productoPedido}>
              La API no devolvió el detalle de productos.
            </Text>
          )}
        </View>

        {pedidoRecienCreado &&
          !normalizarCodigoPedido(pedidoSeleccionado?.codigoCorto) && (
            <Text style={styles.pendingOrderMessage}>
              El servidor aceptó la solicitud, pero no confirmó un código
              válido. No vuelvas a enviar el pedido; consulta con el personal
              para verificarlo.
            </Text>
          )}

        {normalizarCodigoPedido(pedidoSeleccionado?.codigoCorto) && (
          <TouchableOpacity
            style={styles.refreshBtn}
            onPress={refrescarPedidoSeleccionado}
            disabled={cargandoPedido || pedidoEnviando}
            accessibilityRole="button"
            accessibilityLabel="Actualizar estado del pedido"
          >
            <Text style={[styles.txt, styles.orangeButtonText]}>
              Actualizar estado
            </Text>
          </TouchableOpacity>
        )}

        {puedeCancelarPedidoCliente(pedidoSeleccionado?.estado) && (
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={cancelarPedidoSeleccionado}
            disabled={cargandoPedido || pedidoEnviando}
            accessibilityRole="button"
            accessibilityLabel="Cancelar pedido"
          >
            <Text style={styles.txt}>
              Cancelar pedido
            </Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.btn}
          onPress={() => {
            setPedidoRecienCreado(false);
            reiniciarEn('clienteMenu');
          }}
          disabled={pedidoEnviando}
          accessibilityRole="button"
        >
          <Text style={[styles.txt, styles.orangeButtonText]}>
            Volver al menú
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.darkBtn}
          onPress={() => {
            setPedidoRecienCreado(false);
            abrirMisPedidos();
          }}
          disabled={pedidoEnviando}
          accessibilityRole="button"
        >
          <Text style={styles.txt}>
            Ver mis pedidos
          </Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  // =========================
  // MIS PEDIDOS CLIENTE
  // =========================

  if (screen === 'misPedidos') {
    return (
      <KeyboardAvoidingView
        style={styles.keyboardAvoiding}
        behavior={Platform.OS === 'android' ? 'height' : 'padding'}
      >
        <ScrollView
          contentContainerStyle={styles.ordersContainer}
          keyboardShouldPersistTaps="handled"
        >
        <Text style={styles.title}>
          Mis pedidos
        </Text>

        <Text style={styles.lookupLabel}>
          Consulta un pedido con su código
        </Text>

        <View style={styles.lookupRow}>
          <TextInput
            style={styles.lookupInput}
            placeholder="Código de 6 o 10 caracteres"
            placeholderTextColor="#999"
            value={codigoConsulta}
            onChangeText={setCodigoConsulta}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={10}
            editable={!buscandoCodigo}
            returnKeyType="search"
            accessibilityLabel="Código del pedido"
            onSubmitEditing={buscarPedidoPorCodigo}
          />

          <TouchableOpacity
            style={styles.lookupButton}
            onPress={buscarPedidoPorCodigo}
            disabled={buscandoCodigo}
            accessibilityRole="button"
            accessibilityLabel="Consultar pedido por código"
          >
            {buscandoCodigo ? (
              <ActivityIndicator color="#222" />
            ) : (
              <Text style={styles.lookupButtonText}>
                Consultar
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {estadoStorage === 'cargando' ? (
          <Text style={styles.role}>
            Cargando el historial local...
          </Text>
        ) : estadoStorage === 'error' ? (
          <Text style={styles.pendingOrderMessage}>
            No fue posible leer el historial local. No se mostrarán pedidos
            guardados para evitar confundir un error con una lista vacía. La
            consulta por código sigue disponible arriba.
          </Text>
        ) : pedidosCliente.length === 0 ? (
          <Text style={styles.role}>
            Todavía no tienes pedidos guardados. Si tienes un código de
            seguimiento, escríbelo arriba para consultar el pedido.
          </Text>
        ) : (
          pedidosCliente.map((pedido, index) => (
            <TouchableOpacity
              key={
                pedido.codigoCorto || `pedido-${index}`
              }
              style={styles.orderCard}
              onPress={() => abrirPedido(pedido)}
              accessibilityRole="button"
              accessibilityLabel={`Ver pedido ${pedido.codigoCorto || ''}, estado ${formatearEstadoPedido(pedido.estado)}`}
            >
              <Text style={styles.orderCode}>
                Código: {pedido.codigoCorto || 'No disponible'}
              </Text>

              <Text style={styles.orderInfo}>
                Estado: {formatearEstadoPedido(pedido.estado)}
              </Text>

              <Text style={styles.orderInfo}>
                Total:{' '}
                {Number.isFinite(pedido.total)
                  ? `$${pedido.total.toFixed(2)}`
                  : 'No disponible'}
              </Text>

              <Text style={styles.orderOpen}>
                Ver pedido →
              </Text>
            </TouchableOpacity>
          ))
        )}

        <TouchableOpacity
          style={styles.darkBtn}
          onPress={() => {
            if (!navegarAtras()) {
              reiniciarEn('clienteMenu');
            }
          }}
          accessibilityRole="button"
        >
          <Text style={styles.txt}>
            {navigationHistoryRef.current[
              navigationHistoryRef.current.length - 1
            ] === 'pedidoConfirmado'
              ? 'Volver al pedido'
              : navigationHistoryRef.current[
                  navigationHistoryRef.current.length - 1
                ] === 'bienvenida'
                ? 'Volver al inicio'
                : 'Volver al menú'}
          </Text>
        </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // =========================
  // RUTA DE RESPALDO
  // =========================

  // Mobile está destinado exclusivamente a clientes.
  // Si se recibe un estado de pantalla desconocido, volvemos a bienvenida.
  return (
    <BienvenidaScreen
      onClient={() => navegarA('clienteMenu')}
      onTrackOrder={abrirMisPedidos}
    />
  );
}

const topInset = Platform.OS === 'android'
  ? (StatusBar.currentHeight || 24)
  : 16;

const styles = StyleSheet.create({

  keyboardAvoiding: {
    flex: 1
  },

  ordersContainer: {
    flexGrow: 1,
    paddingTop: topInset + 16,
    paddingHorizontal: 20,
    paddingBottom: 40,
    backgroundColor: '#FFF7F0'
  },

  detailContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: topInset + 12,
    paddingBottom: 20,
    backgroundColor: '#FFF7F0'
  },

  title: {
    fontSize: 28,
    fontWeight: 'bold',
    marginBottom: 18,
    textAlign: 'center',
    color: '#222'
  },

  role: {
    textAlign: 'center',
    color: '#666',
    marginBottom: 15,
    fontSize: 16
  },

  btn: {
    backgroundColor: '#FF7A00',
    padding: 15,
    borderRadius: 12,
    marginTop: 15
  },

  darkBtn: {
    backgroundColor: '#222',
    padding: 15,
    borderRadius: 12,
    marginTop: 12
  },

  refreshBtn: {
    backgroundColor: '#FF7A00',
    padding: 15,
    borderRadius: 12,
    marginTop: 15
  },

  cancelBtn: {
    backgroundColor: '#C62828',
    padding: 15,
    borderRadius: 12,
    marginTop: 12
  },

  txt: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: 'bold'
  },

  orangeButtonText: {
    color: '#222'
  },

  detailCard: {
    backgroundColor: '#fff',
    padding: 22,
    borderRadius: 18,
    elevation: 3,
    marginBottom: 5
  },

  detailLabel: {
    color: '#666',
    fontSize: 13,
    marginTop: 12,
    marginBottom: 3
  },

  code: {
    color: '#222',
    fontSize: 25,
    fontWeight: 'bold'
  },

  copyHint: {
    color: '#555',
    fontSize: 13,
    marginTop: 5
  },

  status: {
    color: '#8A4300',
    fontSize: 18,
    fontWeight: 'bold'
  },

  pendingOrderMessage: {
    color: '#8A4B08',
    backgroundColor: '#FFF0D9',
    borderRadius: 12,
    padding: 14,
    marginTop: 12,
    textAlign: 'center'
  },

  total: {
    color: '#222',
    fontSize: 22,
    fontWeight: 'bold'
  },

  productoPedido: {
    color: '#444',
    fontSize: 15,
    marginTop: 6
  },

  loadingBox: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 15
  },

  loadingText: {
    color: '#777',
    marginLeft: 10
  },

  orderCard: {
    backgroundColor: '#fff',
    borderRadius: 15,
    padding: 16,
    marginBottom: 12,
    elevation: 2
  },

  lookupLabel: {
    color: '#555',
    fontWeight: '600',
    marginBottom: 8
  },

  lookupRow: {
    flexDirection: 'row',
    marginBottom: 20
  },

  lookupInput: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 12,
    marginRight: 8,
    color: '#222'
  },

  lookupButton: {
    backgroundColor: '#FF7A00',
    minWidth: 92,
    paddingHorizontal: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },

  lookupButtonText: {
    color: '#222',
    fontWeight: 'bold'
  },

  orderCode: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#222',
    marginBottom: 6
  },

  orderInfo: {
    color: '#666',
    marginBottom: 3
  },

  orderOpen: {
    color: '#8A4300',
    fontWeight: 'bold',
    marginTop: 8
  }
});
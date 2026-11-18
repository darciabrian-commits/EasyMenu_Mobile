import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  ScrollView,
  TextInput
} from 'react-native';

import BienvenidaScreen from './components/BienvenidaScreen';
import LoginScreen from './components/LoginScreen';
import PlatillosScreen from './components/PlatillosScreen';
import PedidosScreen from './components/PedidosScreen';
import ClienteMenuScreen from './components/ClienteMenuScreen';
import CarritoScreen from './components/CarritoScreen';
import ConfirmarPedidoScreen from './components/ConfirmarPedidoScreen';
import ResumenVentasScreen from './components/ResumenVentasScreen';

import { apiService, ApiError } from './services/api';
import { pedidosStorage } from './services/pedidosStorage';
import {
  normalizarCodigoPedido,
  normalizarHistorialPedidos,
  normalizarPedidoPublico
} from './services/pedidoUtils';

export default function App() {
  const [screen, setScreen] = useState('bienvenida');
  const [session, setSession] = useState(null);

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

  useEffect(() => {
    apiService.setAuthFailureHandler(() => {
      setSession(null);
      setScreen('login');
    });

    return () => {
      apiService.setAuthFailureHandler(null);
    };
  }, []);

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
        console.log(
          'Error cargando pedidos guardados:',
          error
        );
        Alert.alert(
          'No se pudo leer el historial',
          'No se modificaron los datos guardados. El historial local no estará disponible durante esta sesión.'
        );
      }

      try {
        const intento =
          await pedidosStorage.obtenerIntentoPedidoPendiente();
        if (intento) {
          establecerIntentoPedidoPendiente(intento);

          if (intento.codigoCorto) {
            const codigo = normalizarCodigoPedido(
              intento.codigoCorto
            );
            if (codigo) {
              const pedido = {
                codigoCorto: codigo,
                estado: 'No disponible',
                total: null,
                items: []
              };
              setPedidoSeleccionado(pedido);
              setPedidoRecienCreado(true);
              setScreen('pedidoConfirmado');
            }
          } else {
            Alert.alert(
              'Pedido pendiente de verificación',
              'Se encontró un intento anterior sin resultado confirmado. No vuelvas a enviarlo; consulta con el personal antes de realizar otro pedido.'
            );
          }
        }
      } catch (error) {
        console.log(
          'Error cargando el intento pendiente de pedido:',
          error
        );
        establecerIntentoPedidoPendiente({
          estado: 'RESULTADO_DESCONOCIDO',
          codigoCorto: ''
        });
        Alert.alert(
          'Pedido pendiente de verificación',
          'No se pudo leer el intento guardado. No vuelvas a enviar el pedido; consulta con el personal antes de intentarlo de nuevo.'
        );
      }

      setEstadoStorage(historialLeido ? 'listo' : 'error');
    };

    cargarPedidosGuardados();
  }, []);

  // =========================
  // LOGIN
  // =========================

  const handleLoginSuccess = (loginResponse) => {
    setSession(loginResponse);
    setScreen('dashboard');
  };

  const handleLogout = () => {
    apiService.logout();
    setSession(null);
    setScreen('bienvenida');
  };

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
      Alert.alert(
        'No se pudo guardar el historial',
        'El pedido sigue disponible en pantalla, pero no se pudo confirmar la lectura del historial local. No se sobrescribieron los datos existentes.'
      );
      return false;
    }

    try {
      await pedidosStorage.guardarPedidos(historial);
      return true;
    } catch (error) {
      console.log('Error guardando el historial de pedidos:', error);
      Alert.alert(
        'No se pudo guardar el historial',
        'Conserva el código del pedido para consultarlo; no fue posible guardarlo en el historial local.'
      );
      return false;
    }
  };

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

    if (Number.isSafeInteger(intento.retryAt) && intento.retryAt > Date.now()) {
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
      console.log('Error guardando el intento pendiente:', error);
      Alert.alert(
        'Pedido pendiente de verificación',
        'No se pudo guardar el estado del intento. No vuelvas a enviar el pedido; consulta con el personal.'
      );
      return false;
    }
  };

  const resolverIntentoPedido = async () => {
    try {
      await pedidosStorage.limpiarIntentoPedidoPendiente();
      establecerIntentoPedidoPendiente(null);
      return true;
    } catch (error) {
      console.log('Error resolviendo el intento pendiente:', error);
      Alert.alert(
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
      Alert.alert(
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
        await apiService.getPedidoPorCodigo(
          codigo
        );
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
      console.log(error);

      Alert.alert(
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

    setScreen('pedidoConfirmado');

    await consultarPedido(pedido);
  };

  // =========================
  // REFRESCAR PEDIDO
  // =========================

  const refrescarPedidoSeleccionado =
    async () => {

      if (!pedidoSeleccionado) {
        return;
      }

      await consultarPedido(
        pedidoSeleccionado
      );
    };

  const buscarPedidoPorCodigo = async () => {
    const codigo = normalizarCodigoPedido(codigoConsulta);
    if (!codigo) {
      Alert.alert(
        'Código no válido',
        'Ingresa un código de 6 o 10 caracteres alfanuméricos.'
      );
      return;
    }

    if (pedidoConsultaEnCurso.current) {
      return;
    }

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

      setPedidoSeleccionado(pedido);
      setPedidoRecienCreado(false);
      const historialGuardado = await actualizarPedidoEnLista(pedido);
      if (
        historialGuardado &&
        intentoPedidoPendiente?.estado === 'ACEPTADO_CON_CODIGO' &&
        intentoPedidoPendiente.codigoCorto === codigo
      ) {
        await resolverIntentoPedido();
      }
      setScreen('pedidoConfirmado');
    } catch (error) {
      Alert.alert(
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

    if (
      pedidoSeleccionado.estado !==
      'PENDIENTE_PAGO'
    ) {
      Alert.alert(
        'No se puede cancelar',
        'Este pedido ya no está pendiente de pago.'
      );

      return;
    }

    Alert.alert(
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
                Alert.alert(
                  'Cancelación enviada',
                  'La solicitud se envió, pero no se pudo consultar el estado actualizado. Usa “Actualizar estado” más tarde.'
                );
                return;
              }

              setPedidoSeleccionado(
                actualizado
              );

              await actualizarPedidoEnLista(
                actualizado
              );

              Alert.alert(
                'Pedido cancelado',
                'El pedido fue cancelado correctamente.'
              );

            } catch (error) {
              console.log(error);

              Alert.alert(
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
        onClient={() =>
          setScreen('clienteMenu')
        }
        onStaff={() =>
          setScreen('login')
        }
      />
    );
  }

  // =========================
  // LOGIN PERSONAL
  // =========================

  if (screen === 'login') {
    return (
      <LoginScreen
        onLoginSuccess={
          handleLoginSuccess
        }
        onBack={() =>
          setScreen('bienvenida')
        }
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

        onBack={() =>
          setScreen('bienvenida')
        }

        onOpenCart={() =>
          setScreen('carrito')
        }

        onViewOrders={() =>
          setScreen('misPedidos')
        }

        onReanudarPedidoPendiente={() =>
          setScreen('confirmarPedido')
        }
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

        onBack={() =>
          setScreen('clienteMenu')
        }

        onContinuar={() => {
          if (intentoPedidoPendiente) {
            Alert.alert(
              'Pedido pendiente de verificación',
              'Consulta con el personal antes de enviar otro pedido.'
            );
            return;
          }
          setScreen('confirmarPedido');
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

        onBack={() =>
          setScreen('carrito')
        }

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
          setPedidoRecienCreado(
            true
          );
          setScreen(
            'pedidoConfirmado'
          );

          if (!codigoPedido) {
            await actualizarIntentoPedido({
              estado: 'ACEPTADO_SIN_CODIGO',
              codigoCorto: ''
            });
            Alert.alert(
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
        contentContainerStyle={
          styles.detailContainer
        }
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
              color="#FF7A00"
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

          <Text style={styles.code}>
            {pedidoSeleccionado
              ?.codigoCorto || '---'}
          </Text>

          <Text style={styles.detailLabel}>
            Estado
          </Text>

          <Text style={styles.status}>
            {pedidoSeleccionado
              ?.estado || '---'}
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
            disabled={cargandoPedido}
          >
            <Text style={styles.txt}>
              Actualizar estado
            </Text>
          </TouchableOpacity>
        )}

        {pedidoSeleccionado?.estado ===
          'PENDIENTE_PAGO' && (

          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={
              cancelarPedidoSeleccionado
            }
            disabled={cargandoPedido}
          >
            <Text style={styles.txt}>
              Cancelar pedido
            </Text>
          </TouchableOpacity>

        )}

        <TouchableOpacity
          style={styles.btn}

          onPress={() => {

            setPedidoRecienCreado(
              false
            );

            setScreen(
              'clienteMenu'
            );
          }}
        >
          <Text style={styles.txt}>
            Volver al menú
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.darkBtn}

          onPress={() => {

            setPedidoRecienCreado(
              false
            );

            setScreen(
              'misPedidos'
            );
          }}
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
      <ScrollView
        contentContainerStyle={
          styles.ordersContainer
        }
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
          />
          <TouchableOpacity
            style={styles.lookupButton}
            onPress={buscarPedidoPorCodigo}
            disabled={buscandoCodigo}
          >
            {buscandoCodigo ? (
              <ActivityIndicator color="#fff" />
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
            guardados para evitar confundir un error con una lista vacía.
          </Text>
        ) : pedidosCliente.length === 0 ? (

          <Text style={styles.role}>
            Todavía no tienes pedidos.
          </Text>

        ) : (

          pedidosCliente.map(
            (pedido, index) => (

              <TouchableOpacity
                key={
                  pedido.codigoCorto || `pedido-${index}`
                }

                style={
                  styles.orderCard
                }

                onPress={() =>
                  abrirPedido(pedido)
                }
              >

                <Text
                  style={
                    styles.orderCode
                  }
                >
                  Código:{' '}
                  {pedido.codigoCorto || 'No disponible'}
                </Text>

                <Text
                  style={
                    styles.orderInfo
                  }
                >
                  Estado:{' '}
                  {pedido.estado || 'No disponible'}
                </Text>

                <Text
                  style={
                    styles.orderInfo
                  }
                >
                  Total:{' '}
                  {Number.isFinite(pedido.total)
                    ? `$${pedido.total.toFixed(2)}`
                    : 'No disponible'}
                </Text>

                <Text
                  style={
                    styles.orderOpen
                  }
                >
                  Ver pedido →
                </Text>

              </TouchableOpacity>
            )
          )
        )}

        <TouchableOpacity
          style={styles.darkBtn}

          onPress={() =>
            setScreen(
              'clienteMenu'
            )
          }
        >
          <Text style={styles.txt}>
            Volver al menú
          </Text>
        </TouchableOpacity>

      </ScrollView>
    );
  }

  // =========================
  // PRODUCTOS PERSONAL
  // =========================

  if (screen === 'productos') {
    return (
      <PlatillosScreen
        onBack={() =>
          setScreen('dashboard')
        }
      />
    );
  }

  // =========================
  // PEDIDOS PERSONAL
  // =========================

  if (screen === 'pedidos') {
    return (
      <PedidosScreen
        rol={session?.rol}

        onBack={() =>
          setScreen('dashboard')
        }
      />
    );
  }

  if (screen === 'resumenVentas') {
    return (
      <ResumenVentasScreen
        rol={session?.rol}
        onBack={() => setScreen(session ? 'dashboard' : 'login')}
      />
    );
  }

  // =========================
  // DASHBOARD PERSONAL
  // =========================

  const obtenerTituloRol = () => {

    if (
      session?.rol ===
      'ADMINISTRADOR'
    ) {
      return 'Panel de Administración';
    }

    if (
      session?.rol ===
      'CAJERO'
    ) {
      return 'Panel de Caja';
    }

    if (
      session?.rol ===
      'COCINA'
    ) {
      return 'Panel de Cocina';
    }

    return 'Panel Principal';
  };

  const obtenerDescripcionRol = () => {

    if (
      session?.rol ===
      'ADMINISTRADOR'
    ) {
      return 'Administra productos, pedidos, pagos y operaciones de EasyMenu.';
    }

    if (
      session?.rol ===
      'CAJERO'
    ) {
      return 'Gestiona cobros, entregas y pedidos de clientes.';
    }

    if (
      session?.rol ===
      'COCINA'
    ) {
      return 'Consulta y prepara los pedidos recibidos.';
    }

    return 'Bienvenido a EasyMenu';
  };

  return (
    <ScrollView
      contentContainerStyle={
        styles.dashboardContainer
      }
    >

      <View
        style={
          styles.dashboardHeader
        }
      >

        <Text style={styles.brand}>
          EasyMenu
        </Text>

        <Text
          style={
            styles.dashboardTitle
          }
        >
          {obtenerTituloRol()}
        </Text>

        <Text
          style={
            styles.dashboardDescription
          }
        >
          {obtenerDescripcionRol()}
        </Text>

        <View style={styles.roleBadge}>
          <Text
            style={
              styles.roleBadgeText
            }
          >
            {session?.rol || 'SIN ROL'}
          </Text>
        </View>

      </View>

      {/* ADMINISTRADOR */}

      {session?.rol ===
        'ADMINISTRADOR' && (

        <View
          style={
            styles.dashboardOptions
          }
        >

          <TouchableOpacity
            style={
              styles.dashboardCard
            }

            activeOpacity={0.85}

            onPress={() =>
              setScreen('productos')
            }
          >

            <View
              style={
                styles.dashboardIconBox
              }
            >
              <Text
                style={
                  styles.dashboardIcon
                }
              >
                🍔
              </Text>
            </View>

            <View
              style={
                styles.dashboardCardInfo
              }
            >

              <Text
                style={
                  styles.dashboardCardTitle
                }
              >
                Gestión de productos
              </Text>

              <Text
                style={
                  styles.dashboardCardText
                }
              >
                Registrar, editar y administrar productos del menú.
              </Text>

            </View>

            <Text
              style={
                styles.dashboardArrow
              }
            >
              ›
            </Text>

          </TouchableOpacity>

          <TouchableOpacity
            style={
              styles.dashboardCard
            }

            activeOpacity={0.85}

            onPress={() =>
              setScreen('pedidos')
            }
          >

            <View
              style={
                styles.dashboardIconBox
              }
            >
              <Text
                style={
                  styles.dashboardIcon
                }
              >
                📋
              </Text>
            </View>

            <View
              style={
                styles.dashboardCardInfo
              }
            >

              <Text
                style={
                  styles.dashboardCardTitle
                }
              >
                Gestión de pedidos
              </Text>

              <Text
                style={
                  styles.dashboardCardText
                }
              >
                Consultar pedidos y registrar pagos.
              </Text>

            </View>

            <Text
              style={
                styles.dashboardArrow
              }
            >
              ›
            </Text>

          </TouchableOpacity>

          <TouchableOpacity
            style={styles.dashboardCard}
            activeOpacity={0.85}
            onPress={() => setScreen('resumenVentas')}
          >

            <View
              style={
                styles.dashboardIconBox
              }
            >
              <Text
                style={
                  styles.dashboardIcon
                }
              >
                💰
              </Text>
            </View>

            <View
              style={
                styles.dashboardCardInfo
              }
            >

              <Text
                style={
                  styles.dashboardCardTitle
                }
              >
                Ventas del día
              </Text>

              <Text
                style={
                  styles.dashboardCardText
                }
              >
                Consultar cobros, reembolsos y ventas netas por fecha.
              </Text>

            </View>

            <Text style={styles.dashboardArrow}>›</Text>
          </TouchableOpacity>

        </View>
      )}

      {/* CAJERO */}

      {session?.rol ===
        'CAJERO' && (

        <View
          style={
            styles.dashboardOptions
          }
        >

          <TouchableOpacity
            style={
              styles.dashboardCard
            }

            activeOpacity={0.85}

            onPress={() =>
              setScreen('pedidos')
            }
          >

            <View
              style={
                styles.dashboardIconBox
              }
            >
              <Text
                style={
                  styles.dashboardIcon
                }
              >
                💳
              </Text>
            </View>

            <View
              style={
                styles.dashboardCardInfo
              }
            >

              <Text
                style={
                  styles.dashboardCardTitle
                }
              >
                Caja y pedidos
              </Text>

              <Text
                style={
                  styles.dashboardCardText
                }
              >
                Cobrar pedidos por código, entregar y gestionar operaciones.
              </Text>

            </View>

            <Text
              style={
                styles.dashboardArrow
              }
            >
              ›
            </Text>

          </TouchableOpacity>

        </View>
      )}

      {/* COCINA */}

      {session?.rol ===
        'COCINA' && (

        <View
          style={
            styles.dashboardOptions
          }
        >

          <TouchableOpacity
            style={
              styles.dashboardCard
            }

            activeOpacity={0.85}

            onPress={() =>
              setScreen('pedidos')
            }
          >

            <View
              style={
                styles.dashboardIconBox
              }
            >
              <Text
                style={
                  styles.dashboardIcon
                }
              >
                👨‍🍳
              </Text>
            </View>

            <View
              style={
                styles.dashboardCardInfo
              }
            >

              <Text
                style={
                  styles.dashboardCardTitle
                }
              >
                Pedidos de cocina
              </Text>

              <Text
                style={
                  styles.dashboardCardText
                }
              >
                Consulta pedidos recibidos y actualiza su preparación.
              </Text>

            </View>

            <Text
              style={
                styles.dashboardArrow
              }
            >
              ›
            </Text>

          </TouchableOpacity>

        </View>
      )}

      <TouchableOpacity
        style={
          styles.dashboardLogout
        }

        activeOpacity={0.85}

        onPress={handleLogout}
      >
        <Text
          style={
            styles.dashboardLogoutText
          }
        >
          Cerrar sesión
        </Text>
      </TouchableOpacity>

    </ScrollView>
  );
}

const styles = StyleSheet.create({

  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: '#FFF7F0'
  },

  ordersContainer: {
    flexGrow: 1,
    paddingTop: 70,
    paddingHorizontal: 20,
    paddingBottom: 40,
    backgroundColor: '#FFF7F0'
  },

  detailContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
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

  logoutBtn: {
    backgroundColor: '#222',
    padding: 15,
    borderRadius: 12,
    marginBottom: 15
  },

  txt: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: 'bold'
  },

  detailCard: {
    backgroundColor: '#fff',
    padding: 22,
    borderRadius: 18,
    elevation: 3,
    marginBottom: 5
  },

  detailLabel: {
    color: '#888',
    fontSize: 13,
    marginTop: 12,
    marginBottom: 3
  },

  code: {
    color: '#222',
    fontSize: 25,
    fontWeight: 'bold'
  },

  status: {
    color: '#FF7A00',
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
    color: '#fff',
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
    color: '#FF7A00',
    fontWeight: 'bold',
    marginTop: 8
  },

  // =========================
  // DASHBOARD
  // =========================

  dashboardContainer: {
    flexGrow: 1,
    backgroundColor: '#FFF7F0',
    paddingHorizontal: 20,
    paddingTop: 70,
    paddingBottom: 40
  },

  dashboardHeader: {
    alignItems: 'center',
    marginBottom: 35
  },

  brand: {
    color: '#FF7A00',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 12
  },

  dashboardTitle: {
    color: '#222',
    fontSize: 29,
    fontWeight: 'bold',
    textAlign: 'center'
  },

  dashboardDescription: {
    color: '#777',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 8,
    paddingHorizontal: 20,
    lineHeight: 20
  },

  roleBadge: {
    backgroundColor: '#FFE5CC',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 7,
    marginTop: 16
  },

  roleBadgeText: {
    color: '#FF7A00',
    fontSize: 12,
    fontWeight: 'bold'
  },

  dashboardOptions: {
    width: '100%'
  },

  dashboardCard: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 17,
    marginBottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 3
  },

  dashboardCardDisabled: {
    backgroundColor: '#F4F1EE',
    borderRadius: 18,
    padding: 17,
    marginBottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    opacity: 0.7
  },

  dashboardIconBox: {
    width: 54,
    height: 54,
    borderRadius: 15,
    backgroundColor: '#FFF0E2',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15
  },

  dashboardIcon: {
    fontSize: 26
  },

  dashboardCardInfo: {
    flex: 1
  },

  dashboardCardTitle: {
    color: '#222',
    fontSize: 17,
    fontWeight: 'bold',
    marginBottom: 4
  },

  dashboardCardText: {
    color: '#777',
    fontSize: 13,
    lineHeight: 18
  },

  dashboardArrow: {
    color: '#FF7A00',
    fontSize: 31,
    fontWeight: 'bold',
    marginLeft: 8
  },

  dashboardLogout: {
    backgroundColor: '#222',
    borderRadius: 15,
    paddingVertical: 16,
    marginTop: 20
  },

  dashboardLogoutText: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: 'bold',
    fontSize: 15
  }
});
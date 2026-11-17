import React, {
  useEffect,
  useRef,
  useState
} from 'react';

import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Modal
} from 'react-native';

import {
  apiService,
  ApiError,
  METODOS_PAGO,
  puedeCobrar,
  ROLES,
  validarMontoRecibido
} from '../services/api';
import { pedidosStorage } from '../services/pedidosStorage';
import { adquirirBloqueo } from '../services/pedidoUtils';

export default function PedidosScreen({
  onBack,
  rol
}) {

  const [pedidos, setPedidos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [refrescando, setRefrescando] = useState(false);

  // CAJERO
  const [codigo, setCodigo] = useState('');
  const [pedidoBuscado, setPedidoBuscado] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [pedidoParaCobrar, setPedidoParaCobrar] =
    useState(null);
  const [metodoPago, setMetodoPago] =
    useState('EFECTIVO');
  const [montoRecibido, setMontoRecibido] =
    useState('');
  const [cobrando, setCobrando] = useState(false);
  const cobroEnCurso = useRef(false);
  const [pagosPendientesVerificacion, setPagosPendientesVerificacion] =
    useState([]);
  const pagosPendientesRef = useRef(new Set());
  const [estadoPagosPendientes, setEstadoPagosPendientes] =
    useState('cargando');

  const reconciliarPagosPendientes = async (
    lista,
    mostrarConfirmacion = true
  ) => {
    for (const pedidoId of [...pagosPendientesRef.current]) {
      const pedido = lista.find(
        item => Number(item.id) === pedidoId
      );
      if (!pedido || pedido.estado === 'PENDIENTE_PAGO') {
        continue;
      }

      try {
        await pedidosStorage.limpiarPagoPendienteVerificacion(
          pedidoId
        );
        pagosPendientesRef.current.delete(pedidoId);
        setPagosPendientesVerificacion(
          [...pagosPendientesRef.current]
        );
        if (mostrarConfirmacion) {
          Alert.alert(
            pedido.estado === 'RECIBIDO'
              ? 'Pago confirmado'
              : 'Estado confirmado',
            pedido.estado === 'RECIBIDO'
              ? `El servidor confirma que el pedido #${pedidoId} fue recibido.`
              : `El servidor confirma el estado ${formatearEstado(pedido.estado)} del pedido #${pedidoId}.`
          );
        }
      } catch (error) {
        console.log('Error actualizando pago pendiente:', error);
        Alert.alert(
          'Verificación local pendiente',
          `El servidor muestra ${formatearEstado(pedido.estado)}, pero no se pudo actualizar el registro local. No intentes otro cobro.`
        );
      }
    }
  };

  const guardarPagoPendiente = async (
    pedidoId,
    bloquearSiFalla = true
  ) => {
    try {
      await pedidosStorage.guardarPagoPendienteVerificacion(
        pedidoId
      );
      pagosPendientesRef.current.add(pedidoId);
      setPagosPendientesVerificacion(
        [...pagosPendientesRef.current]
      );
      return true;
    } catch (error) {
      console.log('Error guardando pago pendiente:', error);
      if (bloquearSiFalla) {
        pagosPendientesRef.current.add(pedidoId);
        setPagosPendientesVerificacion(
          [...pagosPendientesRef.current]
        );
      }
      Alert.alert(
        bloquearSiFalla
          ? 'Pago pendiente de verificación'
          : 'No se envió el cobro',
        bloquearSiFalla
          ? 'No se pudo guardar localmente el intento. No vuelvas a cobrarlo; verifica el estado con el personal.'
          : 'No se pudo proteger localmente el intento. No se envió la solicitud de cobro.'
      );
      return false;
    }
  };

  const resolverPagoRechazado = async (pedidoId) => {
    try {
      await pedidosStorage.limpiarPagoPendienteVerificacion(
        pedidoId
      );
      pagosPendientesRef.current.delete(pedidoId);
      setPagosPendientesVerificacion(
        [...pagosPendientesRef.current]
      );
      return true;
    } catch (error) {
      console.log('Error quitando pago rechazado:', error);
      Alert.alert(
        'Verificación local pendiente',
        'El servidor rechazó el cobro, pero no se pudo actualizar el registro local. No intentes otro cobro hasta verificarlo.'
      );
      return false;
    }
  };

  const verificarPagoPendiente = async (pedidoId) => {
    try {
      const data = await apiService.getPedidos();
      if (!Array.isArray(data)) {
        throw new Error(
          'La API devolvió una lista de pedidos no válida.'
        );
      }

      const lista = data.filter(
        pedido =>
          pedido &&
          typeof pedido === 'object' &&
          !Array.isArray(pedido)
      );
      setPedidos(lista);
      await reconciliarPagosPendientes(lista);

      const actualizado = lista.find(
        pedido => Number(pedido.id) === pedidoId
      );
      if (
        actualizado &&
        actualizado.estado === 'PENDIENTE_PAGO' &&
        pagosPendientesRef.current.has(pedidoId)
      ) {
        Alert.alert(
          'Cobro aún no confirmado',
          'El pedido sigue pendiente según el servidor, pero el resultado del intento anterior continúa sin determinar. Consulta con el personal antes de intentar otro cobro.'
        );
      } else if (!actualizado) {
        Alert.alert(
          'No se pudo verificar el cobro',
          'El pedido no aparece en la lista autenticada. Consulta con el personal antes de intentar otro cobro.'
        );
      }
    } catch (error) {
      console.log('Error verificando pago pendiente:', error);
      Alert.alert(
        'No se pudo verificar el cobro',
        error?.message ||
          'Consulta con el personal antes de intentar otro cobro.'
      );
    }
  };

  // =============================
  // CARGAR PEDIDOS
  // =============================

  const cargarPedidos = async (
    mostrarCarga = true
  ) => {

    try {

      if (mostrarCarga) {
        setLoading(true);
      }

      const data =
        await apiService.getPedidos();

      const lista =
        Array.isArray(data)
          ? data.filter(
              pedido =>
                pedido &&
                typeof pedido === 'object' &&
                !Array.isArray(pedido)
            )
          : [];

      // Ordenar de más antiguo a más nuevo.
      lista.sort((a, b) => {

        if (a.fecha && b.fecha) {
          return (
            new Date(a.fecha) -
            new Date(b.fecha)
          );
        }

        return (
          Number(a.id || 0) -
          Number(b.id || 0)
        );
      });

      setPedidos(lista);
      await reconciliarPagosPendientes(lista);

    } catch (error) {
      const status =
        error instanceof ApiError ? error.status : null;

      console.log(
        'Error cargando pedidos:',
        error
      );

      Alert.alert(
        status === 401
          ? 'Sesión expirada'
          : status === 403
            ? 'Acceso denegado'
            : 'Error',
        status === 401
          ? 'Inicia sesión nuevamente para consultar los pedidos.'
          : status === 403
            ? 'Tu cuenta no tiene permiso para consultar pedidos.'
            : 'No se pudieron cargar los pedidos.'
      );

    } finally {

      setLoading(false);
      setRefrescando(false);

    }
  };

  useEffect(() => {
    if (ROLES.includes(rol)) {
      cargarPedidos();
    }
  }, [rol]);

  useEffect(() => {
    const cargarPagosPendientes = async () => {
      if (!puedeCobrar(rol)) {
        setEstadoPagosPendientes('listo');
        return;
      }

      try {
        const ids =
          await pedidosStorage.obtenerPagosPendientesVerificacion();
        pagosPendientesRef.current = new Set(ids);
        setPagosPendientesVerificacion(ids);
        setEstadoPagosPendientes('listo');

        if (ids.length > 0) {
          await cargarPedidos(false);
        }
      } catch (error) {
        console.log('Error leyendo pagos pendientes:', error);
        setEstadoPagosPendientes('error');
        Alert.alert(
          'No se pudo leer la verificación de pagos',
          'No intentes registrar otro cobro hasta que el estado de los pagos pendientes pueda verificarse.'
        );
      }
    };

    cargarPagosPendientes();
  }, [rol]);

  // =============================
  // ACTUALIZAR
  // =============================

  const refrescar = () => {

    setRefrescando(true);

    cargarPedidos(false);

  };

  // =============================
  // CAMBIAR ESTADO
  // =============================

  const actualizarEstado = (
    pedido,
    nuevoEstado
  ) => {
    if (
      !pedido ||
      pedido.id === null ||
      pedido.id === undefined ||
      !Number.isSafeInteger(Number(pedido.id)) ||
      Number(pedido.id) <= 0
    ) {
      Alert.alert(
        'No se puede actualizar',
        'El pedido no contiene un identificador válido.'
      );
      return;
    }

    Alert.alert(
      'Confirmar',
      `¿Cambiar el pedido #${pedido.id} a ${formatearEstado(nuevoEstado)}?`,
      [
        {
          text: 'Cancelar',
          style: 'cancel'
        },
        {
          text: 'Confirmar',

          onPress: async () => {

            try {

              setLoading(true);

              await apiService
                .cambiarEstadoPedido(
                  pedido.id,
                  nuevoEstado
                );

              await cargarPedidos(false);

              // Si cajero tiene ese pedido abierto,
              // volver a consultarlo.
              if (
                pedidoBuscado?.id ===
                pedido.id
              ) {

                try {

                  const actualizado =
                    await apiService
                      .getPedidoPorCodigo(
                        pedidoBuscado.codigoCorto
                      );

                  setPedidoBuscado(
                    actualizado
                  );

                } catch (e) {

                  console.log(e);

                }
              }

              Alert.alert(
                'Éxito',
                `Pedido actualizado a ${formatearEstado(nuevoEstado)}.`
              );

            } catch (error) {

              console.log(
                'Error cambiando estado:',
                error
              );

              Alert.alert(
                'Error',
                error.message ||
                'No se pudo cambiar el estado.'
              );

            } finally {

              setLoading(false);

            }
          }
        }
      ]
    );
  };

  // =============================
  // BUSCAR POR CÓDIGO - CAJERO
  // =============================

  const buscarPorCodigo = async () => {

    const codigoLimpio =
      codigo.trim().toUpperCase();

    if (!codigoLimpio) {

      return Alert.alert(
        'Atención',
        'Ingresa el código del pedido.'
      );

    }

    try {

      setBuscando(true);
      setPedidoBuscado(null);

      await apiService.getPedidoPorCodigo(
        codigoLimpio
      );

      const pedidosAutenticados =
        await apiService.getPedidos();
      const lista = Array.isArray(pedidosAutenticados)
        ? pedidosAutenticados.filter(
            pedido =>
              pedido &&
              typeof pedido === 'object' &&
              !Array.isArray(pedido)
          )
        : [];
      const pedidoAutenticado = lista.find(
        pedido =>
          typeof pedido.codigoCorto === 'string' &&
          pedido.codigoCorto.trim().toUpperCase() === codigoLimpio
      );

      setPedidos(lista);

      if (!pedidoAutenticado) {
        throw new Error(
          'El pedido no aparece en la lista autenticada del personal.'
        );
      }

      setPedidoBuscado(pedidoAutenticado);

    } catch (error) {
      const status =
        error instanceof ApiError ? error.status : null;

      console.log(
        'Error buscando pedido:',
        error
      );

      Alert.alert(
        status === 401
          ? 'Sesión expirada'
          : status === 403
            ? 'Acceso denegado'
            : 'No se pudo buscar el pedido',
        status === 401
          ? 'Inicia sesión nuevamente para consultar pedidos.'
          : status === 403
            ? 'Tu cuenta no tiene permiso para consultar pedidos del personal.'
            : error.message ||
              'Verifica el código e intenta nuevamente.'
      );

    } finally {

      setBuscando(false);

    }
  };

  const abrirFormularioCobro = (pedido) => {
    if (!puedeCobrar(rol)) {
      Alert.alert(
        'Acceso denegado',
        'Solo administración y caja pueden registrar pagos.'
      );
      return;
    }

    if (estadoPagosPendientes !== 'listo') {
      Alert.alert(
        'Verificación no disponible',
        'No se puede confirmar que no haya un cobro anterior pendiente. Actualiza la información local antes de cobrar.'
      );
      return;
    }

    if (
      !pedido ||
      pedido.id === null ||
      pedido.id === undefined ||
      !Number.isInteger(Number(pedido.id)) ||
      Number(pedido.id) <= 0
    ) {
      Alert.alert(
        'No se puede cobrar',
        'No se encontró un identificador válido en los pedidos autenticados.'
      );
      return;
    }

    if (pedido.estado !== 'PENDIENTE_PAGO') {
      Alert.alert(
        'No se puede cobrar',
        'Este pedido ya no está pendiente de pago.'
      );
      return;
    }

    if (pagosPendientesRef.current.has(Number(pedido.id))) {
      Alert.alert(
        'Cobro pendiente de verificación',
        'Consulta el estado del pedido antes de intentar otro cobro.'
      );
      return;
    }

    setMetodoPago('EFECTIVO');
    setMontoRecibido('');
    setPedidoParaCobrar(pedido);
  };

  const registrarCobro = async () => {
    if (!puedeCobrar(rol) || !pedidoParaCobrar) {
      return;
    }

    if (cobroEnCurso.current) {
      return;
    }

    const pedidoId = Number(pedidoParaCobrar.id);
    if (pagosPendientesRef.current.has(pedidoId)) {
      Alert.alert(
        'Cobro pendiente de verificación',
        'Consulta el estado del pedido antes de intentar otro cobro.'
      );
      return;
    }
    const total = Number(pedidoParaCobrar.total);
    let monto;

    try {
      if (
        pedidoParaCobrar.estado !== 'PENDIENTE_PAGO'
      ) {
        throw new Error(
          'Este pedido ya no está pendiente de pago.'
        );
      }

      if (metodoPago === 'EFECTIVO') {
        monto = validarMontoRecibido(
          montoRecibido,
          total
        );
      } else {
        if (!Number.isFinite(total) || total <= 0) {
          throw new Error('El total del pedido no es válido.');
        }

        monto = total;
      }
    } catch (error) {
      Alert.alert('Revisa el pago', error.message);
      return;
    }

    if (!adquirirBloqueo(cobroEnCurso)) {
      return;
    }
    setCobrando(true);

    let solicitudEnviada = false;
    let respuestaCobroExitosa = false;
    try {
      const intentoProtegido = await guardarPagoPendiente(
        pedidoId,
        false
      );
      if (!intentoProtegido) {
        return;
      }

      const solicitudCobro = apiService.cobrarPedido(
        pedidoId,
        metodoPago,
        monto
      );
      solicitudEnviada = true;
      await solicitudCobro;
      respuestaCobroExitosa = true;

      const pedidosActualizados = await apiService.getPedidos();

      if (!Array.isArray(pedidosActualizados)) {
        throw new Error(
          'La API devolvió una lista de pedidos no válida.'
        );
      }

      const lista = pedidosActualizados.filter(
        pedido =>
          pedido &&
          typeof pedido === 'object' &&
          !Array.isArray(pedido)
      );
      setPedidos(lista);

      const pedidoActualizado = lista.find(
        pedido => Number(pedido.id) === pedidoId
      );

      if (
        !pedidoActualizado ||
        pedidoActualizado.estado === 'PENDIENTE_PAGO'
      ) {
        await guardarPagoPendiente(pedidoId);
        setPedidoParaCobrar(null);
        Alert.alert(
          'Cobro pendiente de verificación',
          'El servidor no confirma un cambio de estado. No intentes otro cobro; consulta con el personal antes de continuar.'
        );
        return;
      }

      setPedidoParaCobrar(null);
      if (rol === 'CAJERO') {
        setPedidoBuscado(pedidoActualizado);
      }
      await reconciliarPagosPendientes(lista, false);
      Alert.alert(
        pedidoActualizado.estado === 'RECIBIDO'
          ? 'Pago confirmado'
          : 'Estado confirmado',
        `El servidor confirma el estado ${formatearEstado(
          pedidoActualizado.estado
        )} del pedido.`
      );
    } catch (error) {
      const rechazoHttp =
        !respuestaCobroExitosa &&
        Number.isInteger(error?.status) &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 409;

      if (solicitudEnviada && !rechazoHttp) {
        await guardarPagoPendiente(pedidoId);
        setPedidoParaCobrar(null);
        await verificarPagoPendiente(pedidoId);
      } else if (rechazoHttp) {
        await resolverPagoRechazado(pedidoId);
        const mensaje =
          error instanceof ApiError && error.status === 401
            ? 'La sesión expiró o fue rechazada. Inicia sesión nuevamente.'
            : error instanceof ApiError && error.status === 403
              ? 'El servidor denegó el permiso para registrar este pago.'
              : error.message ||
                'El servidor rechazó la solicitud de cobro.';

        Alert.alert('Cobro rechazado', mensaje);
      } else {
        await resolverPagoRechazado(pedidoId);
        Alert.alert(
          'No se envió el cobro',
          error.message ||
            'No fue posible preparar la solicitud de cobro.'
        );
      }
    } finally {
      cobroEnCurso.current = false;
      setCobrando(false);
    }
  };

  // =============================
  // UTILIDADES
  // =============================

  const formatearEstado = (estado) => {
    if (typeof estado !== 'string' || !estado) {
      return 'No disponible';
    }

    const estados = {

      PENDIENTE_PAGO:
        'Pendiente de pago',

      RECIBIDO:
        'Recibido',

      EN_PREPARACION:
        'En preparación',

      LISTO:
        'Listo',

      ENTREGADO:
        'Entregado',

      CANCELADO:
        'Cancelado',

      EXPIRADO:
        'Expirado',

      PENDIENTE_REEMBOLSO:
        'Pendiente de reembolso',

      REEMBOLSADO:
        'Reembolsado'

    };

    return estados[estado] || estado;

  };

  const colorEstado = (estado) => {

    if (estado === 'RECIBIDO') {
      return '#1565C0';
    }

    if (estado === 'EN_PREPARACION') {
      return '#EF6C00';
    }

    if (estado === 'LISTO') {
      return '#2E7D32';
    }

    if (estado === 'ENTREGADO') {
      return '#424242';
    }

    if (estado === 'CANCELADO') {
      return '#C62828';
    }

    if (
      estado === 'PENDIENTE_PAGO'
    ) {
      return '#F57C00';
    }

    return '#666';
  };

  const renderFormularioCobro = () => {
    if (!puedeCobrar(rol)) {
      return null;
    }

    const total = Number(pedidoParaCobrar?.total);

    return (
      <Modal
        visible={Boolean(pedidoParaCobrar)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!cobrando) {
            setPedidoParaCobrar(null);
          }
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.paymentModal}>
            <Text style={styles.paymentTitle}>
              Confirmar pago
            </Text>

            <Text style={styles.paymentDescription}>
              Pedido {pedidoParaCobrar?.codigoCorto || `#${pedidoParaCobrar?.id}`}
            </Text>

            <Text style={styles.paymentTotal}>
              Total: ${Number.isFinite(total) ? total.toFixed(2) : '0.00'}
            </Text>

            <Text style={styles.paymentLabel}>
              Método de pago
            </Text>

            <View style={styles.paymentMethods}>
              {METODOS_PAGO.map(metodo => (
                <TouchableOpacity
                  key={metodo}
                  style={[
                    styles.paymentMethod,
                    metodoPago === metodo &&
                      styles.paymentMethodSelected
                  ]}
                  onPress={() => setMetodoPago(metodo)}
                  disabled={cobrando}
                >
                  <Text
                    style={[
                      styles.paymentMethodText,
                      metodoPago === metodo &&
                        styles.paymentMethodTextSelected
                    ]}
                  >
                    {metodo}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {metodoPago === 'EFECTIVO' ? (
              <>
                <Text style={styles.paymentLabel}>
                  Monto recibido
                </Text>
                <TextInput
                  style={styles.paymentInput}
                  value={montoRecibido}
                  onChangeText={setMontoRecibido}
                  placeholder="Ej. 20.00"
                  keyboardType="decimal-pad"
                  editable={!cobrando}
                />
              </>
            ) : (
              <Text style={styles.paymentNotice}>
                Registro administrativo; no procesa un pago bancario.
                Se registrará el total del pedido.
              </Text>
            )}

            <TouchableOpacity
              style={[
                styles.greenButton,
                cobrando && styles.buttonDisabled
              ]}
              onPress={registrarCobro}
              disabled={cobrando}
            >
              {cobrando ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.buttonText}>
                  Confirmar pago
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cancelPaymentButton}
              onPress={() => setPedidoParaCobrar(null)}
              disabled={cobrando}
            >
              <Text style={styles.cancelPaymentText}>
                Cancelar
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    );
  };

  const renderAvisosPagosPendientes = () => {
    if (
      !puedeCobrar(rol) ||
      pagosPendientesVerificacion.length === 0
    ) {
      return null;
    }

    return (
      <View style={styles.pendingPaymentBox}>
        <Text style={styles.pendingPaymentText}>
          Hay cobros cuyo resultado necesita verificación. No vuelvas a
          registrarlos hasta confirmar el estado con el servidor.
        </Text>
        {pagosPendientesVerificacion.map(pedidoId => (
          <TouchableOpacity
            key={pedidoId}
            style={styles.verifyPaymentButton}
            onPress={() => verificarPagoPendiente(pedidoId)}
          >
            <Text style={styles.buttonText}>
              Verificar pedido #{pedidoId}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  // =============================
  // PEDIDOS PARA COCINA
  // =============================

  const pedidosCocina =
    pedidos.filter(
      pedido =>
        pedido.estado === 'RECIBIDO' ||
        pedido.estado ===
          'EN_PREPARACION'
    );

  // =============================
  // PEDIDOS LISTOS CAJERO
  // =============================

  const pedidosListos =
    pedidos.filter(
      pedido =>
        pedido.estado === 'LISTO'
    );

  // =============================
  // CARD GENERAL
  // =============================

  const PedidoCard = ({
    pedido,
    tipo
  }) => {

    return (

      <View style={styles.pedidoCard}>

        <View
          style={
            styles.cardHeader
          }
        >

          <View>

            <Text
              style={
                styles.pedidoTitle
              }
            >
              {typeof pedido.clienteOMesa === 'string' &&
              pedido.clienteOMesa.trim()
                ? pedido.clienteOMesa
                :
                'Cliente'}
            </Text>

            <Text
              style={
                styles.pedidoNumero
              }
            >
              Pedido #{pedido.id}
            </Text>

          </View>

          <View
            style={[
              styles.estadoBadge,
              {
                backgroundColor:
                  `${colorEstado(
                    pedido.estado
                  )}18`
              }
            ]}
          >

            <Text
              style={[
                styles.estadoBadgeText,
                {
                  color:
                    colorEstado(
                      pedido.estado
                    )
                }
              ]}
            >
              {formatearEstado(
                pedido.estado
              )}
            </Text>

          </View>

        </View>

        {pedido.codigoCorto && (

          <View style={styles.codigoBox}>

            <Text
              style={
                styles.codigoLabel
              }
            >
              Código
            </Text>

            <Text
              style={
                styles.codigoTexto
              }
            >
              {pedido.codigoCorto}
            </Text>

          </View>

        )}

        <Text style={styles.total}>
          Total:{' '}
          {Number.isFinite(Number(pedido.total)) &&
          Number(pedido.total) >= 0
            ? `$${Number(pedido.total).toFixed(2)}`
            : 'No disponible'}
        </Text>

        {/* ======================
            COCINA
        ====================== */}

        {tipo === 'COCINA' &&
          pedido.estado ===
            'RECIBIDO' && (

          <TouchableOpacity
            style={
              styles.primaryButton
            }

            onPress={() =>
              actualizarEstado(
                pedido,
                'EN_PREPARACION'
              )
            }
          >

            <Text
              style={
                styles.buttonText
              }
            >
              👨‍🍳 Iniciar preparación
            </Text>

          </TouchableOpacity>

        )}

        {tipo === 'COCINA' &&
          pedido.estado ===
            'EN_PREPARACION' && (

          <TouchableOpacity
            style={
              styles.greenButton
            }

            onPress={() =>
              actualizarEstado(
                pedido,
                'LISTO'
              )
            }
          >

            <Text
              style={
                styles.buttonText
              }
            >
              ✓ Marcar como listo
            </Text>

          </TouchableOpacity>

        )}

        {/* ======================
            CAJERO
        ====================== */}

        {tipo === 'CAJERO' &&
          pedido.estado ===
            'LISTO' && (

          <TouchableOpacity
            style={
              styles.greenButton
            }

            onPress={() =>
              actualizarEstado(
                pedido,
                'ENTREGADO'
              )
            }
          >

            <Text
              style={
                styles.buttonText
              }
            >
              ✓ Marcar como entregado
            </Text>

          </TouchableOpacity>

        )}

        {tipo === 'ADMINISTRADOR' &&
          pedido.estado ===
            'PENDIENTE_PAGO' && (

          <TouchableOpacity
            style={
              styles.greenButton
            }

            onPress={() =>
              abrirFormularioCobro(pedido)
            }
          >

            <Text
              style={
                styles.buttonText
              }
            >
              💳 Confirmar pago
            </Text>

          </TouchableOpacity>

        )}

      </View>

    );
  };

  // =============================
  // CARGA INICIAL
  // =============================

  if (
    loading &&
    pedidos.length === 0
  ) {

    return (

      <View
        style={
          styles.loadingContainer
        }
      >

        <ActivityIndicator
          size="large"
          color="#FF7A00"
        />

        <Text
          style={
            styles.loadingText
          }
        >
          Cargando pedidos...
        </Text>

      </View>

    );
  }

  if (!ROLES.includes(rol)) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>
          Acceso denegado
        </Text>
        <Text style={styles.empty}>
          Tu cuenta no tiene un rol válido para consultar pedidos.
        </Text>
        <TouchableOpacity
          onPress={onBack}
          style={styles.backButton}
        >
          <Text style={styles.backText}>
            ← Volver
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  // =============================
  // COCINA
  // =============================

  if (rol === 'COCINA') {

    return (

      <View style={styles.container}>

        <TouchableOpacity
          onPress={onBack}
          style={
            styles.backButton
          }
        >

          <Text
            style={
              styles.backText
            }
          >
            ← Volver
          </Text>

        </TouchableOpacity>

        <Text style={styles.brand}>
          EasyMenu
        </Text>

        <Text style={styles.title}>
          Pedidos de Cocina
        </Text>

        <Text style={styles.subtitle}>
          Pedidos recibidos y en preparación
        </Text>

        <FlatList
          data={pedidosCocina}

          keyExtractor={(item, index) =>
            item.id?.toString?.() || `pedido-${index}`
          }

          renderItem={({ item }) => (

            <PedidoCard
              pedido={item}
              tipo="COCINA"
            />

          )}

          refreshControl={

            <RefreshControl
              refreshing={
                refrescando
              }

              onRefresh={
                refrescar
              }

              tintColor="#FF7A00"
            />

          }

          ListEmptyComponent={

            <View
              style={
                styles.emptyBox
              }
            >

              <Text
                style={
                  styles.emptyIcon
                }
              >
                👨‍🍳
              </Text>

              <Text
                style={
                  styles.emptyTitle
                }
              >
                Cocina al día
              </Text>

              <Text
                style={
                  styles.empty
                }
              >
                No hay pedidos pendientes de preparación.
              </Text>

            </View>

          }
        />

      </View>

    );
  }

  // =============================
  // CAJERO
  // =============================

  if (rol === 'CAJERO') {

    return (

      <View style={styles.container}>

        <TouchableOpacity
          onPress={onBack}
          style={
            styles.backButton
          }
        >

          <Text
            style={
              styles.backText
            }
          >
            ← Volver
          </Text>

        </TouchableOpacity>

        <Text style={styles.brand}>
          EasyMenu
        </Text>

        <Text style={styles.title}>
          Caja y Pedidos
        </Text>

        <Text style={styles.subtitle}>
          Cobra pedidos y registra entregas
        </Text>

        {renderAvisosPagosPendientes()}

        {/* BUSCAR CÓDIGO */}

        <View
          style={
            styles.buscarCard
          }
        >

          <Text
            style={
              styles.sectionTitle
            }
          >
            Cobrar pedido
          </Text>

          <Text
            style={
              styles.sectionDescription
            }
          >
            Ingresa el código corto que proporciona el cliente.
          </Text>

          <View
            style={
              styles.searchRow
            }
          >

            <TextInput
              style={
                styles.searchInput
              }

              placeholder="Ej. A8301F"

              value={codigo}

              onChangeText={
                setCodigo
              }

              autoCapitalize="characters"

              maxLength={10}
            />

            <TouchableOpacity
              style={
                styles.searchButton
              }

              onPress={
                buscarPorCodigo
              }

              disabled={buscando}
            >

              {buscando ? (

                <ActivityIndicator
                  color="#fff"
                />

              ) : (

                <Text
                  style={
                    styles.buttonText
                  }
                >
                  Buscar
                </Text>

              )}

            </TouchableOpacity>

          </View>

        </View>

        {/* PEDIDO ENCONTRADO */}

        {pedidoBuscado && (

          <View
            style={
              styles.resultadoBox
            }
          >

            <Text
              style={
                styles.resultadoTitle
              }
            >
              Pedido encontrado
            </Text>

            <Text
              style={
                styles.resultadoCodigo
              }
            >
              {pedidoBuscado.codigoCorto}
            </Text>

            <Text
              style={
                styles.resultadoInfo
              }
            >
              {typeof pedidoBuscado.clienteOMesa === 'string'
                ? pedidoBuscado.clienteOMesa
                : 'Cliente'}
            </Text>

            <Text
              style={
                styles.resultadoInfo
              }
            >
              Estado:{' '}
              {formatearEstado(
                pedidoBuscado.estado
              )}
            </Text>

            <Text
              style={
                styles.resultadoTotal
              }
            >
              $
              {Number(
                pedidoBuscado.total ||
                0
              ).toFixed(2)}
            </Text>

            {pedidoBuscado.estado ===
              'PENDIENTE_PAGO' &&
              !pagosPendientesRef.current.has(
                Number(pedidoBuscado.id)
              ) && (

              <TouchableOpacity
                style={
                  styles.greenButton
                }

                onPress={() =>
                  abrirFormularioCobro(
                    pedidoBuscado
                  )
                }
              >

                <Text
                  style={
                    styles.buttonText
                  }
                >
                  💳 Confirmar pago
                </Text>

              </TouchableOpacity>

            )}

            {(pedidoBuscado.estado !==
              'PENDIENTE_PAGO' ||
              pagosPendientesRef.current.has(
                Number(pedidoBuscado.id)
              )) && (

              <Text
                style={
                  styles.infoMessage
                }
              >
                {pagosPendientesRef.current.has(
                  Number(pedidoBuscado.id)
                )
                  ? 'El resultado del cobro requiere verificación antes de intentar otro.'
                  : 'Este pedido ya no está pendiente de pago.'}
              </Text>

            )}

          </View>

        )}

        <Text
          style={
            styles.listTitle
          }
        >
          Pedidos listos para entregar
        </Text>

        <FlatList
          data={pedidosListos}

          keyExtractor={(item, index) =>
            item.id?.toString?.() || `pedido-${index}`
          }

          renderItem={({ item }) => (

            <PedidoCard
              pedido={item}
              tipo="CAJERO"
            />

          )}

          refreshControl={

            <RefreshControl
              refreshing={
                refrescando
              }

              onRefresh={
                refrescar
              }

              tintColor="#FF7A00"
            />

          }

          ListEmptyComponent={

            <Text style={styles.empty}>
              No hay pedidos listos para entregar.
            </Text>

          }
        />

        {renderFormularioCobro()}

      </View>

    );
  }

  // =============================
  // ADMINISTRADOR
  // =============================

  return (

    <View style={styles.container}>

      <TouchableOpacity
        onPress={onBack}
        style={styles.backButton}
      >

        <Text style={styles.backText}>
          ← Volver
        </Text>

      </TouchableOpacity>

      <Text style={styles.brand}>
        EasyMenu
      </Text>

      <Text style={styles.title}>
        Gestión de Pedidos
      </Text>

      <Text style={styles.subtitle}>
        Consulta general de pedidos
      </Text>

      {renderAvisosPagosPendientes()}

      <View
        style={
          styles.adminResumen
        }
      >

        <View
          style={
            styles.resumenItem
          }
        >
          <Text
            style={
              styles.resumenNumero
            }
          >
            {pedidos.length}
          </Text>

          <Text
            style={
              styles.resumenLabel
            }
          >
            Pedidos
          </Text>
        </View>

        <View
          style={
            styles.resumenItem
          }
        >
          <Text
            style={
              styles.resumenNumero
            }
          >
            {
              pedidos.filter(
                p =>
                  p.estado ===
                  'RECIBIDO' ||
                  p.estado ===
                  'EN_PREPARACION' ||
                  p.estado ===
                  'LISTO'
              ).length
            }
          </Text>

          <Text
            style={
              styles.resumenLabel
            }
          >
            Activos
          </Text>
        </View>

        <View
          style={
            styles.resumenItem
          }
        >
          <Text
            style={
              styles.resumenNumero
            }
          >
            {
              pedidos.filter(
                p =>
                  p.estado ===
                  'ENTREGADO'
              ).length
            }
          </Text>

          <Text
            style={
              styles.resumenLabel
            }
          >
            Entregados
          </Text>
        </View>

      </View>

      <FlatList
        data={pedidos}

        keyExtractor={(item, index) =>
          item.id?.toString?.() || `pedido-${index}`
        }

        renderItem={({ item }) => (

          <PedidoCard
            pedido={item}
            tipo="ADMINISTRADOR"
          />

        )}

        refreshControl={

          <RefreshControl
            refreshing={
              refrescando
            }

            onRefresh={
              refrescar
            }

            tintColor="#FF7A00"
          />

        }

        ListEmptyComponent={

          <Text style={styles.empty}>
            No hay pedidos registrados.
          </Text>

        }
      />

      {renderFormularioCobro()}

    </View>

  );
}

// =============================
// ESTILOS
// =============================

const styles = StyleSheet.create({

  container: {
    flex: 1,
    backgroundColor: '#FFF7F0',
    paddingHorizontal: 20,
    paddingTop: 50
  },

  loadingContainer: {
    flex: 1,
    backgroundColor: '#FFF7F0',
    justifyContent: 'center',
    alignItems: 'center'
  },

  loadingText: {
    color: '#777',
    marginTop: 12
  },

  backButton: {
    marginBottom: 12,
    alignSelf: 'flex-start'
  },

  backText: {
    color: '#FF7A00',
    fontWeight: 'bold',
    fontSize: 15
  },

  brand: {
    color: '#FF7A00',
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 5
  },

  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#222'
  },

  subtitle: {
    color: '#777',
    fontSize: 14,
    marginTop: 5,
    marginBottom: 20
  },

  pedidoCard: {
    backgroundColor: '#fff',
    padding: 17,
    borderRadius: 17,
    marginBottom: 13,
    elevation: 2
  },

  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start'
  },

  pedidoTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#222'
  },

  pedidoNumero: {
    color: '#888',
    fontSize: 12,
    marginTop: 3
  },

  estadoBadge: {
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 6
  },

  estadoBadgeText: {
    fontSize: 11,
    fontWeight: 'bold'
  },

  codigoBox: {
    marginTop: 15
  },

  codigoLabel: {
    color: '#999',
    fontSize: 11
  },

  codigoTexto: {
    color: '#222',
    fontSize: 18,
    fontWeight: 'bold'
  },

  total: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#222',
    marginTop: 12,
    marginBottom: 8
  },

  primaryButton: {
    backgroundColor: '#FF7A00',
    padding: 13,
    borderRadius: 11,
    marginTop: 10
  },

  greenButton: {
    backgroundColor: '#2E7D32',
    padding: 13,
    borderRadius: 11,
    marginTop: 10
  },

  buttonDisabled: {
    opacity: 0.6
  },

  buttonText: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: 'bold'
  },

  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.45)'
  },

  paymentModal: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 20,
    elevation: 5
  },

  paymentTitle: {
    color: '#222',
    fontSize: 21,
    fontWeight: 'bold',
    textAlign: 'center'
  },

  paymentDescription: {
    color: '#666',
    fontSize: 14,
    marginTop: 10,
    textAlign: 'center'
  },

  paymentTotal: {
    color: '#222',
    fontSize: 18,
    fontWeight: 'bold',
    marginTop: 8,
    marginBottom: 18,
    textAlign: 'center'
  },

  paymentLabel: {
    color: '#444',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8
  },

  paymentMethods: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 15
  },

  paymentMethod: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 9,
    marginRight: 7,
    marginBottom: 7,
    paddingHorizontal: 10,
    paddingVertical: 9
  },

  paymentMethodSelected: {
    backgroundColor: '#FFF1E5',
    borderColor: '#FF7A00'
  },

  paymentMethodText: {
    color: '#444',
    fontSize: 12,
    fontWeight: '600'
  },

  paymentMethodTextSelected: {
    color: '#C45E00'
  },

  paymentInput: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 10,
    backgroundColor: '#FAFAFA',
    color: '#222',
    fontSize: 16,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 11
  },

  paymentNotice: {
    color: '#666',
    lineHeight: 20,
    marginBottom: 7
  },

  cancelPaymentButton: {
    alignItems: 'center',
    paddingVertical: 12
  },

  cancelPaymentText: {
    color: '#666',
    fontWeight: '600'
  },

  buscarCard: {
    backgroundColor: '#fff',
    padding: 17,
    borderRadius: 17,
    marginBottom: 18,
    elevation: 2
  },

  sectionTitle: {
    color: '#222',
    fontSize: 18,
    fontWeight: 'bold'
  },

  sectionDescription: {
    color: '#777',
    marginTop: 5,
    marginBottom: 13,
    fontSize: 13
  },

  searchRow: {
    flexDirection: 'row'
  },

  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 11,
    paddingHorizontal: 13,
    backgroundColor: '#FAFAFA',
    marginRight: 8
  },

  searchButton: {
    backgroundColor: '#FF7A00',
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 11
  },

  resultadoBox: {
    backgroundColor: '#222',
    borderRadius: 17,
    padding: 18,
    marginBottom: 20
  },

  resultadoTitle: {
    color: '#AAA',
    fontSize: 12
  },

  resultadoCodigo: {
    color: '#FF7A00',
    fontSize: 25,
    fontWeight: 'bold',
    marginTop: 3
  },

  resultadoInfo: {
    color: '#EEE',
    marginTop: 6
  },

  resultadoTotal: {
    color: '#fff',
    fontSize: 22,
    fontWeight: 'bold',
    marginTop: 10
  },

  infoMessage: {
    color: '#CCC',
    marginTop: 12,
    fontSize: 12
  },

  pendingPaymentBox: {
    backgroundColor: '#FFF0D9',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16
  },

  pendingPaymentText: {
    color: '#8A4B08',
    textAlign: 'center',
    marginBottom: 8
  },

  verifyPaymentButton: {
    backgroundColor: '#9A4D00',
    padding: 11,
    borderRadius: 10,
    marginTop: 6
  },

  listTitle: {
    fontSize: 18,
    color: '#222',
    fontWeight: 'bold',
    marginBottom: 12
  },

  emptyBox: {
    marginTop: 70,
    alignItems: 'center'
  },

  emptyIcon: {
    fontSize: 40
  },

  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#222',
    marginTop: 10
  },

  empty: {
    textAlign: 'center',
    color: '#888',
    marginTop: 8,
    marginBottom: 30
  },

  adminResumen: {
    flexDirection: 'row',
    marginBottom: 20
  },

  resumenItem: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingVertical: 12,
    marginHorizontal: 3,
    alignItems: 'center',
    elevation: 1
  },

  resumenNumero: {
    color: '#FF7A00',
    fontSize: 22,
    fontWeight: 'bold'
  },

  resumenLabel: {
    color: '#777',
    fontSize: 11,
    marginTop: 3
  }

}); 
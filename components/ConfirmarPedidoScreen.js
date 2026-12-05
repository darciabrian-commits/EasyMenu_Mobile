import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StatusBar
} from 'react-native';

import { apiService } from '../services/api';
import {
  adquirirBloqueo,
  crearItemsPedido,
  esRechazoDefinitivoPedido,
  precioValido,
  validarCarrito,
  uuidV4Valido
} from '../services/pedidoUtils';

export default function ConfirmarPedidoScreen({
  carrito,
  onBack,
  onPedidoCreado,
  onIniciarPedido,
  onPrepararReintento,
  onResultadoPedidoDesconocido,
  onPedidoRechazado,
  onPedidoEnviandoChange,
  intentoPendiente = null
}) {
  const [clienteOMesa, setClienteOMesa] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [resultadoIndeterminado, setResultadoIndeterminado] =
    useState(false);
  const pedidoEnCurso = useRef(false);
  const [ahora, setAhora] = useState(Date.now());
  const carritoActual = Array.isArray(carrito) ? carrito : [];
  const payloadPendiente = intentoPendiente?.payload;
  const esperaConocida = Number.isSafeInteger(intentoPendiente?.retryAt);
  const tieneIntentoRecuperable =
    uuidV4Valido(intentoPendiente?.idempotencyKey) &&
    payloadPendiente;
  const puedeReintentar = Boolean(
    tieneIntentoRecuperable &&
    (!esperaConocida || ahora >= intentoPendiente.retryAt)
  );
  const tiempoEspera = esperaConocida
    ? Math.max(0, intentoPendiente.retryAt - ahora)
    : 0;

  const total = useMemo(() => {
    return carritoActual.reduce(
      (suma, item) =>
        suma + (
          precioValido(item?.precio) &&
          Number.isSafeInteger(item?.cantidad) &&
          item.cantidad > 0
            ? Number(item.precio) * item.cantidad
            : 0
        ),
      0
    );
  }, [carritoActual]);
  const errorCarrito = validarCarrito(carrito);

  useEffect(() => {
    if (!esperaConocida) {
      return undefined;
    }

    const timer = setInterval(() => {
      const currentTime = Date.now();
      setAhora(currentTime);
      if (currentTime >= intentoPendiente.retryAt) {
        clearInterval(timer);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [esperaConocida, intentoPendiente?.retryAt]);

  const confirmarPedido = async () => {
    if (pedidoEnCurso.current) {
      return;
    }

    const reintento = Boolean(intentoPendiente);
    if (reintento) {
      if (!puedeReintentar) {
        Alert.alert(
          'Intento pendiente',
          'Este intento no puede reintentarse todavía. Si fue guardado por una versión anterior, confirma primero su estado con el personal.'
        );
        return;
      }
    } else {
      if (resultadoIndeterminado) {
        Alert.alert(
          'Pedido pendiente de verificación',
          'No vuelvas a enviar el pedido hasta recuperar el intento guardado.'
        );
        return;
      }

      if (!clienteOMesa.trim()) {
        Alert.alert(
          'Dato requerido',
          'Ingresa tu nombre o número de mesa.'
        );
        return;
      }

      if (errorCarrito) {
        Alert.alert('Revisa tu pedido', errorCarrito);
        return;
      }
    }

    let pedido;
    if (!reintento) {
      try {
        pedido = {
          clienteOMesa: clienteOMesa.trim(),
          items: crearItemsPedido(carrito)
        };
      } catch (error) {
        Alert.alert('Revisa tu pedido', error.message);
        return;
      }
    }

    if (!adquirirBloqueo(pedidoEnCurso)) {
      return;
    }

    setEnviando(true);
    onPedidoEnviandoChange?.(true);
    let solicitudEnviada = false;
    try {
      const intento = reintento
        ? await onPrepararReintento?.()
        : await onIniciarPedido?.(pedido);
      if (
        !intento ||
        !uuidV4Valido(intento.idempotencyKey) ||
        !intento.payload
      ) {
        throw new Error(
          'No fue posible recuperar una clave y un contenido de pedido válidos.'
        );
      }
      const solicitudPedido = apiService.createPedido(
        intento.payload,
        intento.idempotencyKey
      );
      solicitudEnviada = true;
      const respuesta = await solicitudPedido;

      await onPedidoCreado(respuesta);
    } catch (error) {
      if (!solicitudEnviada) {
        Alert.alert(
          'No se envió el pedido',
          error?.message ||
            'No fue posible preparar un registro seguro del intento.'
        );
      } else if (esRechazoDefinitivoPedido(error?.status)) {
        const intentoResuelto =
          await onPedidoRechazado?.();
        if (intentoResuelto === false) {
          setResultadoIndeterminado(true);
          Alert.alert(
            'Pedido rechazado, verificación local pendiente',
            'El servidor rechazó esta solicitud, pero no se pudo actualizar el registro local. Consulta con el personal antes de enviar otro pedido.'
          );
        } else {
          Alert.alert(
            error.status === 400
              ? 'Pedido rechazado'
              : error.status === 401
                ? 'Sesión no válida'
                : error.status === 403
                  ? 'Operación no permitida'
                  : error.status === 429
                    ? 'Demasiadas solicitudes'
                    : 'Pedido rechazado',
            error?.message ||
              'El servidor rechazó la solicitud. Revisa la información antes de intentarlo de nuevo.'
          );
        }
      } else {
        setResultadoIndeterminado(true);
        await onResultadoPedidoDesconocido?.(error);
        Alert.alert(
          error?.status === 429
            ? 'Límite de solicitudes'
            : 'Resultado pendiente de verificación',
          error?.status === 429
            ? Number.isFinite(error.retryAfterMs)
              ? `Espera ${Math.ceil(error.retryAfterMs / 1000)} segundos antes de reintentar el mismo pedido.`
              : 'El servidor limitó las solicitudes. Reintenta únicamente el mismo pedido; no se creará una clave nueva.'
            : 'No es posible confirmar si el servidor procesó el pedido. Reintenta únicamente esta operación con la misma clave o consulta con el personal.'
        );
      }
    } finally {
      pedidoEnCurso.current = false;
      setEnviando(false);
      onPedidoEnviandoChange?.(false);
    }
  };

  const renderItem = ({ item }) => (
    <View style={styles.item}>
      <View style={styles.itemInfo}>
        <Text style={styles.itemName}>
          {typeof item?.nombre === 'string' && item.nombre.trim()
            ? item.nombre
            : intentoPendiente
              ? `Producto #${item?.productoId ?? '—'}`
              : 'Producto no disponible'}
        </Text>

        <Text style={styles.itemQuantity}>
          Cantidad: {item?.cantidad ?? '—'}
        </Text>
      </View>

      <Text style={styles.itemSubtotal}>
        {precioValido(item?.precio) &&
        Number.isSafeInteger(item?.cantidad) &&
        item.cantidad > 0
          ? `$${(Number(item.precio) * item.cantidad).toFixed(2)}`
          : '—'}
      </Text>
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={styles.keyboardAvoiding}
      behavior={Platform.OS === 'android' ? 'height' : 'padding'}
    >
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          disabled={enviando}
          accessibilityRole="button"
          accessibilityLabel="Volver al carrito"
        >
          <Text style={styles.backText}>
            ←
          </Text>
        </TouchableOpacity>

        <View>
          <Text style={styles.title}>
            Confirmar pedido
          </Text>

          <Text style={styles.subtitle}>
            Revisa antes de enviar
          </Text>
        </View>
      </View>

      <Text style={styles.label}>
        Nombre o número de mesa
      </Text>

      <TextInput
        style={styles.input}
        placeholder="Ej. Mesa 4 o Brian"
        placeholderTextColor="#999"
        value={
          typeof payloadPendiente?.clienteOMesa === 'string'
            ? payloadPendiente.clienteOMesa
            : clienteOMesa
        }
        onChangeText={setClienteOMesa}
        editable={!enviando && !intentoPendiente}
        returnKeyType="done"
        onSubmitEditing={Keyboard.dismiss}
        accessibilityLabel="Nombre o número de mesa"
      />

      <Text style={styles.sectionTitle}>
        {intentoPendiente
          ? 'Contenido inmutable del intento pendiente'
          : 'Resumen del pedido'}
      </Text>

      {!intentoPendiente && errorCarrito && (
        <Text style={styles.validationError}>
          {errorCarrito}
        </Text>
      )}

      {(resultadoIndeterminado || intentoPendiente) && (
        <Text style={styles.pendingMessage}>
          {tieneIntentoRecuperable
            ? `El reintento conservará la misma clave y el mismo contenido (${intentoPendiente.idempotencyKey}).`
            : 'Este intento anterior no contiene una clave y un contenido recuperables. No se enviará un pedido nuevo; confirma su estado con el personal.'}
        </Text>
      )}

      <FlatList
        data={
          intentoPendiente
            ? payloadPendiente?.items || []
            : carritoActual
        }
        keyExtractor={(item, index) =>
          item?.id?.toString?.() || `invalido-${index}`
        }
        renderItem={renderItem}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={
          styles.lista
        }
      />

      <View style={styles.footer}>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>
            Total
          </Text>

          <Text style={styles.total}>
            {intentoPendiente ? 'No disponible' : `$${total.toFixed(2)}`}
          </Text>
        </View>

        {tiempoEspera > 0 && (
          <Text style={styles.validationError}>
            Reintento disponible en {Math.ceil(tiempoEspera / 1000)} s.
          </Text>
        )}

        <TouchableOpacity
          style={[
            styles.confirmButton,
            enviando &&
              styles.confirmButtonDisabled,
            !intentoPendiente && Boolean(errorCarrito) &&
              styles.confirmButtonDisabled,
            Boolean(intentoPendiente) && !puedeReintentar &&
              styles.confirmButtonDisabled,
            resultadoIndeterminado && !intentoPendiente &&
              styles.confirmButtonDisabled
          ]}
          onPress={confirmarPedido}
          disabled={
            enviando ||
            (!intentoPendiente && Boolean(errorCarrito)) ||
            (resultadoIndeterminado && !intentoPendiente) ||
            (Boolean(intentoPendiente) && !puedeReintentar)
          }
          accessibilityRole="button"
          accessibilityLabel={
            intentoPendiente
              ? 'Reintentar el mismo pedido'
              : 'Confirmar pedido'
          }
        >
          {enviando ? (
            <ActivityIndicator
              color="#222"
            />
          ) : (
            <Text style={styles.confirmText}>
              {intentoPendiente
                ? 'Reintentar mismo pedido'
                : 'Confirmar pedido'}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
    </KeyboardAvoidingView>
  );
}

const topInset = Platform.OS === 'android'
  ? (StatusBar.currentHeight || 24)
  : 16;

const styles = StyleSheet.create({
  keyboardAvoiding: {
    flex: 1
  },

  container: {
    flex: 1,
    backgroundColor: '#FFF7F0',
    paddingTop: topInset + 12,
    paddingHorizontal: 20
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 25
  },

  backButton: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
    elevation: 2
  },

  backText: {
    fontSize: 25,
    color: '#222',
    fontWeight: 'bold'
  },

  title: {
    fontSize: 27,
    fontWeight: 'bold',
    color: '#222'
  },

  subtitle: {
    color: '#777',
    marginTop: 2
  },

  label: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#444',
    marginBottom: 8
  },

  input: {
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    marginBottom: 24,
    elevation: 2
  },

  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#222',
    marginBottom: 12
  },

  validationError: {
    color: '#c62828',
    marginBottom: 10,
    textAlign: 'center'
  },

  pendingMessage: {
    color: '#9A4D00',
    backgroundColor: '#FFF0D9',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
    textAlign: 'center'
  },

  lista: {
    paddingBottom: 180
  },

  item: {
    backgroundColor: '#fff',
    borderRadius: 15,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 2
  },

  itemInfo: {
    flex: 1
  },

  itemName: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#222',
    marginBottom: 5
  },

  itemQuantity: {
    color: '#777'
  },

  itemSubtotal: {
    color: '#8A4300',
    fontSize: 18,
    fontWeight: 'bold'
  },

  footer: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 25,
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 18,
    elevation: 5
  },

  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 15
  },

  totalLabel: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#222'
  },

  total: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#8A4300'
  },

  confirmButton: {
    backgroundColor: '#FF7A00',
    paddingVertical: 16,
    borderRadius: 14,
    alignItems: 'center'
  },

  confirmButtonDisabled: {
    opacity: 0.6
  },

  confirmText: {
    color: '#222',
    fontSize: 16,
    fontWeight: 'bold'
  }
});
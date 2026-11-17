import React, { useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert
} from 'react-native';

import { apiService } from '../services/api';
import {
  adquirirBloqueo,
  crearItemsPedido,
  precioValido,
  validarCarrito
} from '../services/pedidoUtils';

export default function ConfirmarPedidoScreen({
  carrito,
  onBack,
  onPedidoCreado,
  onIniciarPedido,
  onResultadoPedidoDesconocido,
  onPedidoRechazado,
  pedidoPendienteVerificacion = false
}) {
  const [clienteOMesa, setClienteOMesa] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [resultadoIndeterminado, setResultadoIndeterminado] =
    useState(false);
  const pedidoEnCurso = useRef(false);
  const carritoActual = Array.isArray(carrito) ? carrito : [];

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

  const confirmarPedido = async () => {
    if (pedidoEnCurso.current) {
      return;
    }

    if (pedidoPendienteVerificacion || resultadoIndeterminado) {
      Alert.alert(
        'Pedido pendiente de verificación',
        'No vuelvas a enviar el pedido. Consulta con el personal antes de intentarlo de nuevo.'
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
      Alert.alert(
        'Revisa tu pedido',
        errorCarrito
      );
      return;
    }

    let pedido;
    try {
      pedido = {
        clienteOMesa: clienteOMesa.trim(),
        items: crearItemsPedido(carrito)
      };
    } catch (error) {
      Alert.alert('Revisa tu pedido', error.message);
      return;
    }

    if (!adquirirBloqueo(pedidoEnCurso)) {
      return;
    }

    setEnviando(true);
    let intentoIniciado = false;
    let solicitudEnviada = false;
    try {
      await onIniciarPedido?.();
      intentoIniciado = true;
      const solicitudPedido = apiService.createPedido(pedido);
      solicitudEnviada = true;
      const respuesta = await solicitudPedido;

      await onPedidoCreado(respuesta);
    } catch (error) {
      console.log(error);

      if (!solicitudEnviada) {
        if (intentoIniciado) {
          await onPedidoRechazado?.();
        }
        Alert.alert(
          'No se envió el pedido',
          error?.message ||
            'No fue posible preparar un registro seguro del intento.'
        );
      } else if (
        Number.isInteger(error?.status) &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 409
      ) {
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
          'Resultado pendiente de verificación',
          'No es posible confirmar si el servidor procesó el pedido. No lo envíes de nuevo; consulta con el personal antes de realizar otro intento.'
        );
      }
    } finally {
      pedidoEnCurso.current = false;
      setEnviando(false);
    }
  };

  const renderItem = ({ item }) => (
    <View style={styles.item}>
      <View style={styles.itemInfo}>
        <Text style={styles.itemName}>
          {typeof item?.nombre === 'string' && item.nombre.trim()
            ? item.nombre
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
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          disabled={enviando}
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
        value={clienteOMesa}
        onChangeText={setClienteOMesa}
        editable={!enviando}
      />

      <Text style={styles.sectionTitle}>
        Resumen del pedido
      </Text>

      {errorCarrito && (
        <Text style={styles.validationError}>
          {errorCarrito}
        </Text>
      )}

      {(resultadoIndeterminado || pedidoPendienteVerificacion) && (
        <Text style={styles.pendingMessage}>
          Este pedido requiere verificación. No vuelvas a enviarlo;
          consulta con el personal.
        </Text>
      )}

      <FlatList
        data={carritoActual}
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
            ${total.toFixed(2)}
          </Text>
        </View>

        <TouchableOpacity
          style={[
            styles.confirmButton,
            enviando &&
              styles.confirmButtonDisabled,
            Boolean(errorCarrito) &&
              styles.confirmButtonDisabled,
            (resultadoIndeterminado || pedidoPendienteVerificacion) &&
              styles.confirmButtonDisabled
          ]}
          onPress={confirmarPedido}
          disabled={
            enviando ||
            Boolean(errorCarrito) ||
            resultadoIndeterminado ||
            pedidoPendienteVerificacion
          }
        >
          {enviando ? (
            <ActivityIndicator
              color="#fff"
            />
          ) : (
            <Text style={styles.confirmText}>
              Confirmar pedido
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF7F0',
    paddingTop: 55,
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
    color: '#FF7A00',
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
    color: '#FF7A00'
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
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold'
  }
});
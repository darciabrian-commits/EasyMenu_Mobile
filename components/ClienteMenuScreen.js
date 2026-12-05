import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StatusBar
} from 'react-native';

import { apiService } from '../services/api';
import {
  precioValido,
  productoDisponible
} from '../services/pedidoUtils';

const normalizarCategoria = (categoria) => {
  if (typeof categoria !== 'string' || !categoria.trim()) {
    return 'Otros';
  }

  const valor = categoria
    .trim()
    .toUpperCase();

  if (valor === 'BEBIDA' || valor === 'BEBIDAS') {
    return 'Bebidas';
  }

  if (
    valor === 'PLATILLO' ||
    valor === 'PLATO PRINCIPAL'
  ) {
    return 'Plato Principal';
  }

  if (valor === 'POSTRE' || valor === 'POSTRES') {
    return 'Postres';
  }

  return categoria.trim();
};

export default function ClienteMenuScreen({
  carrito,
  setCarrito,
  pedidosCliente,
  intentoPedidoPendiente,
  onBack,
  onOpenCart,
  onViewOrders,
  onReanudarPedidoPendiente
}) {
  const [productos, setProductos] = useState([]);
  const [busqueda, setBusqueda] = useState('');
  const [categoria, setCategoria] = useState('Todos');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    cargarProductos();
  }, []);

  const cargarProductos = async () => {
    try {
      setCargando(true);
      setError('');

      const data = await apiService.getProductos();
      if (!Array.isArray(data)) {
        throw new Error('La API devolvió un menú no válido.');
      }

      const disponibles = data.filter(productoDisponible);

      setProductos(disponibles);
    } catch (err) {
      setError('No se pudo cargar el menú.');
    } finally {
      setCargando(false);
    }
  };

  const agregarAlCarrito = (producto) => {
    if (!productoDisponible(producto)) {
      return;
    }

    setCarrito(actual => {
      const carritoActual = Array.isArray(actual) ? actual : [];
      const existente = carritoActual.find(
        item => item.id === producto.id
      );

      if (existente) {
        return carritoActual.map(item =>
          item.id === producto.id
            ? {
                ...item,
                cantidad:
                  Number.isSafeInteger(item.cantidad) &&
                  item.cantidad > 0
                    ? item.cantidad + 1
                    : 1
              }
            : item
        );
      }

      return [
        ...carritoActual,
        {
          ...producto,
          cantidad: 1
        }
      ];
    });
  };

  const cantidadCarrito = useMemo(() => {
    return (Array.isArray(carrito) ? carrito : []).reduce(
      (total, item) =>
        total +
        (Number.isSafeInteger(item?.cantidad) && item.cantidad > 0
          ? item.cantidad
          : 0),
      0
    );
  }, [carrito]);

  const categorias = useMemo(() => {
    const lista = productos
      .map(producto =>
        normalizarCategoria(producto.categoria)
      )
      .filter(Boolean);

    return ['Todos', ...new Set(lista)];
  }, [productos]);

  const productosFiltrados = useMemo(() => {
    return productos.filter(producto => {
      const coincideNombre = producto.nombre
        .toLowerCase()
        .includes(busqueda.toLowerCase());

      const coincideCategoria =
        categoria === 'Todos' ||
        normalizarCategoria(producto.categoria) === categoria;

      return coincideNombre && coincideCategoria;
    });
  }, [productos, busqueda, categoria]);

  const renderProducto = ({ item }) => {
    return (
      <View style={styles.card}>
        <View style={styles.cardInfo}>
          <Text style={styles.productName}>
            {item.nombre}
          </Text>

          <Text style={styles.description}>
            {item.descripcion || 'Sin descripción'}
          </Text>

          <Text style={styles.category}>
            {normalizarCategoria(item.categoria)}
          </Text>

          <TouchableOpacity
            style={styles.addButton}
            activeOpacity={0.85}
            onPress={() => agregarAlCarrito(item)}
            accessibilityRole="button"
            accessibilityLabel={`Agregar ${item.nombre} al carrito`}
          >
            <Text style={styles.addButtonText}>
              + Agregar
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.price}>
          ${precioValido(item.precio)
            ? Number(item.precio).toFixed(2)
            : 'No disponible'}
        </Text>
      </View>
    );
  };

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
          accessibilityRole="button"
          accessibilityLabel="Volver a bienvenida"
        >
          <Text style={styles.backText}>
            ←
          </Text>
        </TouchableOpacity>

        <View style={styles.headerTextContainer}>
          <Text style={styles.title}>
            Nuestro menú
          </Text>

          <Text style={styles.subtitle}>
            Elige tus productos favoritos
          </Text>
        </View>

        <TouchableOpacity
          style={styles.cartButton}
          onPress={onOpenCart}
          accessibilityRole="button"
          accessibilityLabel={`Abrir carrito, ${cantidadCarrito} productos`}
        >
          <Text style={styles.cartIcon}>
            🛒
          </Text>

          {cantidadCarrito > 0 && (
            <View style={styles.cartBadge}>
              <Text style={styles.cartBadgeText}>
                {cantidadCarrito}
              </Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={styles.orderButton}
        activeOpacity={0.85}
        onPress={onViewOrders}
        accessibilityRole="button"
        accessibilityLabel="Mis pedidos y seguimiento por código"
      >
        <View>
          <Text style={styles.orderButtonTitle}>
            📋 Mis pedidos
          </Text>

          <Text style={styles.orderButtonCode}>
            {pedidosCliente.length === 0
              ? 'Consulta un pedido con su código'
              : pedidosCliente.length === 1
                ? '1 pedido guardado'
                : `${pedidosCliente.length} pedidos guardados`}
          </Text>
        </View>

        <Text style={styles.orderArrow}>
          ›
        </Text>
      </TouchableOpacity>

      {intentoPedidoPendiente && (
        <TouchableOpacity
          style={styles.pendingOrderButton}
          activeOpacity={0.85}
          onPress={onReanudarPedidoPendiente}
          accessibilityRole="button"
          accessibilityLabel="Revisar o reintentar pedido pendiente"
        >
          <Text style={styles.pendingOrderTitle}>
            ⚠️ Pedido pendiente de verificación
          </Text>
          <Text style={styles.pendingOrderText}>
            Revisa o reintenta la misma operación; no se creará un pedido nuevo.
          </Text>
        </TouchableOpacity>
      )}

      <TextInput
        style={styles.search}
        placeholder="Buscar producto..."
        placeholderTextColor="#999"
        value={busqueda}
        onChangeText={setBusqueda}
        returnKeyType="search"
        onSubmitEditing={Keyboard.dismiss}
        accessibilityLabel="Buscar producto"
      />

      <FlatList
        horizontal
        data={categorias}
        keyExtractor={item => item}
        showsHorizontalScrollIndicator={false}
        style={styles.categories}
        contentContainerStyle={styles.categoriesContent}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[
              styles.categoryButton,
              categoria === item &&
                styles.categoryButtonActive
            ]}
            onPress={() => setCategoria(item)}
            accessibilityRole="button"
            accessibilityState={{ selected: categoria === item }}
          >
            <Text
              style={[
                styles.categoryButtonText,
                categoria === item &&
                  styles.categoryButtonTextActive
              ]}
            >
              {item}
            </Text>
          </TouchableOpacity>
        )}
      />

      {cargando ? (
        <View style={styles.center}>
          <ActivityIndicator
            size="large"
            color="#8A4300"
          />

          <Text style={styles.loadingText}>
            Cargando menú...
          </Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.error}>
            {error}
          </Text>

          <TouchableOpacity
            style={styles.retryButton}
            onPress={cargarProductos}
            accessibilityRole="button"
          >
            <Text style={styles.retryText}>
              Reintentar
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={productosFiltrados}
          keyExtractor={item =>
            item.id.toString()
          }
          renderItem={renderProducto}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.productList}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              No se encontraron productos.
            </Text>
          }
        />
      )}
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
    marginBottom: 20
  },

  headerTextContainer: {
    flex: 1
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

  cartButton: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 2,
    marginLeft: 8
  },

  cartIcon: {
    fontSize: 24
  },

  cartBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FF7A00',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 5
  },

  cartBadgeText: {
    color: '#222',
    fontSize: 12,
    fontWeight: 'bold'
  },

  orderButton: {
    backgroundColor: '#222',
    borderRadius: 15,
    paddingHorizontal: 17,
    paddingVertical: 14,
    marginBottom: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    elevation: 2
  },

  orderButtonTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 3
  },

  orderButtonCode: {
    color: '#ddd',
    fontSize: 12
  },

  orderArrow: {
    color: '#FF7A00',
    fontSize: 32,
    fontWeight: 'bold'
  },

  pendingOrderButton: {
    backgroundColor: '#FFF0D9',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 13,
    marginBottom: 15
  },

  pendingOrderTitle: {
    color: '#8A4B08',
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 4
  },

  pendingOrderText: {
    color: '#75552E',
    fontSize: 12,
    lineHeight: 18
  },

  search: {
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    marginBottom: 18,
    elevation: 2
  },

  categories: {
    height: 70,
    maxHeight: 70,
    marginBottom: 18
  },

  categoriesContent: {
    paddingHorizontal: 4,
    paddingVertical: 6,
    paddingRight: 30,
    alignItems: 'center'
  },

  categoryButton: {
    backgroundColor: '#fff',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 24,
    marginRight: 10,
    minWidth: 100,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center'
  },

  categoryButtonActive: {
    backgroundColor: '#FF7A00'
  },

  categoryButtonText: {
    color: '#555',
    fontWeight: '600',
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center'
  },

  categoryButtonTextActive: {
    color: '#222'
  },

  productList: {
    paddingBottom: 30
  },

  card: {
    backgroundColor: '#fff',
    borderRadius: 17,
    padding: 18,
    marginBottom: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    elevation: 2
  },

  cardInfo: {
    flex: 1,
    paddingRight: 15
  },

  productName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#222',
    marginBottom: 5
  },

  description: {
    color: '#777',
    fontSize: 14,
    marginBottom: 8
  },

  category: {
    color: '#8A4300',
    fontSize: 12,
    fontWeight: 'bold',
    marginBottom: 12
  },

  addButton: {
    alignSelf: 'flex-start',
    backgroundColor: '#FF7A00',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 12
  },

  addButtonText: {
    color: '#222',
    fontWeight: 'bold',
    fontSize: 13
  },

  price: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#8A4300'
  },

  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center'
  },

  loadingText: {
    marginTop: 12,
    color: '#777'
  },

  error: {
    color: '#c62828',
    marginBottom: 15
  },

  retryButton: {
    backgroundColor: '#FF7A00',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12
  },

  retryText: {
    color: '#222',
    fontWeight: 'bold'
  },

  emptyText: {
    textAlign: 'center',
    color: '#777',
    marginTop: 40
  }
});
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { apiService, puedeConsultarResumenVentas } from '../services/api';
import {
  fechaActualLocal,
  fechaValida,
  formatearImporte
} from '../services/resumenVentasUtils';

const CAMPOS_RESUMEN = [
  ['Cantidad de cobros', 'cantidadCobrosRegistrados'],
  ['Total en efectivo', 'totalCobradoEfectivo', true],
  ['Total en tarjeta', 'totalCobradoTarjeta', true],
  ['Total en transferencia', 'totalCobradoTransferencia', true],
  ['Total bruto de ventas', 'totalBrutoVentas', true],
  ['Cantidad de reembolsos', 'cantidadReembolsosRegistrados'],
  ['Total reembolsado', 'totalReembolsos', true]
];

export default function ResumenVentasScreen({ rol, onBack }) {
  const [fecha, setFecha] = useState(fechaActualLocal);
  const [resumen, setResumen] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [fechaError, setFechaError] = useState('');
  const [retryAt, setRetryAt] = useState(null);
  const [ahora, setAhora] = useState(Date.now());

  useEffect(() => {
    if (!Number.isSafeInteger(retryAt) || retryAt <= Date.now()) {
      return undefined;
    }
    const timer = setInterval(() => {
      const currentTime = Date.now();
      setAhora(currentTime);
      if (currentTime >= retryAt) {
        setRetryAt(null);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAt]);

  const consultar = async (fechaConsulta = fecha) => {
    if (!fechaValida(fechaConsulta)) {
      setFechaError('Ingresa una fecha válida con formato YYYY-MM-DD.');
      setResumen(null);
      return;
    }

    if (Number.isSafeInteger(retryAt) && retryAt > Date.now()) {
      return;
    }

    setFechaError('');
    setCargando(true);
    setError('');
    try {
      const resultado = await apiService.getResumenVentas(fechaConsulta);
      setResumen(resultado);
      setRetryAt(null);
    } catch (consultaError) {
      if (
        consultaError?.status === 429 &&
        Number.isSafeInteger(consultaError.retryAfterMs) &&
        consultaError.retryAfterMs <= Number.MAX_SAFE_INTEGER - Date.now()
      ) {
        setRetryAt(Date.now() + consultaError.retryAfterMs);
      }
      const mensaje = consultaError?.status === 404
        ? 'El resumen de ventas no está disponible en la API configurada.'
        : consultaError?.message ||
          'No se pudo consultar el resumen de ventas. Inténtalo nuevamente.';
      setError(
        consultaError?.status === 429 &&
        Number.isFinite(consultaError.retryAfterMs)
          ? `${mensaje} Espera ${Math.ceil(consultaError.retryAfterMs / 1000)} segundos antes de actualizar.`
          : mensaje
      );
      setResumen(null);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (puedeConsultarResumenVentas(rol)) {
      consultar(fechaActualLocal());
    }
  }, [rol]);

  if (!puedeConsultarResumenVentas(rol)) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Resumen de ventas</Text>
        <Text style={styles.error}>
          No tienes permiso para consultar esta información.
        </Text>
        <TouchableOpacity style={styles.button} onPress={onBack}>
          <Text style={styles.buttonText}>Volver</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const sinMovimientos = resumen &&
    String(resumen.cantidadCobrosRegistrados) === '0' &&
    String(resumen.cantidadReembolsosRegistrados) === '0';
  const segundosEspera = Number.isSafeInteger(retryAt) && retryAt > ahora
    ? Math.ceil((retryAt - ahora) / 1000)
    : 0;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <TouchableOpacity
        accessibilityRole="button"
        style={styles.backButton}
        onPress={onBack}
      >
        <Text style={styles.backText}>‹  Volver al panel</Text>
      </TouchableOpacity>

      <Text style={styles.title}>Resumen de ventas</Text>
      <Text style={styles.label}>Fecha consultada (YYYY-MM-DD)</Text>
      <TextInput
        accessibilityLabel="Fecha consultada"
        style={styles.dateInput}
        value={fecha}
        onChangeText={value => {
          setFecha(value);
          setFechaError('');
        }}
        placeholder="YYYY-MM-DD"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        autoCapitalize="none"
      />
      {fechaError ? <Text style={styles.error}>{fechaError}</Text> : null}

      <TouchableOpacity
        accessibilityRole="button"
        style={[styles.button, cargando && styles.buttonDisabled]}
        onPress={() => consultar()}
        disabled={cargando || segundosEspera > 0}
      >
        <Text style={styles.buttonText}>
          {cargando
            ? 'Consultando…'
            : segundosEspera > 0
              ? `Espera ${segundosEspera} s`
              : 'Actualizar resumen'}
        </Text>
      </TouchableOpacity>

      {cargando ? (
        <View style={styles.loading}>
          <ActivityIndicator color="#FF7A00" />
          <Text style={styles.loadingText}>Cargando resumen…</Text>
        </View>
      ) : null}

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}

      {resumen ? (
        <View style={styles.card}>
          <Text style={styles.date}>Fecha: {resumen.fecha}</Text>
          {sinMovimientos ? (
            <Text style={styles.empty}>
              Sin cobros ni reembolsos registrados para esta fecha.
            </Text>
          ) : null}
          {CAMPOS_RESUMEN.map(([etiqueta, campo, monetario]) => (
            <View style={styles.row} key={campo}>
              <Text style={styles.rowLabel}>{etiqueta}</Text>
              <Text style={styles.rowValue}>
                {monetario
                  ? formatearImporte(resumen[campo])
                  : String(resumen[campo])}
              </Text>
            </View>
          ))}
          <View style={styles.netRow}>
            <Text style={styles.netLabel}>Total neto de ventas</Text>
            <Text style={styles.netValue}>
              {formatearImporte(resumen.totalNetoVentas)}
            </Text>
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    backgroundColor: '#FFF7F0',
    paddingHorizontal: 20,
    paddingTop: 55,
    paddingBottom: 36
  },
  backButton: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
    marginBottom: 12
  },
  backText: {
    color: '#FF7A00',
    fontSize: 16,
    fontWeight: 'bold'
  },
  title: {
    color: '#222',
    fontSize: 27,
    fontWeight: 'bold',
    marginBottom: 20,
    textAlign: 'center'
  },
  label: {
    color: '#555',
    fontWeight: '600',
    marginBottom: 8
  },
  dateInput: {
    backgroundColor: '#fff',
    borderRadius: 12,
    color: '#222',
    paddingHorizontal: 14,
    paddingVertical: 12
  },
  button: {
    backgroundColor: '#FF7A00',
    borderRadius: 12,
    marginTop: 14,
    padding: 15
  },
  buttonDisabled: {
    opacity: 0.65
  },
  buttonText: {
    color: '#fff',
    fontWeight: 'bold',
    textAlign: 'center'
  },
  loading: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 18
  },
  loadingText: {
    color: '#777',
    marginLeft: 10
  },
  error: {
    backgroundColor: '#FCE8E6',
    borderRadius: 10,
    color: '#9B1C1C',
    marginTop: 14,
    padding: 12,
    textAlign: 'center'
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    elevation: 3,
    marginTop: 20,
    padding: 18
  },
  date: {
    color: '#222',
    fontSize: 17,
    fontWeight: 'bold',
    marginBottom: 12
  },
  empty: {
    backgroundColor: '#FFF0E2',
    borderRadius: 10,
    color: '#75502F',
    marginBottom: 10,
    padding: 11,
    textAlign: 'center'
  },
  row: {
    borderBottomColor: '#F0ECE8',
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 11
  },
  rowLabel: {
    color: '#666',
    flex: 1,
    paddingRight: 8
  },
  rowValue: {
    color: '#222',
    fontWeight: '600',
    textAlign: 'right'
  },
  netRow: {
    backgroundColor: '#FFF0E2',
    borderRadius: 12,
    marginTop: 15,
    padding: 14
  },
  netLabel: {
    color: '#8A4300',
    fontSize: 15,
    fontWeight: 'bold'
  },
  netValue: {
    color: '#C65300',
    fontSize: 24,
    fontWeight: 'bold',
    marginTop: 6
  }
});

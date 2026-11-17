import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Image
} from 'react-native';

import { apiService, ApiError } from '../services/api';

export default function LoginScreen({ onLoginSuccess, onBack }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      return Alert.alert(
        'Atención',
        'Completa correo y contraseña'
      );
    }

    setLoading(true);

    try {
      const session = await apiService.login(
        email.trim(),
        password
      );

      onLoginSuccess(session);

    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 401
      ) {
        Alert.alert(
          'Inicio de sesión',
          'El correo o la contraseña son incorrectos.'
        );
      } else if (
        error instanceof ApiError &&
        error.status === 403
      ) {
        Alert.alert(
          'Acceso denegado',
          'Esta cuenta no tiene permiso para iniciar sesión.'
        );
      } else if (
        error instanceof ApiError &&
        error.code === 'INVALID_LOGIN_RESPONSE'
      ) {
        Alert.alert(
          'Error',
          'La API devolvió una respuesta de inicio de sesión incompleta o inválida.'
        );
      } else if (
        error?.code === 'CONNECTION_ERROR' ||
        error?.code === 'REQUEST_TIMEOUT' ||
        error instanceof TypeError
      ) {
        Alert.alert(
          'Error de conexión',
          'No se pudo conectar con la API. Revisa tu conexión e inténtalo nuevamente.'
        );
      } else if (error instanceof SyntaxError) {
        Alert.alert(
          'Error',
          'La API devolvió una respuesta de inicio de sesión inválida.'
        );
      } else if (error instanceof ApiError) {
        Alert.alert(
          error.status === 429
            ? 'Demasiadas solicitudes'
            : 'No se pudo iniciar sesión',
          error.message
        );
      } else {
        Alert.alert(
          'Error',
          'No se pudo iniciar sesión. Inténtalo nuevamente.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>

      <Image
        source={require('../assets/icon.png')}
        style={styles.logo}
        resizeMode="contain"
      />

      <Text style={styles.title}>
        EasyMenu
      </Text>

      <Text style={styles.subtitle}>
        Inicio de sesión del personal
      </Text>

      <TouchableOpacity
        style={styles.backButton}
        onPress={onBack}
        disabled={loading}
      >
        <Text style={styles.backButtonText}>
          ← Volver al inicio
        </Text>
      </TouchableOpacity>

      <View style={styles.card}>

        <Text style={styles.label}>
          Correo electrónico
        </Text>

        <TextInput
          style={styles.input}
          placeholder="admin@easymenu.com"
          placeholderTextColor="#999"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />

        <Text style={styles.label}>
          Contraseña
        </Text>

        <TextInput
          style={styles.input}
          placeholder="Ingresa tu contraseña"
          placeholderTextColor="#999"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />

        <TouchableOpacity
          style={[
            styles.button,
            loading && styles.buttonDisabled
          ]}
          onPress={handleLogin}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>
              Ingresar
            </Text>
          )}
        </TouchableOpacity>

      </View>

      <Text style={styles.footer}>
        EasyMenu · Gestión rápida y sencilla
      </Text>

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 22,
    backgroundColor: '#FFF7F0'
  },

  logo: {
    width: 120,
    height: 120,
    alignSelf: 'center',
    marginBottom: 8
  },

  title: {
    fontSize: 36,
    fontWeight: 'bold',
    textAlign: 'center',
    color: '#222',
    marginBottom: 4
  },

  subtitle: {
    fontSize: 16,
    textAlign: 'center',
    color: '#777',
    marginBottom: 28
  },

  backButton: {
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginBottom: 12
  },

  backButtonText: {
    color: '#FF7A00',
    fontSize: 15,
    fontWeight: 'bold'
  },

  card: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 18,
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 8
  },

  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#444',
    marginBottom: 6
  },

  input: {
    borderWidth: 1,
    borderColor: '#E6E6E6',
    backgroundColor: '#FAFAFA',
    padding: 15,
    borderRadius: 12,
    marginBottom: 18,
    color: '#222',
    fontSize: 16
  },

  button: {
    backgroundColor: '#FF7A00',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 4
  },

  buttonDisabled: {
    opacity: 0.7
  },

  buttonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold'
  },

  footer: {
    textAlign: 'center',
    color: '#999',
    marginTop: 22,
    fontSize: 13
  }
});
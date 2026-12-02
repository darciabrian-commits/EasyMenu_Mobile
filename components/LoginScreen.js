
import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image
} from 'react-native';

import { apiService, ApiError } from '../services/api';

export default function LoginScreen({ onLoginSuccess, onBack }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleLogin = async () => {
    setErrorMessage('');

    if (!email.trim() || !password) {
      setErrorMessage('Completa el correo y la contraseña.');
      return;
    }

    setLoading(true);

    try {
      const session = await apiService.login(
        email.trim(),
        password
      );

      onLoginSuccess(session);

    } catch (error) {
      let mensaje = 'No se pudo iniciar sesión. Inténtalo nuevamente.';

      if (error instanceof ApiError && error.status === 401) {
        mensaje = 'El correo o la contraseña son incorrectos.';

      } else if (error instanceof ApiError && error.status === 403) {
        mensaje = 'Esta cuenta no tiene permiso para iniciar sesión.';

      } else if (
        error instanceof ApiError &&
        error.code === 'INVALID_LOGIN_RESPONSE'
      ) {
        mensaje = 'La API devolvió una respuesta de inicio de sesión inválida.';

      } else if (
        error?.code === 'CONNECTION_ERROR' ||
        error?.code === 'REQUEST_TIMEOUT' ||
        error instanceof TypeError
      ) {
        mensaje = 'No se pudo conectar con el servidor. Revisa tu conexión.';

      } else if (error instanceof SyntaxError) {
        mensaje = 'El servidor devolvió una respuesta inválida.';

      } else if (error instanceof ApiError) {
        mensaje = error.message;
      }

      setErrorMessage(mensaje);

    } finally {
      setLoading(false);
    }
  };

  const limpiarError = () => {
    if (errorMessage) {
      setErrorMessage('');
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

        {errorMessage !== '' && (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>
              No se pudo iniciar sesión
            </Text>

            <Text style={styles.errorText}>
              {errorMessage}
            </Text>
          </View>
        )}

        <Text style={styles.label}>
          Correo electrónico
        </Text>

        <TextInput
          style={styles.input}
          placeholder="admin@easymenu.com"
          placeholderTextColor="#999"
          value={email}
          onChangeText={(value) => {
            setEmail(value);
            limpiarError();
          }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          editable={!loading}
        />

        <Text style={styles.label}>
          Contraseña
        </Text>

        <TextInput
          style={styles.input}
          placeholder="Ingresa tu contraseña"
          placeholderTextColor="#999"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            limpiarError();
          }}
          secureTextEntry
          editable={!loading}
          onSubmitEditing={handleLogin}
        />

        <TouchableOpacity
          style={[
            styles.button,
            loading && styles.buttonDisabled
          ]}
          onPress={handleLogin}
          disabled={loading}
          activeOpacity={0.8}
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

  errorBox: {
    backgroundColor: '#FDECEC',
    borderColor: '#E57373',
    borderWidth: 1,
    padding: 12,
    borderRadius: 10,
    marginBottom: 18
  },

  errorTitle: {
    color: '#B71C1C',
    fontWeight: 'bold',
    fontSize: 14,
    marginBottom: 5
  },

  errorText: {
    color: '#B71C1C',
    fontSize: 14,
    lineHeight: 20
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

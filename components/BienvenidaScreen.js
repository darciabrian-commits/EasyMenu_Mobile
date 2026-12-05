
import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Image,
  ScrollView
} from 'react-native';

import { StatusBar } from 'expo-status-bar';

export default function BienvenidaScreen({ onClient, onTrackOrder }) {
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <StatusBar style="dark" />

      <View style={styles.logoContainer}>
        <Image
          source={require('../assets/icon.png')}
          style={styles.logo}
          resizeMode="contain"
        />
      </View>

      <Text style={styles.title}>
        Bienvenido a EasyMenu
      </Text>

      <Text style={styles.subtitle}>
        Consulta nuestro menú, elige tus productos
        y realiza tu pedido de forma fácil y rápida.
      </Text>

      <View style={styles.features}>
        <View style={styles.feature}>
          <Text style={styles.featureIcon}>🍔</Text>
          <Text style={styles.featureText}>
            Menú
          </Text>
        </View>

        <View style={styles.feature}>
          <Text style={styles.featureIcon}>🛒</Text>
          <Text style={styles.featureText}>
            Carrito
          </Text>
        </View>

        <View style={styles.feature}>
          <Text style={styles.featureIcon}>📦</Text>
          <Text style={styles.featureText}>
            Seguimiento
          </Text>
        </View>
      </View>

      <TouchableOpacity
        style={styles.clientButton}
        activeOpacity={0.85}
        onPress={onClient}
        accessibilityRole="button"
      >
        <Text style={styles.buttonText}>
          Ver menú y hacer un pedido
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.trackingButton}
        onPress={onTrackOrder}
        accessibilityRole="button"
      >
        <Text style={styles.trackingButtonText}>
          Seguir un pedido con su código
        </Text>
      </TouchableOpacity>

      <Text style={styles.footer}>
        EasyMenu · Tu pedido, fácil y rápido
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    backgroundColor: '#FFF7F0',
    paddingHorizontal: 24,
    paddingVertical: 24,
    justifyContent: 'center'
  },

  logoContainer: {
    alignItems: 'center',
    marginBottom: 20
  },

  logo: {
    width: 180,
    height: 180,
    borderRadius: 35
  },

  title: {
    fontSize: 30,
    fontWeight: 'bold',
    color: '#222',
    textAlign: 'center',
    marginBottom: 12
  },

  subtitle: {
    fontSize: 16,
    lineHeight: 23,
    color: '#777',
    textAlign: 'center',
    paddingHorizontal: 12,
    marginBottom: 32
  },

  features: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 32
  },

  feature: {
    width: '31%',
    backgroundColor: '#fff',
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    elevation: 2
  },

  featureIcon: {
    fontSize: 27,
    marginBottom: 7
  },

  featureText: {
    fontSize: 12,
    color: '#555',
    fontWeight: '600',
    textAlign: 'center'
  },

  clientButton: {
    backgroundColor: '#FF7A00',
    paddingVertical: 17,
    borderRadius: 14,
    alignItems: 'center',
    elevation: 3
  },

  buttonText: {
    color: '#222',
    fontSize: 17,
    fontWeight: 'bold',
    textAlign: 'center'
  },

  trackingButton: {
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    paddingHorizontal: 12
  },

  trackingButtonText: {
    color: '#8A4300',
    fontSize: 15,
    fontWeight: 'bold',
    textAlign: 'center'
  },

  footer: {
    textAlign: 'center',
    marginTop: 24,
    color: '#999',
    fontSize: 13
  }
});

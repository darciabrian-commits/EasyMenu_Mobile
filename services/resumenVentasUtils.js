const CAMPOS_MONETARIOS = [
  'totalCobradoEfectivo',
  'totalCobradoTarjeta',
  'totalCobradoTransferencia',
  'totalBrutoVentas',
  'totalReembolsos',
  'totalNetoVentas'
];

const CAMPOS_CANTIDAD = [
  'cantidadCobrosRegistrados',
  'cantidadReembolsosRegistrados'
];
const MAX_CANTIDAD_LONG = '9223372036854775807';

export const fechaValida = (fecha) => {
  if (
    typeof fecha !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(fecha)
  ) {
    return false;
  }

  const [anio, mes, dia] = fecha.split('-').map(Number);
  const fechaUTC = new Date(0);
  fechaUTC.setUTCFullYear(anio, mes - 1, dia);
  return (
    fechaUTC.getUTCFullYear() === anio &&
    fechaUTC.getUTCMonth() === mes - 1 &&
    fechaUTC.getUTCDate() === dia
  );
};

export const fechaActualLocal = (fecha = new Date()) => {
  const anio = fecha.getFullYear();
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return `${String(anio).padStart(4, '0')}-${mes}-${dia}`;
};

const decimalValido = (valor) => {
  if (typeof valor !== 'string' && typeof valor !== 'number') {
    return false;
  }
  const texto = String(valor).trim();
  return (
    /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(texto)
  );
};

const cantidadValida = (valor) => {
  if (
    typeof valor === 'number' &&
    Number.isSafeInteger(valor) &&
    valor >= 0
  ) {
    return true;
  }

  return (
    typeof valor === 'string' &&
    /^(?:0|[1-9]\d*)$/.test(valor) &&
    (
      valor.length < MAX_CANTIDAD_LONG.length ||
      (
        valor.length === MAX_CANTIDAD_LONG.length &&
        valor <= MAX_CANTIDAD_LONG
      )
    )
  );
};

const normalizarCantidad = (valor) => {
  const numero = Number(valor);
  return Number.isSafeInteger(numero) ? numero : String(valor);
};

export const normalizarResumenVentas = (resumen) => {
  if (
    !resumen ||
    typeof resumen !== 'object' ||
    Array.isArray(resumen) ||
    !fechaValida(resumen.fecha) ||
    !CAMPOS_CANTIDAD.every(campo => cantidadValida(resumen[campo])) ||
    !CAMPOS_MONETARIOS.every(campo => decimalValido(resumen[campo]))
  ) {
    return null;
  }

  return {
    fecha: resumen.fecha,
    cantidadCobrosRegistrados: normalizarCantidad(
      resumen.cantidadCobrosRegistrados
    ),
    totalCobradoEfectivo: String(resumen.totalCobradoEfectivo),
    totalCobradoTarjeta: String(resumen.totalCobradoTarjeta),
    totalCobradoTransferencia: String(resumen.totalCobradoTransferencia),
    totalBrutoVentas: String(resumen.totalBrutoVentas),
    cantidadReembolsosRegistrados: normalizarCantidad(
      resumen.cantidadReembolsosRegistrados
    ),
    totalReembolsos: String(resumen.totalReembolsos),
    totalNetoVentas: String(resumen.totalNetoVentas)
  };
};

export const formatearImporte = (valor) => {
  if (!decimalValido(valor)) {
    return '—';
  }

  const texto = String(valor).trim();
  const partes = texto.match(
    /^(-?)(0|[1-9]\d*)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/
  );
  if (!partes) {
    return '—';
  }

  const exponente = Number(partes[4] || 0);
  if (!Number.isSafeInteger(exponente) || Math.abs(exponente) > 1000) {
    return '—';
  }

  const digitos = `${partes[2]}${partes[3] || ''}`;
  const escala = (partes[3] || '').length - exponente;
  const posicionCentavos = digitos.length - escala + 2;
  let centavos;

  if (posicionCentavos <= 0) {
    centavos = 0n;
  } else if (posicionCentavos >= digitos.length) {
    centavos = BigInt(digitos) *
      (10n ** BigInt(posicionCentavos - digitos.length));
  } else {
    const unidadesCentavos = digitos.slice(0, posicionCentavos);
    centavos = BigInt(unidadesCentavos || '0');
    if (digitos[posicionCentavos] >= '5') {
      centavos += 1n;
    }
  }

  const importe = String(centavos).padStart(3, '0');
  const enteros = importe.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const signo = partes[1] === '-' && centavos !== 0n ? '-' : '';
  return `${signo}$${enteros}.${importe.slice(-2)}`;
};

export const preservarNumerosResumen = (texto) => {
  const campos = [...CAMPOS_CANTIDAD, ...CAMPOS_MONETARIOS];
  const patronCampo = campos.join('|');
  return texto.replace(
    new RegExp(`("(?:${patronCampo})"\\s*:\\s*)(-?(?:0|[1-9]\\d*)(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)`, 'g'),
    '$1"$2"'
  );
};

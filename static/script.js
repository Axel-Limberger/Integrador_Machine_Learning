(function () {
  'use strict';

  var M = JSON.parse(document.getElementById("datos-modelo").textContent);
  if (!M) {
    document.getElementById('sin-modelo').classList.remove('oculto');
    return;
  }

  // ---------------------------------------------------------------- utils
  var fmt1 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var fmt2 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var formato4 = new Intl.NumberFormat('es-AR', {minimumFractionDigits: 4, maximumFractionDigits: 4});
  var fmt4 = {format: function(v) {return formato4.format(v === 0 ? 0 : v);}};
  var fmt0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
  function signo(v, f) { return (v >= 0 ? '+' : '−') + f.format(Math.abs(v)); }
  function el(id) { return document.getElementById(id); }

  var MET = M.meta.metricas;

  // Todos los números que se muestran salen de acá: ninguno está escrito a mano.
  var arq = String(M.meta.arquitectura).split('-');
  var DATOS = {
    entradas: arq[0],
    ocultas: arq[1],
    filas: fmt0.format(M.meta.filas),
    duplicados: fmt0.format(M.meta.duplicados),
    materiales: String(M.variables.length - 1),
    grupos: fmt0.format(M.meta.grupos),
    epocas: fmt0.format(M.meta.epocas),
    segundos: fmt1.format(M.meta.segundos),
    seleccion: M.meta.seleccion,
    train_filas: fmt0.format(M.meta.split.train),
    test_filas: fmt0.format(M.meta.split.test)
  };
  Array.prototype.forEach.call(document.querySelectorAll('[data-dato]'), function (nodo) {
    var clave = nodo.getAttribute('data-dato');
    if (Object.prototype.hasOwnProperty.call(DATOS, clave)) {
      nodo.textContent = DATOS[clave];
    }
  });

  // --------------------------------------------------------------- estado
  var variables = M.variables;
  var claveEdad = 'age';

  function valoresDePreset(p) { return Object.assign({}, p.valores); }
  var presetActual = 0;
  var valores = valoresDePreset(M.presets[0]);

  // ----------------------------------------------------------- formulario
  (function construerFormulario() {
    var cont = el('campos');
    variables.forEach(function (v) {
      var id = 'in_' + v.clave;
      var div = document.createElement('div');
      div.className = 'campo';
      div.innerHTML =
        '<label for="' + id + '"><span>' + v.etiqueta + '</span>' +
        '<span class="unidad">' + v.unidad + '</span></label>' +
        '<div class="caja"><input id="' + id + '" type="number" inputmode="decimal" min="0" ' +
        'step="' + (v.clave === claveEdad ? '1' : '0.1') + '" value="' + valores[v.clave] + '"></div>' +
        '<p class="rango">entrenado entre ' + fmt2.format(v.min) + ' y ' + fmt2.format(v.max) + '</p>';
      cont.appendChild(div);
    });

    var presets = el('presets');
    M.presets.forEach(function (p, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = p.nombre;
      b.dataset.i = i;
      b.addEventListener('click', function () {
        presetActual = i;
        valores = valoresDePreset(p);
        escribirEntradas();
        actualizar();
      });
      presets.appendChild(b);
    });
  })();

  function escribirEntradas() {
    variables.forEach(function (v) {
      el('in_' + v.clave).value = valores[v.clave];
    });
    marcarPreset();
  }

  function marcarPreset() {
    var botones = el('presets').querySelectorAll('button');
    for (var i = 0; i < botones.length; i++) {
      botones[i].classList.toggle('activo', Number(botones[i].dataset.i) === presetActual);
    }
  }

  // -------------------------------------------------------- lectura entrada
  function leerEntrada() {
    var problemas = [];
    var vals = {};
    variables.forEach(function (v) {
      var input = el('in_' + v.clave);
      var texto = String(input.value).trim().replace(',', '.');
      var n = texto === '' ? NaN : Number(texto);
      if (!isFinite(n)) {
        problemas.push(v.etiqueta + ': falta un número válido.');
      } else if (n < 0) {
        problemas.push(v.etiqueta + ': no puede ser negativo.');
      } else if (v.clave === claveEdad && n <= 0) {
        problemas.push('La edad tiene que ser mayor que 0 días.');
      }
      vals[v.clave] = n;
    });
    return { ok: problemas.length === 0, valores: vals, problemas: problemas };
  }

  // --------------------------------------------------------------- render
  // Escala visual de 0 a 85 MPa; no limita ni modifica la predicción.
  function actualizarMedidor(total) {
    var pct = Number.isFinite(total) ? Math.max(0, Math.min(100, total / 85 * 100)) : 0;
    el('relleno').style.width = pct + '%';
    el('marca').style.left = pct + '%';
  }

  var ultimaCuenta = null;
  var solicitud = 0;
  function limpiarCalculos(mensaje) {
    ultimaCuenta = null;
    el('calculos-vivos').hidden = true;
    el('estado-calculo').textContent = mensaje;
    dibujarDiagrama(null);
    el('comparacion').classList.add('oculto');
    el('comparacion').innerHTML = '';
    el('curva-edad').innerHTML = '';
    el('cifra').classList.remove('negativo');
  }
  async function actualizar() {
    var turno = ++solicitud;
    var entrada = leerEntrada();
    limpiarCalculos(entrada.ok ? 'Calculando…' : 'Datos incompletos.');
    el('avisos').textContent = '';
    el('interpretacion').textContent = '';
    el('error-medio').textContent = '';
    if (!entrada.ok) {
      el('valor').textContent = '—';
      actualizarMedidor(null);
      el('interpretacion').textContent = '';
      el('error-medio').textContent = '';
      var lista = '<strong>Revisá la dosificación:</strong><ul>' +
        entrada.problemas.map(function (p) { return '<li>' + p + '</li>'; }).join('') + '</ul>';
      el('avisos').innerHTML = '<div class="alerta error">' + lista + '</div>';
      el('comparacion').classList.add('oculto');
      el('comparacion').innerHTML = '';
      el('tabla-normalizacion').querySelector('tbody').innerHTML = '';
      el('tabla-neuronas').querySelector('tbody').innerHTML = '';
      el('resumen-neuronas').innerHTML = '';
      el('formula-salida').textContent = '';
      el('curva-edad').innerHTML = '';
      return;
    }

    var x = variables.map(function (v) { return entrada.valores[v.clave]; });
    el('valor').textContent = '…';
    actualizarMedidor(null);
    try {
      var respuesta = await fetch('/api/predecir', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(entrada.valores)
      });
      var r = await respuesta.json();
      if (turno !== solicitud) return; // ignorar respuestas antiguas
      if (!respuesta.ok) throw new Error(r.error || 'No se pudo predecir.');
      dibujarResultado(r.total, entrada.valores);
      ultimaCuenta = {x: x, r: r};
      dibujarDiagrama(r);
      dibujarNormalizacion(x, r);
      dibujarNeuronas(r);
      dibujarSalida(r);
      dibujarCurvaEdad(entrada.valores, r.total, r.edades, r.curva);
      el('calculos-vivos').hidden = false;
      el('estado-calculo').textContent = '';
    } catch (error) {
      if (turno !== solicitud) return;
      el('valor').textContent = '—';
      actualizarMedidor(null);
      limpiarCalculos('No se pudo obtener una predicción.');
      el('avisos').textContent = 'Error al predecir: ' + error.message;
      ['interpretacion','error-medio','comparacion','resumen-neuronas','formula-salida','curva-edad'].forEach(function(id){el(id).textContent='';});
      ['tabla-normalizacion','tabla-neuronas'].forEach(function(id){el(id).querySelector('tbody').innerHTML='';});
    }
  }

  function dibujarResultado(total, vals) {
    var negativo = total <= 0;
    el('cifra').classList.toggle('negativo', negativo);
    el('valor').textContent = fmt2.format(total);
    actualizarMedidor(total);

    var texto;
    if (negativo) texto = 'Valor sin sentido físico: la resistencia debe ser positiva.';
    else texto = 'Uso académico. No certifica aptitud estructural.';
    el('interpretacion').innerHTML = texto;

    el('error-medio').textContent = 'MAE en prueba: ' + fmt1.format(MET.mae_test) +
      ' MPa · error promedio, no intervalo.';

    // Avisos: rango de entrenamiento y edad no entera.
    var avisos = [];
    variables.forEach(function (v) {
      var n = vals[v.clave];
      if (n < v.min || n > v.max) {
        avisos.push('<li><strong>' + v.etiqueta + '</strong> = ' + fmt1.format(n) + ' ' + v.unidad +
          ' está fuera del rango entrenado (' + fmt2.format(v.min) + '–' + fmt2.format(v.max) + ').</li>');
      }
    });
    if (vals[claveEdad] % 1 !== 0) {
      avisos.push('<li>La <strong>edad</strong> no es entera; interpretá el resultado como una estimación para esa edad.</li>');
    }
    var html = '';
    if (negativo) {
      html += '<div class="alerta error"><strong>Predicción no utilizable.</strong> ' +
        'El modelo no impone que la resistencia sea positiva.</div>';
    }
    if (avisos.length) {
      html += '<div class="alerta"><strong>Advertencias de entrada.</strong> ' +
        'Revisá las condiciones de entrada:<ul>' + avisos.join('') + '</ul></div>';
    }
    el('avisos').innerHTML = html;

    // Si viene de un ejemplo del test, contrastar contra el ensayo real.
    var comp = el('comparacion');
    if (presetActual >= 0) {
      var p = M.presets[presetActual];
      comp.classList.remove('oculto');
      comp.innerHTML =
        '<div><span>medido en laboratorio</span><b>' + fmt2.format(p.medido) + '</b></div>' +
        '<div><span>este modelo</span><b>' + fmt2.format(total) + '</b></div>' +
        '<div><span>residuo (real − estimado)</span><b>' + signo(p.medido - total, fmt2) + '</b></div>';
    } else {
      comp.classList.add('oculto');
      comp.innerHTML = '';
    }
  }

  // -------------------------------------------------- explicación didáctica
  function dibujarDiagrama(r) {
    var n = variables.length, k = Number(arq[1]);
    var svg = el('diagrama-red');
    var y = (i, total) => 42 + i * 220 / Math.max(1, total - 1);
    var s = '';
    for (var i = 0; i < n; i++) {
      for (var j = 0; j < k; j++) {
        s += '<line x1="200" y1="'+y(i,n)+'" x2="410" y2="'+y(j,k)+'" class="conexion"/>';
      }
    }
    for (var j = 0; j < k; j++) {
      s += '<line x1="410" y1="'+y(j,k)+'" x2="630" y2="152" class="conexion"/>';
    }
    variables.forEach(function(v,i) {
      var yy=y(i,n);
      s += '<text x="180" y="'+(yy+4)+'" text-anchor="end">'+v.etiqueta+'</text>' +
        '<circle cx="200" cy="'+yy+'" r="7" class="nodo-entrada"/>';
    });
    for (var j = 0; j < k; j++) {
      var yy=y(j,k), activa=r && r.h[j]>0;
      s += '<circle cx="410" cy="'+yy+'" r="'+(k>12?5:8)+'" class="'+(activa?'nodo-activo':'nodo-inactivo')+'"/>' +
        '<text x="425" y="'+(yy+3.5)+'" class="numero-nodo">'+(j+1)+'</text>';
    }
    s += '<circle cx="630" cy="152" r="13" class="nodo-salida"/>' +
      '<text x="630" y="183" text-anchor="middle">'+(r?fmt2.format(r.total)+' MPa':'MPa')+'</text>' +
      '<text x="200" y="20" text-anchor="middle" class="titulo-nodo">Entradas z</text>' +
      '<text x="410" y="20" text-anchor="middle" class="titulo-nodo">Neuronas ReLU</text>' +
      '<text x="630" y="20" text-anchor="middle" class="titulo-nodo">Salida lineal</text>';
    svg.innerHTML=s;
    el('cuenta-parametros').textContent = n+' × '+k+' pesos de entrada + '+k+' sesgos ocultos + '+k+' pesos de salida + 1 sesgo final = '+M.meta.parametros+' parámetros neuronales.';
  }

  function dibujarNormalizacion(x, r) {
    el('tabla-normalizacion').querySelector('tbody').innerHTML = variables.map(function(v,i) {
      var fuera=x[i]<v.min || x[i]>v.max;
      return '<tr><td>'+v.etiqueta+'</td><td class="'+(fuera?'fuera':'')+'">'+fmt4.format(x[i])+'</td><td>'+fmt4.format(v.media)+'</td><td>'+fmt4.format(v.desvio)+'</td><td>'+signo(r.centrados[i],fmt4)+'</td><td>'+signo(r.normalizados[i],fmt4)+'</td></tr>';
    }).join('');
    ejemploEscalar();
  }

  function ejemploEscalar() {
    if (!ultimaCuenta) return;
    var i=Number(el('variable-ejemplo').value), v=variables[i];
    var x=ultimaCuenta.x[i], r=ultimaCuenta.r, z=r.normalizados[i];
    el('ejemplo-escalar').innerHTML = '<div><span>1. Restar la media</span><b>'+fmt4.format(x)+' − ('+fmt4.format(v.media)+') ≈ '+fmt4.format(r.centrados[i])+'</b></div>'+
      '<div><span>2. Dividir por la escala</span><b>'+fmt4.format(r.centrados[i])+' ÷ '+fmt4.format(v.desvio)+' ≈ '+fmt4.format(z)+'</b></div>';
  }

  function dibujarNeuronas(r) {
    var maxH = Math.max.apply(null, r.h.concat([0.0001]));
    el('tabla-neuronas').querySelector('tbody').innerHTML=r.h.map(function(h,j) {
      return '<tr><td><button type="button" class="boton-neurona" data-neurona="'+j+'">Neurona '+(j+1)+'</button></td><td>'+signo(r.sumas_productos[j],fmt4)+'</td><td>'+signo(r.sesgos_ocultos[j],fmt4)+'</td><td>'+signo(r.z[j],fmt4)+'</td><td class="celda-h" style="--w:'+(h/maxH*100).toFixed(1)+'%">'+fmt4.format(h)+'</td></tr>';
    }).join('');
    el('resumen-neuronas').innerHTML='<span>Neuronas activas: <b>'+r.h.filter(h=>h>0).length+' de '+r.h.length+'</b></span>';
    ejemploNeurona();
  }

  function ejemploNeurona() {
    if (!ultimaCuenta) return;
    var r=ultimaCuenta.r, j=Number(el('neurona-ejemplo').value);
    el('productos-neurona').innerHTML=variables.map(function(v,i) {
      return '<tr><td>'+v.etiqueta+'</td><td>'+signo(r.normalizados[i],fmt4)+'</td><td>'+signo(r.pesos_ocultos[j][i],fmt4)+'</td><td>'+signo(r.productos_ocultos[j][i],fmt4)+'</td></tr>';
    }).join('');
    el('cuenta-neurona').innerHTML='<div><span>1. Suma de los ocho productos de la tabla</span><b>'+fmt4.format(r.sumas_productos[j])+'</b></div>'+
      '<div><span>2. Agregar el sesgo de la neurona '+(j+1)+'</span><b>'+fmt4.format(r.sumas_productos[j])+' + ('+fmt4.format(r.sesgos_ocultos[j])+') ≈ '+fmt4.format(r.z[j])+'</b></div>'+
      '<div><span>3. Aplicar ReLU</span><b>max(0, '+fmt4.format(r.z[j])+') = '+fmt4.format(r.h[j])+'</b></div>';
    el('tabla-neuronas').querySelectorAll('[data-neurona]').forEach(function(b) {
      b.classList.toggle('activo',Number(b.dataset.neurona)===j);
      b.setAttribute('aria-pressed', String(Number(b.dataset.neurona)===j));
    });
  }

  function dibujarSalida(r) {
    el('tabla-salida').querySelector('tbody').innerHTML = r.h.map(function(h,j) {
      var ap=r.aportes[j];
      return '<tr><td>Neurona '+(j+1)+'</td><td>'+fmt4.format(h)+'</td><td>'+signo(r.pesos_salida[j],fmt4)+'</td><td class="'+(ap>0?'pos':ap<0?'neg':'')+'">'+signo(ap,fmt4)+'</td></tr>';
    }).join('');
    el('formula-salida').innerHTML='<div><span>1. Suma de los aportes individuales (ver tabla)</span><b>'+fmt4.format(r.suma_aportes)+'</b></div>'+
      '<div><span>2. Agregar el sesgo de salida</span><b>'+fmt4.format(r.suma_aportes)+' + ('+fmt4.format(r.sesgo)+') ≈ '+fmt4.format(r.total)+'</b></div>'+
      '<div class="resultado-cuenta"><span>3. Resistencia estimada</span><b>'+fmt2.format(r.total)+' MPa</b></div>';
  }

  function dibujarAprendizaje() {
    var partes=[['train','Entrenamiento'],['val','Validación'],['test','Prueba']];
    el('barra-particiones').innerHTML=partes.map(function(p){return '<span class="parte-'+p[0]+'" style="flex:'+M.meta.split[p[0]]+'"></span>';}).join('');
    el('leyenda-particiones').innerHTML=partes.map(function(p){return '<div><b>'+p[1]+'</b><strong>'+fmt0.format(M.meta.split[p[0]])+' filas · '+fmt1.format(100*M.meta.split[p[0]]/M.meta.filas)+' %</strong></div>';}).join('');
    var d=M.detalle_metricas;
    el('baseline-cuenta').innerHTML='<div><span>Baseline: suma de resistencias de entrenamiento ÷ cantidad de registros</span><b>'+fmt4.format(d.suma_train)+' ÷ '+M.meta.split.train+' ≈ '+fmt4.format(d.media_train)+' MPa</b></div>';
    var e=d.ejemplo;
    el('ejemplo-error').innerHTML='<div><span>Un ensayo real de prueba</span><b>'+fmt4.format(e.real)+' − ('+fmt4.format(e.predicho)+') ≈ '+fmt4.format(e.error)+' MPa</b></div><div><span>Error absoluto |e|</span><b>'+fmt4.format(e.absoluto)+' MPa</b></div><div><span>Error al cuadrado e²</span><b>'+fmt4.format(e.cuadrado)+' MPa²</b></div>';
    el('cuentas-metricas').innerHTML='<div><h4>MAE · error absoluto medio</h4><div class="etiqueta-formula">Σ |e| / n</div><code>'+fmt4.format(d.suma_abs)+' ÷ '+d.n+' ≈ '+fmt4.format(MET.mae_test)+' MPa</code></div>'+
      '<div><h4>RMSE · raíz del error cuadrático medio</h4><div class="etiqueta-formula">√(Σ e² / n)</div><code>√('+fmt4.format(d.suma_cuad)+' ÷ '+d.n+') ≈ √'+fmt4.format(d.mse)+' ≈ '+fmt4.format(MET.rmse_test)+' MPa</code></div>'+
      '<div><h4>R² · coeficiente de determinación</h4><div class="etiqueta-formula">1 − Σ e² / Σ (y − media)²</div><code>1 − ('+fmt4.format(d.suma_cuad)+' ÷ '+fmt4.format(d.suma_total)+') ≈ '+fmt4.format(MET.r2_test)+'</code></div>';
  }

  // ------------------------------------------------------------ gráficos
  function dibujarCurvaEdad(vals, actual, edades, preds) {
    var svg = el('curva-edad');
    var W = 760, H = 300;
    var m = { l: 58, r: 22, t: 18, b: 42 };
    var edadMin = edades[0], edadMax = edades[edades.length - 1];
    var logMin = Math.log10(edadMin), logMax = Math.log10(edadMax);
    var maxY = Math.max.apply(null, preds.concat([actual, 10])) * 1.12;
    var minY = Math.min(0, Math.min.apply(null, preds.concat([actual])) * 1.12);
    var lx = function (a) {
      return m.l + ((Math.log10(a) - logMin) / (logMax - logMin || 1)) * (W - m.l - m.r);
    };
    var ly = function (p) {
      return m.t + (1 - (p-minY) / (maxY-minY)) * (H - m.t - m.b);
    };

    var s = '';
    // grilla horizontal
    var paso = (maxY - minY) / 5;
    for (var tick = 0; tick <= 5; tick++) {
      var g = minY + tick * paso;
      var yy = ly(g);
      s += '<line class="grilla" x1="' + m.l + '" y1="' + yy.toFixed(1) + '" x2="' + (W - m.r) + '" y2="' + yy.toFixed(1) + '"/>';
      s += '<text x="' + (m.l - 8) + '" y="' + (yy + 3.5).toFixed(1) + '" text-anchor="end">' + fmt1.format(g) + '</text>';
    }
    // puntos de la curva
    var d = preds.map(function (p, i) {
      return (i === 0 ? 'M' : 'L') + lx(edades[i]).toFixed(1) + ' ' + ly(p).toFixed(1);
    }).join(' ');
    s += '<path class="linea" d="' + d + '"/>';
    s += '<circle class="punto" cx="' + lx(edades[0]).toFixed(1) + '" cy="' + ly(preds[0]).toFixed(1) + '" r="3"/>';

    // eje x: ticks de edad
    [edadMin, 7, 28, 90, 180, edadMax].filter(function(a,i,arr){return a>=edadMin && a<=edadMax && arr.indexOf(a)===i;}).forEach(function (a) {
      var xx = lx(a);
      s += '<line class="eje" x1="' + xx.toFixed(1) + '" y1="' + (H - m.b) + '" x2="' + xx.toFixed(1) + '" y2="' + (H - m.b + 4) + '"/>';
      s += '<text x="' + xx.toFixed(1) + '" y="' + (H - m.b + 18) + '" text-anchor="middle">' + a + '</text>';
    });
    s += '<text x="' + ((W + m.l) / 2) + '" y="' + (H - 6) + '" text-anchor="middle">edad (días, escala log)</text>';
    s += '<text x="14" y="' + (H / 2) + '" text-anchor="middle" transform="rotate(-90 14 ' + (H / 2) + ')">MPa</text>';

    // eje y
    s += '<line class="eje" x1="' + m.l + '" y1="' + m.t + '" x2="' + m.l + '" y2="' + (H - m.b) + '"/>';
    s += '<line class="eje" x1="' + m.l + '" y1="' + (H - m.b) + '" x2="' + (W - m.r) + '" y2="' + (H - m.b) + '"/>';

    // marcador de la edad elegida
    var edad = vals[claveEdad];
    if (isFinite(edad) && edad >= edadMin && edad <= edadMax) {
      var mx = lx(edad), my = ly(actual);
      s += '<line class="grilla" x1="' + mx.toFixed(1) + '" y1="' + m.t + '" x2="' + mx.toFixed(1) + '" y2="' + (H - m.b) + '" stroke="#c9d2dc" stroke-dasharray="3 4"/>';
      s += '<circle class="marcador" cx="' + mx.toFixed(1) + '" cy="' + my.toFixed(1) + '" r="5"/>';
      var etiqueta = fmt1.format(actual) + ' MPa';
      var ancho = etiqueta.length * 6.2;
      var ex = Math.min(Math.max(mx + 10, m.l + 4), W - m.r - ancho - 6);
      s += '<rect x="' + ex.toFixed(1) + '" y="' + (my - 22).toFixed(1) + '" width="' + ancho.toFixed(1) +
        '" height="17" rx="4" fill="#0e6b5b"/>';
      s += '<text class="etiqueta" x="' + (ex + ancho / 2).toFixed(1) + '" y="' + (my - 9.5).toFixed(1) +
        '" text-anchor="middle" style="fill:#fff">' + etiqueta + '</text>';
    }

    svg.innerHTML = s;
  }

  function dibujarDispersion(puntos) {
    var svg = el('dispersion');
    var W = 560, H = 430;
    var m = { l: 52, r: 18, t: 18, b: 46 };
    var dmin = Math.min(0, ...puntos.map(p => Math.min(p.y, p.p))) - 5;
    var dmax = Math.max(1, ...puntos.map(p => Math.max(p.y, p.p))) + 5;
    var ancho = W - m.l - m.r, alto = H - m.t - m.b;
    var px = function (v) { return m.l + ((v - dmin) / (dmax - dmin)) * ancho; };
    var py = function (v) { return m.t + (1 - (v - dmin) / (dmax - dmin)) * alto; };

    var s = '';
    Array.from({length: 5}, (_,i) => dmin + (dmax-dmin)*i/4).forEach(function (t) {
      s += '<line class="grilla" x1="' + px(t).toFixed(1) + '" y1="' + py(0).toFixed(1) +
        '" x2="' + px(t).toFixed(1) + '" y2="' + py(dmax).toFixed(1) + '"/>';
      s += '<text x="' + px(t).toFixed(1) + '" y="' + (H - m.b + 17) + '" text-anchor="middle">' + fmt1.format(t) + '</text>';
      s += '<line class="grilla" x1="' + px(dmin).toFixed(1) + '" y1="' + py(t).toFixed(1) +
        '" x2="' + px(dmax).toFixed(1) + '" y2="' + py(t).toFixed(1) + '"/>';
      s += '<text x="' + (m.l - 18) + '" y="' + (py(t) + 3.5).toFixed(1) + '" text-anchor="end">' + fmt1.format(t) + '</text>';
    });

    // Línea ideal: resistencia predicha igual a la real.
    s += '<line class="ideal" x1="' + px(dmin) + '" y1="' + py(dmin) + '" x2="' + px(dmax) + '" y2="' + py(dmax) + '"/>';

    // ejes en x = 0 e y = 0 (no en el borde: hay una predicción negativa)
    s += '<line class="eje" x1="' + px(dmin) + '" y1="' + py(0) + '" x2="' + px(dmax) + '" y2="' + py(0) + '"/>';
    s += '<line class="eje" x1="' + px(0) + '" y1="' + py(dmin) + '" x2="' + px(0) + '" y2="' + py(dmax) + '"/>';

    puntos.forEach(function (p) {
      s += '<circle class="punto" cx="' + px(p.y).toFixed(1) + '" cy="' + py(p.p).toFixed(1) + '" r="2.7"/>';
    });

    s += '<text x="' + ((W + m.l) / 2) + '" y="' + (H - 8) + '" text-anchor="middle">resistencia real (MPa)</text>';
    s += '<text x="14" y="' + (H / 2) + '" text-anchor="middle" transform="rotate(-90 14 ' + (H / 2) + ')">predicha (MPa)</text>';

    svg.innerHTML = s;
  }

  function dibujarMetricas() {
    var items = [
      ['MAE', fmt2.format(MET.mae_test) + ' MPa', 'error absoluto medio'],
      ['RMSE', fmt2.format(MET.rmse_test) + ' MPa', 'da más peso a errores grandes'],
      ['R²', new Intl.NumberFormat('es-AR', {minimumFractionDigits:3, maximumFractionDigits:3}).format(MET.r2_test), 'coeficiente de determinación'],
      ['Test', M.meta.split.test + ' filas', 'registros reservados']
    ];
    el('metricas').innerHTML = items.map(function (it) {
      return '<div class="metrica"><b>' + it[1] + '</b><span>' + it[0] + '' + '</span></div>';
    }).join('');

    el('tabla-metricas').querySelector('tbody').innerHTML = M.meta.comparacion.map(function (c) {
      var esRed = c.clave === 'red';
      var mae = fmt2.format(c.mae);
      var rmse = fmt2.format(c.rmse);
      var nombre = c.nombre;
      if (esRed) {
        mae = '<b>' + mae + '</b>';
        rmse = '<b>' + rmse + '</b>';
        nombre = '<b>' + nombre + '</b>';
      }
      return '<tr><td>' + nombre + '</td><td>' + mae + '</td><td>' + rmse + '</td></tr>';
    }).join('');
  }

  // Evidencia del entrenamiento: Flask la envía desde el modelo guardado.
  function dibujarEvidencia() {
    if (!M.meta.validacion || !M.curvas_perdida || !M.resistencia_train) return;
    el('evidencia').classList.remove('oculto');
    el('validacion-tabla').innerHTML = M.meta.validacion.map(function(f) {
      return '<tr>' + [f.Modelo, fmt2.format(f.MAE), fmt2.format(f.RMSE), fmt2.format(f['MAE train']),
        fmt2.format(f.Segundos), f['Épocas'], f['Aviso convergencia'] ? 'Sí' : 'No'].map(function(v) {
        return '<td>' + v + '</td>';
      }).join('') + '</tr>';
    }).join('');
    el('estadisticas-tabla').innerHTML = M.estadisticas_train.map(function(f) {
      return '<tr><td>' + f.variable + '</td>' + [f.min, f.max, f.media, f.desvio, f.correlacion].map(function(v) {
        return '<td>' + (v === null ? '—' : fmt2.format(v)) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    el('grupos-split').textContent = 'Grupos: entrenamiento ' + M.grupos_split.train + ', validación ' + M.grupos_split.val + ', prueba ' + M.grupos_split.test + '. Sin grupos compartidos.';
    el('versiones').textContent = 'Versiones del entrenamiento: ' + Object.entries(M.versiones).map(function(p){return p.join(' ');}).join(' · ');
    function ejes(xmin, xmax, ymax, etiqueta) {
      var html = '<path class="eje" d="M50 15 V210 H540" fill="none"/>';
      for (var i=0; i<=4; i++) {
        var x=50+i*490/4, y=210-i*195/4;
        html += '<text x="'+x+'" y="226" text-anchor="middle">'+fmt1.format(xmin+(xmax-xmin)*i/4)+'</text>';
        html += '<text x="43" y="'+(y+4)+'" text-anchor="end">'+fmt1.format(ymax*i/4)+'</text>';
      }
      return html+'<text x="295" y="246" text-anchor="middle">'+etiqueta+'</text>';
    }
    var curvas = [M.curvas_perdida['Red A'], M.curvas_perdida['Red B']];
    var maxE = Math.max.apply(null, curvas.map(function(c){return c.length;}));
    var maxP = Math.max.apply(null, curvas[0].concat(curvas[1])) || 1;
    el('perdida-web').innerHTML = ejes(1, maxE, maxP, 'Época') + curvas.map(function(c,j){
      var d=c.map(function(v,i){return (i?'L':'M')+(50+i*490/Math.max(1,maxE-1))+' '+(210-v*195/maxP);}).join(' ');
      return '<path d="'+d+'" fill="none" stroke="'+(j?'#6877a9':'#0e6b5b')+'" stroke-width="1.8"/>';
    }).join('');
    function histograma(id, valores) {
      var min=Math.min.apply(null,valores), max=Math.max.apply(null,valores);
      if (min===max) max=min+1;
      var n=20, cuentas=Array(n).fill(0);
      valores.forEach(function(v){cuentas[Math.min(n-1,Math.floor((v-min)/(max-min)*n))]++;});
      var cima=Math.max.apply(null,cuentas) || 1;
      el(id).innerHTML=ejes(min,max,cima,'MPa')+cuentas.map(function(c,i){
        var h=c*195/cima;
        return '<rect x="'+(50+i*490/n)+'" y="'+(210-h)+'" width="'+(490/n-1)+'" height="'+h+'" fill="#0e6b5b" opacity=".8"/>';
      }).join('');
    }
    histograma('train-web',M.resistencia_train);
    var residuos=M.test.map(function(p){return p.y-p.p;});
    histograma('residuos-web',residuos);
    el('resumen-residuos').textContent='Residuo medio: '+fmt2.format(residuos.reduce(function(a,b){return a+b;},0)/residuos.length)+' MPa. Error absoluto máximo: '+fmt2.format(Math.max.apply(null,residuos.map(Math.abs)))+' MPa. Predicciones no positivas: '+M.test.filter(function(p){return p.p<=0;}).length+'.';
  }

  // ------------------------------------------------------------- arranque
  el('variable-ejemplo').innerHTML = variables.map((v,i)=>'<option value="'+i+'">'+v.etiqueta+'</option>').join('');
  el('neurona-ejemplo').innerHTML = Array.from({length:Number(arq[1])},(_,j)=>'<option value="'+j+'">Neurona '+(j+1)+'</option>').join('');
  el('variable-ejemplo').addEventListener('change', ejemploEscalar);
  el('neurona-ejemplo').addEventListener('change', ejemploNeurona);
  el('tabla-neuronas').addEventListener('click', function(e) {
    var b=e.target.closest('[data-neurona]');
    if (!b) return;
    el('neurona-ejemplo').value=b.dataset.neurona;
    ejemploNeurona();
    el('neurona-ejemplo').focus();
  });
  dibujarAprendizaje();

  el('campos').addEventListener('input', function (e) {
    if (!e.target.id.startsWith('in_')) return;
    presetActual = -1;
    marcarPreset();
    actualizar();
  });

  el('reset').addEventListener('click', function () {
    presetActual = 0;
    valores = valoresDePreset(M.presets[0]);
    escribirEntradas();
    actualizar();
  });

  // Los campos se construyen con valores iniciales: reescribir por si acaso.
  escribirEntradas();
  dibujarMetricas();
  dibujarEvidencia();
  dibujarDispersion(M.test);
  actualizar();

})();

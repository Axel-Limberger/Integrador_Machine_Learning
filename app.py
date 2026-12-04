"""Aplicación local: la predicción y los cálculos de la red se hacen en Python."""
from pathlib import Path
import math

import joblib
import numpy as np
import pandas as pd

BASE = Path(__file__).resolve().parent
RUTA_MODELO = BASE / "modelo_hormigon.joblib"
ETIQUETAS = {
    "cement": "Cemento", "blast_furnace_slag": "Escoria de horno",
    "fly_ash": "Ceniza volante", "water": "Agua",
    "superplasticizer": "Superplastificante", "coarse_aggregate": "Agregado grueso",
    "fine_aggregate": "Agregado fino", "age": "Edad",
}


def preparar_web(modelo):
    """Información de entrenamiento para las tablas y los gráficos del navegador."""
    informe = modelo.informe_
    columnas = list(modelo.feature_names_in_)
    escalador, red = modelo["escalador"], modelo["modelo"]
    seleccion = informe["seleccion"]
    fila = next(f for f in informe["validacion"] if f["Modelo"] == seleccion)
    prueba = informe["test"][seleccion]
    variables = []
    for i, c in enumerate(columnas):
        minimo, maximo = modelo.rangos_entrenamiento_[c]
        variables.append({"clave": c, "etiqueta": ETIQUETAS[c],
                          "unidad": "días" if c == "age" else "kg/m³",
                          "min": float(minimo), "max": float(maximo),
                          "media": float(escalador.mean_[i]), "desvio": float(escalador.scale_[i])})
    # Ejemplos de test, solo para ilustrar el funcionamiento, no para elegir modelos.
    casos = informe["casos_test"]
    posiciones = list(dict.fromkeys(min(i, len(casos)-1) for i in (120, 0, 58, 73)))
    presets = [{"nombre": f"Ensayo {i+1} · {casos[i]['valores']['age']:g} d",
                "valores": casos[i]["valores"], "medido": casos[i]["y"]} for i in posiciones]
    # Desglose de métricas a partir de las predicciones de prueba ya guardadas.
    reales = np.array([c["y"] for c in casos], dtype=float)
    predichos = np.array([c["p"] for c in casos], dtype=float)
    errores = reales - predichos
    suma_abs = float(np.abs(errores).sum())
    suma_cuad = float((errores ** 2).sum())
    suma_total = float(((reales - reales.mean()) ** 2).sum())
    return {
        "detalle_metricas": {"n": len(casos), "suma_abs": suma_abs,
                             "suma_cuad": suma_cuad, "mse": suma_cuad / len(casos),
                             "media_test": float(reales.mean()), "suma_total": suma_total,
                             "ejemplo": {"real": float(reales[0]), "predicho": float(predichos[0]),
                                         "error": float(errores[0]), "absoluto": float(abs(errores[0])),
                                         "cuadrado": float(errores[0] ** 2)},
                             "media_train": float(np.mean(informe["resistencia_train"])),
                             "suma_train": float(np.sum(informe["resistencia_train"]))},
        "meta": {"arquitectura": "-".join(map(str, [len(columnas), *red.hidden_layer_sizes, 1])),
                 "parametros": int(sum(a.size for a in red.coefs_ + red.intercepts_)),
                 "filas": informe["filas"], "grupos": informe["grupos"],
                 "duplicados": informe["duplicados"], "split": informe["split"],
                 "seleccion": seleccion, "epocas": int(red.n_iter_), "segundos": fila["Segundos"],
                 "validacion": informe["validacion"], "comparacion": informe["comparacion_test"],
                 "metricas": {"mae_test": prueba["MAE"], "rmse_test": prueba["RMSE"],
                              "r2_test": informe["r2_test"]}},
        "variables": variables, "presets": presets,
        "test": [{"y": c["y"], "p": c["p"]} for c in casos],
        "curvas_perdida": informe["curvas_perdida"],
        "resistencia_train": informe["resistencia_train"],
        "estadisticas_train": [dict(f, variable=ETIQUETAS.get(f["variable"], "Resistencia (MPa)"))
                                for f in informe["estadisticas_train"]],
        "grupos_split": informe["grupos_split"],
        "versiones": informe["versiones"],
    }


def calcular_prediccion(modelo, valores):
    """Predicción oficial de sklearn y explicación de sus activaciones."""
    columnas = list(modelo.feature_names_in_)
    if not isinstance(valores, dict) or set(valores) != set(columnas):
        raise ValueError("Se requieren las ocho variables del hormigón.")
    numeros = []
    for c in columnas:
        v = valores[c]
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            raise ValueError(f"{ETIQUETAS[c]}: ingresá un número.")
        if not math.isfinite(v) or v < 0 or (c == "age" and v <= 0):
            raise ValueError(f"{ETIQUETAS[c]}: valor inválido.")
        numeros.append(float(v))
    entrada = pd.DataFrame([numeros], columns=columnas)
    # Esta es la predicción que se muestra al usuario.
    total = float(modelo.predict(entrada)[0])
    escalador, red = modelo["escalador"], modelo["modelo"]
    z = escalador.transform(entrada)[0]
    # Solo para explicar qué ocurre dentro de la red, no para reemplazar predict().
    pesos_ocultos = red.coefs_[0]
    sesgos_ocultos = red.intercepts_[0]
    productos = z[:, None] * pesos_ocultos
    suma_productos = productos.sum(axis=0)
    suma = z @ pesos_ocultos + sesgos_ocultos
    h = np.maximum(0, suma)
    pesos = red.coefs_[1][:, 0]
    aportes = h * pesos
    sesgo = float(red.intercepts_[1][0])
    if not math.isclose(total, float(aportes.sum() + sesgo), abs_tol=1e-6, rel_tol=1e-10):
        raise ValueError("La explicación no coincide con la predicción del modelo.")

    # Curva de edad, limitada al rango observado durante entrenamiento.
    minimo, maximo = modelo.rangos_entrenamiento_["age"]
    edades = sorted({float(a) for a in [minimo, 3, 5, 7, 14, 21, 28, 42, 56, 90, 120, 180, 270, 365, maximo]
                     if minimo <= a <= maximo})
    mezclas = pd.concat([entrada] * len(edades), ignore_index=True)
    mezclas["age"] = edades
    curva = modelo.predict(mezclas)
    return {"total": total, "normalizados": z.tolist(), "z": suma.tolist(), "h": h.tolist(),
            "centrados": (entrada.to_numpy()[0] - escalador.mean_).tolist(),
            "pesos_ocultos": pesos_ocultos.T.tolist(),
            "sesgos_ocultos": sesgos_ocultos.tolist(),
            "productos_ocultos": productos.T.tolist(),
            "sumas_productos": suma_productos.tolist(),
            "suma_aportes": float(aportes.sum()),
            "pesos_salida": pesos.tolist(), "aportes": aportes.tolist(), "sesgo": sesgo,
            "edades": edades, "curva": curva.tolist()}


def crear_app(modelo):
    from flask import Flask, jsonify, render_template, request

    app = Flask(__name__)
    datos_web = preparar_web(modelo)

    @app.get("/")
    def inicio():
        return render_template("index.html", datos=datos_web)

    @app.post("/api/predecir")
    def predecir():
        try:
            return jsonify(calcular_prediccion(modelo, request.get_json(silent=True)))
        except (ValueError, OverflowError, FloatingPointError) as error:
            return jsonify({"error": str(error)}), 400

    return app


if __name__ == "__main__":
    if not RUTA_MODELO.exists():
        raise SystemExit("Primero ejecutá main.py para entrenar el modelo.")
    modelo = joblib.load(RUTA_MODELO)
    if not hasattr(modelo, "informe_") or "estadisticas_train" not in modelo.informe_:
        raise SystemExit("Ejecutá el nuevo main.py para actualizar el modelo.")
    crear_app(modelo).run(host="127.0.0.1", port=5000, debug=False)

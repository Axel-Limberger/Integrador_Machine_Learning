import platform
import time
import warnings
from importlib.metadata import version
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.dummy import DummyRegressor
from sklearn.exceptions import ConvergenceWarning
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import GroupShuffleSplit
from sklearn.neural_network import MLPRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler


SEMILLA = 42
BASE = Path(__file__).resolve().parent
TARGET = "concrete_compressive_strength"

COLUMNAS = [
    "cement",
    "blast_furnace_slag",
    "fly_ash",
    "water",
    "superplasticizer",
    "coarse_aggregate",
    "fine_aggregate",
    "age",
]


def cargar_datos():
    """Carga el CSV y revisa que sus datos sean válidos."""
    datos = pd.read_csv(BASE / "data" / "concrete_data.csv")
    datos.columns = datos.columns.str.strip()

    columnas_esperadas = COLUMNAS + [TARGET]

    if not datos.columns.is_unique or set(datos.columns) != set(columnas_esperadas):
        raise ValueError("Revisar los nombres de las columnas del CSV.")

    if datos.empty or datos.isna().any().any():
        raise ValueError("Revisar datos vacíos o faltantes antes de entrenar.")

    if not all(pd.api.types.is_numeric_dtype(datos[columna]) for columna in datos):
        raise ValueError("Todas las variables deben ser numéricas.")

    if not np.isfinite(datos.to_numpy()).all():
        raise ValueError("Hay valores no finitos.")

    return datos


def crear_red(neuronas):
    """Crea una red neuronal precedida por un escalador."""
    return Pipeline([
        ("escalador", StandardScaler()),
        (
            "modelo",
            MLPRegressor(
                hidden_layer_sizes=(neuronas,),
                activation="relu",
                solver="adam",
                alpha=0.001,
                batch_size=64,
                learning_rate_init=0.001,
                max_iter=5000,
                random_state=SEMILLA,
            ),
        ),
    ])


def medir(y_real, predicciones):
    """Calcula el error absoluto medio (MAE) y la raíz del error cuadrático medio (RMSE)."""
    return {
        "MAE": mean_absolute_error(y_real, predicciones),
        "RMSE": np.sqrt(mean_squared_error(y_real, predicciones)),
    }


def entrenar_y_comparar(modelos, X_train, y_train, X_val, y_val):
    """Entrena los modelos y los compara usando los datos de validación."""
    resultados = []
    hubo_aviso_convergencia = False

    for nombre, modelo in modelos.items():
        inicio = time.perf_counter()

        with warnings.catch_warnings(record=True) as avisos:
            warnings.simplefilter("always")
            modelo.fit(X_train, y_train)

        segundos = time.perf_counter() - inicio

        for aviso in avisos:
            print(nombre, ":", aviso.message)

        aviso_convergencia = any(
            issubclass(aviso.category, ConvergenceWarning)
            for aviso in avisos
        )
        hubo_aviso_convergencia |= aviso_convergencia

        metricas_validacion = medir(y_val, modelo.predict(X_val))
        mae_entrenamiento = medir(
            y_train,
            modelo.predict(X_train),
        )["MAE"]

        epocas = 0
        if nombre != "Baseline":
            epocas = modelo["modelo"].n_iter_

        resultados.append({
            "Modelo": nombre,
            **metricas_validacion,
            "MAE train": mae_entrenamiento,
            "Segundos": segundos,
            "Épocas": epocas,
            "Aviso convergencia": aviso_convergencia,
        })

    comparacion = pd.DataFrame(resultados).set_index("Modelo")
    return comparacion, hubo_aviso_convergencia


def main():
    datos = cargar_datos()

    # Las entradas son los ingredientes y la edad; el resultado es la resistencia.
    X = datos[COLUMNAS]
    y = datos[TARGET]

    # Las mezclas iguales se mantienen en el mismo grupo, aunque tengan distinta edad.
    grupos = X.groupby(COLUMNAS[:-1]).ngroup()

    # Partición aproximada 60/20/20 por grupos, no por registros individuales.
    separador = GroupShuffleSplit(
        n_splits=1,
        test_size=0.20,
        random_state=SEMILLA,
    )
    dev, test = next(separador.split(X, y, grupos))

    separador = GroupShuffleSplit(
        n_splits=1,
        test_size=0.25,
        random_state=SEMILLA,
    )
    train_rel, val_rel = next(
        separador.split(
            X.iloc[dev],
            y.iloc[dev],
            grupos.iloc[dev],
        )
    )

    train = dev[train_rel]
    val = dev[val_rel]

    X_train, y_train = X.iloc[train], y.iloc[train]
    X_val, y_val = X.iloc[val], y.iloc[val]
    X_test, y_test = X.iloc[test], y.iloc[test]

    grupos_train = set(grupos.iloc[train])
    grupos_val = set(grupos.iloc[val])
    grupos_test = set(grupos.iloc[test])

    assert grupos_train.isdisjoint(grupos_val)
    assert grupos_train.isdisjoint(grupos_test)
    assert grupos_val.isdisjoint(grupos_test)

    # Estas estadísticas se calculan solo con los datos de entrenamiento.
    datos_train = datos.iloc[train]
    estadisticas = datos_train.describe().T
    correlaciones = datos_train.corr()[TARGET]

    modelos = {
        "Baseline": DummyRegressor(strategy="mean"),
        "Red A": crear_red(8),
        "Red B": crear_red(16),
    }

    comparacion, hubo_aviso = entrenar_y_comparar(
        modelos,
        X_train,
        y_train,
        X_val,
        y_val,
    )

    # Se elige la red con menor MAE de validación.
    # En caso de empate exacto, se prefiere la Red A por su menor complejidad.
    nombre_final = comparacion.loc[["Red A", "Red B"], "MAE"].idxmin()
    modelo_final = modelos[nombre_final]

    if hubo_aviso:
        print(comparacion.round(3))
        raise SystemExit(
            "Revisá la convergencia antes de evaluar test. "
            "No se guardó un modelo nuevo."
        )

    # El conjunto de prueba se usa para la evaluación final.
    predicciones = modelo_final.predict(X_test)

    resultado_test = pd.DataFrame(
        [
            medir(y_test, modelos["Baseline"].predict(X_test)),
            medir(y_test, predicciones),
        ],
        index=["Baseline", nombre_final],
    )

    comparacion_test = [
        {
            "clave": clave,
            "nombre": nombre,
            **{
                metrica.lower(): valor
                for metrica, valor in resultado_test.loc[nombre].items()
            },
        }
        for clave, nombre in [
            ("baseline", "Baseline"),
            ("red", nombre_final),
        ]
    ]

    # Guardamos información que la aplicación web puede mostrar.
    modelo_final.rangos_entrenamiento_ = {
        columna: (X_train[columna].min(), X_train[columna].max())
        for columna in COLUMNAS
    }

    modelo_final.informe_ = {
        "seleccion": nombre_final,
        "validacion": comparacion.reset_index().to_dict("records"),
        "test": resultado_test.to_dict("index"),
        "particiones": [
            train.tolist(),
            val.tolist(),
            test.tolist(),
        ],
        "estadisticas_train": [
            {
                "variable": columna,
                "min": float(estadisticas.loc[columna, "min"]),
                "max": float(estadisticas.loc[columna, "max"]),
                "media": float(estadisticas.loc[columna, "mean"]),
                "desvio": float(estadisticas.loc[columna, "std"]),
                "correlacion": (
                    float(correlaciones[columna])
                    if pd.notna(correlaciones[columna])
                    else None
                ),
            }
            for columna in COLUMNAS + [TARGET]
        ],
        "grupos_split": {
            "train": len(grupos_train),
            "val": len(grupos_val),
            "test": len(grupos_test),
        },
        "versiones": {
            "Python": platform.python_version(),
            **{
                paquete: version(paquete)
                for paquete in ("numpy", "pandas", "scikit-learn", "joblib")
            },
        },
        "curvas_perdida": {
            nombre: modelos[nombre]["modelo"].loss_curve_
            for nombre in ["Red A", "Red B"]
        },
        "resistencia_train": y_train.tolist(),
        "filas": len(datos),
        "duplicados": int(datos.duplicated().sum()),
        "grupos": int(grupos.nunique()),
        "split": {
            "train": len(train),
            "val": len(val),
            "test": len(test),
        },
        "r2_test": float(r2_score(y_test, predicciones)),
        "comparacion_test": comparacion_test,
        "casos_test": [
            {
                "valores": {
                    columna: float(fila[columna])
                    for columna in COLUMNAS
                },
                "y": float(real),
                "p": float(prediccion),
            }
            for (_, fila), real, prediccion in zip(
                X_test.iterrows(),
                y_test,
                predicciones,
            )
        ],
    }

    joblib.dump(modelo_final, BASE / "modelo_hormigon.joblib")
    print("Modelo guardado. Ejecutá python app.py para abrir la aplicación web.")


if __name__ == "__main__":
    main()

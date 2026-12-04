# Predicción de la resistencia a compresión del hormigón

Trabajo integrador de Inteligencia Artificial y Sistemas Expertos. La aplicación web estima la resistencia a la compresión del hormigón (en MPa) a partir de las cantidades de siete materiales y su edad en días.

La red neuronal aprende de ensayos históricos: ajusta sus parámetros para reducir la diferencia entre la resistencia medida y la estimada. Luego reutiliza esos parámetros para predecir nuevas mezclas, sin volver a entrenarse con cada consulta.

## Estructura

```text
hormigon_flask_simplificado/
├── data/
│   └── concrete_data.csv          # copiar el CSV original aquí
├── templates/
│   └── index.html
├── static/
│   ├── estilos.css
│   └── script.js
├── main.py
├── app.py
├── requirements.txt
└── README.md
```

`modelo_hormigon.joblib` se genera al entrenar. No se generan CSV, PNG ni la carpeta `resultados`. El dataset original y el modelo entrenado no se incluyen en este paquete.

## Flujo de funcionamiento

```mermaid
flowchart TD
    A[Dataset CSV] --> B[main.py: auditoría y partición por grupos]
    B --> C[Entrenamiento del baseline y dos redes MLP]
    C --> D[Selección por MAE de validación]
    D --> E[Evaluación final en test]
    E --> F[modelo_hormigon.joblib]
    F --> G[app.py: Flask]
    G --> H[Interfaz web]
    H -->|Dosificación y edad| G
    G -->|Predicción y explicación calculadas en Python| H
```

- **main.py:** entrena las redes de 8 y 16 neuronas, selecciona por MAE en validación y evalúa en prueba. El escalado se ajusta únicamente en entrenamiento. Conserva los grupos de composiciones en una única partición. Los duplicados se mantienen como posibles ensayos repetidos; su origen debe investigarse. En validación se comparan el baseline y las dos redes; en prueba se evalúan únicamente el baseline y la red seleccionada. Guarda el pipeline y los datos de evaluación en el mismo `.joblib`.
- **app.py:** carga el pipeline entrenado una vez e implementa la aplicación Flask. La ruta `/` sirve el HTML y `POST /api/predecir` recibe las ocho variables, valida los datos, usa `modelo.predict()` y calcula los detalles explicativos (estandarización, activaciones, aportes a la salida y curva por edad). No reentrena el modelo.
- **templates/index.html:** define la interfaz web.
- **static/estilos.css:** define los estilos.
- **static/script.js:** envía las entradas a Flask y actualiza las tablas y los gráficos con los resultados devueltos. No implementa la predicción neuronal.

## Proceso de Machine Learning

```mermaid
flowchart TD
    A[Dataset] --> B[Auditoría y separación por composición]
    B --> C[Entrenamiento]
    B --> D[Validación]
    B --> E[Prueba]
    C --> F[Baseline: promedio]
    C --> G[Red A: 8 neuronas]
    C --> H[Red B: 16 neuronas]
    F --> I[Comparación en validación]
    G --> I
    H --> I
    D --> I
    I --> J[Selección de la red por menor MAE]
    J --> K[Evaluación final]
    E --> K
    F --> K
    K --> L[Modelo y resultados guardados]
```

## Proceso de predicción

```mermaid
sequenceDiagram
    actor U as Usuario
    participant W as Interfaz web
    participant F as Flask
    participant M as Modelo en Python
    U->>W: Ingresa composición y edad
    W->>F: Envía las ocho variables
    F->>F: Valida las entradas
    F->>M: Solicita una predicción
    M->>M: Estandariza y aplica la red neuronal
    M-->>F: Resistencia estimada y detalles
    F-->>W: Resultados en JSON
    W-->>U: Predicción y gráficos
```

## Decisiones principales

| Implementación | Justificación |
|---|---|
| Regresión supervisada | La resistencia es una variable numérica conocida en los datos históricos. |
| Separación por grupos | Reduce la fuga de información entre composiciones idénticas medidas a distintas edades. |
| StandardScaler dentro de Pipeline | Ajusta el escalado solo con entrenamiento y aplica la misma transformación al predecir. |
| Baseline y dos MLP (8 y 16 neuronas) | Compara el aprendizaje neuronal con una referencia sencilla y controla el cambio de arquitectura. |
| ReLU, Adam y regularización L2 | Permiten aprender relaciones no lineales, ajustar parámetros y limitar el sobreajuste. |
| MAE, RMSE y R² | Describen el error promedio, los errores grandes y el desempeño del modelo. |
| Selección por MAE de validación | Reserva test para la evaluación final. |
| Semilla 42, índices y versiones | Conservan evidencia de reproducibilidad. |
| Joblib y Flask | Reutilizan el modelo entrenado directamente en Python, sin duplicar el cálculo neuronal en JavaScript. |
| Tablas y gráficos web | Presentan las estadísticas de entrenamiento, métricas, activaciones, curvas de pérdida, curva por edad y residuos sin generar CSV ni PNG. |
| Validación y advertencias | Detectan entradas inválidas y señalan posibles extrapolaciones o predicciones sin sentido físico. |

## Ejecución (Windows / PowerShell)

Copiar el CSV original en `data/concrete_data.csv`. Desde la carpeta del proyecto, con el entorno virtual activo:

```powershell
python -m pip install -r requirements.txt
python main.py
python app.py
```

Abrir http://127.0.0.1:5000/ en el navegador. Mantener `app.py` ejecutándose mientras se usa la web. Para cerrar el servidor, presionar Ctrl+C. No abrir el HTML con doble clic: ahora necesita Flask. No hace falta conexión a internet después de instalar las dependencias.

Es necesario volver a entrenar con este `main.py`, incluso si ya existe un `.joblib` de la versión anterior. Si se desea actualizar el modelo, detener el servidor, ejecutar `main.py` y volver a iniciar `app.py`. No se necesita `predict.py`, `exportar_modelo.py` ni `modelo.js`. Si aparece un aviso de convergencia, el entrenamiento se detiene antes de test; revisar la advertencia y los resultados de validación. No cambiar hiperparámetros basándose en test.

## Prueba funcional

Ingresar cemento 350, escoria 50, ceniza 0, agua 180, superplastificante 5, agregado grueso 1000, agregado fino 750 y edad 28. Si se reproduce la ejecución anterior, la estimación será aproximadamente 46,84 MPa. Variar la edad a 7 y 90 días. Comprobar también los ejemplos de test precargados y las advertencias ante valores inválidos o fuera de rango.

## Limitaciones

Estimación académica; no sustituye ensayos de laboratorio ni certifica aptitud estructural. El MAE no es un intervalo de predicción. La red puede producir predicciones no positivas o relaciones no monótonas. La evaluación corresponde a una partición y semilla; no se ha establecido la variabilidad entre semillas.

Registrar en el informe la procedencia, licencia y versión del CSV, las versiones de bibliotecas (las del entrenamiento se muestran en la web; para el entorno completo, usar `python -m pip freeze`) y los resultados de la ejecución real. La interfaz no reemplaza el informe ni el notebook ejecutable cuando lo exige la cátedra.

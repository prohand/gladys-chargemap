# Chargemap

Trae a Gladys el historial de sus recargas Chargemap: la última sesión de recarga y los gastos de su tarjeta Chargemap en el mes y el año en curso.

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **Chargemap** y haga clic en **Instalar**.
3. Espere a que el contenedor arranque: la integración aparece en la lista.

## Configuración

Abra la pestaña **Configuración** de la integración:

- **Correo electrónico** y **Contraseña**: los de su cuenta Chargemap, la que usa en chargemap.com o en la aplicación Chargemap. La contraseña se guarda como secreto en Gladys y solo se envía a la página de inicio de sesión de Chargemap.
- **Intervalo de actualización**: frecuencia de lectura del historial, en segundos (una hora por defecto, 15 minutos como mínimo).

Guarde: la integración inicia sesión y muestra su estado. El botón **Probar la conexión y actualizar** inicia sesión, lee el historial al momento y resume lo que encontró.

Si el estado indica que el inicio de sesión fue rechazado, compruebe el correo y la contraseña, y luego inicie sesión una vez en chargemap.com: puede que Chargemap espere que acepte nuevas condiciones. La integración deja de intentarlo hasta que cambie las credenciales o pulse el botón de prueba, así una contraseña incorrecta nunca bloquea su cuenta.

## Uso

En **Descubrimiento**, añada el dispositivo **Chargemap badge**. Ofrece:

| Función                      | Unidad  |
| ---------------------------- | ------- |
| Energía de la última sesión  | kWh     |
| Coste de la última sesión    | €       |
| Duración de la última sesión | minutos |
| Estación de la última sesión | texto   |
| Energía del mes              | kWh     |
| Gastos del mes               | €       |
| Sesiones del mes             | número  |
| Energía del año              | kWh     |
| Gastos del año               | €       |
| Sesiones del año             | número  |

Una sesión cuenta en el mes y el año en que comenzó. Muestre los valores en un panel o úselos en una escena, por ejemplo para recibir un mensaje cuando los gastos del mes superen un presupuesto.

## Escenas y paneles

### Disparadores de escena

| Disparador                               | Cuándo                                                                          | Filtro                                                   | Variables                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Nueva sesión de recarga Chargemap**    | aparece una sesión en el historial                                              | estación (nombre exacto, vacío para todas)               | estación, energía (kWh), coste (€), duración (minutos), inicio, gasto y sesiones del mes |
| **Gasto mensual de Chargemap alcanzado** | el gasto del mes alcanza un umbral (10, 25, 50, 75, 100, 150, 200, 300 o 500 €) | umbral                                                   | umbral alcanzado, gasto, energía y sesiones del mes                                      |
| **Conexión con Chargemap perdida**       | la conexión falla cuando funcionaba (o al arrancar)                             | causa: inicio de sesión rechazado, Chargemap inaccesible | causa (`auth_refused` o `unreachable`)                                                   |
| **Conexión con Chargemap restablecida**  | la conexión vuelve a funcionar tras una pérdida                                 | ninguno                                                  | minutos sin conexión                                                                     |

Cada umbral de gasto se dispara una vez al mes. Las sesiones se detectan comparando dos lecturas del historial: la primera lectura tras un arranque sirve de referencia, y una sesión realizada mientras Gladys estaba detenido no se anuncia.

Ejemplo: «cuando el gasto del mes alcance 50 €, enviarme un mensaje con `{{triggerEvent.data.month_cost}}`».

### Acción de escena

**Actualizar el historial de Chargemap** lee el historial de inmediato y publica los valores del dispositivo. Campo **Totales de**: mes en curso (por defecto) o año en curso. Salidas para las acciones siguientes: sesiones, energía (kWh) y gasto (€) del periodo, y luego inicio, estación, energía y coste de la última sesión. La acción nunca inicia una escena por sí misma: una nueva sesión que encuentre, igual que una conexión perdida o restablecida, la anuncia la siguiente lectura automática, en menos de un minuto. Lo mismo vale para el botón **Actualizar** del widget y el botón de prueba.

### Widget del panel

El widget **Tarjeta Chargemap** muestra el gasto, la energía y el número de sesiones del mes (o del año, según el ajuste **Totales de**), el estado de la conexión, la última sesión (fecha, estación, energía, coste, duración), un botón **Actualizar** y un enlace a sus recargas en chargemap.com.

## Límites

- Chargemap no ofrece una API pública para conductores: la integración lee el historial de su área de usuario como lo hace el sitio web. Un cambio por parte de Chargemap puede romperla hasta una actualización.
- Los importes se muestran en euros.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra un issue en el [repositorio GitHub](https://github.com/prohand/gladys-chargemap/issues).

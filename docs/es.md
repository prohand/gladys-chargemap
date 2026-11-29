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

## Límites

- Chargemap no ofrece una API pública para conductores: la integración lee el historial de su área de usuario como lo hace el sitio web. Un cambio por parte de Chargemap puede romperla hasta una actualización.
- Los importes se muestran en euros.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra un issue en el [repositorio GitHub](https://github.com/prohand/gladys-chargemap/issues).

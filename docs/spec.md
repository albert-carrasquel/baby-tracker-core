# Especificacion del Producto: Baby Tracker Core (MVP)

## 1. Objetivo y Contexto
Aplicacion movil personal para el seguimiento diario del bebe, compartida entre dos cuidadores en dispositivos Android (objetivo de rendimiento fluido en equipos de gama de entrada como Samsung Galaxy A07).
Debe funcionar sin anuncios, con soporte online y offline ante poca senal, interfaz simple para uso con una mano y modo noche activable/desactivable con iluminacion suave.

## 2. Stack y Arquitectura Base
- Tipo de aplicacion: PWA instalable en Android, optimizada para bajo consumo y carga rapida.
- Frontend: Vite + React + TypeScript, estilos con variables CSS (tema claro y modo noche activable/desactivable) de bajo peso visual.
- Pruebas unitarias de logica: Vitest (duraciones, contadores, borrado y resolucion de conflictos LWW).
- Backend y base de datos: Supabase (autenticacion para ambos cuidadores, base de datos relacional y sincronizacion).
- Prerrequisitos por etapa:
  - Slices 1-6 (nucleo local offline-first): solo requieren Node.js/npm local.
  - Slice 7 (integracion Supabase): requiere proyecto en Supabase, `babyId` preconfigurado y variables de entorno `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` y `VITE_DEFAULT_BABY_ID` (nunca hardcodeadas en codigo ni migraciones).
- Estrategia Offline-First, fechas y vinculacion:
  - Toda accion del usuario se guarda primero en almacenamiento local (IndexedDB o equivalente) para respuesta inmediata sin red.
  - Timestamps: guardar todos los timestamps en ISO UTC para LWW y trazabilidad.
  - Antes de conectar Supabase se usan `babyId` y `createdBy` locales por defecto; al vincular con Supabase (app personal de 2 cuidadores), se vinculan ambos usuarios al `babyId` preconfigurado (`VITE_DEFAULT_BABY_ID` / DB) y se reasignan tanto `babyId` como `createdBy` de los registros locales al `babyId` y `user.id` reales antes de sincronizar.
  - Cola de sincronizacion pendiente que envia cambios a Supabase cuando hay conexion. `syncStatus` es exclusivo del almacenamiento local del cliente y no forma parte del esquema remoto de Supabase.
  - Resolucion de conflictos: last-write-wins (LWW) basado en `updatedAt` (ISO timestamp UTC) sobre el mismo registro (`id`), priorizando eventos independientes con `UUID` generado en cliente. Al borrar un evento se setea `deletedAt` y `updatedAt` con el timestamp actual; LWW compara `updatedAt` y los eventos con `deletedAt` no nulo se excluyen de vistas y contadores activos.

### 2.1. Seguridad, Privacidad y Dependencias
- **Proteccion de secretos y datos sensibles en el repositorio**:
  - Prohibido subir al repositorio archivos `.env*` reales, claves privadas, tokens, credenciales, emails reales de los cuidadores, datos reales del bebe o el `babyId` real de produccion en codigo fuente o scripts SQL versionados. Solo se versiona `.env.example` con placeholders vacios.
  - Prohibido exponer o incluir claves privilegiadas de Supabase (`SUPABASE_SERVICE_ROLE_KEY`, JWT con `role: "service_role"`, claves secretas `sb_secret_*` o tokens `sbp_*`) ni URIs directas de PostgreSQL en el frontend o en el repositorio. El cliente opera unicamente con clave publica/anon (`VITE_SUPABASE_ANON_KEY`, compatible con `Publishable key` `sb_publishable_*` y `anon` JWT) bajo RLS y `VITE_SUPABASE_URL` sobre HTTPS.
- **Seguridad en el cliente, validacion de entradas e higiene de sesion**:
  - **CSP con origen acotado**: el build de produccion inyecta `Content-Security-Policy` sin `'unsafe-inline'` ni `'unsafe-eval'`, restringiendo `connect-src` exclusivamente a `'self'` y al origen exacto configurado en `VITE_SUPABASE_URL` (sin comodines amplios `*.supabase.co`). En el hosting de produccion se recomienda acompanar con cabeceras HTTP `X-Content-Type-Options: nosniff` y `X-Frame-Options: DENY` / `frame-ancestors 'none'`.
  - **Validacion estricta de `BabyEvent` y `payload`**: validar en dominio (antes de guardar en IndexedDB y al leer datos locales/remotos) tipos permitidos, timestamps ISO UTC validos, rangos numericos finitos razonables (ej. `amountMl`, `tempC`, `weightKg`, `heightCm`) y longitud maxima de textos libres (`note`, `medName`, `dose`) para prevenir corrupcion de estado, inyeccion/contaminacion de prototipos y abuso de almacenamiento JSONB.
  - **Cierre de sesion seguro**: al cerrar sesion explicitamente en un dispositivo, advertir si existen eventos `pending` sin sincronizar y limpiar el almacenamiento local sensible (IndexedDB / sesion) al confirmar.
- **Seguridad de Base de Datos y Autenticacion (Supabase)**:
  - **RLS obligatorio**: `ENABLE ROW LEVEL SECURITY` activo en todas las tablas (`babies`, `baby_caregivers`, `baby_events`), sin politicas abiertas (`USING (true)`) ni acceso `anon` sin sesion autenticada.
  - **Tabla `baby_caregivers` de solo lectura desde cliente**: los clientes autenticados solo pueden ejecutar `SELECT` sobre sus propias filas (`user_id = auth.uid()`); prohibido `INSERT`, `UPDATE` o `DELETE` desde roles cliente para impedir auto-vinculacion no autorizada a un `baby_id`.
  - **Minimo privilegio e inmutabilidad en `baby_events`**: `SELECT`, `INSERT` y `UPDATE` (con `USING` y `WITH CHECK`) permitidos unicamente cuando `auth.uid()` pertenece a `baby_caregivers` para ese `baby_id`; `INSERT` exige `created_by = auth.uid()`; `UPDATE` impide alterar campos de identidad inmutables (`id`, `baby_id`, `created_by`, `created_at`) y aplica guarda LWW en servidor (`if new.updated_at < old.updated_at then return old`) con `search_path = ''`; `DELETE` fisico denegado; `CHECK` en DB sobre tamano maximo de `payload` (`<= 4096` bytes) y tolerancia maxima de reloj futuro en `updated_at` (ej. `<= now() + interval '5 minutes'`) para evitar bloqueo permanente de LWW por relojes adulterados.
  - **Registro cerrado**: deshabilitar el alta publica de usuarios (`Disable Sign Ups`) en Supabase Auth una vez creadas las 2 cuentas de los cuidadores.
- **Seguridad y procedencia de librerias (Supply Chain)**:
  - Usar exclusivamente paquetes oficiales y mantenidos de cada ecosistema (React, Vite, TypeScript, Vitest y `@supabase/supabase-js` oficial) priorizando APIs nativas de la plataforma web (`IndexedDB`, `crypto.randomUUID()`, Service Worker, CSS variables).
  - Prohibido instalar librerias no oficiales, forks de terceros sin respaldo o paquetes con vulnerabilidades conocidas que afecten al proyecto. Toda incorporacion o actualizacion de dependencias debe fijarse con version exacta (`.npmrc` `save-exact=true`) y verificarse con `npm audit --audit-level=low` sin vulnerabilidades activas.

## 3. Modulos del MVP

### 3.1. Alimentacion
- Lactancia materna:
  - Cronometros independientes para pecho izquierdo y derecho (iniciar, pausar, reanudar, finalizar).
  - `startedAt` y `endedAt` marcan inicio y cierre del evento, y en el `payload` de `feeding_breast` se registran intervalos `{ start, end: string | null }` por lado (`left` / `right`) para calcular la duracion real con pausas incluso tras cerrar la app.
  - Indicador visible de cual fue el ultimo lado utilizado, determinado segun el intervalo mas reciente de la sesion.
- Mamadera / formula:
  - Registro rapido de cantidad (ml), tipo (leche materna, formula u otro) y hora del evento.
- Extraccion:
  - Registro de sesion de extraccion (duracion y/o cantidad en ml y lado si aplica).

### 3.2. Sueno
- Registro de siestas y sueno nocturno (`payload` de `sleep` incluye `kind: 'nap' | 'night'`).
- Soporte para cronometro activo (inicio/fin) y carga o edicion manual de horario de inicio y fin.
- Calculo visible del tiempo transcurrido desde el ultimo despertar (ventana de vigilia actual) y duracion del ultimo sueno.

### 3.3. Panales
- Registro rapido (idealmente 1 a 2 toques) para: pis, caca o ambos.
- Hora del evento ajustable (por defecto ahora) y nota breve opcional.

### 3.4. Salud, Crecimiento y Notas
- Temperatura: registro de valor (ej. °C) y hora.
- Peso y talla: registro de mediciones con fecha para seguimiento historico.
- Medicacion: registro de dosis y medicamento administrado (`payload` de `health_med` incluye `medName` y `dose`) y hora.
- Notas rapidas: texto corto asociado a un momento o dia para comentar con el pediatra.

### 3.5. Estado Actual, Historial y Modo Noche
- Pantalla principal con resumen de estado actual ("hace cuanto" fue la ultima toma, ultimo panal y tiempo despierto) y linea de tiempo diaria editable/eliminable.
- La linea de tiempo diaria se agrupa por fecha calendario en hora local del dispositivo (usando la hora local de inicio del evento, `startedAt`, como criterio base).
- Interruptor visible para activar y desactivar el Modo Noche en cualquier momento.
- Modo Noche: fondo muy oscuro, alto contraste suave sin blancos brillantes ni destellos, pensado para entornos con poca luz.

### 3.6. Menu "Mas" e Historico / Reportes
- Boton `Mas` en la cabecera que abre un menu extensible para alojar funciones secundarias sin recargar el panel principal ni los 4 botones de registro rapido de la barra inferior.
- Modulo de **Historico y Reportes** accesible desde `Mas`, operando 100% offline sobre los eventos locales activos (`deletedAt === null`) agrupados por fecha calendario local (`startedAt`):
  - **Seleccion de periodo**: atajos rapidos (`Hoy`, `Ayer`, `7 dias`) y selector de fecha especifica (`YYYY-MM-DD`).
  - **Filtro por categoria**: `Todos`, `Tomas`, `Sueno`, `Panales` y `Salud`.
  - **Vista diaria**: totales del dia (tomas con cantidad, tiempo de pecho y ml; sueno total con siestas y nocturno; panales totales y por tipo; salud/notas), secuencia compacta de horas exactas del dia y listado cronologico detallado con el **intervalo respecto al evento anterior de la misma categoria** (ej. `+3 h 15 min`) para observar patrones, permitiendo abrir cualquier evento para editarlo o borrarlo.
  - **Vista semanal (ultimos 7 dias)**: totales y promedios diarios del periodo junto con un desglose dia por dia que permite entrar al detalle de cualquier fecha.

### 3.7. Listas Compartidas (Compras y Pendientes)
- Accesible desde el menu `Mas` sin recargar el panel principal.
- Una sola vista con dos pestanas: **`Compras`** (`shopping`) y **`Pendientes`** (`todo`).
- Permite crear items (titulo obligatorio y detalle/cantidad breve opcional), marcar o desmarcar como completado, editar, borrar logicamente (`deletedAt`) y limpiar todos los items completados de la pestana activa.
- Opera 100% offline-first en IndexedDB (store dedicado, separado de `baby_events`) y se sincroniza entre los dos cuidadores en Supabase mediante LWW por `updatedAt` (incluyendo `deletedAt`) bajo las mismas reglas de RLS estricto por membresia en `baby_caregivers`.

### 3.8. Stock / Inventario de Consumibles (Slice 11)
- Accesible desde `Mas`, separado de `baby_events`.
- Permite llevar consumibles clave (pañales por talle, formula, toallitas, vitamina D, etc.) con cantidad actual, unidad corta opcional (ej. `paq.`, `latas`, `u.`), umbral de stock bajo opcional y botones tactiles `−` / `+`.
- Incluye boton rapido **`+ A compras`** en 1 toque para enviar un consumible directamente a la pestana `Compras` de Listas (Sec. 3.7).
- Opera 100% offline-first en IndexedDB (`inventory_items`) con sincronizacion LWW en Supabase (`baby_inventory_items`) bajo RLS estricto.

### 3.9. Perfil del Bebe y Reporte para Pediatra (Texto + PDF) (Slice 12)
- Configuracion de fecha de nacimiento del bebe para calcular y mostrar su edad exacta (dias / semanas / meses) en `Mas` y en reportes.
- Desde `Historico y Reportes`, accion para **copiar resumen en texto** (listo para WhatsApp/consulta) y **exportar reporte en PDF** mediante vista imprimible nativa (`window.print()` + `@media print`, 0 dependencias externas) con totales, promedios, ultimas mediciones de crecimiento y notas recientes.

### 3.10. Controles, Vacunas y Aviso Visual Suave (Slice 13)
- Checklist simple de controles pediatricos y vacunas con estado, fecha de aplicacion y nota breve, accesible desde `Mas` (offline-first + sync LWW).
- Umbral opcional configurable para resaltar discretamente la tarjeta de *Ultima toma* en Estado Actual cuando supera el tiempo elegido (sin notificaciones invasivas ni prediccion algoritmica).

## 4. Fuera de Alcance del MVP (v2+)
- Prediccion algoritmica de sueno o alertas automaticas complejas.
- Graficos clinicos avanzados o comparativas complejas de percentiles.
- Integraciones externas (bots, wearables, sincronizacion con sistemas de terceros).

## 5. Criterios de Aceptacion Clave
1. Cronometros de lactancia y sueno calculan la duracion real por diferencia de marcas de tiempo (`startedAt` / `endedAt` en sueno y evento general, e intervalos `{ start, end }` por lado `left` / `right` en el `payload` de `feeding_breast`), sobreviviendo al cierre de la app o bloqueo de pantalla incluso con pausas.
2. Registrar una toma, panal, sueno o dato de salud sin internet guarda el registro localmente al instante y lo sincroniza con Supabase al recuperar conexion.
3. Editar o borrar un evento actualiza el historial y recalcula los indicadores de estado ("hace cuanto") sin dejar datos huerfanos; el borrado setea `deletedAt` y `updatedAt` con el timestamp actual y excluye el evento de vistas y contadores activos.
4. Dos cuidadores autenticados ven y actualizan los mismos registros compartidos del bebe.
5. Activar o desactivar el Modo Noche cambia la paleta de inmediato y persiste la preferencia del usuario.

## 6. Modelo de Datos Minimo (Referencia)
- `BabyEvent`:
  - `id`: string (UUID generado en cliente)
  - `babyId`: string
  - `type`: `'feeding_breast' | 'feeding_bottle' | 'pumping' | 'sleep' | 'diaper' | 'health_temp' | 'health_growth' | 'health_med' | 'note'`
  - `startedAt`: string (ISO timestamp UTC)
  - `endedAt`: string | null (ISO timestamp UTC cuando aplica)
  - `payload`: objeto JSON especifico del tipo de evento (ej. `side`, `left`, `right` con intervalos `{ start, end: string | null }[]`, `amountMl`, `kind: 'nap' | 'night'` en `sleep`, `diaperKind`, `tempC`, `weightKg`, `heightCm`, `medName` y `dose` en `health_med`, `text`)
  - `createdBy`: string (userId)
  - `createdAt`: string (ISO timestamp UTC)
  - `updatedAt`: string (ISO timestamp UTC)
  - `deletedAt`: string | null (ISO timestamp UTC)
  - `syncStatus`: `'synced' | 'pending' | 'error'` (exclusivo del almacenamiento local del cliente; no forma parte del esquema remoto de Supabase)
- `BabyInventoryItem` (separado de `BabyEvent`, para Sec. 3.8):
  - `id`: string (UUID generado en cliente)
  - `babyId`: string
  - `name`: string (max. 120 caracteres)
  - `quantity`: number (entero >= 0, <= 9999)
  - `unit`: string | null (ej. `'paq.'`, `'latas'`, max. 24 caracteres)
  - `lowThreshold`: number | null (entero >= 0, <= 9999)
  - `createdBy`: string (userId)
  - `createdAt`: string (ISO timestamp UTC)
  - `updatedAt`: string (ISO timestamp UTC)
  - `deletedAt`: string | null (ISO timestamp UTC)
  - `syncStatus`: `'synced' | 'pending' | 'error'` (solo local)
- `BabyListItem` (separado de `BabyEvent`, para Sec. 3.7):
  - `id`: string (UUID generado en cliente)
  - `babyId`: string
  - `listKind`: `'shopping' | 'todo'`
  - `title`: string (texto corto validado, max. 160 caracteres)
  - `note`: string | null (detalle/cantidad opcional, max. 240 caracteres)
  - `completed`: boolean
  - `createdBy`: string (userId)
  - `createdAt`: string (ISO timestamp UTC)
  - `updatedAt`: string (ISO timestamp UTC)
  - `deletedAt`: string | null (ISO timestamp UTC)
  - `syncStatus`: `'synced' | 'pending' | 'error'` (exclusivo del almacenamiento local del cliente; no forma parte del esquema remoto de Supabase)
- `BabyInventoryItem` (separado de `BabyEvent`, para Sec. 3.8):
  - `id`: string (UUID generado en cliente)
  - `babyId`: string
  - `name`: string (max. 120 caracteres)
  - `quantity`: number (entero >= 0, <= 9999)
  - `unit`: string | null (ej. `'paq.'`, `'latas'`, max. 24 caracteres)
  - `lowThreshold`: number | null (entero >= 0, <= 9999)
  - `createdBy`: string (userId)
  - `createdAt`: string (ISO timestamp UTC)
  - `updatedAt`: string (ISO timestamp UTC)
  - `deletedAt`: string | null (ISO timestamp UTC)
  - `syncStatus`: `'synced' | 'pending' | 'error'` (solo local)

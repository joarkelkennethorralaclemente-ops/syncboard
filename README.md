# SyncBoard — Lienzo colaborativo en tiempo real

**Integrantes:** Joarkel Kenneth Orrala Clemente · **Curso/Unidad 3 – Reto integrador**

Lienzo compartido donde varios usuarios dibujan, crean notas, las mueven y las borran; todos ven los cambios al instante, con presencia, cursores, historial y recuperación al reconectar.

## Instalación y ejecución
```bash
npm install
npm start          # http://localhost:3000
npm test           # pruebas del núcleo funcional
```
## Prueba remota con túnel
```bash
cloudflared tunnel --url http://localhost:3000
```
Abre la URL `https://....trycloudflare.com` desde otro dispositivo (el cliente usa `wss://` automáticamente). Prueba: dibujar desde ambos, desconectar un cliente (modo avión) y reconectar para ver el estado recuperado. Enlace para dispositivos móviles (https://packing-possible-knows-wagner.trycloudflare.com).

## Arquitectura (Functional Core, Imperative Shell)
```
Navegador (canvas) ⇄ HTTPS/WSS (túnel) ⇄ Node.js + ws ⇄ RxJS ⇄ Núcleo funcional (src/core.js)
```
- **Núcleo funcional** (`src/core.js`): `parseMessage`, `applyOp`, `step`. Puras, inmutables, sin red/reloj; errores explícitos (`{error}`). El navegador reutiliza el mismo `applyOp`.
- **Periferia** (`src/server.js`, `public/index.html`): WebSocket, rutas HTTP, reloj (`Date.now`), canvas y reconexión.
- **Pipeline RxJS**: `Subject` → `filter` (separa cursores de operaciones) → `groupBy + throttleTime(50ms, leading/trailing)` solo para presencia (las operaciones nunca se pierden) → `scan` (estado inmutable del mundo) → `share` con 2 consumidores: sincronización (broadcast) y métricas (`bufferTime`).
- **Asincronía**: event loop de Node con múltiples clientes; el cliente espera el `ack` con límite de 3 s (`Promise.race`); reconexión con retroceso exponencial. Síncrono = transformaciones del dominio; asíncrono = red, timers y confirmaciones.

## Estado compartido y conflictos
El servidor es la fuente autoritativa: ordena las operaciones, les asigna versión (`seq`) y las difunde. **Política: gana la última operación aceptada.** Cada elemento tiene versión `v`; si una operación llega con `baseV` menor (alguien lo modificó antes), se aplica igualmente y se marca `⚠ conflicto` en el historial. Si el elemento ya fue eliminado, se rechaza con mensaje claro.

## Recuperación
Al (re)conectar el cliente envía `join` y recibe `snapshot` con el lienzo vigente, usuarios e historial reciente.

## Pruebas
`npm test` cubre: agregar/mover/eliminar, errores, inmutabilidad, conflictos, aislamiento de salas, presencia y validación de mensajes.

## Uso de IA
Se usó Claude como apoyo para generar la conectividad desde un dispositivo móvil como para un navegador web. 

### Evidencias
| Prueba | Resultado esperado | Resultado obtenido | Captura |
|---|---|---|---|
| Sincronización entre 4 dispositivos | Trazo visible al instante | ✅ | <img width="918" height="303" alt="Sincronización entre 4 dispositivos" src="https://github.com/user-attachments/assets/217b16a6-f871-4b3a-925b-ae191fa450eb" /> |
| Conflicto (mover igual nota) | Gana la última, aviso ⚠ | ✅ | <img width="517" height="469" alt="Conflicto al mover la misma nota" src="https://github.com/user-attachments/assets/8a0aedc1-4557-43b1-82ce-71a91d82916b" /> |

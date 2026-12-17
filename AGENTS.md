# AGENTS.md

Librería npm (`pagomedios-ec`) en TypeScript que envuelve la API de PagoMedios v2 (`api.abitmedia.cloud` en producción, `api.sandbox.abitmedia.cloud` en pruebas). Código, comentarios, mensajes de error, tests y README están en español: mantenlo así.

## Estructura real
- Todo vive en `src/pagomedios-ec.ts` (entrada y API pública) y `src/pagomedios-ec-error.ts` (`PagoMediosErrorEc`, con códigos estáticos en `.type`).
- `tsconfig.json` compila solo `files: ["src/pagomedios-ec.ts"]`. Un archivo nuevo en `src/` solo se compila si la entrada lo importa.
- `dist/` está en `.gitignore`, pero es lo único que se publica (`files`, `main`, `types`). Nunca lo edites a mano: se genera con `tsc`.
- No hay dependencias en runtime. HTTP usa el módulo nativo `https`: `instanceRequest` llama a la API y `getAccessToken` al SSO. No agregues dependencias sin que lo pidan.
- La exportación por defecto es anónima; el README la llama `generetePayment` (con ese typo). No cambies las firmas públicas: `generetePayment(data, auth)`, `getStatusLinkPayment(id, auth)`, `getPayment(auth, query?)`, `reversePayment(id, auth)`, `getSettings(auth)`, `getAccessToken(auth)`.

## Autenticación
- Ya no existe un token estático. `auth` es `AuthOptions`: `{ credentials: { user, password, secret }, environment?: 'production' | 'test' }` (por defecto `'production'`).
- `getAccessToken` pide el token al SSO (Keycloak, `grant_type=password`, `client_id` fijo `integraciones-api-cloud`, body `application/x-www-form-urlencoded`) con timeout de 30 s. `instanceRequest` lo llama antes de cada petición, salvo que reciba `accessToken`.
- No quites el header `User-Agent` (`USER_AGENT`) de `getAccessToken`: el SSO de producción está detrás de CloudFront (AWS WAF) y sin él responde 403 en HTML. Sandbox no tiene esa regla, así que el problema solo aparece en producción. `instanceRequest` también lo envía, de forma preventiva (hoy la API no lo exige).
- `reversePayment` obtiene un solo token y lo reutiliza en `findPayment` (interna) y en el reverso.
- `environment` define el host de la API y del SSO, según el mapa `ENVIRONMENTS` (validado en `getEnvironment`, que usan `getAccessToken` e `instanceRequest`): `production` → API `api.abitmedia.cloud` y SSO `auth.abitmedia.cloud`; `test` → API `api.sandbox.abitmedia.cloud` y SSO `sandbox-sso.abitmedia.cloud`.
- Errores del SSO: credenciales faltantes, ambiente inexistente o 4xx con JSON → `TYPE_CREDENTIALS` (reemplazó a `TYPE_TOKEN`, mismo valor `2`); red, timeout, 5xx o respuesta no JSON → `TYPE_CONNECTION`. Nunca incluyas `password` ni `secret` en mensajes de error.

## Comandos
- `npm install` también ejecuta `prepare`, que compila (`tsc`).
- `npm run build`: compila a `dist/`. `npx tsc --noEmit` sirve como typecheck, pero no incluye `test/`.
- `npm test`: Jest + ts-jest (los tests se typecheckean al correr). Para un test puntual: `npx jest -t "<nombre del test>"`.
- CI (`.github/workflows/testing.yml`, Node 22.x, ramas `master`/`release`): `npm install && npm run build && npm test`. Las credenciales vienen de los secrets `PAGOMEDIOS_USER`, `PAGOMEDIOS_PASSWORD` y `PAGOMEDIOS_SECRET`.
- No hay linter ni formatter. Sigue el estilo existente: 2 espacios, sin punto y coma, comillas simples y espacio antes de los paréntesis en las declaraciones (`function foo (x)`).

## Tests
- `test/pagomedios-ec.test.ts` tiene `test.skip` en el bloque de `reversar pago existosamente`, así que `npm test` omite ese test. No lo quites salvo que te lo pidan.
- Los tests llaman a la API real solo en el ambiente `test` (nunca producción), con las credenciales de `PAGOMEDIOS_USER`, `PAGOMEDIOS_PASSWORD` y `PAGOMEDIOS_SECRET`. `test/pagomedios-ec.test.ts` usa IDs `cha_...` fijos de una cuenta de pruebas, que pueden ya no existir.
- `test/auth.test.ts` prueba `getAccessToken`. Los casos inválidos usan un usuario inexistente para no bloquear la cuenta de pruebas por fuerza bruta.
- Los tests de error usan `try/catch`, es necesario siempre usar `expect.assertions`. Así un test verde garantiza que el error ocurra.

## Particularidades del dominio
- El `documentType` público (`'01'` cédula, `'02'` RUC, `'03'` exterior, `'06'` pasaporte) se traduce en `getDocumentType` a los códigos de la API (`'05'`, `'04'`, `'08'`, `'06'`). El JSDoc de `Data` describe los códigos de la API, no los públicos.
- `formatBody` calcula `amount` y `tax_value` (redondeo a 2 decimales con `+ Number.EPSILON`). Solo se aceptan los IVA `0.05 | 0.08 | 0.13 | 0.15`. Si cambias impuestos, actualiza el tipo `Data`, la validación en la exportación por defecto, el README y el test.
- Comportamientos raros que ya existen. Pregunta antes de "corregirlos", porque cambian lo que reciben los consumidores:
  - `TYPE_BODY` e `ID_REQUEST` comparten el valor `5`.
  - El header `Content-Type` es `text/html`, aunque el body se manda como JSON.

## Versiones
- Los releases son commits `X.Y.Z` con tag `vX.Y.Z`, generados con `npm version <patch|minor|major>`. `prepublishOnly` compila antes de publicar. No ejecutes `npm version` ni `npm publish` si no te lo piden explícitamente.

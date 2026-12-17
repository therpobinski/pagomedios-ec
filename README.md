# pagomedios-ec

[![npm version](https://badge.fury.io/js/pagomedios-ec.svg)](https://badge.fury.io/js/pagomedios-ec)
![Testing](https://github.com/therpobinski/pagomedios-ec/workflows/Testing/badge.svg)

Es una libreria para facilitar la integración con 
[Pago Medios Ecuador](https://docs.abitmedia.cloud/pagomedios-referencia-api-v2), la 
cual permitira un ágil cobro por medio de pagos electrónicos, como tarjetas 
de crédito.

# Versión actualizada con Nodejs
Versión: 22.20.0 (jod)

## Funciones

Estas son las funciones que se encuentran integradas en la actual versión.
  - Creación de solicitud de pago.
  - Comprobación del estado de pago
  - Reversar un pago
  - Obtener pagos (uno o varios)
  - Obtener las configuraciones de la empresa

## Autenticación y entornos
  Cada comercio recibe de PagoMedios sus credenciales: `user` (email), `password` y `secret` (`client_secret`). Las credenciales de pruebas y de producción son distintas.

  Todas las funciones reciben un objeto `auth` con esas credenciales. Con él, la librería solicita un token de acceso nuevo antes de cada petición, así que ya no es necesario manejar el token manualmente.

```ts
type AuthOptions = {
  credentials: {
    user: string     // Email del usuario del comercio
    password: string // Contraseña del usuario del comercio
    secret: string   // client_secret entregado por PagoMedios
  }
  environment?: 'production' | 'test' // Por defecto 'production'
}
```

  El `environment` define tanto el servidor donde se genera el token como la API de pagos:

| Ambiente | Token | API de pagos |
|---|---|---|
| `'production'` (por defecto) | `https://auth.abitmedia.cloud` | `https://api.abitmedia.cloud` |
| `'test'` | `https://sandbox-sso.abitmedia.cloud` | `https://api.sandbox.abitmedia.cloud` |

```js
const auth = {
  credentials: {
    user: 'comercio@ejemplo.com',
    password: '${Contraseña-del-comercio}',
    secret: '${Secret-proporcionado-por-PagoMediosEc}',
  },
  environment: 'test', // Omitir para producción
}
```

## Instalación

```sh
$ npm install pagomedios-ec
```

## Obtener token de acceso
No es necesario llamarla antes de las demás funciones, porque cada una solicita su propio token. Es útil para validar las credenciales de un comercio al configurarlo.

```js
import { getAccessToken } from 'pagomedios-ec'
const token = await getAccessToken(auth)
```

## Errores
Los errores se lanzan como `PagoMediosErrorEc`, con el código en la propiedad `type`:
  - `TYPE_CREDENTIALS` (`2`): credenciales faltantes o incorrectas, ambiente inexistente, o la API rechazó el token (401).
  - `TYPE_CONNECTION` (`3`): error de red, servidor de autenticación no disponible (5xx), respuesta no JSON del servidor de autenticación (por ejemplo, un bloqueo del firewall) o tiempo de espera superado (30 segundos) al obtener el token.
  - `TYPE_BODY` (`5`): datos incorrectos en la petición.
  - `TAX_INCORRECT` (`6`): impuesto no permitido.
  - `PATH_INCORRECT` (`7`): la respuesta de la API no es JSON.
  - `NOT_FOUND` (`404`): el registro no existe.

## License

MIT

## Crear solicitud de pago
Este es un ejemplo simple para la creación de una solicitud de pago, para esto será necesario construir el `BODY` detallado a continuación en formato `JSON` (Parámetros POST).
El segundo parámetro es el objeto `auth` con las credenciales del comercio (ver [Autenticación y entornos](#autenticación-y-entornos)).
* El `amount` que se enviaba en versiones anteriores, ahora se calculará de manera automática, este se calcula de la siguiente manera:
`amount = amountWithoutTax + (tax_value + amountWithTax)` y con 2 decimales que son solicitados por el SRI.
* El `tax_value` hace referencia a el valor correspondiente con: `amountWithTax * tax`

```js
import generetePayment from 'pagomedios-ec'

type body = { 
  integration: boolean
  companyType: 'Persona Natural' | 'Empresa'
  document: string
  documentType: '01' | '02' | '03' | '06'
  fullName: string
  address: string
  mobile: string
  email: string
  description: string
  amountWithTax: number
  amountWithoutTax: number
  tax: 0.05 | 0.08 | 0.13 | 0.15
  notifyUrl?: string
  generateInvoice?: 0 | 1
  customValue?: string
  settings?: string[]
}

Donde:
`companyType`:
  * 'Persona Natural': Persona natural
  * 'Empresa': Empresa
`documentType`:
  * '01': Cédula ecuatoriana
  * '02': RUC
  * '03': Identificación del exterior
  * '06': Pasaporte
`generateInvoice`:
  * 0: No generar factura electrónica
  * 1: Generar factura electrónica (Debe tener configurado su cuenta en FacturaSoft)
`settings`: Solo acepta un array de `string` los cuales son los IDs de las tarjetas configuradas en tu cuenta de Pago Medios.

const data = await generetePayment(body, auth)
```

***Ejemplo de respuesta***
```json
{
  "success": true,
  "status": 201,
  "data": {
    "token": "cha_XAxITohqD4AQITLMx4X70492",
    "url": "https://payurl.link/9KG0492000"
  }
}
```

 ## Obtener el estado actual de la soliciud de pago
 
 Se envia como parámetros:
  * `id`: Es el `tokenID` que se obtiene en la `generatePayment`
  * `auth`: Credenciales del comercio y ambiente.

```js
import { getStatusLinkPayment } from 'pagomedios-ec'
const data = await getStatusLinkPayment(id, auth)
```

***Ejemplo de respuesta***
```json
{
  "success": true,
  "status": 200,
  "data": {
    "id": "cha_XAxITohqD4AQITLMx4X70492",
    "status": "Autorizada",
    "authorizationCode": "478206",
    "cardNumber": "655732******1213",
    "cardHolder": "TOC SYSTEMS"
  }
}
```

## Obtener una o varias solicitudes de pagos
Se envia como parámetros:
  * `auth`: Credenciales del comercio y ambiente.
  * `query`: Es un objeto, el cual será el filtro para obtener los pago que se necesiten. Este puede enviar un `id` con el `tokenID` del pago. No es obligación enviar este parámetro. Puede ser `undefined`

```js
import { getPayment } from 'pagomedios-ec'
const query = { id: 'cha_XAxITohqD4AQITLMx4X70492' }
const data = await getPayment(auth, query)
```

***Ejemplo de respuesta***
### Obtener uno.
En caso de obtener uno solo, se envia en la `query` el `id` y se obtendrá un solo pago:

```json
{
  "success": true,
  "status": 200,
  "statusSchema": [
    { "id": 0, "description": "Pendiente de pago" },
    { "id": 1, "description": "Autorizada" },
    { "id": 2, "description": "Rechazada" },
    { "id": 3, "description": "Reversada" },
  ],
  "data": {
    "id": "cha_LfVziR4YH4AuK0IV3To41753",
    "status": 1,
    "reference": "PM-ryni1674061753",
    "description": "Pago de prueba TOC",
    ....
  }
}
```

### Obtener varios
En caso de obtener vario, no es necesario enviar la `query.id`, puede enviar otro parámetro dentro de la `query`: `{ status: 2 }` o simplemente no enviar la `query`.

```json
{
  "success": true,
  "status": 200,
  "statusSchema": [
    { "id": 0, "description": "Pendiente de pago" },
    { "id": 1, "description": "Autorizada" },
    { "id": 2, "description": "Rechazada" },
    { "id": 3, "description": "Reversada" },
  ],
  "data": [
    {
      "id": "cha_LfVziR4YH4AuK0IV3To125485",
      "status": 0,
      "reference": "PM-ryni1674061753",
      "description": "Pago de prueba TOC",
      ....
    },
    {
      "id": "cha_LfVziR4YH4AuK0IV3Tq12354",
      "status": 1,
      "reference": "PM-ryni1674014587",
      "description": "Pago de prueba TOC",
      ....
    }, ....
  ]
}
```

## Reversar un pago

Se envia como parámetro:
  * `id`: Es el `TokenID` que se generá en la creación de la solicitud de pago.
  * `auth`: Credenciales del comercio y ambiente.

```js
import { reversePayment } from 'pagomedios-ec'
const data = await reversePayment(id, auth)
```

***Ejemplo de respuesta***
```json
{
  "success": true,
  "status": 200,
  "data": {
    "id": "cha_XAxITohqD4AQITLMx4X70492",
    "msg": "Reverso realizado"
  }
}
```

## Obtener configuraciones
Esta petición permite obtener las configuraciones realizadas en nuestra cuenta de pago medios.

```js
import { getSettings } from 'pagomedios-ec'
const data = await getSettings(auth)
```

***Ejemplo de respuesta***
```json
{
  "success": true,
  "status": 200,
  "data": [
    {
      "id": "car_Wr179mz4TWGMCVFZhl325610",
      "name": "American Express",
      "type": "Diferido con intereses",
      "terms": [
      	3,
      	6,
      	9,
      	12
      ]
    },
    {
      "id": "car_dCeedN85lKRNsnPHQmsi9762",
      "name": "American Express",
      "type": "Corriente",
      "terms": []
    },
    ....
  ]
}
```

**Crear pago**

- `generetePayment(body, auth)`

**Consultar estado**

- `getStatusLinkPayment(tokenPayment, auth)`

**Obtener estado**

- `getPayment(auth, query)`

**Revertir pago**

- `reversePayment(tokenPayment, auth)`

**Obtener configuraciones**

- `getSettings(auth)`

**Obtener token de acceso**

- `getAccessToken(auth)`


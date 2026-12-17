
import { request } from 'https'
import PagoMediosErrorEc from './pagomedios-ec-error'

const CLIENT_ID = 'integraciones-api-cloud'
const TOKEN_TIMEOUT = 30000
// El SSO de producción está detrás de CloudFront (AWS WAF), que bloquea con
// un 403 en HTML las peticiones sin `User-Agent`.
const USER_AGENT = 'pagomedios-ec'

/**
 * Hosts de cada ambiente: `api` para las peticiones de pagos y `sso` para la
 * obtención del token de acceso.
*/
const ENVIRONMENTS = {
  production: {
    api: 'api.abitmedia.cloud',
    sso: {
      host: 'auth.abitmedia.cloud',
      path: '/realms/abitmedia-suite/protocol/openid-connect/token',
    },
  },
  test: {
    api: 'api.sandbox.abitmedia.cloud',
    sso: {
      host: 'sandbox-sso.abitmedia.cloud',
      path: '/realms/abitmedia-suite-test/protocol/openid-connect/token',
    },
  },
}

/**
 * Credenciales entregadas por PagoMedios a cada comercio.
 * @param user Email del usuario del comercio
 * @param password Contraseña del usuario del comercio
 * @param secret `client_secret` entregado por PagoMedios
*/
export interface Credentials {
  user: string
  password: string
  secret: string
}

/**
 * Datos de autenticación que reciben las funciones de la librería. Con ellos
 * se solicita un token de acceso nuevo antes de cada petición.
 * @param credentials Credenciales del comercio
 * @param environment Ambiente de la API de pagos y del token: `'production'`
 * (por defecto) o `'test'`
*/
export interface AuthOptions {
  credentials: Credentials
  environment?: 'production' | 'test'
}

/**
 * Campos especificados en:
 * * El `documentType` determina el tipo de documento:
 *    '04': RUC
 *    '05': Cédula de identidad
 *    '06': Pasaporte
 *    '08': Identificación del exterior
 * El `amount` debera ser la suma de `amountWithTax` + `amountWithoutTax` + `tax`
 * `amountWithTax` debera ser el subtotal sin IVA
 * `amountWithoutTax` debera ser la sumatoria de productos que no tengan IVA
 * `tax` debera ser el IVA (##%)
*/
export interface Data {
  integration?: boolean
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
  has_cash?: 0 | 1
  has_cards?: 0 | 1
}

/**
 * Campos necesarios para la petición, son las `opcions` que solicita
 * la libreria nativa de nodejs `https`.
 * Para esto será necesario enviar parametros como:
 * @param path Continuación del host de la API del ambiente (`auth.environment`)
 * @param body El cuerpo de la petición. (No obligatorio)
 * @param auth Credenciales y ambiente con los que se solicita el token de
 * acceso antes de la petición
 * @param accessToken Token de acceso ya obtenido, para reutilizarlo entre las
 * peticiones de una misma operación. Si se envía, no se solicita uno nuevo.
 * (No obligatorio)
 * @param method Método de la petición (post, get)
 * @param query Parametros de la petición. (No obligatorio)
*/
export interface OptionsRequest {
  body?: any
  path: string
  auth: AuthOptions
  accessToken?: string
  method: 'GET' | 'POST'
  query?: { [key: string]: any }
}

export interface ResponseEc<T = Record<string, any> | Record<string, any>[]> {
  success: boolean
  status: number
  message?: string
  data?: T
}

function getDocumentType (code: string): string {
  switch (code) {
    case '01':
      return '05'
    case '02':
      return '04'
    case '03':
      return '08'
    default:
      return '06'
  }
}

export function formatBody (data: Data): Record<string, any> {
  return {
    integration: data.integration ?? true,
    third: {
      document: data.document,
      document_type: getDocumentType(data.documentType),
      name: data.fullName,
      email: data.email,
      phones: data.mobile,
      address: data.address,
      type: data.companyType === 'Empresa' ? 'Company' : 'Individual',
    },
    generate_invoice: data.generateInvoice || 0,
    description: data.description,
    amount: parseFloat(
      (
        (((data.tax * data.amountWithTax) + data.amountWithTax) +
          data.amountWithoutTax) + Number.EPSILON
      ).toFixed(2)
    ),
    amount_with_tax: data.amountWithTax,
    amount_without_tax: data.amountWithoutTax,
    tax_value: parseFloat(
      (
        (data.tax * data.amountWithTax) + Number.EPSILON
      ).toFixed(2)),
    settings: data.settings || [],
    notify_url: data.notifyUrl || null,
    custom_value: data.customValue || null,
    has_cash: data.has_cash || 0,
    has_cards: data.has_cards ?? 1,
  }
}

function getCodeError (code: number) {
  switch (code) {
    case 401:
      return PagoMediosErrorEc.TYPE_CREDENTIALS
    case 404:
      return PagoMediosErrorEc.NOT_FOUND
    default:
      return PagoMediosErrorEc.TYPE_BODY
  }
}

type StatusPayment = 0 | 1 | 2 | 3
const StatusPayment = [
  { id: 0, description: 'Pendiente de pago' },
  { id: 1, description: 'Autorizada' },
  { id: 2, description: 'Rechazada' },
  { id: 3, description: 'Reversada' },
]

function isValidCredential (value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/**
 * Devuelve los hosts del ambiente indicado en `auth.environment`, por defecto
 * `'production'`. Lanza un error si el ambiente no existe.
*/
function getEnvironment (auth?: AuthOptions) {
  const environment = auth?.environment || 'production'
  if (!Object.prototype.hasOwnProperty.call(ENVIRONMENTS, environment)) {
    throw new PagoMediosErrorEc(
      `El ambiente '${environment}' no existe, use 'production' o 'test'`,
      PagoMediosErrorEc.TYPE_CREDENTIALS,
    )
  }
  return ENVIRONMENTS[environment]
}

/**
 * Solicita un token de acceso al SSO de PagoMedios con las credenciales del
 * comercio. Por defecto apunta al ambiente de producción.
 * @param auth Credenciales del comercio y ambiente (`'production'` o `'test'`)
 * @returns El `access_token` que se envía como `Bearer` a la API
*/
export async function getAccessToken (auth: AuthOptions): Promise<string> {
  const { user, password, secret } = auth?.credentials || {}
  if (
    !isValidCredential(user) ||
    !isValidCredential(password) ||
    !isValidCredential(secret)
  ) {
    throw new PagoMediosErrorEc(
      'Las credenciales user, password y secret son obligatorias',
      PagoMediosErrorEc.TYPE_CREDENTIALS,
    )
  }
  const { sso } = getEnvironment(auth)
  const body = new URLSearchParams({
    grant_type: 'password',
    client_id: CLIENT_ID,
    client_secret: secret,
    username: user,
    password,
  }).toString()
  const options = {
    host: sso.host,
    path: sso.path,
    method: 'POST',
    timeout: TOKEN_TIMEOUT,
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(body),
      'User-Agent': USER_AGENT,
    },
  }
  return new Promise((resolve, reject) => {
    const req = request(options, function (res) {
      res.setEncoding('utf8')
      let responseBody = ''
      res.on('data', (value) => { responseBody += value })
      res.on('end', () => {
        let responseJson: Record<string, any> = {}
        let isJson = true
        try {
          responseJson = JSON.parse(responseBody) || {}
        } catch (err) {
          // La respuesta no es JSON, por ejemplo un bloqueo HTML de CloudFront
          isJson = false
        }
        if (
          res.statusCode === 200 &&
          isValidCredential(responseJson.access_token)
        ) {
          return resolve(responseJson.access_token)
        }
        const statusCode = res.statusCode || 0
        const detail = isJson
          ? responseJson.error_description ||
            responseJson.error ||
            'respuesta sin detalle del servidor de autenticación'
          : 'el servidor de autenticación no respondió JSON ' +
            '(posible bloqueo del firewall o CDN)'
        // Solo un error JSON 4xx de Keycloak indica credenciales incorrectas;
        // un 5xx o una respuesta no JSON es un problema del servidor o la red
        reject(new PagoMediosErrorEc(
          `Error en la obtención del token de acceso (${statusCode}): ${detail}`,
          !isJson || statusCode >= 500
            ? PagoMediosErrorEc.TYPE_CONNECTION
            : PagoMediosErrorEc.TYPE_CREDENTIALS,
        ))
      })
    })
    req.on('timeout', () => {
      req.destroy(new Error(
        `se superó el tiempo de espera de ${TOKEN_TIMEOUT / 1000} segundos`,
      ))
    })
    req.on('error', (err) => {
      reject(new PagoMediosErrorEc(
        `Error de conexión al obtener el token de acceso: ${err.message}`,
        PagoMediosErrorEc.TYPE_CONNECTION,
      ))
    })
    req.write(body)
    req.end()
  })
}

/**
 * Instancia de petición genérica con `https`, con el fin de usarla para todo
 * tipo de petición `application/json`. Antes de cada petición solicita un
 * token de acceso con `args.auth`, salvo que se envíe `args.accessToken`.
 * El host de la API depende de `args.auth.environment`.
*/
async function instanceRequest<T = Record<string, any> | Record<string, any>[]> (
  args: OptionsRequest
): Promise<ResponseEc<T>> {
  const token = args.accessToken || await getAccessToken(args.auth)
  const { api } = getEnvironment(args.auth)
  const options = {
    host: api,
    path: args.path,
    method: args.method,
    encoding: 'utf-8',
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "text/html; charset=utf-8",
      'User-Agent': USER_AGENT,
    },
  }
  if (args.query) {
    options.path += `?${new URLSearchParams(args.query).toString()}`
  }
  return new Promise((resolve, reject) => {
    const req = request(options, function (res) {
      res.setEncoding('utf8')
      let responseBody = ''
      res.on('data', (value) => { responseBody += value })
      res.on('end', () => {
        let responseJson: ResponseEc<T>
        try {
          responseJson = JSON.parse(responseBody) as ResponseEc<T>
        } catch (err: any) {
          return reject(new PagoMediosErrorEc(
            err.message || 'Es posible que el path ingresado no sea incorrecto',
            PagoMediosErrorEc.PATH_INCORRECT,
          ))
        }
        if (responseJson.status === 401 && responseJson.success === false) {
          return reject(new PagoMediosErrorEc(
            responseJson.message || 'Error en petición de instancia lib-pagomedios-ec',
            PagoMediosErrorEc.TYPE_CREDENTIALS,
          ))
        }
        resolve(responseJson)
      })
    })
    req.on('error', (err) => {
      reject(new PagoMediosErrorEc(
        `Error desconocido ${err.message}`,
        PagoMediosErrorEc.TYPE_CONNECTION,
      ))
    })
    if (args.body) {
      req.write(JSON.stringify(args.body as any))
    }
    req.end()
  })
}

/**
 * Crea una solicitud de pago.
 * Sera necesario enviar datos correctos y calculos precisos, caso contrario
 * no se ejecutara con normalidad la petición y saltará un error.
 * @param data Datos del cliente y montos de la solicitud de pago
 * @param auth Credenciales del comercio y ambiente para obtener el token
*/
export default async function (data: Data, auth: AuthOptions) {
  if (![0.05, 0.08, 0.13, 0.15].includes(data.tax)) {
    throw new PagoMediosErrorEc(
      'Este impuesto no esta permitido',
      PagoMediosErrorEc.TAX_INCORRECT,
    )
  }
  const res = await instanceRequest<Record<string, any>>({
    body: formatBody(data),
    auth,
    method: 'POST',
    path: '/pagomedios/v2/payment-requests',
  })
  if (res.success === false && res.status >= 400) {
    throw new PagoMediosErrorEc(
      res.data
        ? JSON.stringify(res.data)
        : 'Error en la creación de solicitud de pago.',
      getCodeError(res.status),
    )
  }
  return res
}

/**
 * Obtiene el estado de la transacción
 * @param id TokenID de la transacción que es devuelta en la petición `defauld`
 * @param auth Credenciales del comercio y ambiente para obtener el token
*/
export async function getStatusLinkPayment (id: string, auth: AuthOptions) {
  const res = await instanceRequest<Record<string, any>[]>({
    auth,
    method: 'GET',
    query: { id },
    path: '/pagomedios/v2/payment-requests',
  })
  if (res.success === false && res.status >= 400) {
    throw new PagoMediosErrorEc(
      res.message || 'Error en obtención de estado de pago.',
      getCodeError(res.status),
    )
  } else if (res.data?.length === 0) {
    throw new PagoMediosErrorEc(
      'El ID enviado no existe',
      PagoMediosErrorEc.ID_REQUEST,
    )
  }
  return {
    success: res.success,
    status: res.status,
    data: {
      id: (res.data as Record<string, any>[])[0].id,
      status: StatusPayment.find(st =>
          st.id === (res.data as Record<string, any>[])[0].status,
        )?.description,
      authorizationCode: (res.data as Record<string, any>[])[0].auth_code,
      cardNumber: (res.data as Record<string, any>[])[0].display_number,
      cardHolder: (res.data as Record<string, any>[])[0].cardholder,
      transactionDate: (res.data as Record<string, any>[])[0].payment_date,
    }
  }
}

/**
 * Reversa el pago realizado con el `token` del pago asigando
 * Se solicita un solo token de acceso para la búsqueda del pago y el reverso.
 * @param id `TokenID` de la transacción que fue pagada
 * @param auth Credenciales del comercio y ambiente para obtener el token
*/
export async function reversePayment (id: string, auth: AuthOptions) {
  const accessToken = await getAccessToken(auth)
  const { data } = await findPayment({ auth, accessToken, query: { id } })
  const reference = (data as Record<string, any>)?.reference
  const res = await instanceRequest<Record<string, any>>({
    auth,
    accessToken,
    method: 'POST',
    body: { reference },
    path: '/pagomedios/v2/cards/reverse',
  })
  if (res.success === false && res.status >= 400) {
    throw new PagoMediosErrorEc(
      res.message || 'Error en revisión de un pago revertido',
      getCodeError(res.status),
    )
  }
  return res
}

/**
 * Búsqueda de solicitudes de pago usada por `getPayment` y `reversePayment`.
 * Permite reutilizar un `accessToken` ya obtenido.
 */
async function findPayment (
  args: Pick<OptionsRequest, 'auth' | 'accessToken' | 'query'>
) {
  const { query } = args
  const res = await instanceRequest<Record<string, any>[]>({
    ...args,
    method: 'GET',
    path: '/pagomedios/v2/payment-requests',
  })
  if (res.success === false && res.status >= 400) {
    throw new PagoMediosErrorEc(
      res.message || 'Error en obtención del pago',
      getCodeError(res.status),
    )
  } else if (res.data?.length === 0 && query?.id) {
    throw new PagoMediosErrorEc(
      'El ID enviado no existe',
      PagoMediosErrorEc.NOT_FOUND,
    )
  } else if (res.data?.length === 1 && query?.id) {
    return {
      success: res.success,
      status: res.status,
      statusSchema: StatusPayment,
      data: (res.data as Record<string, any>[])[0],
    }
  }
  return { statusSchema: StatusPayment, ...res }
}

/**
 * Busca uno o varios solicitudes de pago, en este metodo se puede filtrar
 * por la query.
 * @param auth Credenciales del comercio y ambiente para obtener el token
 * @param query Es un objeto el cual se envia un filtro, en caso de enviar el
 * `id` en la query, se devolvera un solo registro como objeto, caso contrario
 * se enviará un array de objetos.
 */
export async function getPayment (auth: AuthOptions, query?: Record<string, any>) {
  return findPayment({ auth, query })
}

/**
 * Obtiene las configuración de la empresa en pagomedios, principalmente la
 * información de configuraciones de tarjetas y sus plazos configurados.
 * @param auth Credenciales del comercio y ambiente para obtener el token
 */
export async function getSettings (auth: AuthOptions) {
  const res = await instanceRequest<Record<string, any>[]>({
    auth,
    method: 'GET',
    path: '/pagomedios/v2/settings',
  })
  if (res.success === false && res.status >= 400) {
    throw new PagoMediosErrorEc(
      res.message || 'Error en obtención de las configuraciones',
      getCodeError(res.status),
    )
  }
  return res
}

import { expect, describe, test } from '@jest/globals'
import PagoMediosErrorEc from '../src/pagomedios-ec-error'
import { getAccessToken, AuthOptions, Credentials } from '../src/pagomedios-ec'

/**
 * Estas pruebas solo apuntan al ambiente de pruebas (`test`), nunca al de
 * producción, y toman las credenciales de las variables de entorno.
 *
 * Los casos inválidos usan un usuario inexistente para no sumar intentos
 * fallidos a la cuenta de pruebas (el SSO puede bloquearla por fuerza bruta).
 */
const credentials: Credentials = {
  user: process.env.PAGOMEDIOS_USER || '',
  password: process.env.PAGOMEDIOS_PASSWORD || '',
  secret: process.env.PAGOMEDIOS_SECRET || '',
}
const USUARIO_INEXISTENTE = 'usuario-inexistente@pagomedios-ec.test'

function errorCredentials (e: any) {
  expect(e).toBeInstanceOf(PagoMediosErrorEc)
  expect(e.type).toBe(PagoMediosErrorEc.TYPE_CREDENTIALS)
  expect(typeof e.message).toEqual('string')
}

describe('Obtención del token de acceso en el ambiente de pruebas', () => {
  test('obtiene un token con credenciales válidas', async () => {
    const token = await getAccessToken({ credentials, environment: 'test' })
    expect(typeof token).toBe('string')
    expect(token.length).toBeGreaterThan(0)
  })

  test('credenciales vacías', async () => {
    expect.assertions(3)
    try {
      await getAccessToken({
        credentials: { user: '', password: '', secret: '' },
        environment: 'test',
      })
    } catch (e) { errorCredentials(e) }
  })

  test('ambiente inexistente', async () => {
    expect.assertions(3)
    try {
      await getAccessToken({
        credentials,
        environment: 'staging',
      } as unknown as AuthOptions)
    } catch (e) { errorCredentials(e) }
  })

  test('usuario inexistente con contraseña de caracteres especiales', async () => {
    expect.assertions(3)
    try {
      await getAccessToken({
        credentials: {
          ...credentials,
          user: USUARIO_INEXISTENTE,
          password: 'cl@ve&con=caracteres+especiales %',
        },
        environment: 'test',
      })
    } catch (e) { errorCredentials(e) }
  })

  test('secret incorrecto', async () => {
    expect.assertions(3)
    try {
      await getAccessToken({
        credentials: {
          user: USUARIO_INEXISTENTE,
          password: 'clave-incorrecta',
          secret: 'secret-incorrecto',
        },
        environment: 'test',
      })
    } catch (e) { errorCredentials(e) }
  })
})

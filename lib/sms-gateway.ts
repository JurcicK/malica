// Posiljanje SMS prek aplikacije "SMS Gateway for Android" (sms-gate.app)
// na telefonu s SIM kartico podjetja. Privzeto prek njihovega oblacnega streznika.

const defaultGatewayUrl = 'https://api.sms-gate.app/3rdparty/v1/message'

export function isSmsGatewayConfigured() {
  return Boolean(process.env.SMS_GATEWAY_USERNAME && process.env.SMS_GATEWAY_PASSWORD)
}

export async function sendSms(phoneNumber: string, text: string) {
  const username = process.env.SMS_GATEWAY_USERNAME
  const password = process.env.SMS_GATEWAY_PASSWORD

  if (!username || !password) {
    throw new Error('SMS gateway ni nastavljen (SMS_GATEWAY_USERNAME, SMS_GATEWAY_PASSWORD).')
  }

  const response = await fetch(process.env.SMS_GATEWAY_URL || defaultGatewayUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`,
    },
    body: JSON.stringify({
      textMessage: { text },
      phoneNumbers: [phoneNumber],
    }),
  })

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`SMS gateway je vrnil ${response.status}: ${detail.slice(0, 200)}`)
  }
}

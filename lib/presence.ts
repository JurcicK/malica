// Prisotnost iz Codeksa (registracija delovnega casa).
//
// Vrne mnozico usernamov, ki so danes prisotni, ali null, ce povezava s Codeksom
// se ni nastavljena. Ko dobimo dostop do Codeks API-ja, se poveze tukaj.

export function isPresenceConfigured() {
  return false
}

export async function getPresentUsernames(serviceDate: string): Promise<Set<string> | null> {
  void serviceDate
  return null
}

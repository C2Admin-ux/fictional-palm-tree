// What /api/acquisitions/extract returns: the facts read from a broker
// email, flyer or OM, for the person to check before anything is saved.

export type ExtractedDeal = {
  name: string | null; address: string | null; city: string | null; state: string | null; zip: string | null
  units: number | null; year_built: number | null; asking_price: number | null; offers_due_date: string | null
  broker_name: string | null; broker_email: string | null; broker_phone: string | null; broker_firm: string | null
  avg_rent: number | null; market_rent: number | null; occupancy_pct: number | null
  other_income_annual: number | null; opex_annual: number | null; taxes_annual: number | null; noi_annual: number | null
  highlights: string | null; confidence: 'high' | 'medium' | 'low' | null
}

/** The server takes about 4.5 MB per request, and base64 adds a third. */
export const MAX_PDF_BYTES = 3_200_000

/** Read a File as base64 (no data: prefix), for the extract route. */
export async function fileToBase64(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer())
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < buf.length; i += chunk) bin += String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + chunk)))
  return btoa(bin)
}

export async function extractDeal(input: { text?: string; file?: File | null }): Promise<{ facts?: ExtractedDeal; error?: string }> {
  const body: Record<string, string> = {}
  if (input.text?.trim()) body.text = input.text
  if (input.file) {
    if (input.file.size > MAX_PDF_BYTES) return { error: 'That PDF is over 3 MB. Paste the summary text instead, or upload just the summary pages.' }
    body.pdf_base64 = await fileToBase64(input.file)
  }
  const res = await fetch('/api/acquisitions/extract', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) return { error: typeof json.error === 'string' ? json.error : 'Could not read that document' }
  return { facts: json.facts as ExtractedDeal }
}

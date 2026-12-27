export type CsvCell = string | number | null | undefined

function escapeCell(value: CsvCell): string {
  if (value === null || value === undefined) return ''
  let text = String(value)
  // Spreadsheet apps treat a leading =, +, - or @ as a formula; a quote keeps the cell as text.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(rows: CsvCell[][]): string {
  return `${rows.map((row) => row.map(escapeCell).join(',')).join('\r\n')}\r\n`
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function downloadText(filename: string, text: string, mime: string): void {
  downloadBlob(filename, new Blob([text], { type: mime }))
}

/** A BOM keeps the rupee-free decimal columns readable when opened in Excel. */
export function downloadCsv(filename: string, rows: CsvCell[][]): void {
  downloadText(filename, `\uFEFF${toCsv(rows)}`, 'text/csv;charset=utf-8')
}

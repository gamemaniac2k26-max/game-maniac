import * as XLSX from 'xlsx'

export type Row = Record<string, string | number | null | undefined>

/** Download one or more tables as an .xlsx file (one sheet each). */
export function downloadExcel(filename: string, sheets: { name: string; rows: Row[] }[]) {
  const wb = XLSX.utils.book_new()
  for (const sheet of sheets) {
    const ws = XLSX.utils.json_to_sheet(sheet.rows.length ? sheet.rows : [{ Note: 'No data' }])
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31) || 'Sheet1')
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`)
}

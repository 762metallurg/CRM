import pdfMake from 'pdfmake/build/pdfmake'
// Roboto, which has the Ukrainian letters; the standard PDF fonts do not.
import fonts from 'pdfmake/build/vfs_fonts'
import { columnWidths, type Table, textRows } from './table.ts'

pdfMake.addVirtualFileSystem(fonts)

/** A printable list: landscape A4, the header repeated on every page, pages numbered. */
export function toPdf(table: Table, subtitle: string) {
  const widths = columnWidths(table)
  const total = widths.reduce((sum, width) => sum + width, 0)
  const [headers = [], ...rows] = textRows(table)
  return pdfMake
    .createPdf({
      info: { title: table.title },
      pageSize: 'A4',
      pageOrientation: 'landscape',
      pageMargins: [28, 32, 28, 36],
      defaultStyle: { fontSize: 8 },
      footer: (page, pages) => ({ text: `${page} / ${pages}`, alignment: 'center', margin: [0, 12, 0, 0] }),
      content: [
        { text: table.title, fontSize: 16, bold: true },
        { text: subtitle, color: '#64748b', margin: [0, 2, 0, 10] },
        {
          layout: 'lightHorizontalLines',
          table: {
            headerRows: 1,
            dontBreakRows: true,
            widths: widths.map((width) => `${(width / total) * 100}%`),
            body: [headers.map((text) => ({ text, bold: true })), ...rows],
          },
        },
      ],
    })
    .getBlob()
}

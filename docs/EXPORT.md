# Export rework

Status: step 1 is built, with PDF and JSON added to it. Steps 2 and 3 are not.

## 1. What was wrong

Seen when a CSV contacts export was opened in Excel before the rework:

| Symptom | Cause | Can CSV fix it? |
| --- | --- | --- |
| Phone shows as `1.23E+10` | Phones are exported as typed. `toCsv` protects only values starting with `= + - @` (and tab or return), so a digits-only phone is read as a number | Yes |
| Dates show as `########` | The column is too narrow | No, CSV has no column widths |
| Headers and emails are cut off | Same | No |

The first one loses data: saving that file from Excel can write the rounded number back.

## 2. Formats

| Format | For | Notes | Built |
| --- | --- | --- | --- |
| **Excel (.xlsx)**, default | Opening and reading | Fitted columns, bold frozen header, real date cells, phones as text | Yes |
| **CSV** | Other systems, re-import into Nytka | Separator: automatic by language, `,`, `;` or tab | Yes |
| **PDF** | Printing and sending | Landscape A4, header repeated on each page | Yes |
| **JSON** | Programs and scripts | English keys, lists kept as lists, times in UTC | Yes |
| **vCard (.vcf)** | Phone and mail address books | Contacts only. One card per person with every phone and email | No |
| **Google Sheets** | Sharing and working together | A new spreadsheet in the user's own Drive | No |

ODS is left out until someone needs it.

## 3. The export dialog

The Export button opens a dialog with the number of contacts matching the filters, the format, and the CSV
separator. The last format and separator are remembered in this browser.

Still to add in step 2: exporting only the selected rows (also from the bulk bar) and choosing columns.

## 4. How it is built

Files are made in the browser from the `contacts.export` query.

```
features/export/  contacts.ts (columns)  table.ts  xlsx.ts  pdf.ts  file.ts  ExportDialog.tsx
lib/              csv-write.ts  download.ts   (import uses these too, for its reports)
```

- XLSX, CSV and PDF are written from one table description. Companies and deals can reuse it.
- The XLSX and PDF writers load only when chosen, so the first screen does not grow. The PDF one is large
  (about 780 KB gzipped, most of it the library and the Roboto font with Ukrainian letters).
- XLSX uses [`write-excel-file`](https://www.npmjs.com/package/write-excel-file), PDF uses
  [`pdfmake`](https://www.npmjs.com/package/pdfmake). ExcelJS was last published in 2024, and the `xlsx` package
  on npm is stuck at 0.18.5.
- Excel dates carry no time zone, so Europe/Kyiv wall-clock time is written.
- CSV protects digit-only values with a leading tab, which import trims away. It cannot set column widths, so
  Excel may show dates as `####` until the column is widened.
- PDF is laid out on the main thread: 10,000 contacts took about 3.5 s in Node. Move it to a worker if that
  is felt.

## 5. Google Sheets

The browser asks Google for a short-lived token with the `drive.file` scope, then uploads the XLSX to Drive
with the target type `application/vnd.google-apps.spreadsheet`, which converts it.

- `drive.file` reaches only files the app creates or the user opens with it. Google lists it as
  [non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).
- Nothing is stored: no refresh token, no server change, no new table.
- Ask for the token directly on the click, before fetching rows, or the popup is blocked.
- Finish with an "Open in Google Sheets" link; opening a tab after the upload would also be blocked.
- Without `VITE_GOOGLE_CLIENT_ID` the option is hidden. It is also hidden in demo workspaces.

One-time setup by the owner: a Google Cloud project with the Drive API enabled, an OAuth consent screen, and a
web client ID allowing `http://localhost:5173` and `https://nytka.onrender.com`.

Not chosen: server-side OAuth with stored tokens. It is only needed for scheduled or live-updating sheets, and
Phase 4 builds it anyway.

## 6. Delivery

| Step | Contents | Done when |
| --- | --- | --- |
| 1 (built) | Phone fix, dialog, XLSX, CSV, PDF, JSON | The export opens in Excel with no `E+` or `####` |
| 2 | vCard, selected rows, column choice, companies | A `.vcf` imports on a phone with Ukrainian names intact |
| 3 | Google Sheets | One click creates a sheet, checked on the deployed site |

Google is mocked in tests and checked by hand.

Importing `.xlsx` files is not part of this.

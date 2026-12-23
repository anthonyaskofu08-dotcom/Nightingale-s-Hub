export type PrintableReport = {
  title: string;
  subtitle?: string;
  institutionName?: string;
  institutionAddress?: string;
  generatedAt?: string;
  headers: string[];
  rows: (string | number)[][];
  footer?: string;
};

const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character] ?? character));

/**
 * Opens a print-ready report. The browser print dialog can save the report as PDF
 * without sending student or financial records to a third-party conversion service.
 */
export function downloadReportPdf(report: PrintableReport) {
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    throw new Error('Allow pop-ups for Nightingale’s Hub to generate this PDF report.');
  }
  const generatedAt = report.generatedAt ?? new Date().toLocaleString();
  const tableRows = report.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('');
  printWindow.document.open();
  printWindow.document.write(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(report.title)}</title>
<style>
  @page { size: A4 portrait; margin: 16mm; }
  * { box-sizing: border-box; }
  body { color:#172033; font: 12px/1.5 Arial, sans-serif; margin:0; }
  header { border-bottom:3px solid #087e8b; margin-bottom:22px; padding-bottom:14px; }
  .brand { color:#087e8b; font-size:11px; font-weight:700; letter-spacing:1.5px; text-transform:uppercase; }
  h1 { font-size:22px; margin:7px 0 4px; }
  .subtitle,.meta { color:#526071; margin:3px 0; }
  .meta { font-size:10px; }
  table { border-collapse:collapse; margin-top:16px; width:100%; }
  th,td { border:1px solid #d7dee7; padding:8px 7px; text-align:left; vertical-align:top; overflow-wrap:anywhere; }
  th { background:#edf4f6; color:#173b49; font-size:10px; }
  tbody tr:nth-child(even) { background:#f8fafb; }
  footer { border-top:1px solid #d7dee7; color:#64748b; font-size:10px; margin-top:24px; padding-top:10px; }
  @media print { thead { display:table-header-group; } tr { break-inside:avoid; } }
</style></head><body>
<header><div class="brand">${escapeHtml(report.institutionName || 'Nightingale’s Hub')}</div>
${report.institutionAddress ? `<p class="meta">${escapeHtml(report.institutionAddress)}</p>` : ''}
<h1>${escapeHtml(report.title)}</h1>
${report.subtitle ? `<p class="subtitle">${escapeHtml(report.subtitle)}</p>` : ''}
<p class="meta">Generated: ${escapeHtml(generatedAt)}</p></header>
<table><thead><tr>${report.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${tableRows}</tbody></table>
<footer>${escapeHtml(report.footer || 'This report was generated from records available in Nightingale’s Hub. Verify official results and financial records with the issuing institution.')}</footer>
<script>window.addEventListener('load',()=>window.setTimeout(()=>window.print(),250));</script>
</body></html>`);
  printWindow.document.close();
}

export function downloadReportCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const csv = [headers, ...rows].map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

import type { DbEmitente } from './starModulesApi';
import { formatDateBR } from './whatsapp';

export interface ReportPdfColumn {
  key: string;
  label: string;
  weight?: number;
  align?: 'left' | 'right' | 'center';
}

export interface ReportPdfKpi {
  label: string;
  value: string;
}

export interface TabularReportExportConfig {
  filenameBase: string;
  title: string;
  subtitle: string;
  emitente?: DbEmitente | null;
  orientation?: 'portrait' | 'landscape';
  kpis?: ReportPdfKpi[];
  columns: ReportPdfColumn[];
  rows: Array<Record<string, string | number>>;
  csvColumns?: ReportPdfColumn[];
  csvRows?: Array<Record<string, string | number>>;
}

function safeSlug(raw: string): string {
  return (
    raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^0-9A-Za-z_-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'relatorio'
  );
}

/**
 * Formula-injection safe CSV cell escaping (defends Excel/Calc against = + - @ \t \r)
 */
function escapeCsvCellSafe(value: string | number | null | undefined): string {
  let str = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(str)) {
    // Allow plain negative numbers like -123,45 while neutralizing formula strings
    if (!/^-\d+([.,]\d+)?$/.test(str)) {
      str = `'${str}`;
    }
  }
  if (str.includes(';') || str.includes('"') || str.includes(',')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportTabularReportCsv(config: TabularReportExportConfig): void {
  const cols = config.csvColumns ?? config.columns;
  const rows = config.csvRows ?? config.rows;

  const header = cols.map((c) => c.label);
  const body = rows.map((row) => cols.map((c) => escapeCsvCellSafe(row[c.key] ?? '')));
  const allRows = [header.map(escapeCsvCellSafe), ...body];

  const content = '\uFEFF' + allRows.map((r) => r.join(';')).join('\r\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeSlug(config.filenameBase)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function exportTabularReportPdf(config: TabularReportExportConfig): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const orientation = config.orientation ?? (config.columns.length >= 6 ? 'landscape' : 'portrait');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation });
  const pageW = orientation === 'landscape' ? 297 : 210;
  const pageH = orientation === 'landscape' ? 210 : 297;
  const margin = 12;
  const contentW = pageW - margin * 2;
  let y = 12;

  const emitente = config.emitente;
  const studioName = emitente?.nome_fantasia || emitente?.nome || 'STAR STUDIO CAR';
  const emitenteMetaParts = [
    emitente?.cnpj ? `CNPJ: ${emitente.cnpj}` : '',
    emitente?.whatsapp || emitente?.telefone ? `Tel: ${emitente.whatsapp || emitente.telefone}` : '',
    [emitente?.cidade, emitente?.uf].filter(Boolean).join('/'),
  ].filter(Boolean);

  // Dark header banner + bronze accent
  doc.setFillColor(17, 20, 24);
  doc.rect(margin, y, contentW, 18, 'F');
  doc.setFillColor(154, 91, 19);
  doc.rect(margin, y + 18, contentW, 1.1, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(config.title.toUpperCase(), margin + 4, y + 7.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(218, 222, 230);
  doc.text(config.subtitle.slice(0, 120), margin + 4, y + 13.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text(studioName.slice(0, 40), pageW - margin - 4, y + 7.2, { align: 'right' });
  if (emitenteMetaParts.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(198, 204, 213);
    doc.text(emitenteMetaParts.join(' · ').slice(0, 68), pageW - margin - 4, y + 13.2, {
      align: 'right',
    });
  }

  y += 23;

  // Optional KPI strip
  if (config.kpis && config.kpis.length > 0) {
    const kpis = config.kpis.slice(0, 5);
    const gap = 2.5;
    const cardW = (contentW - gap * (kpis.length - 1)) / kpis.length;
    kpis.forEach((k, idx) => {
      const x = margin + idx * (cardW + gap);
      doc.setDrawColor(215, 220, 228);
      doc.setFillColor(247, 248, 250);
      doc.roundedRect(x, y, cardW, 13, 1.2, 1.2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(100, 110, 124);
      doc.text(k.label.toUpperCase().slice(0, 26), x + 3, y + 4.8);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(17, 20, 24);
      doc.text(k.value.slice(0, 24), x + 3, y + 10.2);
    });
    y += 17;
  }

  // Compute column widths from weights
  const totalWeight = config.columns.reduce((sum, c) => sum + (c.weight ?? 1), 0) || 1;
  const colWidths = config.columns.map((c) => ((c.weight ?? 1) / totalWeight) * contentW);

  const drawTableHeader = () => {
    doc.setFillColor(17, 20, 24);
    doc.rect(margin, y, contentW, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(255, 255, 255);
    let x = margin;
    config.columns.forEach((col, i) => {
      const w = colWidths[i];
      const pad = 2;
      if (col.align === 'right') {
        doc.text(col.label, x + w - pad, y + 5, { align: 'right' });
      } else if (col.align === 'center') {
        doc.text(col.label, x + w / 2, y + 5, { align: 'center' });
      } else {
        doc.text(col.label, x + pad, y + 5);
      }
      x += w;
    });
    y += 7.5;
  };

  drawTableHeader();

  if (config.rows.length === 0) {
    doc.setDrawColor(227, 230, 236);
    doc.rect(margin, y, contentW, 11, 'D');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 110, 124);
    doc.text('Nenhum registro encontrado para os filtros informados.', pageW / 2, y + 7, {
      align: 'center',
    });
    y += 12;
  } else {
    for (let rIdx = 0; rIdx < config.rows.length; rIdx += 1) {
      const row = config.rows[rIdx];
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);

      // Wrap cell values to fit column width and determine row height
      const wrappedCells = config.columns.map((col, i) => {
        const rawText = String(row[col.key] ?? '');
        const maxWidth = Math.max(8, colWidths[i] - 4);
        const lines = doc.splitTextToSize(rawText, maxWidth) as string[];
        return lines.slice(0, 3);
      });
      const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
      const rowH = Math.max(6.4, maxLines * 3.6 + 2.8);

      if (y + rowH > pageH - 14) {
        doc.addPage();
        y = 14;
        drawTableHeader();
      }

      if (rIdx % 2 === 1) {
        doc.setFillColor(247, 248, 250);
        doc.rect(margin, y, contentW, rowH, 'F');
      }
      doc.setDrawColor(229, 232, 238);
      doc.line(margin, y + rowH, margin + contentW, y + rowH);

      let x = margin;
      config.columns.forEach((col, i) => {
        const w = colWidths[i];
        const lines = wrappedCells[i];
        const pad = 2;
        doc.setFont('helvetica', col.align === 'right' ? 'bold' : 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(25, 30, 38);

        if (col.align === 'right') {
          doc.text(lines[0] ?? '', x + w - pad, y + 4.4, { align: 'right' });
        } else if (col.align === 'center') {
          doc.text(lines[0] ?? '', x + w / 2, y + 4.4, { align: 'center' });
        } else {
          doc.text(lines, x + pad, y + 4.4);
        }
        x += w;
      });

      y += rowH;
    }
  }

  // Footer with page numbers across all pages
  const totalPages = doc.getNumberOfPages();
  const todayStr = formatDateBR(new Date().toISOString().slice(0, 10));
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(115, 124, 138);
    doc.text(
      `${studioName} · Gerado em ${todayStr} · ${config.rows.length} registro(s)`,
      margin,
      pageH - 7
    );
    doc.text(`Página ${p} de ${totalPages}`, pageW - margin, pageH - 7, { align: 'right' });
  }

  doc.save(`${safeSlug(config.filenameBase)}.pdf`);
}

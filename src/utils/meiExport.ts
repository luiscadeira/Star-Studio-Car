import { formatBRL, formatDateBR } from './whatsapp';

export interface MeiExportItem {
  idLancamentos: number;
  dataReferencia: string;
  descricao: string;
  clienteNome: string;
  formaPgto: string;
  categoriaLabel: string;
  comNf: boolean;
  valorLiquido: number;
}

export interface MeiFormValues {
  cnpj: string;
  empreendedor: string;
  nomeFantasia?: string;
  periodo: string;
  startDate: string;
  endDate: string;
  localEdata: string;
  mercadoriasSemNf: number;
  mercadoriasComNf: number;
  mercadoriasTotal: number;
  industriaSemNf: number;
  industriaComNf: number;
  industriaTotal: number;
  servicosSemNf: number;
  servicosComNf: number;
  servicosTotal: number;
  totalMes: number;
  items?: MeiExportItem[];
}

function safeSlug(raw: string): string {
  return raw.replace(/[^0-9A-Za-z_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

export async function exportMeiPdf(
  values: MeiFormValues,
  options?: { includeItems?: boolean }
) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = 210;
  const pageH = 297;
  const margin = 14;
  const contentW = pageW - margin * 2;
  const valColW = 42;
  const descColW = contentW - valColW;
  let y = 14;

  // Title banner (official CGSN Resolução 140/2018 header)
  doc.setFillColor(17, 20, 24);
  doc.rect(margin, y, contentW, 16, 'F');
  doc.setFillColor(154, 91, 19);
  doc.rect(margin, y + 16, contentW, 1.2, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('RELATÓRIO MENSAL DAS RECEITAS BRUTAS', pageW / 2, y + 7.2, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(218, 222, 230);
  doc.text(
    'Microempreendedor Individual (MEI) · Anexo Único da Resolução CGSN nº 140/2018',
    pageW / 2,
    y + 12.6,
    { align: 'center' }
  );

  y += 22;

  // Identification table (CNPJ, Empreendedor, Período)
  const drawIdRow = (label: string, value: string, h = 8.5) => {
    doc.setDrawColor(198, 204, 213);
    doc.setFillColor(247, 248, 250);
    doc.rect(margin, y, 52, h, 'FD');
    doc.setFillColor(255, 255, 255);
    doc.rect(margin + 52, y, contentW - 52, h, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(82, 91, 103);
    doc.text(label, margin + 3, y + 5.6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(17, 20, 24);
    doc.text(value.slice(0, 74), margin + 55, y + 5.6);
    y += h;
  };

  drawIdRow('CNPJ:', values.cnpj || 'Não informado');
  drawIdRow('Empreendedor Individual:', values.empreendedor || 'Não informado');
  if (values.nomeFantasia && values.nomeFantasia !== values.empreendedor) {
    drawIdRow('Nome Fantasia:', values.nomeFantasia);
  }
  drawIdRow('Período de Apuração:', values.periodo);

  y += 6;

  const drawSectionHeader = (title: string) => {
    doc.setFillColor(238, 241, 245);
    doc.setDrawColor(198, 204, 213);
    doc.rect(margin, y, contentW, 8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(17, 20, 24);
    doc.text(title, margin + 3, y + 5.3);
    y += 8;
  };

  const drawValueRow = (label: string, amount: number, isSubtotal = false) => {
    const lines = doc.splitTextToSize(label, descColW - 6);
    const rowH = Math.max(8.5, lines.length * 4.2 + 4);
    doc.setDrawColor(198, 204, 213);
    doc.setFillColor(isSubtotal ? 251 : 255, isSubtotal ? 244 : 255, isSubtotal ? 235 : 255);
    doc.rect(margin, y, descColW, rowH, 'FD');
    doc.rect(margin + descColW, y, valColW, rowH, 'FD');

    doc.setFont('helvetica', isSubtotal ? 'bold' : 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(isSubtotal ? 17 : 42, isSubtotal ? 20 : 48, isSubtotal ? 24 : 56);
    doc.text(lines, margin + 3, y + 5.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(isSubtotal ? 154 : 17, isSubtotal ? 91 : 20, isSubtotal ? 19 : 24);
    doc.text(formatBRL(amount), margin + contentW - 3, y + rowH / 2 + 1.3, { align: 'right' });
    y += rowH;
  };

  // Block 1: Revenda de mercadorias (Comércio)
  drawSectionHeader('RECEITA BRUTA MENSAL – REVENDA DE MERCADORIAS (COMÉRCIO)');
  drawValueRow(
    'I – Revenda de mercadorias com dispensa de emissão de documento fiscal',
    values.mercadoriasSemNf
  );
  drawValueRow(
    'II – Revenda de mercadorias com documento fiscal emitido',
    values.mercadoriasComNf
  );
  drawValueRow(
    'III – Total das receitas com revenda de mercadorias (I + II)',
    values.mercadoriasTotal,
    true
  );

  y += 4;

  // Block 2: Produtos industrializados (Indústria)
  drawSectionHeader('RECEITA BRUTA MENSAL – VENDA DE PRODUTOS INDUSTRIALIZADOS (INDÚSTRIA)');
  drawValueRow(
    'IV – Venda de produtos industrializados com dispensa de emissão de documento fiscal',
    values.industriaSemNf
  );
  drawValueRow(
    'V – Venda de produtos industrializados com documento fiscal emitido',
    values.industriaComNf
  );
  drawValueRow(
    'VI – Total das receitas com venda de produtos industrializados (IV + V)',
    values.industriaTotal,
    true
  );

  y += 4;

  // Block 3: Prestação de serviços
  drawSectionHeader('RECEITA BRUTA MENSAL – PRESTAÇÃO DE SERVIÇOS');
  drawValueRow(
    'VII – Receita com prestação de serviços com dispensa de emissão de documento fiscal',
    values.servicosSemNf
  );
  drawValueRow(
    'VIII – Receita com prestação de serviços com documento fiscal emitido',
    values.servicosComNf
  );
  drawValueRow(
    'IX – Total das receitas com prestação de serviços (VII + VIII)',
    values.servicosTotal,
    true
  );

  y += 5;

  // Grand Total X
  doc.setFillColor(17, 20, 24);
  doc.setDrawColor(17, 20, 24);
  doc.rect(margin, y, descColW, 11, 'FD');
  doc.setFillColor(14, 122, 70);
  doc.rect(margin + descColW, y, valColW, 11, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text('X – TOTAL GERAL DAS RECEITAS BRUTAS NO PERÍODO (III + VI + IX)', margin + 3, y + 6.9);
  doc.setFontSize(10.5);
  doc.text(formatBRL(values.totalMes), margin + contentW - 3, y + 7.1, { align: 'right' });

  y += 16;

  // Local, Data & Signature box
  doc.setDrawColor(198, 204, 213);
  doc.setFillColor(250, 251, 253);
  doc.rect(margin, y, contentW, 30, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(107, 114, 128);
  doc.text('LOCAL E DATA', margin + 4, y + 6);
  doc.text('ASSINATURA DO EMPRESÁRIO', margin + contentW / 2 + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(17, 20, 24);
  doc.text(values.localEdata, margin + 4, y + 17);

  doc.setDrawColor(140, 148, 160);
  doc.line(margin + contentW / 2 + 4, y + 19, margin + contentW - 6, y + 19);
  doc.setFontSize(7.6);
  doc.setTextColor(82, 91, 103);
  doc.text(values.empreendedor.slice(0, 44), margin + contentW / 2 + 4, y + 24);

  y += 35;

  // Archival notice per Resolução CGSN
  doc.setFillColor(251, 244, 235);
  doc.setDrawColor(235, 210, 176);
  doc.roundedRect(margin, y, contentW, 21, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(126, 73, 13);
  doc.text('ENCONTRAM-SE ANEXADOS A ESTE RELATÓRIO:', margin + 4, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(
    '• Os documentos fiscais comprobatórios das entradas de mercadorias e serviços tomados referentes ao período;',
    margin + 4,
    y + 10.5
  );
  doc.text(
    '• As notas fiscais relativas às operações ou prestações realizadas eventualmente emitidas (arquivar por 5 anos).',
    margin + 4,
    y + 15.2
  );

  // Page footer
  doc.setFontSize(7.2);
  doc.setTextColor(110, 119, 133);
  doc.text(
    `Documento gerado eletronicamente em ${formatDateBR(new Date().toISOString().slice(0, 10))}`,
    margin,
    pageH - 10
  );

  // Optional Page 2+: Detailed breakdown of entries
  if (options?.includeItems && values.items && values.items.length > 0) {
    doc.addPage();
    y = 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(17, 20, 24);
    doc.text('ANEXO DE CONFERÊNCIA — LANÇAMENTOS RECEBIDOS NO PERÍODO', margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(82, 91, 103);
    doc.text(
      `Período: ${values.periodo} · ${values.items.length} lançamento(s) baixado(s) · Total: ${formatBRL(values.totalMes)}`,
      margin,
      y
    );
    y += 6;

    const drawTableHead = () => {
      doc.setFillColor(17, 20, 24);
      doc.rect(margin, y, contentW, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(255, 255, 255);
      doc.text('Data', margin + 2, y + 4.7);
      doc.text('Descrição / Cliente', margin + 22, y + 4.7);
      doc.text('Categoria', margin + 114, y + 4.7);
      doc.text('NF', margin + 144, y + 4.7);
      doc.text('Valor', margin + contentW - 2, y + 4.7, { align: 'right' });
      y += 7;
    };

    drawTableHead();
    for (let i = 0; i < values.items.length; i += 1) {
      const it = values.items[i];
      if (y > pageH - 18) {
        doc.addPage();
        y = 16;
        drawTableHead();
      }
      if (i % 2 === 1) {
        doc.setFillColor(247, 248, 250);
        doc.rect(margin, y, contentW, 6.5, 'F');
      }
      doc.setDrawColor(227, 230, 236);
      doc.line(margin, y + 6.5, margin + contentW, y + 6.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(82, 91, 103);
      doc.text(formatDateBR(it.dataReferencia), margin + 2, y + 4.5);

      doc.setTextColor(17, 20, 24);
      const descTxt = [it.descricao, it.clienteNome ? `(${it.clienteNome})` : '']
        .filter(Boolean)
        .join(' ')
        .slice(0, 56);
      doc.text(descTxt, margin + 22, y + 4.5);
      doc.text(it.categoriaLabel.slice(0, 18), margin + 114, y + 4.5);
      doc.text(it.comNf ? 'Sim' : 'Disp.', margin + 144, y + 4.5);
      doc.setFont('helvetica', 'bold');
      doc.text(formatBRL(it.valorLiquido), margin + contentW - 2, y + 4.5, { align: 'right' });
      y += 6.5;
    }
  }

  const fileSlug = safeSlug(
    `relatorio_receitas_brutas_mei_${values.startDate}_a_${values.endDate}`
  );
  doc.save(`${fileSlug}.pdf`);
}

function escapeRtf(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (raw[i] === '\\') {
      out += '\\\\';
    } else if (raw[i] === '{') {
      out += '\\{';
    } else if (raw[i] === '}') {
      out += '\\}';
    } else if (code === 10) {
      out += '\\line ';
    } else if (code === 13) {
      // skip CR
    } else if (code > 127) {
      out += `\\u${code}?`;
    } else {
      out += raw[i];
    }
  }
  return out;
}

export function exportMeiDoc(values: MeiFormValues) {
  const row = (label: string, val: string, bold = false) =>
    `\\trowd\\trgaph108\\trleft0\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10\\cellx7200\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10\\cellx9600\\pard\\intbl\\ql ${
      bold ? '\\b ' : ''
    }${escapeRtf(label)}${bold ? '\\b0' : ''}\\cell\\pard\\intbl\\qr\\b ${escapeRtf(
      val
    )}\\b0\\cell\\row`;

  const section = (title: string) =>
    `\\trowd\\trgaph108\\trleft0\\clshdng1500\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10\\cellx9600\\pard\\intbl\\ql\\b ${escapeRtf(
      title
    )}\\b0\\cell\\row`;

  const idRow = (k: string, v: string) =>
    `\\trowd\\trgaph108\\trleft0\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10\\cellx3200\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10\\cellx9600\\pard\\intbl\\ql\\b ${escapeRtf(
      k
    )}\\b0\\cell\\pard\\intbl\\ql ${escapeRtf(v)}\\cell\\row`;

  const rtf = [
    '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}',
    '\\paperw11906\\paperh16838\\margl900\\margr900\\margt900\\margb900',
    '\\fs24\\pard\\qc\\b RELATÓRIO MENSAL DAS RECEITAS BRUTAS (MEI)\\b0\\par',
    '\\fs18\\pard\\qc Anexo Único da Resolução CGSN nº 140/2018\\par\\par',
    idRow('CNPJ:', values.cnpj || 'Não informado'),
    idRow('Empreendedor Individual:', values.empreendedor || 'Não informado'),
    idRow('Período de Apuração:', values.periodo),
    '\\pard\\par',
    section('RECEITA BRUTA MENSAL - REVENDA DE MERCADORIAS (COMÉRCIO)'),
    row(
      'I - Revenda de mercadorias com dispensa de emissão de documento fiscal',
      formatBRL(values.mercadoriasSemNf)
    ),
    row(
      'II - Revenda de mercadorias com documento fiscal emitido',
      formatBRL(values.mercadoriasComNf)
    ),
    row(
      'III - Total das receitas com revenda de mercadorias (I + II)',
      formatBRL(values.mercadoriasTotal),
      true
    ),
    '\\pard\\par',
    section('RECEITA BRUTA MENSAL - VENDA DE PRODUTOS INDUSTRIALIZADOS (INDÚSTRIA)'),
    row(
      'IV - Venda de produtos industrializados com dispensa de emissão de documento fiscal',
      formatBRL(values.industriaSemNf)
    ),
    row(
      'V - Venda de produtos industrializados com documento fiscal emitido',
      formatBRL(values.industriaComNf)
    ),
    row(
      'VI - Total das receitas com venda de produtos industrializados (IV + V)',
      formatBRL(values.industriaTotal),
      true
    ),
    '\\pard\\par',
    section('RECEITA BRUTA MENSAL - PRESTAÇÃO DE SERVIÇOS'),
    row(
      'VII - Receita com prestação de serviços com dispensa de emissão de documento fiscal',
      formatBRL(values.servicosSemNf)
    ),
    row(
      'VIII - Receita com prestação de serviços com documento fiscal emitido',
      formatBRL(values.servicosComNf)
    ),
    row(
      'IX - Total das receitas com prestação de serviços (VII + VIII)',
      formatBRL(values.servicosTotal),
      true
    ),
    '\\pard\\par',
    row(
      'X - TOTAL GERAL DAS RECEITAS BRUTAS NO PERÍODO (III + VI + IX)',
      formatBRL(values.totalMes),
      true
    ),
    '\\pard\\par\\par',
    `\\fs19\\pard\\ql\\b LOCAL E DATA:\\b0  ${escapeRtf(values.localEdata)}\\par\\par`,
    `\\fs19\\pard\\ql\\b ASSINATURA DO EMPRESÁRIO:\\b0  ___________________________________________\\par`,
    `\\fs17\\pard\\ql ${escapeRtf(values.empreendedor)}\\par\\par`,
    '\\fs16\\pard\\ql\\b ENCONTRAM-SE ANEXADOS A ESTE RELATÓRIO:\\b0\\line - Os documentos fiscais comprobatórios das entradas de mercadorias e serviços tomados referentes ao período;\\line - As notas fiscais relativas às operações ou prestações realizadas eventualmente emitidas.\\par',
    '}',
  ].join('\n');

  const blob = new Blob([rtf], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeSlug(`relatorio_receitas_brutas_mei_${values.startDate}_a_${values.endDate}`)}.doc`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

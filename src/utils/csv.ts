import { Appointment, StudioExpense } from '../types';
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_META,
  STATUS_META,
} from '../data/defaults';
import { calculateTotals, formatDateBR, formatTimeBR } from './whatsapp';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (str.includes(';') || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatNumberBR(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(2).replace('.', ',');
}

function downloadCsv(filename: string, rows: (string | number)[][]) {
  // UTF-8 BOM + semicolon separator opens seamlessly in Brazilian Portuguese Excel
  const content =
    '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(';')).join('\r\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportAppointmentsCsv(appointments: Appointment[], periodLabel: string) {
  const header = [
    'Número',
    'Tipo',
    'Data',
    'Horário',
    'Cliente',
    'Telefone',
    'Veículo',
    'Cor',
    'Placa',
    'KM',
    'Status',
    'Serviços',
    'Total Cartão (R$)',
    'Total Pix (R$)',
    'Forma Pagamento',
    'Situação Pagamento',
    'Valor Recebido (R$)',
    'Restante (R$)',
    'Vistoria',
  ];

  const rows = appointments.map((apt) => {
    const t = calculateTotals(apt);
    const due = apt.paymentMethod === 'pix' ? t.totalPix : t.totalCard;
    const paid =
      apt.paymentStatus === 'pago'
        ? due
        : apt.paymentStatus === 'parcial'
          ? Math.min(due, Math.max(0, Number(apt.amountPaid) || 0))
          : 0;
    const rem = Math.max(0, Number((due - paid).toFixed(2)));
    return [
      apt.orderNumber,
      apt.recordType === 'orcamento' ? 'Orçamento' : 'Agendamento',
      formatDateBR(apt.date),
      formatTimeBR(apt.time),
      apt.customerName,
      apt.customerPhone,
      apt.vehicleModel,
      apt.vehicleColor,
      apt.vehiclePlate,
      apt.vehicleKm,
      apt.recordType === 'orcamento' ? 'Orçamento' : STATUS_META[apt.status].label,
      apt.services.map((s) => s.name).join(' | '),
      formatNumberBR(t.totalCard),
      formatNumberBR(t.totalPix),
      PAYMENT_METHOD_LABELS[apt.paymentMethod],
      PAYMENT_STATUS_META[apt.paymentStatus].label,
      formatNumberBR(paid),
      formatNumberBR(rem),
      apt.inspectionNotes,
    ];
  });

  downloadCsv(`star-studio-atendimentos-${periodLabel}.csv`, [header, ...rows]);
}

export function exportExpensesCsv(expenses: StudioExpense[], periodLabel: string) {
  const header = ['Data', 'Descrição', 'Categoria', 'Valor (R$)'];
  const rows = expenses.map((e) => [
    formatDateBR(e.date),
    e.description,
    e.category,
    formatNumberBR(e.amount),
  ]);
  downloadCsv(`star-studio-despesas-${periodLabel}.csv`, [header, ...rows]);
}

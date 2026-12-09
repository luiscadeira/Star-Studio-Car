import { CheckCheck } from 'lucide-react';
import { MessageTemplateType } from '../types';

interface WhatsAppPreviewProps {
  message: string;
  customerName: string;
  template: MessageTemplateType;
  onTemplateChange: (t: MessageTemplateType) => void;
  includeZoneDetails: boolean;
  onIncludeZoneDetailsChange: (v: boolean) => void;
  hasZoneMarks: boolean;
}

const TEMPLATES: { id: MessageTemplateType; label: string }[] = [
  { id: 'confirmacao', label: 'Confirmação' },
  { id: 'orcamento', label: 'Orçamento' },
  { id: 'lembrete', label: 'Lembrete' },
  { id: 'pronto', label: 'Pronto' },
];

function renderInlineWhatsAppTokens(segment: string, keyPrefix: string) {
  const tokenRe = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`)/g;
  const parts = segment.split(tokenRe);
  return parts.map((part, i) => {
    if (!part) return null;
    const key = `${keyPrefix}-${i}`;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <strong key={key} className="font-bold text-[#111B21] dark:text-[#E9EDEF]">
          {part.slice(1, -1)}
        </strong>
      );
    }
    if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
      return (
        <em key={key} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('~') && part.endsWith('~') && part.length > 2) {
      return (
        <del key={key} className="line-through">
          {part.slice(1, -1)}
        </del>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={key} className="font-mono text-[11.5px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

function renderFormattedLine(line: string, index: number) {
  if (!line) {
    return (
      <span key={index} className="block h-2.5" aria-hidden="true">
        {'\u00A0'}
      </span>
    );
  }
  const urlRe = /(https?:\/\/[^\s]+)/g;
  const segments = line.split(urlRe);
  return (
    <span key={index}>
      {segments.map((seg, i) => {
        if (!seg) return null;
        if (/^https?:\/\/[^\s]+$/.test(seg)) {
          return (
            <a
              key={`${index}-url-${i}`}
              href={seg}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-[#027EB5] underline decoration-[#027EB5]/40 hover:decoration-[#027EB5] dark:text-[#53BDEB] dark:decoration-[#53BDEB]/40 dark:hover:decoration-[#53BDEB]"
            >
              {seg}
            </a>
          );
        }
        return <span key={`${index}-txt-${i}`}>{renderInlineWhatsAppTokens(seg, `${index}-${i}`)}</span>;
      })}
    </span>
  );
}

export function WhatsAppPreview({
  message,
  customerName,
  template,
  onTemplateChange,
  includeZoneDetails,
  onIncludeZoneDetailsChange,
  hasZoneMarks,
}: WhatsAppPreviewProps) {
  const nowLabel = new Date().toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const displayName = customerName.trim() || 'Cliente';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="space-y-3">
      {/* Template selector row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 rounded-lg bg-[#F0F2F5] p-1">
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTemplateChange(t.id)}
              className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                template === t.id
                  ? 'bg-white text-[#111418] shadow-xs'
                  : 'text-[#525B67] hover:text-[#111418]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {template === 'confirmacao' && hasZoneMarks && (
          <label className="inline-flex items-center gap-1.5 text-xs text-[#525B67] select-none">
            <input
              type="checkbox"
              checked={includeZoneDetails}
              onChange={(e) => onIncludeZoneDetailsChange(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#C6CCD5] accent-[#0E7A46]"
            />
            <span className="whitespace-nowrap">Detalhar pontos</span>
          </label>
        )}
      </div>

      {/* Chat frame */}
      <div className="overflow-hidden rounded-xl border border-[#DCE0E6]">
        {/* WhatsApp header bar */}
        <div className="flex items-center gap-3 bg-[#075E54] px-4 py-2.5 text-white dark:bg-[#202C33]">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 font-display text-xs font-semibold">
            {initials || 'CL'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium leading-tight">{displayName}</p>
            <p className="text-[11px] text-white/75 dark:text-[#AEBAC1]">
              Pré-visualização da mensagem
            </p>
          </div>
        </div>

        {/* Message paper surface */}
        <div className="bg-[#EFEAE2] p-3.5 sm:p-4 dark:bg-[#0B141A]">
          <div className="ml-auto max-w-full rounded-lg rounded-tr-xs bg-[#D9FDD3] px-3.5 py-2.5 text-[12.5px] leading-[1.48] text-[#111B21] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] dark:bg-[#005C4B] dark:text-[#E9EDEF]">
            <div className="space-y-0.5 break-words whitespace-pre-wrap font-sans">
              {message.split('\n').map((line, i) => (
                <div key={i}>{renderFormattedLine(line, i)}</div>
              ))}
            </div>
            <div className="mt-1.5 flex items-center justify-end gap-1 text-[10.5px] text-[#54656F] tabular-nums dark:text-[#AEBAC1]">
              <span>{nowLabel}</span>
              <CheckCheck className="h-3.5 w-3.5 text-[#53BDEB]" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>

      <p className="text-[11px] text-[#6E7785] tabular-nums">
        {message.length} caracteres · {message.split('\n').length} linhas prontas para envio
      </p>
    </div>
  );
}

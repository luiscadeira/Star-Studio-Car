import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createDbClient, type CreateDbClientInput } from '../utils/starDbApi';
import { formatCep, lookupViaCep } from '../utils/brazil';
import { AlertCircle, CheckCircle2, Loader2, Search, X } from 'lucide-react';

interface NewClientModalProps {
  nextNumber: number;
  onClose: () => void;
  onCreated: (created: { idClientes: number; numero_cadastro: number; nomeCliente: string }) => void;
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function NewClientModal({ nextNumber, onClose, onCreated }: NewClientModalProps) {
  const [form, setForm] = useState<CreateDbClientInput>({
    nomeCliente: '',
    documento: '',
    celular: '',
    telefone: '',
    email: '',
    dataCadastro: todayISO(),
    cep: '',
    rua: '',
    numero: '',
    complemento: '',
    bairro: '',
    cidade: 'São Paulo',
    estado: 'SP',
    observacoes: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadingCep, setLoadingCep] = useState(false);
  const [cepStatus, setCepStatus] = useState<{
    kind: 'idle' | 'ok' | 'error';
    text: string;
  }>({ kind: 'idle', text: '' });

  const lastQueriedCepRef = useRef('');
  const numeroInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleLookupCep = async (cepValue: string) => {
    const digits = cepValue.replace(/\D/g, '');
    if (digits.length !== 8) {
      setCepStatus({ kind: 'error', text: 'Digite os 8 números do CEP.' });
      return;
    }

    lastQueriedCepRef.current = digits;
    setLoadingCep(true);
    setCepStatus({ kind: 'idle', text: '' });

    try {
      const found = await lookupViaCep(digits);
      if (!found) {
        setCepStatus({ kind: 'error', text: 'CEP não encontrado no ViaCEP.' });
        return;
      }

      setForm((prev) => ({
        ...prev,
        cep: found.cep,
        rua: found.street || prev.rua || '',
        complemento:
          found.complement && !(prev.complemento || '').trim()
            ? found.complement
            : prev.complemento || '',
        bairro: found.neighborhood || prev.bairro || '',
        cidade: found.city || prev.cidade || '',
        estado: found.state || prev.estado || '',
      }));

      setCepStatus({
        kind: 'ok',
        text: `${found.city}/${found.state} preenchido pelo ViaCEP`,
      });

      window.setTimeout(() => {
        numeroInputRef.current?.focus();
      }, 60);
    } catch {
      setCepStatus({ kind: 'error', text: 'Não foi possível consultar o ViaCEP agora.' });
    } finally {
      setLoadingCep(false);
    }
  };

  const handleCepChange = (raw: string) => {
    const formatted = formatCep(raw);
    setForm((p) => ({ ...p, cep: formatted }));
    const digits = formatted.replace(/\D/g, '');
    if (digits.length < 8) {
      lastQueriedCepRef.current = '';
      if (cepStatus.kind !== 'idle') setCepStatus({ kind: 'idle', text: '' });
      return;
    }
    if (digits.length === 8 && digits !== lastQueriedCepRef.current) {
      void handleLookupCep(formatted);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if ((form.nomeCliente || '').trim().length < 2) {
      setError('Informe o nome completo do cliente.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const created = await createDbClient({
        ...form,
        nomeCliente: form.nomeCliente.trim(),
        estado: (form.estado || '').trim().toUpperCase().slice(0, 2),
      });
      onCreated({
        idClientes: created.idClientes,
        numero_cadastro: created.numero_cadastro,
        nomeCliente: created.client.nomeCliente,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o cliente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/55 p-3 backdrop-blur-[1px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Novo cadastro de cliente"
      onClick={onClose}
    >
      <div
        className="flex max-h-[calc(100vh-1.5rem)] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white text-[#111418] shadow-2xl sm:max-h-[calc(100vh-3rem)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#111418]">
              Novo cliente
            </h2>
            <p className="mt-0.5 text-xs text-[#525B67]">
              Receberá automaticamente o cadastro sequencial{' '}
              <strong className="font-mono text-[#9A5B13] tabular-nums">Nº {nextNumber}</strong>{' '}
              (permanente, sem duplicação).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-1.5 text-[#525B67] hover:bg-[#E3E6EC]/60 hover:text-[#111418]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-5 text-xs">
          {error && (
            <div className="rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] px-3 py-2 text-[#B42318]">
              {error}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-nome">
                Nome completo *
              </label>
              <input
                id="nc-nome"
                type="text"
                required
                autoFocus
                value={form.nomeCliente}
                onChange={(e) => setForm((p) => ({ ...p, nomeCliente: e.target.value }))}
                placeholder="Ex: Tatiane da Silva Martins"
                className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-cel">
                Celular / WhatsApp
              </label>
              <input
                id="nc-cel"
                type="tel"
                value={form.celular}
                onChange={(e) => setForm((p) => ({ ...p, celular: e.target.value }))}
                placeholder="(11) 99999-9999"
                className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-doc">
                CPF / CNPJ
              </label>
              <input
                id="nc-doc"
                type="text"
                value={form.documento}
                onChange={(e) => setForm((p) => ({ ...p, documento: e.target.value }))}
                placeholder="000.000.000-00"
                className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-email">
                E-mail
              </label>
              <input
                id="nc-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                placeholder="cliente@email.com"
                className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-data">
                Data de cadastro
              </label>
              <input
                id="nc-data"
                type="date"
                value={form.dataCadastro}
                onChange={(e) => setForm((p) => ({ ...p, dataCadastro: e.target.value }))}
                className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-[#ECEFF3] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-[#111418]">Endereço</h3>
                <p className="text-[11px] text-[#6E7785]">
                  Informe o CEP para preencher automaticamente via ViaCEP.
                </p>
              </div>
              {cepStatus.kind === 'ok' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0E7A46]">
                  <CheckCircle2 className="h-3 w-3" />
                  {cepStatus.text}
                </span>
              )}
              {cepStatus.kind === 'error' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B91C1C]">
                  <AlertCircle className="h-3 w-3" />
                  {cepStatus.text}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-cep">
                  CEP
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="nc-cep"
                    type="text"
                    inputMode="numeric"
                    value={form.cep || ''}
                    onChange={(e) => handleCepChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleLookupCep(form.cep || '');
                      }
                    }}
                    placeholder="00000-000"
                    className="h-9 min-w-0 flex-1 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-xs text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={loadingCep}
                    onClick={() => void handleLookupCep(form.cep || '')}
                    title="Buscar endereço pelo CEP"
                    aria-label="Buscar endereço pelo CEP"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D4D9E2] bg-white text-[#111418] transition-colors hover:bg-[#F3F5F8] disabled:opacity-50"
                  >
                    {loadingCep ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A5B13]" />
                    ) : (
                      <Search className="h-3.5 w-3.5 text-[#9A5B13]" />
                    )}
                  </button>
                </div>
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-rua">
                  Logradouro / rua
                </label>
                <input
                  id="nc-rua"
                  type="text"
                  value={form.rua || ''}
                  onChange={(e) => setForm((p) => ({ ...p, rua: e.target.value }))}
                  placeholder="Rua, avenida..."
                  className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-numero">
                  Número
                </label>
                <input
                  ref={numeroInputRef}
                  id="nc-numero"
                  type="text"
                  value={form.numero || ''}
                  onChange={(e) => setForm((p) => ({ ...p, numero: e.target.value }))}
                  placeholder="S/N"
                  className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2.5 text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-complemento">
                  Complemento
                </label>
                <input
                  id="nc-complemento"
                  type="text"
                  value={form.complemento || ''}
                  onChange={(e) => setForm((p) => ({ ...p, complemento: e.target.value }))}
                  placeholder="Apto, bloco, casa..."
                  className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-bairro">
                  Bairro
                </label>
                <input
                  id="nc-bairro"
                  type="text"
                  value={form.bairro || ''}
                  onChange={(e) => setForm((p) => ({ ...p, bairro: e.target.value }))}
                  placeholder="Bairro"
                  className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div className="col-span-2">
                  <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-cidade">
                    Cidade
                  </label>
                  <input
                    id="nc-cidade"
                    type="text"
                    value={form.cidade || ''}
                    onChange={(e) => setForm((p) => ({ ...p, cidade: e.target.value }))}
                    placeholder="Cidade"
                    className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2.5 text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="col-span-1">
                  <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-estado">
                    UF
                  </label>
                  <input
                    id="nc-estado"
                    type="text"
                    maxLength={2}
                    value={form.estado || ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        estado: e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase(),
                      }))
                    }
                    placeholder="SP"
                    className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2 text-center font-mono text-xs text-[#111418] uppercase focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-[#525B67]" htmlFor="nc-obs">
              Observações
            </label>
            <textarea
              id="nc-obs"
              rows={2}
              value={form.observacoes}
              onChange={(e) => setForm((p) => ({ ...p, observacoes: e.target.value }))}
              placeholder="Preferências ou anotações do cliente..."
              className="w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 py-2 text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#ECEFF3] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#111418] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#232932] disabled:opacity-50"
            >
              {saving ? 'Salvando...' : `Cadastrar como Nº ${nextNumber}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

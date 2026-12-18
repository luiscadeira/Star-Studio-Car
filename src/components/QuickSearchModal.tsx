import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type DbGlobalSearchResult,
  fetchGlobalSearch,
} from '../utils/starModulesApi';
import { formatBRL, formatDateBR } from '../utils/whatsapp';
import {
  ArrowRight,
  Car,
  ClipboardList,
  Loader2,
  Search,
  User,
  X,
} from 'lucide-react';

interface QuickSearchModalProps {
  open: boolean;
  canViewFinance?: boolean;
  onClose: () => void;
  onSelectOs: (idOs: number) => void;
  onSelectClient: () => void;
  onSelectVehicle: () => void;
}

type FlatItem =
  | { type: 'os'; id: string; data: DbGlobalSearchResult['os'][number] }
  | { type: 'cliente'; id: string; data: DbGlobalSearchResult['clientes'][number] }
  | { type: 'veiculo'; id: string; data: DbGlobalSearchResult['veiculos'][number] };

const EMPTY_RESULTS: DbGlobalSearchResult = { clientes: [], veiculos: [], os: [] };

export function QuickSearchModal({
  open,
  canViewFinance = true,
  onClose,
  onSelectOs,
  onSelectClient,
  onSelectVehicle,
}: QuickSearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<DbGlobalSearchResult>(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setResults(EMPTY_RESULTS);
    setError('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      seqRef.current += 1;
      setResults(EMPTY_RESULTS);
      setLoading(false);
      setError('');
      setActiveIndex(0);
      return;
    }

    const reqId = ++seqRef.current;
    setLoading(true);
    setError('');

    const timer = window.setTimeout(() => {
      void fetchGlobalSearch(trimmed)
        .then((res) => {
          if (reqId !== seqRef.current) return;
          setResults({
            clientes: res.clientes ?? [],
            veiculos: res.veiculos ?? [],
            os: res.os ?? [],
          });
          setActiveIndex(0);
        })
        .catch((err) => {
          if (reqId !== seqRef.current) return;
          setError(err instanceof Error ? err.message : 'Erro ao buscar registros.');
        })
        .finally(() => {
          if (reqId === seqRef.current) setLoading(false);
        });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [open, query]);

  const flatItems = useMemo<FlatItem[]>(() => {
    const items: FlatItem[] = [];
    for (const o of results.os) items.push({ type: 'os', id: `os-${o.idOs}`, data: o });
    for (const c of results.clientes)
      items.push({ type: 'cliente', id: `cli-${c.idClientes}`, data: c });
    for (const v of results.veiculos)
      items.push({ type: 'veiculo', id: `vei-${v.idCarros}`, data: v });
    return items;
  }, [results]);

  const handleActivate = (item: FlatItem) => {
    onClose();
    if (item.type === 'os') onSelectOs(item.data.idOs);
    else if (item.type === 'cliente') onSelectClient();
    else onSelectVehicle();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' && flatItems.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % flatItems.length);
      } else if (e.key === 'ArrowUp' && flatItems.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
      } else if (e.key === 'Enter' && flatItems[activeIndex]) {
        e.preventDefault();
        handleActivate(flatItems[activeIndex]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!open) return null;

  const hasQuery = query.trim().length > 0;
  let runningIdx = -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#111418]/45 px-4 pt-[10vh] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Busca rápida"
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-[#E3E6EC] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-2.5 border-b border-[#ECEFF3] px-4 py-3">
          {loading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#9A5B13]" />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-[#6E7785]" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar cliente, placa, veículo ou Nº da OS..."
            className="w-full bg-transparent text-sm text-[#111418] placeholder:text-[#8A94A3] outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Limpar busca"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#6E7785] hover:bg-[#F5F6F8] hover:text-[#111418]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hidden shrink-0 rounded-md border border-[#DCE0E6] bg-[#FAFBFD] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#6E7785] hover:text-[#111418] sm:inline-flex"
          >
            ESC
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[60vh] overflow-y-auto p-2">
          {error && (
            <div className="m-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] px-3 py-2 text-xs text-[#B42318]">
              {error}
            </div>
          )}

          {!hasQuery && !error && (
            <div className="px-4 py-10 text-center">
              <Search className="mx-auto h-6 w-6 text-[#CBD2DC]" />
              <p className="mt-2 text-sm font-semibold text-[#111418]">
                Busca rápida no banco de dados
              </p>
              <p className="mt-0.5 text-xs text-[#6E7785]">
                Digite o nome do cliente, telefone, placa (com ou sem traço), modelo ou número da OS.
              </p>
            </div>
          )}

          {hasQuery && !loading && !error && flatItems.length === 0 && (
            <div className="px-4 py-10 text-center text-xs text-[#6E7785]">
              Nenhum resultado encontrado para{' '}
              <span className="font-semibold text-[#111418]">&ldquo;{query.trim()}&rdquo;</span>.
            </div>
          )}

          {/* Ordens de Serviço */}
          {results.os.length > 0 && (
            <div className="mb-2">
              <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6E7785]">
                Ordens de Serviço ({results.os.length})
              </p>
              <div className="space-y-0.5">
                {results.os.map((o) => {
                  const idx = ++runningIdx;
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={`os-${o.idOs}`}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleActivate({ type: 'os', id: `os-${o.idOs}`, data: o })}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        active ? 'bg-[#FBF4EB] text-[#111418]' : 'hover:bg-[#FAFBFD]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]">
                          <ClipboardList className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#111418]">
                            <span className="mr-1.5 font-mono text-[#9A5B13] tabular-nums">
                              OS {String(o.numero_os).padStart(2, '0')}
                            </span>
                            {o.clienteNome || 'Cliente'}
                          </p>
                          <p className="truncate text-[11px] text-[#6E7785]">
                            {[
                              o.veiculo,
                              o.placa,
                              o.dataInicial ? formatDateBR(o.dataInicial) : '',
                              o.status,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {canViewFinance && o.valorTotal > 0 && (
                          <span className="font-mono text-xs font-semibold text-[#111418] tabular-nums">
                            {formatBRL(o.valorTotal)}
                          </span>
                        )}
                        <ArrowRight className="h-3.5 w-3.5 text-[#9AA3AF]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Clientes */}
          {results.clientes.length > 0 && (
            <div className="mb-2">
              <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6E7785]">
                Clientes ({results.clientes.length})
              </p>
              <div className="space-y-0.5">
                {results.clientes.map((c) => {
                  const idx = ++runningIdx;
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={`cli-${c.idClientes}`}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() =>
                        handleActivate({ type: 'cliente', id: `cli-${c.idClientes}`, data: c })
                      }
                      className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        active ? 'bg-[#FBF4EB] text-[#111418]' : 'hover:bg-[#FAFBFD]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#DCE0E6] bg-[#F5F6F8] text-[#525B67]">
                          <User className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#111418]">
                            <span className="mr-1.5 font-mono text-[#9A5B13] tabular-nums">
                              #{c.numero_cadastro}
                            </span>
                            {c.nomeCliente}
                          </p>
                          <p className="truncate font-mono text-[11px] text-[#6E7785] tabular-nums">
                            {[c.telefone, c.documento].filter(Boolean).join(' · ') || 'Sem telefone'}
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#9AA3AF]" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Veículos */}
          {results.veiculos.length > 0 && (
            <div>
              <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6E7785]">
                Veículos / Placas ({results.veiculos.length})
              </p>
              <div className="space-y-0.5">
                {results.veiculos.map((v) => {
                  const idx = ++runningIdx;
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={`vei-${v.idCarros}`}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() =>
                        handleActivate({ type: 'veiculo', id: `vei-${v.idCarros}`, data: v })
                      }
                      className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        active ? 'bg-[#FBF4EB] text-[#111418]' : 'hover:bg-[#FAFBFD]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]">
                          <Car className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#111418]">
                            {[v.montadora, v.carro].filter(Boolean).join(' ') || 'Veículo'}
                            {v.placa && (
                              <span className="ml-2 rounded border border-[#DCE0E6] bg-[#FAFBFD] px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-[#111418] tabular-nums">
                                {v.placa}
                              </span>
                            )}
                          </p>
                          <p className="truncate text-[11px] text-[#6E7785]">
                            {[v.clienteNome, v.cor].filter(Boolean).join(' · ') || '—'}
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#9AA3AF]" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-[#ECEFF3] bg-[#FAFBFD] px-4 py-2 text-[11px] text-[#6E7785]">
          <span>↑↓ navegar · Enter abrir · Esc fechar</span>
          <span className="hidden font-mono text-[10.5px] sm:inline">Ctrl + K</span>
        </div>
      </div>
    </div>
  );
}

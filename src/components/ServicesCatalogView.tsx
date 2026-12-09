import { useState, useMemo } from 'react';
import { ServiceCategory, StudioService } from '../types';
import { formatBRL, formatDuration } from '../utils/whatsapp';
import { Plus, RotateCcw, Trash2, Check, X } from 'lucide-react';

interface ServicesCatalogViewProps {
  canCreateEdit?: boolean;
  canDelete?: boolean;
  canViewFinance?: boolean;
  services: StudioService[];
  onAdd: (service: Omit<StudioService, 'id'>) => void;
  onUpdate: (id: string, patch: Partial<StudioService>) => void;
  onDelete: (id: string) => void;
  onRestoreDefaults: () => void;
}

const CATEGORIES: ServiceCategory[] = ['Lavagem', 'Higienização', 'Polimento', 'Combo'];
type CategoryFilter = 'Todos' | ServiceCategory;

export function ServicesCatalogView({
  canCreateEdit = true,
  canDelete = true,
  canViewFinance = true,
  services,
  onAdd,
  onUpdate,
  onDelete,
  onRestoreDefaults,
}: ServicesCatalogViewProps) {
  const [filter, setFilter] = useState<CategoryFilter>('Todos');
  const [showAddRow, setShowAddRow] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<ServiceCategory>('Lavagem');
  const [newCard, setNewCard] = useState('');
  const [newPix, setNewPix] = useState('');
  const [newDuration, setNewDuration] = useState('60');
  const [formError, setFormError] = useState('');

  const filtered = useMemo(() => {
    if (filter === 'Todos') return services;
    return services.filter((s) => s.category === filter);
  }, [services, filter]);

  const totals = useMemo(() => {
    const active = services.filter((s) => s.active);
    const cardSum = active.reduce((sum, s) => sum + s.priceCard, 0);
    const pixSum = active.reduce((sum, s) => sum + s.pricePix, 0);
    return { activeCount: active.length, cardSum, pixSum };
  }, [services]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const card = Number.parseFloat(newCard.replace(',', '.'));
    const pix = newPix.trim()
      ? Number.parseFloat(newPix.replace(',', '.'))
      : Number((card * 0.9).toFixed(2));
    const dur = Number.parseInt(newDuration, 10) || 60;

    if (!newName.trim()) {
      setFormError('Informe o nome do serviço.');
      return;
    }
    if (!Number.isFinite(card) || card <= 0) {
      setFormError('Informe um valor válido no cartão.');
      return;
    }
    if (!Number.isFinite(pix) || pix < 0) {
      setFormError('Informe um valor válido no Pix.');
      return;
    }

    onAdd({
      name: newName.trim(),
      category: newCategory,
      priceCard: card,
      pricePix: pix,
      durationMin: Math.max(10, dur),
      active: true,
    });

    setNewName('');
    setNewCard('');
    setNewPix('');
    setNewDuration('60');
    setFormError('');
    setShowAddRow(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#111418]">
            Tabela de serviços e preços
          </h1>
          <p className="mt-1 text-sm text-[#525B67]">
            Edite valores de cartão, tabela Pix e tempo estimado. Alterações ficam disponíveis nos
            próximos agendamentos.
          </p>
        </div>

        {canCreateEdit && (
          <div className="flex flex-wrap items-center gap-2">
            {confirmRestore ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#E3E6EC] bg-white px-2.5 py-1.5 text-xs">
                <span className="text-[#525B67]">Restaurar os 9 padrões?</span>
                <button
                  type="button"
                  onClick={() => {
                    onRestoreDefaults();
                    setConfirmRestore(false);
                  }}
                  className="rounded bg-[#111418] px-2 py-1 font-medium text-white hover:bg-[#232932]"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRestore(false)}
                  className="rounded px-2 py-1 text-[#525B67] hover:bg-[#F0F2F5]"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmRestore(true)}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F5F6F8]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restaurar padrão
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAddRow((v) => !v)}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-[#111418] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#232932]"
            >
              <Plus className="h-3.5 w-3.5" />
              Adicionar serviço
            </button>
          </div>
        )}
      </div>

      {/* Add Service Inline Form */}
      {showAddRow && (
        <form
          onSubmit={handleAddSubmit}
          className="rounded-xl border border-[#D4D9E2] bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#111418]">Novo serviço</h2>
            <button
              type="button"
              onClick={() => {
                setShowAddRow(false);
                setFormError('');
              }}
              aria-label="Fechar formulário"
              className="rounded p-1 text-[#6E7785] hover:bg-[#F0F2F5] hover:text-[#111418]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[#525B67]">
                Nome do serviço
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ex.: Vitrificação de Pintura"
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525B67]">Categoria</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as ServiceCategory)}
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2.5 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525B67]">
                Cartão (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={newCard}
                onChange={(e) => setNewCard(e.target.value)}
                placeholder="0,00"
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525B67]">Pix (R$)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={newPix}
                onChange={(e) => setNewPix(e.target.value)}
                placeholder="Opcional (-10%)"
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525B67]">
                Tempo (min)
              </label>
              <input
                type="number"
                step="5"
                min="10"
                value={newDuration}
                onChange={(e) => setNewDuration(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {formError && <p className="text-xs text-[#B91C1C]">{formError}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddRow(false);
                setFormError('');
              }}
              className="rounded-lg border border-[#D4D9E2] bg-white px-4 py-2 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111418] px-4 py-2 text-xs font-medium text-white hover:bg-[#232932]"
            >
              <Check className="h-3.5 w-3.5" />
              Salvar serviço
            </button>
          </div>
        </form>
      )}

      {/* Catalog Table */}
      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3E6EC] p-4">
          <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#F0F2F5] p-1">
            {(['Todos', ...CATEGORIES] as CategoryFilter[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  filter === cat
                    ? 'bg-white text-[#111418] shadow-xs'
                    : 'text-[#525B67] hover:text-[#111418]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-[#525B67] tabular-nums">
            <span>{totals.activeCount} ativos</span>
            {canViewFinance && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Soma cartão{' '}
                  <strong className="font-mono text-[#111418]">
                    {formatBRL(totals.cardSum)}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Soma Pix{' '}
                  <strong className="font-mono text-[#0E7A46]">
                    {formatBRL(totals.pixSum)}
                  </strong>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#6E7785]">
                <th className="w-12 px-4 py-3 text-center font-medium">Ativo</th>
                <th className="px-4 py-3 font-medium">Serviço</th>
                <th className="px-4 py-3 font-medium">Categoria</th>
                <th className="w-28 px-4 py-3 font-medium">Duração</th>
                {canViewFinance && (
                  <>
                    <th className="w-36 px-4 py-3 text-right font-medium">Cartão (R$)</th>
                    <th className="w-36 px-4 py-3 text-right font-medium">Pix (R$)</th>
                    <th className="w-28 px-4 py-3 text-right font-medium">Desc. Pix</th>
                  </>
                )}
                {canDelete && <th className="w-24 px-4 py-3 text-right font-medium">Ação</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF3]">
              {filtered.map((srv) => {
                const diff = Math.max(0, srv.priceCard - srv.pricePix);
                const pct = srv.priceCard > 0 ? (diff / srv.priceCard) * 100 : 0;
                const isConfirming = confirmDeleteId === srv.id;

                return (
                  <tr
                    key={srv.id}
                    className={`transition-colors hover:bg-[#FAFBFD] ${
                      !srv.active ? 'opacity-55' : ''
                    }`}
                  >
                    <td className="px-4 py-2.5 text-center">
                      <input
                        type="checkbox"
                        disabled={!canCreateEdit}
                        checked={srv.active}
                        onChange={(e) => onUpdate(srv.id, { active: e.target.checked })}
                        aria-label={`Ativar serviço ${srv.name}`}
                        className="h-4 w-4 rounded border-[#C6CCD5] accent-[#111418] disabled:opacity-60"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="text"
                        disabled={!canCreateEdit}
                        value={srv.name}
                        onChange={(e) => onUpdate(srv.id, { name: e.target.value })}
                        className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-[#111418] hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:hover:border-transparent"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        disabled={!canCreateEdit}
                        value={srv.category}
                        onChange={(e) =>
                          onUpdate(srv.id, { category: e.target.value as ServiceCategory })
                        }
                        className="rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs text-[#525B67] hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:hover:border-transparent"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          disabled={!canCreateEdit}
                          min="10"
                          step="5"
                          value={srv.durationMin}
                          onChange={(e) =>
                            onUpdate(srv.id, {
                              durationMin: Math.max(10, Number.parseInt(e.target.value, 10) || 0),
                            })
                          }
                          aria-label={`Duração em minutos de ${srv.name}`}
                          className="w-16 rounded-md border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-[#525B67] tabular-nums hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:hover:border-transparent"
                        />
                        <span className="text-[11px] text-[#6E7785]">
                          ({formatDuration(srv.durationMin)})
                        </span>
                      </div>
                    </td>
                    {canViewFinance && (
                      <>
                        <td className="px-4 py-2.5 text-right">
                          <input
                            type="number"
                            disabled={!canCreateEdit}
                            step="0.01"
                            min="0"
                            value={srv.priceCard}
                            onChange={(e) =>
                              onUpdate(srv.id, {
                                priceCard: Math.max(0, Number.parseFloat(e.target.value) || 0),
                              })
                            }
                            aria-label={`Preço no cartão de ${srv.name}`}
                            className="w-28 rounded-md border border-transparent bg-transparent px-2 py-1 text-right font-mono text-sm font-medium text-[#111418] tabular-nums hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:hover:border-transparent"
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <input
                            type="number"
                            disabled={!canCreateEdit}
                            step="0.01"
                            min="0"
                            value={srv.pricePix}
                            onChange={(e) =>
                              onUpdate(srv.id, {
                                pricePix: Math.max(0, Number.parseFloat(e.target.value) || 0),
                              })
                            }
                            aria-label={`Preço no Pix de ${srv.name}`}
                            className="w-28 rounded-md border border-transparent bg-transparent px-2 py-1 text-right font-mono text-sm font-semibold text-[#0E7A46] tabular-nums hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:hover:border-transparent"
                          />
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-xs text-[#525B67] tabular-nums">
                          {diff > 0 ? `-${formatBRL(diff)} (${pct.toFixed(0)}%)` : '—'}
                        </td>
                      </>
                    )}
                    {canDelete && (
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDelete(srv.id);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded bg-[#B91C1C] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#991B1B]"
                            >
                              Sim
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-1 text-[11px] text-[#525B67] hover:bg-[#F0F2F5]"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(srv.id)}
                            aria-label={`Remover serviço ${srv.name}`}
                            className="rounded-md p-1.5 text-[#6E7785] transition-colors hover:bg-[#FEE2E2] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

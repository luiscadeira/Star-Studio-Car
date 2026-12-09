import { useEffect, useState } from 'react';
import type { DbClientDetail, StudioSettings } from '../types';
import {
  buildReturnReminderMessage,
  buildWhatsAppUrl,
  formatBRL,
  formatDateBR,
} from '../utils/whatsapp';
import {
  AlertTriangle,
  Calendar,
  Car,
  ChevronRight,
  Copy,
  FileText,
  Mail,
  MapPin,
  Phone,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';

interface ClientDetailModalProps {
  client: DbClientDetail | null;
  loading: boolean;
  error: string;
  settings: StudioSettings;
  nextNumber: number;
  canCreateEdit?: boolean;
  canDelete?: boolean;
  canViewFinance?: boolean;
  canUseEditor?: boolean;
  canViewOs?: boolean;
  onClose: () => void;
  onSelectOs: (idOs: number) => void;
  onSwitchClient: (idClientes: number) => void;
  onCreateForClient: (prefill: {
    customerName: string;
    customerPhone: string;
    vehicleModel: string;
    vehicleColor: string;
    vehiclePlate: string;
  }) => void;
  onCopyText: (text: string, label: string) => void;
  onDeleteClient: (idClientes: number) => Promise<void>;
}

function getStatusBadge(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === 'faturado' || s === 'finalizado' || s === 'concluido' || s === 'concluído') {
    return 'bg-[#E7F3EC] text-[#0E7A46]';
  }
  if (s === 'cancelado') {
    return 'bg-[#FEE2E2] text-[#B42318]';
  }
  return 'bg-[#FBF4EB] text-[#9A5B13]';
}

export function ClientDetailModal({
  client,
  loading,
  error,
  settings,
  nextNumber,
  canCreateEdit = true,
  canDelete = true,
  canViewFinance = true,
  canUseEditor = true,
  canViewOs = true,
  onClose,
  onSelectOs,
  onSwitchClient,
  onCreateForClient,
  onCopyText,
  onDeleteClient,
}: ClientDetailModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    setDeleting(false);
  }, [client?.idClientes]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const primaryPhone = client ? client.celular || client.telefone : '';
  const primaryVehicle = client?.vehicles[0];
  const lastOsDate = client?.orders.find((o) => o.status.toLowerCase() !== 'cancelado')?.dataInicial || '';

  const addressLine = client
    ? [
        [client.rua, client.numero ? `nº ${client.numero}` : ''].filter(Boolean).join(', '),
        client.complemento,
        client.bairro,
        [client.cidade, client.estado].filter(Boolean).join('/'),
        client.cep ? `CEP ${client.cep}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const reminderText = client
    ? buildReturnReminderMessage(
        client.nomeCliente,
        primaryVehicle?.carro || client.veiculoLegado || '',
        lastOsDate,
        settings
      )
    : '';

  const handleConfirmDelete = async () => {
    if (!client) return;
    setDeleting(true);
    try {
      await onDeleteClient(client.idClientes);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-end bg-[#111418]/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={client ? `Cadastro ${client.numero_cadastro} - ${client.nomeCliente}` : 'Detalhes do cliente'}
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-4xl flex-col overflow-hidden border-l border-[#DCE0E6] bg-white text-[#111418] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3.5">
            {client && (
              <div className="flex h-12 min-w-[3rem] shrink-0 flex-col items-center justify-center rounded-lg border border-[#EBD2B0] bg-[#FBF4EB] px-2.5 text-center">
                <span className="text-[9px] font-semibold tracking-wider text-[#9A5B13] uppercase">
                  Nº cad.
                </span>
                <span className="font-mono text-base leading-none font-bold text-[#9A5B13] tabular-nums">
                  {client.numero_cadastro}
                </span>
              </div>
            )}
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold tracking-tight text-[#111418] sm:text-xl">
                {client ? client.nomeCliente : 'Carregando cliente...'}
              </h2>
              {client && (
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#6E7785]">
                  <span className="font-mono tabular-nums">ID original: #{client.idClientes}</span>
                  <span>
                    Cadastro:{' '}
                    <strong className="font-mono font-medium text-[#111418] tabular-nums">
                      {client.dataCadastro ? formatDateBR(client.dataCadastro) : 'Sem data'}
                    </strong>
                  </span>
                  {client.fornecedor === '1' && (
                    <span className="font-medium text-[#9A5B13]">Marcado como fornecedor</span>
                  )}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar cadastro do cliente"
            className="shrink-0 rounded-lg p-1.5 text-[#525B67] transition-colors hover:bg-[#E3E6EC]/60 hover:text-[#111418]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
          {loading && (
            <div className="py-16 text-center text-sm text-[#6E7785]">
              Carregando histórico do cliente...
            </div>
          )}

          {!loading && error && (
            <div className="rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-4 text-xs text-[#B42318]">
              {error}
            </div>
          )}

          {!loading && !error && client && (
            <>
              {/* Quick actions */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {canCreateEdit && canUseEditor && (
                    <button
                      type="button"
                      onClick={() =>
                        onCreateForClient({
                          customerName: client.nomeCliente,
                          customerPhone: primaryPhone,
                          vehicleModel: primaryVehicle?.carro || client.veiculoLegado || '',
                          vehicleColor: primaryVehicle?.cor || '',
                          vehiclePlate: primaryVehicle?.placa || client.placaLegado || '',
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Novo agendamento
                    </button>
                  )}
                  {primaryPhone && (
                    <>
                      <a
                        href={buildWhatsAppUrl(primaryPhone, reminderText)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#B7DFC9] bg-[#E7F3EC] px-3 py-2 text-xs font-medium text-[#0E7A46] transition-colors hover:opacity-90"
                      >
                        <Send className="h-3.5 w-3.5" />
                        WhatsApp retorno
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(
                            reminderText,
                            `Mensagem de retorno para ${client.nomeCliente} copiada`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 py-2 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copiar lembrete
                      </button>
                    </>
                  )}
                </div>

                {canDelete && client.osCount === 0 && !confirmDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E3E6EC] px-2.5 py-2 text-xs font-medium text-[#6E7785] transition-colors hover:border-[#F8C2C2] hover:bg-[#FEE2E2] hover:text-[#B42318]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir cadastro
                  </button>
                )}
              </div>

              {canDelete && confirmDelete && client.osCount === 0 && (
                <div className="flex flex-col gap-3 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3.5 text-xs text-[#B42318] sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold">
                      Confirmar exclusão do cadastro Nº {client.numero_cadastro}?
                    </p>
                    <p className="mt-0.5 opacity-90">
                      Nenhum outro cliente será renumerado. O número{' '}
                      <strong className="font-mono">{client.numero_cadastro}</strong> ficará
                      inativo e o próximo novo cliente receberá{' '}
                      <strong className="font-mono">Nº {nextNumber}</strong>.
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-md border border-[#D4D9E2] bg-white px-3 py-1.5 font-medium text-[#111418]"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={handleConfirmDelete}
                      className="rounded-md bg-[#B42318] px-3 py-1.5 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {deleting ? 'Excluindo...' : 'Sim, excluir'}
                    </button>
                  </div>
                </div>
              )}

              {/* Duplicate alert (preserved intact, never auto-deleted) */}
              {client.duplicateGroups.length > 0 && (
                <div className="rounded-lg border border-[#EBD2B0] bg-[#FBF4EB] p-3.5 text-xs text-[#7E490D]">
                  <p className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#9A5B13]" />
                    Possível cadastro duplicado detectado (mantido intacto)
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {client.duplicateGroups.map((grp) => (
                      <div key={grp.id} className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">
                          {grp.criterionLabel} ({grp.matchDisplay}):
                        </span>
                        {grp.members
                          .filter((m) => m.idClientes !== client.idClientes)
                          .map((m) => (
                            <button
                              key={m.idClientes}
                              type="button"
                              onClick={() => onSwitchClient(m.idClientes)}
                              className="inline-flex items-center gap-1 rounded border border-[#EBD2B0] bg-white px-2 py-0.5 font-medium text-[#111418] hover:border-[#9A5B13]"
                            >
                              <span className="font-mono text-[#9A5B13]">
                                Nº {m.numero_cadastro}
                              </span>
                              <span>{m.nomeCliente}</span>
                              <span className="font-mono text-[10px] text-[#6E7785]">
                                ({m.osCount} OS)
                              </span>
                            </button>
                          ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* KPI Strip */}
              <div
                className={`grid divide-x divide-[#E3E6EC] overflow-hidden rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] ${
                  canViewFinance ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                <div className="p-3.5">
                  <p className="text-[11px] text-[#6E7785]">Ordens de serviço</p>
                  <p className="mt-0.5 font-mono text-xl font-bold text-[#111418] tabular-nums">
                    {client.osCount}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] text-[#6E7785]">Veículos cadastrados</p>
                  <p className="mt-0.5 font-mono text-xl font-bold text-[#111418] tabular-nums">
                    {client.vehicles.length}
                  </p>
                </div>
                {canViewFinance && (
                  <div className="p-3.5">
                    <p className="text-[11px] text-[#6E7785]">Total acumulado</p>
                    <p className="mt-0.5 font-mono text-xl font-bold text-[#0E7A46] tabular-nums">
                      {formatBRL(client.totalSpent)}
                    </p>
                  </div>
                )}
              </div>

              {/* Client Registration Info + Vehicles */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-lg border border-[#E3E6EC] p-4">
                  <h3 className="text-xs font-semibold tracking-wide text-[#6E7785] uppercase">
                    Dados cadastrais
                  </h3>
                  <dl className="mt-3 space-y-2 text-xs">
                    <div className="flex items-start gap-2">
                      <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                      <div>
                        <dt className="text-[#6E7785]">Telefone / Celular</dt>
                        <dd className="font-mono font-medium text-[#111418] tabular-nums">
                          {[client.celular, client.telefone !== client.celular ? client.telefone : '']
                            .filter(Boolean)
                            .join(' · ') || 'Não informado'}
                        </dd>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                      <div>
                        <dt className="text-[#6E7785]">CPF / CNPJ</dt>
                        <dd className="font-mono font-medium text-[#111418] tabular-nums">
                          {client.documento || 'Não informado'}
                          {client.rg ? ` · RG ${client.rg}` : ''}
                        </dd>
                      </div>
                    </div>
                    {client.email && (
                      <div className="flex items-start gap-2">
                        <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                        <div className="min-w-0">
                          <dt className="text-[#6E7785]">E-mail</dt>
                          <dd className="truncate font-medium text-[#111418]">{client.email}</dd>
                        </div>
                      </div>
                    )}
                    {addressLine && (
                      <div className="flex items-start gap-2">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                        <div>
                          <dt className="text-[#6E7785]">Endereço</dt>
                          <dd className="leading-snug text-[#111418]">{addressLine}</dd>
                        </div>
                      </div>
                    )}
                    <div className="flex items-start gap-2">
                      <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                      <div>
                        <dt className="text-[#6E7785]">Data de cadastro</dt>
                        <dd className="font-mono text-[#111418] tabular-nums">
                          {client.dataCadastro ? formatDateBR(client.dataCadastro) : 'Não informada'}
                        </dd>
                      </div>
                    </div>
                    {client.observacoes && (
                      <div className="rounded-md bg-[#FAFBFD] p-2.5 text-[#525B67]">
                        <span className="font-semibold text-[#111418]">Obs.: </span>
                        {client.observacoes}
                      </div>
                    )}
                  </dl>
                </div>

                <div className="rounded-lg border border-[#E3E6EC] p-4">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#6E7785] uppercase">
                    <Car className="h-3.5 w-3.5" />
                    Veículos vinculados ({client.vehicles.length})
                  </h3>
                  {client.vehicles.length === 0 ? (
                    <div className="mt-3 text-xs text-[#6E7785]">
                      {client.veiculoLegado || client.placaLegado ? (
                        <p className="text-[#111418]">
                          Registro no cadastro:{' '}
                          <strong>{client.veiculoLegado || 'Veículo'}</strong>
                          {client.placaLegado && (
                            <span className="ml-1.5 font-mono">{client.placaLegado}</span>
                          )}
                        </p>
                      ) : (
                        <p>Nenhum veículo cadastrado na tabela carros.</p>
                      )}
                    </div>
                  ) : (
                    <ul className="mt-3 divide-y divide-[#ECEFF3] text-xs">
                      {client.vehicles.map((v) => (
                        <li key={v.idCarros} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[#111418]">
                              {[v.montadora, v.carro].filter(Boolean).join(' ') || 'Veículo'}
                            </p>
                            <p className="text-[11px] text-[#6E7785]">
                              {[
                                v.cor,
                                v.anoFabricacao && v.anoModelo
                                  ? `${v.anoFabricacao}/${v.anoModelo}`
                                  : v.anoModelo || v.anoFabricacao,
                                v.tipo,
                                v.bancoCouro === 'Sim' ? 'Couro' : '',
                              ]
                                .filter(Boolean)
                                .join(' · ') || `ID carro #${v.idCarros}`}
                            </p>
                          </div>
                          {v.placa && (
                            <span className="shrink-0 rounded border border-[#DCE0E6] bg-[#FAFBFD] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                              {v.placa}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Dedicated OS History Table */}
              <div className="overflow-hidden rounded-xl border border-[#E3E6EC]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E3E6EC] bg-[#FAFBFD] px-4 py-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#111418]">
                      Histórico de ordens de serviço ({client.orders.length})
                    </h3>
                    <p className="text-[11px] text-[#6E7785]">
                      Vínculo preservado via os.clientes_id = {client.idClientes}. Clique em qualquer OS para abrir os detalhes completos.
                    </p>
                  </div>
                </div>

                {client.orders.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-[#6E7785]">
                    Este cliente ainda não possui ordens de serviço registradas. Seu número de
                    cadastro (<strong className="font-mono text-[#111418]">Nº {client.numero_cadastro}</strong>)
                    está reservado e pronto para o primeiro atendimento.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] font-medium text-[#6E7785]">
                          <th className="px-3.5 py-2.5 font-medium">Nº OS</th>
                          <th className="px-3.5 py-2.5 font-medium">Abertura</th>
                          <th className="px-3.5 py-2.5 font-medium">Veículo / Placa</th>
                          <th className="px-3.5 py-2.5 font-medium">Serviços realizados</th>
                          {canViewFinance && (
                            <th className="px-3.5 py-2.5 text-right font-medium">Valor total</th>
                          )}
                          <th className="px-3.5 py-2.5 font-medium">Status</th>
                          {canViewOs && <th className="px-2 py-2.5" aria-label="Abrir" />}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECEFF3]">
                        {client.orders.map((ord) => (
                          <tr
                            key={ord.idOs}
                            onClick={() => canViewOs && onSelectOs(ord.idOs)}
                            className={`transition-colors ${
                              canViewOs ? 'cursor-pointer hover:bg-[#FAFBFD]' : ''
                            }`}
                          >
                            <td className="whitespace-nowrap px-3.5 py-3 font-mono tabular-nums">
                              <div className="font-bold text-[#9A5B13]">
                                OS {String(ord.numero_os ?? ord.idOs).padStart(2, '0')}
                              </div>
                              <div className="text-[10px] text-[#8A94A3]">ID #{ord.idOs}</div>
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#111418] tabular-nums">
                              {ord.dataInicial ? formatDateBR(ord.dataInicial) : '—'}
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="font-medium text-[#111418]">
                                {ord.veiculo || 'Não informado'}
                              </div>
                              {ord.placa && (
                                <div className="font-mono text-[11px] text-[#6E7785] tabular-nums">
                                  {ord.placa}
                                </div>
                              )}
                            </td>
                            <td className="max-w-[240px] px-3.5 py-3 text-[#525B67]">
                              {ord.servicosResumo.length === 0 ? (
                                <span className="text-[#8A94A3]">—</span>
                              ) : (
                                <p className="line-clamp-2 leading-snug">
                                  {ord.servicosResumo.join(' · ')}
                                </p>
                              )}
                            </td>
                            {canViewFinance && (
                              <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono font-semibold text-[#111418] tabular-nums">
                                {formatBRL(ord.valorTotal)}
                              </td>
                            )}
                            <td className="whitespace-nowrap px-3.5 py-3">
                              <span
                                className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${getStatusBadge(
                                  ord.status
                                )}`}
                              >
                                {ord.status}
                              </span>
                            </td>
                            {canViewOs && (
                              <td className="px-2 py-3 text-right text-[#6E7785]">
                                <ChevronRight className="h-4 w-4" />
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

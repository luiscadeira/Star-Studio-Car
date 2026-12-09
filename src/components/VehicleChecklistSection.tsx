import { FuelLevel } from '../types';
import {
  BELONGINGS_PRESETS,
  DELIVERY_CHECKLIST_ITEMS,
  FUEL_LEVEL_OPTIONS,
} from '../data/defaults';
import { Check, ClipboardList } from 'lucide-react';

interface VehicleChecklistSectionProps {
  vehicleKm: string;
  fuelLevel: FuelLevel;
  belongings: string[];
  deliveryChecklist: string[];
  onChangeKm: (km: string) => void;
  onChangeFuel: (fuel: FuelLevel) => void;
  onChangeBelongings: (items: string[]) => void;
  onChangeDeliveryChecklist: (items: string[]) => void;
}

export function VehicleChecklistSection({
  vehicleKm,
  fuelLevel,
  belongings,
  deliveryChecklist,
  onChangeKm,
  onChangeFuel,
  onChangeBelongings,
  onChangeDeliveryChecklist,
}: VehicleChecklistSectionProps) {
  const toggleBelonging = (item: string) => {
    const next = belongings.includes(item)
      ? belongings.filter((i) => i !== item)
      : [...belongings, item];
    onChangeBelongings(next);
  };

  const toggleDelivery = (item: string) => {
    const next = deliveryChecklist.includes(item)
      ? deliveryChecklist.filter((i) => i !== item)
      : [...deliveryChecklist, item];
    onChangeDeliveryChecklist(next);
  };

  const handleToggleAllDelivery = () => {
    if (deliveryChecklist.length === DELIVERY_CHECKLIST_ITEMS.length) {
      onChangeDeliveryChecklist([]);
    } else {
      onChangeDeliveryChecklist([...DELIVERY_CHECKLIST_ITEMS]);
    }
  };

  const formatKmInput = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 7);
    if (!digits) return '';
    return Number.parseInt(digits, 10).toLocaleString('pt-BR');
  };

  return (
    <div className="space-y-5">
      {/* KM & Fuel */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end">
        <div className="sm:col-span-4">
          <label
            htmlFor="vehicle-km"
            className="mb-1.5 block text-xs font-medium text-[#525B67]"
          >
            Quilometragem (km)
          </label>
          <input
            id="vehicle-km"
            type="text"
            inputMode="numeric"
            value={vehicleKm}
            onChange={(e) => onChangeKm(formatKmInput(e.target.value))}
            placeholder="Ex.: 84.500"
            className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="sm:col-span-8">
          <span className="mb-1.5 block text-xs font-medium text-[#525B67]">
            Nível de combustível
          </span>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#F0F2F5] p-1 sm:grid-cols-6">
            {FUEL_LEVEL_OPTIONS.map((opt) => (
              <button
                key={opt.value || 'empty'}
                type="button"
                onClick={() => onChangeFuel(opt.value)}
                className={`whitespace-nowrap rounded-md px-1.5 py-1.5 text-xs font-medium transition-colors ${
                  fuelLevel === opt.value
                    ? 'bg-white text-[#111418] shadow-xs'
                    : 'text-[#525B67] hover:text-[#111418]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Pertences no veículo */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#525B67]">
            Pertences deixados no interior ({belongings.length})
          </span>
          {belongings.length > 0 && (
            <button
              type="button"
              onClick={() => onChangeBelongings([])}
              className="text-[11px] font-medium text-[#525B67] hover:text-[#111418] hover:underline"
            >
              Limpar
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {BELONGINGS_PRESETS.map((item) => {
            const active = belongings.includes(item);
            return (
              <button
                key={item}
                type="button"
                onClick={() => toggleBelonging(item)}
                className={`inline-flex whitespace-nowrap items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[#111418] bg-[#111418] text-white'
                    : 'border-[#DCE0E6] bg-[#FAFBFD] text-[#525B67] hover:border-[#BFC6D1] hover:text-[#111418]'
                }`}
              >
                {active && <Check className="h-3 w-3" aria-hidden="true" />}
                <span>{item}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Conferência final de entrega */}
      <div className="border-t border-[#ECEFF3] pt-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111418]">
            <ClipboardList className="h-3.5 w-3.5 text-[#0E7A46]" aria-hidden="true" />
            <span>Conferência final de entrega</span>
            <span className="font-mono font-normal text-[#6E7785] tabular-nums">
              · {deliveryChecklist.length}/{DELIVERY_CHECKLIST_ITEMS.length}
            </span>
          </span>
          <button
            type="button"
            onClick={handleToggleAllDelivery}
            className="text-xs font-medium text-[#0E7A46] hover:underline"
          >
            {deliveryChecklist.length === DELIVERY_CHECKLIST_ITEMS.length
              ? 'Desmarcar tudo'
              : 'Marcar tudo'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {DELIVERY_CHECKLIST_ITEMS.map((item) => {
            const checked = deliveryChecklist.includes(item);
            return (
              <label
                key={item}
                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors select-none ${
                  checked
                    ? 'border-[#B7DFCA] bg-[#F2F9F5] text-[#111418]'
                    : 'border-[#E3E6EC] bg-[#FAFBFD] text-[#525B67] hover:border-[#CBD2DC]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleDelivery(item)}
                  className="h-3.5 w-3.5 shrink-0 rounded border-[#C6CCD5] accent-[#0E7A46]"
                />
                <span className={checked ? 'font-medium text-[#111418]' : ''}>{item}</span>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}

import { DamageType, VehicleZoneId, ZoneDamageMark } from '../types';
import { DAMAGE_TYPE_META, VEHICLE_ZONE_LABELS } from '../data/defaults';
import { X } from 'lucide-react';

interface VehicleInspectionDiagramProps {
  marks: ZoneDamageMark[];
  activeTool?: DamageType;
  onSelectTool?: (tool: DamageType) => void;
  onToggleZone?: (zone: VehicleZoneId) => void;
  onRemoveMark?: (zone: VehicleZoneId) => void;
  readOnly?: boolean;
}

const ZONE_CENTERS: Record<VehicleZoneId, { x: number; y: number }> = {
  parachoque_dianteiro: { x: 120, y: 24 },
  capo: { x: 120, y: 74 },
  parabrisa: { x: 120, y: 128 },
  teto: { x: 120, y: 196 },
  vidro_traseiro: { x: 120, y: 256 },
  porta_malas: { x: 120, y: 294 },
  parachoque_traseiro: { x: 120, y: 326 },
  lateral_esquerda: { x: 46, y: 182 },
  lateral_direita: { x: 194, y: 182 },
  roda_dianteira_esq: { x: 26, y: 92 },
  roda_dianteira_dir: { x: 214, y: 92 },
  roda_traseira_esq: { x: 26, y: 266 },
  roda_traseira_dir: { x: 214, y: 266 },
};

const TOOLS: DamageType[] = ['risco', 'amassado', 'ralado', 'trincado'];

export function VehicleInspectionDiagram({
  marks,
  activeTool = 'risco',
  onSelectTool,
  onToggleZone,
  onRemoveMark,
  readOnly = false,
}: VehicleInspectionDiagramProps) {
  const getMark = (zone: VehicleZoneId) => marks.find((m) => m.zone === zone);

  const zoneFill = (zone: VehicleZoneId, defaultFill: string) => {
    const mark = getMark(zone);
    if (!mark) return defaultFill;
    return DAMAGE_TYPE_META[mark.type].bg;
  };

  const zoneStroke = (zone: VehicleZoneId, defaultStroke = '#9AA3AF') => {
    const mark = getMark(zone);
    if (!mark) return defaultStroke;
    return DAMAGE_TYPE_META[mark.type].color;
  };

  const interactiveClass = readOnly
    ? ''
    : 'cursor-pointer transition-opacity duration-150 hover:opacity-80';

  const handleZoneClick = (zone: VehicleZoneId) => {
    if (!readOnly && onToggleZone) {
      onToggleZone(zone);
    }
  };

  return (
    <div className={readOnly ? 'flex items-center gap-4' : 'space-y-4'}>
      {!readOnly && onSelectTool && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#525B67]">
            Tipo de avaria para marcar no desenho:
          </span>
          <div className="inline-flex items-center gap-1 rounded-lg bg-[#F0F2F5] p-1">
            {TOOLS.map((tool) => {
              const meta = DAMAGE_TYPE_META[tool];
              const isActive = activeTool === tool;
              return (
                <button
                  key={tool}
                  type="button"
                  onClick={() => onSelectTool(tool)}
                  className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-white text-[#111418] shadow-xs'
                      : 'text-[#525B67] hover:text-[#111418]'
                  }`}
                >
                  <span
                    className="mr-1.5 inline-block h-2 w-2 rounded-xs align-middle"
                    style={{ backgroundColor: meta.color }}
                    aria-hidden="true"
                  />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div
        className={
          readOnly
            ? 'flex w-full items-start gap-4'
            : 'grid grid-cols-1 gap-5 sm:grid-cols-[200px_1fr] sm:items-start'
        }
      >
        <div
          className={
            readOnly
              ? 'w-28 shrink-0'
              : 'mx-auto w-48 shrink-0 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-2.5'
          }
        >
          <svg
            viewBox="0 0 240 352"
            className="inspection-diagram-svg h-auto w-full select-none"
            role="img"
            aria-label="Diagrama superior do veículo para marcação de vistoria"
          >
            {/* Front / Rear orientation hints */}
            {!readOnly && (
              <>
                <text
                  x="120"
                  y="10"
                  textAnchor="middle"
                  fontSize="8.5"
                  fill="#6E7785"
                  fontFamily="DM Sans, sans-serif"
                >
                  Frente
                </text>
                <text
                  x="120"
                  y="349"
                  textAnchor="middle"
                  fontSize="8.5"
                  fill="#6E7785"
                  fontFamily="DM Sans, sans-serif"
                >
                  Traseira
                </text>
              </>
            )}

            {/* Wheels */}
            {(
              [
                ['roda_dianteira_esq', 14, 68, 22, 48],
                ['roda_dianteira_dir', 204, 68, 22, 48],
                ['roda_traseira_esq', 14, 242, 22, 48],
                ['roda_traseira_dir', 204, 242, 22, 48],
              ] as [VehicleZoneId, number, number, number, number][]
            ).map(([zone, x, y, w, h]) => (
              <rect
                key={zone}
                x={x}
                y={y}
                width={w}
                height={h}
                rx="6"
                fill={zoneFill(zone, '#E5E8EE')}
                stroke={zoneStroke(zone, '#6E7785')}
                strokeWidth={getMark(zone) ? 2 : 1.2}
                className={interactiveClass}
                onClick={() => handleZoneClick(zone)}
              >
                <title>{VEHICLE_ZONE_LABELS[zone]}</title>
              </rect>
            ))}

            {/* Side Mirrors (non-clickable visual cue) */}
            <path d="M36 122 L20 128 L22 138 L38 135 Z" fill="#FFFFFF" stroke="#9AA3AF" strokeWidth="1" />
            <path d="M204 122 L220 128 L218 138 L202 135 Z" fill="#FFFFFF" stroke="#9AA3AF" strokeWidth="1" />

            {/* Outer body silhouette shadow backdrop */}
            <path
              d="M52 24 C80 14, 160 14, 188 24 C200 30, 204 48, 204 72 L204 282 C204 308, 198 326, 184 332 C158 340, 82 340, 56 332 C42 326, 36 308, 36 282 L36 72 C36 48, 40 30, 52 24 Z"
              fill="#FFFFFF"
              stroke="#475467"
              strokeWidth="1.5"
            />

            {/* Front Bumper */}
            <path
              d="M52 25 C80 15, 160 15, 188 25 C195 29, 199 36, 200 42 L40 42 C41 36, 45 29, 52 25 Z"
              fill={zoneFill('parachoque_dianteiro', '#F4F6F9')}
              stroke={zoneStroke('parachoque_dianteiro')}
              strokeWidth={getMark('parachoque_dianteiro') ? 2 : 1.1}
              className={interactiveClass}
              onClick={() => handleZoneClick('parachoque_dianteiro')}
            >
              <title>{VEHICLE_ZONE_LABELS.parachoque_dianteiro}</title>
            </path>

            {/* Hood / Capô */}
            <path
              d="M56 42 L184 42 L176 108 L64 108 Z"
              fill={zoneFill('capo', '#FFFFFF')}
              stroke={zoneStroke('capo')}
              strokeWidth={getMark('capo') ? 2 : 1.1}
              className={interactiveClass}
              onClick={() => handleZoneClick('capo')}
            >
              <title>{VEHICLE_ZONE_LABELS.capo}</title>
            </path>

            {/* Left side / Lateral esquerda */}
            <path
              d="M40 42 L56 42 L64 108 L66 150 L66 238 L60 278 L54 312 L40 312 C37 302, 36 290, 36 278 L36 72 C36 58, 38 48, 40 42 Z"
              fill={zoneFill('lateral_esquerda', '#F8F9FB')}
              stroke={zoneStroke('lateral_esquerda')}
              strokeWidth={getMark('lateral_esquerda') ? 2 : 1.1}
              className={interactiveClass}
              onClick={() => handleZoneClick('lateral_esquerda')}
            >
              <title>{VEHICLE_ZONE_LABELS.lateral_esquerda}</title>
            </path>

            {/* Right side / Lateral direita */}
            <path
              d="M200 42 L184 42 L176 108 L174 150 L174 238 L180 278 L186 312 L200 312 C203 302, 204 290, 204 278 L204 72 C204 58, 202 48, 200 42 Z"
              fill={zoneFill('lateral_direita', '#F8F9FB')}
              stroke={zoneStroke('lateral_direita')}
              strokeWidth={getMark('lateral_direita') ? 2 : 1.1}
              className={interactiveClass}
              onClick={() => handleZoneClick('lateral_direita')}
            >
              <title>{VEHICLE_ZONE_LABELS.lateral_direita}</title>
            </path>

            {/* Windshield / Para-brisa */}
            <path
              d="M64 108 L176 108 L168 150 L72 150 Z"
              fill={zoneFill('parabrisa', '#E9EEF5')}
              stroke={zoneStroke('parabrisa', '#7A8699')}
              strokeWidth={getMark('parabrisa') ? 2 : 1.1}
              className={interactiveClass}
              onClick={() => handleZoneClick('parabrisa')}
            >
              <title>{VEHICLE_ZONE_LABELS.parabrisa}</title>
            </path>

            {/* Roof / Teto */}
            <rect
              x="72"
              y="150"
              width="96"
              height="88"
              rx="4"
              fill={zoneFill('teto', '#FFFFFF')}
              stroke={zoneStroke('teto')}
              strokeWidth={getMark('teto') ? 2 : 1.1}
              className={interactiveClass}
              onClick={() => handleZoneClick('teto')}
            >
              <title>{VEHICLE_ZONE_LABELS.teto}</title>
            </rect>

            {/* Rear Glass / Vidro traseiro */}
            <path
              d="M72 238 L168 238 L176 276 L64 276 Z"
              fill={zoneFill('vidro_traseiro', '#E9EEF5')}
              stroke={zoneStroke('vidro_traseiro', '#7A8699')}
              strokeWidth={getMark('vidro_traseiro') ? 2 : 1.1}
              className={interactiveClass}
              onClick={() => handleZoneClick('vidro_traseiro')}
            >
              <title>{VEHICLE_ZONE_LABELS.vidro_traseiro}</title>
            </path>

            {/* Trunk / Porta-malas */}
            <path
              d="M64 276 L176 276 L184 312 L56 312 Z"
              fill={zoneFill('porta_malas', '#FFFFFF')}
              stroke={zoneStroke('porta_malas')}
              strokeWidth={getMark('porta_malas') ? 2 : 1.1}
              className={interactiveClass}
              onClick={() => handleZoneClick('porta_malas')}
            >
              <title>{VEHICLE_ZONE_LABELS.porta_malas}</title>
            </path>

            {/* Rear Bumper */}
            <path
              d="M42 312 L198 312 C196 322, 191 329, 183 332 C157 340, 83 340, 57 332 C49 329, 44 322, 42 312 Z"
              fill={zoneFill('parachoque_traseiro', '#F4F6F9')}
              stroke={zoneStroke('parachoque_traseiro')}
              strokeWidth={getMark('parachoque_traseiro') ? 2 : 1.1}
              className={interactiveClass}
              onClick={() => handleZoneClick('parachoque_traseiro')}
            >
              <title>{VEHICLE_ZONE_LABELS.parachoque_traseiro}</title>
            </path>

            {/* Subtle door split indicators */}
            <line x1="38" y1="194" x2="64" y2="194" stroke="#CBD2DC" strokeWidth="0.9" pointerEvents="none" />
            <line x1="176" y1="194" x2="202" y2="194" stroke="#CBD2DC" strokeWidth="0.9" pointerEvents="none" />

            {/* Damage letter pins */}
            {marks.map((mark) => {
              const center = ZONE_CENTERS[mark.zone];
              const meta = DAMAGE_TYPE_META[mark.type];
              return (
                <g key={mark.zone} pointerEvents="none">
                  <circle
                    cx={center.x}
                    cy={center.y}
                    r={readOnly ? 10 : 9.5}
                    fill={meta.color}
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                  <text
                    x={center.x}
                    y={center.y + 3}
                    textAnchor="middle"
                    fontSize={meta.short.length > 1 ? '6.8' : '8.2'}
                    fontWeight="700"
                    fill="#FFFFFF"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {meta.short}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Marked points summary */}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center justify-between border-b border-[#E3E6EC] pb-1.5">
            <span className="text-xs font-medium text-[#111418]">
              Pontos marcados ({marks.length})
            </span>
            {!readOnly && marks.length === 0 && (
              <span className="text-xs text-[#6E7785]">Toque em uma área do carro</span>
            )}
          </div>

          {marks.length === 0 ? (
            <p className="py-2 text-xs leading-relaxed text-[#6E7785]">
              {readOnly
                ? 'Nenhuma avaria marcada no diagrama.'
                : 'Clique diretamente sobre o capô, laterais, para-choques, vidros ou rodas para registrar a posição exata de cada avaria.'}
            </p>
          ) : (
            <ul className="divide-y divide-[#ECEFF3]">
              {marks.map((mark) => {
                const meta = DAMAGE_TYPE_META[mark.type];
                return (
                  <li
                    key={mark.zone}
                    className="flex items-center justify-between gap-2 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm font-mono text-[10px] font-semibold text-white"
                        style={{ backgroundColor: meta.color }}
                      >
                        {meta.short}
                      </span>
                      <span className="truncate font-medium text-[#111418]">
                        {VEHICLE_ZONE_LABELS[mark.zone]}
                      </span>
                      <span className="text-[#6E7785]" aria-hidden="true">
                        ·
                      </span>
                      <span className="shrink-0 text-[#525B67]">{meta.label}</span>
                    </div>
                    {!readOnly && onRemoveMark && (
                      <button
                        type="button"
                        onClick={() => onRemoveMark(mark.zone)}
                        aria-label={`Remover marcação de ${VEHICLE_ZONE_LABELS[mark.zone]}`}
                        className="rounded p-1 text-[#6E7785] transition-colors hover:bg-[#F0F2F5] hover:text-[#111418]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {!readOnly && (
            <p className="pt-1 text-[11px] leading-relaxed text-[#6E7785]">
              Legenda: <span className="font-mono font-medium text-[#B45309]">R</span> Risco ·{' '}
              <span className="font-mono font-medium text-[#B91C1C]">A</span> Amassado ·{' '}
              <span className="font-mono font-medium text-[#4338CA]">RL</span> Ralado ·{' '}
              <span className="font-mono font-medium text-[#0F766E]">T</span> Trincado
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { generatePixQrDataUrl } from '../utils/pix';
import { BrandMark } from './BrandMark';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Monitor,
  MoreVertical,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'header-mobile' | 'settings';
  studioName?: string;
  logoDataUrl?: string;
  onInstalled?: () => void;
  onCopyLink?: (url: string) => void;
}

type GuideTab = 'desktop' | 'android' | 'ios';

function getAppInstallUrl(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}/`;
}

export function PWAInstallButton({
  variant = 'sidebar',
  studioName = 'STAR STUDIO CAR',
  logoDataUrl,
  onInstalled,
  onCopyLink,
}: PWAInstallButtonProps) {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isInIframe,
    isInAppBrowser,
    isDevPreviewHost,
    install,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [activeTab, setActiveTab] = useState<GuideTab>('android');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const appUrl = getAppInstallUrl();
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const shortLabel =
    studioName.trim().length > 12 ? 'Star Studio' : studioName.trim() || 'Star Studio';

  useEffect(() => {
    if (isIOS) {
      setActiveTab('ios');
    } else if (typeof navigator !== 'undefined' && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) {
      setActiveTab('desktop');
    }
  }, [isIOS]);

  useEffect(() => {
    if (!showGuide || !appUrl) return;
    let active = true;
    generatePixQrDataUrl(appUrl, 168)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [showGuide, appUrl]);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  if (isInstalled) {
    if (variant === 'settings') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0E7A46]">
          <Check className="h-3.5 w-3.5" />
          Aplicativo já instalado neste dispositivo
        </span>
      );
    }
    return null;
  }

  const handlePrimaryInstall = async () => {
    const ok = await install();
    if (ok) {
      setShowGuide(false);
      onInstalled?.();
    }
  };

  const handleTriggerClick = async () => {
    if (isInstallable && variant !== 'settings') {
      const ok = await install();
      if (ok) {
        onInstalled?.();
        return;
      }
    }
    setShowGuide(true);
  };

  const handleShareUrl = async () => {
    if (!appUrl || !canNativeShare) return;
    try {
      await navigator.share({
        title: studioName,
        text: `Abrir ${studioName} no celular`,
        url: appUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleCopyUrl = async () => {
    if (!appUrl) return;
    if (onCopyLink) {
      onCopyLink(appUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      return;
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(appUrl);
      } else {
        const area = document.createElement('textarea');
        area.value = appUrl;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const modal =
    showGuide && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-[#111418]/55 p-4 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-guide-title"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between gap-3 border-b border-[#ECEFF3] px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#111418] p-1.5">
                    <BrandMark
                      src={logoDataUrl}
                      alt={`Ícone ${studioName}`}
                      className="h-full w-full"
                    />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id="pwa-guide-title"
                      className="truncate font-display text-sm font-bold text-[#111418]"
                    >
                      Salvar app no celular
                    </h3>
                    <p className="truncate text-xs text-[#6E7785]">
                      Abre em tela cheia e funciona mesmo offline
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Fechar"
                  className="shrink-0 rounded-lg p-1.5 text-[#525B67] transition-colors hover:bg-[#F0F2F5]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Body */}
              <div className="space-y-4 overflow-y-auto p-5">
                {isInstallable && (
                  <button
                    type="button"
                    onClick={handlePrimaryInstall}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#111418] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
                  >
                    <Download className="h-4 w-4" />
                    Instalar aplicativo agora (1 toque)
                  </button>
                )}

                {isInAppBrowser && (
                  <div className="rounded-lg border border-[#E9D4BA] bg-[#FBF4EB] p-3 text-xs leading-relaxed text-[#7E490D]">
                    Você abriu dentro do navegador do WhatsApp/Instagram, que bloqueia a instalação.
                    Toque nos três pontinhos e escolha{' '}
                    <strong className="text-[#111418]">
                      Abrir no {isIOS ? 'Safari' : 'Chrome'}
                    </strong>
                    .
                  </div>
                )}

                {(isInIframe || isDevPreviewHost) && appUrl && (
                  <div className="space-y-2 rounded-lg border border-[#E9D4BA] bg-[#FBF4EB] p-3 text-xs leading-relaxed text-[#7E490D]">
                    <p>
                      {isInIframe
                        ? 'O navegador bloqueia a instalação dentro da janela de prévia. Abra o link direto no navegador do celular (ou publique o app para ter um link fixo):'
                        : 'Este é o endereço de prévia/edição. Para salvar de forma permanente no celular sem pedir login toda hora, use o link publicado/compartilhado do app.'}
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href={appUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-[#111418] underline decoration-[#9A5B13]/60 underline-offset-2 hover:text-[#9A5B13]"
                      >
                        Abrir link em nova aba
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      {canNativeShare && (
                        <button
                          type="button"
                          onClick={handleShareUrl}
                          className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#111418] underline decoration-[#9A5B13]/60 underline-offset-2 hover:text-[#9A5B13]"
                        >
                          <Share className="h-3 w-3" />
                          Enviar link
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Segmented tabs: Desktop / Android / iPhone */}
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#F0F2F5] p-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab('desktop')}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        activeTab === 'desktop'
                          ? 'bg-white text-[#111418] shadow-xs'
                          : 'text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      Desktop / PC
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('android')}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        activeTab === 'android'
                          ? 'bg-white text-[#111418] shadow-xs'
                          : 'text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      Android
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('ios')}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        activeTab === 'ios'
                          ? 'bg-white text-[#111418] shadow-xs'
                          : 'text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      iPhone
                    </button>
                  </div>

                  {activeTab === 'desktop' ? (
                    <ol className="space-y-2.5 text-xs leading-relaxed text-[#3B424D]">
                      <li className="flex gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F0F2F5] font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                          1
                        </span>
                        <span>
                          Abra o mesmo endereço no <strong className="text-[#111418]">Google Chrome</strong> ou{' '}
                          <strong className="text-[#111418]">Microsoft Edge</strong> do computador (Windows ou Mac).
                        </span>
                      </li>
                      <li className="flex gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F0F2F5] font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                          2
                        </span>
                        <span>
                          Clique no ícone <strong className="text-[#111418]">Instalar</strong> na barra de endereço (canto direito) ou abra o menu →{' '}
                          <strong className="text-[#111418]">Transmitir, salvar e compartilhar → Instalar página como app</strong>.
                        </span>
                      </li>
                      <li className="flex gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F0F2F5] font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                          3
                        </span>
                        <span>
                          Todos os clientes, veículos, orçamentos, agenda e OS no Desktop acessam em tempo real o mesmo banco de dados do celular.
                        </span>
                      </li>
                    </ol>
                  ) : activeTab === 'android' ? (
                    <ol className="space-y-2.5 text-xs leading-relaxed text-[#3B424D]">
                      <li className="flex gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F0F2F5] font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                          1
                        </span>
                        <span>
                          Abra o link do app no <strong className="text-[#111418]">Chrome</strong>{' '}
                          (ou Edge / Samsung Internet).
                        </span>
                      </li>
                      <li className="flex gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F0F2F5] font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                          2
                        </span>
                        <span>
                          Toque no menu{' '}
                          <span className="inline-flex items-center rounded border border-[#DCE0E6] bg-[#FAFBFD] px-1 py-0.5 align-middle text-[#111418]">
                            <MoreVertical className="h-3 w-3" />
                          </span>{' '}
                          no canto superior direito.
                        </span>
                      </li>
                      <li className="flex gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F0F2F5] font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                          3
                        </span>
                        <span>
                          Escolha{' '}
                          <strong className="text-[#111418]">Adicionar à tela inicial</strong> →{' '}
                          <strong className="text-[#111418]">Instalar</strong>. Se o Chrome exibir{' '}
                          <em>“Não é possível instalar o app”</em> no link de prévia, toque em{' '}
                          <strong className="text-[#111418]">Criar atalho</strong> logo abaixo (para
                          instalar em tela cheia como app nativo, publique o app em um endereço
                          público).
                        </span>
                      </li>
                    </ol>
                  ) : (
                    <ol className="space-y-2.5 text-xs leading-relaxed text-[#3B424D]">
                      <li className="flex gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F0F2F5] font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                          1
                        </span>
                        <span>
                          Abra o link do app no <strong className="text-[#111418]">Safari</strong>{' '}
                          (navegador padrão do iPhone).
                        </span>
                      </li>
                      <li className="flex gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F0F2F5] font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                          2
                        </span>
                        <span>
                          Toque em{' '}
                          <span className="inline-flex items-center gap-0.5 rounded border border-[#DCE0E6] bg-[#FAFBFD] px-1.5 py-0.5 align-middle font-medium text-[#111418]">
                            <Share className="h-3 w-3" /> Compartilhar
                          </span>{' '}
                          na barra inferior.
                        </span>
                      </li>
                      <li className="flex gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F0F2F5] font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                          3
                        </span>
                        <span>
                          Role e toque em{' '}
                          <strong className="text-[#111418]">Adicionar à Tela de Início</strong> e
                          depois em <strong className="text-[#111418]">Adicionar</strong>.
                        </span>
                      </li>
                    </ol>
                  )}
                </div>

                {/* QR Code + Home screen icon preview */}
                {appUrl && (
                  <div className="grid grid-cols-[1fr_auto] items-center gap-4 rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-3.5">
                    <div className="min-w-0 space-y-2">
                      <p className="text-xs font-semibold text-[#111418]">
                        Abrir direto pelo QR Code
                      </p>
                      <p className="text-[11px] leading-snug text-[#6E7785]">
                        Aponte a câmera do celular para abrir o painel e salvar o ícone{' '}
                        <strong className="text-[#111418]">{shortLabel}</strong> na tela inicial.
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={handleCopyUrl}
                          className="inline-flex whitespace-nowrap items-center gap-1 rounded-md border border-[#D4D9E2] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111418] transition-colors hover:bg-[#F0F2F5]"
                        >
                          {copied ? (
                            <>
                              <Check className="h-3 w-3 text-[#0E7A46]" />
                              Link copiado
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copiar link
                            </>
                          )}
                        </button>
                        <a
                          href={appUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex whitespace-nowrap items-center gap-1 rounded-md border border-[#D4D9E2] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#525B67] transition-colors hover:bg-[#F0F2F5] hover:text-[#111418]"
                        >
                          Abrir aba
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>

                    {qrDataUrl ? (
                      <div className="keep-light-surface shrink-0 rounded-lg border border-[#E3E6EC] bg-white p-1.5">
                        <img
                          src={qrDataUrl}
                          alt={`QR Code para abrir ${studioName} no celular`}
                          className="h-24 w-24"
                        />
                      </div>
                    ) : (
                      <div className="flex h-[108px] w-[108px] shrink-0 flex-col items-center justify-center rounded-lg border border-[#E3E6EC] bg-white p-2">
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#111418] p-1.5">
                          <BrandMark src={logoDataUrl} alt={shortLabel} className="h-full w-full" />
                        </div>
                        <span className="mt-1.5 max-w-full truncate text-[10px] font-medium text-[#111418]">
                          {shortLabel}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-[#6E7785]">
                  Banco compartilhado: clientes, veículos, orçamentos, OS, agenda e configurações ficam sincronizados no banco central entre{' '}
                  <strong className="text-[#111418]">Celular (App)</strong> e{' '}
                  <strong className="text-[#111418]">Desktop</strong>.
                </p>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between gap-2 border-t border-[#ECEFF3] bg-[#FAFBFD] px-5 py-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#111418] p-1">
                    <BrandMark src={logoDataUrl} alt={shortLabel} className="h-full w-full" />
                  </div>
                  <span className="text-[11px] font-medium text-[#525B67]">
                    Ícone: <strong className="text-[#111418]">{shortLabel}</strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="rounded-lg bg-[#111418] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#232932]"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {variant === 'sidebar' && (
        <button
          type="button"
          onClick={handleTriggerClick}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 py-2 text-xs font-semibold text-[#111418] transition-colors hover:border-[#9A5B13]/50 hover:bg-[#FBF4EB]"
        >
          <Monitor className="h-3.5 w-3.5 shrink-0 text-[#9A5B13]" />
          <span className="whitespace-nowrap">App Celular &amp; Desktop</span>
        </button>
      )}

      {variant === 'header-mobile' && (
        <button
          type="button"
          onClick={handleTriggerClick}
          title="Instalar no celular ou Desktop"
          aria-label="Instalar no celular ou Desktop"
          className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#E3E6EC] bg-white text-[#9A5B13] transition-colors hover:border-[#9A5B13]/50 hover:bg-[#FBF4EB] lg:hidden"
        >
          <Smartphone className="h-4 w-4" />
        </button>
      )}

      {variant === 'settings' && (
        <div className="flex flex-wrap items-center gap-2">
          {isInstallable && (
            <button
              type="button"
              onClick={handlePrimaryInstall}
              className="inline-flex whitespace-nowrap shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#232932]"
            >
              <Download className="h-3.5 w-3.5" />
              Instalar agora
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            className={`inline-flex whitespace-nowrap shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
              isInstallable
                ? 'border border-[#D4D9E2] bg-white text-[#111418] hover:bg-[#F3F5F8]'
                : 'bg-[#111418] text-white hover:bg-[#232932]'
            }`}
          >
            <Monitor className="h-3.5 w-3.5" />
            Celular &amp; Desktop / QR Code
          </button>
        </div>
      )}

      {modal}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-lg border border-[#E9C99E] bg-[#FBF4EB] px-3.5 py-2 text-xs font-medium text-[#7E490D] shadow-md"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#9A5B13]" aria-hidden="true" />
      <span>Modo offline · Seus dados continuam salvos localmente.</span>
    </div>
  );
}

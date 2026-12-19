import { useState } from 'react';
import {
  type AuthUserProfile,
  bootstrapFirstAdmin,
  loginWithEmailPassword,
} from '../utils/authApi';
import { BrandMark } from './BrandMark';
import { AlertCircle, Eye, EyeOff, Lock, Mail, Moon, ShieldCheck, Sun, User } from 'lucide-react';

interface LoginViewProps {
  studioName: string;
  logoSrc?: string;
  isDark: boolean;
  needsInitialSetup?: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (user: AuthUserProfile) => void;
  onOpenClientArea?: () => void;
  onOpenPublicSite?: () => void;
}

export function LoginView({
  studioName,
  logoSrc,
  isDark,
  needsInitialSetup = false,
  onToggleDarkMode,
  onAuthenticated,
  onOpenClientArea,
  onOpenPublicSite,
}: LoginViewProps) {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (needsInitialSetup) {
      if (nome.trim().length < 2) {
        setError('Informe o nome do administrador (mínimo 2 caracteres).');
        return;
      }
      if (!email.trim() || !email.includes('@')) {
        setError('Informe um e-mail válido.');
        return;
      }
      if (password.length < 8) {
        setError('A senha inicial deve ter pelo menos 8 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setError('As senhas não conferem.');
        return;
      }
      setSubmitting(true);
      try {
        const session = await bootstrapFirstAdmin(nome, email, password);
        onAuthenticated(session.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao criar administrador inicial.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!email.trim() || !password) {
      setError('Informe seu e-mail e sua senha.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await loginWithEmailPassword(email, password);
      onAuthenticated(session.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'E-mail ou senha inválidos.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#F5F6F8] px-4 py-10 text-[#111418]">
      {/* Theme Toggle */}
      <button
        type="button"
        onClick={onToggleDarkMode}
        aria-label={isDark ? 'Mudar para modo claro' : 'Mudar para modo noturno'}
        title={isDark ? 'Mudar para modo claro' : 'Mudar para modo noturno'}
        className="absolute top-4 right-4 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E3E6EC] bg-white text-[#525B67] transition-colors hover:bg-[#FAFBFD] hover:text-[#111418]"
      >
        {isDark ? <Sun className="h-4 w-4 text-[#E5A95E]" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="w-full max-w-[400px]">
        {/* Brand Header */}
        <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white shadow-xs">
          <div className="flex flex-col items-center border-b border-[#E3E6EC] bg-[#111418] px-6 py-7 text-center text-white">
            <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-white/15 bg-white/5 p-2">
              <BrandMark
                src={logoSrc}
                alt={`Logotipo ${studioName}`}
                className="h-full w-full"
              />
            </div>
            <h1 className="mt-3.5 font-display text-lg font-extrabold tracking-tight text-white">
              {studioName || 'STAR STUDIO CAR'}
            </h1>
            <p className="mt-1 text-xs text-white/65">
              {needsInitialSetup
                ? 'Primeira instalação · Configure o administrador'
                : 'Estética Automotiva · Acesso ao sistema'}
            </p>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-6" noValidate>
            {needsInitialSetup && (
              <div className="rounded-lg border border-[#B7DFC9] bg-[#E7F3EC] p-3 text-xs text-[#0E7A46]">
                Nenhum usuário encontrado neste banco novo. Crie o primeiro administrador para liberar o painel. Este formulário é bloqueado automaticamente após o cadastro.
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {needsInitialSetup && (
              <div className="space-y-1.5">
                <label
                  htmlFor="star-setup-name"
                  className="block text-xs font-semibold text-[#111418]"
                >
                  Nome do administrador
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
                  <input
                    id="star-setup-name"
                    name="nome"
                    type="text"
                    autoFocus
                    required
                    maxLength={80}
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    placeholder="Ex.: Administrador"
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-sm text-[#111418] outline-none transition-colors focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="star-login-email"
                className="block text-xs font-semibold text-[#111418]"
              >
                E-mail
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
                <input
                  id="star-login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoFocus={!needsInitialSetup}
                  required
                  maxLength={120}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seu@email.com"
                  className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-sm text-[#111418] outline-none transition-colors focus:border-[#9A5B13] focus:bg-white"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="star-login-password"
                className="block text-xs font-semibold text-[#111418]"
              >
                {needsInitialSetup ? 'Senha (mín. 8 caracteres)' : 'Senha'}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
                <input
                  id="star-login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={needsInitialSetup ? 'new-password' : 'current-password'}
                  required
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsInitialSetup ? 'Crie uma senha forte' : 'Digite sua senha'}
                  className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-10 pl-9 text-sm text-[#111418] outline-none transition-colors focus:border-[#9A5B13] focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-[#6E7785] hover:text-[#111418]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {needsInitialSetup && (
              <div className="space-y-1.5">
                <label
                  htmlFor="star-setup-confirm"
                  className="block text-xs font-semibold text-[#111418]"
                >
                  Confirmar senha
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
                  <input
                    id="star-setup-confirm"
                    name="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    maxLength={128}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repita a senha"
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-sm text-[#111418] outline-none transition-colors focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-1 flex h-10 w-full items-center justify-center rounded-lg bg-[#111418] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#232932] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting
                ? needsInitialSetup
                  ? 'Configurando...'
                  : 'Verificando...'
                : needsInitialSetup
                  ? 'Criar administrador e entrar'
                  : 'Entrar no sistema'}
            </button>
          </form>

          {(onOpenClientArea || onOpenPublicSite) && (
            <div className="space-y-2 border-t border-[#ECEFF3] bg-white px-6 py-3">
              {onOpenClientArea && (
                <button
                  type="button"
                  onClick={onOpenClientArea}
                  className="flex h-9 w-full items-center justify-center rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] transition-colors hover:border-[#9A5B13] hover:bg-[#FEF6EB]"
                >
                  Sou cliente · Acessar Área do Cliente
                </button>
              )}
              {onOpenPublicSite && (
                <button
                  type="button"
                  onClick={onOpenPublicSite}
                  className="flex h-8 w-full items-center justify-center rounded-lg border border-[#ECEFF3] bg-white px-3 text-xs font-medium text-[#525B67] transition-colors hover:bg-[#FAFBFD] hover:text-[#111418]"
                >
                  Visitar Site Público
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-center gap-1.5 border-t border-[#ECEFF3] bg-[#FAFBFD] px-6 py-3 text-[11px] text-[#6E7785]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0E7A46]" />
            <span>Autenticação verificada pelo banco de dados do estúdio</span>
          </div>
        </div>
      </div>
    </div>
  );
}

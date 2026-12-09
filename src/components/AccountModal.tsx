import { useEffect, useState } from 'react';
import { type AuthUserProfile, updateAccountCredentials } from '../utils/authApi';
import { AlertCircle, KeyRound, X } from 'lucide-react';

interface AccountModalProps {
  user: AuthUserProfile;
  onClose: () => void;
  onUpdated: (user: AuthUserProfile) => void;
}

export function AccountModal({ user, onClose, onUpdated }: AccountModalProps) {
  const [nome, setNome] = useState(user.nome);
  const [email, setEmail] = useState(user.email);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!currentPassword) {
      setError('Informe sua senha atual para confirmar as alterações.');
      return;
    }
    if (newPassword && newPassword.length < 6) {
      setError('A nova senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('A confirmação da nova senha não confere.');
      return;
    }

    setSaving(true);
    try {
      const updated = await updateAccountCredentials({
        currentPassword,
        newName: nome.trim(),
        newEmail: email.trim(),
        newPassword: newPassword || undefined,
      });
      onUpdated(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar dados de acesso.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Dados de acesso"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#9A5B13]" />
            <h2 className="text-sm font-bold text-[#111418]">Dados de acesso</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-md p-1 text-[#525B67] hover:bg-[#E3E6EC]/60"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 p-5 text-xs">
          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-[#B42318]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] px-3 py-2 text-[11px] text-[#525B67]">
            Usuário <strong className="font-mono text-[#111418]">#{user.idUsuarios}</strong> ·
            Perfil <strong className="text-[#9A5B13]">{user.perfil}</strong>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-[#111418]">Nome</label>
            <input
              type="text"
              required
              maxLength={80}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-[#111418]">E-mail de login</label>
            <input
              type="email"
              required
              maxLength={120}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
            />
          </div>

          <div className="border-t border-[#ECEFF3] pt-3">
            <label className="mb-1 block font-semibold text-[#111418]">Senha atual *</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              maxLength={128}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Obrigatória para salvar alterações"
              className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-[#111418]">
                Nova senha (opcional)
              </label>
              <input
                type="password"
                autoComplete="new-password"
                maxLength={128}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mín. 6 caracteres"
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-[#111418]">Confirmar senha</label>
              <input
                type="password"
                autoComplete="new-password"
                maxLength={128}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a nova senha"
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#E3E6EC] bg-[#FAFBFD] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-3.5 text-xs font-medium text-[#525B67] hover:bg-[#F0F2F5]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
          >
            {saving ? 'Salvando...' : 'Salvar alterações'}
          </button>
        </div>
      </form>
    </div>
  );
}

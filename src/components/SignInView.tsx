import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowRight, CheckCircle2, MessageSquare, ShieldCheck, Wallet } from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { OfflineIndicator } from './OfflineIndicator';
import { PWAInstallButton } from './PWAInstallButton';

export const SignInView: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSignIn = async () => {
    setLoading(true);
    setError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (!message.includes('popup-closed-by-user')) {
        setError('Não foi possível concluir o login com o Google. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="w-full max-w-6xl mx-auto px-5 sm:px-6 py-4 flex items-center justify-between gap-4 border-b border-slate-200">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          CrediZap
        </span>
        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">
            Controle de Empréstimos
          </span>
          <PWAInstallButton />
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-6 py-6 sm:py-10 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-x-12 lg:gap-y-8 items-start lg:items-center">
        <div className="lg:col-span-7 lg:col-start-1 lg:row-start-1 space-y-3 sm:space-y-5">
          <h1
            className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.15]"
            style={{ textWrap: 'balance' }}
          >
            Cadastre clientes, controle juros e envie direto no WhatsApp.
          </h1>
          <p className="text-sm sm:text-base text-slate-600 max-w-xl leading-relaxed">
            Organize sua carteira de empréstimos pessoais em um só lugar, com cálculo automático e
            envio imediato para o WhatsApp do cliente.
          </p>
        </div>

        <div className="lg:col-span-5 lg:col-start-8 lg:row-start-1 lg:row-span-2 w-full">
          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="space-y-1.5">
              <h2 className="font-display text-lg sm:text-xl font-semibold text-slate-900">
                Acesse sua carteira
              </h2>
              <p className="text-sm text-slate-600">
                Entre com sua conta Google para cadastrar clientes e enviar no WhatsApp.
              </p>
            </div>

            {error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleSignIn}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              <span>{loading ? 'Conectando...' : 'Entrar com Google'}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <ul className="space-y-2 text-xs sm:text-sm text-slate-600 pt-1">
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Cadastro rápido com telefone e CPF</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Alerta visual de vencimentos e atrasos</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Chave Pix automática nas mensagens</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="lg:col-span-7 lg:col-start-1 lg:row-start-2 grid grid-cols-1 sm:grid-cols-3 gap-5 pt-4 border-t border-slate-200">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
              <Wallet className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Cálculo na hora</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Defina valor, juros e parcelas com total a pagar calculado automaticamente.
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
              <MessageSquare className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Envio no WhatsApp</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Comprovante, lembrete de vencimento e recibo enviados em 1 clique ou via API.
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Dados salvos</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Carteira protegida na nuvem e sincronizada entre celular e computador.
            </p>
          </div>
        </div>
      </main>

      <footer className="w-full max-w-6xl mx-auto px-6 py-4 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between">
        <span>CrediZap</span>
        <span>Acesso restrito ao titular da conta</span>
      </footer>
      <OfflineIndicator />
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { Eye, EyeOff, Loader2, Mail, X } from 'lucide-react';
import { auth, googleProvider, trackScanEvent } from '../lib/firebase';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

type AuthMode = 'signin' | 'signup';

function friendlyAuthError(code?: string): string {
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Try again or create an account.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/operation-not-allowed':
      return 'Enable this sign-in method in Firebase Console → Authentication → Sign-in method.';
    case 'auth/unauthorized-domain':
      return 'Add this app domain to Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups and try again.';
    default:
      return 'Sign-in could not be completed. Check your Firebase Authentication settings and try again.';
  }
}

export default function AuthModal({ open, onClose }: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<'google' | 'email' | 'reset' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setBusy('google');
    setError(null);
    setInfo(null);
    try {
      await signInWithPopup(auth, googleProvider);
      void trackScanEvent('login', { method: 'google' });
      onClose();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user') {
        setError(friendlyAuthError(code));
      }
    } finally {
      setBusy(null);
    }
  };

  const handleEmailSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter both your email and password.');
      return;
    }

    setBusy('email');
    setError(null);
    setInfo(null);

    try {
      if (mode === 'signin') {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
        void trackScanEvent('login', { method: 'email' });
      } else {
        await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        void trackScanEvent('sign_up', { method: 'email' });
      }
      setEmail('');
      setPassword('');
      onClose();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      setError(friendlyAuthError(code));
    } finally {
      setBusy(null);
    }
  };

  const handleResetPassword = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Enter your email address above first to receive a reset link.');
      return;
    }
    setBusy('reset');
    setError(null);
    setInfo(null);
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      setInfo('Password reset link sent. Check your inbox.');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      setError(friendlyAuthError(code));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm bg-[#141416] border border-white/[0.1] rounded-2xl p-6 shadow-2xl relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close login modal"
          className="absolute right-4 top-4 p-1.5 text-zinc-400 hover:text-white hover:bg-white/[0.08] rounded-lg transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="mb-6">
          <h2 id="auth-modal-title" className="font-display text-lg font-semibold text-white">
            {mode === 'signin' ? 'Log in to repogaurd' : 'Create a repogaurd account'}
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            Sync your repository checks across devices with Firebase.
          </p>
        </div>

        {/* Continue with Gmail / Google */}
        <button
          type="button"
          disabled={busy !== null}
          onClick={handleGoogleSignIn}
          className="w-full flex items-center justify-center gap-2.5 h-11 px-4 rounded-xl bg-white hover:bg-zinc-200 text-black text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
        >
          {busy === 'google' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A11.99 11.99 0 0 0 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.29A7.18 7.18 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.61H1.28A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1z"
              />
              <path
                fill="#EA4335"
                d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.69 1.28 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"
              />
            </svg>
          )}
          <span>Continue with Gmail</span>
        </button>

        {/* Divider */}
        <div className="flex items-center gap-3 my-5">
          <div className="h-px flex-1 bg-white/[0.08]" />
          <span className="text-xs text-zinc-500">or continue with email</span>
          <div className="h-px flex-1 bg-white/[0.08]" />
        </div>

        {/* Sign in / Sign up Segmented Toggle */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-black border border-white/[0.08] rounded-xl mb-4">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError(null);
              setInfo(null);
            }}
            className={`py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              mode === 'signin'
                ? 'bg-[#1C1C1E] text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Log in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
              setInfo(null);
            }}
            className={`py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              mode === 'signup'
                ? 'bg-[#1C1C1E] text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Create account
          </button>
        </div>

        {/* Email & Password Form */}
        <form onSubmit={handleEmailSubmit} className="space-y-3">
          <div>
            <label htmlFor="auth-email" className="block text-xs text-zinc-400 mb-1.5">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="you@example.com"
              disabled={busy !== null}
              className="w-full h-10 px-3.5 rounded-xl bg-black border border-white/[0.1] focus:border-white/[0.25] text-sm text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="auth-password" className="block text-xs text-zinc-400">
                Password
              </label>
              {mode === 'signin' && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleResetPassword}
                  className="text-[11px] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  {busy === 'reset' ? 'Sending...' : 'Forgot password?'}
                </button>
              )}
            </div>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="••••••••"
                disabled={busy !== null}
                className="w-full h-10 pl-3.5 pr-10 rounded-xl bg-black border border-white/[0.1] focus:border-white/[0.25] text-sm text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-red-400 leading-relaxed pt-0.5">
              {error}
            </p>
          )}

          {info && (
            <p className="text-xs text-emerald-400 leading-relaxed pt-0.5">{info}</p>
          )}

          <button
            type="submit"
            disabled={busy !== null}
            className="w-full flex items-center justify-center gap-2 h-10 mt-1 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
          >
            {busy === 'email' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Mail className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{mode === 'signin' ? 'Continue with Email' : 'Sign up with Email'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}

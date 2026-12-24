import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiRequest } from '../../lib/api.js';
import { AuthShell } from './LoginPage.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { FormField, Input } from '../../components/ui/Field.jsx';
import { toast } from '../../stores/toastStore.js';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState('username');
  const [username, setUsername] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  async function loadQuestion(event) {
    event?.preventDefault();
    if (!username.trim()) return setError('Enter your username.');
    setError(null);
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/forgot-password/question', {
        method: 'POST',
        auth: false,
        body: { username: username.trim() },
      });
      setQuestion(data.question);
      setStep('answer');
    } catch (err) {
      setError(err.message || 'Unable to load recovery question');
    } finally {
      setLoading(false);
    }
  }

  async function verifyAnswer(event) {
    event?.preventDefault();
    if (!answer.trim()) return setError('Enter your answer.');
    setError(null);
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/forgot-password/verify', {
        method: 'POST',
        auth: false,
        body: { username: username.trim(), answer: answer.trim() },
      });
      setResetToken(data.resetToken);
      setStep('reset');
    } catch (err) {
      setError(err.message || 'Recovery failed');
    } finally {
      setLoading(false);
    }
  }

  async function resetPassword(event) {
    event?.preventDefault();
    if (newPassword.length < 8) return setError('New password must be at least 8 characters.');
    if (newPassword !== confirmPassword) return setError('Passwords do not match.');
    setError(null);
    setLoading(true);
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        auth: false,
        body: { resetToken, newPassword },
      });
      toast({ type: 'success', title: 'Password reset', message: 'Sign in with your new password.' });
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.message || 'Unable to reset password');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Recover access offline using your recovery question."
      footer={
        <Link to="/login" className="font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      }
    >
      {error && <Alert type="error" className="mb-4">{error}</Alert>}

      {step === 'username' && (
        <form onSubmit={loadQuestion} className="space-y-4" noValidate>
          <FormField label="Username" htmlFor="recover-username" required>
            <Input
              id="recover-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              autoFocus
            />
          </FormField>
          <Button type="submit" loading={loading} className="w-full">
            Continue
          </Button>
        </form>
      )}

      {step === 'answer' && (
        <form onSubmit={verifyAnswer} className="space-y-4" noValidate>
          <Alert type="info" title="Recovery question">
            {question}
          </Alert>
          <FormField label="Your answer" htmlFor="recover-answer" required>
            <Input
              id="recover-answer"
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              autoComplete="off"
              autoFocus
            />
          </FormField>
          <Button type="submit" loading={loading} className="w-full">
            Verify answer
          </Button>
        </form>
      )}

      {step === 'reset' && (
        <form onSubmit={resetPassword} className="space-y-4" noValidate>
          <FormField label="New password" htmlFor="recover-new" required helper="Minimum 8 characters">
            <Input
              id="recover-new"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              autoFocus
            />
          </FormField>
          <FormField label="Confirm new password" htmlFor="recover-confirm" required>
            <Input
              id="recover-confirm"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
            />
          </FormField>
          <Button type="submit" loading={loading} className="w-full">
            Set new password
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

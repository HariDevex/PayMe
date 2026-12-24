import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore.js';
import { AuthShell } from './LoginPage.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { FormField, Input } from '../../components/ui/Field.jsx';
import { toast } from '../../stores/toastStore.js';

export function ChangePasswordPage() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const changePassword = useAuthStore((state) => state.changePassword);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    if (!currentPassword) return setError('Enter your current password.');
    if (newPassword.length < 8) return setError('New password must be at least 8 characters.');
    if (newPassword !== confirmPassword) return setError('New passwords do not match.');
    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      toast({ type: 'success', title: 'Password updated', message: 'Sign in again with your new password.' });
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.message || 'Unable to update password');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle={
        user?.mustChangePassword
          ? 'Your administrator requires you to change your password before continuing.'
          : 'Update the password for your local account.'
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert type="error">{error}</Alert>}
        <FormField label="Current password" htmlFor="currentPassword" required>
          <Input
            id="currentPassword"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </FormField>
        <FormField label="New password" htmlFor="newPassword" required helper="Minimum 8 characters">
          <Input
            id="newPassword"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />
        </FormField>
        <FormField label="Confirm new password" htmlFor="confirmPassword" required>
          <Input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />
        </FormField>
        <Button type="submit" loading={submitting} className="w-full">
          Update password
        </Button>
      </form>
    </AuthShell>
  );
}

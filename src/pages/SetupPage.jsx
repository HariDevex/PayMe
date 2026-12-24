import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../lib/api.js';
import { useAuthStore } from '../stores/authStore.js';
import { Button } from '../components/ui/Button.jsx';
import { Alert } from '../components/ui/Alert.jsx';
import { FormField, Input, Select } from '../components/ui/Field.jsx';
import { Card } from '../components/ui/Card.jsx';

const initial = {
  companyName: '',
  legalName: '',
  gstin: '',
  companyEmail: '',
  companyPhone: '',
  addressLine1: '',
  city: '',
  state: '',
  stateCode: '',
  pincode: '',
  country: 'India',
  currencyCode: 'INR',
  adminFullName: '',
  adminUsername: '',
  adminEmail: '',
  adminPassword: '',
  confirmPassword: '',
  recoveryQuestion: '',
  recoveryAnswer: '',
};

export function SetupPage() {
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const [form, setForm] = useState(initial);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  function update(field) {
    return (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));
  }

  function validate() {
    const errors = {};
    if (!form.companyName.trim()) errors.companyName = 'Company name is required';
    if (form.companyEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.companyEmail.trim())) {
      errors.companyEmail = 'Enter a valid email address';
    }
    if (form.adminUsername.trim().length < 3) errors.adminUsername = 'Use at least 3 characters';
    if (!/^[a-zA-Z0-9._-]+$/.test(form.adminUsername.trim())) {
      errors.adminUsername = 'Use letters, numbers, dot, dash or underscore only';
    }
    if (form.adminPassword.length < 8) errors.adminPassword = 'Use at least 8 characters';
    if (form.adminPassword !== form.confirmPassword) errors.confirmPassword = 'Passwords do not match';
    if (Boolean(form.recoveryQuestion.trim()) !== Boolean(form.recoveryAnswer.trim())) {
      errors.recoveryAnswer = 'Provide both a recovery question and an answer, or leave both blank';
    }
    return errors;
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      await apiRequest('/api/setup/initialize', {
        method: 'POST',
        auth: false,
        body: {
          company: {
            name: form.companyName.trim(),
            legalName: form.legalName.trim(),
            gstin: form.gstin.trim(),
            email: form.companyEmail.trim(),
            phone: form.companyPhone.trim(),
            addressLine1: form.addressLine1.trim(),
            city: form.city.trim(),
            state: form.state.trim(),
            stateCode: form.stateCode.trim(),
            pincode: form.pincode.trim(),
            country: form.country.trim(),
            currencyCode: form.currencyCode,
          },
          adminFullName: form.adminFullName.trim(),
          adminUsername: form.adminUsername.trim(),
          adminEmail: form.adminEmail.trim(),
          adminPassword: form.adminPassword,
          recoveryQuestion: form.recoveryQuestion.trim(),
          recoveryAnswer: form.recoveryAnswer.trim(),
          forcePasswordChange: false,
        },
      });
      await login(form.adminUsername.trim(), form.adminPassword);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message || 'Setup failed');
      if (Array.isArray(err.details)) {
        setFieldErrors(
          Object.fromEntries(err.details.map((item) => [item.path.split('.').pop(), item.message])),
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  const field = (name) => ({
    id: name,
    value: form[name],
    onChange: update(name),
    invalid: Boolean(fieldErrors[name]),
  });

  return (
    <div className="min-h-screen bg-app px-6 py-10">
      <div className="mx-auto max-w-[880px]">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-label font-medium text-primary">First-time setup</p>
            <h1 className="mt-1 text-page-title text-ink">Set up your PayMe workspace</h1>
            <p className="mt-1 text-body text-subtle">
              Create your company profile and the administrator account. Everything is stored locally.
            </p>
          </div>
          <AuthShellBrand />
        </div>

        <form onSubmit={onSubmit} noValidate className="space-y-5">
          {error && <Alert type="error">{error}</Alert>}

          <Card>
            <h2 className="mb-4 text-section-title text-ink">Company profile</h2>
            <div className="grid gap-4 md:grid-cols-2">
              <FormField label="Company name" htmlFor="companyName" required error={fieldErrors.companyName}>
                <Input {...field('companyName')} placeholder="Acme Traders" />
              </FormField>
              <FormField label="Legal name" htmlFor="legalName" helper="Optional registered name on documents">
                <Input {...field('legalName')} placeholder="Acme Traders Pvt Ltd" />
              </FormField>
              <FormField label="GSTIN" htmlFor="gstin">
                <Input {...field('gstin')} placeholder="22AAAAA0000A1Z5" />
              </FormField>
              <FormField label="Company email" htmlFor="companyEmail" error={fieldErrors.companyEmail}>
                <Input {...field('companyEmail')} type="email" placeholder="billing@company.com" />
              </FormField>
              <FormField label="Phone" htmlFor="companyPhone">
                <Input {...field('companyPhone')} placeholder="+91 98765 43210" />
              </FormField>
              <FormField label="Base currency" htmlFor="currencyCode">
                <Select {...field('currencyCode')}>
                  <option value="INR">INR — Indian Rupee</option>
                  <option value="USD">USD — US Dollar</option>
                  <option value="EUR">EUR — Euro</option>
                  <option value="GBP">GBP — British Pound</option>
                  <option value="NPR">NPR — Nepalese Rupee</option>
                </Select>
              </FormField>
              <FormField label="Address" htmlFor="addressLine1" className="md:col-span-2">
                <Input {...field('addressLine1')} placeholder="Street, building, area" />
              </FormField>
              <FormField label="City" htmlFor="city">
                <Input {...field('city')} />
              </FormField>
              <FormField label="State" htmlFor="state">
                <Input {...field('state')} placeholder="Maharashtra" />
              </FormField>
              <FormField label="State code" htmlFor="stateCode" helper="Used for GST place of supply">
                <Input {...field('stateCode')} placeholder="27" />
              </FormField>
              <FormField label="PIN code" htmlFor="pincode">
                <Input {...field('pincode')} />
              </FormField>
              <FormField label="Country" htmlFor="country">
                <Input {...field('country')} />
              </FormField>
            </div>
          </Card>

          <Card>
            <h2 className="mb-4 text-section-title text-ink">Administrator account</h2>
            <div className="grid gap-4 md:grid-cols-2">
              <FormField label="Full name" htmlFor="adminFullName">
                <Input {...field('adminFullName')} placeholder="Your name" />
              </FormField>
              <FormField label="Username" htmlFor="adminUsername" required error={fieldErrors.adminUsername}>
                <Input {...field('adminUsername')} autoComplete="username" placeholder="admin" />
              </FormField>
              <FormField label="Email" htmlFor="adminEmail">
                <Input {...field('adminEmail')} type="email" autoComplete="email" />
              </FormField>
              <div />
              <FormField
                label="Password"
                htmlFor="adminPassword"
                required
                error={fieldErrors.adminPassword}
                helper="Minimum 8 characters"
              >
                <Input {...field('adminPassword')} type="password" autoComplete="new-password" />
              </FormField>
              <FormField
                label="Confirm password"
                htmlFor="confirmPassword"
                required
                error={fieldErrors.confirmPassword}
              >
                <Input {...field('confirmPassword')} type="password" autoComplete="new-password" />
              </FormField>
              <FormField label="Recovery question" htmlFor="recoveryQuestion" className="md:col-span-2">
                <Input {...field('recoveryQuestion')} placeholder="e.g. What was your first school?" />
              </FormField>
              <FormField
                label="Recovery answer"
                htmlFor="recoveryAnswer"
                className="md:col-span-2"
                error={fieldErrors.recoveryAnswer}
                helper="Optional, but required for offline self-service password reset"
              >
                <Input {...field('recoveryAnswer')} autoComplete="off" />
              </FormField>
            </div>
          </Card>

          <div className="flex items-center justify-end gap-3">
            <Button type="submit" loading={submitting} size="lg">
              Create workspace
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function AuthShellBrand() {
  const runtime = useAuthStore((state) => state.runtime);
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2 text-helper text-subtle">
      PayMe <span className="text-muted">v{runtime?.appVersion ?? '0.1.0'}</span>
    </div>
  );
}

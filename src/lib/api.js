const TOKEN_KEY = 'payme.auth.token';

let runtimeConfigPromise = null;

export async function getRuntimeConfig() {
  if (!runtimeConfigPromise) {
    runtimeConfigPromise = (async () => {
      if (window.payme?.getConfig) {
        const config = await window.payme.getConfig();
        if (!config.apiBaseUrl) throw new Error('Local API server is not available');
        return config;
      }
      return {
        apiBaseUrl: import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:4123',
        appVersion: '0.1.0-dev',
        platform: 'web',
        isDev: true,
      };
    })();
  }
  return runtimeConfigPromise;
}

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(message, { code = 'ERROR', status = 0, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export async function apiRequest(path, { method = 'GET', body, auth = true, signal } = {}) {
  const config = await getRuntimeConfig();
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = getStoredToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${config.apiBaseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('Cannot reach the local PayMe service. Please restart the application.', {
      code: 'NETWORK_ERROR',
    });
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || !payload?.ok) {
    if (response.status === 401 && auth) {
      window.dispatchEvent(new CustomEvent('payme:unauthorized'));
    }
    throw new ApiError(payload?.error?.message || `Request failed (${response.status})`, {
      code: payload?.error?.code,
      status: response.status,
      details: payload?.error?.details,
    });
  }

  return payload.data;
}

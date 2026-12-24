import { Component } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { ToastProvider } from './components/ui/ToastProvider.jsx';
import './styles/index.css';

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[renderer] uncaught error', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-app px-6">
          <div className="surface max-w-[480px] p-6">
            <h1 className="text-section-title text-ink">Something went wrong</h1>
            <p className="mt-2 text-body text-subtle">
              An unexpected interface error occurred. Your local data is safe. Reload the application to
              continue.
            </p>
            <pre className="mt-3 max-h-32 overflow-auto rounded-lg bg-elevated p-2 text-helper text-muted">
              {String(this.state.error?.message ?? this.state.error)}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 h-btn rounded-lg bg-primary px-4 text-btn text-white hover:bg-primary-hover"
            >
              Reload PayMe
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <App />
    <ToastProvider />
  </ErrorBoundary>,
);

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        app: 'rgb(var(--c-bg) / <alpha-value>)',
        sidebar: 'rgb(var(--c-sidebar) / <alpha-value>)',
        card: 'rgb(var(--c-card) / <alpha-value>)',
        elevated: 'rgb(var(--c-elevated) / <alpha-value>)',
        primary: {
          DEFAULT: 'rgb(var(--c-primary) / <alpha-value>)',
          hover: 'rgb(var(--c-primary-hover) / <alpha-value>)',
        },
        line: 'rgb(var(--c-border) / <alpha-value>)',
        ink: 'rgb(var(--c-text) / <alpha-value>)',
        muted: 'rgb(var(--c-muted) / <alpha-value>)',
        subtle: 'rgb(var(--c-subtle) / <alpha-value>)',
        success: 'rgb(var(--c-success) / <alpha-value>)',
        warning: 'rgb(var(--c-warning) / <alpha-value>)',
        danger: 'rgb(var(--c-danger) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        card: '10px',
      },
      height: {
        topbar: '60px',
        input: '38px',
        btn: '36px',
      },
      width: {
        sidebar: '240px',
        'sidebar-collapsed': '68px',
      },
      minWidth: {
        modal: '520px',
      },
      maxWidth: {
        modal: '680px',
      },
      fontSize: {
        'page-title': ['24px', { lineHeight: '32px', fontWeight: '600' }],
        'section-title': ['18px', { lineHeight: '26px', fontWeight: '600' }],
        'card-title': ['14px', { lineHeight: '20px', fontWeight: '600' }],
        body: ['13px', { lineHeight: '20px' }],
        table: ['13px', { lineHeight: '20px' }],
        label: ['12px', { lineHeight: '16px', fontWeight: '500' }],
        helper: ['11px', { lineHeight: '16px' }],
        btn: ['13px', { lineHeight: '18px', fontWeight: '500' }],
        highlight: ['28px', { lineHeight: '34px', fontWeight: '600' }],
      },
    },
  },
  plugins: [],
};

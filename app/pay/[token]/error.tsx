'use client'

// A render failure on an office order's pay page: the checkout's own error page, not the framework's bare
// screen over a payment that may still complete. Reload is a full page load, and a paid order then goes to
// its receipt (the start call answers "closed").
export { default } from '../../checkout/error'

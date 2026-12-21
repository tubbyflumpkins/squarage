'use client'

// The checkout's form pieces, in the soft half of the site's language (the designer's controls):
// rounded fields, thin gray lines, plain type, green for focus. No black rules, no boxed labels.
import { forwardRef, useId, type ReactNode } from 'react'
import { US_STATES } from '@/lib/checkout'
import { focusRing } from '@/components/shelf/designer/controls'

export const inputBase =
  'block h-12 w-full rounded-xl border bg-white px-4 font-neue-haas text-base text-squarage-black placeholder:text-gray-400 outline-none transition-colors duration-200 focus:border-squarage-green focus:ring-2 focus:ring-squarage-green/20 disabled:bg-gray-50'

interface FieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  error?: string | null
  optional?: boolean
  type?: string
  inputMode?: 'text' | 'email' | 'tel' | 'numeric'
  autoComplete?: string
  name?: string
  maxLength?: number
  hint?: string
  /** While a payment is being made the field cannot change under it. */
  locked?: boolean
}

/** A labelled text field. The label is always there (no placeholder standing in for it); an error is read out. */
export const TextField = forwardRef<HTMLInputElement, FieldProps>(function TextField(
  { label, value, onChange, onBlur, error, optional, type = 'text', inputMode, autoComplete, name, maxLength = 200, hint, locked },
  ref
) {
  const id = useId()
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-neue-haas text-sm font-medium text-squarage-black">
        {label}
        {optional && <span className="font-normal text-gray-500"> (optional)</span>}
      </label>
      <input
        ref={ref}
        id={id}
        name={name}
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete}
        value={value}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        readOnly={locked}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`${inputBase} ${error ? 'border-squarage-red' : 'border-gray-300'}`}
      />
      {hint && !error && <p id={`${id}-hint`} className="mt-1.5 font-neue-haas text-sm text-gray-500">{hint}</p>}
      <p id={`${id}-error`} aria-live="polite" className="mt-1.5 font-neue-haas text-sm text-squarage-red empty:hidden">{error ?? ''}</p>
    </div>
  )
})

interface StateSelectProps {
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  error?: string | null
  locked?: boolean
}

export const StateSelect = forwardRef<HTMLSelectElement, StateSelectProps>(function StateSelect({ value, onChange, onBlur, error, locked }, ref) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-neue-haas text-sm font-medium text-squarage-black">State</label>
      <select
        ref={ref}
        id={id}
        name="state"
        autoComplete="shipping address-level1"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        disabled={locked}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`${inputBase} appearance-none bg-[length:1rem] bg-[right_1rem_center] bg-no-repeat pr-10 ${error ? 'border-squarage-red' : 'border-gray-300'} ${value === '' ? 'text-gray-400' : ''}`}
        style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23999' stroke-width='1.6'%3E%3Cpath d='M5 8l5 5 5-5'/%3E%3C/svg%3E\")" }}
      >
        <option value="">Choose</option>
        {US_STATES.map(([code, name]) => (
          <option key={code} value={code}>{name}</option>
        ))}
      </select>
      <p id={`${id}-error`} aria-live="polite" className="mt-1.5 font-neue-haas text-sm text-squarage-red empty:hidden">{error ?? ''}</p>
    </div>
  )
})

/** A step of the page: a plain heading and its content. Space does the dividing. */
export function Step({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section aria-labelledby={id} className="mt-9 first:mt-0">
      <h2 id={id} className="mb-4 font-neue-haas text-xl font-bold text-squarage-black md:text-2xl">{title}</h2>
      {children}
    </section>
  )
}

export { focusRing }

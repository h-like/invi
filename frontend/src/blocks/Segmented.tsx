import { useId } from 'react'

// Radio group drawn as one row of segments, so it stays keyboard and screen-reader friendly.
// A required group is checked on submit with our own message (the native bubble would point
// at the visually hidden radio), so it is announced through aria-required instead of `required`.
export function Segmented<T extends string>({ legend, name, options, value, onChange, disabled, required = false, errorId }: {
  legend: string
  name: string
  options: readonly { value: T; label: string }[]
  value: T | null
  onChange: (value: T) => void
  disabled: boolean
  required?: boolean
  /** Id of the message explaining why the group is invalid; marks it invalid while set. */
  errorId?: string
}) {
  const id = useId()
  return (
    <fieldset
      className="rsvp-segment"
      disabled={disabled}
      role={required ? 'radiogroup' : undefined}
      aria-required={required || undefined}
      aria-invalid={errorId ? true : undefined}
      aria-describedby={errorId}
    >
      <legend>{legend}{required && <span className="rsvp-required" aria-hidden="true"> (필수)</span>}</legend>
      <div className="rsvp-segment-options">
        {options.map(option => (
          <label key={option.value} className={value === option.value ? 'is-selected' : ''}>
            <input type="radio" name={id + name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

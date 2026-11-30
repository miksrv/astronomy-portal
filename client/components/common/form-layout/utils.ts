import React from 'react'

// A numeric field of a form is a plain `number`: an empty input is `NaN` (what `parseFloat('')`
// gives), which `z.number()` rejects as a missing value would be. These two turn it to and from
// what the input shows.

/** The input's value: nothing for an empty (NaN) field */
export const numberFieldValue = (value: number): number | '' => (Number.isNaN(value) ? '' : value)

/** The field's value from the input's change event: NaN for an empty input */
export const parseNumberField = (event: React.ChangeEvent<HTMLInputElement>): number => parseFloat(event.target.value)

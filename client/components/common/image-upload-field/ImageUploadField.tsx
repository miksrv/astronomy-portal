import React, { useEffect, useRef } from 'react'

import Image from 'next/image'

import styles from './styles.module.sass'

interface ImageUploadFieldProps {
    /** The input's id: its label points at it */
    id: string
    name?: string
    label: string
    /** The image stored now, shown over the field */
    previewSrc?: string
    /** Under the field: the formats, the size */
    hint?: string
    /** Replaces the hint: why the file is not accepted */
    error?: string
    accept?: string
    /** The file chosen in the form: when the form drops it (a reset), the input is cleared too */
    value?: File
    disabled?: boolean
    onChange: (file?: File) => void
    onBlur?: () => void
}

/**
 * An image of a record (a photo, an event's cover): the one stored now and a file to replace it
 * with. A native file input can't be value-controlled (setting `value` to anything but '' throws),
 * so the chosen file lives in the form's state and the input stays uncontrolled. Clearing it
 * (`value = ''`) is allowed, so the input never shows a file the form no longer holds.
 */
export const ImageUploadField: React.FC<ImageUploadFieldProps> = ({
    id,
    name,
    label,
    previewSrc,
    hint,
    error,
    accept = 'image/png, image/gif, image/jpeg',
    value,
    disabled,
    onChange,
    onBlur
}) => {
    const inputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        if (!value && inputRef.current) {
            inputRef.current.value = ''
        }
    }, [value])

    return (
        <div className={styles.field}>
            {!!previewSrc && (
                <div className={styles.preview}>
                    <Image
                        className={styles.image}
                        src={previewSrc}
                        fill={true}
                        sizes={'(max-width: 768px) 100vw, 1200px'}
                        alt={''}
                    />
                </div>
            )}

            <div>
                <label
                    htmlFor={id}
                    className={styles.label}
                >
                    {label}
                </label>
                <input
                    ref={inputRef}
                    id={id}
                    name={name}
                    type={'file'}
                    accept={accept}
                    disabled={disabled}
                    aria-invalid={!!error}
                    aria-describedby={error ? `${id}-error` : undefined}
                    className={styles.input}
                    onChange={(event) => onChange(event.target.files?.[0])}
                    onBlur={onBlur}
                />
                {error ? (
                    <p
                        id={`${id}-error`}
                        className={styles.error}
                    >
                        {error}
                    </p>
                ) : (
                    !!hint && <p className={styles.hint}>{hint}</p>
                )}
            </div>
        </div>
    )
}

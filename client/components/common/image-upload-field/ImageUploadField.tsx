import React from 'react'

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
    accept?: string
    disabled?: boolean
    onChange: (file?: File) => void
    onBlur?: () => void
}

/**
 * An image of a record (a photo, an event's cover): the one stored now and a file to replace it
 * with. A native file input can't be value-controlled (setting `value` to anything but '' throws),
 * so the chosen file lives in the form's state and the input stays uncontrolled.
 */
export const ImageUploadField: React.FC<ImageUploadFieldProps> = ({
    id,
    name,
    label,
    previewSrc,
    hint,
    accept = 'image/png, image/gif, image/jpeg',
    disabled,
    onChange,
    onBlur
}) => (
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
                id={id}
                name={name}
                type={'file'}
                accept={accept}
                disabled={disabled}
                className={styles.input}
                onChange={(event) => onChange(event.target.files?.[0])}
                onBlur={onBlur}
            />
            {!!hint && <p className={styles.hint}>{hint}</p>}
        </div>
    </div>
)

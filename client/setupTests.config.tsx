import { ClassAttributes } from 'react'

// eslint-disable-next-line import/no-extraneous-dependencies
import '@testing-library/jest-dom'

jest.mock('next/image', () => ({
    __esModule: true,

    // Next.js static image imports resolve to an object ({ src, height, width });
    // normalize it to the string the real component would render.
    default: ({ src, alt, ...props }: ClassAttributes<HTMLImageElement> & { src?: unknown; alt?: string }) => {
        const resolvedSrc = src && typeof src === 'object' ? (src as { src?: string }).src : src

        return (
            // The test stand-in for next/image is a plain <img> on purpose
            // eslint-disable-next-line next/no-img-element
            <img
                src={resolvedSrc as string}
                alt={alt ?? ''}
                {...props}
            />
        )
    }
}))

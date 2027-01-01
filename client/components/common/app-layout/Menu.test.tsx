import { useRouter } from 'next/router'
import { render, screen } from '@testing-library/react'

import { Menu } from './Menu'

const mockPath = (asPath: string) => (useRouter as jest.Mock).mockReturnValue({ asPath, pathname: asPath })

describe('Menu', () => {
    it.each(['/photos', '/photos?category=nebula', '/photos#list'])(
        'marks the page itself as current at %s',
        (path) => {
            mockPath(path)
            render(<Menu />)

            expect(screen.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/photos')
        }
    )

    it('marks the section of a subpage', () => {
        mockPath('/photos/m31?from=list')
        render(<Menu />)

        expect(screen.queryByRole('link', { current: 'page' })).toBeNull()
        expect(screen.getByRole('link', { current: true })).toHaveAttribute('href', '/photos')
    })
})

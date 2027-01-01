import { useMemo } from 'react'
import { cn, Icon } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import { computePageNumbers } from '@/utils/pagination'

import styles from './styles.module.sass'

const LEFT_PAGE = 'LEFT'
const RIGHT_PAGE = 'RIGHT'
/** Pages shown on each side of the current one */
const PAGE_NEIGHBOURS = 2

export interface PaginationProps {
    currentPage?: number
    totalItemsCount?: number
    captionPage?: string
    captionNextPage?: string
    captionPrevPage?: string
    perPage?: number
    hideIfOnePage?: boolean
    onChangePage: (page: number) => void
}

export const Pagination = ({
    currentPage = 1,
    totalItemsCount = 0,
    captionPage,
    captionNextPage,
    captionPrevPage,
    hideIfOnePage,
    perPage = 20,
    onChangePage
}: PaginationProps) => {
    const { t } = useTranslation()
    const totalPages = Math.ceil(totalItemsCount / perPage)

    const fetchPageNumbers: Array<string | number> = useMemo(
        () => computePageNumbers(currentPage, totalPages, PAGE_NEIGHBOURS),
        [currentPage, totalPages]
    )

    if (hideIfOnePage && totalPages <= 1) {
        return <></>
    }

    const getTargetPage = (page: string | number): number => {
        if (page === RIGHT_PAGE) {
            return currentPage + 1
        }
        if (page === LEFT_PAGE) {
            return currentPage - 1
        }
        return Number(page)
    }

    const getTitle = (page: string | number): string => {
        if (page === RIGHT_PAGE) {
            return captionNextPage ?? 'Next page'
        }
        if (page === LEFT_PAGE) {
            return captionPrevPage ?? 'Previous page'
        }
        return `${captionPage ?? 'Page'} - ${page}`
    }

    const getContent = (page: string | number) => {
        if (page === RIGHT_PAGE) {
            return <Icon name={'KeyboardRight'} />
        }
        if (page === LEFT_PAGE) {
            return <Icon name={'KeyboardLeft'} />
        }
        return <>{page}</>
    }

    return (
        <nav
            aria-label={t('components.ui.pagination.label', 'Страницы')}
            className={styles.pagination}
        >
            {fetchPageNumbers.map((page) => (
                <button
                    key={page}
                    type={'button'}
                    title={getTitle(page)}
                    className={cn(styles.item, currentPage === page ? styles.active : undefined)}
                    aria-current={currentPage === page ? 'page' : undefined}
                    onClick={() => onChangePage(getTargetPage(page))}
                >
                    {getContent(page)}
                </button>
            ))}
        </nav>
    )
}

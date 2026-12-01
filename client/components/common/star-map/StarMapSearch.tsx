import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { cn, Container, Input, Spinner } from 'simple-react-ui-kit'

import { useTranslation } from 'next-i18next/pages'

import { loadConstellations, loadDsoCatalog, loadDsoNames, loadStarCatalog, loadStarNames } from './catalogs'
import { ObjectIcon } from './ObjectIcon'
import { buildSearchIndex, matchSearchItems, SearchItem } from './searchIndex'
import { StarMapObject } from './StarMap'
import { useBodyLabels } from './useBodyLabels'
import { useKindLabels } from './useKindLabels'
import { useListNavigation } from './useListNavigation'

import styles from './styles.module.sass'

interface StarMapSearchProps {
    open: boolean
    objects?: StarMapObject[]
    /** The DSO data file currently displayed on the map ('dsos.bright.json' or 'dsos.6.json') */
    dsoCatalogFile: string
    onSelect: (item: SearchItem) => void
    onClose: () => void
}

const StarMapSearch: React.FC<StarMapSearchProps> = ({ open, objects, dsoCatalogFile, onSelect, onClose }) => {
    const { t, i18n } = useTranslation()
    const kindLabels = useKindLabels()
    const bodyLabels = useBodyLabels()

    const [query, setQuery] = useState('')
    const [items, setItems] = useState<SearchItem[] | null>(null)
    const listId = useId()

    // The name catalogs load lazily the first time search opens (FE-4); the browser's
    // HTTP cache already has them (d3-celestial fetched the same files for rendering)
    useEffect(() => {
        if (!open || items) {
            return
        }

        let cancelled = false

        void Promise.all([
            loadStarNames(),
            loadDsoNames(),
            loadConstellations(),
            loadStarCatalog(),
            loadDsoCatalog(dsoCatalogFile)
        ])
            .then(([starNames, dsoNames, constellations, starPositions, dsoPositions]) => {
                if (cancelled) {
                    return
                }

                setItems(
                    buildSearchIndex({
                        language: i18n?.language,
                        portalObjects: objects,
                        starNames,
                        dsoNames,
                        constellations,
                        starPositions,
                        dsoPositions,
                        bodyLabels
                    })
                )
            })
            // A failed catalog fetch must not leave the "loading" spinner up forever — an
            // empty index shows "nothing found" instead, and the next open retries
            .catch(() => {
                if (!cancelled) {
                    setItems([])
                }
            })

        return () => {
            cancelled = true
        }
    }, [open, items])

    // Rebuild on language change (other locale's names), on DSO catalog swap (FE-5) and
    // when the portal objects arrive (they load async via RTK Query — an index built
    // before that would silently miss them; the prop is memoized upstream, so this only
    // fires on real data changes)
    useEffect(() => {
        setItems(null)
    }, [i18n?.language, dsoCatalogFile, objects])

    const panelRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (open) {
            // The kit Input doesn't forward refs — focus the field through the panel node
            panelRef.current?.querySelector('input')?.focus()
        } else {
            setQuery('')
        }
    }, [open])

    const results = useMemo(() => (items ? matchSearchItems(items, query) : []), [items, query])
    const { activeIndex, setActiveIndex, reset, handleKeyDown: handleListKeyDown } = useListNavigation(results.length)

    const queryLongEnough = query.trim().length >= 2
    const activeItem = results[activeIndex]
    const optionId = (item: SearchItem) => `${listId}-${item.kind}-${item.id}`

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Escape') {
            onClose()
            return
        }

        if (handleListKeyDown(event)) {
            return
        }

        if (event.key === 'Enter') {
            const chosen = activeItem ?? results[0]

            if (chosen) {
                event.preventDefault()
                onSelect(chosen)
            }
        }
    }

    if (!open) {
        return null
    }

    return (
        <Container className={styles.searchPanel}>
            <div ref={panelRef}>
                <Input
                    size={'small'}
                    icon={'Search'}
                    placeholder={t('components.common.star-map.search.placeholder', 'Звезда, созвездие, планета…')}
                    value={query}
                    role={'combobox'}
                    aria-autocomplete={'list'}
                    aria-expanded={results.length > 0}
                    aria-controls={listId}
                    aria-activedescendant={activeItem ? optionId(activeItem) : undefined}
                    autoComplete={'off'}
                    onChange={(event) => {
                        setQuery(event.target.value)
                        reset()
                    }}
                    onKeyDown={handleKeyDown}
                />
            </div>

            {/* The index builds from the catalogs the first time the panel opens — a
                fraction of a second, since the map has already fetched them. Until a query
                is typed nothing needs it, so the panel opens on its hint at once; the
                loading line only shows when the visitor is actually waiting for results. */}
            {!items && queryLongEnough && (
                <div className={styles.searchStatus}>
                    <Spinner className={styles.searchSpinner} />
                    {t('components.common.star-map.search.loading', 'Загрузка каталогов…')}
                </div>
            )}

            {!queryLongEnough && (
                <div className={styles.searchStatus}>
                    {t(
                        'components.common.star-map.search.hint',
                        'Введите название звезды, созвездия, планеты или объекта'
                    )}
                </div>
            )}

            {items && queryLongEnough && !results.length && (
                <div className={styles.searchStatus}>
                    {t('components.common.star-map.search.no-results', 'Ничего не найдено')}
                </div>
            )}

            {results.length > 0 && (
                <ul
                    id={listId}
                    role={'listbox'}
                    className={styles.searchResults}
                    // Keep focus in the input so a blur doesn't race the click on a result
                    onMouseDown={(event) => event.preventDefault()}
                >
                    {/* The option itself takes the pointer — a button nested inside an option is
                        invalid ARIA. Keyboard selection (↑/↓/Enter) stays on the combobox input. */}
                    {results.map((item, index) => (
                        // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- combobox pattern: the input owns the keyboard
                        <li
                            key={`${item.kind}_${item.id}`}
                            id={optionId(item)}
                            role={'option'}
                            aria-selected={index === activeIndex}
                            className={cn(styles.searchResult, index === activeIndex && styles.searchResultActive)}
                            onMouseEnter={() => setActiveIndex(index)}
                            onClick={() => onSelect(item)}
                        >
                            <ObjectIcon
                                kind={item.kind}
                                body={item.id}
                                dsoType={item.dsoType}
                            />
                            <span className={styles.searchResultText}>
                                <span className={styles.searchResultName}>{item.name}</span>
                                <span className={styles.searchResultKind}>{kindLabels[item.kind]}</span>
                            </span>
                            {item.secondary && <span className={styles.searchResultSecondary}>{item.secondary}</span>}
                        </li>
                    ))}
                </ul>
            )}
        </Container>
    )
}

export default StarMapSearch

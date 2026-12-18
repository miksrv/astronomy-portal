import { useEffect, useState } from 'react'

import { useRouter } from 'next/router'

import { useUnsavedChangesGuard } from '@/components/common/unsaved-changes-guard'

/**
 * The page around an editor form (`/objects/form`, `/photos/form`, `/stargazing/form`): the edited
 * record's id from `?id=`, the unsaved-changes guard and the way out after a save.
 *
 * `finish(url)` is what a successful save calls: the form is locked (`finished`), the guard is off
 * and the page goes to `url`. The navigation waits for the render that switched the guard off,
 * otherwise the guard would stop its own redirect.
 */
export const useEntityFormPage = () => {
    const router = useRouter()

    const id = typeof router.query.id === 'string' && router.query.id ? router.query.id : undefined

    const [dirty, setDirty] = useState(false)
    const [finishedUrl, setFinishedUrl] = useState<string>()

    const finished = finishedUrl !== undefined

    // Leaving with unsaved changes asks first; the redirect after a save doesn't
    const guard = useUnsavedChangesGuard(dirty && !finished)

    useEffect(() => {
        if (finishedUrl) {
            void router.push(finishedUrl)
        }
    }, [finishedUrl])

    return {
        id,
        guard,
        /** For the form's `onDirtyChange` (a stable function) */
        onDirtyChange: setDirty,
        finished,
        finish: setFinishedUrl
    }
}

export default useEntityFormPage

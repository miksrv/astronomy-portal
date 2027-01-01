import { useCallback } from 'react'

import { API, ApiType, useAppDispatch } from '@/api'
import { updateUser } from '@/api/authSlice'
import { STARGAZING_RETRY_STORAGE_KEY } from '@/utils/constants'
import { getErrorMessage } from '@/utils/errors'

export interface EventBookingSubmitResult {
    bookingId?: string
    redirectedToPayment: boolean
    /** Set alongside `redirectedToPayment` — lets the caller offer a manual
     * link/button for the brief window before the browser actually navigates. */
    formUrl?: string
}

/**
 * Wraps eventsRegistrationPost with the shared submit flow: paid events redirect
 * to the bank (stashing the request for a later retry), free events resolve with
 * a booking id. Used by the initial booking form and both retry-payment call sites.
 */
export const useEventBookingSubmit = () => {
    const dispatch = useAppDispatch()
    const [bookEvent, mutationState] = API.useEventsRegistrationPostMutation()

    const submit = useCallback(
        async (request: ApiType.Events.ReqRegistration): Promise<EventBookingSubmitResult | undefined> => {
            const result = await bookEvent(request)
            const data = result && 'data' in result ? (result.data as ApiType.Events.ResRegistration) : undefined

            if (!data) {
                return undefined
            }

            if (data.payment?.formUrl) {
                sessionStorage.setItem(STARGAZING_RETRY_STORAGE_KEY, JSON.stringify(request))
                window.location.href = data.payment.formUrl
                return { formUrl: data.payment.formUrl, redirectedToPayment: true }
            }

            sessionStorage.removeItem(STARGAZING_RETRY_STORAGE_KEY)

            // The server keeps the name and the phone of a booking in the user's profile. Not before the
            // bank's redirect above: that page reads the session anew, and a render in between would
            // report a paid booking as done
            dispatch(
                updateUser({
                    ...(request.name ? { name: request.name } : {}),
                    ...(request.phone ? { phone: request.phone } : {})
                })
            )

            return { bookingId: data.bookingId, redirectedToPayment: false }
        },
        [bookEvent, dispatch]
    )

    return {
        ...mutationState,
        errorMessage: getErrorMessage(mutationState.error),
        submit
    }
}

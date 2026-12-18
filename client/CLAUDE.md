# CLAUDE.md — Frontend Quick Reference

This file supplements the root `CLAUDE.md` and `client/DESIGN.md` with frontend-specific conventions for the `client/` directory.

---

## API layer (`client/api/`)

- Endpoints are defined in `api/api.ts` (main API) and `api/apiMeteo.ts` (weather); hooks are `API.use<EndpointName>Query/Mutation()`. Request/response types are in `api/types/`, models in `api/models/` (import via `import { ApiModel } from '@/api'`). Both slices implement `extractRehydrationInfo`, so a query dispatched in `getServerSideProps` (e.g. the weather on `/observatory`) is picked up by the client hook from `__NEXT_DATA__` instead of being refetched; `removeSSRQueryCache` is for the opposite case, data handed over as props.
- Below-the-fold widgets that talk to slow hardware (cameras, the relay board) start their requests only once near the viewport (`hooks/useInView.ts`), so they never queue in front of the data the first screen needs.
- `ApiModel.Event`'s `registered`/`bookedId`/`bookingStatus`/`hasReviewed` are viewer-scoped: present on `eventGetList`/`eventGetItem`/`eventGetUpcoming` only for an authenticated request, omitted for a guest.
- `ApiModel.Permission` mirrors the backend enum; read it only through `hasPermission()`/`hasAnyPermission()` (`client/utils/permissions.ts`).

Components live in `components/common/` (shared), `components/pages/<page>/` (page-specific) and `components/ui/` (primitives) — see `client/DESIGN.md` for which to reach for.

---

## Mandatory Coding Conventions

Props as `interface`, Russian `t()` fallbacks, both locale files, kit components over native HTML — see the root `CLAUDE.md`. In addition:

### Translation namespaces per page

The dictionary is split by section (root `CLAUDE.md`, "i18n"). Every `getServerSideProps` names the namespaces its page needs on top of `translation` — `initSSRLocale(store, context, ['translation', 'objects'])`, and for guarded pages `requirePermissionSSR(store, context, permission, '/', ['translation', 'admin'])`. A component from another section (say, an `EventRow` on the profile page) means that section's namespace must be loaded too; otherwise EN visitors see the Russian default text. A key that several sections share goes to `common.*`, not to a section.

### Static text pages (Markdown)

The long texts of `/stargazing/{rules,howto,where,faq}`, `/about`, `/privacy` and `/observatory/overview` live in `client/content/<page>.<locale>.md` (RU and EN, a front matter of `title:` and `description:` on top). `loadContentPage(page, locale)` (`utils/content.server.tsx`) reads the file in `getStaticProps` and renders it to HTML with `react-markdown`, so the browser gets neither the Markdown parser nor the other language; the page shows it with `ContentText` (`components/common/content-text`). Conventions of the files:

- `##` is a section with an anchor (in the FAQ: a question, its text the answer and the FAQPage structured data); the first paragraph is ordinary text, as the rest (no lead).
- A list item opening with `### Title` is a titled item (rules, equipment); on the how-to page these are also the HowTo steps.
- Site links are plain paths (`/stargazing/faq`): the renderer adds `/en` on English pages, `ContentText` navigates them without a reload. Links to other sites open in a new tab.
- A paragraph of images only (`![alt](/photos/x.jpeg)` on adjacent lines) is a row of photos through the Next.js image optimizer, opening in the lightbox.
- A component in the middle of a text (the team carousel of `/about`) is placed by the page between parts of the text: `sectionsHtml(sections.slice(...))` renders a range of `##` sections.

A new page: add its name to `ContentPageName` (`utils/content.ts`), both files, and a page with `getStaticProps` like `pages/stargazing/rules.tsx`. The files are read at build time only (no `revalidate`), so a text change ships with the next deploy.

### Split non-JSX logic out of the component file

Each component lives in `component-name/ComponentName.tsx`. When that file accumulates non-JSX logic above/outside the component, pull it into sibling files in the same directory — the goal is a `.tsx` file that reads mostly as markup and wiring, not helper code:

| What                                                                             | Goes to        |
| -------------------------------------------------------------------------------- | -------------- |
| Pure helper functions (formatters, parsers, calculators, converters, validators) | `utils.ts`     |
| Grouped constants — alias/lookup maps, config objects, options lists             | `constants.ts` |
| Validation schema (e.g. `zod`)                                                   | `schema.ts`    |

Keep in the `.tsx` file: the component itself, its props `interface`, small component-local types, and any single trivial one-off constant not worth a whole file. Only split out a file when there's enough there to justify it — don't create an empty-feeling `utils.ts` for one two-line helper. Existing examples: `client/components/pages/stargazing/event-item-data/` (`utils.ts`), `client/components/pages/stargazing/event-form/` (`utils.ts` + `constants.ts` + `schema.ts`).

### RTK Query error shape

`baseQueryWithErrorTransform` in `client/api/api.ts` unwraps the raw `FetchBaseQueryError.data` into the error itself (restoring the transport-level HTTP `status`, which would otherwise be lost), so by the time an error reaches a component (via `.unwrap()` rejection or a mutation hook's `error` field), its shape is already flat — matching `ApiType.ResError`:

```ts
{
    status?: number,
    message: string,
    errors?: Record<string, string>
}
```

`message` is always present — it's the text for a generic `<Message type="error">` block. `errors` is present only when the failure is tied to specific form fields (validation), keyed by field name — pass `fieldErrors.someField` to that `Input`'s `error` prop.

Always read `error.message`/`error.errors`, not `error.data.messages` — there is no `.data` wrapper, and the old `messages`/generic-`'error'`-key convention no longer exists.

```ts
// Correct
const { message, fieldErrors } = useApiFormError(error) // client/hooks/useApiFormError.ts

// Wrong
const msg = (error as { data?: { messages?: Record<string, string> } })?.data?.messages?.error
```

Prefer the shared `useApiFormError(error)` hook (`client/hooks/useApiFormError.ts`, built on `getErrorMessage`/`getFieldErrors` from `client/utils/errors.ts`) over inlining `error.message`/`error.errors` parsing in new code, so error-shape fixes only need to happen in one place. Every form that submits to a mutation should use it rather than re-implementing its own parsing.

### Editor forms (`useEntityForm`)

Every form that creates or edits a record (an object, a photo, an event, a mailing or push campaign, a role) is a `useEntityForm` (`hooks/useEntityForm.ts`): react-hook-form with the form's zod schema (`schema.ts` next to the form, the same required fields and limits as the API's rules), the API's field errors synced onto their fields and scrolled to, the rest as `formError` (pass it to `FormActions`' `error`), the dirty flag, and filling from the loaded record once per record (`record`/`recordKey`/`toValues`: a refetch never wipes unsaved edits). Submit with `<FormLayout onSubmit={submit(onValid)}>`: validation runs on submit and scrolls to the first wrong field. The page around such a form uses `useEntityFormPage` (`?id=`, the unsaved-changes guard, `finish(url)` after a save) and `FormNotFound` for a record that doesn't exist; the mailing and push forms go through `useCampaignForm` + `CampaignForm` (a launch sends only what is saved). The public forms (login, review, booking, profile) keep their own `useForm` with the same three error hooks.

---

## Unit tests (Jest + Testing Library)

Shared mocks live in one place — reuse them instead of re-declaring a `jest.mock` factory in each test:

| Module                | Mock                                | How it applies                                                                                                                                                                                       |
| --------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `simple-react-ui-kit` | `__mocks__/simple-react-ui-kit.tsx` | automatically; accessible stand-ins (labels wired via `getByLabelText`, errors `role="alert"`, single `Select` → native `<select>`, `multiple` → checkboxes)                                         |
| `next-i18next/pages`  | `__mocks__/next-i18next/pages.ts`   | automatically; `t()` returns the Russian fallback with `{{name}}` interpolated, `i18n.language` is `ru`                                                                                              |
| `next/router`         | `__mocks__/next/router.ts`          | automatically; `useRouter` is a `jest.fn` returning a stub router — override with `jest.mocked(useRouter).mockReturnValue(...)`                                                                      |
| `@/api`               | `api/__mocks__/index.ts`            | opt-in with `jest.mock('@/api')`; every `API` hook / `util` / `endpoints.*.initiate`, `useAppSelector`, `useAppDispatch` is a `jest.fn` generated from the real slice, models and constants are real |

A node module mock (next to `node_modules`) is picked up without a `jest.mock()` call. When one test needs a different stand-in, override just that export: `jest.mock('simple-react-ui-kit', () => ({ ...jest.requireActual('@/__mocks__/simple-react-ui-kit'), Container: ... }))`. If several tests need the same different behaviour, change the shared mock instead.

---

## Verification Checklist

Run all four after any change — CI will catch failures, but run locally first:

```bash
yarn eslint:fix
yarn prettier:fix
yarn test
yarn build
```

Don't run `yarn build` while `yarn dev` is running — they share `client/.next` and the build corrupts the dev server.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

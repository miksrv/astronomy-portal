# CHANGELOG

## 4.19.5

Bug fixes, fresh libraries and a lighter stargazing page.

### Patch Changes

- The stargazing page loads faster
- Dates of events, reviews, mailings and registrations are shown in Orenburg time everywhere
- The phone and the birthday can be removed from the profile, and a profile without a gender can be saved
- A failed save no longer hides the editor form together with what was typed in it
- The form of an event says why its cover image is not accepted
- A refund the bank refused can be retried, and a booking cancelled right after the payment is refunded
- A mailing or push notification without recipients left is completed instead of hanging
- Error messages follow the language of the site
- A deleted review disappears from a long list at once
- The menu marks the current page in filtered lists too

## 4.19.4

Editor forms work the same everywhere and catch mistakes before saving.

### Patch Changes

- The object, photo, event, mailing, push notification and role forms check required fields before saving and scroll to the first mistake
- A mailing or a push notification can be launched or test-sent only once its changes are saved, so what goes out is what is on screen
- A mailing or push draft keeps its address after the first save, so a reload opens it again
- The editor of a deleted photo or event says so instead of showing an empty form
- "Registration opens in" shows the right time when registration opens more than a month later
- Mailing audiences are shown in English on the English site

## 4.19.3

### Patch Changes

- Faster pages, security and stability improvements, and bug fixes

## 4.19.2

### Patch Changes

- The observatory's numbers on the home page (frames, hours of exposure, objects) now come from its frame archive, the same as the catalog, instead of fixed figures
- The focuser is gone from "Equipment power" on the observatory page: the new one is powered over USB; the "Latest imaging nights" card beside it is shorter too

## 4.19.1

### Patch Changes

- The old address of a renamed object opened in English (`/en/objects/M_51`) now leads to the English page, not the Russian one

## 4.19.0

The objects read their frames from the observatory's archive.

### Minor Changes

- The statistics of every object (frames, exposure by filter, observing nights), its observing log and the telescope's calendar of nights now come from the observatory's own frame archive, so new nights show up on their own, within a day
- Adding an object starts from the list of objects the telescope has already shot but the catalog doesn't have yet: choose one and its name and SIMBAD data are filled in

### Patch Changes

- An object's name can be two characters long (`M1`)
- Only light frames count: darks and flats no longer add to an object's frames and exposure
- If the archive stops answering, the site keeps showing its last figures; editors see a "data as of" badge in the catalog once they are more than two days old

### For the deploy

- observatory-api 1.7.0 first (its migration too); then put its read-only key into `observatoryApi.key` (`php spark pipeline:create portal --reader` on the archive's host)
- `php spark objects:archive-names` reports the objects whose name differs from the archive's; `--apply` renames them (`M_51` → `M51`). An old address redirects to the new one (301): the API answers an old name with the renamed object. This is temporary, to be removed after May 2027 (`ObjectArchiveNames::renamedTo()` and its use in `Objects::show()`, the redirect in `client/pages/objects/[name].tsx`)
- `php spark objects:archive-sync` reports what the archive has and the catalog lacks, and what the objects still miss; `--create` makes the missing objects (name, position, category and SIMBAD data; descriptions are written afterwards in the object form), `--refresh` fills missing SIMBAD data
- Dump `objects_fits_files` and `objects_fits_filters`, then `php spark migrate`: the migration drops both tables

## 4.18.1

The star map on a phone.

### Patch Changes

- The page no longer scrolls up and down under the map: a drag always moves the sky
- The map buttons are smaller and leave more room for the sky; the zoom buttons are gone on touch screens, pinch to zoom

## 4.18.0

The star map: new things to do with it.

### Minor Changes

- Our photos on the sky: zoom in on an object and the observatory's own picture of it appears in place, at its real size and angle. A button in the photo popup takes you straight there
- What to see tonight: the Moon and planets, the best deep-sky objects and the active meteor showers for your place, each with the time it stands highest. Choose one and the map shows it at that moment
- The object card shows how high the object is through the night, its best time and how far the Moon is
- Red night mode keeps your eyes adapted to the dark
- On a phone, "Sky above you" can follow the phone: point it at the sky and the map turns with it
- The map zooms in much deeper

### Patch Changes

- New icons in the search results, the object card and the bottom bar: a cluster, a nebula, a galaxy and each planet look like themselves
- The object card is wider; its rise, set and best times are shown in the time of the chosen place

## 4.17.6

Fixes after a review of the site and the API.

### Patch Changes

- A mailing or push campaign can no longer be launched twice by a double click
- The meeting point of an event is hidden again after a declined or expired payment; only confirmed participants can leave a review
- A connection error now shows a message instead of an empty red box
- The event, photo and object forms look and behave the same: fields in groups, a warning before leaving with unsaved changes, the event description with formatting and a preview
- A photo or cover that failed to upload is now reported instead of being silently skipped
- Pages share better in messengers and search: a preview picture everywhere, correct English links, clearer image descriptions
- An API outage no longer makes event pages look deleted to search engines
- Libraries updated to their latest versions

## 4.17.5

### Patch Changes

- Libraries updated to their latest versions

## 4.17.4

### Patch Changes

- Stargazing, home and guide pages redesigned: event cards with posters, the evening's plan step by step
- Reviews show the average rating; the best and fullest reviews are picked for the widget
- The About page is easier to read
- Event posters load faster

## 4.17.3

### Patch Changes

- Text pages (rules, how trips work, where to look, FAQ, privacy, the observatory story) load less code; every section has its own link
- The observatory story links to the photos and objects instead of a random photo table
- Libraries updated to their new major versions

## 4.17.2

### Patch Changes

- Libraries updated to their latest versions; pages load a little less code

## 4.17.1

Better visibility in search engines, a faster first screen and more reliable mailings.

### Patch Changes

- Search engines: English pages are in the sitemap, and the language switch is a link they can follow
- Search engines: shorter page descriptions, the object's common name in its heading, FAQ answers in full
- Photos in the galleries have descriptions for image search and screen readers
- The main picture of a page loads first, so the first screen appears sooner
- Star map: zoom and layer buttons are named for screen readers
- Seats held by abandoned unpaid bookings are freed again
- A payment made after the booking time ran out now gets its ticket, or a refund when the seat is gone
- Emails are no longer sent twice when the mail server is slow
- Housekeeping: unused code and star map data removed, the server moved to PHP 8.4

## 4.17.0

Sharper star maps and tidier page actions; the observatory gets ready for telescope jobs from the site.

### Patch Changes

- Observatory: groundwork for telescope jobs from the site (not shown on the site yet); roles can already be given the new "telescope jobs management" privilege
- Star map: small maps are sharp on high-resolution screens
- Star map: the stray "undefined3" label near Eridanus is now υ³ Eri
- Page actions open from a compact "Actions" button next to the page title
- Page headers: filters and switches sit on the title line, the page description below it
- Photo page: equipment and object facts are laid out more cleanly
- Object page: the observing log shows each night's filters as tidy tags

## 4.16.0

The observatory page shows the telescope live, and objects are filled from the SIMBAD catalog.

### Minor Changes

- Observatory: live status of the mount, cameras, focuser, filters and roof, with a sky map of where the telescope points
- Observatory: a log of the night's events, grouped by day
- Star map: the telescope and its camera field of view, updated live
- Objects: type, angular size and other designations from SIMBAD, with a link to SIMBAD
- Object editor: grouped fields, "Find in SIMBAD", coordinates in degrees or hours, a Markdown editor with preview
- Editors: leaving a form with unsaved changes asks first

### Patch Changes

- Objects: corrected coordinates of M 94, NGC 1961, IC 405 and NGC 7640
- Paging to the next object no longer shows the previous photo while the next one loads
- New objects keep their categories

## 4.15.3

- Star map: layers that are on now stand out as filled buttons, the same as on the photo page
- Star map settings: switches, a sky/horizon toggle, Milky Way and planets in their groups
- Star map settings: Constellations and Grid & lines fold away and show how many layers are on
- Star map: panels, popup and captions match the rest of the site
- Editors: add, edit, statistics and other page actions live in one "⋯" menu in the top right corner of the page; restarting a photo's plate solve is in it too
- Photo gallery: the "Show more" button spans the whole grid right under it, without the photo count line

## 4.15.2

- Before/after slider lines the two photos up by their stars: same rotation, scale and position
- Paging to the next photo no longer shows the previous picture while the next one loads

## 4.15.1

- Faster pages: the home, stargazing and star map pages are cached for guests, every page carries only its own dictionary, the gallery shows 48 photos at a time and loads the rest on demand, the star map scripts are a third of their size
- Pictures: the first-screen image is announced to the browser early, social previews are light JPEGs, the image optimizer gets enough time on the small server and no longer keeps a failed attempt for a year, the deploy checks that it works
- Dates on Russian pages are Russian in the server-rendered HTML, not English until the page hydrates
- Mobile: pinch zoom is allowed again, controls are at least 44 px tall, the star map's bottom strip shows it scrolls
- Search engines: honest sitemap dates, no canonical on pages that are not indexed, valid link attributes
- Views are counted once the page is open, not on every server render or crawler fetch
- Unsubscribing from the mailing asks for a click; the links use random ids
- Fixes: the address of an event without registration is visible on the home page; the lights widget no longer fails when the relay is missing; login return links cannot point off-site
- Housekeeping: editor forms and the date picker are translated, unused code and packages removed

## 4.15.0

- Redesigned objects catalog and object pages: what is visible tonight, exposure by filter, observing log
- Redesigned observatory dashboard: can the telescope shoot now, weather, Sun and Moon, the night ahead
- Redesigned photo gallery and photo page: large viewer, zoom, scale bar, before/after slider, shooting history
- Photos are plate-solved: objects labelled on the picture, RA/Dec grid and compass, measured field and rotation
- Object pages without a photo show the DSS2 sky survey
- Faster and cacheable public pages

## 4.14.0

- Faster first load on every page, lighter images, no content jumps while loading

## 4.13.0

- New night design across the whole site, better on phones and with the keyboard
- Star map and object pages get link previews

## 4.12.1

- Faster loading of pages and photos

## 4.12.0

- Star map becomes an online planetarium: horizon view, any place and time, search, object details, shareable links

## 4.11.0

- Videos in stargazing galleries

## 4.10.0

- Reworked event page; notifications and clearer form errors

## 4.9.1 – 4.9.2

- Redesigned emails and events list; push notifications for guests

## 4.9.0

- Push notifications about stargazing events

## 4.8.0

- Event galleries filtered by photographer; roles and permissions; batch photo upload

## 4.7.0 – 4.7.5

- Events: venue map, calendar file and QR ticket, reviews prompt, refunds, statistics
- Logging out signs you out on all devices; redesigned profile

## 4.6.0 – 4.6.3

- Paid tickets with online payment; sign in by email link
- Privacy policy, FAQ, rules and location pages; redesigned home page

## 4.5.0 – 4.5.5

- Reviews for stargazing events; profile page; newsletters to event participants

## 4.4.0

- Star map settings; photo view counter; users list

## 4.3.0

- Email newsletter about stargazing events

## 4.1.0 – 4.2.0

- Registration for stargazing events with QR check-in; interactive star map; telescope workdays

## 4.0.1 – 4.0.18

- Photo gallery, object categories, observatory overview and weather charts, sitemap, new logo

## 4.0.0

- Fully redesigned site, English version

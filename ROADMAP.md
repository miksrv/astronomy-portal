# Project ROADMAP

Planned features for the Astronomy Observatory Portal. Each one with a spec is detailed in `features/`; once shipped, the spec is deleted and the feature is recorded in `CHANGELOG.md`.

| ID      | Title                              | Status  | Spec                                                       |
|---------|------------------------------------|---------|------------------------------------------------------------|
| FEAT-25 | Admin Dashboard (`/admin`)         | Planned | [features/admin-dashboard.md](features/admin-dashboard.md) |
| FEAT-30 | Observatory Agent: live status + telescope jobs from the site | Phase 1 (status) in 4.16.0, phase 2 (jobs, repeat, human start; the supernova patrol dropped — recurring targets are repeated jobs) built in 4.17.0 with its UI hidden (`TELESCOPE_JOBS_ENABLED`) until it is presented | [features/observatory-agent.md](features/observatory-agent.md) |
| FEAT-32 | Observatory section: summary page split into Equipment (`/observatory/equipment`, public) and Nights (`/observatory/nights`) | Discussion | [features/observatory-pages.md](features/observatory-pages.md) |
| —       | Sold-out event waitlist / notify-me (the "Места закончились" panel in `EventUpcoming` has no opt-in; no backend) | Idea | — |

# Feature Research — Email Node

**Domain:** AI-augmented inbox tool × 3D / spatial data visualization web app
**Researched:** 2026-05-16
**Confidence:** HIGH (competitor landscape, table-stakes), MEDIUM (3D-spatial novelty — few direct precedents)
**Project constraint reminder:** Single-user v1 (project owner), desktop browser only, Gmail-only, no compose, no Pub/Sub. The PROJECT.md `Out of Scope` list is law — anti-features below mirror it verbatim, not as suggestions but as commitments.

---

## Executive Take

The "AI inbox" category in 2024–2026 (Shortwave, Superhuman, HEY, native Gmail+Gemini) has converged on one shape: a *list* with AI sorting and AI drafting bolted on. Table stakes for that category are now: Gmail OAuth, AI-categorized inboxes (Imbox/Feed/Paper Trail in HEY, Split Inbox in Superhuman, Bundles in Shortwave), AI-drafted replies, and natural-language search. Email Node deliberately competes on *none* of those axes except the first. Its differentiation is **spatial legibility** — the assertion that a 3D galaxy reveals "who's been talking to you and what about" in one glance, which a list cannot do at any scroll speed.

That framing changes what's table stakes. The category-level table stakes (auto-reply, follow-up reminders, snooze) are *anti-features* here. The product-level table stakes are narrower: the auth/sync/triage spine that makes "this is actually my inbox" believable, plus the privacy posture that makes sending to Claude defensible. Everything else is service to the metaphor.

Reference precedents for the spatial half are weaker. Obsidian's Graph View is the closest, but it operates on hundreds of nodes representing notes a user explicitly wrote — not 10k–100k emails a user passively received. Are.na's network views and Refind are content-discovery surfaces with curatorial intent, not triage. There is no shipped "3D inbox" product. That is the opportunity and the risk: there are no patterns to copy for "click a planet → read your mail," so we will invent UX and discover during build which moves feel obvious and which feel cute-but-bad.

**The single most load-bearing UX decision:** how the 3D view connects to the reading surface. Get the click-node-to-read-mail flow tight and the metaphor sells itself; get it wrong and the galaxy is a screensaver in front of a list.

---

## Feature Landscape

### Table Stakes (Users Expect These — Missing = App Is Broken)

These are the bare minimum to credibly call this "a Gmail client with a 3D view," not a demo. Single-user constraint is applied: anything that exists only to serve onboarding strangers is demoted.

| Feature | Why Expected | Complexity | Dependencies |
|---------|--------------|------------|--------------|
| **TS-01 Gmail OAuth2 flow** — Authorize against Google, exchange code for tokens, store refresh token securely. | Literally the only way data enters the app. Without it the rest is fiction. | M | none |
| **TS-02 Token refresh + re-auth on 401** — Detect expired access tokens, refresh transparently; surface a re-consent UI when the refresh token is revoked. | OAuth tokens *will* expire. A demo that breaks the next morning is not a product. | M | TS-01 |
| **TS-03 Initial progressive sync (recent → historical)** — Pull last 30 days first, then stream older months in background; respect Gmail API quota (250 units/user/sec, 15K/min). | First-render-in-5-seconds requirement (PROJECT.md `Constraints`) is unmeetable without progressive sync. Full-inbox-blocking-on-start = abandonment. | L | TS-01 |
| **TS-04 Incremental sync after initial** — Periodic poll (`history.list` against last `historyId`) to pick up new mail without re-downloading the world. | An inbox that doesn't update is a screenshot. Pub/Sub is explicitly out of scope, so polling is the contract. | M | TS-03 |
| **TS-05 Email reading surface (subject, sender, date, body)** — Side drawer or modal that opens on node click and shows real threads, real text. | The galaxy is navigation; users must still *read* their email. There is no version of this app where this is optional. | M | TS-03 |
| **TS-06 Core triage actions** — Archive, Star/unstar, Mark read/unread, Move to Trash (with confirm). Project doc locks this set. | These are the four highest-value verbs on Gmail. Without them the app is a viewer, not an inbox. Snooze/labels-as-actions are explicitly v2. | M | TS-05 |
| **TS-07 Thread-aware actions** — Triage applies to whole threads, not individual messages, matching Gmail's mental model. | Gmail conversation-collapsing is what users assume. Acting on a single message in a thread silently surprises everyone. | S | TS-06 |
| **TS-08 Search by sender / subject / keyword** — At minimum a text input that calls `messages.list?q=...` and either highlights matching nodes or opens results in a list pane. | Galaxy navigation works for browsing. It does not work for "where's the receipt from June." Without search, the app *forces* a tab back to gmail.com, defeating its own purpose. | M | TS-03, TS-05 |
| **TS-09 Loading / empty / error states** — Spinners on sync, "no emails match," "Gmail returned 429 — backing off," "Brandfetch unreachable, falling back." | A 3D scene that silently freezes during a 429 is unrecoverable UX. Owner is the only user but is also a staff engineer who will not tolerate ambiguity. | S | each surface |
| **TS-10 Exponential backoff on rate limit / network failure** — Catch 429/5xx, retry with jitter, never tight-loop the Gmail API. | Tight polling exhausts quota in under a minute. Documented Gmail best practice. | M | TS-03 |
| **TS-11 Disconnect / revoke Gmail** — Single button: revoke OAuth token at Google, clear local caches, return to "connect your Gmail" screen. | Trust gesture. Single-user app, but the user is also the privacy-conscious owner. Also useful for "I want to test the fresh-install flow again." | S | TS-01 |
| **TS-12 Privacy disclosure in UI (not just docs)** — Plain-language banner or settings panel: "Subjects + sender + a content snippet are sent to Anthropic for classification. Full bodies are sent only when you click 'summarize.'" Toggle to disable AI features. | PROJECT.md `Constraints` mandates this in UI copy, not docs. Single-user-but-still-the-owner's-mailbox. | S | TS-05 |
| **TS-13 Local cache of logos, embeddings, classifications** — Once we've embedded a sender or fetched a logo, never do it again. | PROJECT.md `AI cost discipline` constraint. Without this, every restart is a paid Anthropic event. | M | TS-03 |
| **TS-14 Open-in-Gmail deep link** — Each thread has an "Open in Gmail" link to `mail.google.com/mail/u/0/#inbox/<threadId>`. | Compose is explicitly out of scope; the entire reply / forward / attach surface punts to Gmail. This link is the punt. | S | TS-05 |
| **TS-15 Render up to ~1,000 visible nodes ≥ 30 fps** — InstancedMesh-based rendering, sprite logos via texture atlas, LOD for distant clusters. | PROJECT.md `Performance` constraint. Naive Three.js with 1k separate `Mesh` instances = 1k draw calls/frame = unusable. | L | TS-03 |
| **TS-16 Camera controls (orbit, zoom, pan)** — Standard Three.js OrbitControls or equivalent, with sane bounds (don't let user zoom into infinity or invert through the origin). | Listed in PROJECT.md `Active Requirements`. The galaxy is unusable without them. | S | TS-15 |

**Single-user-constraint downgrades** (would be table-stakes for SaaS, optional here):

- **User onboarding tour / empty-state pedagogy** — The user *is* the project owner; he knows what the galaxy means. A 30-second README welcome page suffices. Demoted to nice-to-have.
- **Account settings / profile UI** — There's no profile. There's a "disconnect Gmail" button (TS-11). That's the entire settings surface needed for v1.
- **Email notifications / unread badges in OS tray** — The user already gets these from Gmail. Duplicating them is noise.
- **Granular permission consent screens** — Google's OAuth consent screen handles this. Custom consent UI is SaaS theater for a single-user app.
- **Password reset / account recovery** — There is no app account. Auth is "is this OAuth refresh token still valid?"
- **Privacy policy / terms of service pages** — A short PRIVACY.md in-repo plus the in-UI disclosure (TS-12) covers it. No legal page needed because there is no public.
- **GDPR data-export endpoint** — All data is the user's Gmail data and lives in Gmail; deleting the local cache (TS-11) is the export-equivalent.

---

### Differentiators (Where the Product Actually Competes)

These features are *why someone would use this instead of Gmail.com*. They map directly to the PROJECT.md `Core Value`: "Looking at the universe should immediately reveal who's been talking to you and what about."

| Feature | Value Proposition | Complexity | Dependencies |
|---------|-------------------|------------|--------------|
| **D-01 Sender → company node grouping** — Collapse `bob@stripe.com`, `noreply@stripe.com`, `invoices@stripe.com` into one Stripe node sized by total volume. | The single biggest cognitive win: an inbox of "things" not "messages." Without this the galaxy is just thousands of points. | M | TS-03 |
| **D-02 Topic-cluster galaxies (Work / Finance / Newsletters / Personal / …)** — Embed each company's content; cluster companies into 4–8 named galaxies via Claude + embeddings + label-signals from Gmail. | The "at a glance" moment lives or dies here. Topic galaxies are what make the universe legible. Mid-step: clustering via embedding distance (cheap), naming via Claude (one call per cluster). | L | D-01, TS-13 |
| **D-03 3D galaxy-of-clusters scene (Threlte)** — Force-directed (or pre-computed UMAP-style) layout where intra-cluster gravity is high and inter-cluster gravity is low; nodes are spheres or billboarded sprites. | This *is* the product. Inspiration is FF13 Crystarium × solar-system orbital. Get the scene composition right and the rest follows. | XL | D-01, D-02, TS-15 |
| **D-04 Volume-based node scaling** — Node radius ∝ log(email count). Log scale, not linear, or the 47-email Stripe node will dwarf the 3-email family node into invisibility. | A "Stripe sent me 800 emails" gut-punch you cannot get from any list view. Glance-able. | S | D-01, D-03 |
| **D-05 Brandfetch logos on nodes** — Each company node textured with its logo via Brandfetch API (free tier, 500k/mo, no attribution required), with favicon and letter-glyph fallbacks. | The instant-recognition layer. A galaxy of unlabeled spheres is abstract; a galaxy of Amazon-Stripe-Vercel-NYT logos is *your inbox*. | M | D-01, TS-13 |
| **D-06 Click node → side drawer with thread list + Claude summaries** — Tap Stripe → drawer slides in with threads grouped by Claude-generated short summaries ("47 payouts, 3 disputes, 2 product updates"). | The bridge from spatial view to reading. The single most load-bearing UX touchpoint in the app. | L | TS-05, D-01 |
| **D-07 On-demand Claude summary per thread** — User explicitly clicks "summarize" on a thread; only then does full body content go to Anthropic. | Cost discipline (PROJECT.md) and privacy posture (only-on-explicit-request body transmission). | M | TS-13, TS-12 |
| **D-08 Galaxy-relayout on significant new mail** — When the topic distribution shifts non-trivially, re-cluster in the background and animate nodes to their new positions without yanking the camera. | PROJECT.md `Active Requirement`. Camera position is sacred — relayout must respect it. | L | D-02, D-03 |
| **D-09 Smooth camera flights ("focus on this galaxy")** — Click a galaxy or use a keyboard shortcut to dolly-and-frame; eased cubic-bezier camera tween. | The motion sells the spatiality. Snap-cut camera moves feel like a slideshow; smooth flights feel like a place. Borrow from Cesium / Mapbox flyTo idioms. | M | TS-16, D-03 |
| **D-10 Triage from the 3D view without losing camera position** — Drawer overlays the scene; archive/star/etc actions don't trigger relayouts that reframe the user. | The metaphor breaks the moment "archive an email" yanks the camera. Triage must feel like an in-place action. | M | TS-06, D-06 |
| **D-11 Sender importance signals reflected visually** — Read-rate, reply-rate, recency encoded into node hue, glow, or orbit speed (pick one — don't encode all three or it becomes noise). | Differentiates "the sender I always ignore" from "the sender I always reply to." This is signal Gmail's UI never shows. | M | D-01 |
| **D-12 "What's new since I last looked"** — Visual highlight (pulse, ring, gentle scale-up) on nodes that have unread mail since the last session. | The competing list-views all do unread-counts in a sidebar; doing it spatially is the differentiator. | S | TS-04, D-03 |
| **D-13 Aggressive caching layer** — Logos cached by domain forever; embeddings cached by message-id; classifications cached until the user explicitly re-clusters. | PROJECT.md `AI cost discipline`. Already in table-stakes (TS-13); the *differentiator* is making it visible: "cached" badges, "last refresh" timestamps, manual "re-cluster everything" button. | S | TS-13 |
| **D-14 Keyboard-first navigation** — Tab to next galaxy, Enter to focus, J/K for next/prev thread in drawer, E for archive, S for star, # for delete (Gmail conventions). | Owner persona is "Master Programmer" — keyboard speed matters. Also unlocks the demo move of zero-mouse triage. | M | TS-06, D-09 |
| **D-15 Camera presets / "tour mode"** — Top-down map view, isometric orbit, focus-on-galaxy, "fly through every cluster" idle animation for screensaver-y demos. | Demo-ability is part of the project intent (PROJECT.md mentions "Demo + share is the priority"). Tour mode is the screenshare moment. | M | D-03, D-09 |
| **D-16 Inbox-zero / "all read" celebration** — When everything in a galaxy is read or archived, dim it or collapse it. When *everything* is, a Crystarium-style crystal-cascade effect. | The FF13 aesthetic earns its keep here. Cheap to add once the scene exists; high impact for shareability. | S | D-03, TS-06 |
| **D-17 Time-travel scrub** — Slider for "show me the galaxy as of three months ago." Re-renders with that point-in-time email set. | Reframes inbox as *history* not *queue*. The PROJECT.md framing line is "traversing your inbox should feel like reading the past." This makes that literal. | L | TS-03, D-03 |
| **D-18 Manual cluster correction** — User can drag a company node from one galaxy to another and the classifier learns ("treat Patreon as Personal not Newsletters from now on"). | Trust-builder. Pure ML clustering will get edge cases wrong; the ability to *fix* them is what makes a single user keep using it. | M | D-02 |
| **D-19 "Why is this here?" tooltip on nodes** — Hover a node, see the Claude classification rationale ("Grouped into Finance because: 73% of subjects mention payments, invoices, or receipts"). | AI-transparency feature. Counters the "black box" critique that plagues 2024–2026 AI inbox tools (FTC has flagged exactly this disclosure pattern). | M | D-02 |

---

### Anti-Features (Deliberately Excluded — With Reasoning)

These are features the category *teaches* users to expect, but Email Node refuses on purpose. Every row here is a line of defense against scope creep. The first six come straight from PROJECT.md `Out of Scope`; the remainder follow the same principle.

| Feature | Why Tempting | Why Excluded | What to Do Instead |
|---------|--------------|--------------|--------------------|
| **AF-01 In-app compose / reply** | Every email client has it; absence feels broken. | MIME, attachments, rich-text editors, send-as, signatures, draft sync — this is *months* of scope and an entire bug surface. None of it serves the visualization thesis. | TS-14: Open-in-Gmail deep link on every thread. Gmail's editor is already excellent. |
| **AF-02 Multi-account / multi-user / SaaS billing** | "What if a friend wants it?" | Adds auth, isolation, per-tenant DB schemas, billing, support — all before the visualization is proven. PROJECT.md locks v1 to single-user. | Single OAuth token in local config. Re-evaluate at v2 if demo earns it. |
| **AF-03 Outlook / Microsoft Graph / IMAP support** | Coverage. | Gmail's labels, threads, and search semantics are what make clustering feasible. IMAP loses thread context; Outlook's categories don't map cleanly. v2 conversation. | Gmail-only. Don't even build the abstraction layer that would make it possible — premature abstraction. |
| **AF-04 Local AI inference (Ollama, transformers.js, etc.)** | Privacy story; offline mode. | Quality drop at v1 budget is severe; constrains hardware; constrains the framework choices. PROJECT.md treats privacy via disclosure (TS-12), not by avoiding cloud AI. | Claude API only. Document the trust posture in UI (TS-12). |
| **AF-05 Mobile / responsive design** | "It should work on my phone." | 3D galaxy navigation via touch is its own product. Pinch-zoom-rotate on 1000-node WebGL is a hellscape. Demo audience is laptops. | Detect mobile, show a "desktop browser required" page with a screenshot. Maybe iPad-passable if it falls out for free, but no design effort spent. |
| **AF-06 Real-time push via Gmail Pub/Sub** | Modernity flex. | One user does not need sub-second inbox latency. Pub/Sub requires GCP topic setup, watch renewal every 7 days, and a public HTTPS endpoint — operational complexity that buys nothing for a single user. | Poll `history.list` every 30–60s. Trivially fast enough. |
| **AF-07 AI auto-reply / Ghostwriter-style drafting** | Shortwave, Superhuman, and Gmail-Gemini all do it; absence will be noticed in the demo. | Compose is out of scope (AF-01). Auto-replies require compose. The product thesis is *reading and triage*, not *output*. | None. If the demo viewer asks, the answer is "this is a triage tool; reply in Gmail." |
| **AF-08 Snooze / scheduled-send / send-later / follow-up reminders** | Table stakes in the AI-inbox category since 2023. | Adds a state machine (snoozed→reappears, reminder→fires) and a notification surface. Triage scope is locked to Archive/Star/Read/Delete in PROJECT.md. | Defer to v2. If the user wants snooze, they have Gmail. |
| **AF-09 Custom labels-as-actions (apply Gmail labels from the drawer)** | Power-user reflex. | Gmail labels are used as *signals* for clustering (PROJECT.md `Context`), not as a target for user actions. Mixing label-as-input and label-as-output muddies the model. | The clustering is the labeling layer. If a user really wants to label, they do it in Gmail. |
| **AF-10 Email rules / filters / automation** | "I want all Stripe emails archived automatically." | An entire DSL and config UI for a one-user app is staff-hours that don't ship the metaphor. Plus Gmail filters already exist and apply server-side. | Use Gmail's native filter UI. Email Node respects whatever you set there. |
| **AF-11 Calendar / Meet / Tasks integration** | Spike, Shortwave, and Superhuman all bundle calendar. | Scope explosion; off-thesis. The product is *inbox visualization*, not productivity suite. | None. |
| **AF-12 Conversation view / thread expansion in the drawer with per-message granularity** | Gmail does it; users will assume it. | Triage scope is thread-level (TS-07). Per-message threading adds UI complexity for a marginal v1 gain. | Drawer shows thread-level summaries + a "show full thread" expand to a read-only render. Not editable, not per-message-actionable. |
| **AF-13 Animated email-arrival fireworks / particle systems** | "Wouldn't it be cool if a new email shot a comet into the galaxy." | Cute on demo, exhausting on daily use, performance-hostile in a 1000-node scene. The PROJECT.md aesthetic note is "the product IS the metaphor — not a list with a fancy header" — same principle applies to motion. | D-12 (subtle pulse on the affected node) is enough. No comets. |
| **AF-14 User-customizable color themes / "skin the galaxy"** | Personalization expectation. | One user. The owner can edit a CSS variable. | Hard-code a single FF13-Crystarium-inspired palette. |
| **AF-15 Public sharing / "share my galaxy" social links** | Viral hook. | Sharing an inbox visualization, even anonymized, leaks sender identities (it's a galaxy of *logos*). Massive privacy hazard for marginal gain. | Screenshots only. The user shares those themselves if they want to. |
| **AF-16 Analytics / dashboards / "you got 47% more email this month"** | Quantified-self crowd. | Off-thesis (the *galaxy* is the analytics; an extra dashboard is redundant). | None. The shape of the galaxy *is* the analytic. |
| **AF-17 Onboarding tour, tooltips overlay, "press ? for help"** | Standard for SaaS. | Single-user app where the user designed the product. Adding a tour is solving a problem that doesn't exist. | A README in the repo. Maybe one-line hint text on first launch ("click a planet to read mail"). |
| **AF-18 Plugin / extension system** | Devloper hype. | Premature platformization. Build the product first; if v2 is multi-user, *then* consider extensibility. | Hard-coded behaviors. |

---

## Feature Dependencies

```
TS-01 Gmail OAuth2
    ├── TS-02 Token refresh
    ├── TS-11 Disconnect
    └── TS-03 Initial progressive sync
            ├── TS-04 Incremental sync ──> TS-10 Backoff
            ├── TS-13 Local cache
            │       └── D-13 Visible cache layer
            ├── TS-15 1k-node rendering ──> TS-16 Camera controls
            │       └── D-03 3D galaxy scene (XL — the centerpiece)
            │               ├── D-04 Volume-scaled nodes
            │               ├── D-09 Smooth camera flights
            │               ├── D-12 New-mail pulse
            │               ├── D-15 Camera presets
            │               ├── D-16 Inbox-zero celebration
            │               └── D-17 Time-travel scrub
            ├── TS-05 Reading surface (drawer)
            │       ├── TS-06 Triage actions ──> TS-07 Thread-aware
            │       │       └── D-10 In-place triage
            │       ├── TS-08 Search
            │       ├── TS-12 Privacy disclosure
            │       ├── TS-14 Open-in-Gmail
            │       └── D-06 Drawer w/ summaries
            │               └── D-07 On-demand summary
            ├── D-01 Sender → company grouping
            │       ├── D-04 Volume scaling
            │       ├── D-05 Brandfetch logos
            │       ├── D-11 Importance signals
            │       └── D-02 Topic clustering
            │               ├── D-08 Relayout on new mail
            │               ├── D-18 Manual correction
            │               └── D-19 "Why is this here?"
            └── TS-09 Loading/error states (cross-cuts everything)

D-14 Keyboard nav — depends on TS-06, D-09 (and is a polish layer over the whole app)
```

### Critical-Path Notes

- **D-03 (the 3D scene) is the XL keystone.** Six differentiators depend on it. It must work before any of the visualization-polish features ship.
- **D-01 (company grouping) gates four other differentiators.** It is the cheapest high-leverage move in the project — domain-collapsing is a string-manipulation task, not an AI task.
- **D-02 (topic clustering) is L complexity but blocks the highest-value differentiators (D-08, D-18, D-19) and the entire "galaxy" mental model.** Without it, D-03 renders one undifferentiated cloud of nodes.
- **TS-10 (backoff) cross-cuts everything that touches Gmail.** Build it once as a wrapping client; do not let retry logic spread across the codebase.
- **D-06 (drawer with summaries) is the load-bearing UX bridge.** It is the *only* path from spatial-view to reading-mail. If it's awkward, the whole product is awkward. Build it early and use it as the canary.
- **D-10 (triage doesn't move the camera) is a non-obvious constraint** that informs how relayout, animation, and state-management are designed from day one. Adding it late means rewriting the scene-update loop.

---

## MVP Definition

### Launch With (v1 — required for the demo to be honest)

The strict minimum for "this is a Gmail client whose primary navigation is a 3D galaxy." Every item here is either Table-Stakes or a *foundational* differentiator without which the metaphor doesn't render.

- [ ] TS-01 Gmail OAuth2
- [ ] TS-02 Token refresh + re-auth
- [ ] TS-03 Progressive sync (recent → historical)
- [ ] TS-04 Incremental sync (poll-based)
- [ ] TS-05 Reading drawer
- [ ] TS-06 Triage: Archive / Star / Read-toggle / Delete-with-confirm
- [ ] TS-07 Thread-aware actions
- [ ] TS-08 Search (sender/subject/keyword)
- [ ] TS-09 Loading + error states
- [ ] TS-10 Exponential backoff
- [ ] TS-11 Disconnect Gmail
- [ ] TS-12 In-UI privacy disclosure + AI toggle
- [ ] TS-13 Local cache (logos, embeddings, classifications)
- [ ] TS-14 Open-in-Gmail deep link
- [ ] TS-15 1k-node performant rendering (InstancedMesh + sprites)
- [ ] TS-16 Camera controls (orbit/zoom/pan)
- [ ] D-01 Company-node grouping
- [ ] D-02 Topic clustering with named galaxies
- [ ] D-03 3D galaxy scene
- [ ] D-04 Volume-scaled nodes
- [ ] D-05 Brandfetch logos (with favicon + letter fallback)
- [ ] D-06 Drawer with Claude summaries
- [ ] D-07 On-demand thread summary
- [ ] D-08 Camera-respecting relayout on new mail
- [ ] D-09 Smooth camera flights
- [ ] D-10 In-place triage from galaxy

### Add After v1 Ships (v1.x — high-value polish)

These multiply the v1 experience but are not required for the metaphor to land.

- [ ] D-11 Sender importance signals (visual encoding) — trigger: after watching v1 in real use for two weeks, pick the single most useful signal (read-rate vs reply-rate vs recency) and encode just that one.
- [ ] D-12 "New since last visit" pulse — trigger: as soon as TS-04 is reliable.
- [ ] D-13 Visible cache controls (manual re-cluster, last-refresh badges) — trigger: first time the owner wants to force a re-cluster and realizes there's no button.
- [ ] D-14 Keyboard nav — trigger: after the owner uses the app for a week and starts wanting Vim bindings.
- [ ] D-15 Camera presets / tour mode — trigger: before the first demo recording.
- [ ] D-16 Inbox-zero celebration — trigger: after the owner first reaches inbox-zero in the app.
- [ ] D-18 Manual cluster correction — trigger: first time Claude clusters something obviously wrong and the owner has no recourse.
- [ ] D-19 "Why is this here?" tooltip — trigger: same as D-18.

### v2+ (Conscious Defer)

- [ ] D-17 Time-travel scrub — large engineering investment (historical-state recomputation); ship after v1.x has proven the metaphor stickiness.
- [ ] Multi-account / multi-user (AF-02 promotion) — only if there's external demand after a public demo.
- [ ] Snooze / scheduled-send (AF-08 promotion) — only if the owner finds himself wanting it in daily use; otherwise stay out of scope forever.
- [ ] Mobile-companion view (AF-05 partial promotion) — *read-only* phone view ("what does my galaxy look like right now") might be feasible without touching the triage problem. Strictly v2.
- [ ] Outlook support (AF-03 promotion) — only with a serious product case; the abstraction cost is high.

---

## Feature Prioritization Matrix

Compressed view of the same data above, sorted for planning.

| Feature | User Value | Implementation Cost | Priority |
|---------|-----------:|--------------------:|:--------:|
| TS-01 OAuth2 | HIGH | MEDIUM | P1 |
| TS-02 Token refresh | HIGH | MEDIUM | P1 |
| TS-03 Progressive sync | HIGH | LARGE | P1 |
| TS-04 Incremental sync | HIGH | MEDIUM | P1 |
| TS-05 Reading drawer | HIGH | MEDIUM | P1 |
| TS-06 Triage | HIGH | MEDIUM | P1 |
| TS-07 Thread-aware | HIGH | LOW | P1 |
| TS-08 Search | HIGH | MEDIUM | P1 |
| TS-09 Loading/error | HIGH | LOW | P1 |
| TS-10 Backoff | HIGH | MEDIUM | P1 |
| TS-11 Disconnect | MEDIUM | LOW | P1 |
| TS-12 Privacy UI | HIGH | LOW | P1 |
| TS-13 Cache | HIGH | MEDIUM | P1 |
| TS-14 Open-in-Gmail | HIGH | LOW | P1 |
| TS-15 1k-node render | HIGH | LARGE | P1 |
| TS-16 Camera controls | HIGH | LOW | P1 |
| D-01 Company grouping | HIGH | MEDIUM | P1 |
| D-02 Topic clusters | HIGH | LARGE | P1 |
| D-03 3D galaxy | HIGH | XL | P1 |
| D-04 Volume scaling | HIGH | LOW | P1 |
| D-05 Brandfetch logos | HIGH | MEDIUM | P1 |
| D-06 Drawer + summaries | HIGH | LARGE | P1 |
| D-07 On-demand summary | HIGH | MEDIUM | P1 |
| D-08 Relayout w/ camera | HIGH | LARGE | P1 |
| D-09 Camera flights | MEDIUM | MEDIUM | P1 |
| D-10 In-place triage | HIGH | MEDIUM | P1 |
| D-11 Importance signals | MEDIUM | MEDIUM | P2 |
| D-12 New-mail pulse | MEDIUM | LOW | P2 |
| D-13 Cache controls | MEDIUM | LOW | P2 |
| D-14 Keyboard nav | MEDIUM | MEDIUM | P2 |
| D-15 Camera presets | MEDIUM | MEDIUM | P2 |
| D-16 Inbox-zero celebration | LOW | LOW | P2 |
| D-17 Time-travel | HIGH | LARGE | P3 |
| D-18 Manual correction | MEDIUM | MEDIUM | P2 |
| D-19 "Why is this here?" | MEDIUM | MEDIUM | P2 |

**Priority key:** P1 = ship in v1 (foundation); P2 = ship in v1.x once v1 is solid; P3 = explicit v2.

---

## Competitor Feature Comparison

| Feature | Shortwave (2025) | Superhuman (2025) | HEY | Mimestream | Native Gmail + Gemini | **Email Node** |
|---------|------------------|-------------------|-----|------------|----------------------|----------------|
| Inbox sorting | AI "Bundles" by priority | "Split Inbox" workstreams | Imbox / Feed / Paper Trail (manual screening) | Gmail labels & categories | Categories + Smart Inbox | **3D topic galaxies (D-02)** |
| Sender grouping | Per-sender threads, list view | Per-sender list | Aggressive screening of new senders | None | None | **Company-node aggregation (D-01)** |
| AI summaries | Inline per-thread | "Ask AI about your inbox" | None | None | "Help me read" Gemini summaries | **On-demand per-thread (D-07)** |
| AI drafting | Ghostwriter (style-learned) | "Write with AI" tone-matched | None | None | Help me write | **Explicitly excluded (AF-07)** |
| Triage actions | Archive, snooze, todo-ify, label | Archive, snooze, split, remind | Archive, "set aside," "reply later" | Full Gmail set | Full Gmail set | **Archive / Star / Read / Delete only (TS-06)** |
| Search | NL search via AI | Fast keyword + AI | Keyword | Keyword (very fast) | Keyword (best in class) | **Keyword via Gmail `q=` (TS-08)** |
| Compose | Full editor | Full editor + AI | Full editor | Full editor | Full editor | **Punt to gmail.com (TS-14, AF-01)** |
| Snooze / reminders | Yes | Yes | "Set aside" | Yes | Yes | **Excluded (AF-08)** |
| Calendar integration | Yes | Yes | No | Read-only invite display | Yes (Google Calendar) | **Excluded (AF-11)** |
| Multi-account | Yes | Yes | Yes | Yes (grouped) | Yes | **Single account, single user (AF-02)** |
| Mobile apps | iOS + Android | iOS + Android + Mac/Win | iOS + Android + Web | macOS + iOS only | All platforms | **Desktop browser only (AF-05)** |
| Spatial / 3D view | No | No | No | No | No | **The entire thesis (D-03)** |
| Privacy disclosure UI | Privacy policy doc | Privacy policy doc | Strong marketing emphasis | Strong (Gmail API, no servers) | Buried in settings | **In-UI banner + toggle (TS-12)** |

**What the category nails:** AI categorization (Shortwave's Bundles, Superhuman's Split Inbox) genuinely reduces triage time. Native-Gmail clients (Mimestream) prove that Gmail-API-first beats IMAP for clustering-quality. Keyboard-driven flows (Superhuman) prove power users will pay for speed.

**What the category misses (and Email Node attacks):**

1. *Everything is a list.* Even AI sorting produces lists with prettier headers. No competitor since 2024 has questioned the list as the navigation primitive. Email Node's bet is that one glance at a galaxy is more informative than thirty seconds of scrolling a sorted list.
2. *Sender identity is text-only.* "Stripe Payments <noreply@stripe.com>" is the same visual weight as "Aunt Sally <sally@gmail.com>". Brand recognition is the strongest signal a human has; no inbox uses it. Email Node makes logos the primary visual.
3. *Volume is invisible.* You don't *feel* that Stripe sent 800 emails this year until you count them. Volume-scaled nodes (D-04) make this immediate.
4. *Topic context is buried.* Gmail categories (Promotions, Updates, Forums) are blunt and apply to messages, not senders. Embedding-based clustering at the sender level produces dramatically better groupings.
5. *Privacy posture is doc-only.* The November 2024 Gmail-Gemini training-data flap proved that buried privacy policies don't earn trust. In-UI disclosure (TS-12) is cheap and meaningful.

---

## Open Questions for Interactive Scoping

These are decisions the human needs to make during v1-vs-v2 partitioning. Listed in rough order of impact:

1. **Is D-17 (time-travel) really v2, or does it belong in v1?** It matches the PROJECT.md framing ("traversing your inbox should feel like reading the past") more literally than any other feature. The cost is L. Decision: how literal is the framing line?
2. **D-08 (relayout on new mail) is L complexity. Is camera-preserving relayout v1, or do we ship "relayout shuffles the camera back to default" first?** The cheap version is jarring; the expensive version is the right answer. Tradeoff: ship-date vs. feel.
3. **D-06 drawer vs full-screen modal vs split-screen?** No precedent to copy. Recommend prototyping all three in a single afternoon before committing.
4. **What's the embedding source — Claude embeddings, or a local sentence-transformer running in-browser via transformers.js?** Cost: Claude embeds are pennies. Privacy: local embeds keep email text off Anthropic for the clustering step. Question for the owner.
5. **TS-08 search: highlight-matching-nodes-in-the-galaxy, or open-a-result-list-pane?** Galaxy-highlight is on-thesis but won't help find a needle in 1000 nodes. Result-pane is pragmatic. Probably both, but which is the default surface?
6. **D-11 (importance signals): if we encode *one* signal visually, which one — read rate, reply rate, or recency?** Pick one for v1.x; the others are noise.
7. **D-12 pulse — every new mail, or only "since last app open"?** Per-mail pulse is distracting if 50 newsletters land overnight; per-session is more useful.
8. **Logo fallback hierarchy specifics:** Brandfetch → favicon → letter glyph is the obvious ladder. But what's the letter glyph style — initial-on-colored-circle (Gmail style), monogram, full word? Affects scene aesthetics.
9. **AI privacy toggle behavior (TS-12):** when toggled off, does the app fall back to a non-AI mode (group by domain only, no topic galaxies), or does it just refuse to render the galaxy? Big UX divergence.

---

## Confidence Breakdown

| Area | Confidence | Reason |
|------|-----------|--------|
| Competitor feature landscape | HIGH | Direct evidence from Shortwave, Superhuman, HEY, Mimestream product pages and 2025–2026 reviews. |
| Table-stakes list | HIGH | Standard OAuth/sync/triage patterns are well-documented; Gmail API quotas are official Google docs. |
| Single-user downgrades | HIGH | PROJECT.md explicitly locks single-user, removing well-known SaaS table-stakes. |
| Anti-features (AF-01 to AF-06) | HIGH | Direct from PROJECT.md `Out of Scope`. |
| Anti-features (AF-07 to AF-18) | MEDIUM | Derived from competitor analysis + the "product is the metaphor" thesis; reasoning is sound but these are judgment calls the human may revise. |
| Differentiator complexity ratings | MEDIUM | 3D scene complexity (D-03, D-08, D-15) is honestly XL/L because of how few precedents exist for "1000 instanced sprites with click-targets + smooth relayout" — there will be discovery during build. Brandfetch and Gmail-side complexities are well-known. |
| Feature dependencies | HIGH | These follow from data-flow logic, not from external sources. |
| 3D-precedent claims (Obsidian Graph, Are.na, Refind) | MEDIUM | Obsidian Graph View is HIGH (documented); Are.na and Refind are MEDIUM (the comparison is impressionistic, not a deep product audit). |

---

## Sources

### Primary
- [Gmail API Usage Limits — Google for Developers](https://developers.google.com/workspace/gmail/api/reference/quota)
- [OAuth Application Rate Limits — Google Cloud Support](https://support.google.com/cloud/answer/9028764)
- [Brandfetch Logo API — Free 500k/mo, no attribution](https://brandfetch.com/developers/logo-api)
- [Brandfetch Logo API Overview](https://docs.brandfetch.com/logo-api/overview)
- [Three.js InstancedMesh docs](https://threejs.org/docs/pages/InstancedMesh.html)
- [Threlte `<InstancedMeshes>` reference](https://threlte.xyz/docs/reference/extras/instanced-meshes/)
- [Obsidian Graph View — official help](https://obsidian.md/help/plugins/graph)

### Secondary (competitive landscape, verified across multiple reviews)
- [Shortwave vs. Superhuman 2025 Guide — Baytech Consulting](https://www.baytechconsulting.com/blog/shortwave-vs-superhuman-the-2025-executives-guide-to-ai-email-clients)
- [Shortwave vs. Superhuman 2026 — Zapier](https://zapier.com/blog/shortwave-vs-superhuman/)
- [Superhuman Mail — AI-native email product page](https://superhuman.com/products/mail/ai)
- [Mimestream — native Gmail client for macOS](https://mimestream.com/)
- [Mimestream review — MacStories](https://www.macstories.net/reviews/mimestream-the-perfect-email-app-for-gmail-users-on-the-mac/)
- [Best Email Clients 2025 — Spike blog](https://www.spikenow.com/blog/inbox-management/best-email-apps-2025/)
- [Email Privacy in the Age of AI — Mailbird](https://www.getmailbird.com/email-privacy-ai-protection-guide/)
- [AI Privacy Issues 2025 — Spike](https://www.spikenow.com/blog/ai/ai-privacy-issues/)
- [FTC: AI Companies, Uphold Your Privacy and Confidentiality Commitments](https://www.ftc.gov/policy/advocacy-research/tech-at-ftc/2024/01/ai-companies-uphold-your-privacy-confidentiality-commitments)
- [Gmail Rate Limits 2026 Reference — Prospeo](https://prospeo.io/s/gmail-rate-limits)

### Tertiary (technique reference, verified against official docs)
- [100 Three.js Performance Tips — utsubo.com](https://www.utsubo.com/blog/threejs-best-practices-100-tips)
- [Draw Calls: The Silent Killer — Three.js Roadmap](https://threejsroadmap.com/blog/draw-calls-the-silent-killer)
- [Company Logo API Comparison 2026 — context.dev](https://www.context.dev/blog/company-logo-api-comparison)

---

*Feature research for: AI-augmented inbox tool × 3D spatial data visualization*
*Researched: 2026-05-16*
*Valid until: ~2026-07-16 (AI-inbox category is moving fast; competitor feature lists drift within ~60 days)*

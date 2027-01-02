# UX guide

## 1. Principles

1. **Next action first.** Every open deal should have a next task or meeting. Deals without one are flagged.
2. **Never retype what the system can know.** Messages, mail and meetings attach themselves.
3. **Stay in context.** Records open in a side panel over the list or board; a full page exists for deep work.
4. **Instant and reversible.** Apply immediately and offer Undo; confirm only what cannot be undone.
5. **Keyboard-capable, mouse-friendly.** Neither path is second class.
6. **Useful when empty.** Empty screens offer the next step: import, sample data, connect a channel.

## 2. Navigation

Sidebar: **Today · Inbox · Deals · Contacts · Companies · Tasks · Reports**, with Automations and Settings
at the bottom. Search and commands share one dialog on `Ctrl/Cmd+F` or `Ctrl/Cmd+K` from anywhere; the button shows `Ctrl F`.
It takes the place of the browser's find, which stays reachable: pressing `Ctrl/Cmd+F` again while the dialog is
open is left to the browser, as is pressing it while a form or the import dialog is open.

## 3. Key screens

**Today** (the landing page)

```
┌ Overdue (2) ────────────┬ Unanswered messages (3) ┐
├ Due today (5) ──────────┼ Meetings today (2) ─────┤
├ Deals with no next step ┴──────────────────────── ┤
└──────────────────────────────────────────────────┘
```

**Deals board**

```
[Pipeline ▾] [Filters] [Board | Table]                 + Deal
 New · 4 · ₴120k    Qualified · 3 · ₴310k    Proposal · 2 · ₴95k
 ┌──────────────┐   ┌──────────────┐
 │ Title        │   │ ...          │
 │ Company  ₴40k│   │              │
 │ ⚠ no next step│  │              │
 └──────────────┘   └──────────────┘
```

**Record panel** (contact, company, deal)

```
Name, owner, stage                 [Message] [Email] [Task] [⋯]
├ Fields (click to edit)  │ Composer: note / message / email
├ Related records         │ Timeline, newest first, filterable
└ Next step               │
```

**Inbox:** conversation list │ thread and composer │ contact context. An unknown sender shows
"Create contact" and "Link to existing".

**Calendar** (a view of Tasks, switched with List | Calendar)

| View | When a day or time is too full |
| --- | --- |
| Month | Three items per day, then "+N more", which lists the whole day; each item has a "Move to…" menu |
| Week | Untimed tasks sit in a row on top; two overlapping items sit side by side, the rest become "+N" |
| Phone | Dots on the month grid; the selected day is a list or a bottom sheet |

Meetings and tasks differ by icon as well as colour. A meeting is read-only: it opens its details, and has no
drag, tick or move. Meetings also appear on Today, on a contact ("Upcoming meetings") and on timelines.

**Assistant** (a panel over the page; full screen on a phone). Opened from the navigation, the command menu,
`A`, or the button on an open record. It is offered only when a model is set up.

```
┌ Assistant            [Chats] [+ New] [✕] ┐   ┌ Chats                [✕] ┐
│                      ┌──────────────────┐│   │ Overdue tasks      14:05 │
│                      │ What is overdue? ││   │ Acme deal         1 Jan  │
│                      └──────────────────┘│   │ …                        │
│ ✓ Looked at tasks                        │   │ [Show more]              │
│ Two tasks are overdue: …                 │   └──────────────────────────┘
│ [Deal: Acme website] [Contact: Iryna]    │
│                                          │   Empty: one sentence on what it
│ ◌ Searching…                             │   can do (it only reads) and three
├──────────────────────────────────────────┤   example questions to click.
│ Viewing: Iryna Koval                     │
│ [ Ask about your CRM…           ] [Send] │   While it answers, Send is Stop.
└──────────────────────────────────────────┘
```

- `Enter` sends and `Shift+Enter` makes a new line; on a touch screen `Enter` is a new line.
- Choosing a record under an answer closes the panel and opens the record. The chat is there on the next opening.
- Closing the panel does not stop a reply; **Stop** does.
- A failed or refused question says why and offers to try again. The typed text is never lost.

## 4. Interaction rules

| Situation | Rule |
| --- | --- |
| Editing | Inline; Enter saves, Esc cancels |
| Creating | Short form, only essential fields; everything else later |
| Loading | Skeletons shaped like the content; no full-page spinners |
| Errors | Say what happened and what to do; never lose typed text |
| Session ended | Sign in again in a dialog over the page, never by leaving it |
| Leaving the page | The browser asks only while something has not reached the server |
| Lists | Filters and sort live in the URL; views can be saved |
| Bulk work | Multi-select with shift-click; assign, move, delete with Undo |
| Drag and drop | Always paired with a "Move to…" menu and keyboard moves (WCAG 2.5.7 and 2.1.1) |
| Duplicates | Warn while typing a phone or email, with a link to the existing record |
| Import | Upload, map columns, preview, report of skipped rows |
| Small screens | Today, Inbox and record panel must work on a phone; board becomes a stage-switched list |
| Touch typing | Fields use 16px text on a touch screen, or iOS Safari zooms in on focus |

**Filter chips** are 40 px tall, like buttons, inputs and segmented switches, and have hover and focus states.

| Chip | Used for | Behaviour |
| --- | --- | --- |
| Choice | A quick filter from a short set: inbox filters, the deal stage switch on a phone | Pick one; no ✕ |
| Selected | The current choice | Accent border, soft accent background and medium weight, so colour is not the only signal |
| Removable | An active filter on a list, such as the owner | ✕ removes it |

A row of chips wraps onto a second line when it does not fit.

In the calendar, `Shift` with an arrow moves the focused task by a day or a week, `Space` ticks it, `T`
moves it to tomorrow and `M` asks for a date.

Shortcuts, also listed in the app under `?`:

| Key | Does |
| --- | --- |
| `Ctrl/Cmd+K`, `Ctrl/Cmd+F` | Search and commands: find a record, create one, go to a section |
| `/` | The same, ready to search |
| `C` | Create: a contact, company, deal or task, with the current section's first |
| `?` | List the shortcuts |
| `A` | Open the assistant, where there is one |
| `J` / `K`, `Enter`, `Esc` | Move in a list, open, close |

In the inbox `Enter` on a chat opens it with the reply box focused, `Enter` there sends (`Shift+Enter` makes a
new line; on a touch screen `Enter` is a new line and the button sends), and `Esc` goes back to the list.
A reply by email is the exception: `Enter` makes a new line and `Ctrl/Cmd+Enter` sends, because a letter has
paragraphs and cannot be taken back.

The deal board adds `Shift` with an arrow (move to another stage) and `M` (move menu).
Single-key shortcuts do not fire while typing or over a form or menu, and one switch in Settings and in the `?`
dialog turns all of them off (WCAG 2.1.4).

## 5. Ukrainian and English

- Ukrainian text is often longer: no fixed-width buttons or tabs; check both languages.
- Use plural rules (`one`, `few`, `many`, `other`), never string concatenation.
- Format dates, numbers and money with `Intl`; currencies UAH, USD, EUR; default time zone Europe/Kyiv.
- Names: one "full name" search that matches either order.

## 6. Visual direction

Calm and dense: neutral slate surfaces, one indigo accent, other colour reserved for status. Light and dark
themes from shared tokens. Never use colour as the only signal.

- Typeface: Inter, which covers Ukrainian Cyrillic.
- Signature element: the timeline is drawn as one continuous thread connecting events, and the next step
  sits at its top.

## 7. Mockups

Made in ArtCraft FigCraft, kept outside the repository in `Documents/FigCraft/nytka-mockup.figcraft`
on the author's computer. PNG exports sit next to it in `nytka-mockup-png/`, numbered as below.

| Numbers | Screens |
| --- | --- |
| 01–08 | Today, deals board, record panel, inbox, contacts, reports, app shell, dark theme |
| 10–13 | Automations, companies, tasks, settings |
| 14–16 | Calendar |
| 17–31 | Sign-in, records, deals table, CSV import, unknown sender, settings sections, shortcuts, loading |
| 36–47 | Errors and empty results |
| 09, 32–35, 48–65 | Phone layouts |

The file's Components page holds the reusable parts and their states, including the filter chips from
section 4. The app has them as `components/FilterChip.tsx`.

They are drawn in Ukrainian only, so English layouts still need checking. The warning, success and
soft-danger colours they use are not yet tokens in the app.

# Changelog

Changes that people using or reviewing Nytka would notice. Newest first. Numbers are pull requests.

## Not released yet

### Added

- The browser now asks before you close or reload the tab while a change has not reached the server: one still on
  its way, waiting its turn or made offline, or a message that failed to send.

## 2027-01-01

### Added

- **Reports:** pipeline value, weighted forecast, win rate and sales cycle, each compared with the month before,
  plus value by stage, stage conversion and stalled deals. (#43)
- **Public demo:** **Try the demo** on the sign-in page gives you a private copy filled with made-up data, with no
  sign-up. It is deleted after 24 hours. Real accounts cannot be connected to it, nobody can be invited and nothing
  can be imported. (#44)
- Two email threads in each demo copy, next to the Telegram chats. (#45)
- A README with the demo link, screenshots and measured speed. (#45)

### Fixed

- When your session ends, you now sign in again in a dialog over the page, and notes, replies and emails you had
  typed stay where they were. (#42)
- The header of an email thread is no longer cramped: the **Task** and **Deal** buttons move below the name when
  there is little room, and a long address wraps after the `@`. (#46)

### For developers

- `pnpm --filter @nytka/server bench` measures API response times with 10,000 contacts and 100,000 timeline
  entries. (#45)
- Browser tests now check every screen against WCAG 2.2 AA, in both themes, at desktop and phone sizes. (#45)
- A new column, `workspace.demo_expires_at`. The migration runs when the server starts. (#44)

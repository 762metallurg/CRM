# Known bugs

Problems seen in use that are not fixed yet.

## Google sign-in does nothing in Telegram's in-app browser (iPhone)

**Status:** worked around, not confirmed fixed. **Seen:** 2026-12-26, iPhone 13, invite link opened from a Telegram chat.

**Symptom.** Tapping "Continue with Google" only reloads the sign-in page, with no error message.

**What is known**

- The server logs show three attempts, each with `POST /api/auth/sign-in/social` answered 200 and no request to
  `/api/auth/callback/google` afterwards. The sign-in never came back from Google.
- The same button opened Google's sign-in page in emulated Pixel 7 (Chromium) and iPhone 14 (WebKit) browsers.
- Another person, whose link opened in Safari straight from Telegram, could sign in with Google.

**Likely cause, not confirmed.** Google does not allow OAuth in browsers embedded in other apps. It has not been
reproduced inside Telegram, and the reason for the reload is unknown.

**What was done.** Google sign-in itself is unchanged.

- While an invitation is pending, the invite and sign-in screens have a "Copy invite link" button that copies the
  whole link, token included (still after the `#`). Where copying is refused, the link is shown to select by hand.
- Inside Telegram's browser, a hint under the Google button says to use Safari or Chrome, and with an invitation
  to copy the link first: "Open in Safari" opens a page without it, as the app takes the token out of the address.

**Detecting Telegram's browser.** Its user agent does not name Telegram, so the page looks for
`window.TelegramWebviewProxy`, which both apps put into pages they open (read in their source on 2026-12-26:
[iOS](https://github.com/TelegramMessenger/Telegram-iOS/blob/master/submodules/BrowserUI/Sources/BrowserWebContent.swift),
[Android](https://github.com/DrKLO/Telegram/blob/master/TMessagesProj/src/main/java/org/telegram/ui/web/BotWebViewContainer.java)).
This is not a documented promise, and a Telegram update can end it; only the hint depends on it.

**Still unconfirmed**

- The problem has never been reproduced inside Telegram, so neither has the cause.
- Neither the hint nor copying has been tried in Telegram on a real iPhone or Android phone. The tests only
  imitate the object Telegram adds.

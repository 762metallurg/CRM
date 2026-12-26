# Known bugs

Problems seen in use that are not fixed yet.

## Google sign-in does nothing in Telegram's in-app browser (iPhone)

**Status:** open. **Seen:** 2026-12-26, iPhone 13, invite link opened from a Telegram chat.

**Symptom.** Tapping "Continue with Google" only reloads the sign-in page, with no error message.

**What is known**

- The server logs show three attempts, each with `POST /api/auth/sign-in/social` answered 200 and no request to
  `/api/auth/callback/google` afterwards. The sign-in never came back from Google.
- The same button opened Google's sign-in page in emulated Pixel 7 (Chromium) and iPhone 14 (WebKit) browsers.
- Another person, whose link opened in Safari straight from Telegram, could sign in with Google.

**Likely cause, not confirmed.** Google does not allow OAuth in browsers embedded in other apps. It has not been
reproduced inside Telegram, and the reason for the reload is unknown.

**Workaround.** Copy the invite link from the chat (long press) and paste it into Safari or Chrome. Copy it from the
chat, not from the open page: the app takes the invite token out of the address at once, so "Open in Safari" opens
a page without the invitation.

**Possible fixes**

- A "Copy invite link" button on the invite and sign-in screens that copies the whole link, token included.
- A hint beside the Google button to open the page in Safari or Chrome. First check whether Telegram's browser can be
  detected.

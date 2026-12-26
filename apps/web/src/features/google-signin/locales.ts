// Kept with the sign-in page's own code, and so out of the JavaScript every first screen loads.
const en = {
  button: 'Continue with Google',
  inTelegram: 'Google sign-in may not work inside Telegram. If it does not, open this page in Safari or Chrome.',
  inTelegramInvited:
    'Google sign-in may not work inside Telegram. If it does not, copy the invite link and paste it into Safari or Chrome. Opening this page there would lose the invitation.',
  errors: {
    notLinked:
      'This email already has an account with a password. Sign in with the password: Nytka does not join a Google sign-in to it.',
    unverified: 'Google has not confirmed this email address, so it cannot be used to sign in.',
    cancelled: 'Google sign-in was cancelled.',
    failed: 'Could not sign in with Google. Try again.',
    tooMany: 'Too many attempts. Wait a little and try again.',
  },
}

const uk: typeof en = {
  button: 'Продовжити з Google',
  inTelegram:
    'У браузері Telegram вхід через Google може не працювати. Тоді відкрийте цю сторінку в Safari або Chrome.',
  inTelegramInvited:
    'У браузері Telegram вхід через Google може не працювати. Тоді скопіюйте посилання-запрошення й вставте його в Safari або Chrome. Якщо просто відкрити там цю сторінку, запрошення загубиться.',
  errors: {
    notLinked:
      'Для цієї пошти вже є обліковий запис із паролем. Увійдіть з паролем: Nytka не приєднує до нього вхід через Google.',
    unverified: 'Google не підтвердив цю адресу пошти, тому увійти з нею не можна.',
    cancelled: 'Вхід через Google скасовано.',
    failed: 'Не вдалося увійти через Google. Спробуйте ще раз.',
    tooMany: 'Забагато спроб. Зачекайте трохи і спробуйте знову.',
  },
}

export const texts = { en, uk }

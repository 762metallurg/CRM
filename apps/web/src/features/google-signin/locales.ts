// Kept with the sign-in page's own code, and so out of the JavaScript every first screen loads.
const en = {
  button: 'Continue with Google',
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

// Owned by the meetings feature. Both languages must have the same keys; Ukrainian also needs _few and _many plurals.
import type { en } from './locales.en.ts'

export const uk: typeof en & { count_few: string; count_many: string } = {
  meeting: 'Зустріч',
  today: 'Зустрічі сьогодні',
  upcoming: 'Найближчі зустрічі',
  noTitle: '(Без назви)',
  testTitle: 'Тестова зустріч',
  test: 'Тест',
  testNote: 'Її вигадав симулятор, щоб спробувати застосунок. У жодному календарі її немає.',
  allDay: 'Увесь день',
  until: 'до {{time}}',
  join: 'Приєднатися',
  joinLabel: 'Приєднатися: {{title}} (відкриється в новій вкладці)',
  openInCalendar: 'Відкрити в Google Календарі',
  location: 'Де',
  people: 'З ким',
  when: 'Коли',
  close: 'Закрити',
  loadFailed: 'Не вдалося завантажити зустрічі.',
  retry: 'Спробувати ще раз',
  count_one: '{{count}} зустріч',
  count_few: '{{count}} зустрічі',
  count_many: '{{count}} зустрічей',
  count_other: '{{count}} зустрічі',
}

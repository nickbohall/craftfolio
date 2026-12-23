import { listPeople, personKey } from '../../lib/people';

test('different spellings of one person are grouped under the commonest', () => {
  expect(listPeople(['Mom', 'mom ', 'Mom', null, ' ', 'Aunt  Jo', 'aunt jo'])).toEqual([
    { key: 'mom', name: 'Mom', count: 3 },
    { key: 'aunt jo', name: 'Aunt Jo', count: 2 },
  ]);
  expect(personKey(undefined)).toBe('');
});

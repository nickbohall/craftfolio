import { listPeople, personKey } from '../../lib/people';

test('different spellings of one person are grouped under the commonest', () => {
  expect(listPeople(['Mom', 'mom ', 'Mom', null, ' ', 'Aunt  Jo', 'aunt jo'])).toEqual([
    { key: 'mom', name: 'Mom', count: 3 },
    { key: 'aunt jo', name: 'Aunt Jo', count: 2 },
  ]);
  expect(personKey(undefined)).toBe('');
});

test('the same name typed another way is still one person', () => {
  expect(personKey('O’Brien')).toBe(personKey("O'Brien"));
  expect(personKey('Jose\u0301')).toBe(personKey('José'));
  expect(personKey('Jose')).not.toBe(personKey('José'));
});

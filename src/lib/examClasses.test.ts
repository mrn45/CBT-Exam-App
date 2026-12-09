import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseExamClassIds,
  serializeExamClassIds,
  isExamAllClasses,
  isExamMultiClass,
  examMatchesClass,
  examMatchesAnyClass,
  getExamTargetClasses,
  formatExamClassNames,
  getSelectedClassIdsForForm,
  toggleExamClassSelection,
} from './examClasses';

const sampleClasses = [
  { id: '1111', nama: 'VII' },
  { id: '2222', nama: 'VIII' },
  { id: '3333', nama: 'IX' },
];

test('parseExamClassIds & serializeExamClassIds support single, multi (2 or 3 classes), and ALL', () => {
  assert.deepEqual(parseExamClassIds('1111'), ['1111']);
  assert.deepEqual(parseExamClassIds('1111, 2222'), ['1111', '2222']);
  assert.deepEqual(parseExamClassIds('1111,2222,3333'), ['1111', '2222', '3333']);
  assert.deepEqual(parseExamClassIds('ALL'), ['ALL']);
  assert.deepEqual(parseExamClassIds(''), []);

  assert.equal(serializeExamClassIds(['1111']), '1111');
  assert.equal(serializeExamClassIds(['1111', '2222']), '1111,2222');
  assert.equal(serializeExamClassIds(['1111', '2222', '3333']), '1111,2222,3333');
  assert.equal(serializeExamClassIds(['1111', '1111', '2222']), '1111,2222');
  assert.equal(serializeExamClassIds([]), '');
});

test('isExamMultiClass & isExamAllClasses classify single vs multi vs ALL accurately', () => {
  assert.equal(isExamAllClasses('ALL'), true);
  assert.equal(isExamAllClasses('1111,2222'), false);

  assert.equal(isExamMultiClass('1111'), false);
  assert.equal(isExamMultiClass('1111,2222'), true);
  assert.equal(isExamMultiClass('1111,2222,3333'), true);
  assert.equal(isExamMultiClass('ALL'), true);
});

test('examMatchesClass & examMatchesAnyClass match single, multi-class, and ALL exams accurately', () => {
  assert.equal(examMatchesClass('1111,2222', '1111'), true);
  assert.equal(examMatchesClass('1111,2222', '2222'), true);
  assert.equal(examMatchesClass('1111,2222', '3333'), false);
  assert.equal(examMatchesClass('ALL', '3333'), true);
  assert.equal(examMatchesClass('1111', 1111), true);

  assert.equal(examMatchesAnyClass('1111,2222', ['2222']), true);
  assert.equal(examMatchesAnyClass('1111,2222', ['3333']), false);
  assert.equal(examMatchesAnyClass('ALL', ['3333']), true);
});

test('getExamTargetClasses & formatExamClassNames resolve multi-class labels cleanly', () => {
  assert.deepEqual(
    getExamTargetClasses('1111,3333', sampleClasses).map((c) => c.nama),
    ['VII', 'IX']
  );
  assert.deepEqual(
    getExamTargetClasses('ALL', sampleClasses).map((c) => c.nama),
    ['VII', 'VIII', 'IX']
  );

  assert.equal(formatExamClassNames('1111', sampleClasses), 'VII');
  assert.equal(formatExamClassNames('1111,2222', sampleClasses), 'VII, VIII');
  assert.equal(formatExamClassNames('1111,2222,3333', sampleClasses), 'VII, VIII, IX');
  assert.equal(formatExamClassNames('ALL', sampleClasses), 'Semua Kelas');
});

test('toggleExamClassSelection lets admin pick 1, 2, or 3 classes and uncheck from legacy ALL cleanly', () => {
  // Start empty -> select 1 class
  const one = toggleExamClassSelection('', '1111', sampleClasses);
  assert.equal(one, '1111');

  // Add 2nd class
  const two = toggleExamClassSelection(one, '3333', sampleClasses);
  assert.equal(two, '1111,3333');

  // Add 3rd class (sorted in kelasList order!)
  const three = toggleExamClassSelection(two, '2222', sampleClasses);
  assert.equal(three, '1111,2222,3333');

  // Uncheck middle class
  const backToTwo = toggleExamClassSelection(three, '2222', sampleClasses);
  assert.equal(backToTwo, '1111,3333');

  // Legacy ALL expands to all classes in form, unchecking VIII leaves VII and IX
  assert.deepEqual(getSelectedClassIdsForForm('ALL', sampleClasses), ['1111', '2222', '3333']);
  const fromAll = toggleExamClassSelection('ALL', '2222', sampleClasses);
  assert.equal(fromAll, '1111,3333');
});

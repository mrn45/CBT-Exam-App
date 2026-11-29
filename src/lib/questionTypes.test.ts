import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAnswerOptions,
  formatAnswerOptions,
  toggleComplexOption,
  getQuestionType,
  isAnswerCorrect,
  gradeObjectiveAnswers
} from './questionTypes';

test('parseAnswerOptions & formatAnswerOptions normalize order, case, and duplicates', () => {
  assert.deepEqual(parseAnswerOptions('c, a, A, b'), ['A', 'B', 'C']);
  assert.equal(formatAnswerOptions(['D', 'B', 'B']), 'B,D');
  assert.deepEqual(parseAnswerOptions(''), []);
  assert.deepEqual(parseAnswerOptions(null), []);
});

test('toggleComplexOption adds and removes options in sorted canonical order', () => {
  let ans = '';
  ans = toggleComplexOption(ans, 'C');
  assert.equal(ans, 'C');
  ans = toggleComplexOption(ans, 'A');
  assert.equal(ans, 'A,C');
  ans = toggleComplexOption(ans, 'D');
  assert.equal(ans, 'A,C,D');
  ans = toggleComplexOption(ans, 'C');
  assert.equal(ans, 'A,D');
  ans = toggleComplexOption(ans, 'A');
  assert.equal(ans, 'D');
  ans = toggleComplexOption(ans, 'D');
  assert.equal(ans, '');
});

test('getQuestionType resolves explicit PG / PG_KOMPLEKS per exam and per class, and infers from multi-key', () => {
  const singleExam = {
    id_kelas: 'K7',
    jenis_soal: { '1': 'PG' as const, '2': 'PG_KOMPLEKS' as const },
    kunci_jawaban: { '1': 'A', '2': 'A,C', '3': 'B,D' }
  };
  assert.equal(getQuestionType(singleExam, 1), 'PG');
  assert.equal(getQuestionType(singleExam, 2), 'PG_KOMPLEKS');
  assert.equal(getQuestionType(singleExam, 3), 'PG_KOMPLEKS'); // inferred from multi-key
  assert.equal(getQuestionType(singleExam, 4), 'PG'); // default

  const allClassExam = {
    id_kelas: 'ALL',
    jenis_soal_kelas: {
      K7: { '1': 'PG_KOMPLEKS' as const },
      K8: { '1': 'PG' as const }
    }
  };
  assert.equal(getQuestionType(allClassExam, 1, 'K7'), 'PG_KOMPLEKS');
  assert.equal(getQuestionType(allClassExam, 1, 'K8'), 'PG');
});

test('isAnswerCorrect evaluates PG single-choice and PG Kompleks multi-choice strictly', () => {
  // Single PG
  assert.equal(isAnswerCorrect('A', 'A', 'PG'), true);
  assert.equal(isAnswerCorrect('a', 'A', 'PG'), true);
  assert.equal(isAnswerCorrect('B', 'A', 'PG'), false);
  assert.equal(isAnswerCorrect('A,B', 'A', 'PG'), false);
  assert.equal(isAnswerCorrect('', 'A', 'PG'), false);

  // PG Kompleks: order-independent exact match
  assert.equal(isAnswerCorrect('A,C', 'A,C', 'PG_KOMPLEKS'), true);
  assert.equal(isAnswerCorrect('C,A', 'A,C', 'PG_KOMPLEKS'), true);
  assert.equal(isAnswerCorrect('d, a, c', 'A,C,D', 'PG_KOMPLEKS'), true);

  // PG Kompleks: partial or extra answers are incorrect
  assert.equal(isAnswerCorrect('A', 'A,C', 'PG_KOMPLEKS'), false);
  assert.equal(isAnswerCorrect('A,B,C', 'A,C', 'PG_KOMPLEKS'), false);
  assert.equal(isAnswerCorrect('', 'A,C', 'PG_KOMPLEKS'), false);
});

test('gradeObjectiveAnswers scores mixed PG and PG Kompleks exams with and without custom weights', () => {
  const unweighted = gradeObjectiveAnswers({
    jmlSoal: 4,
    jenisSoalMap: { '1': 'PG', '2': 'PG_KOMPLEKS', '3': 'PG_KOMPLEKS', '4': 'PG' },
    kunciJawaban: { '1': 'A', '2': 'A,C', '3': 'B,D,E', '4': 'D' },
    jawaban: {
      Soal1: 'A',       // correct
      Soal2: 'C,A',     // correct (order-independent)
      Soal3: 'B,D',     // wrong (missing E)
      Soal4: 'B',       // wrong
      essay_1: 'Uraian' // ignored
    }
  });
  assert.equal(unweighted.benarPg, 2);
  assert.equal(unweighted.score, 50);

  const weighted = gradeObjectiveAnswers({
    jmlSoal: 2,
    jenisSoalMap: { '1': 'PG', '2': 'PG_KOMPLEKS' },
    kunciJawaban: { '1': 'A', '2': 'A,C' },
    bobotJawaban: { '1': 1, '2': 3 },
    jawaban: {
      Soal1: 'B',   // wrong (weight 1)
      Soal2: 'A,C'  // correct (weight 3)
    }
  });
  assert.equal(weighted.benarPg, 1);
  assert.equal(weighted.earnedWeight, 3);
  assert.equal(weighted.totalWeight, 4);
  assert.equal(weighted.score, 75);
});

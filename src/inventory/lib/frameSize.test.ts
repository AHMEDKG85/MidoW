import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFrameSizeParts,
  parseFrameSizeParts,
  sanitizeDimensionInput,
} from './frameSize';

test('parseFrameSizeParts splits standard hyphen, box, slash, and spaced dimensions', () => {
  assert.deepEqual(parseFrameSizeParts('52-18-140'), {
    lensDiameter: '52',
    bridgeLength: '18',
    templeLength: '140',
  });
  assert.deepEqual(parseFrameSizeParts('49 □ 18 - 138'), {
    lensDiameter: '49',
    bridgeLength: '18',
    templeLength: '138',
  });
  assert.deepEqual(parseFrameSizeParts('54 / 17 / 142'), {
    lensDiameter: '54',
    bridgeLength: '17',
    templeLength: '142',
  });
});

test('parseFrameSizeParts handles empty and partial frame measurements safely', () => {
  assert.deepEqual(parseFrameSizeParts(''), {
    lensDiameter: '',
    bridgeLength: '',
    templeLength: '',
  });
  assert.deepEqual(parseFrameSizeParts('52-18'), {
    lensDiameter: '52',
    bridgeLength: '18',
    templeLength: '',
  });
  assert.deepEqual(parseFrameSizeParts('52-140'), {
    lensDiameter: '52',
    bridgeLength: '',
    templeLength: '140',
  });
  assert.deepEqual(parseFrameSizeParts('140'), {
    lensDiameter: '',
    bridgeLength: '',
    templeLength: '140',
  });
});

test('formatFrameSizeParts formats complete and partial values without dangling separators', () => {
  assert.equal(
    formatFrameSizeParts({ lensDiameter: '52', bridgeLength: '18', templeLength: '140' }),
    '52-18-140'
  );
  assert.equal(
    formatFrameSizeParts({ lensDiameter: '52', bridgeLength: '18', templeLength: '' }),
    '52-18'
  );
  assert.equal(
    formatFrameSizeParts({ lensDiameter: '', bridgeLength: '', templeLength: '' }),
    ''
  );
});

test('sanitizeDimensionInput keeps valid numeric/decimal millimeters only', () => {
  assert.equal(sanitizeDimensionInput('52mm'), '52');
  assert.equal(sanitizeDimensionInput('52.5..1'), '52.51');
  assert.equal(sanitizeDimensionInput('abc'), '');
});

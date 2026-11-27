const fs = require('fs');
const path = require('path');
const assert = require('assert');
const importController = require('../controllers/importController');

async function testControllerPreview() {
  const filePath = path.join(__dirname, 'fixtures', 'UG CALENDAR 3 & 5 SEM - 26.pdf');
  const buffer = fs.readFileSync(filePath);

  let responseData = null;
  let statusCode = 200;

  const req = {
    body: buffer,
    headers: {
      'content-type': 'application/pdf',
      'x-file-name': encodeURIComponent('UG CALENDAR 3 & 5 SEM - 26(2).pdf'),
    },
    query: {
      semester: 'all',
    },
  };

  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(data) {
      responseData = data;
      return this;
    },
  };

  console.log('Invoking previewCalendar on controller...');
  const t0 = Date.now();
  await importController.previewCalendar(req, res);
  const duration = Date.now() - t0;
  console.log(`Controller responded in ${duration}ms with status ${statusCode}`);

  assert.equal(statusCode, 200);
  assert.equal(responseData.success, true);
  assert.equal(responseData.extraction.method, 'pdf-local-ocr');
  assert.equal(responseData.extraction.summary.totalWorkingDays, 85);
  assert.deepEqual(responseData.extraction.summary.dayBreakdown, {
    monday: 14,
    tuesday: 15,
    wednesday: 16,
    thursday: 17,
    friday: 15,
    saturday: 8,
    total: 85,
  });
  assert.equal(responseData.extraction.summary.semesterStart, '2026-08-24');
  assert.equal(responseData.extraction.summary.semesterEnd, '2026-12-18');
  assert.ok(responseData.extraction.summary.holidaysCount >= 8);
  assert.ok(responseData.extraction.summary.examsCount >= 5);
  assert.ok(responseData.rows.length >= 15);

  console.log('\n=== CALENDAR PREVIEW RESPONSE SUMMARY ===');
  console.log('Success:', responseData.success);
  console.log('Method:', responseData.extraction.method);
  console.log('Duration:', duration, 'ms');
  console.log('Summary:', responseData.extraction.summary);
  console.log('Total Rows:', responseData.rows.length);
  console.log('Sample rows:', responseData.rows.slice(0, 5));
  console.log('\nALL ASSERTIONS PASSED PERFECTLY!');

  process.exit(0);
}

testControllerPreview().catch(err => {
  console.error('[CONTROLLER TEST FAILED]:', err);
  process.exit(1);
});

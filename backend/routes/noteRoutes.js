const express = require('express');
const { protect } = require('../middleware/auth');
const noteController = require('../controllers/noteController');

const router = express.Router();

router.use(protect);

router.get('/', noteController.listNotes);
router.post('/', noteController.createNote);
router.put('/:id', noteController.updateNote);
router.delete('/:id', noteController.deleteNote);

module.exports = router;

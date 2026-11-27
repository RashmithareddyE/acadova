const mongoose = require('mongoose');
const Note = require('../models/Note');
const { Subject } = require('../models/Academic');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

function validId(value, label = 'note') {
  if (!mongoose.isValidObjectId(value)) {
    throw new AppError(400, `Invalid ${label} identifier.`);
  }
  return value;
}

function validateNotePayload(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'Note details must be an object.');
  }
  const values = {};

  if (!partial || body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 200) {
      throw new AppError(400, 'Enter a note title between 1 and 200 characters.', { title: 'Title is required.' });
    }
    values.title = body.title.trim();
  }

  if (!partial || body.content !== undefined) {
    if (typeof body.content !== 'string' || !body.content.trim() || body.content.length > 50000) {
      throw new AppError(400, 'Enter note content up to 50,000 characters.', { content: 'Content is required.' });
    }
    values.content = body.content.trim();
  }

  if (body.subject !== undefined) {
    if (body.subject === '' || body.subject === null) {
      values.subject = null;
    } else {
      validId(body.subject, 'subject');
      values.subject = body.subject;
    }
  }

  if (body.tags !== undefined) {
    if (Array.isArray(body.tags)) {
      values.tags = body.tags
        .filter((t) => typeof t === 'string' && t.trim())
        .map((t) => t.trim().slice(0, 50));
    } else {
      values.tags = [];
    }
  }

  return values;
}

exports.listNotes = asyncHandler(async (req, res) => {
  const filter = { user: req.user.id };

  if (req.query.subject) {
    validId(req.query.subject, 'subject');
    filter.subject = req.query.subject;
  }

  if (req.query.search && typeof req.query.search === 'string') {
    const q = req.query.search.trim();
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ title: regex }, { content: regex }, { tags: regex }];
    }
  }

  const notes = await Note.find(filter)
    .sort({ updatedAt: -1 })
    .populate('subject', 'name code');

  res.json({ success: true, notes });
});

exports.createNote = asyncHandler(async (req, res) => {
  const values = validateNotePayload(req.body);

  if (values.subject) {
    const subject = await Subject.findOne({ _id: values.subject, user: req.user.id });
    if (!subject) throw new AppError(400, 'Subject not found in your account.');
  }

  const note = await Note.create({ ...values, user: req.user.id });
  await note.populate('subject', 'name code');
  res.status(201).json({ success: true, note });
});

exports.updateNote = asyncHandler(async (req, res) => {
  const id = validId(req.params.id);
  const values = validateNotePayload(req.body, { partial: true });

  if (values.subject) {
    const subject = await Subject.findOne({ _id: values.subject, user: req.user.id });
    if (!subject) throw new AppError(400, 'Subject not found in your account.');
  }

  const note = await Note.findOneAndUpdate(
    { _id: id, user: req.user.id },
    { $set: values },
    { new: true, runValidators: true }
  ).populate('subject', 'name code');

  if (!note) throw new AppError(404, 'Note not found.');
  res.json({ success: true, note });
});

exports.deleteNote = asyncHandler(async (req, res) => {
  const id = validId(req.params.id);
  const note = await Note.findOneAndDelete({ _id: id, user: req.user.id });
  if (!note) throw new AppError(404, 'Note not found.');
  res.json({ success: true });
});

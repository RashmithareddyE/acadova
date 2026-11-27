const mongoose = require('mongoose');

const noteSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  content: { type: String, required: true, trim: true, maxlength: 50000 },
  subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  tags: [{ type: String, trim: true, maxlength: 50 }],
}, { timestamps: true });

noteSchema.index({ user: 1, updatedAt: -1 });
noteSchema.index({ user: 1, subject: 1 });

module.exports = mongoose.model('Note', noteSchema);

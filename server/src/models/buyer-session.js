import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: String,
  user: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  version: { type: Number, required: true },
  remembered: { type: Boolean, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const BuyerSession = mongoose.model('BuyerSession', schema);

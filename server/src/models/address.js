import mongoose from 'mongoose';

export function addressSchema(saved = false) {
  return new mongoose.Schema(
    {
      fullName: String,
      phone: String,
      houseNumber: String,
      street: String,
      locality: String,
      pincode: String,
      city: String,
      district: String,
      state: String,
      landmark: String,
      legacyLine: String,
      addressLine1: String,
      addressLine2: String,
    },
    { _id: saved },
  );
}

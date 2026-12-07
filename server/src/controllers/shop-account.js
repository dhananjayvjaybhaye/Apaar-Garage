// Handles the authenticated wishlist and address endpoints.
import { z } from 'zod';
import { deliveryAddress, validateAddressLocation } from '../utils/delivery-address.js';
import { addSavedAddress, readAddresses, removeSavedAddress, updateSavedAddress } from '../services/saved-addresses.js';
import { HttpError, validate } from '../utils/http-error.js';
import {
  addWishlistItem,
  readWishlist,
  removeWishlistItem,
} from '../services/shop-account.js';

const productSlug = z
  .string()
  .max(150)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export async function getWishlist(_req, res) {
  res.json(await readWishlist(res.locals.user._id));
}

export async function addToWishlist(req, res) {
  await addWishlistItem(res.locals.user._id, validate(productSlug, req.params.slug));
  res.sendStatus(204);
}

export async function removeFromWishlist(req, res) {
  await removeWishlistItem(res.locals.user._id, validate(productSlug, req.params.slug));
  res.sendStatus(204);
}

const addressId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid saved address.');

export async function getAddresses(_req, res) {
  res.json(await readAddresses(res.locals.user._id));
}

export async function createAddress(req, res) {
  const address = await validateAddressLocation(validate(deliveryAddress, req.body));
  if (!(await addSavedAddress(res.locals.user._id, address))) {
    throw new HttpError(409, 'This address is already saved or you have reached the 10-address limit.');
  }
  res.status(201).json({});
}

export async function replaceAddress(req, res) {
  const id = validate(addressId, req.params.id);
  const address = await validateAddressLocation(validate(deliveryAddress, req.body));
  await updateSavedAddress(res.locals.user._id, id, address);
  res.sendStatus(204);
}

export async function deleteAddress(req, res) {
  await removeSavedAddress(res.locals.user._id, validate(addressId, req.params.id));
  res.sendStatus(204);
}

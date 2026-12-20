import { Router } from 'express';
import { placeOrder } from './orders/place-order';

export const router = Router();

router.post('/checkout', async (req, res) => {
  res.status(201).json(await placeOrder(req.body.cart, req.body.customer));
});

import { Router } from 'express';
import { issueRefund } from './refunds/issue-refund';
import { capturePayment } from './charges/capture';

export const router = Router();

router.post('/payments/:id/capture', async (req, res) => {
  res.json(await capturePayment(req.params.id));
});

router.post('/payments/:id/refunds', async (req, res) => {
  const refund = await issueRefund({ paymentId: req.params.id, ...req.body, requestedBy: req.header('x-user') ?? 'api' });
  res.status(201).json(refund);
});

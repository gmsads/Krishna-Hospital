import { Router } from 'express';
import {
  validateWebhook,
  makeReceiverHandler,
  getConfig,
  saveConfig,
  getAudienceStats,
  getTemplates,
  broadcastCampaign,
  getCampaigns,
  getAIConfig,
  saveAIConfig,
  testAIReply,
  getChatHistory,
  getConversations,
  getConversationMessages,
  sendManualReply,
  updateChatMode,
  testWhatsAppConnection,
  getWhatsAppNotificationSettings,
  saveWhatsAppNotificationSettings,
  sendLabReportWhatsApp,
  sendOPReceiptWhatsApp,
  getWhatsAppDeliveryLogs,
  retryWhatsAppLog,
  getWhatsAppQueueStatus,
  downloadLabReportPdf,
  downloadOPReceiptPdf,
} from './whatsapp.controller.js';
import { protect } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/role.middleware.js';

import {
  getFlows,
  saveFlow,
  activateFlow,
  deleteFlow,
  createMetaTemplate,
  syncMetaTemplates,
} from './flow.controller.js';

const router = Router();

// Lightweight sliding-window rate limiter for outbound WhatsApp endpoints (60 req/min per user/IP)
const rateBucket = new Map();
const whatsappRateLimit = (maxPerMin = 60) => (req, res, next) => {
  const key = req.user?._id ? String(req.user._id) : (req.ip || 'anon');
  const now = Date.now();
  const entry = rateBucket.get(key) || { count: 0, resetAt: now + 60000 };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + 60000;
  }
  entry.count += 1;
  rateBucket.set(key, entry);
  if (entry.count > maxPerMin) {
    return res.status(429).json({ success: false, message: 'Too many WhatsApp requests. Please retry shortly.' });
  }
  next();
};

// Public Meta Webhook Endpoints (Protected by Meta Verify Token & HMAC-SHA256 Signature)
router.get('/whatsapp/receiver/message', validateWebhook);
router.post('/whatsapp/receiver/message', makeReceiverHandler);
router.get('/marketing/webhook', validateWebhook);
router.post('/marketing/webhook', makeReceiverHandler);

// Admin Config & Campaign Endpoints (Protected: JWT + RBAC)
router.get('/marketing/config', protect, authorize('Super Admin', 'Admin'), getConfig);
router.post('/marketing/config', protect, authorize('Super Admin', 'Admin'), saveConfig);
router.get('/marketing/stats', protect, authorize('Super Admin', 'Admin', 'Front Desk'), getAudienceStats);
router.get('/marketing/templates', protect, authorize('Super Admin', 'Admin', 'Front Desk', 'Lab Assistant'), getTemplates);
router.post('/marketing/broadcast', protect, authorize('Super Admin', 'Admin'), whatsappRateLimit(20), broadcastCampaign);
router.get('/marketing/campaigns', protect, authorize('Super Admin', 'Admin'), getCampaigns);

// AI Auto-Responder & Live Inbox Endpoints (Protected: JWT + RBAC)
router.get('/marketing/ai-config', protect, authorize('Super Admin', 'Admin'), getAIConfig);
router.post('/marketing/ai-config', protect, authorize('Super Admin', 'Admin'), saveAIConfig);
router.post('/marketing/ai-test', protect, authorize('Super Admin', 'Admin'), whatsappRateLimit(30), testAIReply);
router.get('/marketing/chat-history', protect, authorize('Super Admin', 'Admin', 'Front Desk'), getChatHistory);
router.get('/marketing/conversations', protect, authorize('Super Admin', 'Admin', 'Front Desk'), getConversations);
router.get('/marketing/conversations/:phone', protect, authorize('Super Admin', 'Admin', 'Front Desk'), getConversationMessages);
router.post('/marketing/reply-manual', protect, authorize('Super Admin', 'Admin', 'Front Desk'), whatsappRateLimit(60), sendManualReply);
router.post('/marketing/conversations/mode', protect, authorize('Super Admin', 'Admin', 'Front Desk'), updateChatMode);

// Visual Flow Builder & Meta Template Verification Endpoints (Protected: JWT + RBAC)
router.get('/marketing/flows', protect, authorize('Super Admin', 'Admin'), getFlows);
router.post('/marketing/flows', protect, authorize('Super Admin', 'Admin'), saveFlow);
router.post('/marketing/flows/:id/activate', protect, authorize('Super Admin', 'Admin'), activateFlow);
router.delete('/marketing/flows/:id', protect, authorize('Super Admin', 'Admin'), deleteFlow);
router.post('/marketing/templates/create', protect, authorize('Super Admin', 'Admin'), createMetaTemplate);
router.get('/marketing/templates/sync', protect, authorize('Super Admin', 'Admin', 'Front Desk', 'Lab Assistant'), syncMetaTemplates);

// Protected Hospital Transactional & Document WhatsApp Endpoints
router.get('/whatsapp/test-connection', protect, authorize('Super Admin', 'Admin'), testWhatsAppConnection);
router.get('/whatsapp/notification-settings', protect, authorize('Super Admin', 'Admin'), getWhatsAppNotificationSettings);
router.post('/whatsapp/notification-settings', protect, authorize('Super Admin', 'Admin'), saveWhatsAppNotificationSettings);
router.post('/whatsapp/send-lab-report/:id', protect, authorize('Super Admin', 'Admin', 'Lab Assistant', 'Doctor', 'Front Desk'), whatsappRateLimit(40), sendLabReportWhatsApp);
router.post('/whatsapp/send-op-receipt/:id', protect, authorize('Super Admin', 'Admin', 'Front Desk'), whatsappRateLimit(40), sendOPReceiptWhatsApp);
router.get('/whatsapp/download-lab-report/:id', protect, authorize('Super Admin', 'Admin', 'Lab Assistant', 'Doctor', 'Front Desk'), downloadLabReportPdf);
router.get('/whatsapp/download-op-receipt/:id', protect, authorize('Super Admin', 'Admin', 'Front Desk'), downloadOPReceiptPdf);
router.get('/whatsapp/logs', protect, authorize('Super Admin', 'Admin', 'Front Desk', 'Lab Assistant'), getWhatsAppDeliveryLogs);
router.post('/whatsapp/logs/:id/retry', protect, authorize('Super Admin', 'Admin', 'Front Desk', 'Lab Assistant'), whatsappRateLimit(30), retryWhatsAppLog);
router.get('/whatsapp/queue-status', protect, authorize('Super Admin', 'Admin'), getWhatsAppQueueStatus);

export default router;

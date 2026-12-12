import { WHATSAPP_CONFIG } from '../../config/whatsapp.config.js';
import { WhatsAppConfig } from './marketing.model.js';
import { v2 as cloudinary } from 'cloudinary';

const NON_RETRYABLE_ERROR_CODES = new Set([
  132000, // Number of parameters does not match expected number of params
  131058, // Template restricted to test numbers
  132001, // Template name does not exist
  132005, // Template hydrated text too long
  132007, // Template format character policy violated
  132012, // Template parameter format mismatch
  132015, // Template is paused
  132016, // Template is disabled
  131009, // Parameter value invalid
  131053, // Media upload error
  131026, // Message undeliverable (recipient not on WhatsApp, blocked, etc.)
  100,    // Invalid parameter (bad JSON, bad phone number)
  190,    // Access token expired or invalid
]);

export class WhatsAppAdapter {
  constructor(baseUrl, accessToken, phoneNumberId) {
    this.baseUrl = baseUrl || WHATSAPP_CONFIG.BASE_URL;
    this.accessToken = accessToken || WHATSAPP_CONFIG.ACCESS_TOKEN;
    this.phoneNumberId = phoneNumberId || WHATSAPP_CONFIG.PHONE_NUMBER_ID;
  }

  async getDynamicCredentials() {
    const envToken = process.env.WHATSAPP_ACCESS_TOKEN || WHATSAPP_CONFIG.ACCESS_TOKEN || this.accessToken;
    const envPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || WHATSAPP_CONFIG.PHONE_NUMBER_ID || this.phoneNumberId;

    try {
      const dbConfig = await WhatsAppConfig.findOne({ isConfigured: true }).sort({ updatedAt: -1 });
      if (dbConfig) {
        return {
          accessToken: envToken || dbConfig.accessToken,
          phoneNumberId: envPhoneId || dbConfig.phoneNumberId,
          appSecret: dbConfig.appSecret || process.env.WHATSAPP_APP_SECRET || WHATSAPP_CONFIG.APP_SECRET,
          defaultTemplate: dbConfig.defaultTemplate || WHATSAPP_CONFIG.DEFAULT_TEMPLATE,
        };
      }
    } catch (err) {
      console.warn('[WhatsAppAdapter] DB config lookup fallback:', err.message);
    }
    return {
      accessToken: envToken,
      phoneNumberId: envPhoneId,
      appSecret: process.env.WHATSAPP_APP_SECRET || WHATSAPP_CONFIG.APP_SECRET,
      defaultTemplate: WHATSAPP_CONFIG.DEFAULT_TEMPLATE,
    };
  }

  async send(request) {
    if (!request.phoneNumber || !String(request.phoneNumber).trim()) {
      return {
        success: false,
        error: 'Recipient phone number is required',
        retryable: false,
      };
    }

    const { accessToken, phoneNumberId, defaultTemplate } = await this.getDynamicCredentials();
    const tokenToUse = request.accessToken || accessToken;
    const phoneIdToUse = request.phoneNumberId || phoneNumberId;

    const isPinbot = String(process.env.WHATSAPP_PROVIDER || '').trim().toLowerCase() === 'pinbot' && Boolean(process.env.PINBOT_API_KEY);
    if (!isPinbot && (!tokenToUse || !phoneIdToUse)) {
      return {
        success: false,
        error: 'Meta WhatsApp Cloud API credentials missing. Please configure Access Token & Phone Number ID in Marketing Settings.',
        retryable: false,
      };
    }
    if (isPinbot && !phoneIdToUse) {
      return {
        success: false,
        error: 'WHATSAPP_PHONE_NUMBER_ID is required for Pinbot WhatsApp sending.',
        retryable: false,
      };
    }

    try {
      const payload = this.buildPayload(request, defaultTemplate);
      const pinbotBase = (process.env.PINBOT_BASE_URL || 'https://partnersv1.pinbot.ai/v3').replace(/\/$/, '');
      const url = isPinbot
        ? `${pinbotBase}/${phoneIdToUse}/messages`
        : `${this.baseUrl}/${phoneIdToUse}/messages`;
      const authHeaders = isPinbot
        ? { apikey: process.env.PINBOT_API_KEY.trim(), 'Content-Type': 'application/json' }
        : { Authorization: `Bearer ${tokenToUse}`, 'Content-Type': 'application/json' };

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), request.timeoutMs || 15000);
      let response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const errorCode = errorData.error?.code;
        const errorMessage = errorData.error?.message || `HTTP error! status: ${response.status}`;
        const retryable = errorCode === undefined || !NON_RETRYABLE_ERROR_CODES.has(errorCode);
        console.error(`[WhatsApp] Send failed for ${request.phoneNumber} — Code ${errorCode}: ${errorMessage} (retryable=${retryable})`);
        return { success: false, error: errorMessage, errorCode, retryable };
      }

      const data = await response.json();
      return { success: true, messageId: data.messages?.[0]?.id };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error('[WhatsApp] Send threw exception:', message);
      return { success: false, error: message, retryable: true };
    }
  }

  buildPayload(request, fallbackTemplate = 'hello_world') {
    const formattedPhone = this.formatPhoneNumber(request.phoneNumber);
    const message = {
      messaging_product: 'whatsapp',
      to: formattedPhone,
      type: request.messageType || 'template',
    };

    if (request.replyToMessageId && String(request.replyToMessageId).trim()) {
      message.context = { message_id: String(request.replyToMessageId).trim() };
    }

    switch (request.messageType) {
      case 'text': {
        if (!request.textContent) throw new Error('textContent is required for text messages');
        message.text = { body: request.textContent };
        break;
      }

      case 'template': {
        const name = (request.templateName || fallbackTemplate).trim();
        if (!name) throw new Error('templateName is required');
        message.template = {
          name,
          language: { code: request.templateLanguage || 'en' },
        };
        const components = [];
        if (request.headerDocument && (request.headerDocument.id || request.headerDocument.link)) {
          const docParam = request.headerDocument.id
            ? { id: request.headerDocument.id, filename: request.headerDocument.filename || 'document.pdf' }
            : { link: request.headerDocument.link, filename: request.headerDocument.filename || 'document.pdf' };
          components.push({
            type: 'header',
            parameters: [
              {
                type: 'document',
                document: docParam,
              },
            ],
          });
        } else if (request.headerMediaUrl) {
          components.push({
            type: 'header',
            parameters: [
              {
                type: 'image',
                image: { link: request.headerMediaUrl },
              },
            ],
          });
        }
        if (request.templateParameters && request.templateParameters.length > 0) {
          components.push({
            type: 'body',
            parameters: request.templateParameters.map((text) => ({
              type: 'text',
              text: String(text),
            })),
          });
        }
        if (request.buttonParameters && request.buttonParameters.length > 0) {
          components.push(...request.buttonParameters);
        }
        if (components.length > 0) {
          message.template.components = components;
        }
        break;
      }

      case 'interactive': {
        const body = (request.interactiveBody || request.textContent || '').trim();
        const buttons = request.interactiveButtons || [];
        if (!body) throw new Error('interactiveBody is required');
        if (buttons.length < 1 || buttons.length > 3) {
          throw new Error('Interactive button messages require 1 to 3 buttons');
        }
        message.interactive = {
          type: 'button',
          body: { text: body },
          action: {
            buttons: buttons.map((b) => ({
              type: 'reply',
              reply: { id: b.id, title: String(b.title).slice(0, 20) },
            })),
          },
        };
        break;
      }

      case 'image':
      case 'document':
      case 'audio':
      case 'video': {
        if (!request.mediaId && !request.mediaUrl) {
          throw new Error('mediaId or mediaUrl is required for media messages');
        }
        message[request.messageType] = {
          ...(request.mediaId ? { id: request.mediaId } : { link: request.mediaUrl }),
          ...(request.mediaCaption ? { caption: request.mediaCaption } : {}),
          ...(request.messageType === 'document' && request.mediaFilename ? { filename: request.mediaFilename } : {}),
        };
        break;
      }

      default:
        throw new Error(`Unsupported message type: ${request.messageType}`);
    }

    return message;
  }

  async markMessageAsRead(request) {
    const { accessToken, phoneNumberId } = await this.getDynamicCredentials();
    if (!accessToken || !phoneNumberId) return { success: false, error: 'Credentials missing' };

    try {
      const response = await fetch(`${this.baseUrl}/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          status: 'read',
          message_id: request.messageId,
          typing_indicator: { type: 'text' },
        }),
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error?.message || `HTTP ${response.status}`);
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown' };
    }
  }

  async downloadMedia(mediaId) {
    const { accessToken } = await this.getDynamicCredentials();
    const metaResp = await fetch(`${this.baseUrl}/${mediaId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!metaResp.ok) {
      throw new Error(`WhatsApp media metadata fetch failed: ${metaResp.status}`);
    }
    const meta = await metaResp.json();
    if (!meta.url) throw new Error('WhatsApp media metadata missing url');

    const fileResp = await fetch(meta.url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!fileResp.ok) {
      throw new Error(`WhatsApp media download failed: ${fileResp.status}`);
    }
    const buffer = Buffer.from(await fileResp.arrayBuffer());
    const mimeType = meta.mime_type || fileResp.headers.get('content-type') || 'application/octet-stream';
    return { buffer, mimeType };
  }

  async uploadMedia(buffer, mimeType = 'application/pdf', filename = 'document.pdf') {
    const { accessToken, phoneNumberId } = await this.getDynamicCredentials();
    const isPinbot = String(process.env.WHATSAPP_PROVIDER || '').trim().toLowerCase() === 'pinbot' && Boolean(process.env.PINBOT_API_KEY);
    if (!isPinbot && (!accessToken || !phoneNumberId)) {
      return { success: false, error: 'Meta WhatsApp Cloud API credentials missing' };
    }
    if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
      return { success: false, error: 'Valid file buffer is required for media upload' };
    }
    const MAX_BYTES = 15 * 1024 * 1024; // 15 MB safety cap
    if (buffer.length > MAX_BYTES) {
      return { success: false, error: 'PDF file exceeds 15 MB WhatsApp upload limit' };
    }

    if (isPinbot) {
      try {
        cloudinary.config({
          cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
          api_key: process.env.CLOUDINARY_API_KEY,
          api_secret: process.env.CLOUDINARY_API_SECRET,
          secure: true,
        });
        const dataUri = `data:${mimeType};base64,${buffer.toString('base64')}`;
        const safePublicId = `${String(filename || 'document').replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.pdf`;
        const cloudRes = await cloudinary.uploader.upload(dataUri, {
          folder: 'krishna_hospital/whatsapp_docs',
          resource_type: 'raw',
          public_id: safePublicId,
        });
        if (!cloudRes?.public_id) {
          return { success: false, error: 'Cloudinary PDF upload failed for Pinbot delivery' };
        }
        const expiringDownloadUrl = cloudinary.utils.private_download_url(cloudRes.public_id, '', {
          resource_type: 'raw',
          type: 'upload',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        });
        return { success: true, mediaUrl: expiringDownloadUrl };
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : 'Cloudinary PDF upload error' };
      }
    }

    try {
      const formData = new FormData();
      formData.append('messaging_product', 'whatsapp');
      formData.append('type', mimeType);
      formData.append('file', new Blob([buffer], { type: mimeType }), filename);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 25000);
      let resp;
      try {
        resp = await fetch(`${this.baseUrl}/${phoneNumberId}/media`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
          body: formData,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.id) {
        return {
          success: false,
          error: data.error?.message || `Media upload failed (HTTP ${resp.status})`,
          errorCode: data.error?.code,
        };
      }
      return { success: true, mediaId: data.id };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Media upload error' };
    }
  }

  async testConnection() {
    const { accessToken, phoneNumberId } = await this.getDynamicCredentials();
    if (!accessToken || !phoneNumberId) {
      return { success: false, error: 'Access Token or Phone Number ID not configured' };
    }
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);
      let resp;
      try {
        resp = await fetch(
          `${this.baseUrl}/${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
          { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal }
        );
      } finally {
        clearTimeout(timeoutId);
      }
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          success: false,
          error: data.error?.message || `HTTP ${resp.status}`,
          errorCode: data.error?.code,
        };
      }
      return {
        success: true,
        displayPhoneNumber: data.display_phone_number || '',
        verifiedName: data.verified_name || '',
        qualityRating: data.quality_rating || '',
      };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Connection test failed' };
    }
  }

  validatePhoneNumber(phoneNumber) {
    return /^\d{10,15}$/.test(String(phoneNumber).replace(/\D/g, ''));
  }

  formatPhoneNumber(phoneNumber) {
    let cleaned = String(phoneNumber || '').replace(/\D/g, '');
    const cc = WHATSAPP_CONFIG.DEFAULT_COUNTRY_CODE || '91';
    const doubled = `${cc}${cc}`;
    if (cleaned.length > cc.length * 2 && cleaned.startsWith(doubled)) {
      cleaned = cleaned.substring(cc.length);
    }
    if (cleaned.length === 10) return `${cc}${cleaned}`;
    return cleaned;
  }
}

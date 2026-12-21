import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SUPPORTED_CURRENCIES = new Set([
  'INR',
  'USD',
  'EUR',
  'GBP',
  'AED',
  'SAR',
  'CAD',
  'AUD',
  'SGD',
  'JPY',
  'CHF',
  'NZD',
]);

interface CachedRates {
  base: string;
  updatedAt: string;
  nextUpdateAt: string;
  provider: string;
  rates: Record<string, number>;
  fetchedAtMs: number;
}

const RATES_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const ratesCache = new Map<string, CachedRates>();

function stripDataUrlPrefix(input: string): { base64: string; detectedMime?: string } {
  const trimmed = input.trim();
  const match = /^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/s.exec(trimmed);
  if (match) {
    return { detectedMime: match[1].toLowerCase(), base64: match[2].replace(/\s+/g, '') };
  }
  return { base64: trimmed.replace(/\s+/g, '') };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/exchange-rates', async (req, res) => {
    const rawBase = String(req.query.base || 'INR').toUpperCase().trim();
    if (!/^[A-Z]{3}$/.test(rawBase)) {
      return res.status(400).json({ error: 'Invalid base currency code. Expected 3 uppercase letters.' });
    }

    const cached = ratesCache.get(rawBase);
    if (cached && Date.now() - cached.fetchedAtMs < RATES_TTL_MS) {
      return res.json({
        base: cached.base,
        updatedAt: cached.updatedAt,
        nextUpdateAt: cached.nextUpdateAt,
        provider: cached.provider,
        rates: cached.rates,
        cached: true,
      });
    }

    try {
      const upstream = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(rawBase)}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        return res.status(502).json({
          error: `Live exchange rate provider returned HTTP ${upstream.status}.`,
        });
      }
      const data = (await upstream.json()) as {
        result?: string;
        time_last_update_utc?: string;
        time_next_update_utc?: string;
        base_code?: string;
        rates?: Record<string, number>;
        'error-type'?: string;
      };

      if (data.result !== 'success' || !data.rates || typeof data.rates !== 'object') {
        return res.status(502).json({
          error: data['error-type']
            ? `Exchange rate lookup failed: ${data['error-type']}`
            : 'Invalid response from live exchange rate provider.',
        });
      }

      const filteredRates: Record<string, number> = {};
      for (const code of SUPPORTED_CURRENCIES) {
        const val = data.rates[code];
        if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
          filteredRates[code] = val;
        }
      }
      filteredRates[rawBase] = 1;

      const updatedIso = data.time_last_update_utc
        ? new Date(data.time_last_update_utc).toISOString()
        : new Date().toISOString();
      const nextIso = data.time_next_update_utc
        ? new Date(data.time_next_update_utc).toISOString()
        : new Date(Date.now() + RATES_TTL_MS).toISOString();

      const entry: CachedRates = {
        base: rawBase,
        updatedAt: updatedIso,
        nextUpdateAt: nextIso,
        provider: 'open.er-api.com',
        rates: filteredRates,
        fetchedAtMs: Date.now(),
      };
      ratesCache.set(rawBase, entry);

      return res.json({
        base: entry.base,
        updatedAt: entry.updatedAt,
        nextUpdateAt: entry.nextUpdateAt,
        provider: entry.provider,
        rates: entry.rates,
        cached: false,
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      const message = isTimeout
        ? 'Live exchange rate service timed out.'
        : err instanceof Error
          ? err.message
          : 'Unable to reach live exchange rate service.';
      return res.status(isTimeout ? 504 : 502).json({ error: message });
    }
  });

  app.post('/api/ocr/scan-document', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      return res.status(503).json({
        error:
          'Document OCR requires GEMINI_API_KEY to be configured in your environment secrets.',
      });
    }

    const body = req.body as { imageBase64?: unknown; mimeType?: unknown };
    if (typeof body?.imageBase64 !== 'string' || !body.imageBase64.trim()) {
      return res.status(400).json({ error: 'An image payload (imageBase64) is required for OCR scanning.' });
    }

    const { base64, detectedMime } = stripDataUrlPrefix(body.imageBase64);
    const requestedMime = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase().trim() : '';
    const mimeType = requestedMime || detectedMime || 'image/jpeg';

    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return res.status(400).json({
        error: `Unsupported image format "${mimeType}". Please use JPEG, PNG, or WebP.`,
      });
    }

    if (!base64 || base64.length < 16 || !/^[A-Za-z0-9+/=]+$/.test(base64)) {
      return res.status(400).json({
        error: 'Invalid image payload. Please upload or capture a valid JPEG, PNG, or WebP image.',
      });
    }

    if (base64.length > 14_000_000) {
      return res.status(413).json({
        error: 'Image file is too large. Please upload or capture an image under 10 MB.',
      });
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: [
                  'Extract structured billing and line-item data from this invoice, quote, or receipt image.',
                  'Return accurate numeric quantities, unit prices, tax rates, discounts, currency code (3-letter ISO like INR, USD, EUR, GBP), and ISO dates (YYYY-MM-DD).',
                  'If a field is unreadable, missing, or ambiguous, leave it empty or 0 and add an entry to uncertainFields explaining why so the user can review it before creating an invoice.',
                ].join(' '),
              },
              {
                inlineData: {
                  mimeType,
                  data: base64,
                },
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              documentType: { type: Type.STRING, enum: ['invoice', 'quote', 'receipt'] },
              invoiceNumber: { type: Type.STRING },
              issueDate: { type: Type.STRING },
              dueDate: { type: Type.STRING },
              currency: { type: Type.STRING },
              clientName: { type: Type.STRING },
              clientCompany: { type: Type.STRING },
              clientEmail: { type: Type.STRING },
              clientPhone: { type: Type.STRING },
              clientAddress: { type: Type.STRING },
              clientTaxNumber: { type: Type.STRING },
              vendorName: { type: Type.STRING },
              taxEnabled: { type: Type.BOOLEAN },
              taxLabel: { type: Type.STRING },
              taxRate: { type: Type.NUMBER },
              discountType: { type: Type.STRING, enum: ['percentage', 'fixed'] },
              discountValue: { type: Type.NUMBER },
              additionalCharges: { type: Type.NUMBER },
              subtotal: { type: Type.NUMBER },
              totalTaxes: { type: Type.NUMBER },
              grandTotal: { type: Type.NUMBER },
              paymentTerms: { type: Type.STRING },
              referenceNumber: { type: Type.STRING },
              notes: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    description: { type: Type.STRING },
                    quantity: { type: Type.NUMBER },
                    unit: { type: Type.STRING },
                    unitPrice: { type: Type.NUMBER },
                    taxRate: { type: Type.NUMBER },
                    lineTotal: { type: Type.NUMBER },
                  },
                  required: ['description', 'quantity', 'unitPrice'],
                },
              },
              uncertainFields: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    field: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                  required: ['field', 'reason'],
                },
              },
              summary: { type: Type.STRING },
            },
            required: ['currency', 'items', 'grandTotal'],
          },
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        return res.status(502).json({
          error: 'OCR model returned an empty response. Please try a clearer image.',
        });
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        return res.status(502).json({
          error: 'OCR model returned unreadable structured data. Please retry with a clearer photo or scan.',
        });
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return res.status(502).json({
          error: 'OCR response format was invalid. Please retry with a clearer image.',
        });
      }
      return res.json({ extraction: parsed });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Document OCR failed.';
      return res.status(502).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        return res.sendFile(indexFile);
      }
      return res.status(404).send('Build output not found. Run npm run build first.');
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`INVO GEN server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
